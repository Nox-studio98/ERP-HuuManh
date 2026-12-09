import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { renderTemplate, unknownVars } from "../src/worker/services/message-templates";

const V = "/api/v1";
beforeAll(async () => {
  await seedBase();
  await testEnv.DB.batch([
    testEnv.DB.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (925,'TP-A','Cà chua','kg')`),
    testEnv.DB.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (925,'LOT-TP',925,1,?1,?2,1000,100000,100000)`).bind(new Date().toISOString(), new Date(Date.now() + 20 * 86400_000).toISOString()),
    testEnv.DB.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,925,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("N14 mẫu tin Zalo", () => {
  it("lấy mẫu mặc định + danh sách biến; chủ sửa mẫu qua Cài đặt (biến lạ bị từ chối); nhân viên không sửa được", async () => {
    const g = await api("manager", "GET", `${V}/b2b/message-templates`);
    expect(g.status).toBe(200);
    expect(g.body.templates.map((t: any) => t.id)).toEqual(expect.arrayContaining(["order_confirm", "invoice", "paid", "reminder_overdue"]));
    expect(g.body.variables.map((v: any) => v.name)).not.toEqual(expect.arrayContaining(["gia_von", "ghi_chu_noi_bo"]));
    const bad = await api("owner", "PUT", `${V}/settings`, { settings: { "message.tpl.thanks": "Cảm ơn {ten_khach}, giá vốn {gia_von}" } });
    expect(bad.status).toBe(422);
    expect((await api("manager", "PUT", `${V}/settings`, { settings: { "message.tpl.thanks": "x {ten_khach}" } })).status).toBe(403);
    const ok = await api("owner", "PUT", `${V}/settings`, { settings: { "message.tpl.thanks": "Chào {xung_ho} {ten_khach}!" } });
    expect(ok.status).toBe(200);
    expect((await api("manager", "GET", `${V}/b2b/message-templates`)).body.templates.find((t: any) => t.id === "thanks").text).toBe("Chào {xung_ho} {ten_khach}!");
  });

  it("render theo đơn / hoá đơn thật; nhân viên sửa nội dung từng lần gửi; biến lạ bị từ chối", async () => {
    const c = await api("owner", "POST", `${V}/customers`, { name: "Nhà hàng Sen", type: "b2b", customerGroupId: 1, creditLimit: 10_000_000, paymentTermsDays: 7,
      contacts: [{ name: "N", phone: "0900000001", isReceiver: true }], addresses: [{ label: "CN Quảng An", address: "1 QA", isDefault: true }] });
    const o = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.body.id, addressId: c.body.addresses[0].id, deliveryDate: addDays(vnDate(), 1), deliveryWindow: "06:00-08:00", clientUuid: `tpl-${Date.now()}`, lines: [{ productId: 925, unit: "kg", qty: 10 }] });
    expect(o.status).toBe(201);
    const r = await api("manager", "POST", `${V}/b2b/message-templates/render`, { template: "order_confirm", orderId: o.body.id });
    expect(r.status).toBe(200);
    expect(r.body.text).toContain(o.body.code);
    expect(r.body.text).toContain("Nhà hàng Sen");
    expect(r.body.text).toContain("06:00-08:00");
    expect(r.body.text).toContain("CN Quảng An");
    expect(r.body.text).toContain("100,000đ");
    expect(r.body.text).not.toContain("{");
    const edited = await api("manager", "POST", `${V}/b2b/message-templates/render`, { template: "order_confirm", orderId: o.body.id, text: "Đơn {ma_don} sẽ giao sớm" });
    expect(edited.body.text).toBe(`Đơn ${o.body.code} sẽ giao sớm`);
    expect((await api("manager", "POST", `${V}/b2b/message-templates/render`, { template: "order_confirm", orderId: o.body.id, text: "{gia_von}" })).status).toBe(422);
  });

  it("renderTemplate bỏ biến thiếu và dọn khoảng trắng; unknownVars nhận ra biến lạ", () => {
    expect(renderTemplate("Giao {ngay_giao} {khung_gio} tại {chi_nhanh}.", { ngay_giao: "01/12", chi_nhanh: "CN1" })).toBe("Giao 01/12 tại CN1.");
    expect(unknownVars("{ten_khach} {gia_von} {x}")).toEqual(["gia_von", "x"]);
  });
});
