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
  /** kênh của bảng giá ('all' = áp mọi kênh) — để biết giá có phải "Giá chung" không */
  channel?: string;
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
  type Row = { id: number; unit_price: number; price_list_id: number; kind: string; channel: string; name: string; valid_from: string | null; valid_to: string | null; schedule_json: string | null };
  if (opts.priceListId) {
    const m = await db
      .prepare(
        `SELECT p.id, p.unit_price, p.price_list_id, pl.kind, pl.channel, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json
           FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
          WHERE p.product_id = ?1 AND p.price_list_id = ?2 AND p.status = 'active' AND pl.active = 1 AND pl.channel IN (?3, 'all')
            AND p.effective_from <= ?4 AND (p.effective_to IS NULL OR p.effective_to > ?4)
          ORDER BY p.effective_from DESC, p.id DESC LIMIT 1`,
      )
      .bind(productId, opts.priceListId, opts.channel, at)
      .first<Row>();
    if (m && listAppliesAt(m, at)) return { unitPrice: m.unit_price, priceListId: m.price_list_id, priceListName: m.name, priceId: m.id, kind: m.kind, channel: m.channel, manual: true };
  }
  const { results } = await db
    .prepare(
      `SELECT p.id, p.unit_price, p.price_list_id, pl.kind, pl.channel, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json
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
  return { unitPrice: row.unit_price, priceListId: row.price_list_id, priceListName: row.name, priceId: row.id, kind: row.kind, channel: row.channel };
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

/** Ngữ cảnh gợi ý giá: khách (giá bán lần trước) và nhóm khách (% lãi riêng). Không gửi = chỉ gợi ý từ giá nhập, mức lãi chung. */
export type SuggestCtx = { customerId?: number | null; customerGroupId?: number | null };

/**
 * Gợi ý giá cho hàng chưa có bảng giá (góp ý khách 9/12/2026), theo thứ tự:
 * 1. `basis: "last"` — giá bán lần gần nhất cho ĐÚNG khách đó, đúng mặt hàng đó (đơn bán đã chốt, giá > 0; giá theo đơn vị chính).
 * 2. `basis: "cost"` — giá nhập gần nhất (lots.unit_cost của lô mới nhất) × (1 + % lãi), làm tròn lên nghìn.
 *    % lãi = customer_groups.suggest_margin_bp của nhóm khách; nhóm để trống / khách chưa có nhóm → b2b.suggest_margin_bp.
 * Hàng chưa từng bán cho khách và chưa từng nhập (giá nhập > 0) không có trong Map. Chỉ là gợi ý, không ghi bảng giá.
 * Tối đa 4 lệnh D1 cho cả danh sách.
 */
export async function suggestFromCostMany(db: D1Database, productIds: number[], ctx: SuggestCtx = {}): Promise<Map<number, CostSuggestion>> {
  const out = new Map<number, CostSuggestion>();
  const ids = [...new Set(productIds.filter((x) => Number.isInteger(x) && x > 0))];
  if (!ids.length) return out;
  if (ctx.customerId) {
    const { results } = await db
      .prepare(
        `SELECT * FROM (
           SELECT ol.product_id, ol.unit_price, substr(o.created_at, 1, 10) AS day,
                  ROW_NUMBER() OVER (PARTITION BY ol.product_id ORDER BY o.created_at DESC, o.id DESC, ol.id DESC) AS rn
             FROM order_lines ol JOIN orders o ON o.id = ol.order_id
            WHERE o.customer_id = ?1 AND o.kind = 'sale' AND o.status NOT IN ('draft','cancelled') AND ol.unit_price > 0
              AND ol.product_id IN (SELECT value FROM json_each(?2))
         ) WHERE rn = 1`,
      )
      .bind(ctx.customerId, JSON.stringify(ids))
      .all<{ product_id: number; unit_price: number; day: string }>();
    for (const r of results) out.set(r.product_id, { basis: "last", suggested: r.unit_price, lastPrice: r.unit_price, lastDate: r.day });
  }
  const rest = ids.filter((x) => !out.has(x));
  if (!rest.length) return out;
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT l.product_id, l.unit_cost, l.lot_code, l.received_at, s.name AS supplier_name,
                ROW_NUMBER() OVER (PARTITION BY l.product_id ORDER BY l.received_at DESC, l.id DESC) AS rn
           FROM lots l LEFT JOIN suppliers s ON s.id = l.supplier_id
          WHERE l.product_id IN (SELECT value FROM json_each(?)) AND l.unit_cost > 0
       ) WHERE rn = 1`,
    )
    .bind(JSON.stringify(rest))
    .all<{ product_id: number; unit_cost: number; lot_code: string | null; received_at: string; supplier_name: string | null }>();
  if (!results.length) return out;
  const m = await suggestMargin(db, ctx);
  for (const lot of results)
    out.set(lot.product_id, {
      basis: "cost",
      lastCost: lot.unit_cost,
      marginBp: m.marginBp,
      marginFrom: m.from,
      ...(m.groupName ? { groupName: m.groupName } : {}),
      suggested: roundUpThousand((lot.unit_cost * (10000 + m.marginBp)) / 10000),
      lot: { code: lot.lot_code, receivedAt: lot.received_at },
      supplier: lot.supplier_name,
    });
  return out;
}

/** % lãi gợi ý: của nhóm khách (nếu nhóm có đặt) → mức chung trong Cài đặt. Nhóm lấy theo hồ sơ khách khi không gửi. */
export async function suggestMargin(db: D1Database, ctx: SuggestCtx = {}): Promise<{ marginBp: number; from: "group" | "default"; groupName?: string }> {
  // một lệnh D1: nhóm (theo tham số, hoặc theo hồ sơ khách) + mức chung
  const r = await db
    .prepare(
      `SELECT g.name, g.suggest_margin_bp AS bp, (SELECT value FROM settings WHERE key = 'b2b.suggest_margin_bp') AS def
         FROM (SELECT COALESCE(?1, (SELECT customer_group_id FROM customers WHERE id = ?2)) AS gid) x
         LEFT JOIN customer_groups g ON g.id = x.gid`,
    )
    .bind(ctx.customerGroupId ?? null, ctx.customerId ?? null)
    .first<{ name: string | null; bp: number | null; def: string | null }>();
  if (r?.bp != null) return { marginBp: r.bp, from: "group", groupName: r.name ?? undefined };
  const n = r?.def != null ? Number(r.def) : NaN;
  return { marginBp: Number.isFinite(n) ? n : 1500, from: "default" };
}

/** Bản một mặt hàng của suggestFromCostMany. */
export async function suggestFromCost(db: D1Database, productId: number, ctx: SuggestCtx = {}) {
  return (await suggestFromCostMany(db, [productId], ctx)).get(productId) ?? null;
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
  opts: { productIds: number[]; channel: Channel; channels?: Channel[]; customerGroupId?: number | null; customerId?: number | null; at?: string; priceListId?: number | null },
): Promise<Map<number, ResolvedPrice>> {
  const out = new Map<number, ResolvedPrice>();
  const ids = [...new Set(opts.productIds.filter((x) => Number.isInteger(x) && x > 0))];
  if (!ids.length) return out;
  const at = opts.at ?? new Date().toISOString();
  const chanList = [...new Set([...(opts.channels ?? [opts.channel]), "all"])];
  const chanSql = `pl.channel IN (${chanList.map(() => "?").join(",")})`;
  type Row = { product_id: number; id: number; unit_price: number; price_list_id: number; kind: string; channel: string; name: string; valid_from: string | null; valid_to: string | null; schedule_json: string | null };
  if (opts.priceListId) {
    const { results } = await db
      .prepare(
        `SELECT * FROM (
           SELECT p.product_id, p.id, p.unit_price, p.price_list_id, pl.kind, pl.channel, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                  ROW_NUMBER() OVER (PARTITION BY p.product_id ORDER BY p.effective_from DESC, p.id DESC) AS rn
             FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
            WHERE p.product_id IN (SELECT value FROM json_each(?)) AND p.price_list_id = ? AND p.status = 'active' AND pl.active = 1 AND ${chanSql}
              AND p.effective_from <= ? AND (p.effective_to IS NULL OR p.effective_to > ?)
         ) WHERE rn = 1`,
      )
      .bind(JSON.stringify(ids), opts.priceListId, ...chanList, at, at)
      .all<Row>();
    for (const m of results)
      if (listAppliesAt(m, at)) out.set(m.product_id, { unitPrice: m.unit_price, priceListId: m.price_list_id, priceListName: m.name, priceId: m.id, kind: m.kind, channel: m.channel, manual: true });
  }
  const rest = ids.filter((x) => !out.has(x));
  if (!rest.length) return out;
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT p.product_id, p.id, p.unit_price, p.price_list_id, pl.kind, pl.channel, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                ROW_NUMBER() OVER (PARTITION BY p.product_id ORDER BY pl.priority DESC, p.effective_from DESC, p.id DESC) AS rn
           FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
          WHERE p.product_id IN (SELECT value FROM json_each(?)) AND p.status = 'active' AND pl.active = 1
            AND (${chanSql} OR (pl.kind = 'customer' AND pl.customer_id = ?))
            AND (pl.customer_group_id IS NULL OR pl.customer_group_id = ?)
            AND (pl.customer_id IS NULL OR pl.customer_id = ?)
            AND p.effective_from <= ? AND (p.effective_to IS NULL OR p.effective_to > ?)
       ) WHERE rn <= 40 ORDER BY product_id, rn`,
    )
    .bind(JSON.stringify(rest), ...chanList, opts.customerId ?? null, opts.customerGroupId ?? null, opts.customerId ?? null, at, at)
    .all<Row>();
  for (const r of results)
    if (!out.has(r.product_id) && listAppliesAt(r, at))
      out.set(r.product_id, { unitPrice: r.unit_price, priceListId: r.price_list_id, priceListName: r.name, priceId: r.id, kind: r.kind, channel: r.channel });
  return out;
}

/** Một gợi ý giá. `basis: "last"` không suy ra được giá vốn; `basis: "cost"` thì có (lastCost, marginBp) — chỉ trả cho người có prices.view_cost. */
export type CostSuggestion = {
  basis: "last" | "cost";
  suggested: number;
  lastPrice?: number; lastDate?: string;
  lastCost?: number; marginBp?: number; marginFrom?: "group" | "default"; groupName?: string;
  lot?: { code: string | null; receivedAt: string }; supplier?: string | null;
};

/** "Giá chung": bảng giá cơ bản áp MỌI kênh (giá bán lẻ niêm yết). Với đơn sỉ, giá gợi ý đứng trước giá này. */
export const isGeneralPrice = (r: ResolvedPrice) => !r.manual && r.kind === "base" && r.channel === "all";

/**
 * Giá đơn sỉ cho nhiều mặt hàng (góp ý khách 9/12/2026). Thứ tự:
 * 1. bảng giá dành cho khách / nhóm khách / kênh sỉ (sếp đã duyệt) — hoặc bảng chọn tay;
 * 2. giá gợi ý: giá bán lần trước cho đúng khách → giá nhập gần nhất × (1 + % lãi của nhóm khách / mức chung);
 * 3. "Giá chung" (bảng cơ bản áp mọi kênh).
 * Mỗi mặt hàng nằm ở ĐÚNG một trong hai Map: `prices` (1 hoặc 3) hoặc `sugs` (2). Không có ở đâu = chưa có giá.
 * `general`: giá chung của hàng đã bị giá gợi ý thay (chỉ để hiển thị / chọn lại).
 */
export async function b2bPricesFor(
  db: D1Database,
  opts: { productIds: number[]; customerGroupId?: number | null; customerId?: number | null; at?: string; priceListId?: number | null },
): Promise<{ prices: Map<number, ResolvedPrice>; sugs: Map<number, CostSuggestion>; general: Map<number, number> }> {
  const prices = await resolvePricesFor(db, { ...opts, channel: "b2b" });
  /** "Giá chung" của hàng đã được giá gợi ý thay — để màn hình vẫn cho chọn lại. */
  const general = new Map<number, number>();
  const ids = [...new Set(opts.productIds)];
  const before = (await getSettingInt(db, "b2b.suggest_before_general", 1)) === 1;
  const cand = ids.filter((id) => { const r = prices.get(id); return !r || (before && isGeneralPrice(r)); });
  const sugs = cand.length ? await suggestFromCostMany(db, cand, { customerId: opts.customerId, customerGroupId: opts.customerGroupId }) : new Map<number, CostSuggestion>();
  for (const id of sugs.keys()) { const r = prices.get(id); if (r) general.set(id, r.unitPrice); prices.delete(id); }
  return { prices, sugs, general };
}

/** Bản một mặt hàng của b2bPricesFor: đơn giá sỉ (đơn vị chính) hoặc ném no_price. */
export async function b2bUnitPrice(db: D1Database, productId: number, customer: { id: number; customer_group_id: number | null }): Promise<number> {
  const { prices, sugs } = await b2bPricesFor(db, { productIds: [productId], customerGroupId: customer.customer_group_id, customerId: customer.id });
  const v = prices.get(productId)?.unitPrice ?? sugs.get(productId)?.suggested;
  if (v == null) throw noPriceError(productId);
  return v;
}

/**
 * Giá bán gộp 1 luồng (13/12/2026):
 * - Khách sỉ / khách thuộc nhóm: áp bảng giá pos/b2b/all → giá gợi ý (lần trước → giá nhập × % lãi) → Giá chung.
 * - Khách lẻ (type='retail', không thuộc nhóm) hoặc không chọn khách: ưu tiên bảng giá riêng/Giá chung, chỉ dùng giá gợi ý khi mặt hàng chưa có bảng giá nào.
 */
export async function unifiedPricesFor(
  db: D1Database,
  opts: { productIds: number[]; customerGroupId?: number | null; customerId?: number | null; at?: string; priceListId?: number | null },
): Promise<{ prices: Map<number, ResolvedPrice>; sugs: Map<number, CostSuggestion>; general: Map<number, number> }> {
  let custType: string | null = null;
  let groupId = opts.customerGroupId ?? null;
  if (opts.customerId) {
    const cu = await db.prepare(`SELECT type, customer_group_id FROM customers WHERE id = ?`).bind(opts.customerId).first<{ type: string | null; customer_group_id: number | null }>();
    custType = cu?.type ?? null;
    if (groupId == null) groupId = cu?.customer_group_id ?? null;
  }
  const isB2b = custType === "b2b" || (custType === null && groupId != null);
  const channels: Channel[] = isB2b ? ["pos", "b2b"] : ["pos"];
  const prices = await resolvePricesFor(db, { ...opts, customerGroupId: groupId, channel: "pos", channels });
  const general = new Map<number, number>();
  const ids = [...new Set(opts.productIds)];
  const before = isB2b && (await getSettingInt(db, "b2b.suggest_before_general", 1)) === 1;
  const cand = ids.filter((id) => { const r = prices.get(id); return !r || (before && isGeneralPrice(r)); });
  const sugs = cand.length ? await suggestFromCostMany(db, cand, { customerId: opts.customerId, customerGroupId: groupId }) : new Map<number, CostSuggestion>();
  for (const id of sugs.keys()) { const r = prices.get(id); if (r) general.set(id, r.unitPrice); prices.delete(id); }
  return { prices, sugs, general };
}
