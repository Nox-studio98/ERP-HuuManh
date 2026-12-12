import { vatRateText } from "../../../worker/lib/customer-vat";
// Thuế GTGT ở giỏ "Thu tiền ngay" (góp ý khách 10/12/2026): mặc định 0%, chọn thuế thì CỘNG THÊM vào tổng khách trả.
// Tính y hệt máy chủ (POST /pos/orders): giảm giá cả đơn chia theo tỉ lệ thành tiền dòng (làm tròn xuống, dòng cuối nhận phần dư),
// rồi tiền thuế dòng = round((thành tiền dòng − phần giảm giá đơn) × bp / 10000). Khuyến mãi tự động trừ SAU thuế (không đổi tiền thuế).

/** nets: thành tiền từng dòng sau giảm giá dòng; bps: thuế suất (bp, ≤ 0 = không thuế); discount: giảm giá cả đơn (₫). */
export function posVat(nets: number[], bps: number[], discount: number) {
  const base = nets.reduce((s, x) => s + x, 0);
  const d = Math.min(Math.max(0, discount), Math.max(0, base));
  let given = 0;
  const lines = nets.map((n, i) => {
    const share = i === nets.length - 1 ? d - given : base > 0 ? Math.floor((d * n) / base) : 0;
    given += share;
    const bp = bps[i] ?? 0;
    const after = n - share;
    return bp > 0 && after > 0 ? Math.round((after * bp) / 10000) : 0;
  });
  const byRate = new Map<number, number>();
  lines.forEach((v, i) => { if (v > 0) byRate.set(bps[i], (byRate.get(bps[i]) ?? 0) + v); });
  return { lines, total: lines.reduce((s, x) => s + x, 0), byRate: [...byRate].sort((a, b) => a[0] - b[0]) };
}

export const vatPctLabel = (bp: number) => `${bp / 100}%`;

/** Nhãn dòng thuế của đơn sỉ ở giỏ: cả đơn một mức (theo loại khách) → "Thuế GTGT 5%" / "Thuế GTGT KKKNT"; nhiều mức → "Thuế GTGT". */
export function siVatLabel(lines: { vatRateBp: number }[]): string {
  const rates = new Set(lines.map((l) => l.vatRateBp));
  return rates.size === 1 ? `Thuế GTGT ${vatRateText([...rates][0])}` : "Thuế GTGT";
}
