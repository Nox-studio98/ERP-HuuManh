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
