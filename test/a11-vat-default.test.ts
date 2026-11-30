// A11-03 — thuế dòng khi /prices/quote lỗi: theo hàng ?? mặc định cấu hình, KCT giữ KCT, không ghi cứng 5%.
import { describe, expect, it } from "vitest";
import { fallbackVatBp } from "../src/web/screens/b2b/vat-default";

describe("A11-03 fallbackVatBp", () => {
  it("hàng có thuế riêng thì dùng thuế riêng (KCT giữ KCT, 0% giữ 0%)", () => {
    expect(fallbackVatBp({ vatRateBp: -1 }, 500)).toBe(-1);
    expect(fallbackVatBp({ vatRateBp: 0 }, 500)).toBe(0);
    expect(fallbackVatBp({ vatRateBp: 800 }, 500)).toBe(800);
  });
  it("hàng chưa đặt thuế riêng thì theo product.default_vat_bp (kể cả 0 và 10%)", () => {
    expect(fallbackVatBp({ vatRateBp: null }, 0)).toBe(0);
    expect(fallbackVatBp({}, 1000)).toBe(1000);
  });
  it("chưa biết mặc định mới dùng 5%", () => {
    expect(fallbackVatBp({ vatRateBp: null }, null)).toBe(500);
  });
});
