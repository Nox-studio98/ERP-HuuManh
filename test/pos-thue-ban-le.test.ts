// Góp ý khách 9–10/12/2026: cột thuế suất ở Bán hàng chế độ "Thu tiền ngay". Mặc định 0%; chọn thuế thì tiền thuế CỘNG THÊM
// vào tổng khách trả (tính trên thành tiền dòng sau giảm giá dòng + phần giảm giá cả đơn, trước khuyến mãi), lưu theo dòng.
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";

const V = "/api/v1";
const db = () => testEnv.DB;
const sell = (lines: unknown[], total: number, extra: Record<string, unknown> = {}) =>
  api("cashier", "POST", `${V}/pos/orders`, { clientUuid: `vat-le-${crypto.randomUUID()}`, lines, payments: [{ method: "cash", amount: total }], ...extra });

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 100000 });
});

describe("bán lẻ: thuế suất theo dòng, cộng thêm vào tổng", () => {
  it("không chọn → 0% (kể cả mặt hàng có thuế); chọn tay → cộng thêm đúng, lưu theo dòng", async () => {
    await db().prepare(`UPDATE products SET vat_rate_bp = 500 WHERE id = 2`).run();
    const r0 = await api("cashier", "POST", `${V}/prices/quote-batch`, { productIds: [1, 2], channel: "pos" });
    const price2 = r0.body.items["2"].unitPrice as number;
    // 2 kg Táo (100.000/kg) chọn 8% → +16.000 · 1 kg hàng 2 không chọn (mặt hàng 5%) → 0
    const total = 200_000 + 16_000 + price2;
    const short = await sell([{ productId: 1, unit: "kg", qty: 2, vatRateBp: 800 }, { productId: 2, unit: "kg", qty: 1 }], 200_000 + price2);
    expect(short.status).toBe(422); // trả thiếu tiền thuế → payment_mismatch
    expect(short.body.error?.details?.total ?? short.body.details?.total).toBe(total);
    const r = await sell([{ productId: 1, unit: "kg", qty: 2, vatRateBp: 800 }, { productId: 2, unit: "kg", qty: 1 }], total);
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(total);
    const rows = (await db().prepare(`SELECT product_id, line_total, vat_rate_bp, vat_amount FROM order_lines WHERE order_id = ? ORDER BY product_id`).bind(r.body.id).all<any>()).results;
    expect(rows[0]).toMatchObject({ product_id: 1, line_total: 216_000, vat_rate_bp: 800, vat_amount: 16_000 });
    expect(rows[1]).toMatchObject({ product_id: 2, line_total: price2, vat_rate_bp: 0, vat_amount: 0 });
  });

  it("giảm giá dòng + giảm giá cả đơn: thuế tính trên phần sau giảm; trả hàng hoàn cả tiền thuế", async () => {
    // dòng 1: 1 kg × 100.000 − 10.000 = 90.000; dòng 2: 1 kg × 100.000 = 100.000; giảm đơn 9.500 chia theo tỉ lệ:
    // floor(9.500 × 90.000 / 190.000) = 4.500 → dòng 1 còn 85.500 (5% = 4.275); dòng 2 còn 95.000 (10% = 9.500)
    const lines = [{ productId: 1, unit: "kg", qty: 1, discount: 10_000, vatRateBp: 500 }, { productId: 1, unit: "kg", qty: 1, vatRateBp: 1000 }];
    const total = 180_500 + 4_275 + 9_500;
    const r = await sell(lines, total, { discount: 9_500 });
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(total);
    const rows = (await db().prepare(`SELECT id, line_total, vat_amount FROM order_lines WHERE order_id = ? ORDER BY id`).bind(r.body.id).all<any>()).results;
    expect(rows.map((x) => [x.line_total, x.vat_amount])).toEqual([[89_775, 4_275], [104_500, 9_500]]);
    // trả nguyên dòng 2 → hoàn 104.500 (gồm thuế)
    const ret = await api("cashier", "POST", `${V}/orders/${r.body.id}/return`, { lines: [{ orderLineId: rows[1].id, qty: 1, unit: "kg", reason: "hỏng", restock: true }], refundMethod: "cash" });
    expect(ret.status).toBe(201);
    expect(ret.body.total).toBe(104_500);
  });

  it("thuế suất không hợp lệ → 422", async () => {
    const r = await sell([{ productId: 1, unit: "kg", qty: 1, vatRateBp: 700 }], 100_000);
    expect(r.status).toBe(422);
  });
});
