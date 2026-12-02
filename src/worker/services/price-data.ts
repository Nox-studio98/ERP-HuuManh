// Truy vấn tập hợp cho giá (một lệnh D1 cho cả danh sách hàng, không lặp theo từng hàng — gói Workers Free giới hạn số truy vấn mỗi request).
import { listAppliesAt } from "../lib/price-schedule";
const ids = (a: number[]) => JSON.stringify(a);

/** Giá hiệu lực hiện tại của một bảng theo hàng. */
export async function listPrices(db: D1Database, listIds: number[], productIds: number[], at = new Date().toISOString()) {
  const out = new Map<number, Map<number, { price: number; id: number }>>();
  if (!listIds.length || !productIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT id, price_list_id, product_id, unit_price FROM prices
        WHERE status = 'active' AND effective_from <= ?1 AND (effective_to IS NULL OR effective_to > ?1)
          AND price_list_id IN (SELECT value FROM json_each(?2)) AND product_id IN (SELECT value FROM json_each(?3)) ORDER BY effective_from, id`,
    )
    .bind(at, ids(listIds), ids(productIds))
    .all<{ id: number; price_list_id: number; product_id: number; unit_price: number }>();
  for (const r of results) {
    let m = out.get(r.price_list_id);
    if (!m) out.set(r.price_list_id, (m = new Map()));
    m.set(r.product_id, { price: r.unit_price, id: r.id });
  }
  return out;
}

/** Giá vốn bình quân (cùng định nghĩa currentAvgCost) và giá nhập cuối của nhiều hàng. */
export async function costMaps(db: D1Database, productIds: number[]) {
  const avg = new Map<number, number>();
  const last = new Map<number, number>();
  if (!productIds.length) return { avg, last };
  const a = await db
    .prepare(
      `SELECT l.product_id AS pid, CAST(ROUND(1.0 * SUM(l.unit_cost * l.qty_on_hand_milli) / SUM(l.qty_on_hand_milli)) AS INTEGER) AS c
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id IN (SELECT value FROM json_each(?)) AND l.status = 'active' AND loc.sellable = 1 AND l.qty_on_hand_milli > 0
          AND (l.expires_at IS NULL OR l.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        GROUP BY l.product_id HAVING SUM(l.qty_on_hand_milli) > 0`,
    )
    .bind(ids(productIds))
    .all<{ pid: number; c: number }>();
  for (const r of a.results) avg.set(r.pid, r.c);
  const b = await db
    .prepare(
      `SELECT pid, unit_cost FROM (SELECT product_id AS pid, unit_cost, ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY received_at DESC, id DESC) AS rn
                                     FROM lots WHERE product_id IN (SELECT value FROM json_each(?))) WHERE rn = 1`,
    )
    .bind(ids(productIds))
    .all<{ pid: number; unit_cost: number }>();
  for (const r of b.results) last.set(r.pid, r.unit_cost);
  return { avg, last };
}


/** Giá bán lẻ (kênh pos, không nhóm khách) đang áp dụng của nhiều hàng — cùng quy tắc ưu tiên/khung giờ như resolvePrice, nhưng một lệnh D1. */
export async function currentPosPrices(db: D1Database, productIds: number[], at = new Date().toISOString()) {
  const out = new Map<number, number>();
  if (!productIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT p.product_id, p.unit_price, pl.valid_from, pl.valid_to, pl.schedule_json
         FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
        WHERE p.product_id IN (SELECT value FROM json_each(?1)) AND p.status = 'active' AND pl.active = 1 AND pl.channel IN ('pos','all')
          AND pl.customer_group_id IS NULL AND pl.customer_id IS NULL AND p.effective_from <= ?2 AND (p.effective_to IS NULL OR p.effective_to > ?2)
        ORDER BY pl.priority DESC, p.effective_from DESC, p.id DESC`,
    )
    .bind(ids(productIds), at)
    .all<{ product_id: number; unit_price: number; valid_from: string | null; valid_to: string | null; schedule_json: string | null }>();
  for (const r of results) if (!out.has(r.product_id) && listAppliesAt(r, at)) out.set(r.product_id, r.unit_price);
  return out;
}
