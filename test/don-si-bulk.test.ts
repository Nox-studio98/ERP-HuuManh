import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { api, login, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const V = "/api/v1";
let seq = 0;
beforeAll(async () => {
  await seedBase();
  await testEnv.DB.batch([
    testEnv.DB.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (927,'NH-A','Cải ngọt','kg')`),
    testEnv.DB.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (927,'LOT-NH',927,1,?1,?2,1000,500000,500000)`).bind(new Date().toISOString(), new Date(Date.now() + 20 * 86400_000).toISOString()),
    testEnv.DB.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,927,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("N15 nhập hàng loạt: trùng đơn theo chi nhánh, file mẫu, dòng lỗi", () => {
  it("branchDuplicate=skip bỏ chi nhánh đã có đơn cùng ngày; mặc định vẫn tạo và báo trùng", async () => {
    const c = await api("owner", "POST", `${V}/customers`, { name: "Chuỗi nhiều CN", type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 7,
      contacts: [{ name: "N", phone: "0900000001", isReceiver: true }], addresses: [{ label: "CN1", address: "1 Lê Lợi", isDefault: true }, { label: "CN2", address: "2 Lê Lợi" }] });
    const [a1, a2] = c.body.addresses.map((a: any) => a.id);
    const day = addDays(vnDate(), 2);
    const first = await api("manager", "POST", `${V}/b2b/orders`, { customerId: c.body.id, addressId: a1, deliveryDate: day, clientUuid: `n15-${++seq}-${Date.now()}`, lines: [{ productId: 927, unit: "kg", qty: 2 }] });
    expect(first.status).toBe(201);
    const dup = await api("manager", "POST", `${V}/bulk-import/duplicates`, { customerId: c.body.id, deliveryDate: day, addressIds: [a1, a2] });
    expect(dup.body.duplicates).toEqual([expect.objectContaining({ addressId: a1, orderCode: first.body.code })]);
    const body = (action: string | undefined) => ({
      customerId: c.body.id, deliveryDate: day, source: "sheet", clientUuid: `n15b-${++seq}-${Date.now()}`, allowDuplicate: true, branchDuplicate: action,
      orders: [{ addressId: a1, lines: [{ productId: 927, unit: "kg", qty: 1 }] }, { addressId: a2, lines: [{ productId: 927, unit: "kg", qty: 1 }] }],
    });
    const sk = await api("manager", "POST", `${V}/b2b/orders/batch`, body("skip"));
    expect(sk.status).toBe(201);
    expect(sk.body.orders).toHaveLength(1);
    expect(sk.body.orders[0].addressId).toBe(a2);
    expect(sk.body.skipped).toEqual([a1]);
    expect(sk.body.duplicates[0].orderCode).toBe(first.body.code);
    const nw = await api("manager", "POST", `${V}/b2b/orders/batch`, body(undefined));
    expect(nw.body.orders).toHaveLength(2);
    expect(nw.body.duplicates.length).toBeGreaterThanOrEqual(1);
  });

  it("file mẫu CSV có cột theo mã chi nhánh; tải danh sách dòng lỗi", async () => {
    const c = await api("owner", "POST", `${V}/customers`, { name: "KH mẫu CSV", type: "b2b", customerGroupId: 1, creditLimit: 1, paymentTermsDays: 7,
      contacts: [{ name: "N", phone: "0900000002", isReceiver: true }], addresses: [{ label: "Quảng An", address: "1 Lê Lợi", isDefault: true }] });
    const tok = await login("manager");
    const t = await app.request(`${V}/bulk-import/template.csv?customerId=${c.body.id}`, { headers: { authorization: `Bearer ${tok}` } }, testEnv);
    expect(t.status).toBe(200);
    const txt = await t.text();
    expect(txt).toContain("Tên hàng");
    expect(txt).toContain(c.body.addresses[0].code ?? "Quảng An");
    const e = await app.request(`${V}/bulk-import/errors.csv`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ errors: [{ row: 7, name: "Xà lách", message: "Không khớp hàng" }, { row: 12, message: "Số lượng không hợp lệ" }] }) }, testEnv);
    const et = await e.text();
    expect(et).toContain("7,Xà lách,Không khớp hàng");
    expect(et).toContain("12,,Số lượng không hợp lệ");
    expect((await api("warehouse", "POST", `${V}/bulk-import/duplicates`, { customerId: 1, deliveryDate: vnDate(), addressIds: [1] })).status).toBe(403);
  });
});
