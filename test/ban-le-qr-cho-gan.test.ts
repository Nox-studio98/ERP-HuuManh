import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { seedShop } from "./shop-helpers";
import { enableSepay, hook, tx } from "./sepay-helpers";

// QR quầy nhận thiếu lần hai vào cùng mã → "khoản chờ gán tay": không tự gạch, không ghi quỹ hai lần, gán vào hoá đơn còn nợ hoặc ghi thu khác.
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uid = () => `uuid-qrg-${Date.now()}-${++seq}`;
const holdBalance = async () =>
  (await db().prepare(`SELECT COALESCE(SUM(CASE WHEN v.direction='in' THEN v.amount ELSE -v.amount END),0) b FROM cash_vouchers v JOIN cash_categories cc ON cc.id = v.category_id WHERE cc.code IN ('CK_CHO_XL','CK_CHO_XL_RA')`).first<any>()).b as number;
const evOf = (sepayId: number) => db().prepare(`SELECT * FROM sepay_events WHERE sepay_id = ?`).bind(sepayId).first<any>();

beforeAll(async () => {
  await seedShop();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli = 900000, qty_on_hand_milli = 900000 WHERE id = 1`).run();
  await enableSepay();
  await db().prepare(`INSERT INTO settings(key, value) VALUES ('pos.retail_credit_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'`).run();
  await db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, credit_limit, payment_terms_days) VALUES (9701,'KL-Q1','retail','Khách nợ QR','0900009701',1,1000000,7)`).run();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 });
});

describe("QR quầy: giao dịch thứ hai vào cùng mã", () => {
  it("nhận thiếu rồi nhận đủ số tiền QR lần hai: lần hai KHÔNG tự gạch QR, thành khoản chờ gán, quỹ ghi mỗi giao dịch một lần", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    const h0 = await holdBalance();
    const t1 = tx(q.code, 60000), t2 = tx(q.code, 100000);
    expect((await hook(t1)).body).toEqual({ success: false });
    expect((await hook(t2)).body).toEqual({ success: false });
    const e2 = await evOf(t2.id);
    expect(e2).toMatchObject({ status: "unmatched", reason: "qr_second_payment", kind: "pos", ref_id: q.id });
    expect(e2.hold_in_voucher_id).not.toBeNull();
    expect(await holdBalance()).toBe(h0 + 160000); // mỗi giao dịch một phiếu, không nhân đôi
    const st = (await api("cashier", "GET", `${V}/pos/qr-requests/${q.id}`)).body;
    expect(st).toMatchObject({ status: "partial", receivedAmount: 60000 }); // QR không bị gạch bởi lần hai
    // gửi lại cùng giao dịch: trả phán quyết cũ, không thêm phiếu
    expect((await hook(t2)).body).toEqual({ success: false });
    expect(await holdBalance()).toBe(h0 + 160000);
  });

  it("QR nhận thiếu đã chốt theo số nhận (paid) rồi nhận thêm lần hai → khoản chờ gán", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q.code, 70000));
    expect((await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/resolve`, { action: "settle" })).status).toBe(200);
    const t2 = tx(q.code, 40000);
    expect((await hook(t2)).body).toEqual({ success: false });
    expect(await evOf(t2.id)).toMatchObject({ status: "unmatched", reason: "qr_second_payment", kind: "pos" });
  });

  it("danh sách khoản chờ gán: quản lý/kế toán xem được, thu ngân bị chặn; có thông tin QR + thu ngân", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 80000 })).body;
    await hook(tx(q.code, 30000));
    const t2 = tx(q.code, 20000);
    await hook(t2);
    expect((await api("cashier", "GET", `${V}/sepay/events?status=pos_waiting`)).status).toBe(403);
    const r = await api("accountant", "GET", `${V}/sepay/events?status=pos_waiting`);
    expect(r.status).toBe(200);
    const row = r.body.items.find((x: any) => x.sepayId === t2.id);
    expect(row).toMatchObject({ reason: "qr_second_payment", qrAmount: 80000, qrReceived: 30000 });
    expect(row.qrCashier).toBeTruthy();
    expect(r.body.summary.posWaiting.count).toBeGreaterThan(0);
    expect((await api("manager", "GET", `${V}/sepay/events?status=pos_waiting`)).status).toBe(200);
  });

  it("gán vào hoá đơn bán lẻ còn nợ: gạch nợ, khoản chờ về 0, gán lần hai bị chặn, thu ngân không gán được", async () => {
    // đơn 200k: trả 100k tiền mặt, ghi nợ 100k
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), customerId: 9701, lines: [{ productId: 1, unit: "kg", qty: 2 }], payments: [{ method: "cash", amount: 100000 }], credit: { amount: 100000 } });
    expect(o.status).toBe(201);
    const inv = (await db().prepare(`SELECT id, code FROM invoices WHERE order_id = ? AND kind='sale'`).bind(o.body.id).first<any>())!;
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q.code, 50000));
    const t2 = tx(q.code, 50000);
    await hook(t2);
    const ev = await evOf(t2.id);
    const hBefore = await holdBalance();
    expect((await api("cashier", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: inv.code, note: "khách chuyển nốt" })).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: "KHONGCO", note: "thử sai mã" })).status).toBe(422);
    const ok = await api("accountant", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: o.body.code, note: "khách chuyển nốt" }); // nhập mã đơn POS
    expect(ok.status).toBe(200);
    expect(await holdBalance()).toBe(hBefore - 50000);
    expect(await evOf(t2.id)).toMatchObject({ status: "matched", reason: "manual", kind: "pos" });
    const paid = (await db().prepare(`SELECT COALESCE(SUM(amount),0) s FROM debt_allocations WHERE invoice_id = ?`).bind(inv.id).first<any>()).s;
    expect(paid).toBe(50000);
    expect((await api("accountant", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: inv.code, note: "lần hai" })).status).toBe(409);
    expect((await db().prepare(`SELECT COALESCE(SUM(amount),0) s FROM debt_allocations WHERE invoice_id = ?`).bind(inv.id).first<any>()).s).toBe(50000);
    // gán song song cùng giao dịch: chỉ một thắng
    const q2 = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q2.code, 30000));
    const t3 = tx(q2.code, 30000);
    await hook(t3);
    const e3 = await evOf(t3.id);
    const res = await Promise.all([1, 2].map(() => api("accountant", "POST", `${V}/sepay/events/${e3.id}/assign`, { kind: "pos", code: inv.code, note: "song song" })));
    expect(res.map((x) => x.status).filter((s) => s === 200)).toHaveLength(1);
    expect((await db().prepare(`SELECT COALESCE(SUM(amount),0) s FROM debt_allocations WHERE invoice_id = ?`).bind(inv.id).first<any>()).s).toBe(80000);
  });

  it("gán vượt số còn nợ bị từ chối; hoá đơn không phải của đơn POS bị từ chối", async () => {
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), customerId: 9701, lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 70000 }], credit: { amount: 30000 } });
    expect(o.status).toBe(201);
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q.code, 10000));
    const t2 = tx(q.code, 50000);
    await hook(t2);
    const ev = await evOf(t2.id);
    const r = await api("accountant", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: o.body.code, note: "thử vượt nợ" });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("amount_exceeds_debt");
    expect((await evOf(t2.id)).status).toBe("unmatched");
  });

  it("ghi thu khác: bỏ qua + chọn khoản mục thu, khoản chờ về 0", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q.code, 40000));
    const t2 = tx(q.code, 25000);
    await hook(t2);
    const ev = await evOf(t2.id);
    const cat = (await db().prepare(`SELECT id FROM cash_categories WHERE direction='in' AND code NOT IN ('CK_CHO_XL','CK_CHO_XL_RA') AND pnl_line <> 'transfer' LIMIT 1`).first<any>())!;
    const h0 = await holdBalance();
    const r = await api("accountant", "POST", `${V}/sepay/events/${ev.id}/resolve`, { action: "ignored", reason: "khách tip thêm", categoryId: cat.id });
    expect(r.status).toBe(200);
    expect(await holdBalance()).toBe(h0 - 25000);
    expect((await evOf(t2.id)).status).toBe("ignored");
    expect((await api("accountant", "POST", `${V}/sepay/events/${ev.id}/resolve`, { action: "ignored", reason: "lần hai", categoryId: cat.id })).status).toBe(409);
  });
});

describe("Danh sách hoá đơn: còn nợ lấy từ server", () => {
  it("debtOutstanding = nợ thật của hoá đơn ghi nợ (giảm khi thu nợ), đơn trả đủ = 0; paid_total chỉ là phần thu lúc bán; không lộ giá vốn", async () => {
    const cash = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 100000 }] });
    const debt = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), customerId: 9701, lines: [{ productId: 1, unit: "kg", qty: 2 }], payments: [{ method: "cash", amount: 50000 }], credit: { amount: 150000 } });
    expect(debt.status).toBe(201);
    const find = async (code: string) => (await api("manager", "GET", `${V}/orders?q=${code}`)).body.items.find((x: any) => x.code === code);
    expect(await find(cash.body.code)).toMatchObject({ debt_outstanding: 0, paid_total: 100000 });
    let row = await find(debt.body.code);
    expect(row).toMatchObject({ debt_outstanding: 150000, paid_total: 50000, total: 200000 });
    expect(JSON.stringify(row)).not.toMatch(/cost/i);
    // thu một phần nợ (QR về sau, kế toán gán) → còn nợ giảm, paid_total giữ nguyên
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    await hook(tx(q.code, 20000));
    const t2 = tx(q.code, 60000);
    await hook(t2);
    const ev = await evOf(t2.id);
    expect((await api("accountant", "POST", `${V}/sepay/events/${ev.id}/assign`, { kind: "pos", code: debt.body.code, note: "thu nợ" })).status).toBe(200);
    row = await find(debt.body.code);
    expect(row).toMatchObject({ debt_outstanding: 90000, paid_total: 50000 });
    // bộ lọc "còn nợ" khớp với số hiển thị
    const open = (await api("manager", "GET", `${V}/orders?debt=open&limit=200`)).body.items;
    expect(open.every((x: any) => x.debt_outstanding > 0)).toBe(true);
    expect(open.some((x: any) => x.code === debt.body.code)).toBe(true);
  });
});
