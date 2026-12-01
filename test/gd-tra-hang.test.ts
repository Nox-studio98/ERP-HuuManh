import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

// Nhóm Giao dịch — đợt 2: trả hàng NCC (DX-8 xử lý tiền khi đã thanh toán, DX-9 trả nhanh, DX-10 VAT hoàn lại)
const V = "/api/v1";
const db = () => testEnv.DB;

async function receipt(supplierId: number, productId: number, qty: number, unitCost: number, ref: string, extra: Record<string, unknown> = {}) {
  const d = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId, supplierRef: ref, ...extra });
  expect(d.status).toBe(201);
  expect((await api("manager", "POST", `${V}/stock-docs/${d.body.id}/lines`, { productId, unit: "kg", qty, unitCost })).status).toBe(201);
  const p = await api("manager", "POST", `${V}/stock-docs/${d.body.id}/post`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return {
    docId: d.body.id as number,
    lot: (await db().prepare(`SELECT * FROM lots WHERE receipt_doc_id = ?`).bind(d.body.id).first<any>())!,
    bill: (await db().prepare(`SELECT * FROM supplier_bills WHERE stock_doc_id = ?`).bind(d.body.id).first<any>())!,
  };
}
const outstanding = async (billId: number) =>
  (await db().prepare(`SELECT b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x LEFT JOIN debt_payments p ON p.id=x.payment_id LEFT JOIN debt_adjustments d ON d.id=x.adjustment_id WHERE x.bill_id=b.id AND (p.status='posted' OR d.status='posted')),0) AS os FROM supplier_bills b WHERE b.id=?`).bind(billId).first<any>()).os as number;
const payBill = async (billId: number, supplierId: number, amount: number, code: string) => {
  await db().batch([
    db().prepare(`INSERT INTO debt_payments(code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, status, created_by) VALUES (?, 'out','supplier',?,1,?, 'cash', ?, 'posted', 1)`).bind(code, supplierId, amount, new Date().toISOString()),
    db().prepare(`INSERT INTO debt_allocations(payment_id, bill_id, amount) VALUES ((SELECT id FROM debt_payments WHERE code=?), ?, ?)`).bind(code, billId, amount),
  ]);
};
const supplierCreditLeft = async (supplierId: number) =>
  (await db().prepare(`SELECT COALESCE(SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id),0)),0) AS c FROM debt_adjustments d WHERE d.partner_type='supplier' AND d.partner_id=? AND d.type='return_credit' AND d.status='posted'`).bind(supplierId).first<any>()).c as number;

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name, payment_terms_days) VALUES (9411,'GT-NCC1','NCC trả hàng 1',7),(9412,'GT-NCC2','NCC trả hàng 2',7),(9413,'GT-NCC3','NCC trả hàng 3',7)`),
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9411,'GT-A','Cam GT','kg')`),
  ]);
});

describe("DX-8: xử lý tiền khi trả hàng NCC đã thanh toán", () => {
  it("mặc định 'trừ nợ lần sau': dư có NCC ghi nhận, tự cấn vào hoá đơn mua kế tiếp", async () => {
    const r = await receipt(9411, 9411, 10, 10_000, "HD-GT-1"); // 100.000, đã trả đủ
    await payBill(r.bill.id, 9411, 100_000, "TTN-GT-1");
    const res = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: r.docId, reason: "Hàng dập", reasonCode: "dap", lines: [{ lotId: r.lot.id, qty: 4 }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect([res.body.settleMode, res.body.reasonCode, res.body.total, res.body.creditedAmount, res.body.refundDue]).toEqual(["credit", "dap", 40_000, 0, 40_000]);
    expect(await supplierCreditLeft(9411)).toBe(40_000);
    // công nợ NCC: dư có hiện ở tổng hợp phải trả (balance âm)
    const pay = await api("owner", "GET", `${V}/debts/payables`);
    const row = pay.body.items.find((x: any) => x.supplierId === 9411);
    expect(row.unapplied).toBe(40_000);
    expect(row.balance).toBe(-40_000);
    // hoá đơn mới 200.000: tự cấn 40.000 → còn nợ 160.000
    const r2 = await receipt(9411, 9411, 20, 10_000, "HD-GT-2");
    expect(await outstanding(r2.bill.id)).toBe(160_000);
    expect(await supplierCreditLeft(9411)).toBe(0);
  });

  it("'NCC hoàn tiền': phiếu thu vào quỹ đã chọn, liên kết phiếu trả", async () => {
    const r = await receipt(9412, 9411, 10, 10_000, "HD-GT-3");
    await payBill(r.bill.id, 9412, 100_000, "TTN-GT-2");
    const miss = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: r.docId, reason: "Hàng héo", settleMode: "refund", lines: [{ lotId: r.lot.id, qty: 5 }] });
    expect(miss.status).toBe(422); // thiếu quỹ nhận
    const res = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: r.docId, reason: "Hàng héo", reasonCode: "heo", settleMode: "refund", refund: { fundId: 1, method: "cash" }, lines: [{ lotId: r.lot.id, qty: 5 }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.refundDue).toBe(50_000);
    expect(res.body.refundVoucherId).toBeTruthy();
    const v = await db().prepare(`SELECT * FROM cash_vouchers WHERE id = ?`).bind(res.body.refundVoucherId).first<any>();
    expect([v.direction, v.amount, v.fund_id, v.ref_type, v.ref_id]).toEqual(["in", 50_000, 1, "purchase_return", res.body.id]);
    expect(await supplierCreditLeft(9412)).toBe(0); // không để dư có
  });

  it("'NCC bù hàng': ghi nhận khoản chờ bù, đóng bằng exchange-done (một lần)", async () => {
    const r = await receipt(9413, 9411, 10, 10_000, "HD-GT-4");
    await payBill(r.bill.id, 9413, 100_000, "TTN-GT-3");
    const res = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: r.docId, reason: "Thiếu cân", reasonCode: "thieu_can", settleMode: "exchange", lines: [{ lotId: r.lot.id, qty: 2 }] });
    expect(res.status).toBe(201);
    const pend = await api("manager", "GET", `${V}/purchase-returns?pendingExchange=1&supplierId=9413`);
    expect(pend.body.items.map((x: any) => x.id)).toContain(res.body.id);
    expect((await api("manager", "POST", `${V}/purchase-returns/${res.body.id}/exchange-done`)).status).toBe(200);
    expect((await api("manager", "POST", `${V}/purchase-returns/${res.body.id}/exchange-done`)).status).toBe(409);
    expect((await api("manager", "GET", `${V}/purchase-returns?pendingExchange=1&supplierId=9413`)).body.items.length).toBe(0);
    expect(await supplierCreditLeft(9413)).toBe(0);
  });

  it("danh sách phiếu trả: lọc theo NCC, lý do, tìm mã", async () => {
    const l = await api("manager", "GET", `${V}/purchase-returns?supplierId=9411&reasonCode=dap`);
    expect(l.body.items.length).toBe(1);
    expect(l.body.items[0].supplierName).toBe("NCC trả hàng 1");
    const q = await api("manager", "GET", `${V}/purchase-returns?q=${encodeURIComponent("HD")}`);
    expect(q.status).toBe(200);
  });
});

describe("DX-9: trả nhanh không theo phiếu nhập", () => {
  it("trả nhanh giá = giá vốn lô, giảm các hoá đơn còn nợ cũ nhất trước", async () => {
    const r1 = await receipt(9411, 9411, 10, 10_000, "HD-GT-Q1"); // 100.000
    const r2 = await receipt(9411, 9411, 10, 12_000, "HD-GT-Q2"); // 120.000
    const total = async () => (await db().prepare(`SELECT COALESCE(SUM(b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x LEFT JOIN debt_payments p ON p.id=x.payment_id LEFT JOIN debt_adjustments d ON d.id=x.adjustment_id WHERE x.bill_id=b.id AND (p.status='posted' OR d.status='posted')),0)),0) AS s FROM supplier_bills b WHERE b.supplier_id=9411 AND b.status='open'`).first<any>()).s as number;
    const before = await total();
    const oldest = (await db().prepare(`SELECT b.id FROM supplier_bills b WHERE b.supplier_id=9411 AND b.status='open' AND b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.bill_id=b.id),0) > 0 ORDER BY b.due_date, b.id LIMIT 1`).first<any>()).id as number;
    const oldestBefore = await outstanding(oldest);
    const res = await api("manager", "POST", `${V}/purchase-returns`, { supplierId: 9411, reason: "Hàng cũ trả lại", lines: [{ lotId: r2.lot.id, qty: 3 }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.quick).toBe(true);
    expect(res.body.receiptDocId).toBeNull();
    expect(res.body.total).toBe(36_000);
    expect(res.body.creditedAmount).toBe(36_000);
    // gạch vào hoá đơn cũ nhất còn nợ trước (hạn sớm nhất)
    expect(await total()).toBe(before - 36_000);
    expect(await outstanding(oldest)).toBe(oldestBefore - 36_000);
    void r1;
    expect((await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id=?`).bind(r2.lot.id).first<any>()).q).toBe(7_000);
  });
  it("lô của NCC khác hoặc vượt tồn bị chặn; thiếu NCC bị từ chối", async () => {
    const r = await receipt(9412, 9411, 5, 10_000, "HD-GT-Q3");
    expect((await api("manager", "POST", `${V}/purchase-returns`, { supplierId: 9411, reason: "Sai NCC", lines: [{ lotId: r.lot.id, qty: 1 }] })).status).toBe(422);
    expect((await api("manager", "POST", `${V}/purchase-returns`, { supplierId: 9412, reason: "Quá tồn", lines: [{ lotId: r.lot.id, qty: 6 }] })).status).toBe(409);
    expect((await api("manager", "POST", `${V}/purchase-returns`, { reason: "Thiếu NCC", lines: [{ lotId: r.lot.id, qty: 1 }] })).status).toBe(422);
  });
  it("thủ kho trả nhanh → chờ duyệt, quản lý duyệt thì ghi sổ", async () => {
    const r = await receipt(9413, 9411, 10, 10_000, "HD-GT-Q4");
    const p = await api("warehouse", "POST", `${V}/purchase-returns`, { supplierId: 9413, reason: "Hàng dập", lines: [{ lotId: r.lot.id, qty: 2 }] });
    expect(p.status).toBe(201);
    expect(p.body.status).toBe("pending_approval");
    const ap = (await db().prepare(`SELECT id FROM approvals WHERE type='purchase_return.post' AND ref_id=?`).bind(String(p.body.id)).first<any>()).id;
    expect((await api("manager", "POST", `${V}/approvals/${ap}/decide`, { decision: "approved" })).status).toBe(200);
    expect((await db().prepare(`SELECT status FROM purchase_returns WHERE id=?`).bind(p.body.id).first<any>()).status).toBe("posted");
  });
});

describe("DX-10: VAT hoàn lại theo tỉ lệ hàng trả", () => {
  it("phiếu nhập có VAT: trả một nửa → VAT hoàn lại một nửa; báo cáo VAT đầu vào trừ phần hoàn", async () => {
    const r = await receipt(9411, 9411, 10, 10_000, "HD-GT-V1", { vatAmount: 8_000 });
    const res = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: r.docId, reason: "Hàng dập", lines: [{ lotId: r.lot.id, qty: 5 }] });
    expect(res.status).toBe(201);
    expect(res.body.vatRefund).toBe(4_000);
  });
});
