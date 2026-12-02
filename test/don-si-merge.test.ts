// Gộp nhiều đơn sỉ thành một: cộng dòng cùng hàng cùng giá, giữ tồn chuyển nguyên, từ chối khác khách/chi nhánh/ngày, nguyên tử
import { beforeAll, describe, expect, it } from "vitest";
import { api } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { db, newCustomer, newOrder, seedProducts, tomorrow, V } from "./don-si-fixtures";

beforeAll(seedProducts);
const merge = (ids: number[], role = "manager") => api(role, "POST", `${V}/b2b/orders/merge`, { orderIds: ids });
const reservedOf = async (pid: number) => (await db().prepare(`SELECT SUM(qty_reserved_milli) q FROM lots WHERE product_id = ?`).bind(pid).first<{ q: number }>())!.q;
const st = async (id: number) => (await db().prepare(`SELECT status, merged_into_order_id m FROM orders WHERE id = ?`).bind(id).first<any>())!;

describe("gộp đơn sỉ", () => {
  it("gộp 3 đơn đã xác nhận: cộng dòng cùng giá, dòng khác giá giữ riêng, giữ tồn chuyển sang đơn gộp", async () => {
    const c = await newCustomer();
    const a = c.addresses[0].id;
    const o1 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 10 }, { productId: 941, unit: "kg", qty: 5 }]);
    const o2 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 4 }]);
    const o3 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 6, unitPrice: 4500 }], tomorrow(), "owner"); // giá khác
    for (const o of [o1, o2, o3]) expect((await api("manager", "GET", `${V}/b2b/orders/${o.id}`)).body.status).toBe("confirmed");
    const r40 = await reservedOf(940), r41 = await reservedOf(941);
    const before = (await db().prepare(`SELECT SUM(total) t FROM orders WHERE id IN (?,?,?)`).bind(o1.id, o2.id, o3.id).first<{ t: number }>())!.t;

    const res = await merge([o1.id, o2.id, o3.id]);
    expect(res.status).toBe(201);
    const m = res.body;
    expect(m.status).toBe("confirmed");
    expect(m.total).toBe(before);
    expect(m.mergedFrom.map((x: any) => x.id).sort()).toEqual([o1.id, o2.id, o3.id].sort());
    expect(m.lines).toHaveLength(3); // 940@5000 (14 bó), 941 (5 kg), 940@4500 (6 bó)
    const l940 = m.lines.find((l: any) => l.productId === 940 && l.unitPrice === 5000);
    expect(l940.qty).toBe(14);
    expect(m.lines.find((l: any) => l.productId === 940 && l.unitPrice === 4500).qty).toBe(6);
    // giữ tồn: tổng giữ trên lô không đổi, mọi dòng giữ trỏ sang đơn gộp và dòng của đơn gộp
    expect(await reservedOf(940)).toBe(r40);
    expect(await reservedOf(941)).toBe(r41);
    for (const l of m.lines) expect(l.reservedMilli).toBe(l.qtyMilli);
    expect((await db().prepare(`SELECT COUNT(*) n FROM reservations WHERE status='active' AND order_id IN (?,?,?)`).bind(o1.id, o2.id, o3.id).first<any>()).n).toBe(0);
    for (const o of [o1, o2, o3]) {
      expect(await st(o.id)).toEqual({ status: "cancelled", m: m.id });
      const d = (await api("manager", "GET", `${V}/b2b/orders/${o.id}`)).body;
      expect(d.mergedInto.id).toBe(m.id);
    }
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='b2b_order.merge' AND entity_id = ?`).bind(m.code).first<any>()).n).toBe(1);
    // đơn gộp soạn/giao được như đơn thường
    expect((await api("warehouse", "POST", `${V}/b2b/orders/${m.id}/pick`)).status).toBe(201);
  });

  it("từ chối: khác khách, khác chi nhánh, khác ngày, khác trạng thái, đã soạn, chỉ 1 đơn", async () => {
    const c = await newCustomer();
    const [a1, a2] = c.addresses.map((x) => x.id);
    const base = await newOrder(c.id, a1, [{ productId: 940, unit: "bo", qty: 1 }]);
    const sameOk = await newOrder(c.id, a1, [{ productId: 940, unit: "bo", qty: 1 }]);
    const otherBranch = await newOrder(c.id, a2, [{ productId: 940, unit: "bo", qty: 1 }]);
    const otherDate = await newOrder(c.id, a1, [{ productId: 940, unit: "bo", qty: 1 }], addDays(vnDate(), 2));
    const c2 = await newCustomer();
    const otherCust = await newOrder(c2.id, c2.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }]);
    const draft = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: a1, deliveryDate: tomorrow(), clientUuid: `dr-${Date.now()}`, draft: true, lines: [{ productId: 940, unit: "bo", qty: 1 }] });
    const picked = await newOrder(c.id, a1, [{ productId: 940, unit: "bo", qty: 1 }]);
    await api("warehouse", "POST", `${V}/b2b/orders/${picked.id}/pick`);
    const code = async (ids: number[]) => (await merge(ids)).body.error?.code;
    expect(await code([base.id, otherBranch.id])).toBe("merge_address_mismatch");
    expect(await code([base.id, otherDate.id])).toBe("merge_date_mismatch");
    expect(await code([base.id, otherCust.id])).toBe("merge_customer_mismatch");
    expect(await code([base.id, draft.body.id])).toBe("merge_status_mismatch");
    expect(await code([base.id, picked.id])).toBe("merge_status_invalid");
    expect((await merge([base.id])).status).toBe(422);
    expect((await merge([base.id, 999999])).status).toBe(404);
    for (const o of [base, otherBranch, otherDate, otherCust, picked]) expect(["confirmed", "preparing"]).toContain((await st(o.id)).status);
    expect((await merge([base.id, sameOk.id])).status).toBe(201); // cùng khách/chi nhánh/ngày → được
    expect((await api("cashier", "POST", `${V}/b2b/orders/merge`, { orderIds: [otherBranch.id, otherDate.id] })).status).toBe(403);
  });

  it("nguyên tử: lỗi giữa chừng thì không đổi gì (đơn nguồn, giữ tồn, số đơn)", async () => {
    const c = await newCustomer();
    const a = c.addresses[0].id;
    const o1 = await newOrder(c.id, a, [{ productId: 941, unit: "kg", qty: 3 }]);
    const o2 = await newOrder(c.id, a, [{ productId: 941, unit: "kg", qty: 2 }]);
    const r = await reservedOf(941);
    const n0 = (await db().prepare(`SELECT COUNT(*) n FROM orders`).first<any>()).n;
    await db().prepare(`CREATE TRIGGER t_fail_merge BEFORE INSERT ON audit_log WHEN NEW.action = 'b2b_order.merge' BEGIN SELECT RAISE(ABORT, 'ép lỗi'); END`).run();
    try {
      const res = await merge([o1.id, o2.id]);
      expect(res.status).toBeGreaterThanOrEqual(500);
    } finally {
      await db().prepare(`DROP TRIGGER t_fail_merge`).run();
    }
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders`).first<any>()).n).toBe(n0);
    expect(await reservedOf(941)).toBe(r);
    expect((await st(o1.id)).status).toBe("confirmed");
    expect((await db().prepare(`SELECT COUNT(*) n FROM reservations WHERE status='active' AND order_id IN (?,?)`).bind(o1.id, o2.id).first<any>()).n).toBeGreaterThan(0);
  });

  it("gộp đơn nháp: không có giữ tồn, đơn gộp vẫn là nháp", async () => {
    const c = await newCustomer();
    const mk = async (qty: number) => (await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.addresses[0].id, deliveryDate: tomorrow(), clientUuid: `d-${Date.now()}-${qty}`, draft: true, lines: [{ productId: 940, unit: "bo", qty }] })).body;
    const [d1, d2] = [await mk(2), await mk(3)];
    const res = await merge([d1.id, d2.id]);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("draft");
    expect(res.body.lines).toHaveLength(1);
    expect(res.body.lines[0].qty).toBe(5);
  });
});
