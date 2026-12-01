import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

// Đơn sỉ có dòng hàng Dịch vụ (products.kind='service', PR #41): không lô, không giữ tồn, không xuất kho, không cần soạn; vẫn tính tiền + thuế
const V = "/api/v1";
const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `ds-dv-${Date.now()}-${++seq}`;
const GOODS = 922;
const SVC = 923;

async function customer(name: string) {
  const r = await api("owner", "POST", `${V}/customers`, {
    name, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Nhận", phone: "0900000002", isReceiver: true }],
    addresses: [{ label: "CN1", address: "1 Lê Lợi", isDefault: true }],
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, a1: r.body.addresses[0].id as number };
}
const mk = (c: { id: number; a1: number }, lines: any[], extra: Record<string, unknown> = {}) =>
  api("manager", "POST", `${V}/b2b/orders`, { customerId: c.id, addressId: c.a1, deliveryDate: tomorrow(), clientUuid: uuid(), lines, ...extra });
const MIXED = [
  { productId: GOODS, unit: "kg", qty: 5, vatRateBp: 500 }, // 5 × 20.000 = 100.000, thuế 5.000
  { productId: SVC, unit: "lan", qty: 2, vatRateBp: 1000 }, // 2 × 30.000 = 60.000, thuế 6.000
];

beforeAll(async () => {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, sell_by_weight, kind) VALUES (922,'DV-HANG','Cam dv','kg',1,'goods'),(923,'DV-PHI','Phí giao dv','lan',0,'service')`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (922,'LOT-DV-HANG',922,1,?1,?2,10000,50000,50000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,922,20000,'2020-01-01T00:00:00Z','active',1),(1,923,30000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("đơn sỉ có dòng Dịch vụ", () => {
  it("xác nhận chỉ giữ tồn dòng hàng; không giữ, không thiếu hàng cho dịch vụ; đơn chỉ có dịch vụ vẫn xác nhận được", async () => {
    const c = await customer("KH dịch vụ 1");
    const o = await mk(c, MIXED);
    expect(o.status).toBe(201);
    expect(o.body).toMatchObject({ status: "confirmed", subtotal: 160_000, total: 171_000, awaitingStock: false });
    const lines = o.body.lines;
    expect(lines[0]).toMatchObject({ reservedMilli: 5000, isService: false });
    expect(lines[1]).toMatchObject({ reservedMilli: 0, isService: true, shortMilli: 0 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM reservations WHERE order_line_id = ?`).bind(lines[1].id).first<any>()).n).toBe(0);
    expect((await db().prepare(`SELECT COUNT(*) n FROM so_shortages WHERE order_id = ?`).bind(o.body.id).first<any>()).n).toBe(0);
    // chỉ dịch vụ, số lượng lớn hơn mọi tồn: vẫn xác nhận
    const only = await mk(c, [{ productId: SVC, unit: "lan", qty: 1000 }]);
    expect(only.status).toBe(201);
    expect(only.body.status).toBe("confirmed");
  });

  it("sửa đơn đã xác nhận: giữ lại đúng dòng hàng, dịch vụ không giữ", async () => {
    const c = await customer("KH dịch vụ 2");
    const o = await mk(c, MIXED);
    const up = await api("manager", "PUT", `${V}/b2b/orders/${o.body.id}`, { lines: [{ productId: GOODS, unit: "kg", qty: 3 }, { productId: SVC, unit: "lan", qty: 5 }] });
    expect(up.status).toBe(200);
    expect(up.body.status).toBe("confirmed");
    expect((await db().prepare(`SELECT COALESCE(SUM(qty_milli),0) q FROM reservations WHERE order_id = ? AND status='active'`).bind(o.body.id).first<any>()).q).toBe(3000);
  });

  it("phiếu soạn gộp bỏ dòng dịch vụ; soạn & giao: dịch vụ tự đủ, chỉ hàng thường có stock_moves + order_line_lots; hoá đơn đúng tiền/thuế", async () => {
    const c = await customer("KH dịch vụ 3");
    const o = await mk(c, MIXED);
    const pl = await api("manager", "GET", `${V}/b2b/pick-list?date=${tomorrow()}`);
    const ids = pl.body.items.map((i: any) => i.productId);
    expect(ids).toContain(GOODS);
    expect(ids).not.toContain(SVC);
    const lines = o.body.lines;
    const pick = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
    expect(pick.status).toBe(201);
    const dl = pick.body.lines.find((l: any) => l.productId === SVC);
    expect(dl).toMatchObject({ isService: true, pickedMilli: 2000, sellByWeight: false });
    expect(dl.lots).toEqual([]);
    const did = pick.body.deliveryId;
    // quét mã dịch vụ không được (không có lô để soạn)
    const scan = await api("warehouse", "POST", `${V}/deliveries/${did}/scan`, { code: "DV-PHI" });
    expect(scan.status).toBe(422);
    // soạn đủ hàng thường rồi xong, không cần lý do lệch
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/scan`, { code: "LOT-DV-HANG" })).status).toBe(201);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, {})).status).toBe(200);
    const done = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "Tùng", lines: lines.map((l: any) => ({ orderLineId: l.id, deliveredQty: l.qty })) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.variance).toEqual([]);
    expect(done.body.invoice).toMatchObject({ subtotal: 160_000, total: 171_000 });
    // kho: chỉ dòng hàng thường
    const moves = (await db().prepare(`SELECT product_id, qty_delta_milli q FROM stock_moves WHERE ref_type='delivery' AND ref_id = ?`).bind(did).all<any>()).results;
    expect(moves).toEqual([{ product_id: GOODS, q: -5000 }]);
    const olots = (await db().prepare(`SELECT ol.product_id p FROM order_line_lots olt JOIN order_lines ol ON ol.id = olt.order_line_id WHERE ol.order_id = ?`).bind(o.body.id).all<any>()).results;
    expect(olots.every((x) => x.p === GOODS) && olots.length > 0).toBe(true);
    expect((await db().prepare(`SELECT COUNT(*) n FROM stock_moves WHERE product_id = ?`).bind(SVC).first<any>()).n).toBe(0);
    // hoá đơn: dòng dịch vụ vẫn có thuế GTGT theo dòng
    const il = (await db().prepare(`SELECT product_id, amount, vat_rate_bp, vat_amount FROM invoice_lines WHERE invoice_id = (SELECT id FROM invoices WHERE order_id = ? AND kind='sale') ORDER BY id`).bind(o.body.id).all<any>()).results;
    expect(il).toEqual([
      { product_id: GOODS, amount: 100_000, vat_rate_bp: 500, vat_amount: 5_000 },
      { product_id: SVC, amount: 60_000, vat_rate_bp: 1000, vat_amount: 6_000 },
    ]);
    const ord = await db().prepare(`SELECT cost_total FROM orders WHERE id = ?`).bind(o.body.id).first<any>();
    expect(ord.cost_total).toBe(50_000); // 5 kg × 10.000, dịch vụ không giá vốn
  });

  it("trả dòng dịch vụ: có hoá đơn điều chỉnh tiền + thuế, không nhập kho dù chọn nhập lại", async () => {
    const c = await customer("KH dịch vụ 4");
    const o = await mk(c, MIXED);
    const lines = o.body.lines;
    const pick = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
    const did = pick.body.deliveryId;
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/scan`, { code: "LOT-DV-HANG" })).status).toBe(201);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, {})).status).toBe(200);
    const dn = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "A", lines: lines.map((l: any) => ({ orderLineId: l.id, deliveredQty: l.qty })) });
    expect(dn.status, JSON.stringify(dn.body)).toBe(200);
    const before = (await db().prepare(`SELECT COUNT(*) n FROM stock_moves`).first<any>()).n;
    const r = await api("manager", "POST", `${V}/b2b/orders/${o.body.id}/returns`, { lines: [{ orderLineId: lines[1].id, qty: 1, unit: "lan", restock: true, reason: "Không dùng dịch vụ" }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.invoice).toMatchObject({ kind: "adjustment", subtotal: -30_000, total: -33_000 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM stock_moves`).first<any>()).n).toBe(before);
    expect((await db().prepare(`SELECT COUNT(*) n FROM order_line_lots WHERE order_line_id IN (SELECT id FROM order_lines WHERE product_id = ?)`).bind(SVC).first<any>()).n).toBe(0);
  });

  it("đơn chỉ có dịch vụ: soạn, giao, hoá đơn không cần lô; sao chép qua đơn lặp/báo giá dùng cùng luồng", async () => {
    const c = await customer("KH dịch vụ 5");
    const o = await mk(c, [{ productId: SVC, unit: "lan", qty: 3, vatRateBp: 800 }]);
    expect(o.body.status).toBe("confirmed");
    const pick = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
    const did = pick.body.deliveryId;
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, {})).status).toBe(200);
    const done = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "B", lines: [{ orderLineId: o.body.lines[0].id, deliveredQty: 3 }] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.invoice).toMatchObject({ subtotal: 90_000, total: 97_200 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM stock_moves WHERE product_id = ?`).bind(SVC).first<any>()).n).toBe(0);
    // đơn lặp: tạo đơn từ mẫu có dịch vụ
    const tpl = await api("manager", "POST", `${V}/b2b/recurring`, { customerId: c.id, addressId: c.a1, weekdays: [1, 2, 3, 4, 5, 6, 7], lines: [{ productId: SVC, unit: "lan", qty: 1 }] });
    expect(tpl.status).toBe(201);
    const gen = await api("manager", "POST", `${V}/b2b/recurring/${tpl.body.id}/generate`, { deliveryDate: tomorrow() });
    expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300);
  });
});
