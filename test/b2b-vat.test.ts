import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const tomorrow = () => addDays(vnDate(), 1);
let seq = 0;
const uuid = () => `vat-test-${Date.now()}-${++seq}`;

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
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (830,'V5','Táo 5%','kg',500),(831,'V8','Nước ép 8%','kg',800),(832,'VK','Rau KCT','kg',-1),(833,'VD','Cam mặc định','kg',NULL),(834,'GG','Xoài chưa có giá','kg',NULL),(835,'GN','Mít chưa nhập','kg',NULL)`),
    d.prepare(`INSERT INTO suppliers(id, code, name) VALUES (830,'NCC-X','Nông sản Xanh')`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, supplier_id) VALUES
      (830,'LOT-V5',830,1,?1,?2,1000,1000000,1000000,NULL),(831,'LOT-V8',831,1,?1,?2,1000,1000000,1000000,NULL),(832,'LOT-VK',832,1,?1,?2,1000,1000000,1000000,NULL),(833,'LOT-VD',833,1,?1,?2,1000,1000000,1000000,NULL),
      (834,'LOT-GG-OLD',834,1,'2026-01-01T00:00:00Z',?2,30000,10000,0,NULL),(835,'LOT-GG',834,1,?1,?2,38000,100000,100000,830)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,830,3333,'2020-01-01T00:00:00Z','active',1),(1,831,3333,'2020-01-01T00:00:00Z','active',1),(1,832,10000,'2020-01-01T00:00:00Z','active',1),(1,833,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("đơn sỉ: thuế GTGT theo dòng", () => {
  it("tính thuế từng dòng (làm tròn theo dòng), gom theo mức, tổng khớp; KCT = -1 và thuế 0", async () => {
    const c = await newCustomer("KH thuế dòng");
    const r = await order(c, [
      { productId: 830, unit: "kg", qty: 1 },                 // 3.333 × 5% = 166,65 → 167
      { productId: 831, unit: "kg", qty: 1 },                 // 3.333 × 8% = 266,64 → 267
      { productId: 832, unit: "kg", qty: 2 },                 // 20.000, KCT
      { productId: 833, unit: "kg", qty: 3, vatRateBp: 1000 }, // 30.000 × 10% = 3.000
      { productId: 833, unit: "kg", qty: 1, vatRateBp: 0 },    // 10.000 × 0% = 0
    ]);
    expect(r.status).toBe(201);
    const l = r.body.lines;
    expect(l.map((x: any) => [x.vatRateBp, x.vatAmount, x.lineTotal])).toEqual([[500, 167, 3333], [800, 267, 3333], [-1, 0, 20000], [1000, 3000, 30000], [0, 0, 10000]]);
    expect(r.body.subtotal).toBe(3333 + 3333 + 20000 + 30000 + 10000); // 66.666
    expect(r.body.vatAmount).toBe(167 + 267 + 3000); // 3.434 = cộng thuế từng dòng
    expect(r.body.total).toBe(66_666 + 3_434);
    expect(r.body.vatByLine).toBe(true);
    // thuế theo từng mức khớp tổng
    const byRate = new Map<number, number>();
    for (const x of l) if (x.vatRateBp > 0) byRate.set(x.vatRateBp, (byRate.get(x.vatRateBp) ?? 0) + x.vatAmount);
    expect([...byRate.values()].reduce((a, b) => a + b, 0)).toBe(r.body.vatAmount);
  });

  it("thuế mặc định: mặt hàng không đặt thuế suất lấy tham số product.default_vat_bp", async () => {
    await setSetting("product.default_vat_bp", "500");
    try {
      const c = await newCustomer("KH thuế mặc định");
      const r = await order(c, [{ productId: 833, unit: "kg", qty: 1 }, { productId: 831, unit: "kg", qty: 1 }]);
      expect(r.status).toBe(201);
      expect(r.body.lines[0]).toMatchObject({ vatRateBp: 500, vatAmount: 500 }); // theo setting
      expect(r.body.lines[1]).toMatchObject({ vatRateBp: 800, vatAmount: 267 }); // theo mặt hàng
      await setSetting("product.default_vat_bp", "800");
      const r2 = await order(c, [{ productId: 833, unit: "kg", qty: 1 }]);
      expect(r2.body.lines[0].vatRateBp).toBe(800);
    } finally {
      await setSetting("product.default_vat_bp", "0");
    }
  });

  it("từ chối thuế suất ngoài danh sách; null = KCT", async () => {
    const c = await newCustomer("KH thuế sai");
    const bad = await order(c, [{ productId: 833, unit: "kg", qty: 1, vatRateBp: 700 }]);
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);
    const kct = await order(c, [{ productId: 833, unit: "kg", qty: 1, vatRateBp: null }]);
    expect(kct.status).toBe(201);
    expect(kct.body.lines[0]).toMatchObject({ vatRateBp: -1, vatAmount: 0 });
    expect(kct.body.total).toBe(10_000);
  });

  it("sửa dòng đơn tính lại tổng có thuế", async () => {
    const c = await newCustomer("KH sửa đơn");
    const r = await order(c, [{ productId: 833, unit: "kg", qty: 1, vatRateBp: 500 }]);
    expect(r.body.total).toBe(10_500);
    const u = await api("manager", "PUT", `/api/v1/b2b/orders/${r.body.id}`, { lines: [{ productId: 833, unit: "kg", qty: 2, vatRateBp: 800 }] });
    expect(u.status).toBe(200);
    expect(u.body).toMatchObject({ subtotal: 20_000, vatAmount: 1_600, total: 21_600 });
  });

  it("đơn cũ (không thuế theo dòng) giữ nguyên tổng, vatByLine = false", async () => {
    const c = await newCustomer("KH đơn cũ");
    await db().batch([
      db().prepare(`INSERT INTO orders(id, code, channel, kind, store_id, customer_id, status, subtotal, total, address_id, delivery_date) VALUES (89001,'DS-OLD-0001','b2b','sale',1,?,'new',100000,100000,?,?)`).bind(c.id, c.addressId, tomorrow()),
      db().prepare(`INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, line_total) VALUES (89001,833,'kg',10000,10000,100000)`),
    ]);
    const d = await api("manager", "GET", "/api/v1/b2b/orders/89001");
    expect(d.body).toMatchObject({ subtotal: 100_000, total: 100_000, vatAmount: 0, vatByLine: false });
    expect(d.body.lines[0]).toMatchObject({ vatRateBp: 0, vatAmount: 0, lineTotal: 100_000 });
  });

  it("hạn mức nợ tính trên tổng có thuế", async () => {
    // 100.000 hàng + 10% = 110.000 > hạn mức 105.000 → bị chặn; 100.000 không thuế thì lọt
    const c = await newCustomer("KH hạn mức thuế", { creditLimit: 105_000 });
    const withVat = await order(c, [{ productId: 833, unit: "kg", qty: 10, vatRateBp: 1000 }]);
    expect(withVat.status).toBe(409);
    expect(withVat.body.error.code).toBe("credit_blocked");
    expect(withVat.body.error.details.orderAmount).toBe(110_000);
    const c2 = await newCustomer("KH hạn mức không thuế", { creditLimit: 105_000 });
    const noVat = await order(c2, [{ productId: 833, unit: "kg", qty: 10, vatRateBp: 0 }]);
    expect(noVat.status).toBe(201);
    expect(noVat.body.status).toBe("confirmed");
  });
});

describe("hoá đơn từ đơn tính thuế theo dòng", () => {
  it("giao hàng → hoá đơn có thuế từng dòng, gom theo mức, tổng khớp đơn; điều chỉnh (trả hàng) trừ đúng thuế", async () => {
    const c = await newCustomer("KH hoá đơn thuế");
    const r = await order(c, [{ productId: 830, unit: "kg", qty: 100 }, { productId: 832, unit: "kg", qty: 10 }, { productId: 831, unit: "kg", qty: 50 }]);
    expect(r.status).toBe(201);
    // 100×3333=333.300 (5% = 16.665) · 10×10000=100.000 KCT · 50×3333=166.650 (8% = 13.332)
    expect(r.body).toMatchObject({ subtotal: 599_950, vatAmount: 29_997, total: 629_947 });
    const oid = r.body.id;
    const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/pick`);
    expect(pk.status).toBe(201);
    const did = pk.body.deliveryId;
    for (const code of ["LOT-V5", "LOT-VK", "LOT-V8"]) {
      const need = code === "LOT-V5" ? 100 : code === "LOT-VK" ? 10 : 50;
      expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code, qty: need })).status).toBe(201);
    }
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {})).status).toBe(200);
    expect((await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "Anh Ba" })).status).toBe(200);
    const lines = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body.lines;
    // giao thiếu dòng Táo: 60 / 100 → tiền hàng 199.980, thuế 5% = 9.999
    const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, {
      receiverName: "Anh Tùng",
      lines: [{ orderLineId: lines[0].id, deliveredQty: 60 }, { orderLineId: lines[1].id, deliveredQty: 10 }, { orderLineId: lines[2].id, deliveredQty: 50 }],
    });
    expect(cf.status).toBe(200);
    const sub = 199_980 + 100_000 + 166_650; // 466.630
    const vat = 9_999 + 0 + 13_332; // 23.331
    expect(cf.body.invoice).toMatchObject({ subtotal: sub, total: sub + vat });
    const inv = (await api("accountant", "GET", `/api/v1/invoices/${cf.body.invoice.id}`)).body;
    expect(inv.vatAmount).toBe(vat);
    expect(inv.total).toBe(sub + vat);
    const il = await db().prepare(`SELECT vat_rate_bp, vat_amount, amount FROM invoice_lines WHERE invoice_id = ? ORDER BY id`).bind(cf.body.invoice.id).all<any>();
    expect(il.results.map((x) => [x.vat_rate_bp, x.vat_amount, x.amount])).toEqual([[500, 9_999, 199_980], [-1, 0, 100_000], [800, 13_332, 166_650]]);
    // đơn hoàn tất: tổng đơn = hoá đơn
    const done = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body;
    expect(done).toMatchObject({ status: "completed", subtotal: sub, total: sub + vat });
    // trả 10 kg táo (33.330, thuế 5% = 1.667 làm tròn từ 1.666,5)
    const ret = await api("manager", "POST", `/api/v1/b2b/orders/${oid}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 10, unit: "kg", restock: true, reason: "Hỏng" }] });
    expect(ret.status).toBe(201);
    expect(ret.body.invoice.total).toBe(-(33_330 + 1_667));
    // báo cáo thuế GTGT tách theo mức (có KCT = -1)
    const rep = await api("accountant", "GET", `/api/v1/reports/vat?period=${vnDate().slice(0, 7)}`);
    expect(rep.status).toBe(200);
    const rates = rep.body.output.byRate.map((x: any) => x.rateBp);
    expect(rates).toEqual(expect.arrayContaining([-1, 500, 800]));
  });

  it("hoá đơn của đơn cũ (vat_by_line = 0) vẫn tính thuế ở cấp hoá đơn theo invoice.vat_rate_bp", async () => {
    await setSetting("invoice.vat_rate_bp", "800");
    try {
      const c = await newCustomer("KH hoá đơn cũ");
      const r = await order(c, [{ productId: 833, unit: "kg", qty: 10, vatRateBp: 500 }]);
      const oid = r.body.id;
      // biến thành đơn kiểu cũ: không thuế theo dòng
      await db().batch([
        db().prepare(`UPDATE orders SET vat_by_line = 0, subtotal = 100000, total = 100000 WHERE id = ?`).bind(oid),
        db().prepare(`UPDATE order_lines SET vat_rate_bp = 0, vat_amount = 0 WHERE order_id = ?`).bind(oid),
      ]);
      const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/pick`);
      const did = pk.body.deliveryId;
      await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: "LOT-VD", qty: 10 });
      await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {});
      await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "A" });
      const ol = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body.lines;
      const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, { receiverName: "B", lines: [{ orderLineId: ol[0].id, deliveredQty: 10 }] });
      expect(cf.status).toBe(200);
      expect(cf.body.invoice).toMatchObject({ subtotal: 100_000, total: 108_000 }); // cách cũ: 8% trên tổng
      const done = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body;
      expect(done.total).toBe(100_000); // đơn cũ không đổi tổng
    } finally {
      await setSetting("invoice.vat_rate_bp", "0");
    }
  });
});

describe("gợi ý giá từ giá nhập", () => {
  it("chưa có giá: suggested = làm tròn lên nghìn(giá nhập mới nhất × (1 + lãi)); người có quyền xem giá vốn thấy lô + NCC", async () => {
    const r = await api("manager", "GET", "/api/v1/prices/quote?productId=834&channel=b2b");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ source: "suggested", suggested: 44_000, unitPrice: 44_000, marginBp: 1500, lastCost: 38_000, supplier: "Nông sản Xanh" });
    expect(r.body.lot.code).toBe("LOT-GG");
    expect(r.body.vatRateBp).toBe(0); // setting test = 0
  });

  it("làm tròn lên nghìn và đọc % lãi từ setting", async () => {
    await setSetting("b2b.suggest_margin_bp", "1000");
    try {
      const r = await api("owner", "GET", "/api/v1/prices/quote?productId=834&channel=b2b");
      expect(r.body.suggested).toBe(42_000); // 41.800 → 42.000
      expect(r.body.marginBp).toBe(1000);
    } finally {
      await setSetting("b2b.suggest_margin_bp", "1500");
    }
  });

  it("người không có prices.view_cost chỉ thấy giá gợi ý, không thấy giá nhập / lô / NCC", async () => {
    const r = await api("cashier", "GET", "/api/v1/prices/quote?productId=834&channel=b2b");
    expect(r.status).toBe(200);
    expect(r.body.suggested).toBe(44_000);
    expect(r.body).not.toHaveProperty("lastCost");
    expect(r.body).not.toHaveProperty("marginBp"); // A11-02: biên lãi + giá gợi ý cho phép suy ra giá nhập
    expect(r.body).not.toHaveProperty("lot");
    expect(r.body).not.toHaveProperty("supplier");
    expect(JSON.stringify(r.body)).not.toContain("38000");
    expect(JSON.stringify(r.body)).not.toContain("Nông sản");
  });

  it("A11-02: thu ngân và nhân viên online không nhận marginBp (chỉ unitPrice + nguồn suggested)", async () => {
    for (const role of ["cashier", "online_staff"]) {
      const r = await api(role, "GET", "/api/v1/prices/quote?productId=834&channel=b2b");
      expect(r.status, role).toBe(200);
      expect(r.body, role).toMatchObject({ unitPrice: 44_000, source: "suggested", kind: "suggested", suggested: 44_000 });
      expect(r.body, role).not.toHaveProperty("marginBp");
      expect(JSON.stringify(r.body), role).not.toContain("1500");
    }
  });

  it("không có quyền xem giá bán → 403; chưa từng nhập hàng → vẫn 422 no_price; kênh POS không có gợi ý", async () => {
    expect((await api("warehouse", "GET", "/api/v1/prices/quote?productId=834&channel=b2b")).status).toBe(403);
    const none = await api("manager", "GET", "/api/v1/prices/quote?productId=835&channel=b2b");
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe("no_price");
    const pos = await api("manager", "GET", "/api/v1/prices/quote?productId=834&channel=pos");
    expect(pos.status).toBe(422);
  });

  it("đơn sỉ cho hàng chưa có giá: nhận đúng giá gợi ý (mọi nhân viên), giá khác chỉ người có quyền duyệt", async () => {
    const c = await newCustomer("KH giá gợi ý");
    const ok = await order(c, [{ productId: 834, unit: "kg", qty: 2, unitPrice: 44_000, vatRateBp: 0 }], {}, "manager");
    expect(ok.status).toBe(201);
    expect(ok.body.lines[0]).toMatchObject({ unitPrice: 44_000, lineTotal: 88_000 });
    const noPrice = await order(c, [{ productId: 834, unit: "kg", qty: 2 }]);
    expect(noPrice.status).toBe(422);
    const other = await order(c, [{ productId: 834, unit: "kg", qty: 1, unitPrice: 50_000 }], {}, "owner");
    expect(other.status).toBe(201); // owner có b2b.approve: nhập giá tay
  });
});

describe("mã khách và mã chi nhánh", () => {
  it("tự sinh KH-xxxx và chi nhánh -CN01, -CN02", async () => {
    const c = await newCustomer("KH tự sinh", {
      addresses: [{ label: "Cơ sở 1", address: "1 Lê Lợi", isDefault: true }, { label: "Cơ sở 2", address: "2 Lê Lợi" }],
    });
    expect(c.code).toMatch(/^KH-\d{4}$/);
    expect(c.body.addresses.map((a: any) => a.code)).toEqual([`${c.code}-CN01`, `${c.code}-CN02`]);
    // thêm địa chỉ sau: tiếp CN03
    const add = await api("manager", "POST", `/api/v1/customers/${c.id}/addresses`, { label: "Cơ sở 3", address: "3 Lê Lợi" });
    expect(add.status).toBe(201);
    expect(add.body.addresses.map((a: any) => a.code)).toEqual([`${c.code}-CN01`, `${c.code}-CN02`, `${c.code}-CN03`]);
  });

  it("nhập tay mã khách (viết hoa, trim); trùng → 409 tiếng Việt; chi nhánh nhập tay kiểm trùng trong khách", async () => {
    const a = await newCustomer("KH mã tay", { code: "  kh-tay-01 " });
    expect(a.code).toBe("KH-TAY-01");
    expect(a.body.addresses[0].code).toBe("KH-TAY-01-CN01");
    const dup = await api("owner", "POST", "/api/v1/customers", {
      name: "Trùng mã", type: "b2b", customerGroupId: 1, creditLimit: 0, paymentTermsDays: 0, code: "KH-TAY-01",
      contacts: [{ name: "A", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("customer_code_taken");
    expect(dup.body.error.message).toContain("đã có");
    // chi nhánh nhập tay + tự sinh bỏ qua mã đã dùng
    const b = await newCustomer("KH chi nhánh tay", {
      code: "KH-TAY-02",
      addresses: [{ code: "KH-TAY-02-CN01", label: "Gốc", address: "1 Lê Lợi", isDefault: true }, { label: "Tự sinh", address: "2 Lê Lợi" }, { code: "CN-RIENG", label: "Riêng", address: "3 Lê Lợi" }],
    });
    expect(b.body.addresses.map((x: any) => x.code)).toEqual(["KH-TAY-02-CN01", "KH-TAY-02-CN02", "CN-RIENG"]);
    const dupBranch = await api("manager", "POST", `/api/v1/customers/${b.id}/addresses`, { code: "cn-rieng", label: "Lại", address: "4 Lê Lợi" });
    expect(dupBranch.status).toBe(409);
    expect(dupBranch.body.error.code).toBe("branch_code_taken");
    const twice = await api("owner", "POST", "/api/v1/customers", {
      name: "Hai CN trùng", type: "b2b", customerGroupId: 1, creditLimit: 0, paymentTermsDays: 0,
      contacts: [{ name: "A", isReceiver: true }], addresses: [{ code: "X1", label: "A", address: "1 Lê Lợi", isDefault: true }, { code: "x1", label: "B", address: "2 Lê Lợi" }],
    });
    expect(twice.status).toBe(409);
  });

  it("mã tự sinh bỏ qua mã đã bị nhập tay chiếm", async () => {
    const seqRow = await db().prepare(`SELECT seq FROM doc_sequences WHERE prefix='KH' AND day='-'`).first<{ seq: number }>();
    const next = `KH-${String((seqRow?.seq ?? 0) + 1).padStart(4, "0")}`;
    const manual = await newCustomer("Chiếm mã", { code: next });
    expect(manual.code).toBe(next);
    const auto = await newCustomer("Tự sinh sau");
    expect(auto.code).not.toBe(next);
    expect(auto.code).toMatch(/^KH-\d{4}$/);
  });

  it("mã không hợp lệ bị từ chối", async () => {
    const r = await api("owner", "POST", "/api/v1/customers", {
      name: "Mã xấu", type: "b2b", customerGroupId: 1, creditLimit: 0, paymentTermsDays: 0, code: "KH 7 !!",
      contacts: [{ name: "A", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
  });
});

describe("sản phẩm: thuế suất riêng", () => {
  it("đặt / đọc / để trống thuế suất của mặt hàng; giá trị lạ bị từ chối; sửa không gửi vatRateBp giữ nguyên", async () => {
    const c = await api("manager", "POST", "/api/v1/products", { sku: "VAT-NEW", name: "Hàng thuế", baseUnit: "kg", vatRateBp: 800, units: [] });
    expect(c.status).toBe(201);
    expect(c.body.vatRateBp).toBe(800);
    const keep = await api("manager", "PUT", `/api/v1/products/${c.body.id}`, { sku: "VAT-NEW", name: "Hàng thuế 2", baseUnit: "kg", version: c.body.version, units: [] });
    expect(keep.body.vatRateBp).toBe(800);
    const clear = await api("manager", "PUT", `/api/v1/products/${c.body.id}`, { sku: "VAT-NEW", name: "Hàng thuế 2", baseUnit: "kg", version: keep.body.version, vatRateBp: null, units: [] });
    expect(clear.body.vatRateBp).toBeNull();
    const bad = await api("manager", "POST", "/api/v1/products", { sku: "VAT-BAD", name: "Sai thuế", baseUnit: "kg", vatRateBp: 700, units: [] });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const list = await api("manager", "GET", "/api/v1/products?limit=5");
    expect(list.body).toHaveProperty("defaultVatBp");
  });
});
