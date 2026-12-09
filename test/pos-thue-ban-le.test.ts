// Góp ý khách 9/12/2026: cột thuế suất ở Bán hàng chế độ "Thu tiền ngay". Giá bán lẻ ĐÃ GỒM thuế: tổng tiền không đổi,
// máy chủ lưu thuế suất + tiền thuế nằm trong giá theo từng dòng.
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";

const V = "/api/v1";
const db = () => testEnv.DB;
const sell = (lines: unknown[], total: number) =>
  api("cashier", "POST", `${V}/pos/orders`, { clientUuid: `vat-le-${crypto.randomUUID()}`, lines, payments: [{ method: "cash", amount: total }] });

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 100000 });
});

describe("bán lẻ: thuế suất theo dòng, giá đã gồm thuế", () => {
  it("không chọn → theo mặt hàng rồi mức mặc định; chọn tay → lưu đúng; tổng tiền không đổi", async () => {
    await db().prepare(`UPDATE products SET vat_rate_bp = 0 WHERE id = 2`).run();
    const def = (await db().prepare(`SELECT value FROM settings WHERE key = 'product.default_vat_bp'`).first<{ value: string }>())?.value ?? "500";
    const p1 = (await db().prepare(`SELECT vat_rate_bp FROM products WHERE id = 1`).first<{ vat_rate_bp: number | null }>())!.vat_rate_bp;
    // 2 kg Táo (100.000/kg) chọn 8% · 1 kg hàng 2 không chọn (mặt hàng 0%)
    const r0 = await api("cashier", "POST", `${V}/prices/quote-batch`, { productIds: [1, 2], channel: "pos" });
    const price2 = r0.body.items["2"].unitPrice as number;
    const total = 200_000 + price2;
    const r = await sell([{ productId: 1, unit: "kg", qty: 2, vatRateBp: 800 }, { productId: 2, unit: "kg", qty: 1 }], total);
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(total);
    const rows = (await db().prepare(`SELECT product_id, line_total, vat_rate_bp, vat_amount FROM order_lines WHERE order_id = ? ORDER BY product_id`).bind(r.body.id).all<any>()).results;
    // 200.000 đã gồm 8% → thuế 200.000 × 800 / 10.800 = 14.815
    expect(rows[0]).toMatchObject({ product_id: 1, line_total: 200_000, vat_rate_bp: 800, vat_amount: 14_815 });
    expect(rows[1]).toMatchObject({ product_id: 2, vat_rate_bp: 0, vat_amount: 0 });
    // không chọn tay, mặt hàng chưa đặt thuế → mức mặc định
    const r2 = await sell([{ productId: 1, unit: "kg", qty: 1 }], 100_000);
    expect(r2.status).toBe(201);
    const l2 = await db().prepare(`SELECT vat_rate_bp, vat_amount FROM order_lines WHERE order_id = ?`).bind(r2.body.id).first<any>();
    const bp = p1 ?? Number(def);
    expect(l2).toEqual({ vat_rate_bp: bp, vat_amount: bp > 0 ? Math.round((100_000 * bp) / (10_000 + bp)) : 0 });
  });

  it("thuế suất không hợp lệ → 422", async () => {
    const r = await sell([{ productId: 1, unit: "kg", qty: 1, vatRateBp: 700 }], 100_000);
    expect(r.status).toBe(422);
  });
});
