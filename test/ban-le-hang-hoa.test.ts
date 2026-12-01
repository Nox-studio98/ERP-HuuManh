import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { seedShop } from "./shop-helpers";
import { encodeWeightBarcode } from "../src/worker/lib/weight-barcode";

// Bán lẻ × Hàng hoá (#40 × #41): tem cân EAN-13 ở POS và dòng Dịch vụ không lô trong hoá đơn bán lẻ.
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uid = () => `uuid-blhh-${Date.now()}-${++seq}`;
let svcId: number;
let svcPrice = 30000;

async function mkService(name = "Phí gọt cắt") {
  const sku = `DV-${Date.now().toString(36)}-${++seq}`;
  const r = await api("manager", "POST", `${V}/products`, { sku, name, baseUnit: "lan", kind: "service", sellByWeight: false });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const p = await api("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: r.body.id, unitPrice: svcPrice }], overrideMargin: true, note: "test dịch vụ" });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  return r.body.id as number;
}
const lotMoves = async (orderId: number, type?: string) =>
  (await db().prepare(`SELECT COUNT(*) AS n FROM stock_moves WHERE ref_id = ? ${type ? "AND ref_type = ?" : ""}`).bind(...(type ? [orderId, type] : [orderId])).first<{ n: number }>())!.n;
const lineLots = async (orderId: number, productId: number) =>
  (await db().prepare(`SELECT COUNT(*) AS n FROM order_line_lots oll JOIN order_lines ol ON ol.id = oll.order_line_id WHERE ol.order_id = ? AND ol.product_id = ?`).bind(orderId, productId).first<{ n: number }>())!.n;
const lotQtyNow = async () => (await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = 1`).first<{ q: number }>())!.q;

beforeAll(async () => {
  await seedShop();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli = 900000, qty_on_hand_milli = 900000 WHERE id = 1`).run();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 500000 });
  svcId = await mkService();
});

describe("tem cân EAN-13 ở POS (lookup)", () => {
  it("tem hợp lệ → đúng hàng, khối lượng, giá hiện hành", async () => {
    const r = await api("cashier", "GET", `${V}/products/lookup?code=${encodeWeightBarcode(1, 1250)}&context=pos`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.product.id).toBe(1);
    expect(r.body.weight).toEqual({ qtyMilli: 1250, unitPrice: 100000, amount: 125000 });
  });

  it("sai số kiểm → 422 bad_weight_barcode; hàng không có → 404; mã thường vẫn tra như cũ", async () => {
    const good = encodeWeightBarcode(1, 1250);
    const bad = good.slice(0, 12) + String((Number(good[12]) + 1) % 10);
    const r = await api("cashier", "GET", `${V}/products/lookup?code=${bad}`);
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("bad_weight_barcode");
    expect((await api("cashier", "GET", `${V}/products/lookup?code=${encodeWeightBarcode(9999, 500)}`)).status).toBe(404);
    expect((await api("cashier", "GET", `${V}/products/lookup?code=TAO`)).body.weight).toBeUndefined();
  });

  it("đơn từ tem cân: khối lượng đúng, bật bì không trừ lần hai (dòng không gửi tareMilli)", async () => {
    await db().prepare(`INSERT INTO settings(key, value) VALUES ('pos.tare_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'`).run();
    const w = (await api("cashier", "GET", `${V}/products/lookup?code=${encodeWeightBarcode(1, 1250)}`)).body.weight;
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: w.qtyMilli / 1000 }], payments: [{ method: "card", amount: w.amount }] });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body.lines[0]).toMatchObject({ qty_milli: 1250, line_total: 125000, tare_milli: 0 });
  });
});

describe("Dịch vụ không lô trong hoá đơn bán lẻ", () => {
  it("đơn 1 hàng + 1 dịch vụ: chỉ dòng hàng có lô/stock_moves; dịch vụ không chặn vì tồn; phiếu in không có lô dịch vụ", async () => {
    const before = await lotQtyNow();
    const o = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: 2 }, { productId: svcId, unit: "lan", qty: 3, tareMilli: 50 }], payments: [{ method: "card", amount: 200000 + 3 * svcPrice }],
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(await lineLots(o.body.id, 1)).toBeGreaterThan(0);
    expect(await lineLots(o.body.id, svcId)).toBe(0);
    const moves = (await db().prepare(`SELECT product_id FROM stock_moves WHERE ref_type = 'order' AND ref_id = ?`).bind(o.body.id).all<{ product_id: number }>()).results;
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.product_id === 1)).toBe(true);
    expect(await lotQtyNow()).toBe(before - 2000);
    const svcLine = o.body.lines.find((l: any) => l.product_id === svcId);
    expect(svcLine).toMatchObject({ qty_milli: 3000, tare_milli: 0 }); // dịch vụ: không bì
    expect((await db().prepare(`SELECT cost_amount FROM order_lines WHERE id = ?`).bind(svcLine.id).first<any>()).cost_amount).toBe(0);
    const r = await api("cashier", "GET", `${V}/pos/receipt/${o.body.id}`);
    const rl = r.body.lines.find((l: any) => l.name.includes("gọt cắt"));
    expect(rl.lots).toEqual([]);
    // đơn chỉ có dịch vụ cũng bán được
    const only = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [{ productId: svcId, unit: "lan", qty: 1000 }], payments: [{ method: "card", amount: 1000 * svcPrice }] });
    expect(only.status, JSON.stringify(only.body)).toBe(201);
  });

  it("trả dòng dịch vụ: không nhập kho, không cần duyệt 'không nhập lại kho'", async () => {
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: 1 }, { productId: svcId, unit: "lan", qty: 2 }], payments: [{ method: "cash", amount: 100000 + 2 * svcPrice }] });
    expect(o.status).toBe(201);
    const svcLineId = o.body.lines.find((l: any) => l.product_id === svcId).id;
    const before = await lotQtyNow();
    const ret = await api("cashier", "POST", `${V}/orders/${o.body.id}/return`, { refundMethod: "cash", lines: [{ orderLineId: svcLineId, qty: 2, unit: "lan", restock: false, reason: "Khách huỷ dịch vụ" }] });
    expect(ret.status, JSON.stringify(ret.body)).toBe(201);
    expect(await lotQtyNow()).toBe(before);
    expect(await lotMoves(ret.body.id)).toBe(0);
    expect(await lineLots(ret.body.id, svcId)).toBe(0);
  });

  it("huỷ đơn có dịch vụ: xem trước chỉ liệt kê hàng; huỷ chỉ nhập lại lô của hàng", async () => {
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: 1 }, { productId: svcId, unit: "lan", qty: 1 }], payments: [{ method: "cash", amount: 100000 + svcPrice }] });
    expect(o.status).toBe(201);
    const pv = await api("manager", "GET", `${V}/orders/${o.body.id}/void-preview`);
    expect(pv.body.voidable).toBe(true);
    expect(pv.body.stock.map((s: any) => s.productId)).toEqual([1]);
    const before = await lotQtyNow();
    const v = await api("manager", "POST", `${V}/orders/void/bulk`, { ids: [o.body.id], reason: "Khách đổi ý" });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    expect(await lotQtyNow()).toBe(before + 1000);
    const back = (await db().prepare(`SELECT product_id FROM stock_moves WHERE ref_type = 'order_void' AND ref_id = ?`).bind(o.body.id).all<{ product_id: number }>()).results;
    expect(back.length).toBe(1);
    expect(back[0].product_id).toBe(1);
  });

  it("bán giao hàng có dịch vụ: không giữ/xuất lô cho dịch vụ", async () => {
    const d = await api("cashier", "POST", `${V}/pos/delivery-orders`, {
      clientUuid: uid(), receiver: { name: "Chị Lan", phone: "0901234567", address: "12 Lê Lợi, Quận 1" },
      lines: [{ productId: 1, unit: "kg", qty: 1 }, { productId: svcId, unit: "lan", qty: 1 }], shippingFee: 0, deliverer: { userId: 3 }, prepay: [{ method: "cash", amount: 100000 + svcPrice }], cod: 0,
    });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(await lineLots(d.body.id, svcId)).toBe(0);
    expect(await lineLots(d.body.id, 1)).toBeGreaterThan(0);
    const mv = (await db().prepare(`SELECT DISTINCT product_id FROM stock_moves WHERE ref_id = ? AND ref_type LIKE 'order%'`).bind(d.body.id).all<{ product_id: number }>()).results;
    expect(mv.every((m) => m.product_id === 1)).toBe(true);
  });
});
