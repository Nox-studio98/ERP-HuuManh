import { beforeAll, describe, expect, it } from "vitest";
import { api, db, mkNcc, mkProduct, mkSentPo, mkSupplier, ncc, seedBase, V, type NccSession } from "./ncc-helpers";
import { seedShop } from "./shop-helpers";
import { vnDate } from "../src/worker/lib/time";

// Nhóm Giao dịch — đợt 5: cổng NCC mở rộng (DX-16): bảng giá hằng ngày, báo giao hàng, gửi hoá đơn, xác nhận số dư; IDOR theo supplier_id
let A: NccSession;
let B: NccSession;
const today = vnDate();

beforeAll(async () => {
  await seedShop();
  await seedBase();
  await mkSupplier(9751, "NCC Cổng A");
  await mkSupplier(9752, "NCC Cổng B");
  for (const id of [9761, 9762]) await mkProduct(id, { stockMilli: 0, cost: 30000 });
  await db().prepare(`INSERT INTO product_suppliers(product_id, supplier_id, lead_time_days) VALUES (9761, 9751, 1)`).run();
  await db().prepare(`INSERT INTO product_suppliers(product_id, supplier_id, lead_time_days) VALUES (9762, 9752, 1)`).run();
  A = await mkNcc(9751, "gd-a@example.com");
  B = await mkNcc(9752, "gd-b@example.com");
});

describe("bảng giá hằng ngày", () => {
  it("chỉ thấy/báo giá mặt hàng của mình; sửa trong ngày ghi đè; ERP xem được", async () => {
    const l = await ncc(A, "GET", "/quotes");
    expect(l.body.items.map((x: any) => x.productId)).toEqual([9761]);
    expect((await ncc(A, "PUT", "/quotes", { items: [{ productId: 9762, price: 1000 }] })).status).toBe(403); // hàng của NCC khác
    expect((await ncc(A, "PUT", "/quotes", { items: [{ productId: 9761, price: 31_000 }] })).status).toBe(200);
    expect((await ncc(A, "PUT", "/quotes", { items: [{ productId: 9761, price: 32_000, note: "Đợt sáng" }] })).status).toBe(200);
    expect((await ncc(A, "GET", "/quotes")).body.items[0].price).toBe(32_000);
    expect((await ncc(A, "PUT", "/quotes", { date: "2020-01-01", items: [{ productId: 9761, price: 1 }] })).status).toBe(422);
    expect((await ncc(B, "GET", "/quotes")).body.items[0].price).toBeNull(); // B không thấy giá của A
    const erp = await api("manager", "GET", `${V}/supplier-quotes?date=${today}`);
    expect(erp.body.items.length).toBe(1);
    expect(erp.body.items[0]).toMatchObject({ supplierId: 9751, productId: 9761, price: 32_000 });
    expect((await api("cashier", "GET", `${V}/supplier-quotes`)).status).toBe(403);
  });
});

describe("báo giao hàng (ASN)", () => {
  it("báo trên PO đã xác nhận, đúng số lượng; IDOR; hiện bên ERP; huỷ", async () => {
    const po = await mkSentPo(9751, [{ productId: 9761, qty: 10 }]);
    const poB = await mkSentPo(9752, [{ productId: 9762, qty: 5 }]);
    const eta = new Date(Date.now() + 86400_000).toISOString();
    // chưa xác nhận → không báo giao được
    expect((await ncc(A, "POST", `/orders/${po.id}/deliveries`, { eta, lines: [{ lineId: po.lines[0].id, qtyMilli: 1000 }] })).status).toBe(409);
    const conf = await ncc(A, "POST", `/orders/${po.id}/respond`, { action: "confirm", version: po.version });
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    const lineId = po.lines[0].id;
    expect((await ncc(A, "POST", `/orders/${po.id}/deliveries`, { eta, lines: [{ lineId, qtyMilli: 99_999_000 }] })).status).toBe(422);
    const ok = await ncc(A, "POST", `/orders/${po.id}/deliveries`, { eta, vehicle: "29C-123.45", driverPhone: "0900111222", lines: [{ lineId, qtyMilli: 6000 }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await ncc(B, "POST", `/orders/${po.id}/deliveries`, { eta, lines: [{ lineId, qtyMilli: 1000 }] })).status).toBe(404);
    expect((await ncc(B, "GET", `/orders/${po.id}/deliveries`)).status).toBe(404);
    expect((await ncc(A, "POST", `/orders/${poB.id}/deliveries`, { eta, lines: [{ lineId: poB.lines[0].id, qtyMilli: 1000 }] })).status).toBe(404);
    const sub = await api("manager", "GET", `${V}/supplier-submissions`);
    expect(sub.body.deliveries.find((d: any) => d.code === ok.body.code)).toMatchObject({ poCode: po.code, vehicle: "29C-123.45" });
    expect((await ncc(B, "POST", `/deliveries/${ok.body.code}/cancel`)).status).toBe(404);
    expect((await ncc(A, "POST", `/deliveries/${ok.body.code}/cancel`)).status).toBe(200);
    expect((await ncc(A, "POST", `/deliveries/${ok.body.code}/cancel`)).status).toBe(409);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'ncc.delivery%' AND actor LIKE 'supplier_account:%'`).first<any>())!.n).toBeGreaterThanOrEqual(2);
  });
});

describe("gửi hoá đơn + xác nhận số dư", () => {
  it("NCC gửi hoá đơn → kế toán nhận vào hoá đơn đầu vào; trùng số chặn; ngày tương lai chặn", async () => {
    const r = await ncc(A, "POST", "/invoices", { invoiceNo: "NCC-A-001", invoiceDate: today, total: 1_080_000, vatAmount: 80_000 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await ncc(A, "POST", "/invoices", { invoiceNo: "NCC-A-001", invoiceDate: today, total: 1 })).status).toBe(409);
    expect((await ncc(A, "POST", "/invoices", { invoiceNo: "NCC-A-002", invoiceDate: "2099-01-01", total: 1 })).status).toBe(422);
    expect((await ncc(B, "POST", "/invoices", { invoiceNo: "NCC-A-001", invoiceDate: today, total: 5 })).status).toBe(201); // số trùng nhưng NCC khác
    expect((await ncc(B, "GET", "/invoices")).body.items.length).toBe(1);
    const sub = await api("manager", "GET", `${V}/supplier-submissions`);
    const up = sub.body.invoices.find((i: any) => i.supplierId === 9751);
    const acc = await api("manager", "POST", `${V}/supplier-invoice-uploads/${up.id}/accept`, {});
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    expect((await api("manager", "POST", `${V}/supplier-invoice-uploads/${up.id}/accept`, {})).status).toBe(409);
    const list = await api("manager", "GET", `${V}/purchase-invoices?supplierId=9751`);
    expect(list.body.items[0]).toMatchObject({ invoiceNo: "NCC-A-001", total: 1_080_000, vatAmount: 80_000, status: "new" });
  });
  it("xác nhận số dư: khớp / lệch (cần số của NCC), mỗi kỳ một lần; ERP thấy lệch", async () => {
    const period = today.slice(0, 7);
    const cur = await ncc(A, "GET", "/balance-confirm");
    expect(cur.status).toBe(200);
    expect((await ncc(A, "POST", "/balance-confirm", { period, result: "dispute" })).status).toBe(422);
    expect((await ncc(A, "POST", "/balance-confirm", { period: "2099-01", result: "agree" })).status).toBe(422);
    const ok = await ncc(A, "POST", "/balance-confirm", { period, result: "dispute", theirBalance: 123_456, note: "Thiếu 1 phiếu" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await ncc(A, "POST", "/balance-confirm", { period, result: "agree" })).status).toBe(409);
    expect((await ncc(B, "POST", "/balance-confirm", { period, result: "agree" })).status).toBe(201);
    const sub = await api("manager", "GET", `${V}/supplier-submissions`);
    expect(sub.body.balanceDisputes).toEqual([expect.objectContaining({ supplierId: 9751, theirBalance: 123_456 })]);
  });
  it("chưa đăng nhập bị chặn", async () => {
    const { call } = await import("./shop-helpers");
    expect((await call("GET", "/api/ncc/quotes")).status).toBe(401);
  });
});
