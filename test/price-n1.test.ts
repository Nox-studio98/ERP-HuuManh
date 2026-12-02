import { beforeAll, describe, expect, it } from "vitest";
import { login, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { app } from "../src/worker/index";
import { buildXlsx } from "../src/worker/services/xlsx";

// Hồi quy: gói Workers Free giới hạn số lệnh D1 mỗi request → route giá KHÔNG được truy vấn theo từng hàng.
// Với 300 hàng, số lệnh D1 (mỗi prepare.first/all/run + mỗi batch = 1) phải nhỏ và không phụ thuộc số hàng.
const V = "/api/v1";
const N = 300;
const MAX = 25;

function counting(db: D1Database) {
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
  const proxy = new Proxy(db as any, {
    get(t, k) {
      if (k === "prepare") return (q: string) => wrap(t.prepare(q));
      if (k === "batch") return (s: any[]) => { c.n++; return t.batch(s.map((x) => x.__raw ?? x)); };
      if (k === "exec") return (q: string) => { c.n++; return t.exec(q); };
      const v = t[k];
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  return { c, db: proxy as D1Database };
}

async function call(role: string, method: string, path: string, body?: unknown) {
  const { c, db } = counting(testEnv.DB);
  const env = Object.assign(Object.create(testEnv), { DB: db });
  const isForm = body instanceof FormData;
  const res = await app.request(path, { method, headers: { authorization: `Bearer ${await login(role)}`, ...(body && !isForm ? { "content-type": "application/json" } : {}) }, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) }, env);
  const bin = (res.headers.get("content-type") ?? "").includes("spreadsheet");
  const t = bin ? "" : await res.text();
  if (bin) await res.arrayBuffer();
  return { status: res.status, body: t ? JSON.parse(t) : null, n: c.n };
}

let childId = 0, groupId = 0;
beforeAll(async () => {
  await seedBase();
  await seedSales();
  const db = testEnv.DB;
  await db.prepare(`INSERT INTO product_groups(id, name) VALUES (77, 'Nhóm N1')`).run();
  const st: D1PreparedStatement[] = [];
  for (let i = 0; i < N; i++) st.push(db.prepare(`INSERT INTO products(id, sku, name, base_unit, group_id) VALUES (?,?,?,'kg',77)`).bind(5000 + i, `N1-${i}`, `Hàng N1 ${i}`));
  await db.batch(st);
  await db.batch([
    db.prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) SELECT 'N1-'||id, id, 1, '2026-11-01T00:00:00Z', '2099-01-01T00:00:00Z', 50000, 10000, 10000 FROM products WHERE id >= 5000`),
    // một nửa số hàng bán dưới vốn để rà soát có kết quả
    db.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) SELECT 1, id, CASE WHEN id % 2 = 0 THEN 40000 ELSE 90000 END, '2020-01-01T00:00:00Z', 'active', 1 FROM products WHERE id >= 5000`),
  ]);
  groupId = 77;
  const r = await call("owner", "POST", `${V}/price-lists`, { name: "Con N1", channel: "all", kind: "promo", priority: 5, baseListId: 1, formulaPctBp: -1000, roundTo: 1000, fillMissing: true });
  childId = r.body.id;
});

describe(`số lệnh D1 không phụ thuộc số hàng (${N} hàng)`, () => {
  it("compare review=below_cost / below_last_cost", async () => {
    for (const review of ["below_cost", "below_last_cost"]) {
      const r = await call("owner", "GET", `${V}/prices/compare?lists=1,${childId}&review=${review}&limit=200`);
      expect(r.status).toBe(200);
      expect(r.body.items.length).toBeGreaterThan(100);
      expect(r.n).toBeLessThanOrEqual(MAX);
    }
    const plain = await call("owner", "GET", `${V}/prices/compare?lists=1&limit=200`);
    expect(plain.n).toBeLessThanOrEqual(MAX);
  });

  it("apply-formula, formula-preview, suggested", async () => {
    const pv = await call("owner", "POST", `${V}/prices/formula-preview`, { priceListId: childId, includeMissing: true });
    expect(pv.status).toBe(200);
    expect(pv.body.items.length).toBeGreaterThanOrEqual(N);
    expect(pv.n).toBeLessThanOrEqual(MAX);
    const ap = await call("owner", "POST", `${V}/price-lists/${childId}/apply-formula`, { overrideMargin: true, note: "hồi quy N+1" });
    expect(ap.status).toBe(201);
    expect(ap.body.applied).toBeGreaterThanOrEqual(N);
    expect(ap.n).toBeLessThanOrEqual(MAX);
    const sg = await call("owner", "GET", `${V}/prices/suggested`);
    expect(sg.status).toBe(200);
    expect(sg.n).toBeLessThanOrEqual(MAX);
  });

  it("đổi giá hàng loạt, thêm cả nhóm, lưới", async () => {
    const items = Array.from({ length: 300 }, (_, i) => ({ productId: 5000 + i, unitPrice: 95000 }));
    const bulk = await call("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: items.slice(0, 300), overrideMargin: true, note: "hồi quy N+1" });
    expect(bulk.status).toBe(201);
    expect(bulk.n).toBeLessThanOrEqual(MAX);
    const mk = await call("owner", "POST", `${V}/price-lists`, { name: "Nhóm thêm", channel: "all", kind: "promo", priority: 6 });
    const add = await call("owner", "POST", `${V}/price-lists/${mk.body.id}/products`, { groupId, overrideMargin: true, note: "hồi quy N+1" });
    expect(add.status).toBe(201);
    expect(add.body.added).toBe(N);
    expect(add.n).toBeLessThanOrEqual(MAX);
    const grid = await call("owner", "GET", `${V}/price-setup/grid?lists=${mk.body.id},${childId}&pageSize=200&groupId=${groupId}`);
    expect(grid.status).toBe(200);
    expect(grid.n).toBeLessThanOrEqual(MAX);
    const ex = await call("owner", "GET", `${V}/price-setup/export?lists=${mk.body.id}&groupId=${groupId}`);
    expect(ex.n).toBeLessThanOrEqual(MAX);
  });

  it("nhập Excel 300 dòng", async () => {
    const rows = Array.from({ length: N }, (_, i) => [`N1-${i}`, `Hàng ${i}`, 96000]);
    const bytes = buildXlsx([{ name: "G", columns: [{ header: "Mã hàng", type: "text" }, { header: "Tên hàng", type: "text" }, { header: "Con N1", type: "money" }], rows }]);
    const mk = (): FormData => { const fd = new FormData(); fd.set("file", new File([bytes as BlobPart], "gia.xlsx")); return fd; };
    // "Con N1" có công thức tự cập nhật? không (autoFollow tắt) → ghi được
    const pv = await call("owner", "POST", `${V}/price-setup/import/preview`, mk());
    expect(pv.status).toBe(200);
    expect(pv.body.summary.ok).toBe(N);
    expect(pv.n).toBeLessThanOrEqual(MAX);
    const cm = await call("owner", "POST", `${V}/price-setup/import/commit`, mk());
    expect(cm.status).toBe(201);
    expect(cm.body.applied).toBe(N);
    expect(cm.n).toBeLessThanOrEqual(MAX);
  });
});
