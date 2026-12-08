import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { vnDate } from "../src/worker/lib/time";
import { lotOf, mkB2bOrder, mkCustomer, mkProduct, shortRows } from "./po-helpers";

// Bán khi hết tồn (tồn âm) — docs/BAN-AM.md, migrations/0091_ban_am.sql
const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();
const setFlag = (v: 0 | 1) => db().prepare(`UPDATE settings SET value = ? WHERE key = 'stock.allow_negative'`).bind(String(v)).run();

const deficitOf = async (productId: number) =>
  db().prepare(`SELECT * FROM lots WHERE product_id = ? AND is_deficit = 1`).bind(productId).first<any>();
const realOnHand = async (productId: number) =>
  (await db().prepare(`SELECT COALESCE(SUM(qty_on_hand_milli),0) AS q FROM lots WHERE product_id = ? AND is_deficit = 0`).bind(productId).first<{ q: number }>())!.q;
const totalOnHand = async (productId: number) =>
  (await db().prepare(`SELECT COALESCE(SUM(qty_on_hand_milli),0) AS q FROM lots WHERE product_id = ?`).bind(productId).first<{ q: number }>())!.q;
/** Σ thẻ kho + tồn ban đầu của lô mkProduct (lô dựng sẵn không có thẻ kho nhập) — phải bằng Σ tồn các lô. */
const movesSum = async (productId: number) =>
  (await db().prepare(`SELECT COALESCE(SUM(qty_delta_milli),0) AS q FROM stock_moves WHERE product_id = ?`).bind(productId).first<{ q: number }>())!.q +
  ((await db().prepare(`SELECT qty_in_milli AS q FROM lots WHERE id = ? AND lot_code LIKE 'LOT-PO%'`).bind(productId).first<{ q: number }>())?.q ?? 0);

let seq = 0;
const sell = (productId: number, qty: number, price = 50_000) =>
  api("cashier", "POST", `${V}/pos/orders`, {
    clientUuid: `ban-am-${++seq}-${Math.random().toString(36).slice(2)}`,
    lines: [{ productId, unit: "kg", qty }],
    payments: [{ method: "cash", amount: Math.round(qty * price) }],
  });

async function receipt(productId: number, qty: number, unitCost: number, locationId = 1) {
  const doc = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId, supplierRef: `NCC-${++seq}` });
  expect(doc.status, JSON.stringify(doc.body)).toBe(201);
  const line = await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/lines`, { productId, unit: "kg", qty, unitCost });
  expect(line.status, JSON.stringify(line.body)).toBe(201);
  const post = await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/post`);
  return { docId: doc.body.id as number, post };
}

beforeAll(async () => {
  await seedBase();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 });
  // lô tự tăng id (lô âm, lô nhập) bắt đầu từ 200001 — không đụng id lô cố định = id hàng của mkProduct
  await mkProduct(99000, {});
  await db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (200000,'SENTINEL',99000,2,'2000-01-01T00:00:00.000Z',0,0,0,'closed')`).run();
});

describe("cài đặt + migration", () => {
  it("mặc định bật, có trong màn Cài đặt; CHECK chỉ cho lô âm được âm và không giữ hàng", async () => {
    expect((await db().prepare(`SELECT value FROM settings WHERE key = 'stock.allow_negative'`).first<{ value: string }>())!.value).toBe("1");
    const me = await api("cashier", "GET", "/api/auth/me");
    expect(me.body.allowNegativeStock).toBe(true);
    await mkProduct(9901, { stockMilli: 1000 });
    await expect(db().prepare(`UPDATE lots SET qty_on_hand_milli = -1 WHERE id = 9901`).run()).rejects.toThrow(/CHECK/);
    await db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli, is_deficit) VALUES ('AM-TEST',9901,1,'2000-01-01T00:00:00.000Z',0,0,-5,1)`).run();
    await expect(db().prepare(`UPDATE lots SET qty_reserved_milli = 1 WHERE lot_code = 'AM-TEST'`).run()).rejects.toThrow(/CHECK/);
    await db().prepare(`UPDATE lots SET qty_on_hand_milli = 0 WHERE lot_code = 'AM-TEST'`).run();
  });
});

describe("POS bán vượt tồn", () => {
  it("cờ bật: bán được, lô thật về 0, phần thiếu vào lô âm với giá vốn tạm = bình quân hiện tại", async () => {
    await mkProduct(9902, { stockMilli: 2000, cost: 30_000 });
    const r = await sell(9902, 5);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await lotOf(9902)).toEqual({ h: 0, r: 0 });
    const d = await deficitOf(9902);
    expect(d).toMatchObject({ qty_on_hand_milli: -3000, qty_reserved_milli: 0, unit_cost: 30_000, status: "active", location_id: 1, expires_at: null });
    // giá vốn dòng = 2kg lô thật + 3kg giá tạm
    const ol = await db().prepare(`SELECT cost_amount FROM order_lines WHERE order_id = ?`).bind(r.body.id).first<{ cost_amount: number }>();
    expect(ol!.cost_amount).toBe(150_000);
    const mv = await db().prepare(`SELECT qty_delta_milli, unit_cost, move_type FROM stock_moves WHERE lot_id = ?`).bind(d.id).all<any>();
    expect(mv.results).toEqual([{ qty_delta_milli: -3000, unit_cost: 30_000, move_type: "sale" }]);
    expect(await movesSum(9902)).toBe(await totalOnHand(9902));
  });

  it("tồn hiển thị ra số âm (danh sách hàng, bảng hàng POS)", async () => {
    const list = await api("manager", "GET", `${V}/products?q=PO9902`);
    expect(list.body.items.find((x: any) => x.id === 9902).availableMilli).toBe(-3000);
    const sheet = await api("cashier", "GET", `${V}/pos/price-sheet`);
    expect(sheet.body.items.find((x: any) => x.id === 9902).availableMilli).toBe(-3000);
  });

  it("bán âm tiếp: giá tạm của lô âm = bình quân gia quyền (giá nhập gần nhất khi không còn lô thật)", async () => {
    // lô ở khu không bán được (giá 60k) → không tính bình quân, nhưng là giá nhập gần nhất
    await db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES ('HONG-9902',9902,2,?,45000,1000,1000)`).bind(new Date().toISOString()).run();
    await db().prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id) SELECT id, 9902, 1000, 45000, 'receipt', 'test', 0 FROM lots WHERE lot_code = 'HONG-9902'`).run();
    const r = await sell(9902, 1);
    expect(r.status).toBe(201);
    const d = await deficitOf(9902);
    expect(d.qty_on_hand_milli).toBe(-4000);
    expect(d.unit_cost).toBe(Math.round((3 * 30_000 + 1 * 45_000) / 4)); // 33.750
  });

  it("nhập hàng: tự bù lô âm, ghi chênh lệch giá vốn vào lãi lỗ", async () => {
    const before = (await api("owner", "GET", `${V}/reports/pnl?from=${today}&to=${today}`)).body.expenses.purchaseVariance ?? 0;
    const { docId, post } = await receipt(9902, 10, 40_000);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    const d = await deficitOf(9902);
    expect(d.qty_on_hand_milli).toBe(0);
    const lot = await db().prepare(`SELECT * FROM lots WHERE receipt_doc_id = ?`).bind(docId).first<any>();
    expect(lot).toMatchObject({ qty_in_milli: 10_000, qty_on_hand_milli: 6000, unit_cost: 40_000 });
    expect(lot.lot_code).toMatch(/^HML/);
    const st = await db().prepare(`SELECT * FROM deficit_settlements WHERE source_lot_id = ?`).bind(lot.id).first<any>();
    expect(st).toMatchObject({ product_id: 9902, deficit_lot_id: d.id, qty_milli: 4000, provisional_cost: 33_750, actual_cost: 40_000, cogs_diff: 25_000, ref_type: "stock_doc", ref_id: docId });
    const pair = (await db().prepare(`SELECT lot_id, qty_delta_milli, unit_cost FROM stock_moves WHERE move_type = 'deficit_settle' AND product_id = 9902 ORDER BY id`).all<any>()).results;
    expect(pair).toEqual([
      { lot_id: lot.id, qty_delta_milli: -4000, unit_cost: 40_000 },
      { lot_id: d.id, qty_delta_milli: 4000, unit_cost: 33_750 },
    ]);
    expect(await movesSum(9902)).toBe(await totalOnHand(9902));
    const after = (await api("owner", "GET", `${V}/reports/pnl?from=${today}&to=${today}`)).body.expenses.purchaseVariance ?? 0;
    expect(after - before).toBe(25_000);
    // deficit_settlements chỉ ghi thêm
    await expect(db().prepare(`UPDATE deficit_settlements SET qty_milli = 1`).run()).rejects.toThrow(/immutable/);
    // tồn hiển thị trở lại dương
    expect((await api("manager", "GET", `${V}/products?q=PO9902`)).body.items.find((x: any) => x.id === 9902).availableMilli).toBe(7000); // 6kg lô mới + 1kg khu hỏng (danh sách hàng tính mọi vị trí như cũ)
  });

  it("nhập ít hơn phần âm: bù một phần, lô mới về 0; hai dòng cùng hàng trong một phiếu không bù trùng", async () => {
    await mkProduct(9903, {});
    expect((await sell(9903, 5)).status).toBe(201);
    const d0 = await deficitOf(9903);
    expect(d0).toMatchObject({ qty_on_hand_milli: -5000, unit_cost: 0 }); // chưa từng nhập: giá tạm 0
    const doc = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierRef: "NCC-2DONG" });
    await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/lines`, { productId: 9903, unit: "kg", qty: 2, unitCost: 20_000 });
    await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/lines`, { productId: 9903, unit: "kg", qty: 4, unitCost: 20_000 });
    const post = await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    expect((await deficitOf(9903)).qty_on_hand_milli).toBe(0);
    expect(await realOnHand(9903)).toBe(1000);
    const st = (await db().prepare(`SELECT qty_milli, cogs_diff FROM deficit_settlements WHERE product_id = 9903 ORDER BY id`).all<any>()).results;
    expect(st).toEqual([{ qty_milli: 2000, cogs_diff: 40_000 }, { qty_milli: 3000, cogs_diff: 60_000 }]);
  });

  it("nhập vào khu không bán được: không bù", async () => {
    await mkProduct(9904, {});
    expect((await sell(9904, 2)).status).toBe(201);
    const { post } = await receipt(9904, 5, 10_000, 2);
    expect(post.status).toBe(200);
    expect((await deficitOf(9904)).qty_on_hand_milli).toBe(-2000);
  });

  it("trả hàng đơn bán âm: hàng về lại lô âm (giảm phần âm)", async () => {
    await mkProduct(9905, { stockMilli: 1000, cost: 10_000 });
    const r = await sell(9905, 3);
    expect(r.status).toBe(201);
    expect((await deficitOf(9905)).qty_on_hand_milli).toBe(-2000);
    const lineId = r.body.lines[0].id;
    const ret = await api("cashier", "POST", `${V}/orders/${r.body.id}/return`, { lines: [{ orderLineId: lineId, qty: 3, unit: "kg", restock: true, reason: "Khách trả" }], refundMethod: "cash" });
    expect(ret.status, JSON.stringify(ret.body)).toBe(201);
    expect((await deficitOf(9905)).qty_on_hand_milli).toBe(0);
    expect(await lotOf(9905)).toEqual({ h: 1000, r: 0 });
  });

  it("cờ tắt: 409 insufficient_stock như cũ, không đổi tồn, không tạo lô âm", async () => {
    await setFlag(0);
    try {
      await mkProduct(9906, { stockMilli: 1000 });
      const r = await sell(9906, 2);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe("insufficient_stock");
      expect(r.body.error.message).toBe("Không đủ tồn khả dụng");
      expect(await lotOf(9906)).toEqual({ h: 1000, r: 0 });
      expect(await deficitOf(9906)).toBeNull();
      expect((await api("cashier", "GET", "/api/auth/me")).body.allowNegativeStock).toBe(false);
    } finally {
      await setFlag(1);
    }
  });

  it("hai lần bán đồng thời: lô thật không bao giờ âm, tổng tồn khớp thẻ kho", async () => {
    await mkProduct(9907, { stockMilli: 3000, cost: 10_000 });
    const rs = await Promise.all([sell(9907, 2), sell(9907, 2), sell(9907, 2)]);
    const ok = rs.filter((r) => r.status === 201).length;
    for (const r of rs) expect([201, 409]).toContain(r.status);
    expect(ok).toBeGreaterThanOrEqual(1);
    const real = await lotOf(9907);
    expect(real.h).toBeGreaterThanOrEqual(0);
    expect(await totalOnHand(9907)).toBe(3000 - ok * 2000);
    expect(await movesSum(9907)).toBe(await totalOnHand(9907));
    const sold = (await db().prepare(`SELECT COALESCE(SUM(oll.qty_milli),0) AS q FROM order_line_lots oll JOIN order_lines ol ON ol.id = oll.order_line_id WHERE ol.product_id = 9907`).first<{ q: number }>())!.q;
    expect(sold).toBe(ok * 2000);
  });
});

describe("kho: lô âm không dùng cho kiểm kê / xuất / chuyển / giữ hàng", () => {
  it("chứng từ kho có dòng lô âm bị từ chối; cách ly lô âm bị từ chối", async () => {
    await mkProduct(9908, {});
    expect((await sell(9908, 1)).status).toBe(201);
    const d = await deficitOf(9908);
    for (const type of ["count", "waste", "transfer"]) {
      const doc = await api("manager", "POST", `${V}/stock-docs`, { type, locationId: 1, ...(type === "transfer" ? { toLocationId: 2 } : {}), ...(type === "waste" ? { reason: "hong" } : {}) });
      expect(doc.status, JSON.stringify(doc.body)).toBe(201);
      await db().prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, qty_milli, doc_qty_milli) VALUES (?,?,?,'kg',1000,?)`).bind(doc.body.id, 9908, d.id, type === "count" ? -1000 : null).run();
      const post = await api("owner", "POST", `${V}/stock-docs/${doc.body.id}/post`);
      expect(post.status, type).toBe(422);
      expect(post.body.error.code).toBe("deficit_lot");
    }
    const q = await api("manager", "POST", `${V}/lots/${d.id}/quarantine`, { reason: "thử cách ly" });
    expect(q.status).toBe(422);
    expect((await deficitOf(9908)).qty_on_hand_milli).toBe(-1000);
  });

  it("kiểm kê tăng lô thật khi mặt hàng đang âm: phần thừa bù lô âm", async () => {
    await mkProduct(9909, { stockMilli: 1000, cost: 10_000 });
    expect((await sell(9909, 3)).status).toBe(201); // lô thật 0, âm -2
    // hàng trả nhanh (không theo đơn) vào lô thật, rồi kiểm kê lô thật tăng
    await db().prepare(`UPDATE lots SET qty_on_hand_milli = 500 WHERE id = 9909`).run();
    const doc = await api("manager", "POST", `${V}/stock-docs`, { type: "count", locationId: 1 });
    await db().prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, qty_milli, doc_qty_milli) VALUES (?,?,?,'kg',3500,500)`).bind(doc.body.id, 9909, 9909).run();
    const post = await api("owner", "POST", `${V}/stock-docs/${doc.body.id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    expect((await deficitOf(9909)).qty_on_hand_milli).toBe(0);
    expect(await lotOf(9909)).toEqual({ h: 1500, r: 0 });
  });
});

describe("đơn sỉ", () => {
  it("xác nhận khi thiếu ghi phần thiếu; lúc giao phần thiếu xuất từ lô âm; đặt NCC về thì bù", async () => {
    await mkProduct(9910, { stockMilli: 4000, cost: 20_000 });
    const o = await mkB2bOrder(await mkCustomer(), [{ productId: 9910, qty: 6 }]);
    expect(o.body.status).toBe("confirmed");
    expect((await shortRows(o.body.id))[0]).toMatchObject({ qty_milli: 2000, status: "open" });
    const lineId = o.body.lines[0].id;
    const pk = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
    expect(pk.status, JSON.stringify(pk.body)).toBe(201);
    const did = pk.body.deliveryId;
    await api("warehouse", "POST", `${V}/deliveries/${did}/scan`, { code: "LOT-PO9910" });
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "Giao đủ, phần thiếu ghi tồn âm" })).status).toBe(200);
    expect((await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "A" })).status).toBe(200);
    const ok = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "X", lines: [{ orderLineId: lineId, deliveredQty: 6 }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(await lotOf(9910)).toEqual({ h: 0, r: 0 });
    expect((await deficitOf(9910)).qty_on_hand_milli).toBe(-2000);
    expect((await shortRows(o.body.id))[0].status).toBe("filled");
    const cost = await db().prepare(`SELECT cost_amount FROM order_lines WHERE id = ?`).bind(lineId).first<{ cost_amount: number }>();
    expect(cost!.cost_amount).toBe(120_000);
    // nhận hàng theo đơn đặt NCC → bù lô âm
    await db().prepare(`INSERT INTO suppliers(id, code, name) VALUES (9910,'NCC-AM','NCC bán âm')`).run();
    const po = await api("manager", "POST", `${V}/purchase-orders`, { supplierId: 9910, lines: [{ productId: 9910, qty: 5, unitCost: 25_000 }] });
    expect(po.status, JSON.stringify(po.body)).toBe(201);
    const sent = await api("owner", "POST", `${V}/purchase-orders/${po.body.id}/approve`, {});
    const conf = await api("manager", "POST", `${V}/purchase-orders/${po.body.id}/supplier-response`, { action: "confirm", version: sent.body.version });
    const rcv = await api("warehouse", "POST", `${V}/purchase-orders/${po.body.id}/receive`, { version: conf.body.version, supplierRef: "HD-AM", lines: [{ poLineId: conf.body.lines[0].id, qtyMilli: 5000 }] });
    expect(rcv.status, JSON.stringify(rcv.body)).toBe(201);
    expect((await deficitOf(9910)).qty_on_hand_milli).toBe(0);
    expect(await realOnHand(9910)).toBe(3000);
    const st = await db().prepare(`SELECT qty_milli, cogs_diff, ref_type FROM deficit_settlements WHERE product_id = 9910`).first<any>();
    expect(st).toEqual({ qty_milli: 2000, cogs_diff: 10_000, ref_type: "purchase_order" });
    expect(await movesSum(9910)).toBe(await totalOnHand(9910));
  });

  it("cờ tắt: phần chờ hàng vẫn bị chặn khi giao (awaiting_stock)", async () => {
    await setFlag(0);
    try {
      await mkProduct(9911, { stockMilli: 4000 });
      const o = await mkB2bOrder(await mkCustomer(), [{ productId: 9911, qty: 6 }]);
      const pk = await api("warehouse", "POST", `${V}/b2b/orders/${o.body.id}/pick`);
      const did = pk.body.deliveryId;
      await api("warehouse", "POST", `${V}/deliveries/${did}/scan`, { code: "LOT-PO9911" });
      await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "Chỉ soạn phần có hàng" });
      await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "A" });
      const over = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "X", lines: [{ orderLineId: o.body.lines[0].id, deliveredQty: 6 }] });
      expect(over.status).toBe(409);
      expect(over.body.error.code).toBe("awaiting_stock");
      expect(await deficitOf(9911)).toBeNull();
    } finally {
      await setFlag(1);
    }
  });

  it("giữ hàng không bao giờ lấy lô âm", async () => {
    await mkProduct(9912, {});
    expect((await sell(9912, 1)).status).toBe(201);
    // trả hàng làm lô âm dương (+1kg) — vẫn không được giữ cho đơn sỉ
    const d = await deficitOf(9912);
    await db().prepare(`UPDATE lots SET qty_on_hand_milli = 1000 WHERE id = ?`).bind(d.id).run();
    const o = await mkB2bOrder(await mkCustomer(), [{ productId: 9912, qty: 1 }]);
    expect(o.body.status).toBe("confirmed");
    expect((await deficitOf(9912)).qty_reserved_milli).toBe(0);
    expect((await shortRows(o.body.id))[0].qty_milli).toBe(1000);
  });
});
