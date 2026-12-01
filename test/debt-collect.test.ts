import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "./helpers";
import { seedSales } from "./seed-sales";
import { seedShop } from "./shop-helpers";
import { db, enableSepay, event, hook, tx } from "./sepay-helpers";

beforeAll(async () => {
  await seedShop();
  await seedSales();
  await enableSepay();
});
afterEach(() => vi.restoreAllMocks());

const V = "/api/v1";
let seq = 0;

/** Khách mẹ 2 chi nhánh; hoá đơn: [chi nhánh (0|1|null), số tiền, ngày lập]. */
async function parent(invs: [0 | 1 | null, number, string][]) {
  const r = await api("owner", "POST", `${V}/customers`, {
    name: `Công ty mẹ ${++seq}`, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Nhận", phone: "0900000001", isReceiver: true }],
    addresses: [{ label: "CN Quảng An", address: "1 Quảng An", isDefault: true }, { label: "CN Lạc Long Quân", address: "2 LLQ" }],
  });
  expect(r.status).toBe(201);
  const cid = r.body.id as number;
  const addrs = (await db().prepare(`SELECT id, code FROM customer_addresses WHERE customer_id = ? ORDER BY id`).bind(cid).all<{ id: number; code: string }>()).results;
  const ids: number[] = [];
  for (const [i, [br, amount, date]] of invs.entries()) {
    const row = await db()
      .prepare(`INSERT INTO invoices(code, customer_id, issue_date, due_date, subtotal, total, address_id) VALUES (?,?,?,?,?,?,?) RETURNING id`)
      .bind(`HDB-DC${seq}-${i}`, cid, date, date, amount, amount, br == null ? null : addrs[br].id)
      .first<{ id: number }>();
    ids.push(row!.id);
  }
  return { cid, addrs, ids };
}
const post = (body: unknown) => api("owner", "POST", `${V}/debts/collect-requests`, body);
const allocs = async (cid: number) =>
  (await db().prepare(`SELECT a.invoice_id, a.amount FROM debt_allocations a JOIN debt_payments p ON p.id = a.payment_id WHERE p.partner_id = ? AND p.status = 'posted' ORDER BY a.id`).bind(cid).all<any>()).results;

describe("công nợ khách mẹ theo chi nhánh", () => {
  it("gom dư nợ từng chi nhánh + chưa gán + tổng, hạn mức, quá hạn", async () => {
    const p = await parent([[0, 1_000_000, "2026-01-01"], [0, 500_000, "2999-01-01"], [1, 2_000_000, "2026-01-02"], [null, 300_000, "2026-01-03"]]);
    // chi nhánh 0 đã trả 400k vào hoá đơn đầu
    await api("owner", "POST", `${V}/debts/payments`, { direction: "in", partnerType: "customer", partnerId: p.cid, fundId: 2, amount: 400_000, method: "transfer", allocations: [{ invoiceId: p.ids[0], amount: 400_000 }] });
    const r = await api("owner", "GET", `${V}/debts/customers/${p.cid}/by-branch`);
    expect(r.status).toBe(200);
    const b0 = r.body.branches.find((b: any) => b.addressId === p.addrs[0].id);
    const b1 = r.body.branches.find((b: any) => b.addressId === p.addrs[1].id);
    expect(b0).toMatchObject({ code: p.addrs[0].code, label: "CN Quảng An", outstanding: 1_100_000, overdue: 600_000, invoices: 2 });
    expect(b1).toMatchObject({ outstanding: 2_000_000, overdue: 2_000_000, invoices: 1 });
    expect(r.body.unassigned).toMatchObject({ addressId: null, outstanding: 300_000, invoices: 1 });
    expect(r.body).toMatchObject({ total: 3_400_000, creditLimit: 50_000_000, openOrders: 0 });
  });

  it("hoá đơn không có address_id lấy chi nhánh từ đơn; không quyền → 403", async () => {
    const p = await parent([[null, 700_000, "2026-01-01"]]);
    const o = await db().prepare(`INSERT INTO orders(code, client_uuid, channel, kind, store_id, customer_id, status, subtotal, total, created_by, address_id) VALUES (?,?,'b2b','sale',1,?,'completed',700000,700000,1,?) RETURNING id`).bind(`DS-X${seq}`, `u-${seq}`, p.cid, p.addrs[1].id).first<{ id: number }>();
    await db().prepare(`UPDATE invoices SET order_id = ? WHERE id = ?`).bind(o!.id, p.ids[0]).run();
    const r = await api("owner", "GET", `${V}/debts/customers/${p.cid}/by-branch`);
    expect(r.body.branches.find((b: any) => b.addressId === p.addrs[1].id).outstanding).toBe(700_000);
    expect(r.body.unassigned.outstanding).toBe(0);
    expect((await api("online_staff", "GET", `${V}/debts/customers/${p.cid}/by-branch`)).status).toBe(403);
    expect((await api("owner", "GET", `${V}/debts/customers/999999/by-branch`)).status).toBe(404);
  });
});

describe("QR thu nợ theo tổng", () => {
  it("chọn hoá đơn → một QR; tiền về đúng số: gạch đúng các hoá đơn đã chọn, phiếu thu 1 lần", async () => {
    const p = await parent([[0, 300_000, "2026-01-01"], [1, 500_000, "2026-01-02"], [1, 800_000, "2026-01-03"]]);
    const r = await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: p.ids[1] }, { invoiceId: p.ids[2] }] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "pending", amount: 1_300_000 });
    expect(r.body.code).toMatch(/^HDS\d{8}$/);
    expect(r.body.qrPayload).toContain("1300000");
    const t = tx(r.body.code, 1_300_000);
    expect((await hook(t)).body).toEqual({ success: true });
    expect(await allocs(p.cid)).toEqual([{ invoice_id: p.ids[1], amount: 500_000 }, { invoice_id: p.ids[2], amount: 800_000 }]);
    expect(await event(t.id)).toMatchObject({ status: "matched", verdict: 1, kind: "b2b", ref_code: r.body.code });
    const g = await api("owner", "GET", `${V}/debts/collect-requests/${r.body.id}`);
    expect(g.body).toMatchObject({ status: "paid", paidAmount: 1_300_000, shortfall: 0, unapplied: 0, qrPayload: null });
    expect(g.body.allocations).toHaveLength(2);
    // gửi lại cùng id → vẫn một phiếu; chuyển lần hai cùng mã → chờ hoàn
    expect((await hook(t)).body).toEqual({ success: true });
    expect(await allocs(p.cid)).toHaveLength(2);
    const t2 = tx(r.body.code, 1_300_000);
    expect((await hook(t2)).body).toEqual({ success: false });
    expect(await event(t2.id)).toMatchObject({ status: "refund_pending", reason: "already_paid" });
  });

  it("mode oldest theo một chi nhánh: chỉ gạch hoá đơn chi nhánh đó, cũ nhất trước; chuyển thiếu → gạch tới hết tiền", async () => {
    const p = await parent([[1, 900_000, "2026-01-01"], [0, 400_000, "2026-01-02"], [0, 600_000, "2026-01-03"]]);
    const r = await post({ customerId: p.cid, mode: "oldest", addressId: p.addrs[0].id });
    expect(r.body.amount).toBe(1_000_000);
    const t = tx(r.body.code, 700_000); // thiếu 300k
    expect((await hook(t)).body).toEqual({ success: true });
    expect(await allocs(p.cid)).toEqual([{ invoice_id: p.ids[1], amount: 400_000 }, { invoice_id: p.ids[2], amount: 300_000 }]);
    const g = await api("owner", "GET", `${V}/debts/collect-requests/${r.body.id}`);
    expect(g.body).toMatchObject({ status: "paid", paidAmount: 700_000, shortfall: 300_000, unapplied: 0 });
    // chi nhánh kia không bị đụng
    const br = await api("owner", "GET", `${V}/debts/customers/${p.cid}/by-branch`);
    expect(br.body.branches.find((b: any) => b.addressId === p.addrs[1].id).outstanding).toBe(900_000);
  });

  it("chuyển dư → phần dư thành số dư có (tiền đã trả chưa gạch)", async () => {
    const p = await parent([[0, 500_000, "2026-01-01"]]);
    const r = await post({ customerId: p.cid, mode: "oldest" });
    const t = tx(r.body.code, 650_000);
    expect((await hook(t)).body).toEqual({ success: true });
    expect(await allocs(p.cid)).toEqual([{ invoice_id: p.ids[0], amount: 500_000 }]);
    const g = await api("owner", "GET", `${V}/debts/collect-requests/${r.body.id}`);
    expect(g.body).toMatchObject({ status: "paid", shortfall: 0, unapplied: 150_000 });
    const rec = await api("owner", "GET", `${V}/debts/receivables?q=Công ty mẹ ${seq}`);
    expect(rec.body.items[0]).toMatchObject({ unapplied: 150_000, credit: 150_000 });
  });

  it("huỷ / hết hạn → tiền về vào danh sách chờ hoàn, không gạch", async () => {
    const p = await parent([[0, 500_000, "2026-01-01"], [0, 200_000, "2026-01-02"]]);
    const a = await post({ customerId: p.cid, mode: "oldest" });
    expect((await api("owner", "POST", `${V}/debts/collect-requests/${a.body.id}/cancel`)).body.status).toBe("cancelled");
    expect((await api("owner", "POST", `${V}/debts/collect-requests/${a.body.id}/cancel`)).status).toBe(409);
    const ta = tx(a.body.code, 700_000);
    expect((await hook(ta)).body).toEqual({ success: false });
    expect(await event(ta.id)).toMatchObject({ status: "refund_pending", reason: "qr_cancelled" });
    const b = await post({ customerId: p.cid, mode: "oldest" });
    await db().prepare(`UPDATE debt_collect_requests SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).bind(b.body.id).run();
    const tb = tx(b.body.code, 700_000);
    expect((await hook(tb)).body).toEqual({ success: false });
    expect(await event(tb.id)).toMatchObject({ status: "refund_pending", reason: "qr_expired" });
    expect(await allocs(p.cid)).toHaveLength(0);
  });

  it("hoá đơn đã được thu ở nơi khác trước khi tiền về → chờ hoàn; hoá đơn chọn đã đổi còn nợ thì chỉ gạch phần còn lại", async () => {
    const p = await parent([[0, 500_000, "2026-01-01"], [1, 400_000, "2026-01-02"]]);
    const r = await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: p.ids[0] }, { invoiceId: p.ids[1] }] });
    // nhân viên thu tay 100k vào HĐ đầu trong lúc chờ
    await api("owner", "POST", `${V}/debts/payments`, { direction: "in", partnerType: "customer", partnerId: p.cid, fundId: 1, amount: 100_000, method: "cash", allocations: [{ invoiceId: p.ids[0], amount: 100_000 }] });
    const t = tx(r.body.code, 900_000);
    expect((await hook(t)).body).toEqual({ success: true });
    const g = await api("owner", "GET", `${V}/debts/collect-requests/${r.body.id}`);
    expect(g.body).toMatchObject({ status: "paid", unapplied: 100_000 });
    // yêu cầu khác: tất cả đã thu hết
    const q = await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: p.ids[0], amount: 100_000 }] }).catch(() => null);
    expect(q?.status).toBe(422); // hoá đơn đã thu đủ không chọn được
  });

  it("kiểm tra đầu vào + quyền", async () => {
    const p = await parent([[0, 500_000, "2026-01-01"]]);
    const other = await parent([[0, 100_000, "2026-01-01"]]);
    expect((await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: other.ids[0] }] })).status).toBe(422);
    expect((await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: p.ids[0], amount: 600_000 }] })).status).toBe(422);
    expect((await post({ customerId: p.cid, mode: "selected", items: [{ invoiceId: p.ids[0] }, { invoiceId: p.ids[0] }] })).status).toBe(422);
    expect((await post({ customerId: p.cid, mode: "oldest", amount: 9_000_000 })).status).toBe(422);
    expect((await post({ customerId: p.cid, mode: "oldest", addressId: other.addrs[0].id })).status).toBe(422);
    expect((await api("warehouse", "POST", `${V}/debts/collect-requests`, { customerId: p.cid, mode: "oldest" })).status).toBe(403);
    await enableSepay({ "sepay.enabled": "0" });
    expect((await post({ customerId: p.cid, mode: "oldest" })).status).toBe(422);
    await enableSepay();
  });
});

describe("sao kê khách mẹ gom theo chi nhánh", () => {
  it("groupBy=branch: dòng hoá đơn có chi nhánh, phiếu thu ghi chi nhánh được gạch, kèm dư nợ từng chi nhánh", async () => {
    const p = await parent([[0, 300_000, "2026-01-01"], [1, 500_000, "2026-01-02"]]);
    await api("owner", "POST", `${V}/debts/payments`, { direction: "in", partnerType: "customer", partnerId: p.cid, fundId: 2, amount: 400_000, method: "transfer" }); // cũ nhất trước: 300k CN1 + 100k CN2
    const r = await api("owner", "GET", `${V}/debts/statements/customer/${p.cid}?groupBy=branch`);
    expect(r.status).toBe(200);
    expect(r.body.lines[0].branch).toMatchObject({ code: p.addrs[0].code });
    const pay = r.body.lines.find((l: any) => l.docType === "payment");
    expect(pay.branches.map((b: any) => [b.code, b.amount]).sort()).toEqual([[p.addrs[0].code, 300_000], [p.addrs[1].code, 100_000]]);
    expect(r.body.byBranch.total).toBe(400_000);
    expect((await api("owner", "GET", `${V}/debts/statements/customer/${p.cid}`)).body.byBranch).toBeUndefined();
  });
});

describe("N7 chấp nhận thiếu một chạm", () => {
  it("thiếu ≤ ngưỡng: xoá nợ ngay lên hoá đơn của yêu cầu; làm lần hai bị chặn; thiếu lớn: chờ duyệt", async () => {
    const p = await parent([[0, 500_000, "2026-01-01"], [1, 400_000, "2026-01-02"]]);
    const r = await post({ customerId: p.cid, mode: "oldest" });
    const t = tx(r.body.code, 870_000); // thiếu 30.000 ≤ 50.000
    expect((await hook(t)).body).toEqual({ success: true });
    const a = await api("accountant", "POST", `${V}/debts/collect-requests/${r.body.id}/accept-shortfall`, { reason: "Khách trừ hàng hỏng" });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: "posted", amount: 30_000 });
    const br = await api("owner", "GET", `${V}/debts/customers/${p.cid}/by-branch`);
    expect(br.body.total).toBe(0);
    expect((await api("owner", "POST", `${V}/debts/collect-requests/${r.body.id}/accept-shortfall`, { reason: "Lại" })).status).toBe(409);
    expect((await api("owner", "GET", `${V}/debts/collect-requests/${r.body.id}`)).body.shortfallAdjustmentId).toBeGreaterThan(0);

    const p2 = await parent([[0, 900_000, "2026-01-01"]]);
    const r2 = await post({ customerId: p2.cid, mode: "oldest" });
    expect((await hook(tx(r2.body.code, 800_000))).body).toEqual({ success: true }); // thiếu 100.000 > 50.000
    const big = await api("accountant", "POST", `${V}/debts/collect-requests/${r2.body.id}/accept-shortfall`, { reason: "Giảm giá theo thoả thuận" });
    expect(big.status).toBe(201);
    expect(big.body.status).toBe("pending_approval");
    expect(big.body.approvalId).toBeGreaterThan(0);
    expect((await api("owner", "GET", `${V}/debts/customers/${p2.cid}/by-branch`)).body.total).toBe(100_000); // chưa xoá cho tới khi duyệt
    // không thiếu → từ chối
    const p3 = await parent([[0, 100_000, "2026-01-01"]]);
    const r3 = await post({ customerId: p3.cid, mode: "oldest" });
    await hook(tx(r3.body.code, 100_000));
    expect((await api("owner", "POST", `${V}/debts/collect-requests/${r3.body.id}/accept-shortfall`, { reason: "abc" })).status).toBe(422);
  });
});
