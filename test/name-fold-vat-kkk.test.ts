import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { foldText, foldLike } from "../src/worker/lib/fold";
import { headerVatRateName } from "../src/worker/services/einvoice/misa";
import { matchScore } from "../src/worker/lib/search-rank";

const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `kkk-test-${Date.now()}-${++seq}`;

async function newCustomer(name: string) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000002", isReceiver: true }],
    addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addressId: r.body.addresses[0].id as number };
}
const order = (c: { id: number; addressId: number }, lines: any[]) =>
  api("manager", "POST", "/api/v1/b2b/orders", { customerId: c.id, addressId: c.addressId, deliveryDate: tomorrow(), clientUuid: uuid(), lines });

const search = async (q: string) => (await api("manager", "GET", `/api/v1/products?q=${encodeURIComponent(q)}`)).body.items.map((p: any) => p.name as string);

beforeAll(async () => {
  await seedBase();
  const d = db();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await d.batch([
    d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9501,'FOLD1','Đậu Hà Lan','kg'),(9502,'FOLD2','Ăn Quả Trộn','kg'),(9503,'FOLD3','Rau muống','kg')`),
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (9510,'KKK1','Hàng KKK','kg',-2),(9511,'KKK2','Hàng KCT','kg',-1),(9512,'KKK3','Hàng 5%','kg',500),(9513,'KKK4','Hàng 8% ghi đè','kg',800)`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (9510,'LOT-KKK1',9510,1,?1,?2,1000,1000000,1000000),(9511,'LOT-KKK2',9511,1,?1,?2,1000,1000000,1000000),(9512,'LOT-KKK3',9512,1,?1,?2,1000,1000000,1000000),(9513,'LOT-KKK4',9513,1,?1,?2,1000,1000000,1000000)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,9510,10000,'2020-01-01T00:00:00Z','active',1),(1,9511,10000,'2020-01-01T00:00:00Z','active',1),(1,9512,10000,'2020-01-01T00:00:00Z','active',1),(1,9513,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("chuẩn hoá tên (foldText) và cột name_fold", () => {
  it("foldText: hoa/thường, dấu, đ, khoảng trắng; foldLike thoát ký tự LIKE", () => {
    expect(foldText("  ĐẬU   Hà  Lan ")).toBe("dau ha lan");
    expect(foldText("Ăn Quả")).toBe("an qua");
    expect(foldLike("50%_x")).toBe("%50\\%\\_x%");
  });

  it("trigger SQL cho kết quả giống foldText (kể cả khi sửa tên) và dữ liệu dạng NFD", async () => {
    const rows = await db().prepare(`SELECT id, name, name_fold FROM products WHERE id IN (9501, 9502, 9503)`).all<any>();
    for (const r of rows.results) expect(r.name_fold).toBe(foldText(r.name));
    await db().prepare(`UPDATE products SET name = ? WHERE id = 9503`).bind("Rau  MUỐNG Xào").run();
    expect((await db().prepare(`SELECT name_fold FROM products WHERE id = 9503`).first<any>())!.name_fold).toBe("rau muong xao");
    await db().prepare(`UPDATE products SET name = 'Rau muống' WHERE id = 9503`).run();
    const nfd = "Đậu".normalize("NFD") + " nành";
    await db().prepare(`UPDATE products SET name = ? WHERE id = 9503`).bind(nfd).run();
    expect((await db().prepare(`SELECT name_fold FROM products WHERE id = 9503`).first<any>())!.name_fold).toBe("dau nanh");
    await db().prepare(`UPDATE products SET name = 'Rau muống' WHERE id = 9503`).run();
  });
});

describe("tìm hàng không phân biệt hoa/thường và dấu", () => {
  it('"dau" ra "Đậu", "ĐẬU" ra "đậu", "ăn" ra "Ăn"', async () => {
    expect(await search("dau")).toContain("Đậu Hà Lan");
    expect(await search("ĐẬU")).toContain("Đậu Hà Lan");
    expect(await search("đậu hà")).toContain("Đậu Hà Lan");
    expect(await search("ăn")).toContain("Ăn Quả Trộn");
    expect(await search("AN QUA")).toContain("Ăn Quả Trộn");
    expect(await search("ha lan")).toContain("Đậu Hà Lan");
    expect(await search("rau mu")).toContain("Rau muống");
    expect(await search("dau")).not.toContain("Rau muống");
  });

  it("vẫn tìm theo mã (không phân biệt hoa/thường) và xếp hạng theo độ khớp không dấu", async () => {
    expect(await search("fold2")).toContain("Ăn Quả Trộn");
    const r = await api("manager", "GET", `/api/v1/products?q=${encodeURIComponent("dau")}&sort=relevance`);
    expect(r.body.items[0].name).toBe("Đậu Hà Lan");
    expect(matchScore("dau", "Đậu Hà Lan")).toBe(1);
  });

  it("tìm khách hàng sỉ / lẻ không dấu", async () => {
    const c = await api("owner", "POST", "/api/v1/customers", {
      name: "Nguyễn Văn Đức", type: "b2b", customerGroupId: 1, creditLimit: 0, paymentTermsDays: 0,
      contacts: [{ name: "A", phone: "0900000003", isReceiver: true }], addresses: [{ label: "Kho", address: "2 Lê Lợi", isDefault: true }],
    });
    expect(c.status).toBe(201);
    const find = async (q: string) => (await api("manager", "GET", `/api/v1/customers?q=${encodeURIComponent(q)}`)).body.items.map((x: any) => x.name);
    expect(await find("duc")).toContain("Nguyễn Văn Đức");
    expect(await find("NGUYEN van")).toContain("Nguyễn Văn Đức");
    const rn = await api("owner", "POST", "/api/v1/pos/customers", { name: "Trần Thị Ánh", phone: "0911222333" });
    if (rn.status === 201) {
      const r = await api("cashier", "GET", `/api/v1/pos/customers?q=${encodeURIComponent("anh")}`);
      expect(r.body.items.map((x: any) => x.name)).toContain("Trần Thị Ánh");
    }
  });
});

describe("thuế GTGT -2 = Không kê khai thuế", () => {
  it("CHECK của products cho phép -2 và vẫn từ chối mã lạ", async () => {
    const ok = await db().prepare(`UPDATE products SET vat_rate_bp = -2 WHERE id = 9512`).run();
    expect(ok.success).toBe(true);
    await db().prepare(`UPDATE products SET vat_rate_bp = 500 WHERE id = 9512`).run();
    await expect(db().prepare(`UPDATE products SET vat_rate_bp = -3 WHERE id = 9512`).run()).rejects.toThrow();
  });

  it("API tạo và sửa hàng nhận -2", async () => {
    const c = await api("manager", "POST", "/api/v1/products", { sku: "KKK-NEW", name: "Hàng mới KKK", baseUnit: "kg", vatRateBp: -2, units: [] });
    expect(c.status).toBe(201);
    expect(c.body.vatRateBp).toBe(-2);
    const keep = await api("manager", "PUT", `/api/v1/products/${c.body.id}`, { sku: "KKK-NEW", name: "Hàng mới KKK 2", baseUnit: "kg", version: c.body.version, units: [] });
    expect(keep.status).toBe(200);
    expect(keep.body.vatRateBp).toBe(-2);
    const to5 = await api("manager", "PUT", `/api/v1/products/${c.body.id}`, { sku: "KKK-NEW", name: "Hàng mới KKK 2", baseUnit: "kg", version: keep.body.version, vatRateBp: 500, units: [] });
    expect(to5.body.vatRateBp).toBe(500);
  });

  it("đơn có dòng -2: thuế 0, theo mặc định của hàng; hoá đơn + báo cáo thuế hiện dòng riêng; MISA ghi KKKNT", async () => {
    const c = await newCustomer("KH không kê khai");
    const r = await order(c, [
      { productId: 9510, unit: "kg", qty: 10 },                  // theo hàng: -2
      { productId: 9511, unit: "kg", qty: 10 },                  // theo hàng: KCT
      { productId: 9512, unit: "kg", qty: 10 },                  // theo hàng: 5% → 5.000
      { productId: 9513, unit: "kg", qty: 10, vatRateBp: -2 },   // ghi đè: -2
    ]);
    expect(r.status).toBe(201);
    expect(r.body.lines.map((x: any) => [x.vatRateBp, x.vatAmount])).toEqual([[-2, 0], [-1, 0], [500, 5000], [-2, 0]]);
    expect(r.body).toMatchObject({ subtotal: 400_000, vatAmount: 5000, total: 405_000 });
    const bad = await order(c, [{ productId: 9512, unit: "kg", qty: 1, vatRateBp: -3 }]);
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);

    const oid = r.body.id;
    const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/pick`);
    expect(pk.status).toBe(201);
    const did = pk.body.deliveryId;
    for (const [code, qty] of [["LOT-KKK1", 10], ["LOT-KKK2", 10], ["LOT-KKK3", 10], ["LOT-KKK4", 10]] as const) {
      const sc = await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code, qty }); expect(sc.status).toBe(201);
    }
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "Anh Ba" })).status).toBe(200);
    const lines = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body.lines;
    const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, {
      receiverName: "Anh Tùng",
      lines: lines.map((l: any) => ({ orderLineId: l.id, deliveredQty: 10 })),
    });
    expect(cf.status).toBe(200);
    expect(cf.body.invoice).toMatchObject({ subtotal: 400_000, total: 405_000 });
    const il = await db().prepare(`SELECT vat_rate_bp, vat_amount FROM invoice_lines WHERE invoice_id = ? ORDER BY id`).bind(cf.body.invoice.id).all<any>();
    expect(il.results.map((x) => [x.vat_rate_bp, x.vat_amount])).toEqual([[-2, 0], [-1, 0], [500, 5000], [-2, 0]]);

    const rep = await api("accountant", "GET", `/api/v1/reports/vat?period=${vnDate().slice(0, 7)}`);
    expect(rep.status).toBe(200);
    const kkk = rep.body.output.byRate.find((x: any) => x.rateBp === -2);
    expect(kkk).toMatchObject({ vat: 0, base: 200_000 });
    expect(rep.body.output.byRate.find((x: any) => x.rateBp === 500).vat).toBe(5000);
    expect(rep.body.output.vat).toBe(5000);
  });

  it("MISA: mã KKKNT cho dòng -2, KCT cho -1, nhiều mức vẫn 'Nhiều mức'", () => {
    const doc = (rates: number[]) => ({ vatRateBp: 0, lines: rates.map((bp) => ({ vatRateBp: bp })) }) as any;
    expect(headerVatRateName(doc([-2, -2]))).toBe("KKKNT");
    expect(headerVatRateName(doc([-1]))).toBe("KCT");
    expect(headerVatRateName(doc([-2, -1]))).toBe("Nhiều mức");
  });
});
