import { AppError } from "../lib/errors";
import { getSettingInt } from "./settings";
import { listAppliesAt } from "../lib/price-schedule";

export type Channel = "pos" | "online" | "b2b";

export interface ResolvedPrice {
  unitPrice: number;
  priceListId: number;
  priceListName: string;
  priceId: number;
  kind: string;
  /** true khi người bán chọn tay bảng giá (POS) */
  manual?: boolean;
}

/**
 * Chọn giá áp dụng tại thời điểm `at` (EC-13): bảng giá phải đang "Áp dụng", đúng kênh, đúng phạm vi (nhóm khách / khách riêng),
 * trong hiệu lực VÀ khung thời gian (tháng / ngày / thứ / khung giờ theo giờ VN). Nhiều bảng cùng hợp lệ → ưu tiên theo
 * price_lists.priority giảm dần (mặc định: customer > promo > group > base), cùng ưu tiên thì dòng giá hiệu lực mới nhất.
 * `priceListId`: người bán chọn tay một bảng giá (POS) — dùng giá bảng đó nếu có, không có thì quay lại tự chọn.
 * Đơn đã chốt lưu unit_price vào order_lines nên không bị ảnh hưởng khi bảng giá đổi (M3 quy tắc).
 */
export async function resolvePrice(
  db: D1Database,
  productId: number,
  opts: { channel: Channel; customerGroupId?: number | null; customerId?: number | null; at?: string; priceListId?: number | null },
): Promise<ResolvedPrice> {
  const at = opts.at ?? new Date().toISOString();
  type Row = { id: number; unit_price: number; price_list_id: number; kind: string; name: string; valid_from: string | null; valid_to: string | null; schedule_json: string | null };
  if (opts.priceListId) {
    const m = await db
      .prepare(
        `SELECT p.id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json
           FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
          WHERE p.product_id = ?1 AND p.price_list_id = ?2 AND p.status = 'active' AND pl.active = 1 AND pl.channel IN (?3, 'all')
            AND p.effective_from <= ?4 AND (p.effective_to IS NULL OR p.effective_to > ?4)
          ORDER BY p.effective_from DESC, p.id DESC LIMIT 1`,
      )
      .bind(productId, opts.priceListId, opts.channel, at)
      .first<Row>();
    if (m && listAppliesAt(m, at)) return { unitPrice: m.unit_price, priceListId: m.price_list_id, priceListName: m.name, priceId: m.id, kind: m.kind, manual: true };
  }
  const { results } = await db
    .prepare(
      `SELECT p.id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json
         FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
        WHERE p.product_id = ?1 AND p.status = 'active' AND pl.active = 1
          AND pl.channel IN (?2, 'all')
          AND (pl.customer_group_id IS NULL OR pl.customer_group_id = ?3)
          AND (pl.customer_id IS NULL OR pl.customer_id = ?5)
          AND p.effective_from <= ?4 AND (p.effective_to IS NULL OR p.effective_to > ?4)
        ORDER BY pl.priority DESC, p.effective_from DESC, p.id DESC
        LIMIT 40`,
    )
    .bind(productId, opts.channel, opts.customerGroupId ?? null, at, opts.customerId ?? null)
    .all<Row>();
  const row = results.find((r) => listAppliesAt(r, at));
  if (!row) throw new AppError(422, "no_price", "Mặt hàng chưa có giá bán hiệu lực", { productId });
  return { unitPrice: row.unit_price, priceListId: row.price_list_id, priceListName: row.name, priceId: row.id, kind: row.kind };
}

/** Giá vốn tham chiếu hiện tại (bình quân gia quyền các lô còn tồn) — dùng cảnh báo bán dưới vốn (M3-06). */
export async function currentAvgCost(db: D1Database, productId: number) {
  const r = await db
    .prepare(
      `SELECT CASE WHEN SUM(l.qty_on_hand_milli) > 0
                   THEN CAST(ROUND(1.0 * SUM(l.unit_cost * l.qty_on_hand_milli) / SUM(l.qty_on_hand_milli)) AS INTEGER)
                   ELSE NULL END AS c
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        -- B-23: chỉ lô bán được (khu bán được, đang active, chưa hết hạn) mới làm giá vốn tham chiếu
        WHERE l.product_id = ? AND l.status = 'active' AND loc.sellable = 1 AND l.qty_on_hand_milli > 0
          AND (l.expires_at IS NULL OR l.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    )
    .bind(productId)
    .first<{ c: number | null }>();
  return r?.c ?? null;
}

/** Làm tròn LÊN nghìn đồng (gợi ý giá không bao giờ thấp hơn giá nhập + % lãi). */
export const roundUpThousand = (v: number) => Math.ceil(v / 1000) * 1000;

/**
 * Gợi ý giá sỉ cho mặt hàng chưa có giá bán: giá nhập gần nhất (lots.unit_cost của lô mới nhất, như gợi ý đặt hàng)
 * × (1 + % lãi ở setting b2b.suggest_margin_bp), làm tròn lên nghìn. Chưa từng nhập hàng → null. Chỉ là gợi ý, không ghi bảng giá.
 */
export async function suggestFromCost(db: D1Database, productId: number) {
  const lot = await db
    .prepare(
      `SELECT l.unit_cost, l.lot_code, l.received_at, s.name AS supplier_name FROM lots l LEFT JOIN suppliers s ON s.id = l.supplier_id
        WHERE l.product_id = ? AND l.unit_cost > 0 ORDER BY l.received_at DESC, l.id DESC LIMIT 1`,
    )
    .bind(productId)
    .first<{ unit_cost: number; lot_code: string | null; received_at: string; supplier_name: string | null }>();
  if (!lot) return null;
  const marginBp = await getSettingInt(db, "b2b.suggest_margin_bp", 1500);
  return {
    lastCost: lot.unit_cost,
    marginBp,
    suggested: roundUpThousand((lot.unit_cost * (10000 + marginBp)) / 10000),
    lot: { code: lot.lot_code, receivedAt: lot.received_at },
    supplier: lot.supplier_name,
  };
}

export const noPriceError = (productId: number) => new AppError(422, "no_price", "Mặt hàng chưa có giá bán hiệu lực", { productId });

/**
 * Bản theo lô của resolvePrice: cùng quy tắc (bảng chọn tay → tự chọn theo ưu tiên customer > group > chung, hiệu lực + khung thời gian,
 * tối đa 40 dòng giá mỗi hàng như resolvePrice) nhưng tối đa 2 lệnh D1 cho cả danh sách (json_each, không vướng giới hạn 100 tham số).
 * Hàng không có giá hiệu lực thì KHÔNG có trong Map (resolvePrice ném no_price — dùng noPriceError nếu cần ném).
 * Giá là giá theo đơn vị chính; quy đổi đơn vị do nơi gọi làm (như resolvePrice).
 */
export async function resolvePricesFor(
  db: D1Database,
  opts: { productIds: number[]; channel: Channel; customerGroupId?: number | null; customerId?: number | null; at?: string; priceListId?: number | null },
): Promise<Map<number, ResolvedPrice>> {
  const out = new Map<number, ResolvedPrice>();
  const ids = [...new Set(opts.productIds.filter((x) => Number.isInteger(x) && x > 0))];
  if (!ids.length) return out;
  const at = opts.at ?? new Date().toISOString();
  type Row = { product_id: number; id: number; unit_price: number; price_list_id: number; kind: string; name: string; valid_from: string | null; valid_to: string | null; schedule_json: string | null };
  if (opts.priceListId) {
    const { results } = await db
      .prepare(
        `SELECT * FROM (
           SELECT p.product_id, p.id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                  ROW_NUMBER() OVER (PARTITION BY p.product_id ORDER BY p.effective_from DESC, p.id DESC) AS rn
             FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
            WHERE p.product_id IN (SELECT value FROM json_each(?1)) AND p.price_list_id = ?2 AND p.status = 'active' AND pl.active = 1 AND pl.channel IN (?3, 'all')
              AND p.effective_from <= ?4 AND (p.effective_to IS NULL OR p.effective_to > ?4)
         ) WHERE rn = 1`,
      )
      .bind(JSON.stringify(ids), opts.priceListId, opts.channel, at)
      .all<Row>();
    for (const m of results)
      if (listAppliesAt(m, at)) out.set(m.product_id, { unitPrice: m.unit_price, priceListId: m.price_list_id, priceListName: m.name, priceId: m.id, kind: m.kind, manual: true });
  }
  const rest = ids.filter((x) => !out.has(x));
  if (!rest.length) return out;
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT p.product_id, p.id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                ROW_NUMBER() OVER (PARTITION BY p.product_id ORDER BY pl.priority DESC, p.effective_from DESC, p.id DESC) AS rn
           FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
          WHERE p.product_id IN (SELECT value FROM json_each(?1)) AND p.status = 'active' AND pl.active = 1
            AND pl.channel IN (?2, 'all')
            AND (pl.customer_group_id IS NULL OR pl.customer_group_id = ?3)
            AND (pl.customer_id IS NULL OR pl.customer_id = ?5)
            AND p.effective_from <= ?4 AND (p.effective_to IS NULL OR p.effective_to > ?4)
       ) WHERE rn <= 40 ORDER BY product_id, rn`,
    )
    .bind(JSON.stringify(rest), opts.channel, opts.customerGroupId ?? null, at, opts.customerId ?? null)
    .all<Row>();
  for (const r of results)
    if (!out.has(r.product_id) && listAppliesAt(r, at))
      out.set(r.product_id, { unitPrice: r.unit_price, priceListId: r.price_list_id, priceListName: r.name, priceId: r.id, kind: r.kind });
  return out;
}

export type CostSuggestion = NonNullable<Awaited<ReturnType<typeof suggestFromCost>>>;

/** Bản theo lô của suggestFromCost (2 lệnh D1 cho cả danh sách). Hàng chưa từng nhập (giá nhập > 0) không có trong Map. */
export async function suggestFromCostMany(db: D1Database, productIds: number[]): Promise<Map<number, CostSuggestion>> {
  const out = new Map<number, CostSuggestion>();
  const ids = [...new Set(productIds)];
  if (!ids.length) return out;
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT l.product_id, l.unit_cost, l.lot_code, l.received_at, s.name AS supplier_name,
                ROW_NUMBER() OVER (PARTITION BY l.product_id ORDER BY l.received_at DESC, l.id DESC) AS rn
           FROM lots l LEFT JOIN suppliers s ON s.id = l.supplier_id
          WHERE l.product_id IN (SELECT value FROM json_each(?)) AND l.unit_cost > 0
       ) WHERE rn = 1`,
    )
    .bind(JSON.stringify(ids))
    .all<{ product_id: number; unit_cost: number; lot_code: string | null; received_at: string; supplier_name: string | null }>();
  if (!results.length) return out;
  const marginBp = await getSettingInt(db, "b2b.suggest_margin_bp", 1500);
  for (const lot of results)
    out.set(lot.product_id, {
      lastCost: lot.unit_cost,
      marginBp,
      suggested: roundUpThousand((lot.unit_cost * (10000 + marginBp)) / 10000),
      lot: { code: lot.lot_code, receivedAt: lot.received_at },
      supplier: lot.supplier_name,
    });
  return out;
}
