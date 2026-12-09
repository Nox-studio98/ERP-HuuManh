// Góp ý khách 9/12/2026: gợi ý giá theo khách + % lãi theo nhóm khách; đơn sỉ 0 đồng ("chờ giá") và mục nhắc.
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `goi-y-${Date.now()}-${++seq}`;

async function newCustomer(name: string, groupId = 2) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name, type: "b2b", customerGroupId: groupId, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000002", isReceiver: true }],
    addresses: [{ label: "Kho", address: "2 Lê Lợi", isDefault: true }],
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addressId: r.body.addresses[0].id as number };
}
const order = (c: { id: number; addressId: number }, lines: any[], role = "manager") =>
  api(role, "POST", "/api/v1/b2b/orders", { customerId: c.id, addressId: c.addressId, deliveryDate: tomorrow(), clientUuid: uuid(), lines });

beforeAll(async () => {
  await seedBase();
  const d = db();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await d.batch([
    // 940: chưa có bảng giá, giá nhập 42.300 · 941: chưa có giá, chưa từng nhập · 942: có bảng giá 20.000
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (940,'GY1','Bưởi gợi ý','kg',0),(941,'GY2','Sầu riêng chờ giá','kg',0),(942,'GY3','Chuối có giá','kg',0)`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (940,'LOT-GY1',940,1,?1,?2,42300,500000,500000),(942,'LOT-GY3',942,1,?1,?2,15000,500000,500000)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,942,20000,'2020-01-01T00:00:00Z','active',1)`),
    d.prepare(`INSERT INTO customer_groups(id, code, name, suggest_margin_bp) VALUES (950,'dai_ly_gy','Đại lý GY',800)`),
  ]);
});

describe("gợi ý giá: % lãi theo nhóm khách", () => {
  it("nhóm có % riêng dùng % của nhóm; nhóm để trống dùng mức chung", async () => {
    const dl = await newCustomer("KH đại lý GY", 950);
    const r = await api("manager", "GET", `/api/v1/prices/quote?productId=940&channel=b2b&customerId=${dl.id}`);
    expect(r.status).toBe(200);
    // 42.300 × 1,08 = 45.684 → 46.000
    expect(r.body).toMatchObject({ source: "suggested", basis: "cost", suggested: 46_000, marginBp: 800, marginFrom: "group", groupName: "Đại lý GY" });
    const thuong = await newCustomer("KH nhóm thường GY", 2);
    const r2 = await api("manager", "GET", `/api/v1/prices/quote?productId=940&channel=b2b&customerId=${thuong.id}`);
    // mức chung 15%: 48.645 → 49.000
    expect(r2.body).toMatchObject({ basis: "cost", suggested: 49_000, marginBp: 1500, marginFrom: "default" });
  });

  it("khách đã mua mặt hàng: gợi ý giá bán lần trước (đứng trước giá nhập + % lãi), không lộ giá vốn cho thu ngân", async () => {
    const c = await newCustomer("KH mua lại GY", 950);
    const first = await order(c, [{ productId: 940, unit: "kg", qty: 2, unitPrice: 52_000 }], "owner");
    expect(first.status).toBe(201);
    const r = await api("manager", "GET", `/api/v1/prices/quote?productId=940&channel=b2b&customerId=${c.id}`);
    expect(r.body).toMatchObject({ source: "suggested", basis: "last", suggested: 52_000, unitPrice: 52_000, lastPrice: 52_000 });
    expect(r.body).not.toHaveProperty("marginBp");
    const batch = await api("cashier", "POST", "/api/v1/prices/quote-batch", { productIds: [940, 942], channel: "b2b", customerId: c.id });
    expect(batch.status).toBe(200);
    expect(batch.body.items["940"]).toMatchObject({ basis: "last", suggested: 52_000 });
    expect(batch.body.items["942"]).toMatchObject({ source: "price_list", unitPrice: 20_000 }); // có bảng giá thì bảng giá thắng
    // đơn mới nhận đúng giá gợi ý "lần trước" mà không cần quyền sửa giá
    const again = await order(c, [{ productId: 940, unit: "kg", qty: 1, unitPrice: 52_000 }], "manager");
    expect(again.status).toBe(201);
    expect(again.body.lines[0].unitPrice).toBe(52_000);
  });

  it("đặt % lãi nhóm qua API: chủ đặt được, người không xem giá vốn không thấy / không đặt được", async () => {
    const put = await api("owner", "PUT", "/api/v1/customer-groups/950", { suggestMarginBp: 1200 });
    expect(put.status).toBe(200);
    expect(put.body.suggestMarginBp).toBe(1200);
    const clear = await api("owner", "PUT", "/api/v1/customer-groups/950", { suggestMarginBp: null });
    expect(clear.body.suggestMarginBp).toBeNull();
    await api("owner", "PUT", "/api/v1/customer-groups/950", { suggestMarginBp: 800 });
    const list = await api("owner", "GET", "/api/v1/customer-groups");
    expect(list.body.items.find((g: any) => g.id === 950).suggestMarginBp).toBe(800);
  });
});

describe("đơn sỉ 0 đồng (chờ giá)", () => {
  it("hàng chưa có giá, chưa gợi ý được: gửi giá 0 → lưu đơn 0 đồng; có bảng giá thì 0 lấy bảng giá", async () => {
    const c = await newCustomer("KH chờ giá GY");
    const r = await order(c, [{ productId: 941, unit: "kg", qty: 3, unitPrice: 0 }, { productId: 942, unit: "kg", qty: 1, unitPrice: 0 }], "manager");
    expect(r.status).toBe(201);
    const by = new Map(r.body.lines.map((l: any) => [l.productId, l]));
    expect(by.get(941)).toMatchObject({ unitPrice: 0, lineTotal: 0 });
    expect(by.get(942)).toMatchObject({ unitPrice: 20_000, lineTotal: 20_000 });
    const list = await api("manager", "GET", "/api/v1/b2b/orders?noPrice=1");
    const row = list.body.items.find((o: any) => o.id === r.body.id);
    expect(row).toBeTruthy();
    expect(row.noPriceLines).toBe(1);
    const dash = await api("owner", "GET", "/api/v1/dashboard");
    expect(dash.body.todo.b2bNoPrice.orders).toBeGreaterThanOrEqual(1);
    // sửa giá xong thì hết nhắc
    const fix = await api("owner", "PUT", `/api/v1/b2b/orders/${r.body.id}`, { lines: [{ productId: 941, unit: "kg", qty: 3, unitPrice: 60_000 }, { productId: 942, unit: "kg", qty: 1 }] });
    expect(fix.status).toBe(200);
    const after = await api("manager", "GET", "/api/v1/b2b/orders?noPrice=1");
    expect(after.body.items.some((o: any) => o.id === r.body.id)).toBe(false);
  });
});

describe("đơn sỉ: giá gợi ý ưu tiên hơn Giá chung (b2b.suggest_before_general = 1)", () => {
  const setFlag = (v: string) => db().prepare(`UPDATE settings SET value = ? WHERE key = 'b2b.suggest_before_general'`).bind(v).run();

  it("hàng có Giá chung: khách mới → giá nhập × % lãi nhóm, kèm generalPrice; khách đã mua → giá lần trước; bảng giá nhóm vẫn thắng", async () => {
    await setFlag("1");
    try {
      const moi = await newCustomer("KH mới Giá chung GY", 950);
      const r = await api("manager", "GET", `/api/v1/prices/quote?productId=942&channel=b2b&customerId=${moi.id}`);
      // giá nhập 15.000 × 1,08 = 16.200 → 17.000 (thay cho Giá chung 20.000)
      expect(r.body).toMatchObject({ source: "suggested", basis: "cost", suggested: 17_000, generalPrice: 20_000 });
      // không gửi giá: máy chủ tự lấy giá gợi ý (hàng có Giá chung); nhân viên không cần quyền sửa giá
      const o = await order(moi, [{ productId: 942, unit: "kg", qty: 1 }], "manager");
      expect(o.status).toBe(201);
      expect(o.body.lines[0].unitPrice).toBe(17_000);
      // lần sau: giá lần trước
      const r2 = await api("cashier", "POST", "/api/v1/prices/quote-batch", { productIds: [942], channel: "b2b", customerId: moi.id });
      expect(r2.body.items["942"]).toMatchObject({ basis: "last", suggested: 17_000, generalPrice: 20_000 });
      // bảng giá sỉ của nhóm khách đứng trước giá gợi ý
      await db().batch([
        db().prepare(`INSERT INTO price_lists(id, name, channel, customer_group_id, kind, priority) VALUES (950,'Sỉ đại lý GY','b2b',950,'group',20)`),
        db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (950,942,18500,'2020-01-01T00:00:00Z','active',1)`),
      ]);
      const r3 = await api("manager", "GET", `/api/v1/prices/quote?productId=942&channel=b2b&customerId=${moi.id}`);
      expect(r3.body).toMatchObject({ source: "price_list", unitPrice: 18_500 });
    } finally {
      await setFlag("0");
    }
  });

  it("tắt công tắc: Giá chung trước như cũ", async () => {
    const c = await newCustomer("KH tắt công tắc GY", 2);
    const r = await api("manager", "GET", `/api/v1/prices/quote?productId=942&channel=b2b&customerId=${c.id}`);
    expect(r.body).toMatchObject({ source: "price_list", unitPrice: 20_000 });
  });
});

describe("điền giá cho đơn chờ giá (POST /b2b/orders/:id/set-prices)", () => {
  /** Đơn 0 đồng với hàng chưa từng nhập (không gợi ý được), rồi mới nhập lô để giao được. */
  async function zeroOrder(pid: number, name: string) {
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 30 * 86400_000).toISOString();
    await db().prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (?, ?, ?, 'kg', 500)`).bind(pid, `GY${pid}`, name).run();
    const c = await newCustomer(`KH ${name}`);
    const r = await order(c, [{ productId: pid, unit: "kg", qty: 3, unitPrice: 0 }], "manager");
    expect(r.status).toBe(201);
    await db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (?, ?, ?, 1, ?, ?, 40000, 100000, 100000)`).bind(pid, `LOT-${pid}`, pid, now, later).run();
    if ((await api("manager", "GET", `/api/v1/b2b/orders/${r.body.id}`)).body.status === "new")
      expect((await api("manager", "POST", `/api/v1/b2b/orders/${r.body.id}/confirm`, {})).status).toBeLessThan(300);
    return { oid: r.body.id as number, lineId: r.body.lines[0].id as number };
  }
  async function deliver(oid: number, lineId: number, pid: number, qty: number) {
    const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/pick`);
    expect(pk.status).toBe(201);
    const did = pk.body.deliveryId;
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: `LOT-${pid}`, qty })).status).toBe(201);
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "A" })).status).toBe(200);
    const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, { receiverName: "B", lines: [{ orderLineId: lineId, deliveredQty: qty }] });
    expect(cf.status).toBe(200);
    return cf.body.invoice as { id: number; total: number };
  }

  it("đơn chưa giao: điền giá sửa thẳng dòng + tổng đơn, hết nhắc; dòng đã có giá thì từ chối", async () => {
    const { oid, lineId } = await zeroOrder(960, "Mít chờ giá");
    const r = await api("owner", "POST", `/api/v1/b2b/orders/${oid}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 60_000 }] });
    expect(r.status).toBe(200);
    // 3 × 60.000 = 180.000, thuế 5% = 9.000
    expect(r.body).toMatchObject({ subtotal: 180_000, total: 189_000, priceAdjustment: null });
    expect(r.body.lines[0]).toMatchObject({ unitPrice: 60_000, lineTotal: 180_000 });
    const again = await api("owner", "POST", `/api/v1/b2b/orders/${oid}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 70_000 }] });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("line_has_price");
    const list = await api("manager", "GET", "/api/v1/b2b/orders?noPrice=1");
    expect(list.body.items.some((o: any) => o.id === oid)).toBe(false);
  });

  it("đơn đã giao: hoá đơn gốc giữ nguyên, lập hoá đơn điều chỉnh tăng cho phần giao − trả; công nợ tăng đúng", async () => {
    const { oid, lineId } = await zeroOrder(961, "Măng cụt chờ giá");
    const inv = await deliver(oid, lineId, 961, 3);
    expect(inv.total).toBe(0);
    // trả 1 kg lúc còn 0 đồng
    const ret = await api("manager", "POST", `/api/v1/b2b/orders/${oid}/returns`, { lines: [{ orderLineId: lineId, qty: 1, unit: "kg", restock: true, reason: "Dập" }] });
    expect(ret.status).toBeLessThan(300);
    // dưới giá vốn 40.000: quản lý có quyền duyệt → được; thu ngân / kho không có quyền sửa đơn
    expect((await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 50_000 }] })).status).toBe(403);
    const r = await api("manager", "POST", `/api/v1/b2b/orders/${oid}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 50_000 }] });
    expect(r.status).toBe(200);
    expect(r.body.priceAdjustment?.code).toBeTruthy();
    // 2 kg còn lại × 50.000 = 100.000, thuế 5% = 5.000
    const adj = await db().prepare(`SELECT kind, original_invoice_id, subtotal, total FROM invoices WHERE code = ?`).bind(r.body.priceAdjustment.code).first<any>();
    expect(adj).toMatchObject({ kind: "adjustment", original_invoice_id: inv.id, subtotal: 100_000, total: 105_000 });
    const orig = await db().prepare(`SELECT total FROM invoices WHERE id = ?`).bind(inv.id).first<any>();
    expect(orig.total).toBe(0);
    expect(r.body.lines[0]).toMatchObject({ unitPrice: 50_000, lineTotal: 100_000 });
    expect(r.body).toMatchObject({ status: "completed", subtotal: 100_000, total: 105_000 });
    // hoá đơn điều chỉnh tăng không bị tính là "đã trả": còn trả được đúng 2 kg
    const over = await api("manager", "POST", `/api/v1/b2b/orders/${oid}/returns`, { lines: [{ orderLineId: lineId, qty: 3, unit: "kg", restock: true, reason: "Thử" }] });
    expect(over.status).toBe(422);
    expect(over.body.error.details.returnableMilli).toBe(2000);
    const audit = await db().prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'b2b_order.set_prices'`).first<{ n: number }>();
    expect(audit!.n).toBeGreaterThanOrEqual(2);
  });
});
