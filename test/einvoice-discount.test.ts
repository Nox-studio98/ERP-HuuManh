// HĐĐT gửi chiết khấu sang MISA: dòng có chiết khấu, chiết khấu cả đơn, cả hai, nhiều thuế suất; tổng khớp hoá đơn ERP.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { loadInvoiceDoc } from "../src/worker/services/einvoice";
import { buildMisaPayload } from "../src/worker/services/einvoice/misa";

const db = () => testEnv.DB;
let seq = 0;

beforeAll(async () => {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (870,'D5','Táo 5%','kg',500),(871,'D10','Nho 10%','kg',1000),(872,'DK','Rau KCT','kg',-1)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (870,'LOT-D5',870,1,?1,?2,1000,1000000,1000000),(871,'LOT-D10',871,1,?1,?2,1000,1000000,1000000),(872,'LOT-DK',872,1,?1,?2,1000,1000000,1000000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,870,10000,'2020-01-01T00:00:00Z','active',1),(1,871,10000,'2020-01-01T00:00:00Z','active',1),(1,872,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

type L = { id: number; lot: string; discountBp?: number };
/** Tạo đơn (chiết khấu theo tham số), giao đủ; trả hoá đơn bán. */
async function deliver(lines: L[], extra: Record<string, unknown> = {}) {
  const c = await api("owner", "POST", "/api/v1/customers", {
    name: `KH ck ${++seq}`, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "N", phone: "0900000009", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
  });
  const o = await api("owner", "POST", "/api/v1/b2b/orders", {
    customerId: c.body.id, addressId: c.body.addresses[0].id, deliveryDate: addDays(vnDate(), 1), clientUuid: `ein-ck-${seq}`,
    lines: lines.map((p) => ({ productId: p.id, unit: "kg", qty: 10, ...(p.discountBp ? { discountBp: p.discountBp } : {}) })), ...(lines.some((p) => p.discountBp) ? { discountReason: "Khách quen" } : {}), ...extra,
  });
  expect(o.status).toBe(201);
  const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${o.body.id}/pick`);
  const did = pk.body.deliveryId;
  for (const p of lines) await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: p.lot, qty: 10 });
  await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {});
  await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "A" });
  const ol = (await api("manager", "GET", `/api/v1/b2b/orders/${o.body.id}`)).body.lines;
  const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, { receiverName: "B", lines: ol.map((l: any) => ({ orderLineId: l.id, deliveredQty: 10 })) });
  expect(cf.status).toBe(200);
  return cf.body.invoice as { id: number; code: string };
}

/** Bất biến: tổng trên payload khớp đúng hoá đơn ERP; Amount − DiscountAmount = AmountAfterDiscount; thuế tính sau chiết khấu. */
async function check(id: number) {
  const inv = (await db().prepare(`SELECT subtotal, vat_amount, total FROM invoices WHERE id = ?`).bind(id).first<any>())!;
  const p = buildMisaPayload((await loadInvoiceDoc(db(), id))!);
  expect(p.TotalAmountWithoutVAT).toBe(inv.subtotal);
  expect(p.TotalVATAmount).toBe(inv.vat_amount);
  expect(p.TotalAmount).toBe(inv.total);
  expect(p.TotalAmount).toBe(p.TotalAmountWithoutVAT + p.TotalVATAmount);
  const d = p.OriginalInvoiceDetails as any[];
  expect(d.reduce((s, l) => s + (l.AmountAfterDiscount ?? l.Amount), 0)).toBe(inv.subtotal);
  expect(d.reduce((s, l) => s + l.VATAmount, 0)).toBe(inv.vat_amount);
  for (const l of d) if (l.DiscountAmount) expect(l.Amount - l.DiscountAmount).toBe(l.AmountAfterDiscount);
  return { p, d, inv };
}

const setSend = (on: boolean) => db().prepare(`UPDATE settings SET value = ? WHERE key = 'einvoice.misa_send_discount'`).bind(on ? "1" : "0").run();

describe("HĐĐT MISA: công tắc gửi chiết khấu TẮT (mặc định) = payload như cũ", () => {
  it("mặc định tắt; hoá đơn có chiết khấu: Amount = số sau chiết khấu, không trường chiết khấu, tổng khớp", async () => {
    expect((await db().prepare(`SELECT value v FROM settings WHERE key = 'einvoice.misa_send_discount'`).first<any>()).v).toBe("0");
    const inv = await deliver([{ id: 870, lot: "LOT-D5", discountBp: 1000 }, { id: 871, lot: "LOT-D10" }], { orderDiscount: 7001, discountReason: "Khách quen" });
    const { p, d } = await check(inv.id);
    const rows = (await db().prepare(`SELECT amount FROM invoice_lines WHERE invoice_id = ? ORDER BY id`).bind(inv.id).all<any>()).results;
    expect(d.map((l) => l.Amount)).toEqual(rows.map((r) => r.amount)); // Amount = số sau chiết khấu như trước
    expect(rows[0].amount).toBeLessThan(90000); // có chiết khấu thật (dòng + đơn)
    expect(Object.keys(d[0]).sort()).toEqual(["Amount", "ItemName", "LineNumber", "Quantity", "UnitName", "UnitPrice", "VATAmount", "VATRateName"]);
    for (const l of d) for (const k of ["DiscountRate", "DiscountAmount", "AmountAfterDiscount"]) expect(Object.keys(l)).not.toContain(k);
    for (const k of ["TotalSaleAmount", "TotalDiscountAmount"]) expect(Object.keys(p)).not.toContain(k);
    expect(d.reduce((sum, l) => sum + l.Amount, 0)).toBe(p.TotalAmountWithoutVAT);
  });
});

describe("HĐĐT MISA: chiết khấu (công tắc BẬT)", () => {
  beforeAll(() => setSend(true));
  afterAll(() => setSend(false));
  it("chiết khấu dòng 10% + dòng không chiết khấu: thuế sau chiết khấu, dòng không CK giữ payload cũ", async () => {
    const inv = await deliver([{ id: 870, lot: "LOT-D5", discountBp: 1000 }, { id: 871, lot: "LOT-D10" }]);
    const { p, d } = await check(inv.id);
    expect(d[0]).toMatchObject({ Quantity: 10, UnitPrice: 10000, Amount: 100000, DiscountRate: 10, DiscountAmount: 10000, AmountAfterDiscount: 90000, VATRateName: "5%", VATAmount: 4500 });
    expect(d[1]).toMatchObject({ Amount: 100000, VATAmount: 10000 });
    expect(Object.keys(d[1])).not.toContain("DiscountAmount");
    expect(Object.keys(d[1])).not.toContain("AmountAfterDiscount");
    expect(p).toMatchObject({ TotalAmountWithoutVAT: 190000, TotalSaleAmount: 200000, TotalDiscountAmount: 10000, TotalVATAmount: 14500, TotalAmount: 204500 });
  });

  it("chiết khấu cả đơn (chia vào các dòng) với nhiều thuế suất 5% / 10% / KCT", async () => {
    const inv = await deliver([{ id: 870, lot: "LOT-D5" }, { id: 871, lot: "LOT-D10" }, { id: 872, lot: "LOT-DK" }], { orderDiscount: 30001, discountReason: "Khách quen" });
    const { p, d } = await check(inv.id);
    expect(d.reduce((s, l) => s + l.DiscountAmount, 0)).toBe(30001);
    expect(p.TotalDiscountAmount).toBe(30001);
    expect(p.TotalSaleAmount).toBe(300000);
    expect(p.VATRateName).toBe("Nhiều mức");
    expect(d.map((l) => l.VATRateName)).toEqual(["5%", "10%", "KCT"]);
  });

  it("cả chiết khấu dòng và chiết khấu đơn", async () => {
    const inv = await deliver([{ id: 870, lot: "LOT-D5", discountBp: 500 }, { id: 871, lot: "LOT-D10", discountBp: 200 }], { orderDiscount: 12345, discountReason: "Xả hàng" });
    const { p, d } = await check(inv.id);
    expect(p.TotalDiscountAmount).toBe(5000 + 2000 + 12345);
    expect(d.every((l) => l.DiscountAmount > 0)).toBe(true);
  });

  it("hoá đơn không chiết khấu: payload như cũ (không có trường chiết khấu)", async () => {
    const inv = await deliver([{ id: 870, lot: "LOT-D5" }]);
    const { p, d } = await check(inv.id);
    expect(Object.keys(p)).not.toContain("TotalDiscountAmount");
    expect(Object.keys(p)).not.toContain("TotalSaleAmount");
    expect(Object.keys(d[0]).sort()).toEqual(["Amount", "ItemName", "LineNumber", "Quantity", "UnitName", "UnitPrice", "VATAmount", "VATRateName"]);
    expect(d[0].Amount).toBe(100000);
  });

  it("hoá đơn điều chỉnh (trả hàng) của đơn có chiết khấu: tổng khớp, dấu nhất quán", async () => {
    const inv = await deliver([{ id: 870, lot: "LOT-D5", discountBp: 1000 }]);
    const orig = (await db().prepare(`SELECT order_id, id FROM invoices WHERE id = ?`).bind(inv.id).first<any>())!;
    const ol = (await api("manager", "GET", `/api/v1/b2b/orders/${orig.order_id}`)).body.lines;
    const r = await api("owner", "POST", `/api/v1/b2b/orders/${orig.order_id}/returns`, { lines: [{ orderLineId: ol[0].id, qty: 4, unit: "kg", reason: "Hỏng", restock: false }] });
    expect(r.status).toBe(201);
    const adj = (await db().prepare(`SELECT id FROM invoices WHERE original_invoice_id = ?`).bind(inv.id).first<any>())!;
    const { d } = await check(adj.id);
    expect(d[0]).toMatchObject({ Quantity: -4, Amount: -40000, DiscountAmount: -4000, AmountAfterDiscount: -36000, VATAmount: -1800 });
  });
});
