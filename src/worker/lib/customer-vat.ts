/**
 * Thuế GTGT theo loại khách (góp ý khách 12/12/2026): "phải nối theo MST — cty là KKKNT = 0%, HKD 5%, cá nhân 5%".
 * Thuần (không truy cập DB) để máy chủ (đơn sỉ, báo giá, POS, mẫu in PDF) và giao diện (giỏ, phiếu in) dùng chung.
 */
export type TaxType = "company" | "household" | "personal";
export const TAX_TYPES: readonly TaxType[] = ["company", "household", "personal"] as const;

export const TAX_TYPE_LABEL: Record<TaxType, string> = {
  company: "Công ty / HTX",
  household: "Hộ kinh doanh",
  personal: "Cá nhân",
};

/** "Hộ kinh doanh · thuế 5%" — hiển thị ở hồ sơ khách. */
export function taxTypeText(t: TaxType | string | null | undefined): string {
  const k = (TAX_TYPES as readonly string[]).includes(t ?? "") ? (t as TaxType) : "personal";
  return `${TAX_TYPE_LABEL[k]} · thuế ${vatRateText(vatBpForTaxType(k))}`;
}

/** Mã thuế suất (bp) của cả đơn theo loại khách: Công ty → -2 (KKKNT, không kê khai, tính nộp thuế GTGT); Hộ kinh doanh, Cá nhân → 5%. */
export function vatBpForTaxType(t: TaxType | string | null | undefined): number {
  return t === "company" ? -2 : 500;
}

/** Gợi ý loại khách theo tên (form khách mới): Công ty / TNHH / Cổ phần / HTX → company; có MST → household; còn lại → personal. */
export function guessTaxType(name: string | null | undefined, taxCode?: string | null): TaxType {
  const n = (name ?? "").toLocaleLowerCase("vi");
  if (/(công ty|\bcty\b|tnhh|cổ phần|\bhtx\b|hợp tác xã)/.test(n)) return "company";
  return taxCode && taxCode.trim() ? "household" : "personal";
}

/** Nhãn thuế suất trên phiếu: -2 → "KKKNT", -1 → "KCT", 500 → "5%". */
export function vatRateText(bp: number): string {
  if (bp === -2) return "KKKNT";
  if (bp === -1) return "KCT";
  return `${bp / 100}%`.replace(".", ",");
}

/**
 * Dòng thuế + ghi chú dưới ô tổng của phiếu in, theo các dòng của đơn.
 * Cả đơn một mức (đơn theo loại khách): "Thuế GTGT 5%" / "Thuế GTGT KKKNT" (luôn in, kể cả tiền thuế 0).
 * Đơn cũ nhiều mức: "Thuế GTGT" không kèm %, chỉ in khi có tiền thuế. Không có dòng thuế nào cần in → null.
 */
export function vatSummary(lines: { vatRateBp?: number | null; vatAmount?: number | null }[], totalLabel = "Tổng cộng"): { label: string; amount: number; note: string | null } | null {
  const amount = lines.reduce((s, l) => s + (l.vatAmount ?? 0), 0);
  const rates = new Set(lines.map((l) => l.vatRateBp ?? 0));
  const single = rates.size === 1 ? [...rates][0] : null;
  if (single === -2) return { label: "Thuế GTGT KKKNT", amount: 0, note: "(Không kê khai, tính nộp thuế GTGT)" };
  if (amount <= 0) return null;
  return { label: single != null && single > 0 ? `Thuế GTGT ${vatRateText(single)}` : "Thuế GTGT", amount, note: `(${totalLabel} đã bao gồm thuế GTGT)` };
}
