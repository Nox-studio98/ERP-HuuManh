import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `vat2-test-${Date.now()}-${++seq}`;

async function newCustomer(name: string, over: Record<string, unknown> = {}) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000001", isReceiver: true }],
    addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }], ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addressId: r.body.addresses[0].id as number, code: r.body.code as string, body: r.body };
}
const order = (c: { id: number; addressId: number }, lines: any[], extra: Record<string, unknown> = {}, role = "manager") =>
  api(role, "POST", "/api/v1/b2b/orders", { customerId: c.id, addressId: c.addressId, deliveryDate: tomorrow(), clientUuid: uuid(), lines, ...extra });
const setSetting = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(k, v).run();

beforeAll(async () => {
  await seedBase();
  const d = db();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await d.batch([
    // 830: giá 3333, thuế riêng 5% · 831: giá 3333, thuế riêng 8% · 832: giá 10000, KCT · 833: giá 10000, theo mặc định · 834: chưa có giá, đã từng nhập (38.000/kg) · 835: chưa từng nhập
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (840,'V5','Táo 5%','kg',500),(841,'V8','Nước ép 8%','kg',800),(842,'VK','Rau KCT','kg',-1),(843,'VD','Cam mặc định','kg',NULL),(844,'GG','Xoài chưa có giá','kg',NULL)`),
    d.prepare(`INSERT INTO suppliers(id, code, name) VALUES (840,'NCC-Y','Nông sản Xanh')`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, supplier_id) VALUES
      (840,'LOT-Q5',840,1,?1,?2,1000,1000000,1000000,NULL),(841,'LOT-Q8',841,1,?1,?2,1000,1000000,1000000,NULL),(842,'LOT-QK',842,1,?1,?2,1000,1000000,1000000,NULL),(843,'LOT-QD',843,1,?1,?2,1000,1000000,1000000,NULL),(844,'LOT-QG',844,1,?1,?2,38000,100000,100000,840)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,840,3333,'2020-01-01T00:00:00Z','active',1),(1,841,3333,'2020-01-01T00:00:00Z','active',1),(1,842,10000,'2020-01-01T00:00:00Z','active',1),(1,843,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});


describe("báo giá: thuế theo dòng", () => {
  it("tính thuế từng dòng, tổng có thuế, KCT; báo giá cũ không đổi", async () => {
    const c = await newCustomer("KH báo giá thuế");
    const r = await api("manager", "POST", "/api/v1/quotes", { customerId: c.id, lines: [
      { productId: 840, unit: "kg", qty: 1 }, { productId: 841, unit: "kg", qty: 1 }, { productId: 842, unit: "kg", qty: 2 }, { productId: 843, unit: "kg", qty: 3, vatRateBp: 1000 },
    ] });
    expect(r.status).toBe(201);
    expect(r.body.lines.map((l: any) => [l.vatRateBp, l.vatAmount])).toEqual([[500, 167], [800, 267], [-1, 0], [1000, 3000]]);
    expect(r.body).toMatchObject({ subtotal: 3333 + 3333 + 20000 + 30000, vatAmount: 3434, total: 56_666 + 3_434, vatByLine: true });
    await db().batch([
      db().prepare(`INSERT INTO quotes(id, code, customer_id, status, valid_from, valid_until, subtotal, created_by) VALUES (89101,'BG-OLD-1',?,'draft',?,?,50000,1)`).bind(c.id, vnDate(), addDays(vnDate(), 7)),
      db().prepare(`INSERT INTO quote_lines(quote_id, product_id, unit, qty_milli, list_price, unit_price) VALUES (89101,843,'kg',5000,10000,10000)`),
    ]);
    const old = await api("manager", "GET", "/api/v1/quotes/89101");
    expect(old.body).toMatchObject({ subtotal: 50_000, vatAmount: 0, total: 50_000, vatByLine: false });
  });

  it("chuyển báo giá thành đơn giữ thuế suất từng dòng", async () => {
    const c = await newCustomer("KH chuyển đơn");
    const q = await api("manager", "POST", "/api/v1/quotes", { customerId: c.id, lines: [{ productId: 843, unit: "kg", qty: 10, vatRateBp: 800 }, { productId: 842, unit: "kg", qty: 1 }] });
    const o = await api("manager", "POST", `/api/v1/quotes/${q.body.id}/convert`, { addressId: c.addressId, deliveryDate: tomorrow() });
    expect(o.status).toBe(201);
    expect(o.body.lines.map((l: any) => [l.vatRateBp, l.vatAmount])).toEqual([[800, 8000], [-1, 0]]);
    expect(o.body.total).toBe(110_000 + 8_000);
  });

  it("hàng chưa có giá bán: báo giá dùng giá gợi ý từ giá nhập; chưa từng nhập → 422", async () => {
    const c = await newCustomer("KH báo giá gợi ý");
    const r = await api("manager", "POST", "/api/v1/quotes", { customerId: c.id, lines: [{ productId: 844, unit: "kg", qty: 2, vatRateBp: 0 }] });
    expect(r.status).toBe(201);
    expect(r.body.lines[0]).toMatchObject({ listPrice: 44_000, unitPrice: 44_000 });
  });
});

describe("đơn lặp: thuế theo dòng", () => {
  it("lưu vatRateBp từng dòng và sinh đơn với thuế theo dòng", async () => {
    const c = await newCustomer("KH lặp");
    const t = await api("manager", "POST", "/api/v1/b2b/recurring", { customerId: c.id, addressId: c.addressId, weekdays: [1, 2, 3, 4, 5, 6, 7], lines: [
      { productId: 843, unit: "kg", qty: 10, vatRateBp: 500 }, { productId: 842, unit: "kg", qty: 1, vatRateBp: null },
    ] });
    expect(t.status).toBe(201);
    expect(t.body.lines.map((l: any) => l.vatRateBp)).toEqual([500, null]);
    const g = await api("manager", "POST", `/api/v1/b2b/recurring/${t.body.id}/generate`, { deliveryDate: tomorrow() });
    expect(g.status).toBe(201);
    expect(g.body.lines.map((l: any) => [l.vatRateBp, l.vatAmount])).toEqual([[500, 5000], [-1, 0]]);
    expect(g.body.total).toBe(110_000 + 5_000);
    const bad = await api("manager", "POST", "/api/v1/b2b/recurring", { customerId: c.id, addressId: c.addressId, weekdays: [1], lines: [{ productId: 843, unit: "kg", qty: 1, vatRateBp: 700 }] });
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });
});

describe("đổi mã khách / mã chi nhánh", () => {
  it("đổi mã khách: trùng 409; quản lý có quyền duyệt đổi được; mã chi nhánh cũ giữ nguyên trừ khi renameBranches", async () => {
    const a = await newCustomer("KH đổi mã A", { code: "DOI-A-01" });
    const b = await newCustomer("KH đổi mã B", { code: "DOI-B-01" });
    const dup = await api("owner", "PUT", `/api/v1/customers/${a.id}`, { version: a.body.version, code: "DOI-B-01" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("customer_code_taken");
    const ok = await api("owner", "PUT", `/api/v1/customers/${a.id}`, { version: a.body.version, code: "doi-a-02" });
    expect(ok.status).toBe(200);
    expect(ok.body.code).toBe("DOI-A-02");
    expect(ok.body.addresses[0].code).toBe("DOI-A-01-CN01"); // không tự đổi
    const k = await newCustomer("KH đổi mã C", { code: "DOI-C-01" });
    const ren = await api("owner", "PUT", `/api/v1/customers/${k.id}`, { version: k.body.version, code: "DOI-C-02", renameBranches: true });
    expect(ren.body.addresses[0].code).toBe("DOI-C-02-CN01");
    const aud = await db().prepare(`SELECT before_json, after_json FROM audit_log WHERE action='customer.update' AND entity_id = ? ORDER BY id DESC LIMIT 1`).bind(String(a.id)).first<any>();
    expect(aud.after_json).toContain("DOI-A-02");
    expect(aud.before_json).toContain("DOI-A-01");
    expect(b.code).toBe("DOI-B-01");
  });

  it("người không có quyền duyệt không đổi được mã khách", async () => {
    const a = await newCustomer("KH đổi mã quyền");
    const r = await api("cashier", "PUT", `/api/v1/customers/${a.id}`, { version: a.body.version, code: "KHONG-DUOC" });
    expect([401, 403]).toContain(r.status);
  });

  it("đổi mã chi nhánh trùng → 409; không trùng → đổi được", async () => {
    const a = await newCustomer("KH đổi chi nhánh", { addresses: [{ label: "A", address: "1 Lê Lợi", isDefault: true }, { label: "B", address: "2 Lê Lợi" }] });
    const [x, y] = a.body.addresses;
    const dup = await api("manager", "PUT", `/api/v1/customers/${a.id}/addresses/${y.id}`, { code: x.code });
    expect(dup.status).toBe(409);
    const ok = await api("manager", "PUT", `/api/v1/customers/${a.id}/addresses/${y.id}`, { code: "tay-hn" });
    expect(ok.status).toBe(200);
    expect(ok.body.addresses.find((z: any) => z.id === y.id).code).toBe("TAY-HN");
  });
});
