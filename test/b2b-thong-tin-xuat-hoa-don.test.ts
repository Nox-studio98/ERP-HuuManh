import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
let seq = 0;
const uuid = () => `xhd-${Date.now()}-${++seq}`;

beforeAll(async () => {
  await seedBase();
  const d = db();
  await d.batch([
    d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (820,'XHD-RAU','Rau muống','kg')`),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,820,15000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

async function khach(over: Record<string, unknown> = {}) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name: "Tiệm cơm Mita", type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000002", isReceiver: true }],
    addresses: [{ label: "Kho", address: "10 Ngõ 1 Phố Vạn Phúc", isDefault: true }], ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addressId: r.body.addresses[0].id as number };
}

describe("đơn sỉ: thông tin xuất hoá đơn trên chi tiết đơn", () => {
  it("chưa xuất hoá đơn: lấy từ hồ sơ khách (MST, địa chỉ xuất HĐ, email)", async () => {
    const c = await khach({ taxCode: "0011900219", billingAddress: "10 Ngõ 1 Phố Vạn Phúc, Hà Nội", email: "hd@example.com" });
    const o = await api("manager", "POST", "/api/v1/b2b/orders", {
      customerId: c.id, addressId: c.addressId, deliveryDate: addDays(vnDate(), 1), clientUuid: uuid(),
      lines: [{ productId: 820, unit: "kg", qty: 2 }],
    });
    expect(o.status).toBe(201);
    const r = await api("manager", "GET", `/api/v1/b2b/orders/${o.body.id}`);
    expect(r.body.invoiceInfo).toEqual({
      source: "customer", name: "Tiệm cơm Mita", taxCode: "0011900219", address: "10 Ngõ 1 Phố Vạn Phúc, Hà Nội", email: "hd@example.com",
    });
  });

  it("khách chưa có địa chỉ xuất HĐ: dùng địa chỉ giao của đơn", async () => {
    const c = await khach({ taxCode: "0311111111" });
    const o = await api("manager", "POST", "/api/v1/b2b/orders", {
      customerId: c.id, addressId: c.addressId, deliveryDate: addDays(vnDate(), 1), clientUuid: uuid(),
      lines: [{ productId: 820, unit: "kg", qty: 1 }],
    });
    const r = await api("manager", "GET", `/api/v1/b2b/orders/${o.body.id}`);
    expect(r.body.invoiceInfo.address).toBe("10 Ngõ 1 Phố Vạn Phúc");
    expect(r.body.invoiceInfo.email).toBeNull();
  });
});
