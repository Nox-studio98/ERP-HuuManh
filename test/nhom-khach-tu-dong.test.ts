import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedBase, testEnv } from "./helpers";
import { drainRegroupQueue, regroupCustomer, runAllGroups } from "../src/worker/services/customer-groups";

/** Nhóm khách tự động xếp lại NGAY khi đơn / nợ / điểm đổi (hàng đợi do trigger ghi) — kết quả phải bằng cron. */
const db = () => testEnv.DB;
let seq = 0;
let gSeq = 9800;
const rule5 = { all: [{ field: "orders_count", op: "gte", value: 5 }, { field: "spend", op: "gte", value: 2_000_000 }], windowDays: 180 };

async function group(name: string, rule: unknown, o: { mode?: string; priority?: number; appliesTo?: string } = {}) {
  const id = ++gSeq;
  await db().prepare(`INSERT INTO customer_groups(id, code, name, applies_to, auto_rule_json, update_mode, priority) VALUES (?,?,?,?,?,?,?)`)
    .bind(id, `t${id}`, name, o.appliesTo ?? "retail", JSON.stringify(rule), o.mode ?? "add_remove", o.priority ?? 0).run();
  return id;
}
async function customer(type = "retail", gid = 1, locked = 0) {
  const id = 9800 + ++seq;
  await db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, group_locked) VALUES (?,?,?,?,?,?,?)`).bind(id, `T-${id}`, type, `Khách T${id}`, `09${String(id).padStart(8, "0")}`, gid, locked).run();
  return id;
}
async function order(cid: number, total: number, status = "completed", kind = "sale") {
  const id = 980000 + ++seq;
  await db().prepare(`INSERT INTO orders(id, code, channel, kind, store_id, customer_id, status, total, created_at, completed_at) VALUES (?,?,?,?,1,?,?,?,?,?)`)
    .bind(id, `TD-${id}`, "pos", kind, cid, status, total, new Date().toISOString(), new Date().toISOString()).run();
  return id;
}
const grp = async (cid: number) => (await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = ?`).bind(cid).first<{ g: number }>())!.g;
const drain = () => drainRegroupQueue(db());

beforeAll(seedBase);
beforeEach(async () => {
  // mỗi test tự dựng nhóm của mình: tắt tự động mọi nhóm test cũ + dọn hàng đợi
  await db().prepare(`UPDATE customer_groups SET update_mode = 'manual' WHERE id > 9800`).run();
  await db().prepare(`DELETE FROM customer_regroup_queue`).run();
});

describe("xếp nhóm ngay sau đơn", () => {
  it("khách đạt ngưỡng sau đơn thứ 5 → vào nhóm ngay, không cần cron; audit do hệ thống ghi", async () => {
    const tt = await group("Thân thiết", rule5);
    const c = await customer();
    for (let i = 0; i < 4; i++) await order(c, 500_000);
    await drain();
    expect(await grp(c)).toBe(1); // mới 4 đơn
    await order(c, 500_000);
    expect((await db().prepare(`SELECT reason FROM customer_regroup_queue WHERE customer_id = ?`).bind(c).first<any>()).reason).toMatch(/^tự động sau đơn TD-/);
    const r = await drain();
    expect(r.moved).toBe(1);
    expect(await grp(c)).toBe(tt);
    const aud = await db().prepare(`SELECT user_id, actor, reason, after_json FROM audit_log WHERE action = 'customer.group_auto' AND entity_id = ?`).bind(String(c)).first<any>();
    expect(aud.user_id).toBeNull();
    expect(aud.actor).toBe("system");
    expect(aud.reason).toContain("tự động sau đơn");
    expect(JSON.parse(aud.after_json).customerGroupId).toBe(tt);
    expect((await db().prepare(`SELECT COUNT(*) n FROM customer_regroup_queue`).first<any>()).n).toBe(0);
    const g = await db().prepare(`SELECT last_auto_reason r FROM customer_groups WHERE id = ?`).bind(tt).first<any>();
    expect(g.r).toContain("tự động sau đơn");
  });

  it("trả hàng làm tụt dưới ngưỡng: add_remove ra khỏi nhóm, add_only giữ", async () => {
    for (const [mode, expectGroup] of [["add_remove", "fallback"], ["add_only", "keep"]] as const) {
      const tt = await group(`Thân thiết ${mode}`, rule5, { mode });
      const c = await customer();
      for (let i = 0; i < 5; i++) await order(c, 500_000);
      await drain();
      expect(await grp(c)).toBe(tt);
      await order(c, 600_000, "completed", "return"); // spend còn 1.9tr < 2tr
      await drain();
      expect(await grp(c)).toBe(expectGroup === "keep" ? tt : 1);
      await db().prepare(`UPDATE customer_groups SET update_mode = 'manual' WHERE id = ?`).bind(tt).run();
    }
  });

  it("huỷ đơn đã hoàn tất làm tụt ngưỡng → ra khỏi nhóm (add_remove)", async () => {
    const tt = await group("Thân thiết", rule5);
    const c = await customer();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(await order(c, 500_000));
    await drain();
    expect(await grp(c)).toBe(tt);
    await db().prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).bind(ids[0]).run();
    await drain();
    expect(await grp(c)).toBe(1);
  });

  it("khách ghim tay hoặc bị loại trừ → không đổi", async () => {
    const tt = await group("Thân thiết", rule5);
    const pinned = await customer("retail", 1, 1);
    const excl = await customer();
    await db().prepare(`INSERT INTO customer_group_exclusions(group_id, customer_id) VALUES (?,?)`).bind(tt, excl).run();
    for (const c of [pinned, excl]) for (let i = 0; i < 5; i++) await order(c, 500_000);
    await drain();
    expect(await grp(pinned)).toBe(1);
    expect(await grp(excl)).toBe(1);
  });

  it("hai nhóm cùng khớp → priority lớn thắng; nhóm manual không đổi; PR 4b: không xét loại khách, nhóm giá sỉ thủ công giữ khách", async () => {
    const thap = await group("Thấp", { all: [{ field: "spend", op: "gte", value: 1_000_000 }] }, { priority: 1 });
    const cao = await group("Cao", { all: [{ field: "spend", op: "gte", value: 1_000_000 }] }, { priority: 9 });
    const man = await group("Thủ công", { all: [{ field: "spend", op: "gte", value: 1 }] }, { mode: "manual", priority: 99 });
    const sỉ = await group("Chỉ sỉ", { all: [{ field: "spend", op: "gte", value: 1 }] }, { appliesTo: "b2b", priority: 99 });
    const c = await customer();
    await order(c, 1_500_000);
    await drain();
    // nhóm tự động applies_to cũ = b2b vẫn không xếp tự động (dữ liệu cũ)
    expect(await grp(c)).toBe(cao);
    expect([thap, man, sỉ]).not.toContain(await grp(c));
    // khách đang ở nhóm thủ công có bảng giá sỉ (nhóm 3 = si_1) không bị nhóm tự động kéo đi
    const si = await group("Sỉ thủ công", { all: [] }, { mode: "manual" });
    await db().prepare(`INSERT INTO price_lists(id, name, channel, customer_group_id, kind, priority) VALUES (9890,'Giá sỉ T','b2b',?,'group',50)`).bind(si).run();
    const b = await customer("retail", si);
    await order(b, 5_000_000);
    await drain();
    expect(await grp(b)).toBe(si);
  });

  it("đổi điểm / thanh toán công nợ kích hoạt xếp nhóm (điều kiện points, debt)", async () => {
    const diem = await group("Nhiều điểm", { all: [{ field: "points", op: "gte", value: 100 }] });
    const c = await customer();
    await db().batch([
      db().prepare(`UPDATE customers SET points = 150 WHERE id = ?`).bind(c),
      db().prepare(`INSERT INTO loyalty_ledger(customer_id, kind, points) VALUES (?, 'adjust', 150)`).bind(c),
    ]);
    await drain();
    expect(await grp(c)).toBe(diem);
    await db().batch([
      db().prepare(`UPDATE customers SET points = 20 WHERE id = ?`).bind(c),
      db().prepare(`INSERT INTO loyalty_ledger(customer_id, kind, points) VALUES (?, 'redeem', -130)`).bind(c),
    ]);
    await drain();
    expect(await grp(c)).toBe(1);

    const no = await group("Đang nợ", { all: [{ field: "debt", op: "gt", value: 0 }] }, { appliesTo: "all" });
    const d = await customer();
    const today = new Date().toISOString().slice(0, 10);
    await db().prepare(`INSERT INTO invoices(id, code, customer_id, issue_date, due_date, subtotal, total) VALUES (?,?,?,?,?,300000,300000)`).bind(980900 + seq, `TD-HD${seq}`, d, today, today).run();
    await drain();
    expect(await grp(d)).toBe(no);
    // trả hết nợ: phiếu thu + gạch nợ
    const pid = 980900 + seq;
    await db().batch([
      db().prepare(`INSERT INTO debt_payments(id, code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, created_by) VALUES (?,?, 'in','customer',?,1,300000,'cash',?,1)`).bind(pid, `TD-TN${seq}`, d, new Date().toISOString()),
      db().prepare(`INSERT INTO debt_allocations(payment_id, invoice_id, amount) VALUES (?, ?, 300000)`).bind(pid, 980900 + seq),
    ]);
    await drain();
    expect(await grp(d)).toBe(1);
  });
});

describe("an toàn", () => {
  it("lỗi trong xếp nhóm không ném ra và không làm hỏng đơn; có thử lại, tối đa 5 lần", async () => {
    await group("Thân thiết", rule5);
    const c = await customer();
    const o = await order(c, 500_000);
    await db().prepare(`UPDATE customer_groups SET auto_rule_json = ? WHERE id > 9800 AND update_mode <> 'manual'`).bind(JSON.stringify({ all: [{ field: "spend", op: "gte", value: 1 }] })).run();
    // gây lỗi: DB giả làm hỏng truy vấn đánh giá
    const bad = { prepare: (sql: string) => (/WITH spw/.test(sql) ? { bind: () => ({ first: async () => { throw new Error("boom"); } }) } : db().prepare(sql)), batch: db().batch.bind(db()) } as unknown as D1Database;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await drainRegroupQueue(bad);
    expect(r.failed).toBe(1);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect((await db().prepare(`SELECT status FROM orders WHERE id = ?`).bind(o).first<any>()).status).toBe("completed");
    const q = await db().prepare(`SELECT attempts, last_error FROM customer_regroup_queue WHERE customer_id = ?`).bind(c).first<any>();
    expect(q.attempts).toBe(1);
    expect(q.last_error).toContain("boom");
    // DB bình thường: xử lý lại được
    await drain();
    expect(await grp(c)).not.toBe(1);
  });
});

describe("tức thì = cron", () => {
  it("cùng dữ liệu → cùng nhóm cuối cho nhiều khách và nhiều nhóm", async () => {
    await group("A", { all: [{ field: "spend", op: "gte", value: 1_000_000 }] }, { priority: 1, mode: "add_only" });
    await group("B", { all: [{ field: "orders_count", op: "gte", value: 3 }] }, { priority: 5 });
    await group("C", { all: [{ field: "points", op: "gte", value: 50 }] }, { priority: 3 });
    const ids: number[] = [];
    for (let i = 0; i < 8; i++) {
      const c = await customer("retail", 1, i === 7 ? 1 : 0);
      ids.push(c);
      for (let k = 0; k < i % 5; k++) await order(c, 400_000);
      if (i % 2) await db().prepare(`UPDATE customers SET points = 80 WHERE id = ?`).bind(c).run();
      if (i === 6) await db().prepare(`INSERT INTO customer_group_exclusions(group_id, customer_id) SELECT id, ? FROM customer_groups WHERE name = 'B'`).bind(c).run();
    }
    const snapshot = async () => Object.fromEntries((await db().prepare(`SELECT id, customer_group_id g FROM customers WHERE id IN (${ids.join(",")})`).all<any>()).results.map((r: any) => [r.id, r.g]));
    const start = await snapshot();
    // tức thì
    for (const id of ids) await regroupCustomer(db(), id, "test");
    const instant = await snapshot();
    // về lại ban đầu rồi chạy cron
    await db().batch(ids.map((id) => db().prepare(`UPDATE customers SET customer_group_id = ? WHERE id = ?`).bind(start[id], id)));
    await runAllGroups(db());
    expect(await snapshot()).toEqual(instant);
    expect(new Set(Object.values(instant)).size).toBeGreaterThan(1);
  });
});
