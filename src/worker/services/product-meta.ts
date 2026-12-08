import { AppError } from "../lib/errors";
import { getSettingInt } from "./settings";

import { IN_J, jarr } from "../lib/sql-in";
/** Id nhóm + toàn bộ nhóm con (nhóm tối đa 2 cấp). */
export async function groupIdsWithChildren(db: D1Database, groupId: number): Promise<number[]> {
  const { results } = await db.prepare(`SELECT id FROM product_groups WHERE id = ?1 OR parent_id = ?1`).bind(groupId).all<{ id: number }>();
  return results.map((r) => r.id);
}

/** Bảng "mềm" tham chiếu products: dữ liệu cấu hình, được xoá cùng hàng khi hàng chưa từng phát sinh chứng từ. */
export const SOFT_PRODUCT_TABLES = new Set([
  "product_units", "product_aliases", "customer_product_aliases", "product_suppliers", "prices", "external_products",
  "product_matches", "promotion_items", "bundle_components", "competitor_products",
]);

/** Tìm mọi bảng có khoá ngoại → products(id) (qua pragma, không phải liệt kê tay). */
export async function productRefTables(db: D1Database): Promise<{ table: string; column: string }[]> {
  const { results: tables } = await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`).all<{ name: string }>();
  const out: { table: string; column: string }[] = [];
  for (const t of tables) {
    const { results } = await db.prepare(`SELECT "from" AS col, "table" AS ref FROM pragma_foreign_key_list(?)`).bind(t.name).all<{ col: string; ref: string }>();
    for (const r of results) if (r.ref === "products" && t.name !== "products") out.push({ table: t.name, column: r.col });
  }
  return out;
}

/** Đếm chứng từ/dòng thật (không phải cấu hình) đang trỏ vào một mặt hàng; cộng cả hàng khác đã gộp vào nó. */
export async function hardRefs(db: D1Database, productId: number): Promise<{ table: string; n: number }[]> {
  const refs = (await productRefTables(db)).filter((r) => !SOFT_PRODUCT_TABLES.has(r.table));
  const out: { table: string; n: number }[] = [];
  for (const r of refs) {
    const row = await db.prepare(`SELECT COUNT(*) n FROM "${r.table}" WHERE "${r.column}" = ?`).bind(productId).first<{ n: number }>();
    if (row?.n) out.push({ table: r.table, n: row.n });
  }
  const merged = await db.prepare(`SELECT COUNT(*) n FROM products WHERE merged_into = ?`).bind(productId).first<{ n: number }>();
  if (merged?.n) out.push({ table: "products.merged_into", n: merged.n });
  return out;
}

export async function coverWindowDays(db: D1Database, override?: string | null) {
  const o = Number(override);
  if (o === 7 || o === 14 || o === 30) return o;
  const v = await getSettingInt(db, "products.cover_window_days", 14);
  return v === 7 || v === 30 ? v : 14;
}

export interface CoverInfo {
  availableMilli: number;
  soldMilli: number;
  avgDailyMilli: number;
  /** số ngày còn bán theo tốc độ bán trong cửa sổ (null = không có doanh số) */
  daysCover: number | null;
  /** số ngày tới hạn dùng của lô sớm nhất còn tồn (null = không lô có hạn) */
  nearestExpiryDays: number | null;
  /** min(daysCover, nearestExpiryDays): nhãn "còn bán được" */
  sellableDays: number | null;
  /** hạn dùng ngắn hơn số ngày bán → hàng sẽ hết hạn trước khi bán hết */
  expiryRisk: boolean;
}

/** Tính "còn bán được" cho nhiều hàng một lượt (N8). Chỉ tính lô active, chưa hết hạn. */
export async function coverFor(db: D1Database, ids: number[], windowDays: number, nowIso = new Date().toISOString()): Promise<Map<number, CoverInfo>> {
  const out = new Map<number, CoverInfo>();
  if (!ids.length) return out;
  const since = new Date(Date.parse(nowIso) - windowDays * 86400_000).toISOString();
  const { results: stock } = await db
    .prepare(
      `SELECT product_id, SUM(qty_on_hand_milli - qty_reserved_milli) q, MIN(expires_at) exp FROM lots
        WHERE product_id ${IN_J} AND status = 'active' AND (qty_on_hand_milli > 0 OR is_deficit = 1) AND (expires_at IS NULL OR expires_at > ?) GROUP BY product_id`,
    )
    .bind(jarr(ids), nowIso)
    .all<{ product_id: number; q: number; exp: string | null }>();
  const { results: sold } = await db
    .prepare(`SELECT product_id, -SUM(qty_delta_milli) q FROM stock_moves WHERE product_id ${IN_J} AND move_type = 'sale' AND at >= ? AND at <= ? GROUP BY product_id`)
    .bind(jarr(ids), since, nowIso)
    .all<{ product_id: number; q: number }>();
  const st = new Map(stock.map((r) => [r.product_id, r]));
  const sd = new Map(sold.map((r) => [r.product_id, Math.max(0, r.q)]));
  for (const id of ids) {
    const s = st.get(id);
    const available = s?.q ?? 0;
    const soldMilli = sd.get(id) ?? 0;
    const avg = soldMilli / windowDays;
    const daysCover = avg > 0 ? Math.round((available / avg) * 10) / 10 : null;
    const nearest = s?.exp ? Math.max(0, Math.ceil((Date.parse(s.exp) - Date.parse(nowIso)) / 86400_000)) : null;
    const sellable = daysCover == null ? nearest : nearest == null ? daysCover : Math.min(daysCover, nearest);
    out.set(id, {
      availableMilli: available, soldMilli, avgDailyMilli: Math.round(avg), daysCover, nearestExpiryDays: nearest,
      sellableDays: sellable, expiryRisk: daysCover != null && nearest != null && nearest < daysCover,
    });
  }
  return out;
}

export function assertGoods(kind: string | null | undefined, what = "Thao tác này") {
  if (kind === "service") throw new AppError(422, "service_not_stocked", `${what} không áp dụng cho hàng loại Dịch vụ (không có tồn kho)`);
}
