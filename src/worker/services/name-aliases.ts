/** Ghi tên gọi (tên riêng theo khách, tên chưa nhận ra) — trả về statement để gộp vào cùng db.batch với nghiệp vụ. */
import { normName } from "./name-match";

export interface AliasToRemember { alias: string; productId: number; unit?: string | null }

/** Lưu cách khách gọi tên hàng (upsert: gặp lại thì cập nhật sản phẩm, tăng số lần dùng). */
export function rememberAliasStmts(db: D1Database, customerId: number, userId: number | null, items: AliasToRemember[], nowIso: string): D1PreparedStatement[] {
  const seen = new Set<string>();
  const out: D1PreparedStatement[] = [];
  for (const it of items) {
    const norm = normName(it.alias);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(
      db
        .prepare(
          `INSERT INTO customer_product_aliases(customer_id, alias_norm, alias, product_id, unit, uses, last_used_at, created_by)
           VALUES (?,?,?,?,?,1,?,?)
           ON CONFLICT(customer_id, alias_norm) DO UPDATE SET product_id = excluded.product_id, alias = excluded.alias,
             unit = COALESCE(excluded.unit, unit), uses = uses + 1, last_used_at = excluded.last_used_at`,
        )
        .bind(customerId, norm, it.alias.trim().slice(0, 100), it.productId, it.unit ?? null, nowIso, userId),
    );
  }
  return out;
}

/** Gom tên chưa nhận ra: tăng số lần gặp + ghi nhận khách đã gặp. Tên đã xử lý/bỏ qua giữ nguyên trạng thái. */
export function unmatchedStmts(db: D1Database, customerId: number | null, names: string[], nowIso: string): D1PreparedStatement[] {
  const seen = new Set<string>();
  const out: D1PreparedStatement[] = [];
  for (const n of names) {
    const norm = normName(n);
    if (!norm || norm.length > 100 || seen.has(norm)) continue;
    seen.add(norm);
    out.push(
      db
        .prepare(
          `INSERT INTO unmatched_names(name_norm, name, seen_count, first_seen_at, last_seen_at) VALUES (?,?,1,?,?)
           ON CONFLICT(name_norm) DO UPDATE SET name = excluded.name, seen_count = seen_count + 1, last_seen_at = excluded.last_seen_at`,
        )
        .bind(norm, n.trim().slice(0, 100), nowIso, nowIso),
    );
    if (customerId) out.push(db.prepare(`INSERT OR IGNORE INTO unmatched_name_customers(name_norm, customer_id) VALUES (?,?)`).bind(norm, customerId));
  }
  return out;
}
