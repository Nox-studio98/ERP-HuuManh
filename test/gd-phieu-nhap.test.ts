import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { allocateProportional, computeReceipt } from "../src/worker/services/purchase-calc";
import { vnDate } from "../src/worker/lib/time";
import { FONT_KEYS } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));

// Nhóm Giao dịch — đợt 1: phiếu nhập hàng (DX-1 trả NCC ngay, DX-2 giảm giá, DX-3 chi phí nhập, DX-4 trùng số HĐ, DX-5 NCC ngừng, DX-6 ngày HĐ, DX-7 cảnh báo giá, DX-17 sao chép/sửa)
const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();

async function draft(supplierId: number | null, lines: { productId: number; qty: number; unitCost: number; discount?: number; vatRateBp?: number }[], extra: Record<string, unknown> = {}, role = "manager") {
  const d = await api(role, "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, ...(supplierId ? { supplierId } : {}), ...extra });
  expect(d.status, JSON.stringify(d.body)).toBe(201);
  for (const l of lines) {
    const r = await api(role, "POST", `${V}/stock-docs/${d.body.id}/lines`, { unit: "kg", ...l });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  return d.body.id as number;
}
const lotOf = async (docId: number, productId: number) => (await db().prepare(`SELECT * FROM lots WHERE receipt_doc_id = ? AND product_id = ?`).bind(docId, productId).first<any>())!;
const billOf = async (docId: number) => (await db().prepare(`SELECT * FROM supplier_bills WHERE stock_doc_id = ?`).bind(docId).first<any>())!;
const outstanding = async (billId: number) =>
  (await db().prepare(`SELECT b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x LEFT JOIN debt_payments p ON p.id=x.payment_id LEFT JOIN debt_adjustments d ON d.id=x.adjustment_id WHERE x.bill_id=b.id AND (p.status='posted' OR d.status='posted')),0) AS os FROM supplier_bills b WHERE b.id=?`).bind(billId).first<any>()).os as number;

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name, payment_terms_days) VALUES (9401,'GD-NCC1','NCC Đà Lạt',7),(9402,'GD-NCC2','NCC Long Biên',0)`),
    db().prepare(`INSERT INTO suppliers(id, code, name, active) VALUES (9403,'GD-NCC3','NCC ngừng',0)`),
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9401,'GD-A','Dâu tây','kg'),(9402,'GD-B','Cherry','kg'),(9403,'GD-C','Bơ sáp','kg')`),
  ]);
});

describe("tính toán thuần (purchase-calc)", () => {
  it("allocateProportional: tổng luôn đúng, dư dồn dòng cuối", () => {
    expect(allocateProportional(100, [1, 1, 1])).toEqual([33, 33, 34]);
    expect(allocateProportional(10, [0, 5, 5])).toEqual([0, 5, 5]);
    expect(allocateProportional(7, [0, 0])).toEqual([3, 4]);
    expect(allocateProportional(0, [1, 2])).toEqual([0, 0]);
  });
  it("giảm giá dòng + phiếu, chi phí theo khối lượng, VAT khấu trừ", () => {
    const r = computeReceipt({
      lines: [
        { id: 1, amount: 600_000, discount: 0, qtyMilli: 5_000, vatRateBp: 800 },
        { id: 2, amount: 400_000, discount: 50_000, qtyMilli: 5_000, vatRateBp: 800 },
      ],
      docDiscount: 35_000,
      costs: [{ amount: 100_000, payer: "third_party", method: "weight" }, { amount: 30_000, payer: "supplier", method: "value" }],
      vatMode: "deduct",
    });
    expect(r.goodsNet).toBe(600_000 + 350_000 - 35_000);
    expect(r.lines.reduce((s, l) => s + l.docDiscountShare, 0)).toBe(35_000);
    expect(r.lines.reduce((s, l) => s + l.costShare, 0)).toBe(130_000);
    expect(r.supplierCost).toBe(30_000);
    expect(r.thirdPartyCost).toBe(100_000);
    expect(r.vatTotal).toBe(r.lines.reduce((s, l) => s + l.vat, 0));
    expect(r.billTotal).toBe(r.goodsNet + 30_000 + r.vatPayable);
    expect(r.vatPayable).toBe(r.vatTotal);
  });
  it("chế độ tính vào giá vốn: VAT chỉ khai báo, không cộng vào số phải trả", () => {
    const r = computeReceipt({ lines: [{ id: 1, amount: 1_080_000, discount: 0, qtyMilli: 10_000, vatRateBp: 800 }], docDiscount: 0, costs: [], vatMode: "cost" });
    expect(r.vatTotal).toBe(80_000);
    expect(r.vatPayable).toBe(0);
    expect(r.billTotal).toBe(1_080_000);
  });
});

describe("DX-2 / DX-3: giảm giá và chi phí nhập phân bổ vào giá vốn lô", () => {
  it("giảm giá phiếu + cước xe (bên thứ ba, phiếu chi) + bao bì (NCC thu hộ, cộng nợ)", async () => {
    // 100 kg dâu @ 100.000 = 10.000.000 + 50 kg cherry @ 200.000 = 10.000.000
    const id = await draft(9401, [{ productId: 9401, qty: 100, unitCost: 100_000 }, { productId: 9402, qty: 50, unitCost: 200_000 }], { supplierRef: "HD-GD-1" });
    const put = await api("manager", "PUT", `${V}/stock-docs/${id}/purchase`, {
      discountAmount: 500_000,
      costs: [
        { typeId: 940, amount: 1_500_000, fundId: 1 }, // cước xe: bên thứ ba, theo khối lượng, chi từ quỹ tiền mặt
        { typeId: 943, amount: 300_000 }, // bao bì: NCC thu hộ, theo giá trị
      ],
    });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const pv = put.body.preview;
    expect(pv.goodsNet).toBe(19_500_000);
    expect(pv.billTotal).toBe(19_500_000 + 300_000);
    const post = await api("manager", "POST", `${V}/stock-docs/${id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    // dâu: net 9.750.000 + cước (100/150 × 1.500.000 = 1.000.000) + bao bì (9.750.000/19.500.000 × 300.000 = 150.000) = 10.900.000 / 100 kg
    const dau = await lotOf(id, 9401);
    expect(dau.unit_cost).toBe(109_000);
    const cherry = await lotOf(id, 9402);
    expect(cherry.unit_cost).toBe(Math.round((9_750_000 + 500_000 + 150_000) * 1000 / 50_000));
    const bill = await billOf(id);
    expect(bill.total).toBe(19_800_000);
    expect(bill.discount_amount).toBe(500_000);
    expect(bill.cost_amount).toBe(300_000); // chỉ phần NCC thu hộ
    // cước xe: phiếu chi khoản mục CHI_PHI_NHAP_HANG (không vào lãi lỗ), gắn chi phí
    const v = await db().prepare(`SELECT v.* FROM stock_doc_costs c JOIN cash_vouchers v ON v.id = c.voucher_id WHERE c.doc_id = ? AND c.type_id = 940`).bind(id).first<any>();
    expect(v.amount).toBe(1_500_000);
    expect(v.category_id).toBe(940);
    expect(v.direction).toBe("out");
    // tổng giá trị lô = tiền hàng + chi phí (làm tròn ≤ vài đồng)
    const sum = dau.unit_cost * dau.qty_in_milli / 1000 + cherry.unit_cost * cherry.qty_in_milli / 1000;
    expect(Math.abs(sum - (19_500_000 + 1_800_000))).toBeLessThanOrEqual(2);
    // bất biến: nhật ký ghi sổ có mặt
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='stock_doc.post.receipt' AND entity_id=?`).bind(String(id)).first<any>()).n).toBe(1);
  });

  it("giảm giá dòng lớn hơn thành tiền bị từ chối; chi phí NCC thu hộ cần chọn NCC", async () => {
    const d = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId: 9401 });
    const bad = await api("manager", "POST", `${V}/stock-docs/${d.body.id}/lines`, { productId: 9401, unit: "kg", qty: 1, unitCost: 10_000, discount: 20_000 });
    expect(bad.status).toBe(422);
    const noSup = await draft(null, [{ productId: 9403, qty: 1, unitCost: 10_000 }]);
    const r = await api("manager", "PUT", `${V}/stock-docs/${noSup}/purchase`, { costs: [{ typeId: 943, amount: 1000 }] });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("cost_needs_supplier");
  });

  it("danh mục loại chi phí: thêm, sửa, không xoá khi đã dùng", async () => {
    const c = await api("owner", "POST", `${V}/purchase-cost-types`, { name: "Thuê kho lạnh tạm", payer: "third_party", method: "weight" });
    expect(c.status).toBe(201);
    expect((await api("manager", "PUT", `${V}/purchase-cost-types/${c.body.id}`, { name: "Thuê kho lạnh", payer: "third_party", method: "value", active: false })).body.active).toBe(false);
    expect((await api("owner", "DELETE", `${V}/purchase-cost-types/${c.body.id}`)).status).toBe(200);
    expect((await api("owner", "DELETE", `${V}/purchase-cost-types/940`)).status).toBe(409);
    expect((await api("cashier", "POST", `${V}/purchase-cost-types`, { name: "x" })).status).toBe(403);
  });
});

describe("DX-4: chặn trùng số hoá đơn NCC", () => {
  it("trùng số HĐ cùng NCC bị chặn lúc ghi sổ; mở khoá bằng lý do (có nhật ký); NCC khác không bị chặn", async () => {
    const a = await draft(9401, [{ productId: 9403, qty: 10, unitCost: 70_000 }], { supplierRef: "HD-DUP-1" });
    expect((await api("manager", "POST", `${V}/stock-docs/${a}/post`)).status).toBe(200);
    const b = await draft(9401, [{ productId: 9403, qty: 10, unitCost: 70_000 }], { supplierRef: " hd-dup-1 " });
    const blocked = await api("manager", "POST", `${V}/stock-docs/${b}/post`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("duplicate_supplier_ref");
    // cập nhật phiếu nháp cũng báo ngay
    const put = await api("manager", "PUT", `${V}/stock-docs/${b}/purchase`, { supplierRef: "HD-DUP-1" });
    expect(put.status).toBe(409);
    const unlock = await api("manager", "PUT", `${V}/stock-docs/${b}/purchase`, { supplierRef: "HD-DUP-1", dupRefReason: "NCC giao đợt 2 cùng một hoá đơn" });
    expect(unlock.status).toBe(200);
    expect(unlock.body.duplicateRef.billCode).toBeTruthy();
    expect((await api("manager", "POST", `${V}/stock-docs/${b}/post`)).status).toBe(200);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='stock_doc.purchase_update' AND entity_id=? AND reason IS NOT NULL`).bind(String(b)).first<any>()).n).toBeGreaterThan(0);
    const other = await draft(9402, [{ productId: 9403, qty: 1, unitCost: 70_000 }], { supplierRef: "HD-DUP-1" });
    expect((await api("manager", "POST", `${V}/stock-docs/${other}/post`)).status).toBe(200);
  });
  it("hoá đơn đã huỷ (trả hết hàng) không còn chặn số HĐ", async () => {
    const a = await draft(9402, [{ productId: 9403, qty: 5, unitCost: 10_000 }], { supplierRef: "HD-DUP-2" });
    expect((await api("manager", "POST", `${V}/stock-docs/${a}/post`)).status).toBe(200);
    const lot = await lotOf(a, 9403);
    expect((await api("manager", "POST", `${V}/purchase-returns`, { receiptDocId: a, reason: "Nhập nhầm", lines: [{ lotId: lot.id, qty: 5 }] })).status).toBe(201);
    const again = await draft(9402, [{ productId: 9403, qty: 5, unitCost: 10_000 }], { supplierRef: "HD-DUP-2" });
    expect((await api("manager", "POST", `${V}/stock-docs/${again}/post`)).status).toBe(200);
  });
});

describe("DX-5 / DX-6: NCC ngừng, ngày hoá đơn, kỳ khoá", () => {
  it("NCC ngừng giao dịch không lập phiếu nhập mới được; phiếu nháp có trước thì chặn lúc ghi sổ", async () => {
    const r = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId: 9403 });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("supplier_inactive");
    const id = await draft(9402, [{ productId: 9403, qty: 1, unitCost: 1000 }]);
    await db().prepare(`UPDATE stock_docs SET supplier_id = 9403 WHERE id = ?`).bind(id).run();
    const post = await api("manager", "POST", `${V}/stock-docs/${id}/post`);
    expect(post.status).toBe(422);
    expect(post.body.error.code).toBe("supplier_inactive");
  });
  it("hạn trả tính từ ngày hoá đơn NCC (không từ ngày ghi sổ)", async () => {
    const inv = new Date(Date.parse(today + "T00:00:00Z") - 10 * 86400_000).toISOString().slice(0, 10);
    const id = await draft(9401, [{ productId: 9403, qty: 1, unitCost: 1000 }], { supplierRef: "HD-NGAY-1" });
    expect((await api("manager", "PUT", `${V}/stock-docs/${id}/purchase`, { invoiceDate: inv })).status).toBe(200);
    expect((await api("manager", "POST", `${V}/stock-docs/${id}/post`)).status).toBe(200);
    const b = await billOf(id);
    expect(b.invoice_date).toBe(inv);
    expect(b.due_date).toBe(new Date(Date.parse(inv + "T00:00:00Z") + 7 * 86400_000).toISOString().slice(0, 10)); // hạn 7 ngày
    expect(b.issue_date).toBe(today);
  });
  it("ngày hoá đơn rơi vào kỳ đã khoá bị chặn ngay khi nhập (423)", async () => {
    await db().prepare(`INSERT OR REPLACE INTO periods(period, locked_at, locked_by) VALUES ('2020-01', '2020-02-01T00:00:00Z', 1)`).run();
    const id = await draft(9401, [{ productId: 9403, qty: 1, unitCost: 1000 }]);
    const r = await api("manager", "PUT", `${V}/stock-docs/${id}/purchase`, { invoiceDate: "2020-01-15" });
    expect(r.status).toBe(423);
    await db().prepare(`DELETE FROM periods WHERE period = '2020-01'`).run();
  });
  it("sửa thông tin phiếu đã ghi sổ: ngày HĐ tính lại hạn, số HĐ hết tạm tính, có nhật ký; không sửa tiền", async () => {
    const id = await draft(9401, [{ productId: 9403, qty: 2, unitCost: 5000 }]);
    expect((await api("manager", "POST", `${V}/stock-docs/${id}/post`)).status).toBe(200);
    expect((await billOf(id)).is_provisional).toBe(1);
    const r = await api("manager", "PATCH", `${V}/purchase-receipts/${id}/info`, { supplierRef: "HD-SUA-1", note: "Đã nhận HĐ", invoiceDate: today });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const b = await billOf(id);
    expect([b.supplier_ref, b.is_provisional, b.total]).toEqual(["HD-SUA-1", 0, 10_000]);
    expect(r.body.note).toBe("Đã nhận HĐ");
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='stock_doc.info_update' AND entity_id=?`).bind(String(id)).first<any>()).n).toBe(1);
    // phiếu nháp thì không dùng đường này
    const dr = await draft(9401, [{ productId: 9403, qty: 1, unitCost: 1 }]);
    expect((await api("manager", "PATCH", `${V}/purchase-receipts/${dr}/info`, { note: "x" })).status).toBe(409);
  });
});

describe("DX-1 / GD2: trả NCC ngay khi ghi sổ", () => {
  it("quản lý trả một phần bằng tiền mặt: phiếu chi + gạch nợ cùng batch, còn nợ phần còn lại", async () => {
    const id = await draft(9402, [{ productId: 9401, qty: 10, unitCost: 100_000 }], { supplierRef: "HD-TRA-1" });
    expect((await api("manager", "PUT", `${V}/stock-docs/${id}/purchase`, { payNow: { amount: 400_000, method: "cash", fundId: 1 } })).status).toBe(200);
    const post = await api("manager", "POST", `${V}/stock-docs/${id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    const b = await billOf(id);
    expect(b.total).toBe(1_000_000);
    expect(await outstanding(b.id)).toBe(600_000);
    const p = await db().prepare(`SELECT * FROM debt_payments WHERE partner_id = 9402 AND ref = (SELECT code FROM stock_docs WHERE id = ?)`).bind(id).first<any>();
    expect([p.amount, p.direction, p.method, p.status]).toEqual([400_000, "out", "cash", "posted"]);
    const v = await db().prepare(`SELECT * FROM cash_vouchers WHERE id = ?`).bind(p.cash_voucher_id).first<any>();
    expect([v.amount, v.direction, v.fund_id, v.ref_id]).toEqual([400_000, "out", 1, p.id]);
    expect((await db().prepare(`SELECT pay_recon_status s FROM stock_docs WHERE id=?`).bind(id).first<any>()).s).toBe("none");
  });
  it("trả vượt số phải trả bị từ chối, không ghi gì", async () => {
    const id = await draft(9402, [{ productId: 9401, qty: 1, unitCost: 100_000 }], { supplierRef: "HD-TRA-2" });
    await api("manager", "PUT", `${V}/stock-docs/${id}/purchase`, { payNow: { amount: 150_000, method: "cash", fundId: 1 } });
    const post = await api("manager", "POST", `${V}/stock-docs/${id}/post`);
    expect(post.status).toBe(422);
    expect(post.body.error.code).toBe("pay_exceeds_due");
    expect((await db().prepare(`SELECT status FROM stock_docs WHERE id=?`).bind(id).first<any>()).status).toBe("draft");
  });
  it("thủ kho: chỉ tiền mặt trong hạn mức/ngày, chờ kế toán đối soát; chuyển khoản bị chặn", async () => {
    await db().prepare(`UPDATE settings SET value = '1000000' WHERE key = 'purchase.warehouse_cash_limit_vnd'`).run();
    const bank = await draft(9402, [{ productId: 9401, qty: 1, unitCost: 50_000 }], { supplierRef: "HD-TK-0" }, "warehouse");
    const noBank = await api("warehouse", "PUT", `${V}/stock-docs/${bank}/purchase`, { payNow: { amount: 50_000, method: "transfer", fundId: 2 } });
    expect(noBank.status).toBe(403);
    const id = await draft(9402, [{ productId: 9401, qty: 10, unitCost: 80_000 }], { supplierRef: "HD-TK-1" }, "warehouse");
    expect((await api("warehouse", "PUT", `${V}/stock-docs/${id}/purchase`, { payNow: { amount: 800_000, method: "cash", fundId: 1 } })).status).toBe(200);
    const post = await api("warehouse", "POST", `${V}/stock-docs/${id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    expect((await db().prepare(`SELECT pay_recon_status s FROM stock_docs WHERE id=?`).bind(id).first<any>()).s).toBe("pending");
    // phiếu thứ hai trong ngày làm vượt hạn mức 1.000.000
    const id2 = await draft(9402, [{ productId: 9401, qty: 10, unitCost: 80_000 }], { supplierRef: "HD-TK-2" }, "warehouse");
    await api("warehouse", "PUT", `${V}/stock-docs/${id2}/purchase`, { payNow: { amount: 300_000, method: "cash", fundId: 1 } });
    const over = await api("warehouse", "POST", `${V}/stock-docs/${id2}/post`);
    expect(over.status).toBe(403);
    expect(over.body.error.code).toBe("pay_over_limit");
    // kế toán đối soát; thủ kho không đối soát được
    expect((await api("warehouse", "POST", `${V}/purchase-receipts/${id}/reconcile-payment`)).status).toBe(403);
    const ok = await api("accountant", "POST", `${V}/purchase-receipts/${id}/reconcile-payment`);
    expect(ok.status).toBe(200);
    expect(ok.body.payReconStatus).toBe("confirmed");
    expect((await api("accountant", "POST", `${V}/purchase-receipts/${id}/reconcile-payment`)).status).toBe(409);
    await db().prepare(`UPDATE settings SET value = '2000000' WHERE key = 'purchase.warehouse_cash_limit_vnd'`).run();
  });
});

describe("DX-7: cảnh báo giá nhập", () => {
  it("giá nhập lệch > ngưỡng so với lần nhập trước và giá bán thấp hơn giá vốn mới", async () => {
    await db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1, 9402, 250000, '2020-01-01T00:00:00Z', 'active', 1)`).run();
    const a = await draft(9401, [{ productId: 9402, qty: 10, unitCost: 200_000 }], { supplierRef: "HD-GIA-1" });
    await api("manager", "POST", `${V}/stock-docs/${a}/post`);
    const b = await draft(9401, [{ productId: 9402, qty: 10, unitCost: 260_000 }], { supplierRef: "HD-GIA-2" });
    const pv = await api("manager", "GET", `${V}/stock-docs/${b}/purchase-preview`);
    const codes = pv.body.warnings.map((w: any) => w.code);
    expect(codes).toContain("price_change");
    expect(codes).toContain("margin_low");
    const w = pv.body.warnings.find((x: any) => x.code === "price_change");
    expect(w.pct).toBe(30);
    const post = await api("manager", "POST", `${V}/stock-docs/${b}/post`);
    expect(post.status).toBe(200); // chỉ cảnh báo, vẫn ghi sổ
    expect(post.body.purchaseWarnings.map((x: any) => x.code)).toContain("price_change");
    // kiểm tra giá một dòng đang nhập
    const chk = await api("manager", "GET", `${V}/purchase-receipts/price-check/line?productId=9402&supplierId=9401&unitCost=262000`);
    expect(chk.body.warnings.length).toBeGreaterThan(0);
    // thủ kho không thấy giá vốn → không gọi được kiểm giá dòng? (có prices.view_cost) ; thu ngân thì không
    expect((await api("cashier", "GET", `${V}/purchase-receipts/price-check/line?productId=9402&unitCost=1`)).status).toBe(403);
  });
  it("giá vốn 0 (hàng tặng) cảnh báo zero_cost", async () => {
    const a = await draft(9401, [{ productId: 9403, qty: 3, unitCost: 0 }]);
    const pv = await api("manager", "GET", `${V}/stock-docs/${a}/purchase-preview`);
    expect(pv.body.warnings.map((w: any) => w.code)).toContain("zero_cost");
  });
});

describe("danh sách + chi tiết + sao chép", () => {
  it("danh sách có NCC, số HĐ, còn nợ, KPI; lọc theo còn nợ, tạm tính; thu ngân không thấy cột nợ", async () => {
    const list = await api("manager", "GET", `${V}/purchase-receipts?supplierId=9402&hasDebt=1`);
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBeGreaterThan(0);
    const it0 = list.body.items[0];
    expect(it0.supplierName).toBe("NCC Long Biên");
    expect(it0.outstanding).toBeGreaterThan(0);
    expect(list.body.kpi.count).toBeGreaterThan(0);
    const prov = await api("manager", "GET", `${V}/purchase-receipts?provisional=1`);
    expect(prov.body.items.every((x: any) => x.isProvisional)).toBe(true);
    const q = await api("manager", "GET", `${V}/purchase-receipts?q=${encodeURIComponent("HD-TRA-1")}`);
    expect(q.body.items.length).toBe(1);
    const cashier = await api("cashier", "GET", `${V}/purchase-receipts`);
    expect(cashier.status).toBe(200);
    expect(cashier.body.items[0].outstanding).toBeUndefined();
    expect(cashier.body.items[0].gross).toBeUndefined();
  });
  it("chi tiết: dòng, chi phí, thanh toán, hoá đơn mua", async () => {
    const id = (await db().prepare(`SELECT id FROM stock_docs WHERE supplier_ref = 'HD-TRA-1'`).first<any>()).id;
    const d = await api("manager", "GET", `${V}/purchase-receipts/${id}`);
    expect(d.status).toBe(200);
    expect(d.body.bill.paid).toBe(400_000);
    expect(d.body.payments.length).toBe(1);
    expect(d.body.lines.length).toBe(1);
    expect((await api("manager", "GET", `${V}/purchase-receipts/999999`)).status).toBe(404);
  });
  it("sao chép phiếu: tạo nháp mới cùng NCC, giá điền sẵn từ lần nhập gần nhất", async () => {
    const src = (await db().prepare(`SELECT id FROM stock_docs WHERE supplier_ref = 'HD-GIA-1'`).first<any>()).id;
    const cp = await api("manager", "POST", `${V}/purchase-receipts/${src}/copy`);
    expect(cp.status, JSON.stringify(cp.body)).toBe(201);
    expect(cp.body.status).toBe("draft");
    expect(cp.body.supplierId).toBe(9401);
    expect(cp.body.sourceDocId).toBe(src);
    expect(cp.body.lines[0].unitCost).toBe(260_000); // lần nhập gần nhất (HD-GIA-2)
    expect(cp.body.supplierRef).toBeNull();
  });
});

describe("tương thích: phiếu không có giảm giá / chi phí vẫn như cũ", () => {
  it("giá vốn lô = đơn giá chứng từ, hoá đơn mua = tổng tiền hàng, VAT cấp phiếu kiểu cũ vẫn chuyển sang hoá đơn", async () => {
    const id = await draft(9402, [{ productId: 9403, qty: 20, unitCost: 33_333 }], { supplierRef: "HD-CU-1", vatAmount: 10_000 });
    expect((await api("manager", "POST", `${V}/stock-docs/${id}/post`)).status).toBe(200);
    expect((await lotOf(id, 9403)).unit_cost).toBe(33_333);
    const b = await billOf(id);
    expect([b.total, b.vat_amount]).toEqual([666_660, 10_000]);
  });
});

describe("DX-17: PDF phiếu nhập", () => {
  it("xuất PDF; thu ngân (không giá vốn) vẫn xem được bản không giá", async () => {
    await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
    await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
    const id = (await db().prepare(`SELECT id FROM stock_docs WHERE supplier_ref = 'HD-TRA-1'`).first<any>()).id;
    const { app } = await import("../src/worker/index");
    const { login } = await import("./helpers");
    for (const role of ["manager", "cashier"]) {
      const res = await app.request(`${V}/purchase-receipts/${id}/pdf`, { headers: { authorization: `Bearer ${await login(role)}` } }, testEnv);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("%PDF");
    }
  });
});
