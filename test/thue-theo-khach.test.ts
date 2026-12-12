import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv, vatByCustomer } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { guessTaxType, vatBpForTaxType, vatSummary } from "../src/worker/lib/customer-vat";

// Góp ý khách 12/12/2026: "thuế phải nối theo MST — cty là KKKNT = 0%, HKD 5%, cá nhân 5%"
const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `ttk-${Date.now()}-${++seq}`;
const setSetting = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(k, v).run();

async function newCustomer(name: string, over: Record<string, unknown> = {}) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name, customerGroupId: 1, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: `09${String(Date.now() + ++seq).slice(-8)}`, isReceiver: true }],
    addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }], ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addressId: r.body.addresses[0].id as number, taxType: r.body.taxType as string };
}
const order = (c: { id: number; addressId: number }, lines: any[]) =>
  api("manager", "POST", "/api/v1/b2b/orders", { customerId: c.id, addressId: c.addressId, deliveryDate: tomorrow(), clientUuid: uuid(), lines });

beforeAll(async () => {
  await seedBase();
  await vatByCustomer(true);
  const d = db();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await d.batch([
    // 960: thuế riêng 10% (máy chủ bỏ qua khi khoá theo khách) · 961: theo mặc định
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (960,'TK10','Nước ép 10%','kg',1000),(961,'TKD','Cam','kg',NULL)`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (960,'LOT-TK10',960,1,?1,?2,1000,1000000,1000000),(961,'LOT-TKD',961,1,?1,?2,1000,1000000,1000000)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,960,20000,'2020-01-01T00:00:00Z','active',1),(1,961,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("quy tắc thuế theo loại khách", () => {
  it("Công ty → KKKNT (-2), Hộ kinh doanh / Cá nhân → 5%; đoán loại theo tên + MST", () => {
    expect(vatBpForTaxType("company")).toBe(-2);
    expect(vatBpForTaxType("household")).toBe(500);
    expect(vatBpForTaxType("personal")).toBe(500);
    expect(guessTaxType("CÔNG TY TNHH Rau Sạch")).toBe("company");
    expect(guessTaxType("Cty CP Thực phẩm")).toBe("company");
    expect(guessTaxType("HTX Nông nghiệp Đông Anh")).toBe("company");
    expect(guessTaxType("Quán Bà Ba", "0101234567")).toBe("household");
    expect(guessTaxType("Chị Lan")).toBe("personal");
  });

  it("nhãn in: một mức → 'Thuế GTGT 5%' + ghi chú; KKKNT luôn in kể cả 0đ; đơn cũ nhiều mức → không ghi %", () => {
    expect(vatSummary([{ vatRateBp: 500, vatAmount: 300 }, { vatRateBp: 500, vatAmount: 200 }])).toEqual({ label: "Thuế GTGT 5%", amount: 500, note: "(Tổng cộng đã bao gồm thuế GTGT)" });
    expect(vatSummary([{ vatRateBp: -2, vatAmount: 0 }])).toEqual({ label: "Thuế GTGT KKKNT", amount: 0, note: "(Không kê khai, tính nộp thuế GTGT)" });
    expect(vatSummary([{ vatRateBp: 500, vatAmount: 100 }, { vatRateBp: 1000, vatAmount: 100 }])?.label).toBe("Thuế GTGT");
    expect(vatSummary([{ vatRateBp: 0, vatAmount: 0 }])).toBeNull();
  });
});

describe("hồ sơ khách: Loại khách (thuế)", () => {
  it("tự đoán khi tạo, sửa tay được, hiện trong hồ sơ", async () => {
    expect((await newCustomer("Công ty TNHH Bếp Việt")).taxType).toBe("company");
    expect((await newCustomer("Nhà hàng Sen", { taxCode: "0109998887" })).taxType).toBe("household");
    const c = await newCustomer("Anh Minh");
    expect(c.taxType).toBe("personal");
    const cur = await api("owner", "GET", `/api/v1/customers/${c.id}`);
    const r = await api("owner", "PUT", `/api/v1/customers/${c.id}`, { version: cur.body.version, taxType: "household" });
    expect(r.status).toBe(200);
    expect((await api("owner", "GET", `/api/v1/customers/${c.id}`)).body.taxType).toBe("household");
  });
});

describe("đơn sỉ: thuế cả đơn khoá theo loại khách", () => {
  it("khách công ty: mọi dòng KKKNT, thuế 0 — bỏ qua thuế máy khách gửi và thuế riêng của mặt hàng", async () => {
    const c = await newCustomer("Công ty CP Ăn Ngon");
    const r = await order(c, [{ productId: 960, unit: "kg", qty: 1 }, { productId: 961, unit: "kg", qty: 2, vatRateBp: 1000 }]);
    expect(r.status).toBe(201);
    expect(r.body.lines.map((l: any) => [l.vatRateBp, l.vatAmount])).toEqual([[-2, 0], [-2, 0]]);
    expect(r.body.total).toBe(40_000);
  });

  it("hộ kinh doanh và cá nhân: 5% cả đơn", async () => {
    const h = await newCustomer("Quán Phở Hà", { taxCode: "0101112223" });
    const r = await order(h, [{ productId: 960, unit: "kg", qty: 1, vatRateBp: 0 }, { productId: 961, unit: "kg", qty: 1 }]);
    expect(r.status).toBe(201);
    expect(r.body.lines.map((l: any) => [l.vatRateBp, l.vatAmount])).toEqual([[500, 1000], [500, 500]]);
    expect(r.body.total).toBe(31_500);
    const p = await newCustomer("Cô Hoa");
    const r2 = await order(p, [{ productId: 961, unit: "kg", qty: 1 }]);
    expect(r2.body.lines[0]).toMatchObject({ vatRateBp: 500, vatAmount: 500 });
  });

  it("báo giá và tra giá đơn sỉ theo khách", async () => {
    const c = await newCustomer("HTX Rau An Toàn");
    const q = await api("manager", "POST", "/api/v1/quotes", { customerId: c.id, lines: [{ productId: 960, unit: "kg", qty: 1, vatRateBp: 1000 }] });
    expect(q.status).toBe(201);
    expect(q.body.lines[0].vatRateBp).toBe(-2);
    const qb = await api("manager", "POST", "/api/v1/prices/quote-batch", { productIds: [960, 961], channel: "b2b", customerId: c.id });
    expect(qb.body.vatLocked).toBe(true);
    expect([qb.body.items[960].vatRateBp, qb.body.items[961].vatRateBp]).toEqual([-2, -2]);
  });

  it("tắt b2b.vat_by_customer → về thuế theo mặt hàng như trước", async () => {
    await setSetting("b2b.vat_by_customer", "0");
    try {
      const c = await newCustomer("Công ty TNHH Tắt Khoá");
      const r = await order(c, [{ productId: 960, unit: "kg", qty: 1 }]);
      expect(r.body.lines[0].vatRateBp).toBe(1000);
    } finally {
      await setSetting("b2b.vat_by_customer", "1");
    }
  });
});

describe("bán lẻ tại quầy: theo tham số pos.vat_by_customer", () => {
  it("/pos-vat-mode trả mức theo khách; khách lẻ = Cá nhân 5%", async () => {
    const c = await newCustomer("Công ty TNHH Quầy");
    const r = await api("cashier", "GET", `/api/v1/pos-vat-mode?customerId=${c.id}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ byCustomer: true, b2bByCustomer: true, taxType: "company", bp: -2 });
    expect((await api("cashier", "GET", `/api/v1/pos-vat-mode`)).body).toMatchObject({ taxType: "personal", bp: 500 });
  });
});
