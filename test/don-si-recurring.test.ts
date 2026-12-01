// Đơn lặp: xem trước N ngày, bỏ qua một ngày (cron tôn trọng), báo thiếu hàng theo tồn khả dụng
import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import { generateRecurringOrders } from "../src/worker/services/recurring-cron";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { db, newCustomer, seedProducts, V } from "./don-si-fixtures";

beforeAll(async () => {
  await seedProducts();
  await db().prepare(`INSERT OR IGNORE INTO settings(key, value) VALUES ('recurring.auto_generate','1')`).run();
});
const tpl = async (c: { id: number; addresses: { id: number }[] }, lines: any[]) => {
  const r = await api("manager", "POST", `${V}/b2b/recurring`, { customerId: c.id, addressId: c.addresses[0].id, weekdays: [1, 2, 3, 4, 5, 6, 7], lines });
  expect(r.status).toBe(201);
  return r.body.id as number;
};
const ordersOf = async (rid: number, date: string) => (await db().prepare(`SELECT code, status FROM orders WHERE recurring_template_id = ? AND delivery_date = ?`).bind(rid, date).all<any>()).results;
const D1 = () => addDays(vnDate(), 1), D2 = () => addDays(vnDate(), 2);
/** Thời điểm mà "ngày mai" (giờ VN) của cron là `date`. */
const asIf = (date: string) => new Date(Date.parse(addDays(date, -1) + "T05:00:00Z"));

describe("đơn lặp: xem trước + bỏ qua ngày + báo thiếu", () => {
  it("xem trước N ngày: đủ ngày, đúng mẫu; báo thiếu khi tổng nhu cầu vượt tồn khả dụng, đơn sau thiếu trước", async () => {
    const c1 = await newCustomer(), c2 = await newCustomer();
    const a = await tpl(c1, [{ productId: 941, unit: "kg", qty: 400 }]);
    const b = await tpl(c2, [{ productId: 941, unit: "kg", qty: 400 }]);
    const p = (await api("manager", "GET", `${V}/b2b/recurring/preview?days=3`)).body;
    expect(p.days).toBe(3);
    expect(p.from).toBe(D1());
    const mine = p.runs.filter((r: any) => [a, b].includes(r.recurringId));
    expect(mine).toHaveLength(6);
    const d1 = mine.filter((r: any) => r.date === D1());
    expect(d1.find((r: any) => r.recurringId === a).shortCount).toBe(0);
    const second = d1.find((r: any) => r.recurringId === b).lines[0];
    expect(second.shortMilli).toBeGreaterThan(0); // 500 kg tồn, mẫu a dự kiến lấy 400 → b thiếu
    expect(second.availableMilli + second.shortMilli).toBe(400_000);
    expect(p.shortTotal).toBeGreaterThan(0);
    // dọn: tắt hai mẫu để không ảnh hưởng ca sau
    for (const id of [a, b]) await api("manager", "PUT", `${V}/b2b/recurring/${id}`, { active: false });
  });

  it("bỏ qua một ngày: lưu ngoại lệ, xem trước đánh dấu, cron không sinh đơn ngày đó; bỏ đánh dấu thì sinh", async () => {
    const c = await newCustomer();
    const rid = await tpl(c, [{ productId: 940, unit: "bo", qty: 5 }]);
    expect((await api("manager", "POST", `${V}/b2b/recurring/${rid}/skips`, { date: D2(), reason: "Nghỉ lễ" })).status).toBe(201);
    const sk = await api("manager", "GET", `${V}/b2b/recurring/${rid}/skips`);
    expect(sk.body.items).toEqual([expect.objectContaining({ date: D2(), reason: "Nghỉ lễ" })]);
    const pv = (await api("manager", "GET", `${V}/b2b/recurring/preview?days=3&recurringId=${rid}`)).body.runs;
    expect(pv.find((r: any) => r.date === D2())).toMatchObject({ skipped: true, skipReason: "Nghỉ lễ", shortCount: 0 });
    expect(pv.find((r: any) => r.date === D1()).skipped).toBe(false);

    await generateRecurringOrders(testEnv, asIf(D2()));
    expect(await ordersOf(rid, D2())).toHaveLength(0); // bỏ qua
    expect((await api("manager", "POST", `${V}/b2b/recurring/${rid}/generate`, { deliveryDate: D2() })).status).toBe(409);
    await generateRecurringOrders(testEnv, asIf(D1()));
    expect(await ordersOf(rid, D1())).toHaveLength(1); // ngày khác vẫn sinh

    expect((await api("manager", "DELETE", `${V}/b2b/recurring/${rid}/skips/${D2()}`)).status).toBe(200);
    await generateRecurringOrders(testEnv, asIf(D2()));
    expect(await ordersOf(rid, D2())).toHaveLength(1);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action IN ('b2b_recurring.skip','b2b_recurring.unskip') AND entity_id = ?`).bind(String(rid)).first<any>()).n).toBe(2);
  });

  it("không bỏ qua được ngày đã có đơn hoặc ngày đã qua; thiếu quyền → 403", async () => {
    const c = await newCustomer();
    const rid = await tpl(c, [{ productId: 940, unit: "bo", qty: 2 }]);
    await generateRecurringOrders(testEnv, asIf(D1()));
    const r = await api("manager", "POST", `${V}/b2b/recurring/${rid}/skips`, { date: D1() });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("recurring_already_generated");
    expect((await api("manager", "POST", `${V}/b2b/recurring/${rid}/skips`, { date: vnDate() })).status).toBe(422);
    expect((await api("cashier", "POST", `${V}/b2b/recurring/${rid}/skips`, { date: D2() })).status).toBe(403);
    // ngày đã có đơn không được dự báo thiếu (tồn đã giữ)
    const pv = (await api("manager", "GET", `${V}/b2b/recurring/preview?days=1&recurringId=${rid}`)).body.runs[0];
    expect(pv).toMatchObject({ generated: true, shortCount: 0 });
  });
});
