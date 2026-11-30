/** A11-03: thuế suất dòng hàng khi /prices/quote không trả được (chưa có giá, không có quyền xem giá…): của hàng, không có thì mặc định cấu hình. KCT (-1) giữ KCT. */
export const fallbackVatBp = (p: { vatRateBp?: number | null }, defaultVatBp: number | null | undefined) => p.vatRateBp ?? defaultVatBp ?? 500;
