// Trả hàng sỉ + hoàn tiền mặt/chuyển khoản trong CÙNG MỘT batch (phiếu trả, hoá đơn điều chỉnh, kho, phiếu chi quỹ, công nợ, audit).
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { customerDebtStatus } from "../src/worker/services/debt";
import { vnDate, vnPeriod } from "../src/worker/lib/time";

const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uuid = () => `ds-ht-${Date.now()}-${++seq}`;

beforeAll(async () => {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (930,'HT-BO','Bó hành HT','bo')`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (930,'LOT-HT-BO',930,1,?1,?2,3000,50000000,50000000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,930,5000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

/** Khách + đơn 10 bó (50.000đ), giao đủ; `paid` = số khách trả ngay khi giao (còn lại ghi nợ). */
async function sold(paid: number, qty = 10) {
  const c = await api("owner", "POST", `${V}/customers`, {
    name: `KH hoàn tiền ${++seq}`, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "N", phone: "0900000002", isReceiver: true }], addresses: [{ label: "CN1", address: "1 Lê Lợi", isDefault: true }],
  });
  const o = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.body.id, addressId: c.body.addresses[0].id, deliveryDate: addDays(vnDate(), 1), clientUuid: uuid(), lines: [{ productId: 930, unit: "bo", qty }] });
  expect(o.status).toBe(201);
  const lines = (await api("manager", "GET", `${V}/b2b/orders/${o.body.id}`)).body.lines;
  const pick = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
  const did = pick.body.deliveryId;
  await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "soạn đủ" });
  await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "Ba" });
  const cf = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "T", lines: [{ orderLineId: lines[0].id, deliveredQty: qty }], ...(paid ? { paid: { method: "cash", amount: paid } } : {}) });
  expect(cf.status).toBe(200);
  return { cid: c.body.id as number, oid: o.body.id as number, lineId: lines[0].id as number, invId: cf.body.invoice.id as number };
}
const ret = (s: { oid: number; lineId: number }, qty: number, refund: Record<string, unknown>, role = "manager") =>
  api(role, "POST", `${V}/b2b/orders/${s.oid}/returns`, { lines: [{ orderLineId: s.lineId, qty, unit: "bo", restock: true, reason: "Dập" }], refund });
const count = async (sql: string, ...b: unknown[]) => (await db().prepare(sql).bind(...b).first<{ n: number }>())!.n;
/** Số bản ghi liên quan hoàn tiền của một khách (để so sánh trước/sau khi thất bại). */
const footprint = async (cid: number, oid: number) => ({
  adj: await count(`SELECT COUNT(*) n FROM invoices WHERE order_id = ? AND kind = 'adjustment'`, oid),
  ret: await count(`SELECT COUNT(*) n FROM orders WHERE original_order_id = ? AND kind = 'return'`, oid),
  pay: await count(`SELECT COUNT(*) n FROM debt_payments WHERE partner_id = ? AND partner_type = 'customer'`, cid),
  vch: await count(`SELECT COUNT(*) n FROM cash_vouchers WHERE note LIKE 'Hoàn tiền trả hàng%' AND counterparty = (SELECT name FROM customers WHERE id = ?)`, cid),
  lot: await count(`SELECT qty_on_hand_milli n FROM lots WHERE id = 930`),
  mv: await count(`SELECT COUNT(*) n FROM stock_moves WHERE product_id = 930 AND move_type = 'return'`),
});

describe("trả hàng sỉ: hoàn tiền trong một thao tác", () => {
  it("hoá đơn đã trả đủ: hoàn tiền mặt đúng quỹ + khoản mục HOAN_KH; không còn số dư có treo", async () => {
    const s = await sold(50_000);
    const r = await ret(s, 3, { mode: "cash", fundId: 1 });
    expect(r.status).toBe(201);
    expect(r.body.refund).toMatchObject({ mode: "cash", status: "done", amount: 15_000, debtReduced: 0, fundId: 1 });
    const v = await db().prepare(`SELECT v.direction, v.amount, v.fund_id, c.code cat, v.status FROM cash_vouchers v JOIN cash_categories c ON c.id = v.category_id WHERE v.id = (SELECT cash_voucher_id FROM debt_payments WHERE code = ?)`).bind(r.body.refund.paymentCode).first<any>();
    expect(v).toEqual({ direction: "out", amount: 15_000, fund_id: 1, cat: "HOAN_KH", status: "posted" });
    const st = await customerDebtStatus(db(), s.cid);
    expect(st.invoiceCredit).toBe(0);
    expect(st.balance).toBe(0);
    expect(await count(`SELECT COUNT(*) n FROM audit_log WHERE action IN ('b2b_order.return','debt.customer_refund') AND entity_id IN ((SELECT code FROM orders WHERE id = ?), ?)`, s.oid, r.body.refund.paymentCode)).toBe(2);
  });

  it("chuyển khoản: chọn quỹ ngân hàng; sai loại quỹ (tiền mặt ↔ ngân hàng) → 422, không ghi gì", async () => {
    const s = await sold(50_000);
    const before = await footprint(s.cid, s.oid);
    const bad = await ret(s, 2, { mode: "transfer", fundId: 1 }); // quỹ tiền mặt cho chuyển khoản
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("fund_type_mismatch");
    const bad2 = await ret(s, 2, { mode: "cash", fundId: 2 });
    expect(bad2.body.error.code).toBe("fund_type_mismatch");
    const none = await ret(s, 2, { mode: "cash", fundId: 999 });
    expect(none.body.error.code).toBe("fund_not_found");
    expect(await footprint(s.cid, s.oid)).toEqual(before);
    const ok = await ret(s, 2, { mode: "transfer", fundId: 2 });
    expect(ok.status).toBe(201);
    expect(ok.body.refund).toMatchObject({ status: "done", amount: 10_000, fundId: 2 });
    expect((await db().prepare(`SELECT method FROM debt_payments WHERE code = ?`).bind(ok.body.refund.paymentCode).first<any>()).method).toBe("transfer");
  });

  it("mặc định quỹ theo cách hoàn khi không chọn quỹ", async () => {
    const s = await sold(50_000);
    const r = await ret(s, 1, { mode: "cash" });
    expect(r.body.refund).toMatchObject({ status: "done", amount: 5_000, fundId: 1 });
  });

  it("hoá đơn còn nợ một phần: trừ nợ trước, chi phần còn lại; công nợ về 0", async () => {
    const s = await sold(30_000); // còn nợ 20.000
    const r = await ret(s, 6, { mode: "cash", fundId: 1 }); // trả 30.000
    expect(r.status).toBe(201);
    expect(r.body.refund).toMatchObject({ status: "done", amount: 10_000, debtReduced: 20_000 });
    const st = await customerDebtStatus(db(), s.cid);
    expect(st.outstanding).toBe(0);
    expect(st.invoiceCredit).toBe(0);
    expect((await db().prepare(`SELECT amount FROM cash_vouchers WHERE id = (SELECT cash_voucher_id FROM debt_payments WHERE code = ?)`).bind(r.body.refund.paymentCode).first<any>()).amount).toBe(10_000);
  });

  it("hoá đơn còn nợ lớn hơn giá trị trả: không có tiền để hoàn → 422, không ghi gì", async () => {
    const s = await sold(0); // nợ 50.000
    const before = await footprint(s.cid, s.oid);
    const r = await ret(s, 2, { mode: "cash", fundId: 1 });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("no_credit_to_refund");
    expect(await footprint(s.cid, s.oid)).toEqual(before);
    expect((await ret(s, 2, { mode: "debt" })).status).toBe(201); // trừ công nợ vẫn được
  });

  it("debt / keep_credit giữ nguyên hành vi: không có phiếu chi", async () => {
    const s = await sold(50_000);
    const a = await ret(s, 2, { mode: "keep_credit" });
    expect(a.status).toBe(201);
    expect(a.body.refund).toEqual({ mode: "keep_credit" });
    expect((await customerDebtStatus(db(), s.cid)).invoiceCredit).toBe(10_000);
    expect(await count(`SELECT COUNT(*) n FROM debt_payments WHERE partner_id = ? AND direction = 'out'`, s.cid)).toBe(0);
  });

  it("kỳ đã khoá → 423, không ghi gì", async () => {
    const s = await sold(50_000);
    const before = await footprint(s.cid, s.oid);
    await db().prepare(`INSERT OR REPLACE INTO periods(period, locked_at) VALUES (?, ?)`).bind(vnPeriod(), new Date().toISOString()).run();
    try {
      const r = await ret(s, 2, { mode: "cash", fundId: 1 });
      expect(r.status).toBe(423);
      expect(await footprint(s.cid, s.oid)).toEqual(before);
    } finally {
      await db().prepare(`DELETE FROM periods WHERE period = ?`).bind(vnPeriod()).run();
    }
  });

  it("thất bại giữa chừng (ghi phiếu quỹ lỗi) → cả batch huỷ: không phiếu trả, hoá đơn điều chỉnh, kho, phiếu chi nửa vời", async () => {
    const s = await sold(50_000);
    const before = await footprint(s.cid, s.oid);
    await db().exec(`CREATE TRIGGER test_boom BEFORE INSERT ON cash_vouchers WHEN NEW.note LIKE 'Hoàn tiền trả hàng%' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try {
      const r = await ret(s, 2, { mode: "cash", fundId: 1 });
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(await footprint(s.cid, s.oid)).toEqual(before);
    } finally {
      await db().exec(`DROP TRIGGER test_boom`);
    }
    expect((await ret(s, 2, { mode: "cash", fundId: 1 })).status).toBe(201); // hết lỗi thì làm lại được
  });

  it("thiếu quyền → 403 (kế toán / thủ kho / thu ngân không trả hàng sỉ)", async () => {
    const s = await sold(50_000);
    const before = await footprint(s.cid, s.oid);
    for (const role of ["accountant", "warehouse", "cashier"]) expect((await ret(s, 1, { mode: "cash", fundId: 1 }, role)).status).toBe(403);
    expect(await footprint(s.cid, s.oid)).toEqual(before);
  });

  it("vượt ngưỡng duyệt chi: phiếu trả + hoá đơn điều chỉnh ghi ngay, phiếu chi chờ duyệt; duyệt xong mới chi quỹ", async () => {
    const s = await sold(50_000);
    await db().prepare(`UPDATE settings SET value = '10000' WHERE key = 'approval.cash_out_vnd'`).run();
    try {
      const r = await ret(s, 4, { mode: "cash", fundId: 1 }); // 20.000 > 10.000, manager không có finance.approve
      expect(r.status).toBe(201);
      expect(r.body.refund).toMatchObject({ status: "pending_approval", amount: 20_000 });
      expect(await count(`SELECT COUNT(*) n FROM invoices WHERE order_id = ? AND kind = 'adjustment'`, s.oid)).toBe(1);
      const p = (await db().prepare(`SELECT status, cash_voucher_id FROM debt_payments WHERE code = ?`).bind(r.body.refund.paymentCode).first<any>())!;
      expect(p).toEqual({ status: "pending_approval", cash_voucher_id: null });
      const ap = await api("owner", "POST", `${V}/approvals/${r.body.refund.approvalId}/decide`, { decision: "approved" });
      expect(ap.status).toBe(200);
      const p2 = (await db().prepare(`SELECT status, cash_voucher_id FROM debt_payments WHERE code = ?`).bind(r.body.refund.paymentCode).first<any>())!;
      expect(p2.status).toBe("posted");
      expect(p2.cash_voucher_id).not.toBeNull();
      expect((await customerDebtStatus(db(), s.cid)).invoiceCredit).toBe(0);
    } finally {
      await db().prepare(`UPDATE settings SET value = '5000000' WHERE key = 'approval.cash_out_vnd'`).run();
    }
  });
});
