/**
 * Thiết kế giỏ quà: tính giá vốn 1 giỏ, giá bán đề xuất (làm tròn LÊN), biên thực, tồn tối đa / hạn dùng.
 * Mọi số là số nguyên: tiền VND, số lượng milli của đơn vị chính. Không bao giờ trả giá vốn cho người không có prices.view_cost —
 * việc che nằm ở route; file này chỉ tính.
 */
import { AppError } from "../lib/errors";
import { currentAvgCost, resolvePrice } from "./pricing";
import { getSettingInt } from "./settings";
import { LOT_NOT_LOCKED_SQL } from "./stock";

export type PricingMode = "margin" | "markup" | "manual";
export const ROUND_STEPS = [1000, 10000, 50000] as const;
export const EXPIRY_WARN_DAYS = 7;

export interface PricingConfig {
  mode: PricingMode;
  marginBp: number; // biên lãi trên giá bán (bp)
  markupMilli: number; // hệ số ×1000
  roundTo: number;
  manualPrice: number | null;
}

export const ceilTo = (v: number, step: number) => (step > 1 ? Math.ceil(v / step) * step : Math.ceil(v));

/**
 * Giá đề xuất từ giá vốn 1 giỏ.
 *  - margin: giá = vốn / (1 − biên) ; markup: giá = vốn × hệ số ; manual: giá nhập tay (không làm tròn).
 *  - Hai chế độ tính ra đều làm tròn LÊN theo `roundTo`. `raw` là giá tính ra (đã làm tròn lên tới đồng) trước khi làm tròn bậc.
 */
export function suggestPrice(cost: number, cfg: PricingConfig) {
  let raw: number;
  let price: number;
  if (cfg.mode === "manual") {
    raw = price = cfg.manualPrice ?? 0;
  } else {
    if (cfg.mode === "margin") {
      if (cfg.marginBp < 0 || cfg.marginBp >= 10000) throw new AppError(422, "validation_error", "Biên lãi phải từ 0% đến dưới 100%");
      raw = Math.ceil((cost * 10000) / (10000 - cfg.marginBp));
    } else {
      raw = Math.ceil((cost * cfg.markupMilli) / 1000);
    }
    price = ceilTo(raw, cfg.roundTo);
  }
  const profit = price - cost;
  const realMarginBp = price > 0 ? Math.round((profit * 10000) / price) : null;
  const markupMilli = cost > 0 ? Math.round((price * 1000) / cost) : null;
  return { raw, price, profit, realMarginBp, markupMilli };
}

/** Biên thực (bp) của một mức giá bán so với giá vốn. */
export const marginBpOf = (price: number, cost: number) => (price > 0 ? Math.round(((price - cost) * 10000) / price) : null);

export async function giftGroup(db: D1Database): Promise<{ id: number; name: string } | null> {
  return (await db.prepare(`SELECT id, name FROM product_groups WHERE name LIKE '%giỏ quà%' ORDER BY id LIMIT 1`).first<{ id: number; name: string }>()) ?? null;
}

export async function giftDefaults(db: D1Database) {
  const [marginBp, roundTo, minBp] = await Promise.all([
    getSettingInt(db, "gift.target_margin_bp", 3500),
    getSettingInt(db, "gift.round_to", 50000),
    getSettingInt(db, "gift.min_margin_alert_bp", 3000),
  ]);
  return { marginBp, roundTo: (ROUND_STEPS as readonly number[]).includes(roundTo) ? roundTo : 50000, minMarginBp: minBp };
}

export interface DesignRow {
  product_id: number;
  template_id: number | null;
  size_label: string;
  sort: number;
  pricing_mode: PricingMode;
  margin_bp: number | null;
  markup_milli: number | null;
  round_to: number | null;
  manual_price: number | null;
  min_margin_bp: number | null;
  version: number;
}

export const getDesign = (db: D1Database, productId: number) =>
  db.prepare(`SELECT * FROM gift_designs WHERE product_id = ?`).bind(productId).first<DesignRow>();

export async function pricingConfigOf(db: D1Database, d: DesignRow | null): Promise<PricingConfig & { minMarginBp: number | null; effectiveMinMarginBp: number }> {
  const def = await giftDefaults(db);
  return {
    mode: d?.pricing_mode ?? "margin",
    marginBp: d?.margin_bp ?? def.marginBp,
    markupMilli: d?.markup_milli ?? 1600,
    roundTo: d?.round_to ?? def.roundTo,
    manualPrice: d?.manual_price ?? null,
    minMarginBp: d?.min_margin_bp ?? null,
    effectiveMinMarginBp: d?.min_margin_bp ?? def.minMarginBp,
  };
}

export interface ComponentInfo {
  productId: number;
  name: string;
  sku: string;
  baseUnit: string;
  groupId: number | null;
  qtyMilli: number;
  kind: "fruit" | "packaging";
}

/** Thành phần của giỏ, kèm phân loại (nhóm có cờ bao bì hoặc tên nhóm chứa "bao bì"/"trang trí" → packaging). */
export async function componentList(db: D1Database, bundleProductId: number): Promise<ComponentInfo[]> {
  const { results } = await db
    .prepare(
      `SELECT bc.component_product_id AS productId, bc.qty_milli AS qtyMilli, p.name, p.sku, p.base_unit AS baseUnit, p.group_id AS groupId,
              CASE WHEN g.is_packaging = 1 OR lower(COALESCE(g.name,'')) LIKE '%bao bì%' OR lower(COALESCE(g.name,'')) LIKE '%trang trí%' THEN 'packaging' ELSE 'fruit' END AS kind
         FROM bundle_components bc JOIN products p ON p.id = bc.component_product_id LEFT JOIN product_groups g ON g.id = p.group_id
        WHERE bc.bundle_product_id = ? ORDER BY kind, p.name, bc.component_product_id`,
    )
    .bind(bundleProductId)
    .all<ComponentInfo>();
  return results;
}

/** Giá vốn tham chiếu 1 đơn vị chính: bình quân các lô bán được còn tồn; hết hàng thì lấy giá lô nhập gần nhất. null = chưa từng có giá vốn. */
export async function referenceCost(db: D1Database, productId: number): Promise<number | null> {
  const avg = await currentAvgCost(db, productId);
  if (avg != null) return avg;
  const last = await db.prepare(`SELECT unit_cost FROM lots WHERE product_id = ? ORDER BY received_at DESC, id DESC LIMIT 1`).bind(productId).first<{ unit_cost: number }>();
  return last?.unit_cost ?? null;
}

/** Tồn khả dụng + hạn sớm nhất của lô FEFO sẽ bị lấy đầu tiên (cùng điều kiện với allocateFefo). */
export async function componentStock(db: D1Database, productId: number, storeId: number, at = new Date().toISOString()) {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(l.qty_on_hand_milli - l.qty_reserved_milli), 0) AS q, MIN(l.expires_at) AS e
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND loc.store_id = ? AND loc.sellable = 1 AND l.status = 'active'
          AND (l.expires_at IS NULL OR l.expires_at > ?) AND l.is_deficit = 0 AND l.qty_on_hand_milli - l.qty_reserved_milli > 0 AND ${LOT_NOT_LOCKED_SQL}`,
    )
    .bind(productId, storeId, at)
    .first<{ q: number; e: string | null }>();
  return { availableMilli: r?.q ?? 0, earliestExpiresAt: r?.e ?? null };
}

export async function extraCostList(db: D1Database, bundleProductId: number) {
  return (await db.prepare(`SELECT id, name, amount FROM gift_extra_costs WHERE bundle_product_id = ? ORDER BY sort, id`).bind(bundleProductId).all<{ id: number; name: string; amount: number }>()).results;
}

export async function extraCostTotal(db: D1Database, bundleProductId: number) {
  return (await db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM gift_extra_costs WHERE bundle_product_id = ?`).bind(bundleProductId).first<{ t: number }>())?.t ?? 0;
}

export interface CostBreakdown {
  fruit: number;
  packaging: number;
  extra: number;
  total: number;
  incomplete: boolean; // có thành phần chưa từng có giá vốn → tổng thấp hơn thực tế
  lines: Map<number, { unitCost: number | null; lineCost: number }>;
}

/** Giá vốn 1 giỏ = Σ giá vốn bình quân hiện tại × số lượng thành phần + chi phí khác. */
export async function costBreakdown(db: D1Database, comps: ComponentInfo[], extra: number): Promise<CostBreakdown> {
  const lines = new Map<number, { unitCost: number | null; lineCost: number }>();
  let fruit = 0;
  let packaging = 0;
  let incomplete = false;
  for (const c of comps) {
    const unitCost = await referenceCost(db, c.productId);
    const lineCost = unitCost == null ? 0 : Math.round((unitCost * c.qtyMilli) / 1000);
    if (unitCost == null) incomplete = true;
    lines.set(c.productId, { unitCost, lineCost });
    if (c.kind === "packaging") packaging += lineCost;
    else fruit += lineCost;
  }
  return { fruit, packaging, extra, total: fruit + packaging + extra, incomplete, lines };
}

/** Giá bán lẻ (POS) hiện hành của sản phẩm; null nếu chưa có giá. */
export const retailPriceOf = (db: D1Database, productId: number) => resolvePrice(db, productId, { channel: "pos" }).then((r) => r.unitPrice, () => null);

/** Bảng giá nền dùng để ghi giá giỏ quà: bảng base đang dùng, ưu tiên kênh pos/all, ưu tiên cao nhất. */
export async function basePriceList(db: D1Database): Promise<number | null> {
  const r = await db.prepare(`SELECT id FROM price_lists WHERE kind = 'base' AND active = 1 AND channel IN ('pos','all') ORDER BY priority DESC, id LIMIT 1`).first<{ id: number }>();
  return r?.id ?? null;
}
