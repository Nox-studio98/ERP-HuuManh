import { beforeAll, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv, vatByCustomer } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { seedSales, lotQty } from "./seed-sales";
import { cashFormula } from "../src/worker/services/shift-report";
import { salesSummary } from "../src/worker/services/salesreport";
import { loadCommissionLines } from "../src/worker/services/commission";
import { openDebtOf } from "../src/worker/services/pos-credit";
import { vnPeriod } from "../src/worker/lib/time";

// File này kiểm chế độ chặn bán vượt tồn (stock.allow_negative = 0); chế độ mặc định (bật) ở test/ban-am.test.ts.
beforeAll(async () => { await testEnv.DB.prepare(`UPDATE settings SET value = '0' WHERE key = 'stock.allow_negative'`).run(); });

// G9 Việc 2 — Sửa chi tiết hoá đơn POS đã lập: phiếu trả toàn bộ + đơn mới trong MỘT batch, khoản đã thu chuyển sang đơn mới
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uuid = () => `oc-${++seq}-${crypto.randomUUID()}`;
const sell = async (role: string, lines: { productId: number; qty: number }[], extra: Record<string, unknown> = {}) => {
  const total = lines.reduce((s, l) => s + l.qty * (l.productId === 1 ? 100000 : 200000), 0);
  const r = await api(role, "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: lines.map((l) => ({ ...l, unit: "kg" })), payments: [{ method: "cash", amount: total }], ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};
const fix = (role: string, o: any, over: Record<string, unknown> = {}) =>
  api(role, "POST", `${V}/orders/${o.id}/correct`, { clientUuid: uuid(), reason: "nhập nhầm số lượng", lines: [{ productId: 1, unit: "kg", qty: 1 }], refundMethod: "cash", ...over });
const shiftRow = async (id: number) => (await db().prepare(`SELECT * FROM shifts WHERE id = ?`).bind(id).first<any>())!;
const expected = async (id: number) => (await cashFormula(db(), await shiftRow(id))).expected;

let cs: any, ms: any;
beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli=500000, qty_on_hand_milli=500000`).run();
  cs = (await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 })).body.shift;
  ms = (await api("manager", "POST", `${V}/shifts/open`, { openingCash: 0 })).body.shift;
});

describe("Sửa hoá đơn đã lập", () => {
  it("quyền: thu ngân (không orders.edit) bị chặn; đơn không tồn tại → 404", async () => {
    const o = await sell("cashier", [{ productId: 1, qty: 2 }]);
    expect((await fix("cashier", o)).status).toBe(403);
    expect((await fix("manager", { id: 999999 })).status).toBe(404);
  });

  it("đơn mới đắt hơn: sửa trực tiếp giữ nguyên mã đơn, khách trả thêm phần chênh vào két ca đang mở", async () => {
    const o = await sell("cashier", [{ productId: 1, qty: 2 }]); // 200k, ca của thu ngân
    const t0 = await lotQty(1), n0 = await lotQty(2);
    const e0 = await expected(ms.id), ec0 = await expected(cs.id);
    const cu = uuid();
    const r = await fix("manager", o, { clientUuid: cu, lines: [{ productId: 1, unit: "kg", qty: 2, originalLineId: o.lines[0].id }, { productId: 2, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 200000 }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ inPlace: true, oldTotal: 200000, newTotal: 400000, refundAmount: 0, extraDue: 200000 });
    expect(r.body.return).toBeNull();
    expect(r.body.sale).toMatchObject({ id: o.id, code: o.code, kind: "sale", status: "completed", total: 400000, paid_total: 400000 });
    expect(r.body.sale.correctionHistory.length).toBe(1);
    expect(await lotQty(1)).toBe(t0); // 2kg giữ nguyên → không phát sinh xuất/nhập thừa
    expect(await lotQty(2)).toBe(n0 - 1000);
    expect(await expected(ms.id)).toBe(e0 + 200000); // chỉ phần chênh vào két ca quản lý
    expect(await expected(cs.id)).toBe(ec0); // ca cũ của thu ngân không đổi
    const sum = await salesSummary(db(), `o.id = ?`, [o.id]);
    expect(sum.revenue).toBe(400000);
    // bấm 2 lần: cùng clientUuid → trả 200 replay, không cộng tiền/trừ kho lần hai
    const dup = await api("manager", "POST", `${V}/orders/${o.id}/correct`, { clientUuid: cu, reason: "nhập nhầm số lượng", lines: [{ productId: 1, unit: "kg", qty: 1 }] });
    expect(dup.status).toBe(200);
    expect(dup.body.sale.id).toBe(o.id);
    expect(dup.body.sale.total).toBe(400000);
    expect(await lotQty(2)).toBe(n0 - 1000);
    // có thể sửa tiếp nhiều lần trên đúng cùng mã đơn gốc
    const chain = await fix("manager", r.body.sale, { lines: [{ productId: 2, unit: "kg", qty: 1 }], payments: [] });
    expect(chain.status, JSON.stringify(chain.body)).toBe(201);
    expect(chain.body.sale.id).toBe(o.id);
    expect(chain.body.sale.code).toBe(o.code);
    expect(chain.body.refundAmount).toBe(200000);
    expect(chain.body.sale.correctionHistory.length).toBe(2);
  });

  it("đơn mới rẻ hơn: giữ nguyên mã đơn, hoàn phần chênh từ két ca đang mở; nhập lại chênh lệch đúng lô", async () => {
    const o = await sell("manager", [{ productId: 1, qty: 3 }]); // 300k trong ca quản lý
    const t0 = await lotQty(1);
    const e0 = await expected(ms.id);
    const r = await fix("manager", o, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o.lines[0].id }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ inPlace: true, oldTotal: 300000, newTotal: 100000, refundAmount: 200000, extraDue: 0 });
    expect(r.body.sale.id).toBe(o.id);
    expect(r.body.sale.code).toBe(o.code);
    expect(await lotQty(1)).toBe(t0 + 2000);
    expect(await expected(ms.id)).toBe(e0 - 200000); // hoàn 200k từ két ca
    const pays = (await db().prepare(`SELECT method, amount FROM payments WHERE order_id = ? AND status = 'confirmed' ORDER BY id`).bind(o.id).all<any>()).results;
    expect(pays.reduce((s, p) => s + p.amount, 0)).toBe(100000);
    const curLots = await db().prepare(`SELECT lot_id, qty_milli FROM order_line_lots WHERE order_line_id = ?`).bind(r.body.sale.lines[0].id).all<any>();
    expect(curLots.results).toEqual([{ lot_id: 1, qty_milli: 1000 }]);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action = 'order.correct' AND entity_id = ?`).bind(String(o.id)).first<any>()).n).toBe(1);
    // hoàn bằng chuyển khoản: két không đổi
    const o2 = await sell("manager", [{ productId: 1, qty: 2 }]);
    const e1 = await expected(ms.id);
    const r2 = await fix("manager", o2, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o2.lines[0].id }], refundMethod: "transfer" });
    expect(r2.status).toBe(201);
    expect(await expected(ms.id)).toBe(e1);
  });

  it("giá: dòng giữ nguyên giữ giá cũ; quản lý không được tăng giá; chủ cửa hàng (owner) được phép tăng giá", async () => {
    const o = await sell("manager", [{ productId: 1, qty: 1 }]);
    const o2 = await sell("manager", [{ productId: 1, qty: 1 }]);
    await db().prepare(`UPDATE prices SET unit_price = 120000 WHERE product_id = 1`).run();
    try {
      const keep = await fix("manager", o, { lines: [{ productId: 1, unit: "kg", qty: 2, originalLineId: o.lines[0].id }, { productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 220000 }] });
      expect(keep.status, JSON.stringify(keep.body)).toBe(201);
      const prices = keep.body.sale.lines.map((l: any) => l.unit_price);
      expect(prices).toEqual([100000, 120000]); // giữ giá cũ / giá hiện hành
      expect(keep.body.sale.total).toBe(320000);
      const hiMgr = await fix("manager", o2, { lines: [{ productId: 1, unit: "kg", qty: 1, unitPrice: 120001 }] });
      expect(hiMgr.status).toBe(422);
      expect(hiMgr.body.error.code).toBe("price_above_current");
      // Chủ cửa hàng (owner) được phép tăng giá trên dòng đã có giá (không cần mở ca nếu thu chuyển khoản)
      const hiOwner = await fix("owner", o2, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o2.lines[0].id, unitPrice: 130000 }], payments: [{ method: "transfer", amount: 30000 }] });
      expect(hiOwner.status, JSON.stringify(hiOwner.body)).toBe(201);
      expect(hiOwner.body.sale.id).toBe(o2.id);
      expect(hiOwner.body.sale.total).toBe(130000);
      const mismatch = await fix("manager", hiOwner.body.sale, { lines: [{ productId: 2, unit: "kg", qty: 1, originalLineId: hiOwner.body.sale.lines[0].id }] });
      expect(mismatch.body.error.code).toBe("line_mismatch");
      const lower = await fix("manager", hiOwner.body.sale, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: hiOwner.body.sale.lines[0].id, unitPrice: 90000 }], refundMethod: "cash" });
      expect(lower.status).toBe(201);
      expect(lower.body.sale.total).toBe(90000);
      expect(lower.body.refundAmount).toBe(40000);
      expect(lower.body.sale.lines[0].discount).toBe(0);
    } finally {
      await db().prepare(`UPDATE prices SET unit_price = 100000 WHERE product_id = 1`).run();
    }
  });

  it("tồn không đủ → 409 và không đổi gì; thanh toán thiếu → 422", async () => {
    const o = await sell("manager", [{ productId: 2, qty: 1 }]);
    const n0 = await lotQty(2);
    const cnt = async () => (await db().prepare(`SELECT COUNT(*) n FROM orders WHERE status = 'completed'`).first<any>()).n as number;
    const c0 = await cnt();
    const big = await fix("manager", o, { lines: [{ productId: 2, unit: "kg", qty: 600 }], payments: [{ method: "cash", amount: 600 * 200000 }] });
    expect(big.status).toBe(409);
    expect(big.body.error.code).toBe("insufficient_stock");
    expect(await lotQty(2)).toBe(n0);
    expect(await cnt()).toBe(c0);
    const short = await fix("manager", o, { lines: [{ productId: 2, unit: "kg", qty: 2 }], payments: [{ method: "cash", amount: 1000 }] });
    expect(short.status).toBe(422);
    expect(short.body.error.code).toBe("payment_mismatch");
    const extra = await fix("manager", o, { lines: [{ productId: 2, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 1000 }] });
    expect(extra.body.error.code).toBe("payment_not_needed");
  });

  it("chặn: đơn có khuyến mãi/điểm, đã có phiếu trả; thu khác được mang sang đơn mới", async () => {
    const o = await sell("manager", [{ productId: 1, qty: 1 }]);
    await db().prepare(`INSERT INTO order_discounts(order_id, amount, description) VALUES (?, 1000, 'test')`).bind(o.id).run();
    expect((await fix("manager", o)).body.error.code).toBe("promo_order_no_correct");

    const r = await sell("manager", [{ productId: 1, qty: 2 }]);
    const ret = await api("manager", "POST", `${V}/orders/${r.id}/return`, { lines: [{ orderLineId: r.lines[0].id, qty: 1, unit: "kg", restock: true, reason: "trả bớt" }], refundMethod: "cash" });
    expect(ret.status).toBe(201);
    expect((await fix("manager", r)).body.error.code).toBe("not_correctable");

    const withCharge = await api("manager", "POST", `${V}/pos/orders`, {
      clientUuid: uuid(), lines: [{ productId: 1, unit: "kg", qty: 1 }], charges: [{ name: "Phí đóng gói", amount: 5000 }], payments: [{ method: "cash", amount: 105000 }],
    });
    expect(withCharge.status, JSON.stringify(withCharge.body)).toBe(201);
    const fx = await fix("manager", withCharge.body, { lines: [{ productId: 1, unit: "kg", qty: 2 }], payments: [{ method: "cash", amount: 100000 }] });
    expect(fx.status, JSON.stringify(fx.body)).toBe(201);
    expect(fx.body.sale.id).toBe(withCharge.body.id);
    expect(fx.body.sale.total).toBe(205000); // 200k hàng + 5k thu khác giữ nguyên
    expect(fx.body.sale.charges.map((x: any) => x.amount)).toEqual([5000]);
    expect(fx.body.sale.charges_total).toBe(5000);
  });

  it("hoa hồng: giữ nguyên người bán gốc; hoá đơn nợ thiếu khớp / đã phát hành HĐĐT bị chặn", async () => {
    const o = await sell("cashier", [{ productId: 1, qty: 1 }]);
    const r = await fix("manager", o, { lines: [{ productId: 1, unit: "kg", qty: 2, originalLineId: o.lines[0].id }], payments: [{ method: "cash", amount: 100000 }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.sale.id).toBe(o.id);
    expect(r.body.sale.seller_id).toBe(3); // thu ngân (người bán gốc) giữ doanh số
    const lines = (await loadCommissionLines(db(), vnPeriod())).filter((l) => l.uid === 3 && l.productId === 1);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBeGreaterThanOrEqual(100000); // +100k (đơn gốc) −100k (trả) +200k (đơn mới) cùng người
    // đơn không gắn khách nhưng có hoá đơn nợ lệch → chặn
    const c = await sell("manager", [{ productId: 1, qty: 1 }]);
    await db().prepare(`INSERT INTO customers(id, code, name, phone, type, customer_group_id) VALUES (902,'KH902','Khách nợ','0900000902','retail',1)`).run();
    await db().prepare(`INSERT INTO invoices(code, kind, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, einvoice_status) VALUES ('HDB-T902','sale',902,?, '2026-01-01','2099-01-01',1000,0,0,1000,'not_required')`).bind(c.id).run();
    const blocked = await fix("manager", c);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("credit_order_no_correct");
  });

  it("kỳ đã khoá → 423 và không đổi gì", async () => {
    const o = await sell("manager", [{ productId: 1, qty: 1 }]);
    const q0 = await lotQty(1);
    await db().prepare(`INSERT INTO periods(period, locked_at, locked_by) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1)`).bind(vnPeriod()).run();
    try {
      const x = await fix("manager", o);
      expect(x.status).toBe(423);
    } finally {
      await db().prepare(`DELETE FROM periods WHERE period = ?`).bind(vnPeriod()).run();
    }
    expect(await lotQty(1)).toBe(q0);
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders WHERE corrected_from_order_id = ?`).bind(o.id).first<any>()).n).toBe(0);
  });

  it("bật thuế GTGT theo loại khách (5% bán lẻ): sửa hoá đơn giữ đúng thuế 5% cho đơn thay thế và chênh lệch", async () => {
    await vatByCustomer(true);
    try {
      // 2 kg × 100.000 = 200.000 + 5% VAT (10.000) = 210.000
      const o = await api("manager", "POST", `${V}/pos/orders`, {
        clientUuid: uuid(), lines: [{ productId: 1, unit: "kg", qty: 2 }], payments: [{ method: "cash", amount: 210_000 }],
      });
      expect(o.status, JSON.stringify(o.body)).toBe(201);
      expect(o.body.total).toBe(210_000);
      const e0 = await expected(ms.id);
      // Sửa 2 kg → 3 kg: 300.000 + 5% VAT (15.000) = 315.000 → chênh +105.000
      const r1 = await fix("manager", o.body, {
        lines: [{ productId: 1, unit: "kg", qty: 3, originalLineId: o.body.lines[0].id }],
        payments: [{ method: "cash", amount: 105_000 }],
      });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(r1.body).toMatchObject({ oldTotal: 210_000, newTotal: 315_000, extraDue: 105_000, refundAmount: 0 });
      expect(r1.body.sale.total).toBe(315_000);
      expect(r1.body.sale.lines[0]).toMatchObject({ vat_rate_bp: 500, vat_amount: 15_000, line_total: 315_000 });
      expect(await expected(ms.id)).toBe(e0 + 105_000);
      // Sửa giảm 3 kg → 1 kg: 100.000 + 5% VAT (5.000) = 105.000 → hoàn 210.000
      const r2 = await fix("manager", r1.body.sale, {
        lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: r1.body.sale.lines[0].id }],
        refundMethod: "cash",
      });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
      expect(r2.body).toMatchObject({ oldTotal: 315_000, newTotal: 105_000, refundAmount: 210_000, extraDue: 0 });
      expect(r2.body.sale.lines[0]).toMatchObject({ vat_rate_bp: 500, vat_amount: 5_000, line_total: 105_000 });
    } finally {
      await vatByCustomer(false);
    }
  });

  it("đơn Chờ giá (0đ) & đơn Ghi nợ nhà hàng: sửa SL 1kg → 1.2kg → 0.8kg không cần mở ca, tự điều chỉnh công nợ và giữ nguyên address_id", async () => {
    const custRes = await api("owner", "POST", `${V}/customers`, {
      name: "Nhà hàng Pong Pong",
      type: "b2b",
      customerGroupId: 1,
      paymentTermsDays: 15,
      addresses: [{ label: "Địa chỉ giao hàng", address: "123 Cầu Giấy", isDefault: true }],
    });
    expect(custRes.status, JSON.stringify(custRes.body)).toBe(201);
    const cust = custRes.body;
    const addrId = cust.addresses[0].id as number;

    // Tạo thêm sản phẩm 980 chưa có bảng giá (chờ giá)
    await db().batch([
      db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (980, 'OC-ZERO', 'Bắp cải chờ giá', 'kg')`),
      db().prepare(`INSERT OR IGNORE INTO lots(id, lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (980, 'LOT-OC-980', 980, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 8000, 100000, 100000)`),
    ]);

    // Tạo đơn 0đ (Chờ giá) qua luồng 1 bước (owner chưa mở ca)
    const batch = await api("owner", "POST", `${V}/pos/orders/batch`, {
      clientUuid: uuid(),
      customerId: cust.id,
      paymentMode: "credit",
      orders: [{ addressId: addrId, lines: [{ productId: 980, unit: "kg", qty: 1, unitPriceOverride: 0, pendingPrice: true }] }],
    });
    expect(batch.status, JSON.stringify(batch.body)).toBe(201);
    const origId = batch.body.orders[0].id as number;
    const origDet = (await api("owner", "GET", `${V}/orders/${origId}`)).body;
    expect(origDet.total).toBe(0);
    expect(origDet.no_price_lines).toBe(1);
    expect(origDet.address?.id).toBe(addrId);

    // 1) Owner (không mở ca) sửa SL 1kg → 1.2kg và vẫn giữ 0đ (Chờ giá)
    const rZero = await fix("owner", origDet, {
      lines: [{ productId: 980, unit: "kg", qty: 1.2, originalLineId: origDet.lines[0].id, unitPrice: 0 }],
      payments: [],
    });
    expect(rZero.status, JSON.stringify(rZero.body)).toBe(201);
    expect(rZero.body).toMatchObject({ oldTotal: 0, newTotal: 0, refundAmount: 0, extraDue: 0 });
    expect(rZero.body.sale.total).toBe(0);
    expect(rZero.body.sale.no_price_lines).toBe(1);
    expect(rZero.body.sale.address?.id).toBe(addrId);
    expect(rZero.body.sale.source_code).toBe("quay");
    expect(await lotQty(980)).toBe(98800); // 100kg - 1.2kg

    // 2) Chốt giá 25.000đ/kg + Ghi nợ công nợ cho đơn 1.2kg → nợ 30.000đ, giữ nguyên mã đơn gốc
    const sale1 = rZero.body.sale;
    expect(sale1.id).toBe(origId);
    expect(sale1.code).toBe(origDet.code);
    const rCredit = await fix("owner", sale1, {
      lines: [{ productId: 980, unit: "kg", qty: 1.2, originalLineId: sale1.lines[0].id, unitPrice: 25_000 }],
      payments: [],
      credit: true,
    });
    expect(rCredit.status, JSON.stringify(rCredit.body)).toBe(201);
    expect(rCredit.body).toMatchObject({ inPlace: true, oldTotal: 0, newTotal: 30_000, extraDue: 30_000, creditAmount: 30_000 });
    expect(rCredit.body.sale.id).toBe(origId);
    expect(rCredit.body.sale.code).toBe(origDet.code);
    const invCode1 = rCredit.body.creditInvoiceCode as string;
    expect(invCode1).toMatch(/^HDB-/);
    const invRow1 = await db().prepare(`SELECT code, issue_date, due_date, total FROM invoices WHERE order_id = ? AND kind = 'sale' AND status = 'open'`).bind(origId).first<any>();
    expect(await openDebtOf(db(), cust.id)).toBe(30_000);

    // 3) Sửa tiếp ĐƠN ĐÃ GHI NỢ: tăng 1.2kg → 1.5kg (37.500đ) — GIỮ NGUYÊN MÃ ĐƠN, MÃ HOÁ ĐƠN HDB-..., NGÀY & HẠN GỐC!
    const sale2 = rCredit.body.sale;
    const rCreditUp = await fix("owner", sale2, {
      reason: "Khách lấy thêm, thực giao 1.5kg",
      lines: [{ productId: 980, unit: "kg", qty: 1.5, originalLineId: sale2.lines[0].id }],
      payments: [],
      credit: true,
    });
    expect(rCreditUp.status, JSON.stringify(rCreditUp.body)).toBe(201);
    expect(rCreditUp.body).toMatchObject({ inPlace: true, oldTotal: 30_000, newTotal: 37_500, creditAmount: 37_500, creditInvoiceCode: invCode1 });
    expect(rCreditUp.body.sale.id).toBe(origId);
    expect(rCreditUp.body.sale.code).toBe(origDet.code);
    expect(rCreditUp.body.sale.address?.id).toBe(addrId);
    expect(await openDebtOf(db(), cust.id)).toBe(37_500);
    expect(await lotQty(980)).toBe(98500); // 100kg - 1.5kg
    // Sao kê công nợ chỉ có đúng 1 hoá đơn HDB gốc, KHÔNG sinh dòng điều chỉnh âm hay mã HDB mới
    const invRowsAfterUp = (await db().prepare(`SELECT code, kind, issue_date, due_date, total, status FROM invoices WHERE customer_id = ? AND status = 'open'`).bind(cust.id).all<any>()).results;
    expect(invRowsAfterUp).toEqual([{ code: invCode1, kind: "sale", issue_date: invRow1.issue_date, due_date: invRow1.due_date, total: 37_500, status: "open" }]);

    // 4) Sửa tiếp ĐƠN ĐÃ GHI NỢ: giảm 1.5kg → 0.8kg (20.000đ) — vẫn giữ nguyên 1 mã đơn + 1 mã HDB gốc
    const sale3 = rCreditUp.body.sale;
    const rCreditDown = await fix("owner", sale3, {
      reason: "Cân lại thực nhận 0.8kg",
      lines: [{ productId: 980, unit: "kg", qty: 0.8, originalLineId: sale3.lines[0].id }],
      payments: [],
      credit: true,
    });
    expect(rCreditDown.status, JSON.stringify(rCreditDown.body)).toBe(201);
    expect(rCreditDown.body).toMatchObject({ inPlace: true, oldTotal: 37_500, newTotal: 20_000, creditAmount: 20_000, creditInvoiceCode: invCode1 });
    expect(rCreditDown.body.sale.id).toBe(origId);
    expect(rCreditDown.body.sale.code).toBe(origDet.code);
    expect(await openDebtOf(db(), cust.id)).toBe(20_000);
    expect(await lotQty(980)).toBe(99200); // 100kg - 0.8kg
    expect(rCreditDown.body.sale.correctionHistory.length).toBe(4);

    // 5) Nếu hoá đơn ghi nợ đã phát hành HĐĐT → chặn 409 credit_order_no_correct
    await db().prepare(`UPDATE invoices SET einvoice_status = 'issued' WHERE order_id = ? AND kind = 'sale'`).bind(rCreditDown.body.sale.id).run();
    const blockedEinv = await fix("owner", rCreditDown.body.sale, {
      lines: [{ productId: 980, unit: "kg", qty: 1, originalLineId: rCreditDown.body.sale.lines[0].id }],
      payments: [],
      credit: true,
    });
    expect(blockedEinv.status).toBe(409);
    expect(blockedEinv.body.error.code).toBe("credit_order_no_correct");
  });

  it("đơn bán âm nhiều dòng Chờ giá 0đ + VAT KKKNT (-2) như production: sửa SL không cần mở ca, tồn lô âm cập nhật đúng", async () => {
    await db().prepare(`UPDATE settings SET value = '1' WHERE key = 'stock.allow_negative'`).run();
    await vatByCustomer(true);
    try {
      const custRes = await api("owner", "POST", `${V}/customers`, {
        name: "NH Pong Pong Bán Âm",
        type: "b2b",
        taxType: "company",
        customerGroupId: 1,
        paymentTermsDays: 15,
        addresses: [{ label: "Địa chỉ giao hàng", address: "123 Hoàng Cầu", isDefault: true }],
      });
      expect(custRes.status, JSON.stringify(custRes.body)).toBe(201);
      const cust = custRes.body;
      const addrId = cust.addresses[0].id as number;

      // 10 sản phẩm hoàn toàn chưa nhập kho (0 tồn → bán âm tạo lô is_deficit=1)
      const pids = [981, 982, 983, 984, 985, 986, 987, 988, 989, 990];
      await db().batch(
        pids.map((pid) => db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (?, ?, ?, 'kg')`).bind(pid, `OC-DEF-${pid}`, `Rau bán âm ${pid}`)),
      );

      const batch = await api("owner", "POST", `${V}/pos/orders/batch`, {
        clientUuid: uuid(),
        customerId: cust.id,
        paymentMode: "credit",
        orders: [{
          addressId: addrId,
          lines: pids.map((pid, idx) => ({ productId: pid, unit: "kg", qty: idx === 0 ? 3 : idx === 1 ? 0.5 : 1, unitPriceOverride: 0, pendingPrice: true })),
        }],
      });
      expect(batch.status, JSON.stringify(batch.body)).toBe(201);
      const origId = batch.body.orders[0].id as number;
      const origDet = (await api("owner", "GET", `${V}/orders/${origId}`)).body;
      expect(origDet.total).toBe(0);
      expect(origDet.no_price_lines).toBe(10);
      expect(origDet.lines[0].vat_rate_bp).toBe(-2);
      expect(origDet.lines[0].base_unit).toBe("kg");

      const deficitQty = async (pid: number) =>
        (await db().prepare(`SELECT COALESCE(SUM(qty_on_hand_milli), 0) AS q FROM lots WHERE product_id = ?`).bind(pid).first<{ q: number }>())!.q;

      // Sửa SL dòng 1 (3 → 3.5kg) và dòng 2 (0.5 → 0.8kg), giữ 0đ (Chờ giá)
      const editedLines = origDet.lines.map((l: any, idx: number) => ({
        productId: l.product_id,
        unit: l.unit,
        qty: idx === 0 ? 3.5 : idx === 1 ? 0.8 : l.qty_milli / 1000,
        originalLineId: l.id,
        unitPrice: 0,
      }));
      const r1 = await fix("owner", origDet, { reason: "Sửa số lượng thực giao", lines: editedLines, payments: [] });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(r1.body.sale.total).toBe(0);
      expect(r1.body.sale.no_price_lines).toBe(10);
      expect(r1.body.sale.address?.id).toBe(addrId);
      expect(await deficitQty(981)).toBe(-3500);
      expect(await deficitQty(982)).toBe(-800);

      // Tiếp tục điền giá cho 2 dòng đầu + Ghi nợ trên đơn bán âm vừa sửa
      const sale1 = r1.body.sale;
      const pricedLines = sale1.lines.map((l: any, idx: number) => ({
        productId: l.product_id,
        unit: l.unit,
        qty: l.qty_milli / 1000,
        originalLineId: l.id,
        unitPrice: idx === 0 ? 20_000 : idx === 1 ? 30_000 : 0,
      }));
      const r2 = await fix("owner", sale1, { reason: "Cập nhật đơn giá", lines: pricedLines, payments: [], credit: true });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
      // 3.5 * 20,000 + 0.8 * 30,000 = 70,000 + 24,000 = 94,000đ (VAT KKKNT -2 = 0đ)
      expect(r2.body.sale.total).toBe(94_000);
      expect(await openDebtOf(db(), cust.id)).toBe(94_000);
      expect(await deficitQty(981)).toBe(-3500);
      expect(await deficitQty(982)).toBe(-800);
    } finally {
      await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'stock.allow_negative'`).run();
      await vatByCustomer(false);
    }
  });

  it("đơn vị phụ (vd Trứng Gà: base=kg, bán theo trái factor=570): set-prices, order.correct và POS checkout đều tính chính xác 100 trái × 3,000đ = 300,000đ (không lệch 171k hay 299,991đ)", async () => {
    await db().prepare(`UPDATE settings SET value = '1' WHERE key = 'stock.allow_negative'`).run();
    try {
      await db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (995, 'OC-EGG-995', 'Trứng Gà Test', 'kg')`).run();
      await db().prepare(`INSERT OR REPLACE INTO product_units(product_id, unit, factor_milli) VALUES (995, 'trai', 570)`).run();
      await db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (996, 'OC-HERB-996', 'Lá Gừng Test', 'kg')`).run();

      const custRes = await api("owner", "POST", `${V}/customers`, {
        name: "Khách Trứng Gà",
        phone: "0909888995",
        type: "b2b",
        taxType: "company",
        addresses: [{ label: "CS1", address: "59 Trần Nhân Tông", isDefault: true }],
      });
      expect(custRes.status, JSON.stringify(custRes.body)).toBe(201);
      const cust = custRes.body;

      // 1) Bán đơn chờ giá 0đ: 100 trái Trứng Gà (57,000 milli-kg) + 1 kg Lá Gừng
      const batch = await api("owner", "POST", `${V}/pos/orders/batch`, {
        clientUuid: uuid(),
        customerId: cust.id,
        paymentMode: "credit",
        orders: [{
          addressId: cust.addresses[0].id,
          lines: [
            { productId: 995, unit: "trai", qty: 100, unitPriceOverride: 0, pendingPrice: true },
            { productId: 996, unit: "kg", qty: 1, unitPriceOverride: 0, pendingPrice: true },
          ],
        }],
      });
      expect(batch.status, JSON.stringify(batch.body)).toBe(201);
      const ordId = batch.body.orders[0].id as number;
      const ord0 = (await api("owner", "GET", `${V}/orders/${ordId}`)).body;
      expect(ord0.lines[0].factor).toBe(570);
      expect(ord0.lines[0].qty_milli).toBe(57_000);

      // 2) Điền giá theo đơn vị bán (unitPricePerUnit: 3,000đ/trái, 70,000đ/kg) → 100 × 3,000 + 70,000 = 370,000đ CHÍNH XÁC!
      const sp = await api("owner", "POST", `${V}/orders/${ordId}/set-prices`, {
        lines: [
          { orderLineId: ord0.lines[0].id, unitPricePerUnit: 3_000 },
          { orderLineId: ord0.lines[1].id, unitPricePerUnit: 70_000 },
        ],
      });
      expect(sp.status, JSON.stringify(sp.body)).toBe(200);
      const ord1 = (await api("owner", "GET", `${V}/orders/${ordId}`)).body;
      expect(ord1.lines[0].line_total).toBe(300_000);
      expect(ord1.lines[0].unit_price).toBe(5263); // Math.round(3000 * 1000 / 570), priceShown = Math.round(5263 * 570 / 1000) = 3000
      expect(Math.round((ord1.lines[0].unit_price * 570) / 1000)).toBe(3000);
      expect(ord1.total).toBe(370_000);

      // 3) Sửa đơn: chỉ sửa Lá Gừng 1kg → 2kg, KHÔNG đụng Trứng Gà → Trứng Gà vẫn giữ nguyên chính xác 300,000đ (không bị tụt thành 299,991đ!)
      const c1 = await fix("owner", ord1, {
        reason: "Sửa SL Lá Gừng, giữ nguyên Trứng Gà",
        lines: [
          { productId: 995, unit: "trai", qty: 100, originalLineId: ord1.lines[0].id },
          { productId: 996, unit: "kg", qty: 2, originalLineId: ord1.lines[1].id },
        ],
        payments: [],
        credit: true,
      });
      expect(c1.status, JSON.stringify(c1.body)).toBe(201);
      expect(c1.body.sale.lines[0].line_total).toBe(300_000);
      expect(c1.body.sale.total).toBe(440_000);

      // 4) Sửa đơn: đổi Trứng Gà thành 120 trái @ 3,500đ/trái (owner tăng giá) → 420,000 + 140,000 = 560,000đ
      const c2 = await fix("owner", c1.body.sale, {
        reason: "Tăng giá trứng lên 3,500đ/trái, SL 120 trái",
        lines: [
          { productId: 995, unit: "trai", qty: 120, originalLineId: c1.body.sale.lines[0].id, unitPricePerUnit: 3_500 },
          { productId: 996, unit: "kg", qty: 2, originalLineId: c1.body.sale.lines[1].id },
        ],
        payments: [],
        credit: true,
      });
      expect(c2.status, JSON.stringify(c2.body)).toBe(201);
      expect(c2.body.sale.lines[0].line_total).toBe(420_000);
      expect(c2.body.sale.total).toBe(560_000);

      // 5) Quản lý tăng giá theo đơn vị bán bị chặn 422, nhưng đổi SL giữ nguyên 3,500đ/trái được chấp nhận
      const mBlocked = await fix("manager", c2.body.sale, {
        reason: "Thử tăng giá trứng",
        lines: [
          { productId: 995, unit: "trai", qty: 120, originalLineId: c2.body.sale.lines[0].id, unitPricePerUnit: 4_000 },
          { productId: 996, unit: "kg", qty: 2, originalLineId: c2.body.sale.lines[1].id },
        ],
        payments: [],
        credit: true,
      });
      expect(mBlocked.status).toBe(422);
      expect(mBlocked.body.error.code).toBe("price_above_current");

      // 6) Bán thẳng tại POS bằng chuyển khoản 300,000đ cho 100 trái @ 3,000đ/trái → khớp tuyệt đối, không 422 payment_mismatch
      const posOrder = await api("owner", "POST", `${V}/pos/orders`, {
        clientUuid: uuid(),
        customerId: cust.id,
        overrideReason: "Giá thoả thuận 3,000đ/trái",
        lines: [{ productId: 995, unit: "trai", qty: 100, unitPriceOverride: 5263, unitPricePerUnit: 3_000 }],
        payments: [{ method: "transfer", amount: 300_000 }],
      });
      expect(posOrder.status, JSON.stringify(posOrder.body)).toBe(201);
      expect(posOrder.body.total).toBe(300_000);
      expect(posOrder.body.lines[0].line_total).toBe(300_000);
    } finally {
      await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'stock.allow_negative'`).run();
    }
  });

  it("quỹ ca xuyên ca khi sửa hoá đơn rồi huỷ đơn + void-preview tính số ròng chuyển khoản", async () => {
    // Tạo 1 mặt hàng 0đ để kiểm trường hợp hoàn toàn bộ tiền mặt về 0đ trong ca mở rồi mới huỷ
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 10 * 86400_000).toISOString();
    await db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit, sell_by_weight, group_id) VALUES (997, 'ZERO-AUDIT', 'Hàng Chờ Giá Audit', 'kg', 1, 1)`).run();
    await db().prepare(`INSERT OR IGNORE INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (997, 'LOT-997', 997, 1, ?, ?, 0, 500000, 500000)`).bind(nowIso, expIso).run();
    const custRes = await api("owner", "POST", `${V}/customers`, { name: "Khách Xuyên Ca Audit", phone: "0988776611" });
    expect(custRes.status, JSON.stringify(custRes.body)).toBe(201);
    const cust = custRes.body;
    const cashFundBefore = ((await api("owner", "GET", `${V}/funds`)).body.items as any[]).find((f) => f.type === "cash").balance as number;

    // Đơn o5 không thuộc ca (shift_id = NULL) vì bán ghi nợ lúc chủ chưa mở ca
    const o5Res = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uuid(),
      customerId: cust.id,
      lines: [{ productId: 1, unit: "kg", qty: 1 }],
      payments: [],
      credit: { amount: 100_000 },
    });
    expect(o5Res.status, JSON.stringify(o5Res.body)).toBe(201);
    const o5 = o5Res.body;
    expect(o5.shift_id).toBeNull();

    // Mở Ca S1 của owner (1,000,000đ đầu ca), bán 5 đơn (o1, o2, o3, o6 tiền mặt; o4 chuyển khoản) rồi chốt Ca S1
    const s1 = (await api("owner", "POST", `${V}/shifts/open`, { openingCash: 1_000_000 })).body.shift;
    const o1 = await sell("owner", [{ productId: 1, qty: 2 }]); // 200k cash
    const o2 = await sell("owner", [{ productId: 1, qty: 2 }]); // 200k cash
    const o3 = await sell("owner", [{ productId: 1, qty: 2 }]); // 200k cash
    const o6 = await sell("owner", [{ productId: 1, qty: 2 }]); // 200k cash
    const o4 = (
      await api("owner", "POST", `${V}/pos/orders`, {
        clientUuid: uuid(),
        lines: [{ productId: 1, unit: "kg", qty: 2 }],
        payments: [{ method: "transfer", amount: 200_000 }],
      })
    ).body;
    expect(await expected(s1.id)).toBe(1_800_000);
    expect((await api("owner", "POST", `${V}/shifts/${s1.id}/close`, { countedCash: 1_800_000 })).status).toBe(200);

    // Mở Ca S2 của owner (1,000,000đ đầu ca)
    const s2 = (await api("owner", "POST", `${V}/shifts/open`, { openingCash: 1_000_000 })).body.shift;

    // Case 1: o1 (S1 +200k) sửa giảm -100k cash trong S2 → void-preview = 100k → huỷ trong S2 → S2 chịu đúng -200k (không bị trừ đúp/lệch -100k!)
    const c1 = await fix("owner", o1, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o1.lines[0].id }], refundMethod: "cash" });
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    expect(await expected(s2.id)).toBe(900_000);
    const vp1 = await api("owner", "GET", `${V}/orders/${o1.id}/void-preview`);
    expect(vp1.status).toBe(200);
    expect(vp1.body.money.cash).toMatchObject({ amount: 100_000, shiftId: s2.id, shiftKind: "current" });
    expect((await api("owner", "POST", `${V}/orders/${o1.id}/void`, { reason: "Huỷ sau khi sửa giảm xuyên ca" })).status).toBe(200);
    expect(await expected(s2.id)).toBe(800_000); // 1,000k - 200k (S1 +200k, S2 -200k → tổng ròng 0)

    // Case 2: o2 (S1 +200k) sửa tăng +100k cash trong S2 → huỷ trong S2 → S2 chịu thêm -200k (100k thu thêm tự huỷ + hoàn 200k của S1)
    const c2 = await fix("owner", o2, {
      lines: [{ productId: 1, unit: "kg", qty: 3, originalLineId: o2.lines[0].id }],
      payments: [{ method: "cash", amount: 100_000 }],
    });
    expect(c2.status, JSON.stringify(c2.body)).toBe(201);
    expect(await expected(s2.id)).toBe(900_000);
    expect((await api("owner", "POST", `${V}/orders/${o2.id}/void`, { reason: "Huỷ sau khi sửa tăng xuyên ca" })).status).toBe(200);
    expect(await expected(s2.id)).toBe(600_000); // 800k - 200k

    // Case 3: o3 (S1 +200k) sửa hoàn ĐỦ -200k cash trong S2 (tiền mặt ròng trên đơn = 0) → huỷ trong S2 vẫn giữ S2 giảm -200k!
    const c3 = await fix("owner", o3, {
      lines: [{ productId: 997, unit: "kg", qty: 1, unitPrice: 0 }],
      refundMethod: "cash",
    });
    expect(c3.status, JSON.stringify(c3.body)).toBe(201);
    expect(await expected(s2.id)).toBe(400_000);
    expect((await api("owner", "POST", `${V}/orders/${o3.id}/void`, { reason: "Huỷ đơn đã hoàn hết tiền mặt ở ca mở" })).status).toBe(200);
    expect(await expected(s2.id)).toBe(400_000); // vẫn 400k, KHÔNG nhảy ngược về 600k!

    // Case 4: o4 (200k chuyển khoản) sửa giảm -100k chuyển khoản → void-preview phải báo hoàn thủ công 100k (ròng), không phải 200k!
    const c4 = await fix("owner", o4, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o4.lines[0].id }], refundMethod: "transfer" });
    expect(c4.status, JSON.stringify(c4.body)).toBe(201);
    const vp4 = await api("owner", "GET", `${V}/orders/${o4.id}/void-preview`);
    expect(vp4.status).toBe(200);
    expect(vp4.body.money.manualRefund).toEqual([{ method: "transfer", amount: 100_000 }]);

    // Case 5 (chuẩn bị): o5 (shift_id = NULL) sửa sang thanh toán 200k tiền mặt trong S2
    const c5 = await fix("owner", o5, {
      lines: [{ productId: 1, unit: "kg", qty: 2, originalLineId: o5.lines[0].id }],
      payments: [{ method: "cash", amount: 200_000 }],
    });
    expect(c5.status, JSON.stringify(c5.body)).toBe(201);
    expect(await expected(s2.id)).toBe(600_000);

    // Case 6 (chuẩn bị): o6 (S1 +200k) sửa giảm -100k cash trong S2 → rồi chốt S2
    const c6 = await fix("owner", o6, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o6.lines[0].id }], refundMethod: "cash" });
    expect(c6.status, JSON.stringify(c6.body)).toBe(201);
    expect(await expected(s2.id)).toBe(500_000);
    expect((await api("owner", "POST", `${V}/shifts/${s2.id}/close`, { countedCash: 500_000 })).status).toBe(200);

    // Không có ca mở: huỷ o5 (shift_id = NULL nhưng tiền mặt 200k nằm ở S2 đã chốt) phải bị chặn 409 no_open_shift!
    const v5Blocked = await api("owner", "POST", `${V}/orders/${o5.id}/void`, { reason: "Thử huỷ không mở ca" });
    expect(v5Blocked.status).toBe(409);
    expect(v5Blocked.body.error.code).toBe("no_open_shift");

    // Mở Ca S3 của owner (1,000,000đ đầu ca): huỷ o5 (-200k) và huỷ o6 (S1 +200k, S2 -100k → S3 chịu đúng -100k)
    const s3 = (await api("owner", "POST", `${V}/shifts/open`, { openingCash: 1_000_000 })).body.shift;
    expect((await api("owner", "POST", `${V}/orders/${o5.id}/void`, { reason: "Huỷ đơn shift_id NULL đã thu tiền mặt ở S2" })).status).toBe(200);
    expect(await expected(s3.id)).toBe(800_000);
    expect((await api("owner", "POST", `${V}/orders/${o6.id}/void`, { reason: "Huỷ đơn 3 ca S1→S2→S3" })).status).toBe(200);
    expect(await expected(s3.id)).toBe(700_000); // 800k - (200k - 100k)
    expect((await api("owner", "POST", `${V}/shifts/${s3.id}/close`, { countedCash: 700_000 })).status).toBe(200);

    // Bất biến tổng thể: Σ (expected − opening) của S1 + S2 + S3 phải khớp tuyệt đối với chênh lệch sổ quỹ tiền mặt (= 0)!
    const s1Delta = (await expected(s1.id)) - 1_000_000; // +800k
    const s2Delta = (await expected(s2.id)) - 1_000_000; // -500k
    const s3Delta = (await expected(s3.id)) - 1_000_000; // -300k
    const cashFundAfter = ((await api("owner", "GET", `${V}/funds`)).body.items as any[]).find((f) => f.type === "cash").balance as number;
    expect(s1Delta + s2Delta + s3Delta).toBe(0);
    expect(cashFundAfter - cashFundBefore).toBe(0);
  });

  it("giảm giá dòng trên order.correct giữ đúng tỷ lệ chiết khấu khi giữ nguyên hoặc đổi số lượng", async () => {
    // Tạo đơn POS có chiết khấu dòng 20,000đ/kg (2kg @ 100k = 200k, giảm 40k → tổng 160k)
    const oRes = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uuid(),
      overrideReason: "Giảm giá khách quen",
      lines: [{ productId: 1, unit: "kg", qty: 2, discount: 40_000, discountReason: "Khách quen" }],
      payments: [{ method: "transfer", amount: 160_000 }],
    });
    expect(oRes.status, JSON.stringify(oRes.body)).toBe(201);
    const o = oRes.body;
    expect(o.total).toBe(160_000);
    expect(o.lines[0].discount).toBe(40_000);

    // Sửa tăng 2kg → 3kg giữ nguyên dòng gốc: giảm giá theo tỷ lệ = 60,000đ → tổng mới = 300k - 60k = 240k (thu thêm 80k)
    const r = await fix("owner", o, {
      lines: [{ productId: 1, unit: "kg", qty: 3, originalLineId: o.lines[0].id }],
      payments: [{ method: "transfer", amount: 80_000 }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.sale.lines[0].discount).toBe(60_000);
    expect(r.body.sale.total).toBe(240_000);
    expect(r.body.extraDue).toBe(80_000);
  });

  it("đồng bộ điểm tích luỹ khi sửa hoá đơn tăng/giảm, kẹp không âm khi khách đã tiêu điểm, và đảo về 0 khi huỷ", async () => {
    await db().prepare(`INSERT OR REPLACE INTO settings(key, value) VALUES ('loyalty.enabled', '1'), ('loyalty.earn_per_vnd', '10000'), ('loyalty.point_value_vnd', '100'), ('loyalty.max_redeem_bp', '5000')`).run();
    try {
      const cust = (await api("owner", "POST", `${V}/customers`, { name: "Khách Điểm Audit", phone: "0988776622" })).body;
      const ptsOf = async () => (await db().prepare(`SELECT points FROM customers WHERE id = ?`).bind(cust.id).first<{ points: number }>())!.points;
      const ledSumOf = async () => (await db().prepare(`SELECT COALESCE(SUM(points), 0) AS s FROM loyalty_ledger WHERE customer_id = ?`).bind(cust.id).first<{ s: number }>())!.s;

      // 1) Bán 200k → tích 20 điểm
      const o = await sell("manager", [{ productId: 1, qty: 2 }], { customerId: cust.id });
      expect(await ptsOf()).toBe(20);
      expect(await ledSumOf()).toBe(20);

      // 2) Sửa giảm xuống 100k → thu hồi 10 điểm, còn 10 điểm
      const down = await fix("manager", o, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: o.lines[0].id }] });
      expect(down.status, JSON.stringify(down.body)).toBe(201);
      expect(await ptsOf()).toBe(10);
      expect(await ledSumOf()).toBe(10);

      // 3) Sửa tăng lên 300k → tích thêm 20 điểm, thành 30 điểm
      const up = await fix("manager", down.body.sale, {
        lines: [{ productId: 1, unit: "kg", qty: 3, originalLineId: down.body.sale.lines[0].id }],
        payments: [{ method: "cash", amount: 200_000 }],
      });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect(await ptsOf()).toBe(30);
      expect(await ledSumOf()).toBe(30);

      // 4) Huỷ đơn → hoàn sạch 30 điểm về 0, sổ điểm của đơn = 0
      expect((await api("manager", "POST", `${V}/orders/${o.id}/void`, { reason: "Huỷ đơn đã sửa điểm" })).status).toBe(200);
      expect(await ptsOf()).toBe(0);
      expect(await ledSumOf()).toBe(0);
      const ordLed = (await db().prepare(`SELECT COALESCE(SUM(points), 0) AS s FROM loyalty_ledger WHERE order_id = ?`).bind(o.id).first<{ s: number }>())!.s;
      expect(ordLed).toBe(0);

      // 5) Kẹp không âm: khách tích 30 điểm từ đơn oA (300k), tiêu 25 điểm ở đơn oB (còn 5 điểm), rồi sửa giảm oA xuống 100k (-20đ) → chỉ trừ 5đ, số dư = 0
      const oA = await sell("manager", [{ productId: 1, qty: 3 }], { customerId: cust.id });
      expect(await ptsOf()).toBe(30);
      const oB = await api("manager", "POST", `${V}/pos/orders`, {
        clientUuid: uuid(),
        customerId: cust.id,
        lines: [{ productId: 1, unit: "kg", qty: 1 }],
        redeemPoints: 25,
        payments: [{ method: "cash", amount: 97_500 }],
      });
      expect(oB.status, JSON.stringify(oB.body)).toBe(201);
      // 30 - 25 (redeem) + 9 (earn from 97,500đ) = 14 điểm; sửa giảm oA về 100k (-20đ) → kẹp tại 0 (trừ đúng 14đ)
      expect(await ptsOf()).toBe(14);
      const clampDown = await fix("manager", oA, { lines: [{ productId: 1, unit: "kg", qty: 1, originalLineId: oA.lines[0].id }] });
      expect(clampDown.status, JSON.stringify(clampDown.body)).toBe(201);
      expect(await ptsOf()).toBe(0);
      expect(await ledSumOf()).toBe(0);
    } finally {
      await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'loyalty.enabled'`).run();
    }
  });

  it("hoá đơn công nợ VAT sau sửa đơn giữ đúng vat_amount/vat_rate_bp/vat_by_line=0 và PDF đọc fallback từ order_lines", async () => {
    const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
    await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
    await vatByCustomer(true);
    try {
      const custRes = await api("owner", "POST", `${V}/customers`, { name: "Khách VAT PDF Audit", phone: "0988776633", taxType: "individual" });
      expect(custRes.status, JSON.stringify(custRes.body)).toBe(201);
      const cust = custRes.body;
      // Tạo đơn ghi nợ có 5% VAT: 1kg @ 100k + 5% = 105k
      const oRes = await api("owner", "POST", `${V}/pos/orders`, {
        clientUuid: uuid(),
        customerId: cust.id,
        lines: [{ productId: 1, unit: "kg", qty: 1 }],
        payments: [],
        credit: { amount: 105_000 },
      });
      expect(oRes.status, JSON.stringify(oRes.body)).toBe(201);
      const o = oRes.body;
      expect(o.total).toBe(105_000);
      const inv0 = await db().prepare(`SELECT * FROM invoices WHERE order_id = ? AND kind = 'sale'`).bind(o.id).first<any>();
      expect(inv0).toBeTruthy();

      // Sửa đơn lên 2kg @ 100k + 1kg @ 200k + 5% VAT = 420k (subtotal 400k, VAT 20k)
      const c1 = await fix("owner", o, {
        lines: [
          { productId: 1, unit: "kg", qty: 2, originalLineId: o.lines[0].id },
          { productId: 2, unit: "kg", qty: 1 },
        ],
        payments: [],
        credit: true,
      });
      expect(c1.status, JSON.stringify(c1.body)).toBe(201);
      expect(c1.body.sale.total).toBe(420_000);

      const inv1 = await db().prepare(`SELECT * FROM invoices WHERE id = ?`).bind(inv0.id).first<any>();
      expect(inv1.code).toBe(inv0.code);
      expect(inv1.total).toBe(420_000);
      expect(inv1.vat_amount).toBe(20_000);
      expect(inv1.subtotal).toBe(400_000);
      expect(inv1.vat_rate_bp).toBe(500);
      expect(inv1.vat_by_line).toBe(0);

      // Xuất PDF hoá đơn ghi nợ (0 invoice_lines): phải render hợp lệ từ fallback order_lines
      const token = await login("owner");
      const pdf2Lines = await app.request(`${V}/invoices/${inv1.id}/pdf`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
      expect(pdf2Lines.status).toBe(200);
      const buf2 = new Uint8Array(await pdf2Lines.arrayBuffer());
      expect(new TextDecoder().decode(buf2.slice(0, 5))).toBe("%PDF-");

      // Sửa thêm 10 dòng hàng vào cùng hoá đơn → PDF phải lớn hơn rõ rệt (chứng tỏ fallback thực sự vẽ đủ dòng hàng thay vì "Không có dữ liệu.")
      const manyLines = [
        { productId: 1, unit: "kg", qty: 2, originalLineId: c1.body.sale.lines[0].id },
        ...Array.from({ length: 10 }, () => ({ productId: 2, unit: "kg", qty: 1 })),
      ];
      const c2 = await fix("owner", c1.body.sale, { lines: manyLines, payments: [], credit: true });
      expect(c2.status, JSON.stringify(c2.body)).toBe(201);
      const pdf11Lines = await app.request(`${V}/invoices/${inv1.id}/pdf`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
      expect(pdf11Lines.status).toBe(200);
      const buf11 = new Uint8Array(await pdf11Lines.arrayBuffer());
      expect(new TextDecoder().decode(buf11.slice(0, 5))).toBe("%PDF-");
      expect(buf11.length).toBeGreaterThan(buf2.length);
    } finally {
      await vatByCustomer(false);
    }
  });
});
