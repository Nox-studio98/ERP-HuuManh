import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { vnDate, vnPeriod } from "../src/worker/lib/time";

// Nhóm Giao dịch — đợt 3: hồ sơ NCC (DX-14), chi tiết NCC nhiều tab (DX-15), VAT đầu vào (DX-10)
const V = "/api/v1";
const db = () => testEnv.DB;

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9421,'GN-A','Dâu GN','kg'),(9422,'GN-B','Bơ GN','kg')`),
  ]);
});

async function receipt(supplierId: number, productId: number, qty: number, unitCost: number, ref: string, extra: Record<string, unknown> = {}, lineExtra: Record<string, unknown> = {}) {
  const d = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId, supplierRef: ref, ...extra });
  expect(d.status, JSON.stringify(d.body)).toBe(201);
  expect((await api("manager", "POST", `${V}/stock-docs/${d.body.id}/lines`, { productId, unit: "kg", qty, unitCost, ...lineExtra })).status).toBe(201);
  const p = await api("manager", "POST", `${V}/stock-docs/${d.body.id}/post`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return d.body.id as number;
}

describe("DX-14: hồ sơ NCC", () => {
  it("nhóm NCC: có sẵn 4 nhóm, thêm/sửa, chặn xoá khi còn NCC", async () => {
    const l = await api("manager", "GET", `${V}/supplier-groups`);
    expect(l.body.items.map((g: any) => g.name)).toEqual(expect.arrayContaining(["Nông trại", "Đầu mối", "Nhập khẩu", "Dịch vụ"]));
    const g = await api("manager", "POST", `${V}/supplier-groups`, { name: "Chợ Long Biên" });
    expect(g.status).toBe(201);
    expect((await api("manager", "POST", `${V}/supplier-groups`, { name: "Chợ Long Biên" })).status).toBe(409);
    const s = await api("manager", "POST", `${V}/suppliers`, { name: "NCC Hồ sơ", phone: "0901 000 111", taxCode: "0100000001", groupId: g.body.id, contactName: "Anh Tùng", zalo: "0901000111", email: "tung@example.vn", bankCode: "970436", bankAccount: "0011223344", bankHolder: "NGUYEN VAN TUNG", note: "Giao sáng", earlyPayDays: 5, earlyPayDiscountBp: 200, paymentTermsDays: 7 });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.groupName).toBe("Chợ Long Biên");
    expect(s.body.bankAccount).toBe("0011223344");
    expect((await api("manager", "DELETE", `${V}/supplier-groups/${g.body.id}`)).status).toBe(409);
    // thu ngân (không có debt.view) không thấy ngân hàng
    const list = await api("cashier", "GET", `${V}/suppliers?q=${encodeURIComponent("NCC Hồ sơ")}`);
    expect(list.body.items[0].bankAccount).toBeUndefined();
    expect(list.body.items[0].name).toBe("NCC Hồ sơ");
    expect((await api("manager", "DELETE", `${V}/supplier-groups/${g.body.id}`)).status).toBe(409);
  });
  it("cảnh báo trùng SĐT / MST (409) và cho phép bỏ qua có chủ ý", async () => {
    const dup = await api("manager", "POST", `${V}/suppliers`, { name: "NCC trùng SĐT", phone: "0901-000-111" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("duplicate_supplier_contact");
    expect(dup.body.error.details.duplicates[0].field).toBe("phone");
    const dupTax = await api("manager", "POST", `${V}/suppliers`, { name: "NCC trùng MST", taxCode: "0100000001" });
    expect(dupTax.status).toBe(409);
    expect((await api("manager", "POST", `${V}/suppliers`, { name: "NCC trùng SĐT", phone: "0901-000-111", allowDuplicate: true })).status).toBe(201);
    // sửa chính mình không tự báo trùng
    const me = (await api("manager", "GET", `${V}/suppliers?q=${encodeURIComponent("NCC Hồ sơ")}`)).body.items[0];
    expect((await api("manager", "PUT", `${V}/suppliers/${me.id}`, { name: "NCC Hồ sơ", phone: "0901 000 111", bankCode: "970436", bankAccount: "0011223344", bankHolder: "NGUYEN VAN TUNG", earlyPayDays: 5, earlyPayDiscountBp: 200, paymentTermsDays: 7, allowDuplicate: true })).status).toBe(200);
  });
  it("lọc NCC đang giao dịch (bộ chọn), bảng tổng hợp có nhóm / tổng mua / lần nhập cuối / cổng", async () => {
    const me = (await api("manager", "GET", `${V}/suppliers?q=${encodeURIComponent("NCC Hồ sơ")}`)).body.items[0];
    await api("manager", "PUT", `${V}/suppliers/${me.id}`, { name: "NCC Hồ sơ", phone: "0901 000 111", bankCode: "970436", bankAccount: "0011223344", bankHolder: "NGUYEN VAN TUNG", earlyPayDays: 5, earlyPayDiscountBp: 200, paymentTermsDays: 7, active: false, allowDuplicate: true });
    const act = await api("manager", "GET", `${V}/suppliers?activeOnly=1&q=${encodeURIComponent("NCC Hồ sơ")}`);
    expect(act.body.items.length).toBe(0);
    await api("manager", "PUT", `${V}/suppliers/${me.id}`, { name: "NCC Hồ sơ", phone: "0901 000 111", bankCode: "970436", bankAccount: "0011223344", bankHolder: "NGUYEN VAN TUNG", earlyPayDays: 5, earlyPayDiscountBp: 200, paymentTermsDays: 7, active: true, allowDuplicate: true });
    await receipt(me.id, 9421, 10, 100_000, "HD-GN-1");
    const board = await api("manager", "GET", `${V}/suppliers-board?q=${encodeURIComponent("NCC Hồ sơ")}`);
    const row = board.body.items[0];
    expect(row.purchased).toBe(1_000_000);
    expect(row.lastReceiptAt).toBeTruthy();
    expect(row.outstanding).toBe(1_000_000);
    expect(row.portal).toBe("none");
    expect(board.body.kpi.debt).toBeGreaterThanOrEqual(1_000_000);
    const inactive = await api("manager", "GET", `${V}/suppliers-board?status=inactive`);
    expect(inactive.body.items.every((x: any) => !x.active)).toBe(true);
    // thu ngân không thấy nợ
    const cb = await api("cashier", "GET", `${V}/suppliers-board?q=${encodeURIComponent("NCC Hồ sơ")}`);
    expect(cb.body.items[0].outstanding).toBeUndefined();
    expect(cb.body.kpi).toBeNull();
  });
});

describe("DX-15: chi tiết NCC", () => {
  let supplierId = 0;
  beforeAll(async () => {
    supplierId = (await api("manager", "GET", `${V}/suppliers?q=${encodeURIComponent("NCC Hồ sơ")}`)).body.items[0].id;
    await db().prepare(`INSERT INTO suppliers(id, code, name) VALUES (9425,'GN-NCC2','NCC đối chứng')`).run();
    await receipt(9425, 9421, 10, 90_000, "HD-GN-2");
  });
  it("tổng quan: công nợ, thống kê, cổng", async () => {
    const o = await api("manager", "GET", `${V}/suppliers/${supplierId}/overview`);
    expect(o.status).toBe(200);
    expect(o.body.debt.outstanding).toBe(1_000_000);
    expect(o.body.stats.receipts).toBe(1);
    expect(o.body.bankAccount).toBe("0011223344");
    const w = await api("warehouse", "GET", `${V}/suppliers/${supplierId}/overview`);
    expect(w.status).toBe(200); // thủ kho có debt.view
    const k = await api("cashier", "GET", `${V}/suppliers/${supplierId}/overview`);
    expect(k.body.debt).toBeUndefined();
    expect(k.body.bankAccount).toBeUndefined();
  });
  it("hàng cung cấp: giá nhập gần nhất, thấp nhất, so với NCC khác, giá thoả thuận", async () => {
    const p = await api("manager", "GET", `${V}/suppliers/${supplierId}/products`);
    const row = p.body.items.find((x: any) => x.productId === 9421);
    expect(row.lastCost).toBe(100_000);
    expect(row.minCost).toBe(100_000);
    expect(row.otherLastCost).toBe(90_000);
    expect(row.vsOtherPct).toBe(11.1);
    expect((await api("manager", "PUT", `${V}/suppliers/${supplierId}/products/9421/agreed-price`, { agreedPrice: 95_000 })).status).toBe(200);
    expect((await api("manager", "GET", `${V}/suppliers/${supplierId}/products`)).body.items.find((x: any) => x.productId === 9421).agreedPrice).toBe(95_000);
    expect((await api("warehouse", "PUT", `${V}/suppliers/${supplierId}/products/9421/agreed-price`, { agreedPrice: 1 })).status).toBe(403);
  });
  it("lịch sử nhập / trả gộp theo thời gian", async () => {
    const lot = (await db().prepare(`SELECT id FROM lots WHERE supplier_id = ? LIMIT 1`).bind(supplierId).first<any>()).id;
    expect((await api("manager", "POST", `${V}/purchase-returns`, { supplierId, reason: "Hàng dập", lines: [{ lotId: lot, qty: 1 }] })).status).toBe(201);
    const h = await api("manager", "GET", `${V}/suppliers/${supplierId}/history`);
    expect(h.body.items.map((x: any) => x.kind).sort()).toEqual(["receipt", "return"]);
  });
  it("chất lượng: chỉ chủ / quản lý xem; có tỉ lệ trả hàng", async () => {
    const q = await api("manager", "GET", `${V}/suppliers/${supplierId}/quality`);
    expect(q.status).toBe(200);
    expect(q.body.returns.count).toBe(1);
    expect(q.body.returns.ratePct).toBe(10);
    expect((await api("warehouse", "GET", `${V}/suppliers/${supplierId}/quality`)).status).toBe(403);
    expect((await api("accountant", "GET", `${V}/suppliers/${supplierId}/quality`)).status).toBe(403);
  });
  it("đề xuất chiết khấu trả sớm + VietQR trả NCC", async () => {
    const e = await api("manager", "GET", `${V}/suppliers/${supplierId}/early-pay-offer`);
    expect(e.body.enabled).toBe(true);
    expect(e.body.items.length).toBe(1);
    expect(e.body.totalDiscount).toBe(Math.round((e.body.items[0].outstanding * 200) / 10000));
    const qr = await api("manager", "GET", `${V}/suppliers/${supplierId}/vietqr?amount=500000&content=TT%20HD-GN-1`);
    expect(qr.status).toBe(200);
    expect(qr.body.payload.startsWith("000201")).toBe(true);
    expect(qr.body.bankBin).toBe("970436");
    expect((await api("manager", "GET", `${V}/suppliers/9425/vietqr?amount=1`)).status).toBe(422);
  });
});

describe("DX-10: VAT đầu vào", () => {
  it("VAT theo dòng, chế độ khấu trừ: giá chưa thuế, VAT cộng vào số cần trả NCC; báo cáo theo hoá đơn có điều kiện khấu trừ", async () => {
    await db().prepare(`INSERT INTO suppliers(id, code, name, tax_code) VALUES (9426,'GN-VAT','NCC VAT','0300000009')`).run();
    await db().prepare(`UPDATE settings SET value = 'deduct' WHERE key = 'purchase.vat_mode'`).run();
    const id = await receipt(9426, 9422, 10, 100_000, "HD-VAT-1", {}, { vatRateBp: 800 });
    const bill = (await db().prepare(`SELECT * FROM supplier_bills WHERE stock_doc_id = ?`).bind(id).first<any>())!;
    expect(bill.total).toBe(1_080_000); // 1.000.000 + VAT 8%
    expect(bill.vat_amount).toBe(80_000);
    expect((await db().prepare(`SELECT unit_cost FROM lots WHERE receipt_doc_id = ?`).bind(id).first<any>())!.unit_cost).toBe(100_000); // giá vốn chưa thuế
    // phiếu tạm tính (chưa số HĐ) có VAT → chưa đủ điều kiện khấu trừ
    const d2 = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId: 9426 });
    await api("manager", "POST", `${V}/stock-docs/${d2.body.id}/lines`, { productId: 9422, unit: "kg", qty: 1, unitCost: 100_000, vatRateBp: 1000 });
    expect((await api("manager", "POST", `${V}/stock-docs/${d2.body.id}/post`)).status).toBe(200);
    const rep = await api("accountant", "GET", `${V}/reports/vat-input?period=${vnPeriod()}`);
    expect(rep.status).toBe(200);
    expect(rep.body.mode).toBe("deduct");
    const ok = rep.body.items.find((x: any) => x.supplierRef === "HD-VAT-1");
    expect([ok.eligible, ok.vat]).toEqual([true, 80_000]);
    const prov = rep.body.items.find((x: any) => x.supplierRef === null && x.vat === 10_000);
    expect([prov.eligible, prov.notEligibleReason]).toEqual([false, "no_ref"]);
    expect(rep.body.totals.vatEligible).toBeGreaterThanOrEqual(80_000);
    expect(rep.body.byRate.find((r: any) => r.rateBp === 800).vat).toBe(80_000);
    // chế độ tính vào giá vốn (mặc định): giá đã gồm thuế, VAT chỉ khai báo
    await db().prepare(`UPDATE settings SET value = 'cost' WHERE key = 'purchase.vat_mode'`).run();
    const id3 = await receipt(9426, 9422, 10, 108_000, "HD-VAT-3", {}, { vatRateBp: 800 });
    const b3 = (await db().prepare(`SELECT * FROM supplier_bills WHERE stock_doc_id = ?`).bind(id3).first<any>())!;
    expect([b3.total, b3.vat_amount]).toEqual([1_080_000, 80_000]);
    // trả một nửa hàng → VAT hoàn lại, báo cáo kỳ trừ phần hoàn
    const lot = (await db().prepare(`SELECT id FROM lots WHERE receipt_doc_id = ?`).bind(id3).first<any>())!.id;
    const before = (await api("owner", "GET", `${V}/reports/vat?period=${vnPeriod()}`)).body.input.vat as number;
    const ret = await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: id3, reason: "Hàng dập", lines: [{ lotId: lot, qty: 5 }] });
    expect(ret.body.vatRefund).toBe(40_000);
    const after = (await api("owner", "GET", `${V}/reports/vat?period=${vnPeriod()}`)).body;
    expect(after.input.vat).toBe(before - 40_000);
    expect(after.input.vatRefund).toBe(40_000);
    void vnDate;
  });
});
