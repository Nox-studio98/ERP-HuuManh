import { AppError } from "../lib/errors";
import { foldLike } from "../lib/fold";
import { vnDate, vnDayRangeUtc } from "../lib/time";
import { INVOICE_OUTSTANDING_SQL } from "./debt";

/**
 * Bộ lọc danh sách đơn (GET /orders) dùng chung cho xuất file chi tiết dòng hàng.
 * Giữ ĐÚNG ngữ nghĩa của route /orders: ngày VN (day | from..to), kênh, trạng thái (mặc định bỏ nháp), ca, loại, thu ngân,
 * người bán, hình thức thanh toán, từ khoá (SĐT chỉ tìm được khi có quyền xem PII). Bảng: orders `o`, customers `cu`.
 */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (v: string, name: string) => {
  if (!DAY_RE.test(v) || Number.isNaN(Date.parse(v + "T00:00:00Z"))) throw new AppError(422, "validation_error", `${name} phải có dạng YYYY-MM-DD`);
  return v;
};

export function buildOrderFilter(q: Record<string, string>, pii: boolean) {
  const conds: string[] = [];
  const params: unknown[] = [];
  if (q.day) {
    const r = vnDayRangeUtc(validDay(q.day, "day"));
    conds.push(`o.created_at >= ? AND o.created_at < ?`);
    params.push(r.from, r.to);
  } else if (q.from || q.to) {
    const from = validDay(q.from ?? q.to!, "from"), to = validDay(q.to ?? q.from!, "to");
    if (to < from) throw new AppError(422, "validation_error", "to phải sau hoặc bằng from");
    if ((Date.parse(to) - Date.parse(from)) / 86400_000 > 366) throw new AppError(422, "validation_error", "Khoảng ngày tối đa 366 ngày");
    conds.push(`o.created_at >= ? AND o.created_at < ?`);
    params.push(vnDayRangeUtc(from).from, vnDayRangeUtc(to).to);
  }
  if (q.channel) { conds.push(`o.channel = ?`); params.push(q.channel); }
  if (q.source) { conds.push(`o.source_code = ?`); params.push(q.source); }
  if (q.status) { conds.push(`o.status = ?`); params.push(q.status); } else conds.push(`o.status <> 'draft'`);
  if (q.shiftId) { conds.push(`o.shift_id = ?`); params.push(Number(q.shiftId)); }
  if (q.kind) { conds.push(`o.kind = ?`); params.push(q.kind); }
  if (q.cashierId) { conds.push(`o.created_by = ?`); params.push(Number(q.cashierId)); }
  if (q.sellerId) { conds.push(`COALESCE(o.seller_id, o.created_by) = ?`); params.push(Number(q.sellerId)); }
  if (q.method) { conds.push(`EXISTS (SELECT 1 FROM payments pm WHERE pm.order_id = o.id AND pm.method = ? AND pm.status = 'confirmed')`); params.push(q.method); }
  // N12: tìm nâng cao theo từng trường + lọc công nợ / giao hàng (chỉ thêm tham số truy vấn)
  const like = (v: string) => `%${v.trim().replace(/[%_\\]/g, (m) => "\\" + m)}%`;
  if (q.code?.trim()) { conds.push(`o.code LIKE ? ESCAPE '\\'`); params.push(like(q.code)); }
  if (q.product?.trim()) {
    conds.push(`EXISTS (SELECT 1 FROM order_lines al JOIN products ap ON ap.id = al.product_id WHERE al.order_id = o.id AND (ap.name_fold LIKE ? ESCAPE '\\' OR ap.sku LIKE ? ESCAPE '\\'))`);
    params.push(foldLike(q.product), like(q.product));
  }
  if (q.customer?.trim()) {
    const parts = [`cu.name_fold LIKE ? ESCAPE '\\'`, `cu.code LIKE ? ESCAPE '\\'`, `o.receiver_name LIKE ? ESCAPE '\\'`];
    const ps: unknown[] = [foldLike(q.customer), like(q.customer), like(q.customer)];
    if (pii) { parts.push(`cu.phone LIKE ? ESCAPE '\\'`, `o.receiver_phone LIKE ? ESCAPE '\\'`); ps.push(like(q.customer), like(q.customer)); }
    conds.push(`(${parts.join(" OR ")})`);
    params.push(...ps);
  }
  if (q.trackingNo?.trim()) { conds.push(`o.carrier_tracking_no LIKE ? ESCAPE '\\'`); params.push(like(q.trackingNo)); }
  if (q.note?.trim()) { conds.push(`o.note LIKE ? ESCAPE '\\'`); params.push(like(q.note)); }
  if (q.lineNote?.trim()) { conds.push(`EXISTS (SELECT 1 FROM order_lines nl WHERE nl.order_id = o.id AND nl.note LIKE ? ESCAPE '\\')`); params.push(like(q.lineNote)); }
  if (q.debt === "open" || q.debt === "closed") {
    const open = `EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open' AND ${INVOICE_OUTSTANDING_SQL} > 0)`;
    conds.push(q.debt === "open" ? open : `(EXISTS (SELECT 1 FROM invoices i2 WHERE i2.order_id = o.id AND i2.kind = 'sale') AND NOT ${open})`);
  }
  if (q.customerId) { conds.push(`o.customer_id = ?`); params.push(Number(q.customerId)); }
  if (q.addressId) { conds.push(`o.address_id = ?`); params.push(Number(q.addressId)); }
  if (q.payment === "unpaid" || q.payment === "overdue") {
    conds.push(`EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open' AND ${INVOICE_OUTSTANDING_SQL} > 0${q.payment === "overdue" ? " AND i.due_date < ?" : ""})`);
    if (q.payment === "overdue") params.push(vnDate());
  } else if (q.payment === "paid") {
    conds.push(`o.status = 'completed' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open' AND ${INVOICE_OUTSTANDING_SQL} > 0)`);
  }
  if (q.noPrice === "1") {
    conds.push(`o.status <> 'cancelled' AND EXISTS (SELECT 1 FROM order_lines nl WHERE nl.order_id = o.id AND nl.unit_price = 0)`);
  }
  if (q.delivery) {
    if (q.delivery === "any") conds.push(`o.source = 'pos'`);
    else { conds.push(`o.source = 'pos' AND o.status = ?`); params.push(q.delivery); }
  }
  const term = q.q?.trim();
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (m) => "\\" + m)}%`;
    const parts = [
      `o.code LIKE ? ESCAPE '\\'`, `cu.name_fold LIKE ? ESCAPE '\\'`, `o.receiver_name LIKE ? ESCAPE '\\'`, `o.note LIKE ? ESCAPE '\\'`,
      `EXISTS (SELECT 1 FROM order_lines ql JOIN products qp ON qp.id = ql.product_id WHERE ql.order_id = o.id AND (qp.name_fold LIKE ? ESCAPE '\\' OR qp.sku LIKE ? ESCAPE '\\'))`,
    ];
    const fl = foldLike(term);
    const ps: unknown[] = [like, fl, like, like, fl, like];
    if (pii) { parts.push(`cu.phone LIKE ? ESCAPE '\\'`, `o.receiver_phone LIKE ? ESCAPE '\\'`); ps.push(like, like); }
    conds.push(`(${parts.join(" OR ")})`);
    params.push(...ps);
  }
  return { where: conds.length ? "WHERE " + conds.join(" AND ") : "", params };
}
