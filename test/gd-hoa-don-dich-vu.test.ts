import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { parseInvoiceXml } from "../src/worker/routes/purchase-invoices";
import { vnDate } from "../src/worker/lib/time";

// Nhóm Giao dịch — đợt 4: Hoá đơn đầu vào (DX-11) + Mua dịch vụ (DX-12)
const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name, tax_code, payment_terms_days) VALUES (9431,'HD-NCC1','NCC có MST','0312345678',7),(9432,'HD-NCC2','Điện lực',NULL,10)`),
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9431,'HD-A','Dâu tây Đà Lạt','kg'),(9432,'HD-B','Cà chua bi','kg')`),
  ]);
});

const XML = `<HDon><DLHDon><TTChung><KHHDon>C26TAA</KHHDon><SHDon>0001234</SHDon><NLap>2026-11-20</NLap></TTChung>
<NDHDon><NBan><Ten>Cong ty NCC</Ten><MST>0312345678</MST></NBan><DSHHDVu>
<HHDVu><THHDVu>Dâu tây Đà Lạt</THHDVu><DVTinh>kg</DVTinh><SLuong>10</SLuong><DGia>100000</DGia><ThTien>1000000</ThTien><TSuat>8%</TSuat></HHDVu>
<HHDVu><THHDVu>Mặt hàng lạ</THHDVu><DVTinh>kg</DVTinh><SLuong>2</SLuong><DGia>50000</DGia><ThTien>100000</ThTien><TSuat>8%</TSuat></HHDVu>
</DSHHDVu><TToan><TgTThue>88000</TgTThue><TgTTTBSo>1188000</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>`;

describe("DX-11: hoá đơn đầu vào", () => {
  it("đọc XML hoá đơn điện tử", async () => {
    const r = parseInvoiceXml(XML);
    expect([r.series, r.invoiceNo, r.invoiceDate, r.sellerTaxCode, r.total, r.vatAmount]).toEqual(["C26TAA", "0001234", "2026-11-20", "0312345678", 1_188_000, 88_000]);
    expect(r.lines.length).toBe(2);
    expect(r.lines[0]).toMatchObject({ nameRaw: "Dâu tây Đà Lạt", qty: 10, unitPrice: 100_000, amount: 1_000_000, vatRateBp: 800 });
    expect(() => parseInvoiceXml("<x/>padding padding padding")).toThrow();
    const api1 = await api("accountant", "POST", `${V}/purchase-invoices/parse-xml`, { xml: XML });
    expect(api1.status).toBe(200);
  });
  it("tạo hoá đơn: khớp NCC theo MST, khớp hàng theo tên; chặn khi còn dòng chưa khớp", async () => {
    const x = parseInvoiceXml(XML);
    const c1 = await api("accountant", "POST", `${V}/purchase-invoices`, { ...x, source: "xml" });
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    expect(c1.body.supplierId).toBe(9431);
    expect(c1.body.supplierMatched).toBe(true);
    expect(c1.body.unmatchedLines).toBe(1);
    const id = c1.body.id;
    const blocked = await api("accountant", "POST", `${V}/purchase-invoices/${id}/create-receipt`, {});
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("lines_unmatched");
    const det = await api("accountant", "GET", `${V}/purchase-invoices/${id}`);
    expect(det.body.readyForReceipt).toBe(false);
    const un = det.body.lines.find((l: any) => !l.productId);
    expect((await api("accountant", "PATCH", `${V}/purchase-invoices/${id}`, { lines: [{ lineId: un.id, productId: 9432 }] })).status).toBe(200);
    const ok = await api("accountant", "POST", `${V}/purchase-invoices/${id}/create-receipt`, {});
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    // một hoá đơn chỉ gắn một phiếu
    expect((await api("accountant", "POST", `${V}/purchase-invoices/${id}/create-receipt`, {})).status).toBe(409);
    const doc = await api("manager", "GET", `${V}/stock-docs/${ok.body.stockDocId}`);
    expect([doc.body.supplierRef, doc.body.supplierId, doc.body.invoiceDate, doc.body.lines.length]).toEqual(["0001234", 9431, "2026-11-20", 2]);
    // ghi sổ phiếu → hoá đơn mua có số HĐ, VAT theo dòng (chế độ cost: gồm trong giá)
    const post = await api("manager", "POST", `${V}/stock-docs/${ok.body.stockDocId}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    const bill = await db().prepare(`SELECT * FROM supplier_bills WHERE stock_doc_id = ?`).bind(ok.body.stockDocId).first<any>();
    expect([bill!.supplier_ref, bill!.invoice_date, bill!.total, bill!.is_provisional]).toEqual(["0001234", "2026-11-20", 1_100_000, 0]);
  });
  it("trùng số hoá đơn cùng NCC → trạng thái 'duplicate', có thể bỏ qua có lý do", async () => {
    const x = parseInvoiceXml(XML);
    const d = await api("accountant", "POST", `${V}/purchase-invoices`, { ...x, source: "xml" });
    expect(d.body.status).toBe("duplicate");
    expect((await api("accountant", "POST", `${V}/purchase-invoices/${d.body.id}/create-receipt`, {})).status).toBe(409);
    expect((await api("accountant", "POST", `${V}/purchase-invoices/${d.body.id}/ignore`, { reason: "Trùng, đã nhập" })).status).toBe(200);
    const list = await api("manager", "GET", `${V}/purchase-invoices?status=ignored`);
    expect(list.body.items.length).toBe(1);
    expect(list.body.taxConnection.supported).toBe(false);
  });
  it("hoá đơn không khớp NCC (MST lạ) không lập phiếu được; thu ngân không có quyền", async () => {
    const r = await api("manager", "POST", `${V}/purchase-invoices`, { sellerTaxCode: "9999999999", invoiceNo: "X1", invoiceDate: today, lines: [{ nameRaw: "Dâu tây Đà Lạt", qty: 1, unitPrice: 1000 }] });
    expect(r.body.supplierMatched).toBe(false);
    expect((await api("manager", "POST", `${V}/purchase-invoices/${r.body.id}/create-receipt`, {})).status).toBe(422);
    expect((await api("cashier", "POST", `${V}/purchase-invoices`, { invoiceNo: "X2", invoiceDate: today })).status).toBe(403);
    expect((await api("cashier", "GET", `${V}/purchase-invoices`)).status).toBe(403);
  });
});

describe("DX-12: mua dịch vụ", () => {
  const cat = async (code: string) => (await db().prepare(`SELECT id FROM cash_categories WHERE code = ?`).bind(code).first<any>())!.id as number;
  let svcId = 0;
  it("tạo phiếu ghi nợ vào sổ phải trả NCC; thanh toán nhiều lần; trả vượt bị chặn", async () => {
    const categoryId = await cat("DIEN_NUOC");
    const r = await api("accountant", "POST", `${V}/service-purchases`, { supplierId: 9432, categoryId, invoiceRef: "DL-001", subtotal: 1_000_000, vatAmount: 80_000, serviceDate: today, recurring: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    svcId = r.body.id;
    expect([r.body.total, r.body.outstanding, r.body.status]).toEqual([1_080_000, 1_080_000, "posted"]);
    const bill = (await db().prepare(`SELECT * FROM supplier_bills WHERE id = ?`).bind(r.body.billId).first<any>())!;
    expect([bill.kind, bill.vat_amount, bill.total]).toEqual(["service", 80_000, 1_080_000]);
    // nợ dịch vụ nằm chung sổ phải trả NCC
    const pay = await api("owner", "GET", `${V}/debts/payables`);
    expect(pay.body.items.find((x: any) => x.supplierId === 9432).outstanding).toBe(1_080_000);
    const p1 = await api("accountant", "POST", `${V}/service-purchases/${svcId}/pay`, { amount: 500_000, method: "cash", fundId: 1 });
    expect(p1.status, JSON.stringify(p1.body)).toBe(200);
    expect([p1.body.paid, p1.body.outstanding]).toEqual([500_000, 580_000]);
    const v = await db().prepare(`SELECT category_id, amount FROM cash_vouchers WHERE note = ?`).bind(`Thanh toán ${r.body.code}`).first<any>();
    expect([v!.category_id, v!.amount]).toEqual([categoryId, 500_000]);
    expect((await api("accountant", "POST", `${V}/service-purchases/${svcId}/pay`, { amount: 600_000, method: "cash", fundId: 1 })).status).toBe(422);
    const p2 = await api("accountant", "POST", `${V}/service-purchases/${svcId}/pay`, { amount: 580_000, method: "transfer", fundId: 2 });
    expect(p2.body.outstanding).toBe(0);
    const d = await api("accountant", "GET", `${V}/service-purchases/${svcId}`);
    expect(d.body.payments.length).toBe(2);
  });
  it("huỷ khi đã có khoản trả bị chặn; huỷ phiếu chưa trả → huỷ hoá đơn; trùng số HĐ chặn", async () => {
    expect((await api("accountant", "POST", `${V}/service-purchases/${svcId}/cancel`, { reason: "Nhập nhầm" })).status).toBe(409);
    const categoryId = await cat("MAT_BANG");
    const dup = await api("accountant", "POST", `${V}/service-purchases`, { supplierId: 9432, categoryId, invoiceRef: "dl-001", subtotal: 1000 });
    expect(dup.status).toBe(409);
    const r = await api("accountant", "POST", `${V}/service-purchases`, { categoryId, subtotal: 2_000_000, note: "Thuê kho lạnh T11" });
    expect(r.status).toBe(201);
    expect(r.body.supplierId).toBe(940); // NCC "Dịch vụ khác"
    const c = await api("accountant", "POST", `${V}/service-purchases/${r.body.id}/cancel`, { reason: "Nhập nhầm" });
    expect(c.body.status).toBe("cancelled");
    expect((await db().prepare(`SELECT status FROM supplier_bills WHERE id = ?`).bind(r.body.billId).first<any>())!.status).toBe("cancelled");
    expect((await api("accountant", "POST", `${V}/service-purchases/${r.body.id}/cancel`, { reason: "Lại" })).status).toBe(409);
  });
  it("kỳ khoá chặn ngày dịch vụ; khoản mục không phải chi bị từ chối; thanh toán kèm khi tạo", async () => {
    await db().prepare(`INSERT OR REPLACE INTO periods(period, locked_at, locked_by) VALUES ('2020-02', '2020-03-01T00:00:00Z', 1)`).run();
    const categoryId = await cat("DIEN_NUOC");
    expect((await api("accountant", "POST", `${V}/service-purchases`, { categoryId, subtotal: 1000, serviceDate: "2020-02-10" })).status).toBe(423);
    await db().prepare(`DELETE FROM periods WHERE period = '2020-02'`).run();
    expect((await api("accountant", "POST", `${V}/service-purchases`, { categoryId: await cat("BAN_HANG"), subtotal: 1000 })).status).toBe(422);
    const r = await api("accountant", "POST", `${V}/service-purchases`, { categoryId, subtotal: 300_000, pay: { amount: 300_000, method: "cash", fundId: 1 } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.outstanding).toBe(0);
    expect((await api("cashier", "POST", `${V}/service-purchases`, { categoryId, subtotal: 1 })).status).toBe(403);
  });
  it("sao chép hằng tháng: mẫu điền sẵn + nhắc phiếu lặp chưa có bản của tháng này", async () => {
    const t = await api("accountant", "GET", `${V}/service-purchases/${svcId}/copy-template`);
    expect(t.body.copiedFromId).toBe(svcId);
    const cp = await api("accountant", "POST", `${V}/service-purchases`, { supplierId: t.body.supplierId, categoryId: t.body.categoryId, subtotal: t.body.subtotal, vatAmount: t.body.vatAmount, copiedFromId: svcId, recurring: true });
    expect(cp.status).toBe(201);
    const due = await api("accountant", "GET", `${V}/service-purchases-due-recurring`);
    expect(due.body.items.find((x: any) => x.id === svcId)).toBeUndefined(); // đã có bản tháng này (cùng tháng nên không còn nhắc)
    const list = await api("accountant", "GET", `${V}/service-purchases?hasDebt=1`);
    expect(list.body.items.every((x: any) => x.outstanding > 0)).toBe(true);
    expect(list.body.kpi.monthTotal).toBeGreaterThan(0);
  });
});
