// Nhập đơn sỉ nhanh "theo bảng": giá theo lô (resolvePricesFor) khớp resolvePrice, bảng nhập theo khách, báo giá nhiều hàng,
// lưu đơn định giá một lượt (không N+1) mà vẫn chặn số lượng 0.
import { beforeAll, describe, expect, it } from "vitest";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { V, db, newCustomer, newOrder, seedProducts, tomorrow, uuid } from "./don-si-fixtures";
import { resolvePrice, resolvePricesFor, type Channel } from "../src/worker/services/pricing";
import { AppError } from "../src/worker/lib/errors";

/** Đếm lệnh D1 của một request (giống price-n1.test.ts). */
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
async function counted(role: string, method: string, path: string, body?: unknown) {
  const { c, db: cdb } = counting(testEnv.DB);
  const env = Object.assign(Object.create(testEnv), { DB: cdb });
  const res = await app.request(path, { method, headers: { authorization: `Bearer ${await login(role)}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null, n: c.n };
}

const N = 60; // hàng 9300..9359
const P0 = 9300;
let cust: { id: number; addresses: { id: number }[] };
let other: { id: number; addresses: { id: number }[] };
const L = { grp: 9301, cus: 9302, promoNow: 9303, promoOld: 9304, pos: 9305, manual: 9306, sched: 9307, b2b: 9308, otherCus: 9309 };

beforeAll(async () => {
  await seedProducts();
  cust = await newCustomer({ customerGroupId: 2 }, 2);
  other = await newCustomer({ customerGroupId: 1 }, 1);
  const d = db();
  const st: D1PreparedStatement[] = [];
  for (let i = 0; i < N; i++) st.push(d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (?,?,?,'kg')`).bind(P0 + i, `NB-${i}`, `Hàng bảng ${String(i).padStart(2, "0")}`));
  // kg ↔ thùng (10kg) cho vài hàng
  st.push(d.prepare(`INSERT INTO product_units(product_id, unit, factor_milli) VALUES (${P0}, 'thung', 10000), (${P0 + 1}, 'thung', 12000)`));
  const vnNow = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 16);
  const vnPast = "2020-01-01T00:00";
  st.push(
    d.prepare(`INSERT INTO price_lists(id, name, channel, customer_group_id, customer_id, kind, priority, valid_from, valid_to, schedule_json) VALUES
      (${L.grp}, 'Sỉ cấp 1', 'all', 2, NULL, 'group', 10, NULL, NULL, NULL),
      (${L.cus}, 'Giá riêng KH', 'b2b', NULL, ?1, 'customer', 30, NULL, NULL, NULL),
      (${L.promoNow}, 'KM đang chạy', 'all', NULL, NULL, 'promo', 20, ?2, NULL, NULL),
      (${L.promoOld}, 'KM hết hạn', 'all', NULL, NULL, 'promo', 25, NULL, ?3, NULL),
      (${L.pos}, 'Giá lẻ quầy', 'pos', NULL, NULL, 'promo', 15, NULL, NULL, NULL),
      (${L.manual}, 'Bảng chủ chọn', 'all', NULL, NULL, 'base', 0, NULL, NULL, NULL),
      (${L.sched}, 'Khung giờ lạ', 'all', NULL, NULL, 'promo', 40, NULL, NULL, '{"months":[13]}'),
      (${L.b2b}, 'Giá sỉ chung', 'b2b', NULL, NULL, 'base', 5, NULL, NULL, NULL),
      (${L.otherCus}, 'Giá riêng KH khác', 'all', NULL, ?4, 'customer', 30, NULL, NULL, NULL)`).bind(cust.id, vnPast, vnPast, other.id),
  );
  const ins = (list: number, pid: number, price: number, from = "2020-01-01T00:00:00Z", to: string | null = null, status = "active") =>
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, effective_to, status, created_by) VALUES (?,?,?,?,?,?,1)`).bind(list, pid, price, from, to, status);
  for (let i = 0; i < N; i++) {
    const pid = P0 + i;
    if (i % 10 !== 9) st.push(ins(1, pid, 10000 + i * 100)); // giá chung (hàng i%10==9 không có giá chung)
    if (i % 2 === 0) st.push(ins(L.grp, pid, 9000 + i * 100));
    if (i % 3 === 0) st.push(ins(L.cus, pid, 8000 + i * 100));
    if (i % 4 === 0) st.push(ins(L.promoNow, pid, 7000 + i * 100));
    if (i % 5 === 0) st.push(ins(L.promoOld, pid, 1000 + i));
    if (i % 6 === 0) st.push(ins(L.pos, pid, 15000 + i));
    if (i % 7 === 0) st.push(ins(L.manual, pid, 5555 + i));
    if (i % 8 === 0) st.push(ins(L.sched, pid, 1));
    if (i % 9 === 0) st.push(ins(L.b2b, pid, 9500 + i));
    if (i % 11 === 0) st.push(ins(L.otherCus, pid, 4444));
    // lịch sử giá: dòng cũ đã hết hiệu lực, dòng tương lai, dòng chờ duyệt — đều không được chọn
    if (i % 4 === 1) st.push(ins(1, pid, 99, "2019-01-01T00:00:00Z", "2020-01-01T00:00:00Z"));
    if (i % 4 === 2) st.push(ins(L.grp, pid, 98, "2099-01-01T00:00:00Z"));
    if (i % 4 === 3) st.push(ins(L.cus, pid, 97, "2021-01-01T00:00:00Z", null, "pending"));
  }
  // lô để có giá gợi ý cho hàng chưa có giá bán (i%10==9 ở kênh pos)
  st.push(d.prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) SELECT 'NB-'||id, id, 1, '2026-11-01T00:00:00Z', '2099-01-01T00:00:00Z', 20000, 50000, 50000 FROM products WHERE id BETWEEN ${P0} AND ${P0 + N - 1}`));
  await d.batch(st);
});

const ids = () => Array.from({ length: N }, (_, i) => P0 + i).concat([940, 941, 99999]);

describe("resolvePricesFor khớp resolvePrice từng hàng", () => {
  const combos: { channel: Channel; customerGroupId?: number | null; customerId?: () => number | null; priceListId?: number | null; at?: string }[] = [
    { channel: "b2b" },
    { channel: "b2b", customerGroupId: 2, customerId: () => cust.id },
    { channel: "b2b", customerGroupId: 1, customerId: () => other.id },
    { channel: "b2b", customerGroupId: 2, customerId: () => cust.id, priceListId: L.manual },
    { channel: "pos" },
    { channel: "pos", priceListId: L.manual },
    { channel: "online", customerGroupId: 2 },
    { channel: "b2b", customerGroupId: 2, customerId: () => cust.id, at: "2019-06-01T03:00:00.000Z" },
    { channel: "b2b", customerId: () => cust.id, at: "2030-03-15T10:00:00.000Z" },
  ];
  for (const [k, o] of combos.entries()) {
    it(`tổ hợp ${k}: ${o.channel} nhóm=${o.customerGroupId ?? "-"} bảng=${o.priceListId ?? "-"}`, async () => {
      const opts = { channel: o.channel, customerGroupId: o.customerGroupId, customerId: o.customerId?.() ?? null, priceListId: o.priceListId, at: o.at };
      const batch = await resolvePricesFor(testEnv.DB, { productIds: ids(), ...opts });
      let priced = 0;
      for (const pid of ids()) {
        let one: any = null;
        try { one = await resolvePrice(testEnv.DB, pid, opts); } catch (e) { expect((e as AppError).code).toBe("no_price"); }
        expect(batch.get(pid) ?? null, `hàng ${pid}`).toEqual(one);
        if (one) priced++;
      }
      if (!o.at || o.at > "2026") expect(priced).toBeGreaterThan(N / 2);
    });
  }

  it("danh sách rỗng / id lạ", async () => {
    expect((await resolvePricesFor(testEnv.DB, { productIds: [], channel: "b2b" })).size).toBe(0);
    expect((await resolvePricesFor(testEnv.DB, { productIds: [123456789], channel: "b2b" })).size).toBe(0);
  });
});

describe("GET /b2b/customers/:id/order-sheet", () => {
  it("gồm hàng khách hay đặt + hàng trong bảng giá riêng/nhóm/kênh sỉ, giá theo khách, số lệnh D1 cố định", async () => {
    // khách đã đặt 941 hai lần, 940 một lần → 941 hạng 1
    await newOrder(cust.id, cust.addresses[0].id, [{ productId: 941, unit: "kg", qty: 3 }]);
    await newOrder(cust.id, cust.addresses[1].id, [{ productId: 941, unit: "kg", qty: 2 }, { productId: 940, unit: "bo", qty: 5 }]);
    const r = await counted("manager", "GET", `${V}/b2b/customers/${cust.id}/order-sheet`);
    expect(r.status).toBe(200);
    expect(r.n).toBeLessThanOrEqual(16);
    const items = r.body.items as any[];
    const by = new Map(items.map((x) => [x.productId, x]));
    expect(items[0].productId).toBe(941);
    expect(by.get(941)).toMatchObject({ rank: 1, orders: 2, lastPrice: 8000, lastUnit: "kg", unitPrice: 8000, priceSource: "price_list", availableMilli: expect.any(Number) });
    expect(by.get(940)).toMatchObject({ rank: 2, orders: 1 });
    // bảng gồm TOÀN BỘ hàng đang bán; hàng trong bảng riêng / nhóm 2 / kênh sỉ gắn cờ inPriceList; giá = đúng giá lúc lưu đơn
    for (let i = 0; i < N; i++) {
      const pid = P0 + i;
      const inScoped = i % 2 === 0 || i % 3 === 0 || i % 9 === 0;
      expect(by.has(pid), `hàng ${pid}`).toBe(true);
      expect(by.get(pid).inPriceList, `hàng ${pid}`).toBe(inScoped);
      if (!inScoped) continue;
      const exp = await resolvePrice(testEnv.DB, pid, { channel: "b2b", customerGroupId: 2, customerId: cust.id });
      expect(by.get(pid)).toMatchObject({ unitPrice: exp.unitPrice, priceListId: exp.priceListId, priceSource: "price_list", rank: null, inPriceList: true });
    }
    expect(by.get(P0).units).toEqual([{ unit: "thung", factorMilli: 10000 }]);
    // không lộ giá vốn
    expect(JSON.stringify(r.body)).not.toMatch(/lastCost|avgCost|unitCost|marginBp/);

    // khách khác (nhóm 1): cờ inPriceList theo bảng của mình + bảng kênh sỉ chung
    const o = await api("manager", "GET", `${V}/b2b/customers/${other.id}/order-sheet`);
    const oin = new Map((o.body.items as any[]).map((x) => [x.productId, x.inPriceList]));
    expect(oin.get(P0 + 11)).toBe(true); // bảng riêng khách khác
    expect(oin.get(P0 + 2)).toBe(false); // chỉ bảng nhóm 2 — vẫn có dòng, không gắn cờ
    expect(oin.get(P0 + 9)).toBe(true); // bảng kênh sỉ chung
    expect((o.body.items as any[]).find((x) => x.productId === P0 + 11).unitPrice).toBe(4444);
  });

  it("phân quyền, khách không phải sỉ, tham số sai", async () => {
    expect((await api("cashier", "GET", `${V}/b2b/customers/${cust.id}/order-sheet`)).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/b2b/customers/${cust.id}/order-sheet`)).status).toBe(403);
    expect((await api("manager", "GET", `${V}/b2b/customers/987654/order-sheet`)).status).toBe(404);
    expect((await api("manager", "GET", `${V}/b2b/customers/${cust.id}/order-sheet?date=12-2026`)).status).toBeGreaterThanOrEqual(400);
  });
});

describe("POST /prices/quote-batch", () => {
  it("cùng giá với /prices/quote từng hàng; hàng chưa có giá → giá gợi ý; không lộ giá nhập khi không có quyền", async () => {
    const pids = [P0, P0 + 3, P0 + 9, 940, 99999];
    const r = await counted("manager", "POST", `${V}/prices/quote-batch`, { productIds: pids, channel: "b2b", customerId: cust.id });
    expect(r.status).toBe(200);
    expect(r.n).toBeLessThanOrEqual(8);
    for (const pid of [P0, P0 + 3, 940]) {
      const one = await api("manager", "GET", `${V}/prices/quote?productId=${pid}&channel=b2b&customerGroupId=2&customerId=${cust.id}`);
      expect(r.body.items[pid]).toEqual(one.body);
    }
    expect(r.body.items[99999]).toBeNull();
    // P0+9: chỉ có bảng kênh sỉ chung → vẫn có giá; P0+19 không có giá b2b nào ngoài nhóm? (19%2,3,9 ≠ 0, 19%10==9) → gợi ý
    const s = await api("owner", "POST", `${V}/prices/quote-batch`, { productIds: [P0 + 19], customerId: other.id });
    expect(s.body.items[P0 + 19]).toMatchObject({ source: "suggested", unitPrice: 23000, lastCost: 20000 });
    const cs = await api("cashier", "POST", `${V}/prices/quote-batch`, { productIds: [P0 + 19], customerId: other.id });
    expect(cs.status).toBe(200);
    expect(cs.body.items[P0 + 19]).toMatchObject({ source: "suggested", unitPrice: 23000 });
    expect(cs.body.items[P0 + 19].lastCost).toBeUndefined();
    expect((await api("warehouse", "POST", `${V}/prices/quote-batch`, { productIds: [P0] })).status).toBe(403);
    expect((await api("manager", "POST", `${V}/prices/quote-batch`, { productIds: [] })).status).toBeGreaterThanOrEqual(400);
  });
});

describe("lưu đơn: định giá một lượt", () => {
  it("đơn 30 dòng: giá đúng theo khách, đơn vị quy đổi, số lệnh D1 không tăng theo số dòng", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({ productId: P0 + i * 2, unit: "kg", qty: 1 + (i % 3) }));
    lines[0] = { productId: P0, unit: "thung", qty: 2 }; // 20 kg
    const small = await counted("manager", "POST", `${V}/b2b/orders`, { customerId: cust.id, addressId: cust.addresses[0].id, deliveryDate: tomorrow(), clientUuid: uuid(), lines: lines.slice(0, 3), draft: true });
    expect(small.status).toBe(201);
    const r = await counted("manager", "POST", `${V}/b2b/orders`, { customerId: cust.id, addressId: cust.addresses[0].id, deliveryDate: tomorrow(), clientUuid: uuid(), lines, draft: true });
    expect(r.status).toBe(201);
    expect(r.n).toBeLessThanOrEqual(small.n + 2);
    const got = r.body.lines as any[];
    expect(got).toHaveLength(30);
    for (const l of got) {
      const exp = await resolvePrice(testEnv.DB, l.productId, { channel: "b2b", customerGroupId: 2, customerId: cust.id });
      expect(l.unitPrice).toBe(exp.unitPrice);
    }
    expect(got.find((l) => l.productId === P0)).toMatchObject({ unit: "thung", qtyMilli: 20000 });
  });

  it("máy chủ vẫn chặn số lượng 0, đơn vị lạ, hàng chưa có giá", async () => {
    const base = { customerId: cust.id, addressId: cust.addresses[0].id, deliveryDate: tomorrow() };
    const before = (await db().prepare(`SELECT COUNT(*) n FROM orders`).first<{ n: number }>())!.n;
    const z0 = await api("manager", "POST", `${V}/b2b/orders`, { ...base, clientUuid: uuid(), lines: [{ productId: P0, unit: "kg", qty: 0 }, { productId: P0 + 2, unit: "kg", qty: 1 }] });
    expect(z0.status).toBeGreaterThanOrEqual(400);
    const un = await api("manager", "POST", `${V}/b2b/orders`, { ...base, clientUuid: uuid(), lines: [{ productId: P0 + 2, unit: "thung", qty: 1 }] });
    expect(un.status).toBe(422);
    expect(un.body.error?.code ?? un.body.code).toBe("unknown_unit");
    // hàng không có giá sỉ nào (P0+19 với khách nhóm 1): thiếu giá → no_price; đúng giá gợi ý → được
    const np = await api("manager", "POST", `${V}/b2b/orders`, { customerId: other.id, addressId: other.addresses[0].id, deliveryDate: tomorrow(), clientUuid: uuid(), lines: [{ productId: P0 + 19, unit: "kg", qty: 1 }] });
    expect(np.status).toBe(422);
    expect(np.body.error?.code ?? np.body.code).toBe("no_price");
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders`).first<{ n: number }>())!.n).toBe(before);
    const ok = await api("manager", "POST", `${V}/b2b/orders`, { customerId: other.id, addressId: other.addresses[0].id, deliveryDate: tomorrow(), clientUuid: uuid(), draft: true, lines: [{ productId: P0 + 19, unit: "kg", qty: 1, unitPrice: 23000 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.lines[0].unitPrice).toBe(23000);
  });

  it("sao chép đơn cũ: giá lấy lại theo bảng giá hiện tại (báo giá nhiều hàng trả giá mới, đơn mới lưu giá mới)", async () => {
    const pid = P0 + 4; // bảng KM đang chạy (ưu tiên 20) thắng nhóm (10); bảng riêng khách không có hàng này
    const old = await newOrder(cust.id, cust.addresses[0].id, [{ productId: pid, unit: "kg", qty: 2 }]);
    const oldLine = (await api("manager", "GET", `${V}/b2b/orders/${old.id}`)).body.lines[0];
    await db().prepare(`UPDATE prices SET effective_to = ?1 WHERE price_list_id = ${L.promoNow} AND product_id = ?2 AND effective_to IS NULL`).bind(new Date().toISOString(), pid).run();
    await db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (${L.promoNow}, ?, 12345, ?, 'active', 1)`).bind(pid, new Date().toISOString()).run();
    const q = await api("manager", "POST", `${V}/prices/quote-batch`, { productIds: [pid], customerId: cust.id });
    expect(q.body.items[pid].unitPrice).toBe(12345);
    expect(oldLine.unitPrice).not.toBe(12345);
    // màn sao chép gửi dòng không kèm giá → máy chủ lấy giá hiện tại
    const cp = await api("manager", "POST", `${V}/b2b/orders`, { customerId: cust.id, addressId: cust.addresses[0].id, deliveryDate: tomorrow(), clientUuid: uuid(), draft: true, lines: [{ productId: pid, unit: oldLine.unit, qty: 2 }] });
    expect(cp.body.lines[0].unitPrice).toBe(12345);
  });
});

describe("các route phụ đã bỏ N+1", () => {
  it("frequent-items, last-prices: cùng dữ liệu, số lệnh D1 cố định", async () => {
    const f = await counted("manager", "GET", `${V}/b2b/customers/${cust.id}/frequent-items?limit=30`);
    expect(f.status).toBe(200);
    expect(f.n).toBeLessThanOrEqual(5);
    const top = f.body.items[0];
    expect(top).toMatchObject({ productId: 941, orders: 2, lastPrice: 8000, lastUnit: "kg", lastOrderCode: expect.stringMatching(/^DS/) });
    const lp = await counted("manager", "GET", `${V}/b2b/customers/${cust.id}/last-prices?productIds=941,940,${P0 + 1}`);
    expect(lp.n).toBeLessThanOrEqual(4);
    expect(lp.body.prices["941"]).toMatchObject({ unitPrice: 8000, unit: "kg", orderCode: top.lastOrderCode });
    expect(lp.body.prices["940"]).toMatchObject({ unitPrice: 5000, unit: "bo" });
    expect(lp.body.prices[String(P0 + 1)]).toBeUndefined();
  });

  it("GET /products: giá lẻ + giá vốn như trước, cashier không thấy giá vốn, số lệnh D1 cố định", async () => {
    const r = await counted("owner", "GET", `${V}/products?ids=${ids().slice(0, 40).join(",")}&limit=100`);
    expect(r.status).toBe(200);
    expect(r.n).toBeLessThanOrEqual(12);
    for (const it of r.body.items as any[]) {
      const exp = await resolvePrice(testEnv.DB, it.id, { channel: "pos" }).then((x) => x.unitPrice, () => null);
      expect(it.price, `hàng ${it.id}`).toBe(exp);
      expect(it.avgCost).toBe(20000);
    }
    const cs = await api("cashier", "GET", `${V}/products?ids=${P0},${P0 + 1}`);
    expect(cs.body.items[0].price).toBeTypeOf("number");
    expect(cs.body.items[0].avgCost).toBeUndefined();
  });
});
