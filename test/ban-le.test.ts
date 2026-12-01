import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv, PASSWORD } from "./helpers";
import { seedSales } from "./seed-sales";
import { seedShop } from "./shop-helpers";
import { ACCOUNT, enableSepay, hook, tx } from "./sepay-helpers";

// Nhóm Bán lẻ (giai đoạn A): ghi chú dòng/bì/tiền khách đưa, PIN duyệt, thu/chi két, mệnh giá + nộp két, xem trước huỷ + huỷ hàng loạt, QR thiếu/thủ công.
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uid = () => `uuid-bl-${Date.now()}-${++seq}`;
const set = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
const line = (qty: number, extra: object = {}) => ({ productId: 1, unit: "kg", qty, ...extra }); // 100.000đ/kg
let cashierShift: number;

beforeAll(async () => {
  await seedShop();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli = 900000, qty_on_hand_milli = 900000 WHERE id = 1`).run();
  await enableSepay();
  cashierShift = (await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 500000, denoms: { "500000": 1 } })).body.shift.id;
  await api("manager", "POST", `${V}/shifts/open`, { openingCash: 0 });
});

describe("N2/N3/N4/N5: dòng hàng và tiền khách đưa", () => {
  it("lưu ghi chú dòng, lý do giảm giá, tiền khách đưa; phiếu in có lô + HSD", async () => {
    const o = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), lines: [line(1, { note: "chọn quả to", discount: 5000, discountReason: "khách quen" })], payments: [{ method: "cash", amount: 100000 }],
    });
    expect(o.status).toBe(201);
    expect(o.body.lines[0]).toMatchObject({ note: "chọn quả to", discount_reason: "khách quen", tare_milli: 0 });
    expect(o.body.payments[0]).toMatchObject({ amount: 95000, tendered: 100000 }); // tiền thừa 5.000
    expect(o.body.change).toBe(5000);
    const r = await api("cashier", "GET", `${V}/pos/receipt/${o.body.id}`);
    expect(r.body.lines[0].note).toBe("chọn quả to");
    expect(r.body.lines[0].lots[0].code).toBe("LOT-TAO-1");
    expect(r.body.lines[0].lots[0].expiresAt).toBeTruthy();
    // lý do chỉ lưu khi có giảm giá
    const o2 = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1, { discountReason: "x" })], payments: [{ method: "card", amount: 100000 }] });
    expect(o2.body.lines[0].discount_reason).toBeNull();
    const long = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1, { note: "x".repeat(201) })], payments: [{ method: "card", amount: 100000 }] });
    expect(long.status).toBe(422);
  });

  it("bì: chỉ khi bật cài đặt; lưu bì; quản trị tạo loại bì", async () => {
    const body = (n: number) => ({ clientUuid: uid(), lines: [line(1, { tareMilli: n })], payments: [{ method: "card", amount: 100000 }] });
    const off = await api("cashier", "POST", `${V}/pos/orders`, body(30));
    expect(off.status).toBe(422);
    expect(off.body.error.code).toBe("tare_disabled");
    await set("pos.tare_enabled", "1");
    const on = await api("cashier", "POST", `${V}/pos/orders`, body(30));
    expect(on.status).toBe(201);
    expect(on.body.lines[0].tare_milli).toBe(30);
    const t = await api("cashier", "GET", `${V}/tare-types`);
    expect(t.body.enabled).toBe(true);
    expect(t.body.items.length).toBeGreaterThanOrEqual(4);
    expect((await api("cashier", "POST", `${V}/tare-types`, { name: "Hộp X", tareMilli: 45 })).status).toBe(403);
    const mk = await api("owner", "POST", `${V}/tare-types`, { name: "Hộp X", tareMilli: 45 });
    expect(mk.status).toBe(201);
    expect((await api("owner", "POST", `${V}/tare-types`, { name: "Hộp X", tareMilli: 45 })).status).toBe(409);
  });
});

describe("N6: duyệt bằng PIN tại quầy", () => {
  const discounted = (u: string, extra: object = {}) => ({ clientUuid: u, lines: [line(2, { discount: 100000 })], payments: [{ method: "cash", amount: 100000 }], ...extra });
  it("đặt PIN cần đúng mật khẩu; thu ngân thấy danh sách người duyệt", async () => {
    expect((await api("cashier", "PUT", `${V}/approval-pin`, { pin: "1234", password: PASSWORD })).status).toBe(403); // không có quyền duyệt
    expect((await api("manager", "PUT", `${V}/approval-pin`, { pin: "12", password: PASSWORD })).status).toBe(422);
    expect((await api("manager", "PUT", `${V}/approval-pin`, { pin: "1234", password: "sai" })).status).toBe(403);
    expect((await api("manager", "PUT", `${V}/approval-pin`, { pin: "246810", password: PASSWORD })).status).toBe(200);
    const ap = await api("cashier", "GET", `${V}/pos/pin-approvers`);
    expect(ap.body.items.map((x: any) => x.name)).toContain("Test manager");
    const row = await db().prepare(`SELECT pin_hash FROM approval_pins WHERE user_id = 2`).first<any>();
    expect(row.pin_hash).not.toContain("246810");
  });

  it("giảm giá vượt ngưỡng → thu ngân gửi PIN quản lý → bán được bằng phiếu đã duyệt (dùng một lần), có nhật ký", async () => {
    const u = uid();
    const r1 = await api("cashier", "POST", `${V}/pos/orders`, discounted(u));
    expect(r1.status).toBe(409);
    const aid = r1.body.error.details.approvalId;
    const bad = await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "000000" });
    expect(bad.status).toBe(403);
    expect((await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 3, pin: "246810" })).status).toBe(403); // không phải người duyệt
    expect((await api("manager", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "246810" })).status).toBe(403); // không phải người yêu cầu
    const ok = await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "246810" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: "approved", decided_by: 2 });
    const sale = await api("cashier", "POST", `${V}/pos/orders`, discounted(u, { approvalId: aid }));
    expect(sale.status).toBe(201);
    const again = await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "246810" });
    expect(again.status).toBe(409);
    const log = await db().prepare(`SELECT user_id, after_json FROM audit_log WHERE action = 'approval.approved' AND entity_id = ?`).bind(String(aid)).first<any>();
    expect(log.user_id).toBe(2);
    expect(JSON.parse(log.after_json)).toMatchObject({ viaPin: true, approverId: 2, cashierId: 3 });
  });

  it("sai PIN 5 lần khoá 15 phút (kể cả nhập đúng sau đó)", async () => {
    const r1 = await api("cashier", "POST", `${V}/pos/orders`, discounted(uid()));
    const aid = r1.body.error.details.approvalId;
    for (let i = 0; i < 5; i++) expect((await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "111111" })).status).toBe(403);
    const locked = await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "246810" });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe("pin_locked");
    await db().prepare(`UPDATE approval_pins SET locked_until = '2020-01-01T00:00:00Z' WHERE user_id = 2`).run(); // hết hạn khoá
    expect((await api("cashier", "POST", `${V}/approvals/${aid}/pin-decide`, { approverId: 2, pin: "246810" })).status).toBe(200);
    expect((await db().prepare(`SELECT failed FROM approval_pins WHERE user_id = 2`).first<any>()).failed).toBe(0);
  });

  it("tắt cài đặt → không duyệt bằng PIN", async () => {
    await set("pos.approval_pin_enabled", "0");
    const r1 = await api("cashier", "POST", `${V}/pos/orders`, discounted(uid()));
    const x = await api("cashier", "POST", `${V}/approvals/${r1.body.error.details.approvalId}/pin-decide`, { approverId: 2, pin: "246810" });
    expect(x.status).toBe(422);
    expect((await api("cashier", "GET", `${V}/pos/pin-approvers`)).body.enabled).toBe(false);
    await set("pos.approval_pin_enabled", "1");
  });
});

describe("N9: thu/chi két trong ca", () => {
  const cash = async () => (await api("cashier", "GET", `${V}/shifts/${cashierShift}/cash-moves`)).body;
  it("chi nhỏ tự làm; tiền mặt dự kiến giảm; không chi quá két", async () => {
    const r = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "petty", amount: 30000, reason: "mua túi nilon" });
    expect(r.status).toBe(201);
    expect(r.body.code).toMatch(/^PC/);
    const list = await cash();
    expect(list.items.some((x: any) => x.amount === 30000 && x.direction === "out")).toBe(true);
    const huge = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "petty", amount: 50_000_000, reason: "quá két" });
    expect(huge.status).toBe(422);
    expect(huge.body.error.code).toBe("exceeds_drawer");
  });
  it("chi vượt ngưỡng cần PIN quản lý; thu bổ sung két cộng vào dự kiến; chỉ người mở ca", async () => {
    await set("approval.shift_cash_out_vnd", "100000");
    const need = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "advance", amount: 200000, reason: "tạm ứng cho Hải" });
    expect(need.status).toBe(409);
    expect(need.body.error.code).toBe("approval_required");
    const bad = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "advance", amount: 200000, reason: "tạm ứng cho Hải", approverId: 2, pin: "999999" });
    expect(bad.status).toBe(403);
    const ok = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "advance", amount: 200000, reason: "tạm ứng cho Hải", approverId: 2, pin: "246810" });
    expect(ok.status).toBe(201);
    const v = await db().prepare(`SELECT approved_by, created_by FROM cash_vouchers WHERE code = ?`).bind(ok.body.code).first<any>();
    expect(v).toMatchObject({ approved_by: 2, created_by: 3 });
    const inn = await api("cashier", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "float_in", amount: 100000, reason: "đổi tiền lẻ" });
    expect(inn.status).toBe(201);
    expect(inn.body.expectedCash).toBeGreaterThan(ok.body.expectedCash);
    expect((await api("manager", "POST", `${V}/shifts/${cashierShift}/cash-moves`, { kind: "petty", amount: 1000, reason: "người khác" })).status).toBe(403);
    await set("approval.shift_cash_out_vnd", "500000");
  });
  it("cảnh báo ca mở lâu: báo một lần", async () => {
    const { staleShiftAlerts } = await import("../src/worker/services/shift-cash");
    expect((await staleShiftAlerts(testEnv)).length).toBe(0);
    const far = new Date(Date.now() + 20 * 3600_000);
    const first = await staleShiftAlerts(testEnv, far);
    expect(first.map((s) => s.id)).toContain(cashierShift);
    expect((await staleShiftAlerts(testEnv, far)).length).toBe(0);
    const logs = await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action = 'shift.stale_alert' AND entity_id = ?`).bind(String(cashierShift)).first<any>();
    expect(logs.n).toBe(1);
  });
});

describe("N7/N10: xem trước huỷ và huỷ hàng loạt", () => {
  it("xem trước hậu quả; huỷ hàng loạt báo từng đơn", async () => {
    const mk = async (pay: object[]) => (await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1)], payments: pay })).body;
    const a = await mk([{ method: "cash", amount: 60000 }, { method: "card", amount: 40000 }]);
    const b = await mk([{ method: "cash", amount: 100000 }]);
    const c3 = await mk([{ method: "cash", amount: 100000 }]);
    const pv = await api("cashier", "GET", `${V}/orders/${a.id}/void-preview`);
    expect(pv.status).toBe(403); // thu ngân không có pos.void
    const p = await api("manager", "GET", `${V}/orders/${a.id}/void-preview`);
    expect(p.status).toBe(200);
    expect(p.body.voidable).toBe(true);
    expect(p.body.money.cash).toMatchObject({ amount: 60000, shiftId: cashierShift });
    expect(p.body.money.manualRefund).toEqual([{ method: "card", amount: 40000 }]);
    expect(p.body.stock[0]).toMatchObject({ lotCode: "LOT-TAO-1", qtyMilli: 1000 });
    await api("manager", "POST", `${V}/orders/${c3.id}/void`, { reason: "nhập nhầm" });
    const pv2 = await api("manager", "GET", `${V}/orders/${c3.id}/void-preview`);
    expect(pv2.body).toMatchObject({ voidable: false, blocker: { code: "not_voidable" } });
    const stockBefore = (await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = 1`).first<any>()).q;
    const bulk = await api("manager", "POST", `${V}/orders/void/bulk`, { ids: [a.id, b.id, c3.id, 99999], reason: "nhập nhầm cả loạt" });
    expect(bulk.status).toBe(200);
    expect(bulk.body).toMatchObject({ requested: 4, ok: 2, failed: 2 });
    expect(bulk.body.results.find((r: any) => r.id === c3.id).code).toBe("not_voidable");
    expect(bulk.body.results.find((r: any) => r.id === 99999).code).toBe("order_not_found");
    const stockAfter = (await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = 1`).first<any>()).q;
    expect(stockAfter - stockBefore).toBe(2000);
    expect((await api("cashier", "POST", `${V}/orders/void/bulk`, { ids: [1], reason: "abc" })).status).toBe(403);
    expect((await api("manager", "POST", `${V}/orders/void/bulk`, { ids: Array.from({ length: 51 }, (_, i) => i + 1), reason: "abc" })).status).toBe(422);
  });
});

describe("N12: lọc hoá đơn nâng cao", () => {
  it("tìm theo ghi chú hàng, mã hàng, mã HĐ; lọc công nợ", async () => {
    const o = await api("manager", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1, { note: "chín mềm-zz" })], payments: [{ method: "cash", amount: 100000 }] });
    const q = async (qs: string) => (await api("manager", "GET", `${V}/orders?${qs}`)).body.items.map((x: any) => x.id);
    expect(await q("lineNote=chín%20mềm-zz")).toEqual([o.body.id]);
    expect(await q("product=TAO&code=" + o.body.code)).toEqual([o.body.id]);
    expect(await q("lineNote=khong-co")).toEqual([]);
    expect(await q("debt=open")).not.toContain(o.body.id);
    expect(await q("trackingNo=ZZZ")).toEqual([]);
    expect(await q("delivery=any")).not.toContain(o.body.id);
  });
});

describe("N8: mệnh giá, giữ lại két và nộp két khi đóng ca", () => {
  it("bảng kê phải khớp; nộp (đếm − giữ lại) bằng cặp phiếu chuyển quỹ cùng batch; ca sau gợi ý tiền giữ lại", async () => {
    const mgr = (await api("manager", "GET", `${V}/shifts/current`)).body.shift;
    expect((await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 500, denoms: { "500": 1 } })).status).toBe(409); // đã có ca mở
    expect(mgr).toBeTruthy();
    // đếm: 1 tờ 500k + 2 tờ 200k = 900k (khác dự kiến → cần lý do)
    const df = await api("cashier", "GET", `${V}/shifts/deposit-funds`);
    expect(df.body.items.map((f: any) => f.id)).toEqual([2]);
    const mismatch = await api("cashier", "POST", `${V}/shifts/${cashierShift}/close`, { countedCash: 900000, denoms: { "500000": 1, "200000": 1 }, diffReason: "đếm" });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error.code).toBe("denoms_mismatch");
    const noFund = await api("cashier", "POST", `${V}/shifts/${cashierShift}/close`, { countedCash: 900000, denoms: { "500000": 1, "200000": 2 }, keptCash: 500000, diffReason: "đếm lệch" });
    expect(noFund.body.error.code).toBe("deposit_fund_required");
    const sameFund = await api("cashier", "POST", `${V}/shifts/${cashierShift}/close`, { countedCash: 900000, keptCash: 500000, depositFundId: 1, diffReason: "đếm lệch" });
    expect(sameFund.body.error.code).toBe("fund_not_found");
    const over = await api("cashier", "POST", `${V}/shifts/${cashierShift}/close`, { countedCash: 900000, keptCash: 950000, diffReason: "đếm lệch" });
    expect(over.body.error.code).toBe("kept_exceeds_counted");
    const ok = await api("cashier", "POST", `${V}/shifts/${cashierShift}/close`, { countedCash: 900000, denoms: { "500000": 1, "200000": 2 }, keptCash: 500000, depositFundId: 2, diffReason: "đếm lệch so với dự kiến" });
    expect(ok.status).toBe(200);
    const sh = await db().prepare(`SELECT kept_cash, closing_denoms_json, deposit_transfer_id, opening_denoms_json FROM shifts WHERE id = ?`).bind(cashierShift).first<any>();
    expect(sh.kept_cash).toBe(500000);
    expect(JSON.parse(sh.closing_denoms_json)).toEqual({ "500000": 1, "200000": 2 });
    expect(JSON.parse(sh.opening_denoms_json)).toEqual({ "500000": 1 });
    const t = await db().prepare(`SELECT from_fund_id, to_fund_id, amount, status FROM fund_transfers WHERE id = ?`).bind(sh.deposit_transfer_id).first<any>();
    expect(t).toMatchObject({ from_fund_id: 1, to_fund_id: 2, amount: 400000, status: "posted" });
    const vs = (await db().prepare(`SELECT direction, fund_id, amount FROM cash_vouchers WHERE ref_type = 'fund_transfer' AND ref_id = ?`).bind(sh.deposit_transfer_id).all<any>()).results;
    expect(vs).toHaveLength(2);
    const last = await api("cashier", "GET", `${V}/shifts/last`);
    expect(last.body.shift.keptCash).toBe(500000);
    expect((await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 500000, denoms: { "500000": 1 } })).status).toBe(201);
  });
  it("giữ lại toàn bộ (không nộp) → không tạo chuyển quỹ", async () => {
    const cur = (await api("cashier", "GET", `${V}/shifts/current`)).body.shift;
    const r = await api("cashier", "POST", `${V}/shifts/${cur.id}/close`, { countedCash: 500000, diffReason: "đếm lại khớp thực tế" });
    expect(r.status).toBe(200);
    const sh = await db().prepare(`SELECT kept_cash, deposit_transfer_id FROM shifts WHERE id = ?`).bind(cur.id).first<any>();
    expect(sh).toMatchObject({ kept_cash: 500000, deposit_transfer_id: null });
  });
});

describe("N1: QR quầy nhận thiếu / xác nhận thủ công", () => {
  beforeAll(async () => {
    await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 });
  });
  it("nhận thiếu: trạng thái partial; chốt theo số đã nhận + thu nốt tiền mặt; tiền không nhân đôi", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    const t = tx(q.code, 70000);
    expect((await hook(t)).body).toEqual({ success: false });
    const st = (await api("cashier", "GET", `${V}/pos/qr-requests/${q.id}`)).body;
    expect(st).toMatchObject({ status: "partial", receivedAmount: 70000, shortfall: 30000 });
    expect((await api("manager", "POST", `${V}/pos/qr-requests/${q.id}/resolve`, { action: "settle" })).status).toBe(404);
    const rs = await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/resolve`, { action: "settle" });
    expect(rs.body).toMatchObject({ status: "paid", amount: 70000, shortfall: 30000 });
    expect((await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/resolve`, { action: "settle" })).status).toBe(409);
    const holdBefore = (await db().prepare(`SELECT COALESCE(SUM(CASE WHEN v.direction='in' THEN v.amount ELSE -v.amount END),0) b FROM cash_vouchers v JOIN cash_categories cc ON cc.id = v.category_id WHERE cc.code IN ('CK_CHO_XL','CK_CHO_XL_RA')`).first<any>()).b;
    const sale = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1)], payments: [{ method: "qr", amount: 70000, qrRequestId: q.id }, { method: "cash", amount: 30000 }] });
    expect(sale.status).toBe(201);
    const holdAfter = (await db().prepare(`SELECT COALESCE(SUM(CASE WHEN v.direction='in' THEN v.amount ELSE -v.amount END),0) b FROM cash_vouchers v JOIN cash_categories cc ON cc.id = v.category_id WHERE cc.code IN ('CK_CHO_XL','CK_CHO_XL_RA')`).first<any>()).b;
    expect(holdBefore - holdAfter).toBe(70000); // khoản chờ về 0 cho giao dịch này
  });
  it("nhận thiếu → huỷ mã giữ tiền ở khoản chờ", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 50000 })).body;
    await hook(tx(q.code, 20000));
    expect((await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/resolve`, { action: "cancel" })).body.status).toBe("cancelled");
    expect((await api("cashier", "GET", `${V}/pos/qr-requests/${q.id}`)).body.status).toBe("cancelled");
  });
  it("xác nhận thủ công: cần quản lý (hoặc PIN) + mã tham chiếu + lý do; thanh toán được; giao dịch thật về thì tự khớp không ghi quỹ hai lần", async () => {
    const q = (await api("cashier", "POST", `${V}/pos/qr-requests`, { amount: 100000 })).body;
    const bodyOk = { reason: "SePay chậm, đã thấy tiền trong app NH", bankRef: "FT9999" };
    expect((await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/manual-confirm`, bodyOk)).status).toBe(409);
    expect((await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/manual-confirm`, { ...bodyOk, approverId: 2, pin: "000000" })).status).toBe(403);
    const ok = await api("cashier", "POST", `${V}/pos/qr-requests/${q.id}/manual-confirm`, { ...bodyOk, approverId: 2, pin: "246810" });
    expect(ok.status).toBe(200);
    expect((await api("cashier", "GET", `${V}/pos/qr-requests/${q.id}`)).body).toMatchObject({ status: "paid", manual: true });
    const sale = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1)], payments: [{ method: "qr", amount: 100000, qrRequestId: q.id }] });
    expect(sale.status).toBe(201);
    const un = await api("manager", "GET", `${V}/pos/qr-requests/manual/unmatched`);
    expect(un.body.items.find((x: any) => x.id === q.id)).toMatchObject({ bankRef: "FT9999", orderId: sale.body.id });
    expect((await api("cashier", "GET", `${V}/pos/qr-requests/manual/unmatched`)).status).toBe(403);
    const bankBefore = (await db().prepare(`SELECT COUNT(*) n FROM cash_vouchers WHERE ref_type = 'sepay_event'`).first<any>()).n;
    const real = tx(q.code, 100000);
    expect((await hook(real)).body).toEqual({ success: true });
    const evRow = await db().prepare(`SELECT status, kind, ref_id FROM sepay_events WHERE sepay_id = ?`).bind(real.id).first<any>();
    expect(evRow).toMatchObject({ status: "matched", kind: "pos", ref_id: q.id });
    expect((await db().prepare(`SELECT COUNT(*) n FROM cash_vouchers WHERE ref_type = 'sepay_event'`).first<any>()).n).toBe(bankBefore);
    expect((await api("manager", "GET", `${V}/pos/qr-requests/manual/unmatched`)).body.items.find((x: any) => x.id === q.id)).toBeUndefined();
  });
  it("quản lý tự xác nhận không cần PIN; tắt cài đặt thì từ chối", async () => {
    const mq = (await api("manager", "POST", `${V}/shifts/open`, { openingCash: 0 }));
    expect(mq.status === 201 || mq.status === 409).toBe(true);
    const q = (await api("manager", "POST", `${V}/pos/qr-requests`, { amount: 40000 })).body;
    await set("pos.manual_qr_confirm_enabled", "0");
    expect((await api("manager", "POST", `${V}/pos/qr-requests/${q.id}/manual-confirm`, { reason: "abc", bankRef: "FT1234" })).status).toBe(422);
    await set("pos.manual_qr_confirm_enabled", "1");
    expect((await api("manager", "POST", `${V}/pos/qr-requests/${q.id}/manual-confirm`, { reason: "abc", bankRef: "FT1234" })).status).toBe(200);
    void ACCOUNT;
  });
});

describe("M20: sổ quỹ có số dư luỹ kế", () => {
  it("đầu kỳ + thu − chi = tồn quỹ khớp /funds; thu ngân không xem được", async () => {
    const day = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const led = await api("owner", "GET", `${V}/funds/1/ledger?from=${day}&to=${day}`);
    expect(led.status).toBe(200);
    expect(led.body.opening + led.body.totalIn - led.body.totalOut).toBe(led.body.closing);
    const funds = (await api("owner", "GET", `${V}/funds`)).body.items.find((f: any) => f.id === 1);
    expect(led.body.closing).toBe(funds.balance);
    const last = led.body.items[led.body.items.length - 1];
    expect(last.balance).toBe(led.body.closing);
    expect(led.body.items.some((r: any) => r.source === "payment")).toBe(true);
    expect((await api("cashier", "GET", `${V}/funds/1/ledger?from=${day}&to=${day}`)).status).toBe(403);
    expect((await api("owner", "GET", `${V}/funds/999/ledger?from=${day}&to=${day}`)).status).toBe(404);
  });
});

describe("P4: sắp xếp hoá đơn", () => {
  it("sort=asc trả đơn cũ nhất trước, phân trang theo con trỏ không lặp", async () => {
    const all = (await api("manager", "GET", `${V}/orders?limit=200`)).body.items.map((x: any) => x.id);
    const asc = (await api("manager", "GET", `${V}/orders?sort=asc&limit=2`)).body;
    expect(asc.items.map((x: any) => x.id)).toEqual([...all].reverse().slice(0, 2));
    const next = (await api("manager", "GET", `${V}/orders?sort=asc&limit=2&cursor=${asc.nextCursor}`)).body;
    expect(next.items[0].id).toBeGreaterThan(asc.items[1].id);
  });
});

describe("Ví điện tử trên POS", () => {
  it("thanh toán một phần bằng ví: ghi payment vào quỹ ví (không phải quỹ tiền mặt), thấy trong tổng kết ca; tiền thừa chỉ từ tiền mặt", async () => {
    await db().prepare(`INSERT OR IGNORE INTO funds(id, store_id, code, name, type) VALUES (918, 1, 'VI-TEST', 'Ví điện tử thử', 'ewallet')`).run();
    await db().prepare(`UPDATE funds SET active = 0 WHERE type = 'ewallet' AND id <> 918`).run();
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1)], payments: [{ method: "cash", amount: 40000 }, { method: "ewallet", amount: 60000 }] });
    expect(o.status).toBe(201);
    const pays = (await db().prepare(`SELECT method, amount, fund_id FROM payments WHERE order_id = ? ORDER BY id`).bind(o.body.id).all()).results as any[];
    expect(pays.find((p) => p.method === "ewallet")).toMatchObject({ amount: 60000, fund_id: 918 });
    expect(pays.find((p) => p.method === "cash")!.fund_id).not.toBe(918);
    const sid = (await db().prepare(`SELECT shift_id FROM orders WHERE id = ?`).bind(o.body.id).first<{ shift_id: number }>())!.shift_id;
    const sum = await api("owner", "GET", `${V}/shifts/${sid}/summary`);
    expect(sum.status).toBe(200);
    expect(sum.body.byPayment.find((r: any) => r.method === "ewallet")?.net).toBeGreaterThanOrEqual(60000);
    // thanh toán ví vượt tổng: máy chủ từ chối (chỉ tiền mặt được thừa)
    const over = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [line(1)], payments: [{ method: "ewallet", amount: 150000 }] });
    expect(over.status).toBe(422);
  });
});
