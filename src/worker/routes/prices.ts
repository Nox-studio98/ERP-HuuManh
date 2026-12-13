import { Hono, type Context } from "hono";
import { foldLike } from "../lib/fold";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { b2bPricesFor, noPriceError, resolvePrice, resolvePricesFor, suggestFromCostMany, unifiedPricesFor, type CostSuggestion } from "../services/pricing";
import { costMaps, currentPosPrices } from "../services/price-data";
import { guarded, parseBody } from "../services/http";
import { getSettingInt } from "../services/settings";
import { b2bVatContext, b2bVatLockBp, posVatLockBp } from "../services/customer-vat";
import { assertStmt } from "../services/guard";
import { forbidden } from "../lib/errors";
import { groupIdsWithChildren } from "../services/product-meta";
import { localDateTime, normSchedule, parseSchedule, scheduleSchema } from "../lib/price-schedule";

import { IN_J, jarr } from "../lib/sql-in";
export const priceRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

const listSel = `SELECT id, name, channel, customer_group_id AS customerGroupId, customer_id AS customerId, kind, priority, active, version,
  base_list_id AS baseListId, formula_pct_bp AS formulaPctBp, round_to AS roundTo, round_mode AS roundMode, auto_follow AS autoFollow, fill_missing AS fillMissing,
  valid_from AS validFrom, valid_to AS validTo, schedule_json AS scheduleJson, formula_base AS formulaBase, formula_unit AS formulaUnit, formula_vnd AS formulaVnd FROM price_lists`;
const listOut = (r: any) => {
  const { scheduleJson, ...rest } = r;
  return { ...rest, active: !!r.active, autoFollow: !!r.autoFollow, fillMissing: !!r.fillMissing, schedule: parseSchedule(scheduleJson) };
};

priceRoutes.get("/price-lists", requirePerm("prices.view_sell"), async (c) => {
  const { results } = await c.env.DB.prepare(`${listSel} ORDER BY priority DESC, id`).all<any>();
  return c.json({ items: results.map(listOut), nextCursor: null });
});

const listFields = {
  name: z.string().trim().min(1).max(100),
  channel: z.enum(["pos", "online", "b2b", "all"]),
  customerGroupId: z.number().int().positive().nullish(),
  customerId: z.number().int().positive().nullish(), // A-22: bảng giá riêng của một khách (kind='customer')
  kind: z.enum(["base", "group", "promo", "customer"]),
  priority: z.number().int().min(0).max(1000),
};
/** N10: công thức bảng giá con = bảng gốc ± %, làm tròn. Bỏ trống khi sửa = giữ nguyên. */
const formulaFields = {
  baseListId: z.number().int().positive().nullish(),
  formulaPctBp: z.number().int().min(-10000).max(100000).optional(),
  roundTo: z.number().int().min(0).max(1_000_000).optional(),
  roundMode: z.enum(["nearest", "up", "down"]).optional(),
  autoFollow: z.boolean().optional(),
  fillMissing: z.boolean().optional(),
  /** Thiết lập giá KiotViet: nền công thức (bảng khác / giá vốn / giá nhập cuối), cộng trừ ₫ hoặc %. */
  formulaBase: z.enum(["list", "cost", "last_cost"]).optional(),
  formulaUnit: z.enum(["pct", "vnd"]).optional(),
  formulaVnd: z.number().int().min(-1_000_000_000).max(1_000_000_000).optional(),
  /** Hiệu lực (giờ VN) và khung thời gian áp dụng. null = bỏ giới hạn. */
  validFrom: localDateTime.nullish(),
  validTo: localDateTime.nullish(),
  schedule: scheduleSchema.nullish(),
};

/** Chuẩn hoá phần mới của bảng giá: nền không phải bảng khác → bỏ bảng gốc + tự cập nhật; hiệu lực từ ≤ đến. */
function normPriceListExtra(b: { formulaBase?: string; baseListId?: number | null; autoFollow?: boolean; validFrom?: string | null; validTo?: string | null }) {
  if (b.validFrom && b.validTo && b.validFrom > b.validTo) throw new AppError(422, "validation_error", "Hiệu lực: ngày bắt đầu phải trước ngày kết thúc", { fields: { validTo: "Phải sau ngày bắt đầu" } });
  if (b.formulaBase && b.formulaBase !== "list") { b.baseListId = null; b.autoFollow = false; }
}

/** Giá theo công thức: base × (1 + pct) rồi làm tròn bội số roundTo (0 = làm tròn đồng). */
export function formulaPrice(base: number, pctBp: number, roundTo: number, mode: "nearest" | "up" | "down", vnd = 0) {
  const raw = (base * (10000 + pctBp)) / 10000 + vnd;
  if (!roundTo) return Math.max(0, Math.round(raw));
  const q = raw / roundTo;
  return Math.max(0, (mode === "up" ? Math.ceil(q - 1e-9) : mode === "down" ? Math.floor(q + 1e-9) : Math.round(q)) * roundTo);
}

/** Bảng gốc phải tồn tại, khác chính nó và không tạo vòng (A gốc của B gốc của A). */
async function checkBaseList(db: D1Database, id: number | null, baseListId: number | null | undefined, autoFollow: boolean | undefined) {
  if (!baseListId) {
    if (autoFollow) throw new AppError(422, "validation_error", "Tự cập nhật cần chọn bảng giá gốc", { fields: { baseListId: "Chọn bảng giá gốc" } });
    return;
  }
  if (id != null && baseListId === id) throw new AppError(422, "validation_error", "Bảng giá không thể lấy chính nó làm gốc", { fields: { baseListId: "Chọn bảng khác" } });
  let cur: number | null = baseListId;
  for (let i = 0; i < 10 && cur != null; i++) {
    const r: { id: number; base_list_id: number | null } | null = await db.prepare(`SELECT id, base_list_id FROM price_lists WHERE id = ?`).bind(cur).first();
    if (!r) throw new AppError(422, "invalid_price_list", "Bảng giá gốc không tồn tại", { fields: { baseListId: "Bảng giá gốc không tồn tại" } });
    if (id != null && r.base_list_id === id) throw new AppError(422, "price_list_cycle", "Bảng giá gốc đang lấy bảng này làm gốc (vòng lặp)", { fields: { baseListId: "Tạo vòng lặp" } });
    cur = r.base_list_id;
  }
}

/** A-22: bảng giá riêng (kind='customer') bắt buộc gắn một khách đang hoạt động; loại khác không được gắn khách. */
async function checkListCustomer(db: D1Database, kind: string, customerId: number | null | undefined) {
  if (kind === "customer") {
    if (!customerId) throw new AppError(422, "customer_required", "Bảng giá riêng phải chọn khách hàng");
    const cu = await db.prepare(`SELECT id FROM customers WHERE id = ? AND active = 1`).bind(customerId).first();
    if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng");
  } else if (customerId) {
    throw new AppError(422, "customer_not_allowed", "Chỉ bảng giá loại 'riêng theo khách' mới gắn khách hàng");
  }
}

priceRoutes.post("/price-lists", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ ...listFields, ...formulaFields }));
  if (b.formulaBase && b.formulaBase !== "list" && !can(c.get("user").role, "prices.view_cost")) throw forbidden("cost_forbidden", "Công thức theo giá vốn cần quyền xem giá vốn");
  normPriceListExtra(b);
  await checkListCustomer(db, b.kind, b.customerId);
  await checkBaseList(db, null, b.baseListId, b.autoFollow);
  const stmt = db
    .prepare(`INSERT INTO price_lists(name, channel, customer_group_id, customer_id, kind, priority, base_list_id, formula_pct_bp, round_to, round_mode, auto_follow, fill_missing, valid_from, valid_to, schedule_json, formula_base, formula_unit, formula_vnd) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(b.name, b.channel, b.customerGroupId ?? null, b.customerId ?? null, b.kind, b.priority, b.baseListId ?? null, b.formulaPctBp ?? 0, b.roundTo ?? 0, b.roundMode ?? "nearest", b.autoFollow ? 1 : 0, b.fillMissing ? 1 : 0,
      b.validFrom ?? null, b.validTo ?? null, normSchedule(b.schedule), b.formulaBase ?? "list", b.formulaUnit ?? "pct", b.formulaVnd ?? 0);
  const [res] = await guarded(() => db.batch([stmt, auditStmt(c, { action: "price_list.create", entity: "price_list", entityId: b.name, after: b })]));
  const row = await db.prepare(`${listSel} WHERE id = ?`).bind(res.meta.last_row_id).first<any>();
  return c.json(listOut(row), 201);
});

priceRoutes.put("/price-lists/:id", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) throw notFound("price_list_not_found", "Không tìm thấy bảng giá");
  // C-30: version bắt buộc (EC-38) — hai người sửa cùng lúc thì lần lưu sau nhận 409
  const b = await parseBody(c, z.object({ ...listFields, ...formulaFields, active: z.boolean(), version: z.number().int().positive() }));
  const cur = await db.prepare(`${listSel} WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("price_list_not_found", "Không tìm thấy bảng giá");
  if (cur.version !== b.version) throw conflict("version_conflict", "Bảng giá đã được người khác cập nhật, hãy tải lại", { currentVersion: cur.version });
  if (b.formulaBase && b.formulaBase !== "list" && !can(c.get("user").role, "prices.view_cost")) throw forbidden("cost_forbidden", "Công thức theo giá vốn cần quyền xem giá vốn");
  normPriceListExtra({ ...b, validFrom: b.validFrom === undefined ? cur.validFrom : b.validFrom, validTo: b.validTo === undefined ? cur.validTo : b.validTo });
  await checkListCustomer(db, b.kind, b.customerId);
  const formulaBase = b.formulaBase ?? cur.formulaBase;
  const baseListId = formulaBase !== "list" ? null : b.baseListId === undefined ? cur.baseListId : b.baseListId;
  const autoFollow = formulaBase !== "list" ? false : b.autoFollow ?? !!cur.autoFollow;
  const validFrom = b.validFrom === undefined ? cur.validFrom : b.validFrom;
  const validTo = b.validTo === undefined ? cur.validTo : b.validTo;
  const scheduleJson = b.schedule === undefined ? normSchedule(parseSchedule(cur.scheduleJson)) : normSchedule(b.schedule);
  await checkBaseList(db, id, baseListId, autoFollow);
  if (cur.kind === "base" && cur.active && (!b.active || b.kind !== "base")) {
    const other = await db.prepare(`SELECT COUNT(*) n FROM price_lists WHERE kind='base' AND active=1 AND id<>?`).bind(id).first<{ n: number }>();
    if (!other?.n) throw conflict("last_base_price_list", "Phải còn ít nhất một bảng giá nền đang dùng");
  }
  const res = await guarded(() =>
    db.batch([
      assertStmt(db, "price_list.update", `SELECT version = ? FROM price_lists WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE price_lists SET name=?, channel=?, customer_group_id=?, customer_id=?, kind=?, priority=?, active=?, base_list_id=?, formula_pct_bp=?, round_to=?, round_mode=?, auto_follow=?, fill_missing=?, valid_from=?, valid_to=?, schedule_json=?, formula_base=?, formula_unit=?, formula_vnd=?, version = version + 1 WHERE id=? AND version=?`)
        .bind(b.name, b.channel, b.customerGroupId ?? null, b.customerId ?? null, b.kind, b.priority, b.active ? 1 : 0, baseListId ?? null, b.formulaPctBp ?? cur.formulaPctBp, b.roundTo ?? cur.roundTo, b.roundMode ?? cur.roundMode, autoFollow ? 1 : 0, b.fillMissing === undefined ? (cur.fillMissing ? 1 : 0) : b.fillMissing ? 1 : 0, validFrom ?? null, validTo ?? null, scheduleJson, formulaBase, b.formulaUnit ?? cur.formulaUnit, b.formulaVnd ?? cur.formulaVnd, id, b.version),
      auditStmt(c, { action: "price_list.update", entity: "price_list", entityId: id, before: { ...cur, active: !!cur.active }, after: b }),
    ]),
  );
  void res;
  const row = await db.prepare(`${listSel} WHERE id = ?`).bind(id).first<any>();
  return c.json(listOut(row));
});

const priceSel = `SELECT p.id, p.price_list_id AS priceListId, pl.name AS priceListName, pl.kind, pl.priority, p.product_id AS productId,
                         pr.name AS productName, p.unit_price AS unitPrice, p.effective_from AS effectiveFrom, p.effective_to AS effectiveTo,
                         p.status, p.created_by AS createdBy, p.approved_by AS approvedBy, p.created_at AS createdAt, p.note
                    FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id JOIN products pr ON pr.id = p.product_id`;

priceRoutes.get("/prices", requirePerm("prices.view_sell"), async (c) => {
  const { priceListId, productId, status } = c.req.query();
  const now = new Date().toISOString();
  const where: string[] = [];
  const binds: unknown[] = [];
  if (status === "pending") where.push("p.status = 'pending'");
  else (where.push("p.status = 'active' AND p.effective_from <= ? AND (p.effective_to IS NULL OR p.effective_to > ?)"), binds.push(now, now));
  if (priceListId) (where.push("p.price_list_id = ?"), binds.push(Number(priceListId)));
  if (productId) (where.push("p.product_id = ?"), binds.push(Number(productId)));
  const { results } = await c.env.DB.prepare(`${priceSel} WHERE ${where.join(" AND ")} ORDER BY pr.name, pl.priority DESC LIMIT 500`).bind(...binds).all();
  return c.json({ items: results, nextCursor: null });
});

priceRoutes.get("/prices/history", requirePerm("prices.view_sell"), async (c) => {
  const db = c.env.DB;
  const productId = Number(c.req.query("productId"));
  if (!productId) throw new AppError(422, "validation_error", "Thiếu productId");
  const { results } = await db.prepare(`${priceSel} WHERE p.product_id = ? ORDER BY p.effective_from DESC, p.id DESC`).bind(productId).all();
  const out: any = { productId, sell: results };
  if (can(c.get("user").role, "prices.view_cost")) {
    const { results: buys } = await db
      .prepare(
        `SELECT l.id AS lotId, l.lot_code AS lotCode, l.received_at AS receivedAt, l.unit_cost AS unitCost, l.qty_in_milli AS qtyInMilli,
                s.id AS supplierId, s.name AS supplierName
           FROM lots l LEFT JOIN suppliers s ON s.id = l.supplier_id WHERE l.product_id = ? ORDER BY l.received_at DESC, l.id DESC`,
      )
      .bind(productId)
      .all();
    out.purchases = buys;
  }
  return c.json(out);
});

/** Thuế suất GTGT hiệu lực của mặt hàng (bp, -1 = KCT): riêng của hàng, không có thì theo tham số mặc định. */
async function productVatBp(db: D1Database, productId: number) {
  const p = await db.prepare(`SELECT vat_rate_bp FROM products WHERE id = ?`).bind(productId).first<{ vat_rate_bp: number | null }>();
  return p?.vat_rate_bp ?? (await getSettingInt(db, "product.default_vat_bp", 500));
}

priceRoutes.get("/prices/quote", requirePerm("prices.view_sell"), async (c) => {
  const q = z
    .object({
      productId: z.coerce.number().int().positive(),
      channel: z.enum(["pos", "online", "b2b"]).default("pos"),
      customerGroupId: z.coerce.number().int().positive().optional(),
      customerId: z.coerce.number().int().positive().optional(), // bảng giá riêng theo khách (EC-13)
      priceListId: z.coerce.number().int().positive().optional(), // POS: người bán chọn tay bảng giá
    })
    .parse(c.req.query());
  const db = c.env.DB;
  const canCost = can(c.get("user").role, "prices.view_cost");
  if (q.channel === "b2b") {
    // đơn sỉ: bảng giá của khách / nhóm / kênh sỉ → giá gợi ý (lần trước → giá nhập × % lãi) → Giá chung
    // nhóm khách: theo hồ sơ khách khi không gửi (như quote-batch và lúc lưu đơn)
    let group = q.customerGroupId ?? null;
    if (group == null && q.customerId) group = (await db.prepare(`SELECT customer_group_id g FROM customers WHERE id = ?`).bind(q.customerId).first<{ g: number | null }>())?.g ?? null;
    const { prices, sugs, general } = await b2bPricesFor(db, { productIds: [q.productId], customerGroupId: group, customerId: q.customerId, priceListId: q.priceListId });
    const r = prices.get(q.productId), s = sugs.get(q.productId);
    // đơn sỉ: thuế khoá theo loại khách (12/12/2026); chưa chọn khách thì theo mặt hàng như trước
    const lock = q.customerId ? await b2bVatLockBp(db, q.customerId) : null;
    const vatRateBp = lock ?? (await productVatBp(db, q.productId));
    const vatLocked = lock != null;
    if (r) return c.json({ ...r, source: "price_list" as const, vatRateBp, vatLocked });
    if (!s) throw noPriceError(q.productId);
    return c.json({ unitPrice: s.suggested, priceListId: null, priceId: null, kind: "suggested", source: "suggested" as const, vatRateBp, vatLocked, ...sugView(s, canCost, general.get(q.productId)) });
  }
  const r = await resolvePrice(db, q.productId, { channel: q.channel, customerGroupId: q.customerGroupId, customerId: q.customerId, priceListId: q.priceListId });
  return c.json({ ...r, source: "price_list" as const, vatRateBp: await productVatBp(db, q.productId) });
});

/**
 * Phần gợi ý của phản hồi báo giá. Gợi ý "lần trước" (giá đã bán cho khách) ai xem giá bán cũng thấy;
 * A11-02: biên lãi + giá nhập + lô + NCC cho phép suy ra giá nhập → chỉ khi có prices.view_cost.
 */
function sugView(s: CostSuggestion, canCost: boolean, generalPrice?: number) {
  return {
    suggested: s.suggested, basis: s.basis, ...(generalPrice != null ? { generalPrice } : {}),
    ...(s.basis === "last" ? { lastPrice: s.lastPrice, lastDate: s.lastDate } : {}),
    ...(s.basis === "cost" && canCost ? { marginBp: s.marginBp, marginFrom: s.marginFrom, groupName: s.groupName ?? null, lastCost: s.lastCost, lot: s.lot, supplier: s.supplier } : {}),
  };
}

/**
 * Báo giá nhiều mặt hàng một lượt (màn tạo đơn sỉ: thêm nhiều hàng, sao chép đơn, từ báo giá, đơn lặp). Mỗi mặt hàng cùng dạng với
 * GET /prices/quote; hàng không có giá (và không có gợi ý) → null. Số lệnh D1 cố định (resolvePricesFor + suggestFromCostMany).
 */
priceRoutes.post("/prices/quote-batch", requirePerm("prices.view_sell"), async (c) => {
  const b = await parseBody(c, z.object({
    productIds: z.array(z.number().int().positive()).min(1).max(500),
    channel: z.enum(["pos", "online", "b2b"]).default("b2b"),
    customerGroupId: z.number().int().positive().optional(),
    customerId: z.number().int().positive().optional(),
    priceListId: z.number().int().positive().optional(),
    // dòng gợi ý dưới ô giá (sửa giá tay): giá bán lần trước cho khách; giá gợi ý từ giá nhập chỉ trả cho người có prices.view_cost
    hints: z.boolean().optional(),
    // bán hàng 1 luồng (13/12/2026): áp bảng giá pos+b2b + giá gợi ý theo khách ngay trên channel='pos'
    unified: z.boolean().optional(),
  }));
  const db = c.env.DB;
  const canCost = can(c.get("user").role, "prices.view_cost");
  const ids = [...new Set(b.productIds)];
  // nhóm khách: lấy theo hồ sơ khách khi không gửi (giống lúc lưu đơn)
  let group = b.customerGroupId ?? null;
  if (group == null && b.customerId) group = (await db.prepare(`SELECT customer_group_id g FROM customers WHERE id = ?`).bind(b.customerId).first<{ g: number | null }>())?.g ?? null;
  const hints = b.hints ? await priceHints(db, ids, b.customerId ?? null, group, canCost) : undefined;
  const isUnified = b.channel === "pos" && !!b.unified;
  const { prices, sugs, general } = b.channel === "b2b"
    ? await b2bPricesFor(db, { productIds: ids, customerGroupId: group, customerId: b.customerId, priceListId: b.priceListId })
    : isUnified
      ? await unifiedPricesFor(db, { productIds: ids, customerGroupId: group, customerId: b.customerId, priceListId: b.priceListId })
      : { prices: await resolvePricesFor(db, { productIds: ids, channel: b.channel, customerGroupId: group, customerId: b.customerId, priceListId: b.priceListId }), sugs: new Map<number, CostSuggestion>(), general: new Map<number, number>() };
  const { results: vats } = await db.prepare(`SELECT id, vat_rate_bp FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all<{ id: number; vat_rate_bp: number | null }>();
  // đơn sỉ có khách: thuế cả đơn khoá theo loại khách (12/12/2026); bán hàng gộp 1 luồng: dùng posVatLockBp
  let lockVat: number | null;
  let defaultVat: number;
  if (isUnified) {
    lockVat = await posVatLockBp(db, b.customerId);
    defaultVat = lockVat ?? 0;
  } else {
    const vc = await b2bVatContext(db, b.channel === "b2b" ? b.customerId : null);
    lockVat = vc.lockBp;
    defaultVat = lockVat ?? vc.defaultVatBp;
  }
  const vat = new Map(vats.map((v) => [v.id, lockVat ?? (isUnified ? 0 : v.vat_rate_bp ?? defaultVat)]));
  const items: Record<string, unknown> = {};
  for (const id of ids) {
    const r = prices.get(id);
    const s = sugs.get(id);
    items[id] = r
      ? { ...r, source: "price_list" as const, vatRateBp: vat.get(id) ?? defaultVat, ...(b.channel === "b2b" || isUnified ? { vatLocked: lockVat != null } : {}) }
      : s
        ? { unitPrice: s.suggested, priceListId: null, priceId: null, kind: "suggested", source: "suggested" as const, vatRateBp: vat.get(id) ?? defaultVat, vatLocked: lockVat != null, ...sugView(s, canCost, general.get(id)) }
        : null;
  }
  return c.json({ items, defaultVatBp: defaultVat, vatLocked: lockVat != null, ...(hints ? { hints } : {}) });
});

/**
 * Gợi ý cho người sửa giá tay: giá bán lần trước cho khách (mọi kênh, đơn đã bán) và giá gợi ý từ giá nhập
 * (giá nhập gần nhất × (1 + b2b.suggest_margin_bp), làm tròn lên nghìn). Giá gợi ý suy ra được giá vốn → chỉ khi canCost.
 * Giá theo đơn vị chính. Hai lệnh D1 cho cả danh sách.
 */
async function priceHints(db: D1Database, ids: number[], customerId: number | null, groupId: number | null, canCost: boolean) {
  const out: Record<string, { lastPrice?: number; lastDate?: string; costSuggested?: number }> = {};
  if (customerId) {
    const { results } = await db
      .prepare(
        `SELECT * FROM (
           SELECT ol.product_id, ol.unit_price, substr(o.created_at, 1, 10) AS day,
                  ROW_NUMBER() OVER (PARTITION BY ol.product_id ORDER BY o.id DESC, ol.id) AS rn
             FROM order_lines ol JOIN orders o ON o.id = ol.order_id
            WHERE o.customer_id = ? AND o.kind = 'sale' AND o.status NOT IN ('draft','cancelled') AND ol.product_id ${IN_J}
         ) WHERE rn = 1`,
      )
      .bind(customerId, jarr(ids))
      .all<{ product_id: number; unit_price: number; day: string }>();
    for (const r of results) out[r.product_id] = { lastPrice: r.unit_price, lastDate: r.day };
  }
  // giá gợi ý từ giá nhập theo % lãi của nhóm khách (không xét giá lần trước — đã có lastPrice ở trên)
  if (canCost) for (const [pid, s] of await suggestFromCostMany(db, ids, { customerGroupId: groupId })) out[pid] = { ...out[pid], costSuggested: s.suggested };
  return out;
}

priceRoutes.get("/prices/suggested", requirePerm("prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const groupId = Number(c.req.query("groupId")) || null;
  const { results } = await db
    .prepare(
      `SELECT p.id, p.sku, p.name, g.id AS groupId, g.target_margin_bp AS bp FROM products p
         LEFT JOIN product_groups g ON g.id = p.group_id
        WHERE p.active = 1 ${groupId ? "AND p.group_id = ?" : ""} ORDER BY p.name`,
    )
    .bind(...(groupId ? [groupId] : []))
    .all<any>();
  const items = [];
  const pids = results.map((p) => p.id);
  const { avg: avgMap } = await costMaps(db, pids);
  const posPrice = await currentPosPrices(db, pids);
  for (const p of results) {
    const avgCost = avgMap.get(p.id) ?? null;
    if (avgCost == null) continue;
    const bp = p.bp ?? 3000;
    items.push({
      productId: p.id, sku: p.sku, name: p.name, groupId: p.groupId, avgCost, targetMarginBp: bp,
      suggestedPrice: Math.round(avgCost * (1 + bp / 10000)),
      currentPrice: posPrice.get(p.id) ?? null,
    });
  }
  return c.json({ items, nextCursor: null });
});

// ---------------------------------------------------------------- cập nhật giá hàng loạt
const bulkBody = z.object({
  priceListId: z.number().int().positive(),
  effectiveFrom: z.string().optional(),
  items: z.array(z.object({ productId: z.number().int().positive(), unitPrice: z.number().int().min(0) })).min(1).max(500),
  note: z.string().trim().max(300).optional(),
  /** N11: người có quyền duyệt giá bỏ qua chặn biên tối thiểu (bắt buộc ghi lý do ở note, ≥ 3 ký tự). */
  overrideMargin: z.boolean().optional(),
});

priceRoutes.post("/prices/bulk", requirePerm("prices.write"), async (c) => {
  const body = await parseBody(c, bulkBody);
  // Bảng giá tự tính theo bảng gốc: khoá sửa tay (sửa công thức / bảng gốc để đổi giá)
  const lk = await c.env.DB.prepare(`SELECT name FROM price_lists WHERE id = ? AND auto_follow = 1 AND base_list_id IS NOT NULL`).bind(body.priceListId).first<{ name: string }>();
  if (lk) throw conflict("formula_locked", `Bảng giá "${lk.name}" tự cập nhật theo bảng giá gốc nên không sửa tay từng giá được. Tắt "Tự động cập nhật" trong bảng giá nếu muốn nhập giá riêng.`);
  const r = await applyBulkPrices(c, body);
  return c.json(r, r.status === "active" ? 201 : 202);
});

/** Dòng giá active hẹn hiệu lực từ `from` trở đi (của cùng bảng giá + sản phẩm) bị thay bằng giá mới: đóng thành khoảng rỗng, giữ lịch sử. */
function voidFutureStmt(db: D1Database, priceListId: number, productId: number, from: string, exceptId: number | null) {
  return db
    .prepare(`UPDATE prices SET effective_to = effective_from WHERE price_list_id = ? AND product_id = ? AND status = 'active' AND effective_from >= ? AND (effective_to IS NULL OR effective_to > effective_from) AND id <> ?`)
    .bind(priceListId, productId, from, exceptId ?? 0);
}

/**
 * Đổi giá hàng loạt theo quy tắc M3 (giữ lịch sử, thời điểm hiệu lực không lùi về quá khứ,
 * người thiếu prices.approve → giá pending + approval 'price.activate'). Dùng lại cho M7 (chấp nhận gợi ý giá).
 */
export async function applyBulkPrices(c: Ctx, b: z.infer<typeof bulkBody>, opts: { skipBlocked?: boolean; followDepth?: number } = {}) {
  const db = c.env.DB;
  const u = c.get("user");
  const now = new Date().toISOString();
  let from = now;
  if (b.effectiveFrom) {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(b.effectiveFrom) ? `${b.effectiveFrom}T00:00:00+07:00` : b.effectiveFrom;
    const t = Date.parse(iso);
    if (Number.isNaN(t)) throw new AppError(422, "validation_error", "effectiveFrom không hợp lệ");
    from = new Date(t).toISOString() > now ? new Date(t).toISOString() : now; // không ghi đè lịch sử quá khứ
  }
  const list = await db.prepare(`SELECT id, active FROM price_lists WHERE id = ?`).bind(b.priceListId).first<any>();
  // Bảng giá "Chưa áp dụng" vẫn được nhập giá trước khi bật (như KiotViet)
  if (!list) throw new AppError(422, "invalid_price_list", "Bảng giá không tồn tại");
  const ids = b.items.map((i) => i.productId);
  if (new Set(ids).size !== ids.length) throw new AppError(422, "validation_error", "Mặt hàng bị lặp trong danh sách");
  const found = await db.prepare(`SELECT id FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all<{ id: number }>();
  if (found.results.length !== ids.length) throw new AppError(422, "invalid_product", "Có mặt hàng không tồn tại");

  const autoApprove = can(u.role, "prices.approve");
  const belowCost: number[] = [];
  // N11: giá ≤ vốn hoặc thấp hơn vốn × (1 + biên tối thiểu) bị chặn (0 = tắt)
  const minBp = await getSettingInt(db, "prices.min_margin_bp", 0);
  const blocked: { productId: number; unitPrice: number; avgCost: number; minPrice: number }[] = [];
  let skippedBlocked: typeof blocked = [];
  const { avg: avgMap } = await costMaps(db, ids);
  for (const i of b.items) {
    const avg = avgMap.get(i.productId) ?? null;
    if (avg != null && i.unitPrice < avg) belowCost.push(i.productId);
    if (minBp > 0 && avg != null) {
      const minPrice = Math.ceil((avg * (10000 + minBp)) / 10000);
      if (i.unitPrice <= avg || i.unitPrice < minPrice) blocked.push({ productId: i.productId, unitPrice: i.unitPrice, avgCost: avg, minPrice });
    }
  }
  if (blocked.length) {
    const canOverride = b.overrideMargin && autoApprove && (b.note?.length ?? 0) >= 3;
    if (b.overrideMargin && !autoApprove) throw new AppError(403, "forbidden", "Chỉ người có quyền duyệt giá được bỏ qua biên tối thiểu");
    if (b.overrideMargin && autoApprove && !canOverride) throw new AppError(422, "validation_error", "Bỏ qua biên tối thiểu phải ghi lý do (ít nhất 3 ký tự)", { fields: { note: "Nhập lý do" } });
    if (!canOverride) {
      if (opts.skipBlocked) {
        skippedBlocked = blocked;
        const drop = new Set(blocked.map((x) => x.productId));
        b = { ...b, items: b.items.filter((i) => !drop.has(i.productId)) };
        if (!b.items.length) return { status: "active" as const, effectiveFrom: from, priceIds: [] as number[], belowCost: [] as number[], skipped: blocked };
      } else {
        throw new AppError(422, "below_min_margin", `Có ${blocked.length} mặt hàng có giá thấp hơn biên lãi tối thiểu ${minBp / 100}% so với giá vốn`, { minMarginBp: minBp, items: blocked });
      }
    }
  }

  const stmts: D1PreparedStatement[] = [];
  for (const i of b.items) {
    if (autoApprove) {
      stmts.push(
        // giữ lịch sử: chỉ đóng hiệu lực dòng cũ, không sửa giá
        db
          .prepare(`UPDATE prices SET effective_to = ? WHERE price_list_id = ? AND product_id = ? AND status = 'active' AND effective_to IS NULL AND effective_from < ?`)
          .bind(from, b.priceListId, i.productId, from),
        // A-23/B-24: dòng hẹn hiệu lực SAU thời điểm mới bị thay thế → đóng thành khoảng rỗng (effective_to = effective_from), không bao giờ đè lên giá mới
        voidFutureStmt(db, b.priceListId, i.productId, from, null),
        db
          .prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by, approved_by, note) VALUES (?,?,?,?,'active',?,?,?)`)
          .bind(b.priceListId, i.productId, i.unitPrice, from, u.id, u.id, b.note ?? null),
      );
    } else {
      stmts.push(
        db
          .prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by, note) VALUES (?,?,?,?,'pending',?,?)`)
          .bind(b.priceListId, i.productId, i.unitPrice, from, u.id, b.note ?? null),
        db
          .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('price.activate','price',CAST(last_insert_rowid() AS TEXT),?,?,?)`)
          .bind(JSON.stringify({ priceListId: b.priceListId, productId: i.productId, unitPrice: i.unitPrice, effectiveFrom: from, belowCost: belowCost.includes(i.productId) }), b.note ?? "Đổi giá bán", u.id),
      );
    }
  }
  stmts.push(auditStmt(c, { action: autoApprove ? "price.bulk_update" : "price.bulk_request", entity: "price_list", entityId: b.priceListId, after: { items: b.items, effectiveFrom: from, belowCost }, reason: b.note }));
  const res = await guarded(() => db.batch(stmts));
  const priceIds = res.filter((r, idx) => idx < stmts.length - 1 && r.meta.last_row_id && (autoApprove ? idx % 3 === 2 : idx % 2 === 0)).map((r) => r.meta.last_row_id as number);
  // N10: giá bảng gốc đã có hiệu lực → các bảng con bật "tự cập nhật" sinh dòng giá mới (cùng luồng duyệt)
  const followed = autoApprove ? await followBaseChange(c, b.priceListId, b.items.map((i) => i.productId), opts.followDepth ?? 0) : [];
  return { status: autoApprove ? ("active" as const) : ("pending_approval" as const), effectiveFrom: from, priceIds, belowCost, ...(followed.length ? { followed } : {}), ...(skippedBlocked.length ? { skipped: skippedBlocked } : {}) };
}

// ---------------------------------------------------------------- công thức / tự cập nhật (N10)
type ListRow = { id: number; base_list_id: number | null; formula_pct_bp: number; formula_vnd?: number; formula_unit?: string; round_to: number; round_mode: "nearest" | "up" | "down"; auto_follow: number; fill_missing: number; active: number };

/** Giá hiệu lực hiện tại của một bảng giá theo từng hàng (productId → unit_price). */
async function currentListPrices(db: D1Database, listId: number, productIds?: number[]) {
  const now = new Date().toISOString();
  const ph = productIds?.length ? `AND product_id ${IN_J}` : "";
  const { results } = await db
    .prepare(`SELECT product_id, unit_price FROM prices WHERE price_list_id = ? AND status = 'active' AND effective_from <= ? AND (effective_to IS NULL OR effective_to > ?) ${ph} ORDER BY effective_from, id`)
    .bind(listId, now, now, ...(productIds?.length ? [jarr(productIds)] : []))
    .all<{ product_id: number; unit_price: number }>();
  const m = new Map<number, number>();
  for (const r of results) m.set(r.product_id, r.unit_price);
  return m;
}

/** Tính giá bảng con từ bảng gốc: hàng đã có giá ở bảng con; fill_missing → thêm hàng chưa có. */
async function formulaItems(db: D1Database, list: ListRow, productIds?: number[]) {
  if (!list.base_list_id) throw new AppError(422, "no_base_list", "Bảng giá chưa có bảng giá gốc để tính công thức");
  const base = await currentListPrices(db, list.base_list_id, productIds);
  const own = await currentListPrices(db, list.id, productIds);
  const items: { productId: number; basePrice: number; unitPrice: number; current: number | null }[] = [];
  for (const [pid, bp] of base) {
    if (!own.has(pid) && !list.fill_missing && !productIds) continue;
    if (!own.has(pid) && !list.fill_missing && productIds && !productIds.includes(pid)) continue;
    items.push({ productId: pid, basePrice: bp, unitPrice: formulaPrice(bp, list.formula_unit === "vnd" ? 0 : list.formula_pct_bp, list.round_to, list.round_mode, list.formula_unit === "vnd" ? list.formula_vnd ?? 0 : 0), current: own.get(pid) ?? null });
  }
  return items;
}

/** Bảng gốc vừa đổi giá → áp công thức cho các bảng con bật tự cập nhật. Mỗi bảng con một batch riêng (có audit); hàng chạm biên tối thiểu bị bỏ qua. */
async function followBaseChange(c: Ctx, baseListId: number, productIds: number[], depth: number) {
  if (depth >= 3) return [];
  const db = c.env.DB;
  const { results: deps } = await db.prepare(`SELECT * FROM price_lists WHERE base_list_id = ? AND auto_follow = 1 AND active = 1`).bind(baseListId).all<ListRow>();
  const out: { priceListId: number; updated: number; skipped: number }[] = [];
  for (const dep of deps) {
    const items = (await formulaItems(db, dep, productIds)).filter((i) => i.current !== i.unitPrice && i.unitPrice > 0);
    if (!items.length) continue;
    const r = await applyBulkPrices(c, { priceListId: dep.id, items: items.map((i) => ({ productId: i.productId, unitPrice: i.unitPrice })), note: `Tự cập nhật theo bảng giá gốc #${baseListId}` }, { skipBlocked: true, followDepth: depth + 1 });
    const skipped = (r as any).skipped?.length ?? 0;
    out.push({ priceListId: dep.id, updated: items.length - skipped, skipped });
  }
  return out;
}

const previewBody = z.object({
  priceListId: z.number().int().positive().optional(),
  baseListId: z.number().int().positive().optional(),
  pctBp: z.number().int().min(-10000).max(100000).optional(),
  roundTo: z.number().int().min(0).max(1_000_000).optional(),
  roundMode: z.enum(["nearest", "up", "down"]).optional(),
  productIds: z.array(z.number().int().positive()).max(500).optional(),
  groupId: z.number().int().positive().optional(),
  includeMissing: z.boolean().optional(),
});

async function resolveProductScope(db: D1Database, b: { productIds?: number[]; groupId?: number }) {
  if (b.productIds?.length) return b.productIds;
  if (!b.groupId) return undefined;
  const gids = await groupIdsWithChildren(db, b.groupId);
  const { results } = await db.prepare(`SELECT id FROM products WHERE active = 1 AND merged_into IS NULL AND kind = 'goods' AND group_id ${IN_J}`).bind(jarr(gids)).all<{ id: number }>();
  return results.map((r) => r.id);
}

/** Xem trước giá theo công thức (không ghi): trả giá mới + cảnh báo chạm vốn / dưới biên tối thiểu (cần prices.view_cost mới thấy vốn). */
priceRoutes.post("/prices/formula-preview", requirePerm("prices.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, previewBody);
  const target = b.priceListId ? await db.prepare(`SELECT * FROM price_lists WHERE id = ?`).bind(b.priceListId).first<ListRow>() : null;
  if (b.priceListId && !target) throw notFound("price_list_not_found", "Không tìm thấy bảng giá");
  const list: ListRow = {
    id: target?.id ?? 0, base_list_id: b.baseListId ?? target?.base_list_id ?? null, formula_pct_bp: b.pctBp ?? target?.formula_pct_bp ?? 0,
    round_to: b.roundTo ?? target?.round_to ?? 0, round_mode: b.roundMode ?? target?.round_mode ?? "nearest",
    auto_follow: 0, fill_missing: (b.includeMissing ?? !!target?.fill_missing) ? 1 : 0, active: 1, formula_unit: b.pctBp != null ? "pct" : target?.formula_unit, formula_vnd: target?.formula_vnd,
  };
  const scope = await resolveProductScope(db, b);
  const items = await formulaItems(db, list, scope);
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const minBp = await getSettingInt(db, "prices.min_margin_bp", 0);
  const ids = items.map((i) => i.productId);
  const names = new Map<number, any>();
  if (ids.length) for (const r of (await db.prepare(`SELECT id, sku, name FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all<any>()).results) names.set(r.id, r);
  const rows = [];
  const avgMap = seeCost ? (await costMaps(db, ids)).avg : new Map<number, number>();
  for (const i of items) {
    const avg = seeCost ? avgMap.get(i.productId) ?? null : null;
    const warnings: string[] = [];
    if (avg != null) {
      if (i.unitPrice <= avg) warnings.push("at_or_below_cost");
      else if (minBp > 0 && i.unitPrice < Math.ceil((avg * (10000 + minBp)) / 10000)) warnings.push("below_min_margin");
    }
    rows.push({ productId: i.productId, sku: names.get(i.productId)?.sku, name: names.get(i.productId)?.name, basePrice: i.basePrice, currentPrice: i.current, unitPrice: i.unitPrice, ...(seeCost ? { avgCost: avg, marginBp: avg != null && i.unitPrice > 0 ? Math.round(((i.unitPrice - avg) / i.unitPrice) * 10000) : null } : {}), warnings });
  }
  return c.json({ baseListId: list.base_list_id, pctBp: list.formula_pct_bp, roundTo: list.round_to, roundMode: list.round_mode, minMarginBp: seeCost ? minBp : undefined, items: rows });
});

/** Áp công thức của bảng giá con (đi qua applyBulkPrices: lịch sử giá, duyệt, chặn biên tối thiểu). */
priceRoutes.post("/price-lists/:id/apply-formula", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await db.prepare(`SELECT * FROM price_lists WHERE id = ?`).bind(id).first<ListRow>();
  if (!list) throw notFound("price_list_not_found", "Không tìm thấy bảng giá");
  const b = await parseBody(c, z.object({ productIds: z.array(z.number().int().positive()).max(500).optional(), groupId: z.number().int().positive().optional(), effectiveFrom: z.string().optional(), note: z.string().trim().max(300).optional(), overrideMargin: z.boolean().optional() }).default({}));
  const scope = await resolveProductScope(db, b);
  const items = (await formulaItems(db, list, scope)).filter((i) => i.current !== i.unitPrice);
  if (!items.length) throw new AppError(422, "nothing_to_apply", "Không có giá nào thay đổi theo công thức");
  const r = await applyBulkPrices(c, { priceListId: id, items: items.slice(0, 500).map((i) => ({ productId: i.productId, unitPrice: i.unitPrice })), effectiveFrom: b.effectiveFrom, note: b.note ?? "Áp công thức bảng giá", overrideMargin: b.overrideMargin });
  return c.json({ ...r, applied: Math.min(items.length, 500) }, r.status === "active" ? 201 : 202);
});

/** Bảng so sánh giá nhiều bảng cạnh nhau + rà giá bán ≤ giá vốn / ≤ giá nhập cuối (N12: sửa vẫn đi qua /prices/bulk). */
priceRoutes.get("/prices/compare", requirePerm("prices.view_sell"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const listIds = [...new Set((c.req.query("lists") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 5);
  if (!listIds.length) throw new AppError(422, "validation_error", "Chọn ít nhất một bảng giá (tối đa 5)");
  const review = c.req.query("review");
  if (review && !["below_cost", "below_last_cost"].includes(review)) throw new AppError(422, "validation_error", "review không hợp lệ");
  const seeCost = can(u.role, "prices.view_cost");
  if (review && !seeCost) throw forbidden("cost_forbidden", "Rà theo giá vốn cần quyền xem giá vốn");
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 100) || 100, 1), 300);
  const cursor = Number(c.req.query("cursor") ?? 0) || 0;
  const q = c.req.query("q")?.trim();
  const where = ["p.active = 1", "p.merged_into IS NULL", "p.kind = 'goods'", "p.id > ?"];
  const binds: unknown[] = [cursor];
  const groupId = Number(c.req.query("groupId")) || null;
  if (groupId) { const gids = await groupIdsWithChildren(db, groupId); where.push(`p.group_id ${IN_J}`); binds.push(jarr(gids)); }
  if (q) { where.push(`(p.name_fold LIKE ? ESCAPE '\\' OR p.sku LIKE ?)`); binds.push(foldLike(q), `%${q}%`); }
  const lists = (await db.prepare(`SELECT id, name, kind FROM price_lists WHERE id ${IN_J} ORDER BY priority DESC, id`).bind(jarr(listIds)).all<any>()).results;
  const now = new Date().toISOString();
  const items: any[] = [];
  let last = cursor;
  let hasMore = false;
  const PAGE = 500; // mỗi vòng đọc 500 hàng bằng vài truy vấn tập hợp (không truy vấn theo từng hàng)
  for (let guard = 0; guard < 30 && items.length < limit && !hasMore; guard++) {
    const { results: prods } = await db.prepare(`SELECT p.id, p.sku, p.name, p.base_unit, g.name AS group_name FROM products p LEFT JOIN product_groups g ON g.id = p.group_id WHERE ${where.join(" AND ")} ORDER BY p.id LIMIT ${PAGE}`).bind(...binds).all<any>();
    if (!prods.length) break;
    const ids = prods.map((p) => p.id);
    const { results: pr } = await db
      .prepare(`SELECT price_list_id, product_id, unit_price FROM prices WHERE status = 'active' AND effective_from <= ? AND (effective_to IS NULL OR effective_to > ?) AND price_list_id ${IN_J} AND product_id ${IN_J} ORDER BY effective_from, id`)
      .bind(now, now, jarr(listIds), jarr(ids))
      .all<any>();
    const byProd = new Map<number, Record<number, number>>();
    for (const r of pr) (byProd.get(r.product_id) ?? byProd.set(r.product_id, {}).get(r.product_id)!)[r.price_list_id] = r.unit_price;
    const cm = seeCost ? await costMaps(db, ids) : null;
    for (const p of prods) {
      last = p.id;
      binds[0] = p.id;
      const prices = byProd.get(p.id) ?? {};
      const row: any = { productId: p.id, sku: p.sku, name: p.name, baseUnit: p.base_unit, groupName: p.group_name, prices };
      if (seeCost) {
        const avg = cm!.avg.get(p.id) ?? null;
        row.avgCost = avg; row.lastCost = cm!.last.get(p.id) ?? null;
        row.marginBp = {} as Record<number, number | null>;
        for (const [lid, price] of Object.entries(prices)) row.marginBp[lid] = avg != null && price > 0 ? Math.round(((price - avg) / price) * 10000) : null;
        const ref = review === "below_last_cost" ? row.lastCost : avg;
        if (review && !(ref != null && Object.values(prices).some((pv) => pv <= ref))) continue;
      }
      items.push(row);
      if (items.length >= limit) { hasMore = true; break; }
    }
    if (prods.length < PAGE) break;
  }
  return c.json({ lists, items, nextCursor: hasMore ? last : null });
});

// ---------------------------------------------------------------- duyệt giá
function activateStmts(c: Ctx, price: any, approverId: number, effectiveFrom: string) {
  const db = c.env.DB;
  return [
    db
      .prepare(`UPDATE prices SET effective_to = ? WHERE price_list_id = ? AND product_id = ? AND status = 'active' AND effective_to IS NULL AND effective_from < ? AND id <> ?`)
      .bind(effectiveFrom, price.price_list_id, price.product_id, effectiveFrom, price.id),
    voidFutureStmt(db, price.price_list_id, price.product_id, effectiveFrom, price.id),
    db
      .prepare(`UPDATE prices SET status = 'active', approved_by = ?, effective_from = ? WHERE id = ? AND status = 'pending'`)
      .bind(approverId, effectiveFrom, price.id),
    auditStmt(c, { action: "price.activate", entity: "price", entityId: price.id, before: { status: "pending" }, after: { status: "active", unitPrice: price.unit_price, effectiveFrom } }, approverId),
  ];
}

async function pendingPrice(db: D1Database, id: number) {
  const p = await db.prepare(`SELECT * FROM prices WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound("not_found", "Không tìm thấy dòng giá");
  if (p.status !== "pending") throw conflict("price_not_pending", "Dòng giá không ở trạng thái chờ duyệt");
  return p;
}

/** Kích hoạt giá đã được duyệt (gọi từ /approvals/:id/decide). Không đụng bảng approvals. */
export async function activatePrice(c: Ctx, priceId: number, approverId: number) {
  const db = c.env.DB;
  const p = await pendingPrice(db, priceId);
  const now = new Date().toISOString();
  const from = p.effective_from > now ? p.effective_from : now;
  await db.batch(activateStmts(c, p, approverId, from));
  await followBaseChange(c, p.price_list_id, [p.product_id], 0);
  return db.prepare(`${priceSel} WHERE p.id = ?`).bind(priceId).first();
}

/** Từ chối dòng giá chờ duyệt (gọi từ /approvals/:id/decide khi rejected). */
export async function rejectPrice(c: Ctx, priceId: number, approverId: number, note?: string) {
  const db = c.env.DB;
  const p = await pendingPrice(db, priceId);
  await db.batch([
    db.prepare(`UPDATE prices SET status = 'rejected', approved_by = ? WHERE id = ? AND status = 'pending'`).bind(approverId, priceId),
    auditStmt(c, { action: "price.reject", entity: "price", entityId: priceId, before: { status: "pending" }, after: { status: "rejected" }, reason: note }, approverId),
  ]);
  return db.prepare(`${priceSel} WHERE p.id = ?`).bind(p.id).first();
}

const decideNote = z.object({ note: z.string().trim().max(300).optional() }).default({});

priceRoutes.post("/prices/:id/approve", requirePerm("prices.approve"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = Number(c.req.param("id"));
  const p = await pendingPrice(db, id);
  const body = await c.req.json().catch(() => ({}));
  const { note } = decideNote.parse(body);
  const now = new Date().toISOString();
  const from = p.effective_from > now ? p.effective_from : now;
  await db.batch([
    ...activateStmts(c, p, u.id, from),
    db
      .prepare(`UPDATE approvals SET status='approved', decided_by=?, decided_at=?, decision_note=? WHERE type='price.activate' AND ref_id=? AND status='pending'`)
      .bind(u.id, now, note ?? null, String(id)),
  ]);
  await followBaseChange(c, p.price_list_id, [p.product_id], 0);
  return c.json(await db.prepare(`${priceSel} WHERE p.id = ?`).bind(id).first());
});

priceRoutes.post("/prices/:id/reject", requirePerm("prices.approve"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = Number(c.req.param("id"));
  await pendingPrice(db, id);
  const { note } = decideNote.parse(await c.req.json().catch(() => ({})));
  await db.batch([
    db.prepare(`UPDATE prices SET status = 'rejected', approved_by = ? WHERE id = ? AND status = 'pending'`).bind(u.id, id),
    db
      .prepare(`UPDATE approvals SET status='rejected', decided_by=?, decided_at=?, decision_note=? WHERE type='price.activate' AND ref_id=? AND status='pending'`)
      .bind(u.id, new Date().toISOString(), note ?? null, String(id)),
    auditStmt(c, { action: "price.reject", entity: "price", entityId: id, before: { status: "pending" }, after: { status: "rejected" }, reason: note }),
  ]);
  return c.json(await db.prepare(`${priceSel} WHERE p.id = ?`).bind(id).first());
});
