/**
 * Tổng hợp bán hàng dùng chung cho báo cáo cuối ca (M1-10) và báo cáo ngày.
 * `where` là điều kiện SQL trên bảng orders (alias o); luôn chỉ tính đơn status='completed'
 * (đơn bán trừ đơn trả). Đơn nháp/huỷ không bao giờ được tính.
 */
import { netTotalSql } from "../lib/revenue-sql";

export async function salesSummary(db: D1Database, where: string, params: unknown[], opts: { closedAt?: string | null } = {}) {
  // R2-INV-01: ca ĐÃ CHỐT tính đơn theo trạng thái lúc chốt — đơn huỷ SAU khi chốt (voided_at > closed_at) vẫn thuộc ca
  const snap = !!opts.closedAt;
  const base = snap ? `(o.status = 'completed' OR (o.status = 'cancelled' AND o.voided_at > ?)) AND (${where})` : `o.status = 'completed' AND (${where})`;
  if (snap) params = [opts.closedAt, ...params];
  const payOk = snap ? `(p.status = 'confirmed' OR (p.status = 'refunded' AND o.status = 'cancelled'))` : `p.status = 'confirmed'`;
  const totals = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN o.kind='sale' THEN 1 ELSE 0 END),0) AS saleCount,
         COALESCE(SUM(CASE WHEN o.kind='sale' THEN ${netTotalSql()} ELSE 0 END),0) AS saleTotal,
         COALESCE(SUM(CASE WHEN o.kind='return' THEN 1 ELSE 0 END),0) AS returnCount,
         COALESCE(SUM(CASE WHEN o.kind='return' THEN ${netTotalSql()} ELSE 0 END),0) AS returnTotal,
         COALESCE(SUM(CASE WHEN o.kind='sale' THEN o.charges_total ELSE -o.charges_total END),0) AS otherCharges
       FROM orders o WHERE ${base}`,
    )
    .bind(...params)
    .first<{ saleCount: number; saleTotal: number; returnCount: number; returnTotal: number; otherCharges: number }>();
  const byChannel = await db
    .prepare(
      `SELECT o.channel, COUNT(*) AS orders, SUM(CASE WHEN o.kind='sale' THEN ${netTotalSql()} ELSE -${netTotalSql()} END) AS revenue
         FROM orders o WHERE ${base} GROUP BY o.channel ORDER BY revenue DESC`,
    )
    .bind(...params)
    .all();
  const byMethod = await db
    .prepare(
      `SELECT p.method, SUM(p.amount) AS amount
         FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE ${payOk} AND ${base} GROUP BY p.method ORDER BY amount DESC`,
    )
    .bind(...params)
    .all();
  const top = await db
    .prepare(
      `SELECT ol.product_id AS productId, pr.name,
              SUM(CASE WHEN o.kind='sale' THEN ol.qty_milli ELSE -ol.qty_milli END) AS qtyMilli,
              SUM(CASE WHEN o.kind='sale' THEN ol.line_total ELSE -ol.line_total END) AS revenue
         FROM order_lines ol JOIN orders o ON o.id = ol.order_id JOIN products pr ON pr.id = ol.product_id
        WHERE ${base} GROUP BY ol.product_id ORDER BY revenue DESC LIMIT 10`,
    )
    .bind(...params)
    .all();
  return {
    saleCount: totals!.saleCount,
    saleTotal: totals!.saleTotal,
    returnCount: totals!.returnCount,
    returnTotal: totals!.returnTotal,
    revenue: totals!.saleTotal - totals!.returnTotal,
    otherCharges: totals!.otherCharges, // B2: thu khác (đã nằm trong doanh thu), ròng sau hoàn
    byChannel: byChannel.results,
    byMethod: byMethod.results,
    topProducts: top.results,
  };
}
