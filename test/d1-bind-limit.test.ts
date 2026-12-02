import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

// Hồi quy lỗi production: D1 giới hạn 100 tham số bind/câu lệnh. Danh sách id lớn phải đi qua json_each (lib/sql-in.ts).
beforeAll(seedBase);
const V = "/api/v1";
const db = () => testEnv.DB;
const N = 170;
const P0 = 93000;
const C0 = 93500;
const pids = Array.from({ length: N }, (_, i) => P0 + i);
const cids = Array.from({ length: 150 }, (_, i) => C0 + i);
let childList = 0;

beforeAll(async () => {
  const stmts: D1PreparedStatement[] = [];
  const now = new Date().toISOString();
  for (const id of pids) {
    stmts.push(db().prepare(`INSERT INTO products(id, sku, name, base_unit, sell_by_weight) VALUES (?,?,?,?,1)`).bind(id, `BL-${id}`, `Hàng bind ${id}`, "kg"));
    stmts.push(db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (?,?,1,?,?,?,5000,5000,'active')`).bind(`BL-LOT-${id}`, id, now, new Date(Date.now() + 5 * 86400_000).toISOString(), 20000));
    stmts.push(db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, status, effective_from, created_by) VALUES (1,?,30000,'active',?,1)`).bind(id, "2020-01-01T00:00:00.000Z"));
  }
  for (const id of cids) stmts.push(db().prepare(`INSERT INTO customers(id, code, type, name, phone) VALUES (?,?,'retail',?,?)`).bind(id, `BL-C${id}`, `Khách bind ${id}`, `09${String(id).padStart(8, "0")}`));
  for (let i = 0; i < stmts.length; i += 50) await db().batch(stmts.slice(i, i + 50));
  const r = await api("manager", "POST", `${V}/price-lists`, { name: "Con bind", channel: "all", kind: "promo", priority: 5, baseListId: 1, formulaPctBp: 1000, fillMissing: true, autoFollow: false });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  childList = r.body.id;
});

describe("D1 quá 100 tham số", () => {
  it("danh sách hàng hoá limit=200 và active=1&limit=100", async () => {
    const a = await api("manager", "GET", `${V}/products?limit=200`);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.items.length).toBeGreaterThan(150);
    const row = a.body.items.find((x: any) => x.id === P0);
    expect(row.availableMilli).toBe(5000);
    const b = await api("manager", "GET", `${V}/products?active=1&limit=100`);
    expect(b.status).toBe(200);
    expect(b.body.items.length).toBe(100);
    const s = await api("manager", "GET", `${V}/products/summary`);
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const ids = await api("manager", "GET", `${V}/products?ids=${pids.slice(0, 100).join(",")}&limit=200`);
    expect(ids.status).toBe(200);
    expect(ids.body.items.length).toBe(100);
  });

  it("bảng giá: so sánh, xem trước & áp công thức > 100 hàng", async () => {
    const cmp = await api("manager", "GET", `${V}/prices/compare?lists=1,${childList}&limit=300`);
    expect(cmp.status, JSON.stringify(cmp.body)).toBe(200);
    expect(cmp.body.items.length).toBeGreaterThan(150);
    const prev = await api("manager", "POST", `${V}/prices/formula-preview`, { priceListId: childList, productIds: pids.slice(0, 150) });
    expect(prev.status, JSON.stringify(prev.body)).toBe(200);
    const ap = await api("manager", "POST", `${V}/price-lists/${childList}/apply-formula`, { productIds: pids.slice(0, 150) });
    expect([201, 202], JSON.stringify(ap.body)).toContain(ap.status);
    const bulk = await api("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: pids.slice(0, 150).map((productId) => ({ productId, unitPrice: 31000 })), overrideMargin: true, note: "hồi quy" });
    expect(bulk.status, JSON.stringify(bulk.body)).toBe(201);
    const cur = await db().prepare(`SELECT COUNT(*) n FROM prices WHERE price_list_id = 1 AND status='active' AND unit_price = 31000 AND product_id BETWEEN ? AND ?`).bind(P0, P0 + N).first<{ n: number }>();
    expect(cur!.n).toBe(150);
  });

  it("hàng loạt sản phẩm > 100 id", async () => {
    const off = await api("manager", "POST", `${V}/products/bulk`, { action: "deactivate", ids: pids.slice(0, 150), reason: "hồi quy" });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.updated).toBe(150);
    const on = await api("manager", "POST", `${V}/products/bulk`, { action: "activate", ids: pids.slice(0, 150) });
    expect(on.body.updated).toBe(150);
    const plan = await api("manager", "POST", `${V}/products/po-plan`, { productIds: pids.slice(0, 150) });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const g = await api("manager", "POST", `${V}/products/bulk`, { action: "set_group", ids: pids.slice(0, 150), groupId: null });
    expect(g.status).toBe(200);
  });

  it("khách: gán nhóm / chủ / ngừng hàng loạt và nhóm khách thêm nhiều khách > 120", async () => {
    const grp = await api("manager", "POST", `${V}/customer-groups`, { name: "Nhóm bind", appliesTo: "retail", updateMode: "manual", priority: 1 });
    expect(grp.status, JSON.stringify(grp.body)).toBe(201);
    const gid = grp.body.id;
    const add = await api("manager", "POST", `${V}/customer-groups/${gid}/members`, { customerIds: cids.slice(0, 130) });
    expect(add.status, JSON.stringify(add.body)).toBe(200);
    expect(add.body.updated).toBe(130);
    const n = await db().prepare(`SELECT COUNT(*) n FROM customers WHERE customer_group_id = ? AND group_locked = 1`).bind(gid).first<{ n: number }>();
    expect(n!.n).toBe(130);
    const members = await api("manager", "GET", `${V}/customer-groups/${gid}/members?limit=200`);
    expect(members.status, JSON.stringify(members.body)).toBe(200);
    const ex = await api("manager", "POST", `${V}/customer-groups/${gid}/members/exclude`, { customerIds: cids.slice(0, 130) });
    expect(ex.status, JSON.stringify(ex.body)).toBe(200);
    const re = await api("manager", "POST", `${V}/customer-groups/${gid}/members/restore`, { customerIds: cids.slice(0, 130) });
    expect(re.status).toBe(200);
    expect(re.body.restored).toBe(130);
    const bg = await api("owner", "POST", `${V}/customers/bulk/group`, { ids: cids.slice(0, 140), customerGroupId: gid });
    expect(bg.status, JSON.stringify(bg.body)).toBe(200);
    expect(bg.body.updated).toBe(140);
    const act = await api("manager", "POST", `${V}/customers/bulk/active`, { ids: cids.slice(0, 140), active: false });
    expect(act.status, JSON.stringify(act.body)).toBe(200);
    expect(act.body.updated).toBe(140);
    const asg = await api("manager", "POST", `${V}/retail-customers/assign-group`, { ids: cids.slice(0, 140), customerGroupId: gid });
    expect(asg.status, JSON.stringify(asg.body)).toBe(200);
  });
});
