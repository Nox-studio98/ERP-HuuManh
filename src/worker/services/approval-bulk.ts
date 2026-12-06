/**
 * Duyệt hàng loạt (màn Duyệt, chọn nhiều): chỉ nhận loại yêu cầu RỦI RO THẤP. Luật duyệt từng loại không đổi —
 * mỗi mục vẫn đi đúng đường duyệt lẻ (routes/admin.ts decideApproval); đây chỉ là bộ lọc "được chọn nhiều hay không".
 *
 * Không bao giờ duyệt hàng loạt:
 *  - bán / giảm giá / báo giá / giá bán DƯỚI GIÁ VỐN;
 *  - mọi thứ liên quan lương, tạm ứng, thưởng phạt;
 *  - chi tiền, công nợ, hạn mức, ghi nợ, trả hàng, sửa hoá đơn, liên kết tài khoản (tác động tiền hoặc cần đọc kỹ từng mục).
 */
const LOW_RISK = new Set(["order.discount", "quote.approve", "price.activate", "promotion.activate", "purchase_order.approve"]);
const PAY_RE = /payroll|salary|luong|advance|bonus|penalt/i;

export interface BulkApprovalRow { type: string; reason?: string | null; ref_type?: string | null; payload_json?: string | null }

/** null = được duyệt hàng loạt; chuỗi = lý do phải duyệt từng mục. */
export function bulkBlockReason(a: BulkApprovalRow): string | null {
  if (PAY_RE.test(a.type) || PAY_RE.test(a.ref_type ?? "")) return "Yêu cầu liên quan lương: duyệt từng mục";
  if (!LOW_RISK.has(a.type)) return "Loại yêu cầu này cần duyệt từng mục";
  let p: any = null;
  try { p = a.payload_json ? JSON.parse(a.payload_json) : null; } catch { /* bỏ qua */ }
  const reasons = String(a.reason ?? "");
  if (/below_cost|below_last_cost/.test(reasons) || p?.belowCost || p?.below_cost || (Array.isArray(p?.reasons) && p.reasons.some((r: string) => /below_cost/.test(r))))
    return "Dưới giá vốn: duyệt từng mục";
  return null;
}
