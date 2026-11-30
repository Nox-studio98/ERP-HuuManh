/**
 * Doanh thu của một đơn = tiền hàng CHƯA thuế GTGT (A11-01).
 * Đơn sỉ thuế theo dòng (`vat_by_line = 1`): `orders.total` = tiền hàng + thuế nên doanh thu lấy `subtotal`.
 * Phiếu trả hàng sỉ ghi `total` chưa thuế (`vat_by_line = 0`), đơn bán lẻ/online không có thuế theo dòng → vẫn dùng `total`.
 * Hoá đơn / công nợ / hạn mức nợ vẫn theo `total` (có thuế) — chỉ báo cáo doanh thu, lãi gộp, hoa hồng dùng biểu thức này.
 */
export const netTotalSql = (alias = "o") => `(CASE WHEN ${alias}.vat_by_line = 1 THEN ${alias}.subtotal ELSE ${alias}.total END)`;
