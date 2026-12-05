// "Nhập theo bảng" với TOÀN BỘ hàng đang bán: bảng đơn sỉ (GET /b2b/customers/:id/order-sheet) và bảng POS (GET /pos/price-sheet).
// Khách mới chưa có lịch sử vẫn thấy mọi hàng (kể cả > 500 hàng), hàng hay đặt đứng đầu, giá khớp resolvePrice, không lộ giá vốn,
// số lệnh D1 cố định; POS: 403 khi thiếu quyền bán, giá quầy khớp GET /products.
import { beforeAll, describe, expect, it } from "vitest";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { V, db, newCustomer, newOrder, seedProducts } from "./don-si-fixtures";
import { resolvePrice } from "../src/worker/services/pricing";
import { AppError } from "../src/worker/lib/errors";

/** Đếm lệnh D1 của một request (giống don-si-nhap-bang.test.ts). */
function counting(d: D1Database) {
  const c = { n: 0 };
  const wrap = (st: any): any =>
    new Proxy(st, {
      get(t, k) {
        if (k === "__raw") return t;
        if (k === "bind") return (...a: any[]) => wrap(t.bind(...a));
        if (k === "first" || k === "all" || k === "run" || k === "raw") return (...a: any[]) => { c.n++; return t[k](...a); };
        const v = t[k];
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
  const proxy = new Proxy(d as any, {
    get(t, k) {
      if (k === "prepare") return (q: string) => wrap(t.prepare(q));
      if (k === "batch") return (s: any[]) => { c.n++; return t.batch(s.map((x) => x.__raw ?? x)); };
      const v = t[k];
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  return { c, db: proxy as D1Database };
}
async function counted(role: string, path: string) {
  const { c, db: cdb } = counting(testEnv.DB);
  const env = Object.assign(Object.create(testEnv), { DB: cdb });
  const res = await app.request(path, { headers: { authorization: `Bearer ${await login(role)}` } }, env);
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null, n: c.n };
}

const N = 620; // > 500 (trần cũ của bảng)
const P0 = 20000;
const G1 = 951, G2 = 952; // nhóm hàng id ≥ 900
const COST = /avgCost|lastCost|unitCost|unit_cost|marginBp|costSuggested/;
let activeCount = 0;

beforeAll(async () => {
  await seedProducts();
  const d = db();
  const st: D1PreparedStatement[] = [
    // G2 có sort_order nhỏ hơn → đứng trước G1 dù tên xếp sau
    d.prepare(`INSERT INTO product_groups(id, name, sort_order) VALUES (${G1}, 'Bảng A rau', 5), (${G2}, 'Bảng B quả', 1)`),
  ];
  for (let i = 0; i < N; i++) {
    const g = i % 3 === 0 ? G1 : i % 3 === 1 ? G2 : null;
    st.push(d.prepare(`INSERT INTO products(id, sku, name, base_unit, group_id, kind, sell_by_weight) VALUES (?,?,?,?,?,?,?)`)
      .bind(P0 + i, `BT-${i}`, `Hàng toàn bộ ${String(N - i).padStart(4, "0")}`, i % 2 ? "kg" : "hop", g, i === 5 ? "service" : "goods", i % 2));
    if (i % 2 === 0) st.push(d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1, ?, ?, '2020-01-01T00:00:00Z', 'active', 1)`).bind(P0 + i, 10000 + i * 10));
  }
  // ngừng bán / đã gộp: không có trong bảng
  st.push(d.prepare(`UPDATE products SET active = 0 WHERE id = ${P0 + 1}`));
  st.push(d.prepare(`UPDATE products SET merged_into = ${P0} WHERE id = ${P0 + 3}`));
  // lô có giá nhập → hàng chưa có giá sỉ được giá gợi ý (không kèm giá nhập)
  st.push(d.prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) SELECT 'BT-'||id, id, 1, '2026-11-01T00:00:00Z', '2099-01-01T00:00:00Z', 20000, 50000, 50000 FROM products WHERE id BETWEEN ${P0} AND ${P0 + 49}`));
  await d.batch(st);
  activeCount = (await d.prepare(`SELECT COUNT(*) n FROM products WHERE active = 1 AND merged_into IS NULL`).first<{ n: number }>())!.n;
});

const vi = new Intl.Collator("vi");
/** Thứ tự nhóm → tên: nhóm có thứ tự nhỏ trước, chưa có nhóm cuối cùng. */
function sortedByGroup(items: any[], sortOf: (gid: number | null) => number) {
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1], b = items[i];
    const ka = [a.groupId == null ? 1 : 0, sortOf(a.groupId)], kb = [b.groupId == null ? 1 : 0, sortOf(b.groupId)];
    if (ka[0] !== kb[0]) { if (ka[0] > kb[0]) return `${a.name} trước ${b.name} (nhóm trống)`; continue; }
    if (ka[1] !== kb[1]) { if (ka[1] > kb[1]) return `${a.name} trước ${b.name} (thứ tự nhóm)`; continue; }
    if (a.groupId !== b.groupId) continue;
    if (vi.compare(a.name, b.name) > 0) return `${a.name} trước ${b.name} (tên)`;
  }
  return "";
}

describe("GET /b2b/customers/:id/order-sheet — toàn bộ hàng đang bán", () => {
  it("khách mới chưa lịch sử: đủ mọi hàng đang bán (> 500), theo nhóm rồi tên, giá khớp resolvePrice, không lộ giá vốn, số lệnh D1 cố định", async () => {
    const cu = await newCustomer({ customerGroupId: 1 }, 1);
    const r = await counted("manager", `${V}/b2b/customers/${cu.id}/order-sheet`);
    expect(r.status).toBe(200);
    expect(r.n).toBeLessThanOrEqual(16);
    const items = r.body.items as any[];
    expect(activeCount).toBeGreaterThan(500);
    expect(items.length).toBe(activeCount);
    expect(r.body.truncated).toBe(false);
    const ids = new Set(items.map((x) => x.productId));
    expect(ids.has(P0 + 1)).toBe(false); // ngừng bán
    expect(ids.has(P0 + 3)).toBe(false); // đã gộp
    expect(ids.has(940) && ids.has(941)).toBe(true);
    expect(items.find((x) => x.productId === P0 + 5)).toMatchObject({ kind: "service", availableMilli: null }); // dịch vụ vẫn có
    expect(items.every((x) => x.rank == null)).toBe(true);
    expect(items.find((x) => x.productId === P0)).toMatchObject({ groupId: G1, groupName: "Bảng A rau" });
    expect(items.find((x) => x.productId === P0 + 2)).toMatchObject({ groupId: null, groupName: null });
    const sortOf = (g: number | null) => (g === G1 ? 5 : g === G2 ? 1 : 0);
    expect(sortedByGroup(items.filter((x) => x.productId >= P0), sortOf)).toBe("");
    // nhóm B (thứ tự 1) đứng trước nhóm A (thứ tự 5), hàng chưa có nhóm cuối bảng
    const firstOf = (g: number | null) => items.findIndex((x) => x.productId >= P0 && x.groupId === g);
    expect(firstOf(G2)).toBeLessThan(firstOf(G1));
    expect(items.findIndex((x) => x.groupId == null && x.productId >= P0)).toBeGreaterThan(items.map((x) => x.groupId).lastIndexOf(G1));
    // giá = giá lúc lưu đơn (resolvePrice), hàng chưa có giá: giá gợi ý / không có
    for (const it of items.filter((x) => x.productId >= P0 && x.productId < P0 + 60)) {
      let exp: any = null;
      try { exp = await resolvePrice(testEnv.DB, it.productId, { channel: "b2b", customerGroupId: 1, customerId: cu.id }); } catch (e) { expect((e as AppError).code).toBe("no_price"); }
      if (exp) expect(it, `hàng ${it.productId}`).toMatchObject({ unitPrice: exp.unitPrice, priceListId: exp.priceListId, priceSource: "price_list" });
      else expect(it.priceSource, `hàng ${it.productId}`).toBe(it.productId < P0 + 50 ? "suggested" : "none");
    }
    expect(items.find((x) => x.productId === P0 + 7)).toMatchObject({ priceSource: "suggested", unitPrice: expect.any(Number) });
    expect(JSON.stringify(r.body)).not.toMatch(COST);
  });

  it("hàng khách hay đặt đứng đầu theo thứ hạng, phần còn lại theo nhóm → tên", async () => {
    const cu = await newCustomer({ customerGroupId: 1 }, 1);
    const deep = P0 + 600; // nằm sâu cuối bảng
    await newOrder(cu.id, cu.addresses[0].id, [{ productId: 941, unit: "kg", qty: 2 }]);
    await newOrder(cu.id, cu.addresses[0].id, [{ productId: 941, unit: "kg", qty: 1 }, { productId: deep, unit: "hop", qty: 3 }]);
    const r = await api("manager", "GET", `${V}/b2b/customers/${cu.id}/order-sheet`);
    expect(r.status).toBe(200);
    const items = r.body.items as any[];
    expect(items.length).toBe(activeCount);
    expect(items[0]).toMatchObject({ productId: 941, rank: 1, orders: 2 });
    expect(items[1]).toMatchObject({ productId: deep, rank: 2, orders: 1, lastPrice: expect.any(Number) });
    expect(items.slice(2).every((x) => x.rank == null)).toBe(true);
    const sortOf = (g: number | null) => (g === G1 ? 5 : g === G2 ? 1 : 0);
    expect(sortedByGroup(items.slice(2).filter((x) => x.productId >= P0), sortOf)).toBe("");
  });

  it("phân quyền như cũ", async () => {
    const cu = await newCustomer({}, 1);
    expect((await api("cashier", "GET", `${V}/b2b/customers/${cu.id}/order-sheet`)).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/b2b/customers/${cu.id}/order-sheet`)).status).toBe(403);
  });
});

describe("GET /pos/price-sheet — bảng hàng quầy", () => {
  it("mọi hàng đang bán, giá quầy khớp GET /products, theo nhóm → tên, không lộ giá vốn, số lệnh D1 cố định", async () => {
    const r = await counted("cashier", `${V}/pos/price-sheet`);
    expect(r.status).toBe(200);
    expect(r.n).toBeLessThanOrEqual(8);
    const items = r.body.items as any[];
    expect(items.length).toBe(activeCount);
    expect(r.body.truncated).toBe(false);
    const by = new Map(items.map((x) => [x.id, x]));
    expect(by.has(P0 + 1) || by.has(P0 + 3)).toBe(false);
    expect(by.get(P0 + 5)).toMatchObject({ kind: "service", availableMilli: null });
    expect(by.get(P0 + 9)).toMatchObject({ sellByWeight: true, baseUnit: "kg", groupId: G1 });
    expect(by.get(941)).toMatchObject({ price: 8000, availableMilli: expect.any(Number) });
    const sortOf = (g: number | null) => (g === G1 ? 5 : g === G2 ? 1 : 0);
    expect(sortedByGroup(items.filter((x) => x.id >= P0), sortOf)).toBe("");
    // cùng giá với danh sách hàng của POS
    const ids = [P0, P0 + 2, P0 + 4, P0 + 6, P0 + 7, 940, 941];
    const pr = await api("cashier", "GET", `${V}/products?ids=${ids.join(",")}&limit=50`);
    for (const p of pr.body.items as any[]) expect(by.get(p.id)?.price ?? null, `hàng ${p.id}`).toBe(p.price ?? null);
    expect(by.get(P0 + 7).price).toBeNull(); // chưa có giá lẻ — không suy từ giá nhập
    expect(JSON.stringify(r.body)).not.toMatch(COST);
    // chủ (có prices.view_cost) cũng không nhận giá vốn ở bảng này
    const o = await api("owner", "GET", `${V}/pos/price-sheet`);
    expect(JSON.stringify(o.body)).not.toMatch(COST);
  });

  it("customerId / priceListId: thêm `quote` khớp resolvePrice kênh pos (cùng quy tắc với giỏ)", async () => {
    const cu = await newCustomer({ customerGroupId: 1 }, 1);
    const d = db();
    await d.batch([
      d.prepare(`INSERT INTO price_lists(id, name, channel, customer_id, kind, priority) VALUES (953, 'Giá riêng quầy', 'pos', ?, 'customer', 30)`).bind(cu.id),
      d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (953, ${P0}, 7777, '2020-01-01T00:00:00Z', 'active', 1), (953, 941, 6666, '2020-01-01T00:00:00Z', 'active', 1)`),
    ]);
    const r = await api("cashier", "GET", `${V}/pos/price-sheet?customerId=${cu.id}`);
    expect(r.status).toBe(200);
    const by = new Map((r.body.items as any[]).map((x) => [x.id, x]));
    for (const pid of [P0, 941, 940, P0 + 2]) {
      let exp: number | null = null;
      try { exp = (await resolvePrice(testEnv.DB, pid, { channel: "pos", customerId: cu.id })).unitPrice; } catch { exp = null; }
      expect(by.get(pid).quote, `hàng ${pid}`).toBe(exp);
    }
    expect(by.get(P0)).toMatchObject({ quote: 7777, price: 10000 });
    expect(by.get(941)).toMatchObject({ quote: 6666, price: 8000 });
    expect((await api("cashier", "GET", `${V}/pos/price-sheet?customerId=abc`)).status).toBeGreaterThanOrEqual(400);
  });

  it("403 khi thiếu quyền bán POS", async () => {
    expect((await api("warehouse", "GET", `${V}/pos/price-sheet`)).status).toBe(403);
    expect((await api("online_staff", "GET", `${V}/pos/price-sheet`)).status).toBe(403);
  });
});
