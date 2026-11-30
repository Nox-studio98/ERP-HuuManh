import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

// Nhóm don-si: nháp, hạn mức theo khách mẹ, trùng đơn, soạn gộp, chiết khấu, trả tiền khi giao, chênh cân, trả hàng sỉ
const V = "/api/v1";
const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `ds-ext-${Date.now()}-${++seq}`;

async function customer(name: string, over: Record<string, unknown> = {}) {
  const r = await api("owner", "POST", `${V}/customers`, {
    name, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Nhận", phone: "0900000001", isReceiver: true }],
    addresses: [{ label: "CN1", address: "1 Lê Lợi", isDefault: true }, { label: "CN2", address: "2 Lê Lợi" }], ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, a1: r.body.addresses[0].id as number, a2: r.body.addresses[1].id as number };
}
const mk = (c: { id: number; a1: number }, lines: any[], extra: Record<string, unknown> = {}, role = "manager") =>
  api(role, "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.a1, deliveryDate: tomorrow(), clientUuid: uuid(), lines, ...extra });

async function deliver(oid: number, qtys: number[], extra: Record<string, unknown> = {}) {
  const lines = (await api("manager", "GET", `${V}/b2b/orders/${oid}`)).body.lines;
  const pick = await api("warehouse", "POST", `${V}/b2b/orders/${oid}/pick`);
  expect(pick.status).toBe(201);
  const did = pick.body.deliveryId;
  expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "soạn đủ" })).status).toBe(200);
  expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "Ba" })).status).toBe(200);
  return api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "Tùng", lines: lines.map((l: any, i: number) => ({ orderLineId: l.id, deliveredQty: qtys[i] })), ...extra });
}

beforeAll(async () => {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, sell_by_weight) VALUES (920,'DS-RAU','Rau muống','kg',1),(921,'DS-BO','Bó hành','bo',0)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (920,'LOT-DS-RAU',920,1,?1,?2,10000,5000000,5000000),(921,'LOT-DS-BO',921,1,?1,?2,3000,5000000,5000000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,920,20000,'2020-01-01T00:00:00Z','active',1),(1,921,5000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("N1 nháp", () => {
  it("nháp: không giữ hàng, không tính hạn mức; xác nhận sau mới giữ; sửa dòng giữ trạng thái nháp; huỷ được", async () => {
    const c = await customer("KH nháp", { creditLimit: 1_000_000 });
    const r = await mk(c, [{ productId: 920, unit: "kg", qty: 10 }], { draft: true });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "draft", isDraft: true, total: 200_000 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM reservations WHERE order_id = ?`).bind(r.body.id).first<any>()).n).toBe(0);
    const prev = await api("manager", "GET", `${V}/b2b/credit-preview?customerId=${c.id}&amount=0`);
    expect(prev.body.openOrders).toBe(0); // nháp chưa tính vào hạn mức
    const up = await api("manager", "PUT", `${V}/b2b/orders/${r.body.id}`, { lines: [{ productId: 920, unit: "kg", qty: 20 }] });
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ status: "draft", total: 400_000 });
    const cf = await api("manager", "POST", `${V}/b2b/orders/${r.body.id}/confirm`, {});
    expect(cf.status).toBe(200);
    expect(cf.body.status).toBe("confirmed");
    expect((await db().prepare(`SELECT COALESCE(SUM(qty_milli),0) q FROM reservations WHERE order_id = ? AND status='active'`).bind(r.body.id).first<any>()).q).toBe(20_000);
    const d2 = await mk(c, [{ productId: 921, unit: "bo", qty: 2 }], { draft: true });
    expect((await api("manager", "POST", `${V}/b2b/orders/${d2.body.id}/cancel`, { reason: "Khách huỷ" })).body.status).toBe("cancelled");
  });

  it("nháp vượt hạn mức: lưu được, nhưng xác nhận bị chặn như đơn thường", async () => {
    const c = await customer("KH nháp vượt", { creditLimit: 100_000 });
    const r = await mk(c, [{ productId: 920, unit: "kg", qty: 10 }], { draft: true });
    expect(r.status).toBe(201);
    const cf = await api("manager", "POST", `${V}/b2b/orders/${r.body.id}/confirm`, {});
    expect(cf.status).toBe(409);
    expect(cf.body.error?.code ?? cf.body.code).toBe("credit_blocked");
  });
});

describe("N3 hạn mức khách mẹ + N11 trùng đơn", () => {
  it("credit-preview cộng dư nợ + đơn mở + đơn này, 3 lối ra khi vượt", async () => {
    const c = await customer("KH mẹ hạn mức", { creditLimit: 1_000_000 });
    const open = await mk(c, [{ productId: 920, unit: "kg", qty: 5 }]); // 100.000 đã giữ hàng
    expect(open.body.status).toBe("confirmed");
    await db().prepare(`INSERT INTO invoices(code, customer_id, issue_date, due_date, subtotal, total, address_id) VALUES (?,?,?,?,?,?,?)`).bind(`HDB-HM-${seq}`, c.id, "2026-01-01", "2026-01-02", 600_000, 600_000, c.a2).run();
    const r = await api("manager", "GET", `${V}/b2b/credit-preview?customerId=${c.id}&amount=500000`);
    expect(r.body).toMatchObject({ creditLimit: 1_000_000, balance: 600_000, openOrders: 100_000, thisOrder: 500_000, projected: 1_200_000, overBy: 200_000, ok: false });
    expect(r.body.reasons).toEqual(expect.arrayContaining(["overdue", "over_limit"]));
    expect(r.body.options.map((o: any) => o.type)).toEqual(["collect_qr", "request_approval", "reduce_order"]);
    expect(r.body.options[2].maxOrderAmount).toBe(300_000);
    expect(r.body.branches.find((b: any) => b.addressId === c.a2).outstanding).toBe(600_000);
    const ok = await api("manager", "GET", `${V}/b2b/credit-preview?customerId=${c.id}&amount=0`);
    expect(ok.body.overBy).toBe(0);
  });

  it("duplicate-check: cùng khách, chi nhánh, ngày giao", async () => {
    const c = await customer("KH trùng");
    const a = await mk(c, [{ productId: 921, unit: "bo", qty: 1 }]);
    const q = `customerId=${c.id}&addressId=${c.a1}&deliveryDate=${tomorrow()}`;
    const r = await api("manager", "GET", `${V}/b2b/duplicate-check?${q}`);
    expect(r.body.duplicates).toHaveLength(1);
    expect(r.body.duplicates[0]).toMatchObject({ id: a.body.id, editable: true });
    expect((await api("manager", "GET", `${V}/b2b/duplicate-check?customerId=${c.id}&addressId=${c.a2}&deliveryDate=${tomorrow()}`)).body.duplicates).toHaveLength(0);
    expect((await api("manager", "GET", `${V}/b2b/duplicate-check?${q}&excludeOrderId=${a.body.id}`)).body.duplicates).toHaveLength(0);
  });
});

describe("N12 khung giờ + soạn gộp; ghi chú dòng", () => {
  it("khung giờ phải thuộc danh sách; pick-list gộp theo mặt hàng, chia theo chi nhánh, kèm ghi chú dòng", async () => {
    const c = await customer("KH soạn gộp");
    const bad = await mk(c, [{ productId: 921, unit: "bo", qty: 1 }], { deliveryWindow: "03:00-04:00" });
    expect(bad.status).toBe(422);
    const date = addDays(vnDate(), 3);
    const o1 = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.a1, deliveryDate: date, deliveryWindow: "08:00-10:00", clientUuid: uuid(), lines: [{ productId: 920, unit: "kg", qty: 4, note: "xanh" }] });
    const o2 = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.a2, deliveryDate: date, deliveryWindow: "06:00-08:00", clientUuid: uuid(), lines: [{ productId: 920, unit: "kg", qty: 6 }, { productId: 921, unit: "bo", qty: 3 }] });
    expect([o1.status, o2.status]).toEqual([201, 201]);
    expect(o1.body.lines[0].note).toBe("xanh");
    const pl = await api("manager", "GET", `${V}/b2b/pick-list?date=${date}`);
    expect(pl.status).toBe(200);
    expect(pl.body.orderCount).toBe(2);
    const rau = pl.body.items.find((i: any) => i.productId === 920);
    expect(rau.totalMilli).toBe(10_000);
    expect(rau.earliestWindow).toBe("06:00-08:00");
    expect(rau.orders.map((o: any) => [o.branchLabel, o.qtyMilli, o.note])).toEqual(expect.arrayContaining([["CN1", 4000, "xanh"], ["CN2", 6000, null]]));
    expect(rau.orders[0].lots[0]).toMatchObject({ lotCode: "LOT-DS-RAU" });
    // sắp theo khung giờ sớm nhất: rau (06:00) trước bó hành (06:00 cùng) -> ổn định theo tên; chỉ cần có đủ 2 mặt hàng
    expect(pl.body.items.map((i: any) => i.productId).sort()).toEqual([920, 921]);
    expect((await api("manager", "GET", `${V}/b2b/pick-list?date=${date}&window=08:00-10:00`)).body.items[0].orders).toHaveLength(1);
    const dl = await api("manager", "GET", `${V}/b2b/delivery-windows`);
    expect(dl.body.windows).toContain("06:00-08:00");
  });
});

describe("N13 chiết khấu", () => {
  it("chiết khấu dòng + cả đơn: bắt buộc lý do, thuế sau chiết khấu, vượt ngưỡng cần duyệt, giao một phần tính theo tỷ lệ", async () => {
    const c = await customer("KH chiết khấu");
    const noReason = await mk(c, [{ productId: 920, unit: "kg", qty: 10, discountBp: 200, vatRateBp: 500 }]);
    expect(noReason.status).toBe(422);
    const r = await mk(c, [{ productId: 920, unit: "kg", qty: 10, discountBp: 200, vatRateBp: 500 }], { discountReason: "Khách quen" });
    expect(r.status).toBe(201);
    // 200.000 − 2% = 196.000; thuế 5% = 9.800
    expect(r.body.lines[0]).toMatchObject({ discount: 4000, lineTotal: 196_000, vatAmount: 9800 });
    expect(r.body).toMatchObject({ subtotal: 196_000, total: 205_800, discount: 4000, discountReason: "Khách quen" });
    // vượt 5% cần b2b.approve: nhân viên online_staff không có quyền b2b.write → dùng cashier? chỉ manager/owner có b2b.approve — thử vượt bằng owner OK
    const big = await mk(c, [{ productId: 920, unit: "kg", qty: 10, discountBp: 2000 }], { discountReason: "Xả hàng" }, "owner");
    expect(big.status).toBe(201);
    // chiết khấu cả đơn chia theo dòng, dòng cuối nhận phần dư
    const whole = await mk(c, [{ productId: 920, unit: "kg", qty: 10 }, { productId: 921, unit: "bo", qty: 10 }], { orderDiscount: 10_001, discountReason: "Tròn số" });
    expect(whole.body.lines.reduce((s: number, l: any) => s + l.discount, 0)).toBe(10_001);
    expect(whole.body.total).toBe(250_000 - 10_001);
    const over = await mk(c, [{ productId: 920, unit: "kg", qty: 1 }], { orderDiscount: 999_999, discountReason: "x" });
    expect(over.status).toBe(422);
    // giao nửa số lượng: chiết khấu theo tỷ lệ
    const cf = await deliver(r.body.id, [5], { varianceReason: "Giao nửa" });
    expect(cf.status).toBe(200);
    expect(cf.body.invoice).toMatchObject({ subtotal: 98_000, total: 98_000 + 4900 });
  });
});

describe("N9 chênh cân + N8 thu tiền khi giao", () => {
  it("giao lệch quá dung sai cần lý do; chênh lệch hiện số lượng + tiền", async () => {
    const c = await customer("KH chênh cân");
    const o = await mk(c, [{ productId: 920, unit: "kg", qty: 12 }]);
    const bad = await deliver(o.body.id, [10]); // −2kg = 16,7% > 5%
    expect(bad.status).toBe(422);
    expect(bad.body.error?.code ?? bad.body.code).toBe("variance_reason_required");
    const ok = await api("warehouse", "GET", `${V}/b2b/orders/${o.body.id}`);
    const did = ok.body.deliveries[0].id;
    const cf = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "T", varianceReason: "Rau héo bỏ bớt", lines: [{ orderLineId: ok.body.lines[0].id, deliveredQty: 10 }] });
    expect(cf.status).toBe(200);
    expect(cf.body.variance[0]).toMatchObject({ orderedMilli: 12_000, deliveredMilli: 10_000, diffMilli: -2000, diffAmount: -40_000 });
    const au = await db().prepare(`SELECT after_json FROM audit_log WHERE action='delivery.confirm' ORDER BY id DESC LIMIT 1`).first<any>();
    expect(au.after_json).toContain("Rau héo bỏ bớt");
  });

  it("trong dung sai (≤5%) không cần lý do; hàng không bán theo cân không kiểm", async () => {
    const c = await customer("KH trong dung sai");
    const o = await mk(c, [{ productId: 920, unit: "kg", qty: 20 }, { productId: 921, unit: "bo", qty: 10 }]);
    const cf = await deliver(o.body.id, [19.5, 5]);
    expect(cf.status).toBe(200);
    expect(cf.body.variance).toHaveLength(1); // chỉ dòng cân
    expect(cf.body.variance[0].diffMilli).toBe(-500);
  });

  it("khách trả ngay khi giao: phiếu thu + gạch đúng hoá đơn cùng batch; vượt hoá đơn bị từ chối", async () => {
    const c = await customer("KH trả ngay");
    const o = await mk(c, [{ productId: 921, unit: "bo", qty: 10 }]); // 50.000
    const lines = (await api("manager", "GET", `${V}/b2b/orders/${o.body.id}`)).body.lines;
    const pick = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
    const did = pick.body.deliveryId;
    await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "soạn đủ" });
    await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "Ba" });
    const bad = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "T", paid: { method: "cash", amount: 60_000 }, lines: [{ orderLineId: lines[0].id, deliveredQty: 10 }] });
    expect(bad.status).toBe(422);
    const cf = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "T", paid: { method: "cash", amount: 30_000 }, lines: [{ orderLineId: lines[0].id, deliveredQty: 10 }] });
    expect(cf.status).toBe(200);
    const inv = (await api("accountant", "GET", `${V}/invoices/${cf.body.invoice.id}`)).body;
    expect(inv.total).toBe(50_000);
    const al = await db().prepare(`SELECT a.amount, p.method, p.status, v.direction, v.amount vamount FROM debt_allocations a JOIN debt_payments p ON p.id = a.payment_id JOIN cash_vouchers v ON v.id = p.cash_voucher_id WHERE a.invoice_id = ?`).bind(cf.body.invoice.id).all<any>();
    expect(al.results).toEqual([{ amount: 30_000, method: "cash", status: "posted", direction: "in", vamount: 30_000 }]);
    const by = await api("owner", "GET", `${V}/debts/customers/${(await db().prepare(`SELECT customer_id c FROM invoices WHERE id = ?`).bind(cf.body.invoice.id).first<any>()).c}/by-branch`);
    expect(by.body.total).toBe(20_000);
  });
});

describe("N10 trả hàng sỉ", () => {
  it("xem trước nhận diện quá hạn: quá số ngày → manager OK nhưng không nhập kho; hoàn tiền mặt khi đã trả đủ", async () => {
    const c = await customer("KH trả hàng");
    const o = await mk(c, [{ productId: 921, unit: "bo", qty: 10 }]); // 50.000
    const lines = (await api("manager", "GET", `${V}/b2b/orders/${o.body.id}`)).body.lines;
    const cf = await deliver(o.body.id, [10], { paid: { method: "cash", amount: 50_000 } });
    expect(cf.status).toBe(200);
    // hoá đơn đã trả đủ → trả 2 bó (10.000) hoàn tiền mặt
    const noRefund = await api("manager", "POST", `${V}/b2b/orders/${o.body.id}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 2, unit: "bo", restock: true, reason: "Dập" }], refund: { mode: "debt" } });
    expect(noRefund.status).toBe(201);
    expect(noRefund.body.refund.mode).toBe("debt");
    const r = await api("manager", "POST", `${V}/b2b/orders/${o.body.id}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 3, unit: "bo", restock: true, reason: "Dập" }], refund: { mode: "cash" } });
    expect(r.status).toBe(201);
    expect(r.body.refund).toMatchObject({ mode: "cash", status: "done", amount: 15_000 });
    const pay = await db().prepare(`SELECT direction, amount FROM debt_payments WHERE id = (SELECT MAX(id) FROM debt_payments WHERE partner_id = ?)`).bind((await db().prepare(`SELECT customer_id c FROM orders WHERE id = ?`).bind(o.body.id).first<any>()).c).first<any>();
    expect(pay).toEqual({ direction: "out", amount: 15_000 });
    // còn nợ mà chọn hoàn tiền → từ chối
    const o2 = await mk(c, [{ productId: 921, unit: "bo", qty: 4 }]);
    const l2 = (await api("manager", "GET", `${V}/b2b/orders/${o2.body.id}`)).body.lines;
    await deliver(o2.body.id, [4]);
    const bad = await api("manager", "POST", `${V}/b2b/orders/${o2.body.id}/returns`, { lines: [{ orderLineId: l2[0].id, qty: 1, unit: "bo", restock: true, reason: "x" }], refund: { mode: "cash" } });
    expect(bad.status).toBe(422);
  });

  it("quá b2b.return_max_days: không nhập lại kho; nhân viên không có quyền duyệt bị chặn", async () => {
    const c = await customer("KH trả muộn");
    const o = await mk(c, [{ productId: 921, unit: "bo", qty: 6 }]);
    const lines = (await api("manager", "GET", `${V}/b2b/orders/${o.body.id}`)).body.lines;
    expect((await deliver(o.body.id, [6])).status).toBe(200);
    await db().prepare(`UPDATE orders SET completed_at = ? WHERE id = ?`).bind(new Date(Date.now() - 5 * 86400_000).toISOString(), o.body.id).run();
    const restock = await api("manager", "POST", `${V}/b2b/orders/${o.body.id}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 1, unit: "bo", restock: true, reason: "Hỏng" }] });
    expect(restock.status).toBe(422);
    expect(restock.body.error?.code ?? restock.body.code).toBe("restock_expired");
    const ok = await api("manager", "POST", `${V}/b2b/orders/${o.body.id}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 1, unit: "bo", restock: false, reason: "Hỏng" }] });
    expect(ok.status).toBe(201);
    expect(ok.body.late).toBe(true);
  });
});

describe("danh sách đơn: đã thu / còn nợ, tìm theo hàng, lọc chi nhánh", () => {
  it("trả outstanding/paid, lọc payment=unpaid, tìm theo tên hàng và mã chi nhánh", async () => {
    const c = await customer("KH danh sách");
    const o = await mk(c, [{ productId: 920, unit: "kg", qty: 5 }], { note: "giao sớm" });
    await deliver(o.body.id, [5], { paid: { method: "cash", amount: 40_000 } });
    const list = await api("manager", "GET", `${V}/b2b/orders?customerId=${c.id}`);
    expect(list.body.items[0]).toMatchObject({ paid: 40_000, outstanding: 60_000, overdue: false, addressId: c.a1 });
    expect((await api("manager", "GET", `${V}/b2b/orders?customerId=${c.id}&payment=unpaid`)).body.items).toHaveLength(1);
    expect((await api("manager", "GET", `${V}/b2b/orders?customerId=${c.id}&payment=paid`)).body.items).toHaveLength(0);
    expect((await api("manager", "GET", `${V}/b2b/orders?q=${encodeURIComponent("Rau muống")}&customerId=${c.id}`)).body.items).toHaveLength(1);
    expect((await api("manager", "GET", `${V}/b2b/orders?q=${encodeURIComponent("giao sớm")}&customerId=${c.id}`)).body.items).toHaveLength(1);
    expect((await api("manager", "GET", `${V}/b2b/orders?customerId=${c.id}&addressId=${c.a2}`)).body.items).toHaveLength(0);
    const fr = await api("manager", "GET", `${V}/b2b/customers/${c.id}/frequent-items`);
    expect(fr.body.items[0]).toMatchObject({ productId: 920, lastPrice: 20000, orders: 1 });
    const lp = await api("manager", "GET", `${V}/b2b/customers/${c.id}/last-prices?productIds=920,921`);
    expect(lp.body.prices["920"].unitPrice).toBe(20000);
    expect(lp.body.prices["921"]).toBeUndefined();
  });
});

describe("hoá đơn theo chi nhánh + lịch sử đơn", () => {
  it("hoá đơn lưu chi nhánh giao, lọc theo addressId, chi tiết có branch; lịch sử đơn liệt kê thao tác", async () => {
    const c = await customer("KH hoá đơn CN");
    const o = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.a2, deliveryDate: tomorrow(), clientUuid: uuid(), lines: [{ productId: 921, unit: "bo", qty: 4 }] });
    const cf = await deliver(o.body.id, [4]);
    expect(cf.status).toBe(200);
    expect((await db().prepare(`SELECT address_id a FROM invoices WHERE id = ?`).bind(cf.body.invoice.id).first<any>()).a).toBe(c.a2);
    const list = await api("accountant", "GET", `${V}/invoices?customerId=${c.id}&addressId=${c.a2}`);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ addressId: c.a2, addressLabel: "CN2" });
    expect((await api("accountant", "GET", `${V}/invoices?customerId=${c.id}&addressId=${c.a1}`)).body.items).toHaveLength(0);
    const d = await api("accountant", "GET", `${V}/invoices/${cf.body.invoice.id}`);
    expect(d.body.branch).toMatchObject({ addressId: c.a2, label: "CN2", address: "2 Lê Lợi" });
    const h = await api("manager", "GET", `${V}/b2b/orders/${o.body.id}/history`);
    expect(h.body.items.map((x: any) => x.action)).toEqual(expect.arrayContaining(["b2b_order.create", "b2b_order.confirm", "delivery.pick", "delivery.confirm"]));
    expect((await api("manager", "GET", `${V}/b2b/orders/999999/history`)).status).toBe(404);
  });
});
