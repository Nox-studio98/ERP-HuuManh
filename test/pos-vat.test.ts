// Giỏ "Thu tiền ngay": thuế GTGT cộng thêm tính y hệt máy chủ (test/pos-thue-ban-le.test.ts dùng cùng số liệu).
import { describe, expect, it } from "vitest";
import { posVat } from "../src/web/screens/ban-le/pos-vat";

describe("posVat", () => {
  it("mặc định 0% → không thuế", () => {
    expect(posVat([50_000, 20_000], [0, 0], 0)).toEqual({ lines: [0, 0], total: 0, byRate: [] });
  });
  it("chia giảm giá cả đơn theo tỉ lệ rồi tính thuế từng dòng, gom theo thuế suất", () => {
    const r = posVat([90_000, 100_000], [500, 1000], 9_500);
    expect(r.lines).toEqual([4_275, 9_500]);
    expect(r.total).toBe(13_775);
    expect(r.byRate).toEqual([[500, 4_275], [1000, 9_500]]);
  });
  it("ảnh góp ý: Xoài 50.000 + Ớt 20.000, áp 5% cho cả giỏ → +3.500", () => {
    expect(posVat([50_000, 20_000], [500, 500], 0)).toMatchObject({ total: 3_500, byRate: [[500, 3_500]] });
  });
  it("KCT / không kê khai (bp âm) → không thuế", () => {
    expect(posVat([10_000, 10_000], [-1, -2], 0).total).toBe(0);
  });
});
