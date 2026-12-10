import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { b2bOrderMessage, debtReminderMessage, poMessage, quoteMessage, WEIGHT_NOTE } from "../src/web/lib/message-templates";

const shop = { name: "Rau Huy Hùng", address: "12 Nguyễn Trãi, Q.1", hotline: "0909 123 456", bank: { bankName: "Vietcombank", account: "0123456789", accountName: "NGUYEN VAN A" } };

const po = {
  code: "PO-2026-0007", expectedDate: "2026-12-03", note: "Giao trước 6h sáng", total: 3_450_000,
  lines: [
    { productName: "Xoài cát Hoà Lộc", orderQty: 20, orderUnit: "kg", baseUnit: "kg", qtyMilli: 20000, unitCost: 60000 },
    { productName: "Thanh long ruột đỏ", orderQty: 5, orderUnit: "thung", baseUnit: "kg", qtyMilli: 50000, unitCost: 45000 },
  ],
};

describe("poMessage", () => {
  it("không kèm giá khi công tắc tắt", () => {
    const t = poMessage(po, { allowCost: true, withPrice: false, shop });
    expect(t).toContain("Rau Huy Hùng đặt hàng — PO-2026-0007");
    expect(t).toContain("Giao: 03/12/2026 tại 12 Nguyễn Trãi, Q.1");
    expect(t).toContain("1. Xoài cát Hoà Lộc — 20 kg");
    expect(t).toContain("2. Thanh long ruột đỏ — 5 thùng (50 kg)");
    expect(t).not.toMatch(/₫|Tổng:/);
    expect(t).toContain("Ghi chú: Giao trước 6h sáng");
    expect(t).toContain("Liên hệ: 0909 123 456");
  });
  it("kèm giá nhập khi có quyền và bật công tắc; tiền định dạng vi-VN", () => {
    const t = poMessage(po, { allowCost: true, withPrice: true, shop });
    expect(t).toContain("1. Xoài cát Hoà Lộc — 20 kg x 60,000 ₫/kg = 1,200,000 ₫");
    expect(t).toContain("2. Thanh long ruột đỏ — 5 thùng (50 kg) x 45,000 ₫/kg = 2,250,000 ₫");
    expect(t).toContain("Tổng: 3,450,000 ₫");
  });
  it("không có quyền giá: không bao giờ có giá dù bật công tắc", () => {
    const t = poMessage(po, { allowCost: false, withPrice: true, shop });
    expect(t).not.toMatch(/₫|Tổng:|60\.000|45\.000/);
  });
  it("thiếu hotline/địa chỉ/ngày giao thì bỏ phần đó", () => {
    const t = poMessage({ ...po, expectedDate: null, note: null }, { allowCost: false, withPrice: false, shop: null });
    expect(t).toContain("Giao: sớm nhất có thể");
    expect(t).not.toContain("tại");
    expect(t).not.toContain("Liên hệ");
    expect(t).not.toContain("Ghi chú");
  });
});

const order = {
  code: "SO-0042", customerName: "Nhà hàng Hoa Sen", deliveryDate: "2026-12-01", addressLabel: "Chi nhánh 2", address: "45 Lê Lợi, Q.3",
  subtotal: 1_300_000, total: 1_330_000, paymentTermsDays: 15,
  lines: [
    { productName: "Dưa hấu", qty: 10, unit: "kg", unitPrice: 20000, lineTotal: 200000, sellByWeight: true, unitCost: 12000 },
    { productName: "Cam sành", qty: 2, unit: "thung", unitPrice: 550000, lineTotal: 1_100_000, sellByWeight: false, costAtQuote: 9 },
  ],
};

describe("b2bOrderMessage", () => {
  it("đơn thuế theo dòng: Tổng tiền hàng, từng mức Thuế GTGT, Tổng cộng; không coi thuế là phí khác", () => {
    const vo = {
      code: "DS-0001", customerName: "KH A", deliveryDate: "2026-12-01", vatByLine: true, subtotal: 961_000, total: 1_019_730,
      lines: [
        { productName: "Táo", qty: 3, unit: "kg", unitPrice: 143_000, lineTotal: 429_000, vatRateBp: 500, vatAmount: 21_450 },
        { productName: "Nho", qty: 2, unit: "kg", unitPrice: 233_000, lineTotal: 466_000, vatRateBp: 800, vatAmount: 37_280 },
        { productName: "Xoài", qty: 1.5, unit: "kg", unitPrice: 44_000, lineTotal: 66_000, vatRateBp: -1, vatAmount: 0 },
      ],
    };
    const t = b2bOrderMessage(vo, shop);
    expect(t).toContain("Tổng tiền hàng: 961,000 ₫");
    expect(t).toContain("Thuế GTGT 5%: 21,450 ₫");
    expect(t).toContain("Thuế GTGT 8%: 37,280 ₫");
    expect(t).toContain("Tổng cộng: 1,019,730 ₫");
    expect(t).not.toContain("Phí khác");
    expect(t).not.toMatch(/vốn|lãi/i);
    expect(t.indexOf("Tổng tiền hàng")).toBeLessThan(t.indexOf("Thuế GTGT 5%"));
    expect(t.indexOf("Thuế GTGT 8%")).toBeLessThan(t.indexOf("Tổng cộng"));
  });
  it("đơn cũ (không vatByLine) giữ như cũ, không có dòng thuế", () => {
    const t = b2bOrderMessage(order, shop);
    expect(t).not.toContain("Thuế GTGT");
    expect(t).not.toContain("Tổng tiền hàng");
  });
  it("đủ mã, ngày giao, địa chỉ, dòng hàng, phí khác, tổng, công nợ, hotline", () => {
    const t = b2bOrderMessage(order, shop);
    expect(t).toContain("xác nhận đơn SO-0042 — Nhà hàng Hoa Sen");
    expect(t).toContain("Giao: 01/12/2026 tại Chi nhánh 2 — 45 Lê Lợi, Q.3");
    expect(t).toContain("1. Dưa hấu — 10 kg x 20,000 ₫/kg = 200,000 ₫");
    expect(t).toContain("2. Cam sành — 2 thùng x 550,000 ₫/thùng = 1,100,000 ₫");
    expect(t).toContain("Phí khác: 30,000 ₫");
    expect(t).toContain("Tổng cộng: 1,330,000 ₫");
    expect(t).toContain("thanh toán trong 15 ngày");
    expect(t).toContain("Liên hệ: 0909 123 456");
  });
  it("hàng cân theo ký có dòng ghi chú; không có thì không", () => {
    expect(b2bOrderMessage(order, shop)).toContain(WEIGHT_NOTE);
    expect(b2bOrderMessage({ ...order, lines: [order.lines[1]] }, shop)).not.toContain(WEIGHT_NOTE);
  });
  it("không lộ giá vốn", () => {
    const t = b2bOrderMessage({ ...order, lines: order.lines.map((l) => ({ ...l, unitCost: 12345, avgCost: 777, margin: 88 })), cost: 999, profit: 5 }, shop);
    expect(t).not.toMatch(/12\.?345|777|vốn|lãi|lợi nhuận/i);
  });
  it("không bán nợ thì không có dòng công nợ", () => {
    expect(b2bOrderMessage({ ...order, paymentTermsDays: 0, total: 1_300_000 }, shop)).not.toMatch(/công nợ|Phí khác/);
  });
});

describe("quoteMessage", () => {
  const q = { code: "BG-0005", customerName: "Quán Cà phê X", validUntil: "2026-12-10", note: "Giao tối thiểu 20 kg/lần", lines: [{ productName: "Ổi lê", unit: "kg", unitPrice: 35000, qty: 30, sellByWeight: true, costAtQuote: 20000, marginBp: 4000 }] };
  it("có mã, hiệu lực, giá/đơn vị, điều kiện, lời kết", () => {
    const t = quoteMessage(q, shop);
    expect(t).toContain("báo giá BG-0005");
    expect(t).toContain("Hiệu lực đến: 10/12/2026");
    expect(t).toContain("1. Ổi lê — 35,000 ₫/kg (SL 30 kg)");
    expect(t).toContain("Điều kiện: Giao tối thiểu 20 kg/lần");
    expect(t).toContain(WEIGHT_NOTE);
    expect(t).toContain("0909 123 456");
    expect(t).not.toMatch(/20\.000|4000|vốn|biên/i);
  });
});

describe("debtReminderMessage", () => {
  const docs = [
    { code: "HD-001", issueDate: "2026-11-01", dueDate: "2026-11-20", outstanding: 1_500_000 },
    { code: "HD-002", issueDate: "2026-11-25", dueDate: "2026-12-02", outstanding: 800_000 },
    { code: "HD-003", issueDate: "2026-11-28", dueDate: "2026-12-28", outstanding: 400_000 },
  ];
  it("tổng nợ, quá hạn trước, sắp đến hạn, chưa đến hạn gộp, chuyển khoản", () => {
    const t = debtReminderMessage({ customerName: "Cty ABC", docs, shop, today: "2026-11-29" });
    expect(t).toContain("Kính gửi Cty ABC,");
    expect(t).toContain("Số dư nợ hiện tại: 2,700,000 ₫");
    expect(t).toContain("- HD-001 (ngày 01/11/2026): 1,500,000 ₫ — hạn 20/11/2026, quá hạn 9 ngày");
    expect(t).toContain("HD-002 (ngày 25/11/2026): 800,000 ₫ — hạn 02/12/2026, còn 3 ngày");
    expect(t.indexOf("HD-001")).toBeLessThan(t.indexOf("HD-002"));
    expect(t).not.toContain("HD-003");
    expect(t).toContain("Các khoản chưa đến hạn: 400,000 ₫");
    expect(t).toContain("Chuyển khoản: Vietcombank — 0123456789 — NGUYEN VAN A");
  });
  it("chưa cấu hình ngân hàng thì bỏ dòng chuyển khoản", () => {
    const t = debtReminderMessage({ customerName: "A", docs, shop: { hotline: "1900" }, today: "2026-11-29" });
    expect(t).not.toContain("Chuyển khoản");
    expect(t).toContain("Liên hệ: 1900");
  });
});

describe("GET /shop-info", () => {
  beforeAll(async () => {
    await seedBase();
    await testEnv.DB.batch([
      testEnv.DB.prepare(`INSERT OR REPLACE INTO settings(key, value) VALUES ('shop.hotline','0909 123 456'),('payment.bank_bin','970436'),('payment.bank_account','0123456789'),('payment.bank_account_name','NGUYEN VAN A')`),
    ]);
  });
  it("chủ thấy hotline, địa chỉ cửa hàng, ngân hàng", async () => {
    const r = await api("owner", "GET", "/api/v1/shop-info");
    expect(r.status).toBe(200);
    expect(r.body.hotline).toBe("0909 123 456");
    expect(r.body.bank).toMatchObject({ account: "0123456789", accountName: "NGUYEN VAN A" });
  });
  it("thu ngân thấy tên / địa chỉ / hotline để in phiếu bán lẻ, không thấy tài khoản ngân hàng", async () => {
    const r = await api("cashier", "GET", "/api/v1/shop-info");
    expect(r.status).toBe(200);
    expect(r.body.hotline).toBe("0909 123 456");
    expect(r.body.bank).toBeNull();
  });
});

describe("quoteMessage: báo giá có thuế", () => {
  it("nêu tiền hàng, từng mức thuế và tổng; báo giá cũ không có dòng thuế", () => {
    const q = {
      code: "BG-1", customerName: "KH", validUntil: "2026-12-10", vatByLine: true, subtotal: 100_000, total: 105_000,
      lines: [{ productName: "Táo", unit: "kg", unitPrice: 50_000, qty: 2, vatRateBp: 500, vatAmount: 5_000 }],
    };
    const t = quoteMessage(q, shop);
    expect(t).toContain("Tổng tiền hàng: 100,000 ₫");
    expect(t).toContain("Thuế GTGT 5%: 5,000 ₫");
    expect(t).toContain("Tổng cộng: 105,000 ₫");
    expect(quoteMessage({ ...q, vatByLine: false }, shop)).not.toContain("Thuế GTGT");
  });
});
