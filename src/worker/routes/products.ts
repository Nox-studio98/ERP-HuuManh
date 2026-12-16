import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { getSettingInt } from "../services/settings";
import { assertStmt, onceStmt } from "../services/guard";
import { nextCode } from "../lib/codes";
import { currentAvgCost, resolvePrice, resolvePricesFor } from "../services/pricing";
import { costMaps } from "../services/price-data";
import { deviceIdOf, guarded, pageParams, parseBody } from "../services/http";
import { imageUrl } from "../services/online-media";
import { normName } from "../services/name-match";
import { decodeWeightBarcode } from "../lib/weight-barcode";
import { coverFor, coverWindowDays, groupIdsWithChildren, hardRefs } from "../services/product-meta";
import { vnDayRangeUtc } from "../lib/time";

import { IN_J, jarr } from "../lib/sql-in";
import { rankByMatch } from "../lib/search-rank";
import { buildFtsQuery, foldLike, foldLikePrefix } from "../lib/fold";
export const productRoutes = new Hono<AppBindings>();

const unitSchema = z.object({
  unit: z.string().trim().min(1).max(20),
  factorMilli: z.number().int().positive(),
  barcode: z.string().trim().min(1).max(64).nullish(),
});

const productBody = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  groupId: z.number().int().positive().nullish(),
  baseUnit: z.string().trim().min(1).max(20),
  sellByWeight: z.boolean().default(false),
  origin: z.string().trim().max(100).nullish(),
  shelfLifeDays: z.number().int().positive().nullish(),
  minStockMilli: z.number().int().min(0).default(0),
  barcode: z.string().trim().min(1).max(64).nullish(),
  active: z.boolean().optional(),
  /** Loại hàng: goods (có tồn kho, lô) | service (phí giao hàng, túi, công cắt gọt: không tồn kho). Bỏ trống khi sửa = giữ nguyên. */
  kind: z.enum(["goods", "service"]).optional(),
  description: z.string().trim().max(2000).nullish(),
  defaultLocationId: z.number().int().positive().nullish(),
  /** Thuế suất GTGT riêng (bp): 0/500/800/1000, -1 = không chịu thuế (KCT), -2 = không kê khai thuế (KKKNT); null = theo tham số product.default_vat_bp. Bỏ trống khi sửa = giữ nguyên. */
  vatRateBp: z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(500), z.literal(800), z.literal(1000)]).nullable().optional(),
  units: z.array(unitSchema).default([]),
});

function normalizeUnits(baseUnit: string, units: z.infer<typeof unitSchema>[]) {
  const map = new Map<string, z.infer<typeof unitSchema>>();
  for (const u of units) {
    if (map.has(u.unit)) throw new AppError(422, "validation_error", `Đơn vị "${u.unit}" bị lặp`);
    if (u.unit === baseUnit && u.factorMilli !== 1000) {
      throw new AppError(422, "validation_error", "Đơn vị chính phải có hệ số quy đổi = 1000");
    }
    map.set(u.unit, u);
  }
  if (!map.has(baseUnit)) map.set(baseUnit, { unit: baseUnit, factorMilli: 1000, barcode: null });
  return [...map.values()];
}

async function loadUnits(db: D1Database, ids: number[]) {
  if (!ids.length) return new Map<number, any[]>();
  const { results } = await db
    .prepare(
      `SELECT product_id, unit, factor_milli AS factorMilli, barcode FROM product_units
        WHERE product_id ${IN_J} ORDER BY factor_milli, unit`,
    )
    .bind(jarr(ids))
    .all<any>();
  const m = new Map<number, any[]>();
  for (const r of results) {
    const { product_id, ...rest } = r;
    (m.get(product_id) ?? m.set(product_id, []).get(product_id)!).push(rest);
  }
  return m;
}

function shape(p: any, units: any[]) {
  return {
    id: p.id,
    sku: p.sku,
    barcode: p.barcode,
    name: p.name,
    groupId: p.group_id,
    baseUnit: p.base_unit,
    sellByWeight: !!p.sell_by_weight,
    origin: p.origin,
    shelfLifeDays: p.shelf_life_days,
    minStockMilli: p.min_stock_milli,
    active: !!p.active,
    vatRateBp: p.vat_rate_bp ?? null,
    kind: (p.kind ?? "goods") as "goods" | "service",
    description: p.description ?? null,
    defaultLocationId: p.default_location_id ?? null,
    createdAt: p.created_at ?? null,
    mergedInto: p.merged_into ?? null,
    version: p.version,
    updatedAt: p.updated_at,
    units,
  };
}

/** Bộ lọc danh sách hàng hoá (dùng chung cho danh sách, tóm tắt, xuất file). Trả về điều kiện SQL + tham số đánh số. */
export async function productFilter(c: { req: { query(k?: string): any } }, db: D1Database, nowIso = new Date().toISOString(), opts?: { useFts?: boolean }) {
  const binds: unknown[] = [];
  const P = (v: unknown) => `?${binds.push(v)}`;
  const q = (k: string) => (c.req.query(k) as string | undefined)?.trim() || undefined;
  const where: string[] = ["p.merged_into IS NULL"];
  const window = await coverWindowDays(db, q("coverDays"));
  const since = new Date(Date.parse(nowIso) - window * 86400_000).toISOString();
  const stockExpr = `COALESCE((SELECT SUM(l.qty_on_hand_milli - l.qty_reserved_milli) FROM lots l WHERE l.product_id = p.id AND l.status = 'active' AND (l.expires_at IS NULL OR l.expires_at > ${P(nowIso)})), 0)`;
  const soldExpr = `COALESCE((SELECT -SUM(m.qty_delta_milli) FROM stock_moves m WHERE m.product_id = p.id AND m.move_type = 'sale' AND m.at >= ${P(since)} AND m.at <= ${P(nowIso)}), 0)`;

  let usedFts = false;
  const text = q("q");
  if (text) {
    const fields = (q("searchIn") ?? "name,sku,barcode").split(",");
    const ftsOnly = !!opts?.useFts && fields.length > 0 && fields.every((x) => x === "name" || x === "sku" || x === "barcode");
    const ftsExpr = ftsOnly ? buildFtsQuery(text, fields) : null;
    if (ftsExpr) {
      usedFts = true;
      const ftsParts = [`p.id IN (SELECT rowid FROM products_fts WHERE products_fts MATCH ${P(ftsExpr)})`];
      if (fields.includes("barcode")) {
        ftsParts.push(`EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.barcode = ${P(text)})`);
      }
      where.push(`(${ftsParts.join(" OR ")})`);
    } else {
      const like = `%${text.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
      const foldedLike = foldLike(text); // tên đã bỏ dấu/hoa-thường (cột name_fold, migration 0090)
      const parts: string[] = [];
      if (fields.includes("name")) parts.push(`p.name_fold LIKE ${P(foldedLike)} ESCAPE '\\'`);
      if (fields.includes("sku")) parts.push(`p.sku LIKE ${P(like)} ESCAPE '\\'`);
      if (fields.includes("barcode")) parts.push(`p.barcode = ${P(text)}`, `EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.barcode = ${P(text)})`);
      if (fields.includes("note")) parts.push(`p.description LIKE ${P(like)} ESCAPE '\\'`);
      if (fields.includes("origin")) parts.push(`p.origin LIKE ${P(like)} ESCAPE '\\'`);
      if (fields.includes("location")) parts.push(`EXISTS (SELECT 1 FROM lots l JOIN locations lc ON lc.id = l.location_id WHERE l.product_id = p.id AND l.qty_on_hand_milli > 0 AND (lc.name LIKE ${P(like)} ESCAPE '\\' OR lc.code LIKE ${P(like)} ESCAPE '\\'))`);
      where.push(`(${parts.join(" OR ")})`);
    }
  }
  const groupId = Number(q("groupId")) || null;
  if (groupId) {
    const gids = await groupIdsWithChildren(db, groupId);
    where.push(`p.group_id IN (SELECT value FROM json_each(${P(jarr(gids))}))`);
  }
  const active = q("active");
  if (active === "0" || active === "1") where.push(`p.active = ${P(Number(active))}`);
  const kind = q("kind");
  if (kind === "goods" || kind === "service") where.push(`p.kind = ${P(kind)}`);
  const origin = q("origin");
  if (origin) where.push(`p.origin = ${P(origin)}`);
  const stock = q("stock");
  if (stock === "in") where.push(`p.kind = 'goods' AND ${stockExpr} > 0`);
  else if (stock === "out") where.push(`p.kind = 'goods' AND ${stockExpr} <= 0`);
  else if (stock === "low") where.push(`p.kind = 'goods' AND p.min_stock_milli > 0 AND ${stockExpr} < p.min_stock_milli`);
  const coverMax = Number(q("coverMax"));
  if (Number.isFinite(coverMax) && q("coverMax") !== undefined) {
    // Cùng định nghĩa với coverFor().sellableDays = min(ngày bán hết theo tốc độ bán, ngày tới lô hết hạn gần nhất):
    // (a) daysCover làm tròn 0,1 ≤ N  ⇔  tồn × cửa sổ × 20 < (N×20 + 1) × đã bán; (b) có lô còn hàng hết hạn trong N ngày tới.
    const limitIso = new Date(Date.parse(nowIso) + coverMax * 86400_000).toISOString();
    where.push(`p.kind = 'goods' AND ((${soldExpr} > 0 AND ${stockExpr} * ${window} * 20 < (${P(coverMax)} * 20 + 1) * ${soldExpr}) OR EXISTS (SELECT 1 FROM lots l WHERE l.product_id = p.id AND l.status = 'active' AND l.qty_on_hand_milli > 0 AND l.expires_at > ${P(nowIso)} AND l.expires_at <= ${P(limitIso)}))`);
  }
  const expiry = q("expiry");
  if (expiry === "soon") {
    const days = Math.min(Math.max(Number(q("expiryDays")) || 3, 1), 365);
    where.push(`EXISTS (SELECT 1 FROM lots l WHERE l.product_id = p.id AND l.status = 'active' AND l.qty_on_hand_milli > 0 AND l.expires_at > ${P(nowIso)} AND l.expires_at <= ${P(new Date(Date.parse(nowIso) + days * 86400_000).toISOString())})`);
  } else if (expiry === "expired") {
    where.push(`EXISTS (SELECT 1 FROM lots l WHERE l.product_id = p.id AND l.qty_on_hand_milli > 0 AND l.status <> 'closed' AND l.expires_at IS NOT NULL AND l.expires_at <= ${P(nowIso)})`);
  }
  const locationId = Number(q("locationId")) || null;
  if (locationId) where.push(`(p.default_location_id = ${P(locationId)} OR EXISTS (SELECT 1 FROM lots l WHERE l.product_id = p.id AND l.location_id = ${P(locationId)} AND l.qty_on_hand_milli > 0))`);
  const supplierId = Number(q("supplierId")) || null;
  if (supplierId) where.push(`EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.product_id = p.id AND ps.supplier_id = ${P(supplierId)})`);
  const cf = q("createdFrom"), ct = q("createdTo");
  if (cf && /^\d{4}-\d{2}-\d{2}$/.test(cf)) where.push(`p.created_at >= ${P(vnDayRangeUtc(cf).from)}`);
  if (ct && /^\d{4}-\d{2}-\d{2}$/.test(ct)) where.push(`p.created_at < ${P(vnDayRangeUtc(ct).to)}`);
  // ids=1,2,3: lấy đúng các mã (màn POS dùng khi sao chép đơn / quét mã) — chỉ thêm bộ lọc, không đổi hành vi cũ
  const rawIds = c.req.query("ids");
  const ids = (rawIds ?? "").split(",").map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 100);
  if (rawIds != null && !ids.length) where.push("0");
  if (ids.length) where.push(`p.id IN (SELECT value FROM json_each(${P(jarr(ids))}))`);
  return { where, binds, P, window, nowIso, usedFts };
}

/** Số ứng viên tối đa lấy ra để xếp theo độ khớp (ưu tiên tên bắt đầu bằng từ khoá, tên ngắn). */
const RELEVANCE_POOL = 500;

productRoutes.get("/products", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const { limit, cursor } = pageParams(c);
  // sort=relevance (ô gợi ý tìm hàng): xếp theo độ khớp tên/mã thay vì theo id, chỉ trả một trang (không phân trang)
  const text = (c.req.query("q") as string | undefined)?.trim();
  const relevance = !!text && c.req.query("sort") === "relevance";
  const runQuery = async (flt: Awaited<ReturnType<typeof productFilter>>) => {
    const w = [...flt.where];
    const b = [...flt.binds];
    const P = (v: unknown) => `?${b.push(v)}`;
    if (!relevance) w.push(`p.id > ${P(cursor)}`);
    const order = relevance ? `p.name_fold LIKE ${P(foldLikePrefix(text!))} ESCAPE '\\' DESC, length(p.name), ` : "";
    const lim = P(relevance ? RELEVANCE_POOL : limit + 1);
    return (await db.prepare(`SELECT p.* FROM products p WHERE ${w.join(" AND ")} ORDER BY ${order}p.id LIMIT ${lim}`).bind(...b).all<any>()).results;
  };
  let f = await productFilter(c, db, undefined, { useFts: true });
  let results = await runQuery(f);
  if (f.usedFts && results.length === 0) {
    // Fallback sang LIKE khi từ khoá nằm giữa từ không dấu cách (vd "cải" trong "Bắpcải") hoặc giữa chuỗi mã vạch
    f = await productFilter(c, db, f.nowIso, { useFts: false });
    results = await runQuery(f);
  }
  const rows = relevance ? rankByMatch(text!, results).slice(0, limit) : results.slice(0, limit);
  const unitMap = await loadUnits(db, rows.map((r) => r.id));
  const cover = await coverFor(db, rows.map((r) => r.id), f.window, f.nowIso);
  const seePrice = can(u.role, "prices.view_sell");
  const seeCost = can(u.role, "prices.view_cost");
  // giá lẻ + giá vốn cả trang một lượt (trước đây mỗi hàng 2 lệnh D1)
  const posPrice = seePrice ? await resolvePricesFor(db, { productIds: rows.map((r) => r.id), channel: "pos" }) : null;
  const avgCost = seeCost ? (await costMaps(db, rows.filter((r) => (r.kind ?? "goods") === "goods").map((r) => r.id))).avg : null;
  const items = rows.map((p) => {
      let firstImage: string | null = null;
      try { firstImage = (JSON.parse(p.images_json ?? "[]") as string[])[0] ?? null; } catch { /* ảnh hỏng → coi như chưa có */ }
      const cv = cover.get(p.id)!;
      const goods = (p.kind ?? "goods") === "goods";
      const item: any = {
        ...shape(p, unitMap.get(p.id) ?? []), availableMilli: cv.availableMilli, imageUrl: imageUrl(firstImage),
        ...(goods ? { daysCover: cv.daysCover, nearestExpiryDays: cv.nearestExpiryDays, sellableDays: cv.sellableDays, expiryRisk: cv.expiryRisk } : {}),
      };
      if (posPrice) item.price = posPrice.get(p.id)?.unitPrice ?? null;
      if (avgCost && goods) item.avgCost = avgCost.get(p.id) ?? null;
      return item;
    });
  // defaultVatBp: thuế suất áp cho hàng chưa đặt thuế suất riêng (form sản phẩm + màn tạo đơn sỉ hiển thị)
  return c.json({ items, nextCursor: !relevance && results.length > limit ? rows[rows.length - 1].id : null, coverWindowDays: f.window, defaultVatBp: await getSettingInt(db, "product.default_vat_bp", 500) });
});

/**
 * Bản đồ đơn vị nhẹ cho MỌI hàng hoá (kể cả ngừng bán / đã gộp — chứng từ cũ vẫn cần tên + hệ số quy đổi):
 * id, mã, tên, đơn vị chính, các đơn vị phụ + hệ số. KHÔNG có giá bán / giá vốn / tồn kho.
 * Thay cho việc tải /products?limit=200 (bị chặn 200 dòng). Đọc theo từng trang id nội bộ để tránh giới hạn D1.
 * Phải đăng ký trước /products/:id.
 */
const unitsQuery = z.object({ active: z.enum(["0", "1"]).optional() }).strict();
const UNITS_PAGE = 1000;
productRoutes.get("/products/units", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const q = unitsQuery.parse(c.req.query());
  const out: { id: number; sku: string; name: string; baseUnit: string; sellByWeight: boolean; active: boolean; mergedInto: number | null; units: { unit: string; factorMilli: number }[] }[] = [];
  let after = 0;
  for (;;) {
    const { results } = await db
      .prepare(`SELECT id, sku, name, base_unit, sell_by_weight, active, merged_into FROM products WHERE id > ?1 ${q.active ? "AND active = ?3" : ""} ORDER BY id LIMIT ?2`)
      .bind(after, UNITS_PAGE, ...(q.active ? [Number(q.active)] : []))
      .all<any>();
    if (!results.length) break;
    const unitMap = await loadUnits(db, results.map((r) => r.id));
    for (const p of results) {
      out.push({
        id: p.id, sku: p.sku, name: p.name, baseUnit: p.base_unit, sellByWeight: !!p.sell_by_weight, active: !!p.active, mergedInto: p.merged_into ?? null,
        units: (unitMap.get(p.id) ?? []).map((u: any) => ({ unit: u.unit, factorMilli: u.factorMilli })),
      });
    }
    if (results.length < UNITS_PAGE) break;
    after = results[results.length - 1].id;
  }
  return c.json({ items: out });
});

/**
 * Danh mục hàng hoá gọn nhẹ cho bộ tìm kiếm tức thì trong RAM tại màn Bán hàng (POS).
 * Bỏ qua truy vấn tốc độ bán 14 ngày (`stock_moves`) và giá vốn (`costMaps`): chỉ trả các trường POS cần,
 * phân trang theo cursor (tối đa 1000 dòng/trang), tôn trọng quyền `prices.view_sell` và KHÔNG trả giá vốn.
 * Phải đăng ký trước /products/:id.
 */
const posCatalogQuery = z.object({
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.string().regex(/^\d+$/).optional(),
  active: z.enum(["0", "1"]).optional(),
}).strict();
productRoutes.get("/products/pos-catalog", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const rawQ = posCatalogQuery.parse(c.req.query());
  const cursor = rawQ.cursor != null ? Number(rawQ.cursor) : 0;
  const limit = rawQ.limit != null ? Number(rawQ.limit) : 500;
  const active = rawQ.active ?? "1";
  if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new AppError(422, "validation_error", "Tham số phân trang không hợp lệ");
  }
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, sku, barcode, name, group_id, base_unit, sell_by_weight, active, vat_rate_bp, kind, images_json, version, updated_at
         FROM products
        WHERE merged_into IS NULL AND active = ?1 AND id > ?2
        ORDER BY id LIMIT ?3`,
    )
    .bind(Number(active), cursor, limit + 1)
    .all<any>();
  const rows = results.slice(0, limit);
  const ids = rows.map((r) => r.id);
  const [unitMap, stockRes, posPrice, defaultVatBp] = await Promise.all([
    loadUnits(db, ids),
    ids.length
      ? db
          .prepare(
            `SELECT product_id, SUM(qty_on_hand_milli - qty_reserved_milli) AS q
               FROM lots
              WHERE product_id ${IN_J} AND status = 'active' AND (qty_on_hand_milli > 0 OR is_deficit = 1)
                AND (expires_at IS NULL OR expires_at > ?)
              GROUP BY product_id`,
          )
          .bind(jarr(ids), nowIso)
          .all<{ product_id: number; q: number }>()
      : Promise.resolve({ results: [] as { product_id: number; q: number }[] }),
    can(u.role, "prices.view_sell") && ids.length ? resolvePricesFor(db, { productIds: ids, channel: "pos" }) : Promise.resolve(null),
    getSettingInt(db, "product.default_vat_bp", 500),
  ]);
  const stockMap = new Map(stockRes.results.map((r) => [r.product_id, r.q]));
  const items = rows.map((p) => {
    let firstImage: string | null = null;
    try { firstImage = (JSON.parse(p.images_json ?? "[]") as string[])[0] ?? null; } catch { /* ảnh hỏng → coi như chưa có */ }
    const item: any = {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      groupId: p.group_id,
      baseUnit: p.base_unit,
      sellByWeight: !!p.sell_by_weight,
      active: !!p.active,
      vatRateBp: p.vat_rate_bp ?? null,
      kind: (p.kind ?? "goods") as "goods" | "service",
      version: p.version,
      updatedAt: p.updated_at,
      units: unitMap.get(p.id) ?? [],
      availableMilli: stockMap.get(p.id) ?? 0,
      imageUrl: imageUrl(firstImage),
    };
    if (posPrice) item.price = posPrice.get(p.id)?.unitPrice ?? null;
    return item;
  });
  return c.json({
    items,
    nextCursor: results.length > limit ? rows[rows.length - 1].id : null,
    defaultVatBp,
  });
});

/** Tra cứu theo mã quét. Luôn ghi scan_events (M2-16). Phải đăng ký trước /products/:id. */
productRoutes.get("/products/lookup", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const code = c.req.query("code")?.trim();
  if (!code) throw new AppError(422, "validation_error", "Thiếu mã cần tra");
  const context = c.req.query("context") ?? null;
  const now = new Date().toISOString();

  let productId: number | null = null;
  let unit: any = null;
  let lot: any = null;
  const lotRow = await db.prepare(`SELECT * FROM lots WHERE lot_code = ?`).bind(code).first<any>();
  if (lotRow) {
    lot = lotRow;
    productId = lotRow.product_id;
  } else {
    // EC-22: mã đã gộp → trỏ về mã đích
    const pr = await db.prepare(`SELECT COALESCE(merged_into, id) AS id FROM products WHERE barcode = ? OR sku = ?`).bind(code, code).first<{ id: number }>();
    if (pr) productId = pr.id;
    else {
      const un = await db.prepare(`SELECT COALESCE(p.merged_into, pu.product_id) AS product_id, pu.unit, pu.factor_milli FROM product_units pu JOIN products p ON p.id = pu.product_id WHERE pu.barcode = ?`).bind(code).first<any>();
      if (un) {
        productId = un.product_id;
        unit = { unit: un.unit, factorMilli: un.factor_milli };
      }
    }
  }
  // tem cân EAN-13 "2…": mã hàng + khối lượng (xem lib/weight-barcode); chỉ thử khi không khớp mã nào ở trên
  let weight: { weightMilli: number } | null = null;
  if (productId == null) {
    const w = decodeWeightBarcode(code);
    if (w) {
      const wp = await db.prepare(`SELECT id, sell_by_weight FROM products WHERE id = ?`).bind(w.productId).first<any>();
      if (wp?.sell_by_weight) {
        productId = w.productId;
        weight = { weightMilli: w.weightMilli };
      }
    }
  }
  const log = (result: string, message: string | null) =>
    db
      .prepare(`INSERT INTO scan_events(user_id, device_id, code, context, result, message) VALUES (?,?,?,?,?,?)`)
      .bind(u.id, deviceIdOf(c), code, context, result, message)
      .run();

  if (productId == null) {
    // tem cân (13 số bắt đầu 2) sai số kiểm → báo riêng để quầy biết là tem lỗi/in sai, không phải mã lạ
    if (/^2\d{12}$/.test(code) && !decodeWeightBarcode(code)) {
      await log("unknown", "Tem cân sai số kiểm");
      throw new AppError(422, "bad_weight_barcode", "Tem cân sai số kiểm — quét lại hoặc in lại tem", { code });
    }
    await log("unknown", "Mã không tồn tại trong hệ thống");
    throw new AppError(404, "unknown_code", "Mã không tồn tại trong hệ thống", { code });
  }
  const p = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(productId).first<any>();
  const units = (await loadUnits(db, [productId])).get(productId) ?? [];
  if (!unit) unit = units.find((x) => x.unit === p.base_unit) ?? { unit: p.base_unit, factorMilli: 1000 };
  let expired = false;
  if (lot) {
    expired = lot.status === "expired" || (lot.expires_at != null && lot.expires_at <= now);
    await log(expired ? "expired" : "ok", expired ? "Lô đã hết hạn" : null);
  } else await log("ok", null);
  const lotOut = lot
    ? {
        id: lot.id, lotCode: lot.lot_code, locationId: lot.location_id, expiresAt: lot.expires_at, status: lot.status,
        qtyOnHandMilli: lot.qty_on_hand_milli, qtyReservedMilli: lot.qty_reserved_milli, expired,
        ...(can(u.role, "prices.view_cost") ? { unitCost: lot.unit_cost } : {}),
      }
    : undefined;
  const out: any = { product: shape(p, units), unit, lot: lotOut };
  if (weight) {
    // N6: tiền luôn tính theo GIÁ HIỆN HÀNH tại quầy (tem cân chỉ mang khối lượng); giá in trên tem có thể đã cũ
    out.weight = { qtyMilli: weight.weightMilli };
    if (can(u.role, "prices.view_sell")) {
      const pr = await resolvePrice(db, productId, { channel: "pos" }).then((r) => r.unitPrice, () => null);
      out.weight.unitPrice = pr;
      out.weight.amount = pr == null ? null : Math.round((pr * weight.weightMilli) / 1000);
    }
  }
  return c.json(out);
});

// ---- Gộp mã trùng (EC-22 / B-20) ----
const mergeBody = z.object({ reason: z.string().trim().min(3).max(300) });

productRoutes.post("/products/:id/merge-into/:targetId", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  if (u.role !== "owner" && u.role !== "manager") throw forbidden("forbidden", "Chỉ chủ/quản lý được gộp mã hàng");
  const src = Number(c.req.param("id"));
  const tgt = Number(c.req.param("targetId"));
  const b = await parseBody(c, mergeBody);
  if (!src || !tgt || src === tgt) throw new AppError(422, "validation_error", "Hai mã hàng phải khác nhau");
  const [s, t] = await Promise.all([src, tgt].map((id) => db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<any>()));
  if (!s || !t) throw notFound("not_found", "Không tìm thấy mặt hàng");
  if (s.merged_into != null) throw conflict("already_merged", "Mã nguồn đã được gộp vào mã khác");
  if (t.merged_into != null || !t.active) throw conflict("target_invalid", "Mã đích đã bị gộp hoặc đã ngừng kinh doanh");
  if (s.base_unit !== t.base_unit) throw new AppError(422, "units_incompatible", "Hai mã khác đơn vị chính, không thể gộp", { source: s.base_unit, target: t.base_unit });
  const su = (await loadUnits(db, [src])).get(src) ?? [];
  const tu = (await loadUnits(db, [tgt])).get(tgt) ?? [];
  for (const x of su) {
    const y = tu.find((z) => z.unit === x.unit);
    if (y && y.factorMilli !== x.factorMilli) throw new AppError(422, "units_incompatible", `Đơn vị "${x.unit}" quy đổi khác nhau giữa hai mã`, { unit: x.unit, source: x.factorMilli, target: y.factorMilli });
  }
  const now = new Date().toISOString();
  const cnt = async (sql: string) => (await db.prepare(sql).bind(src).first<{ n: number }>())?.n ?? 0;
  const moved = {
    lots: await cnt(`SELECT COUNT(*) n FROM lots WHERE product_id = ?`),
    prices: await cnt(`SELECT COUNT(*) n FROM prices WHERE product_id = ?`),
    externalProducts: await cnt(`SELECT COUNT(*) n FROM external_products WHERE product_id = ?`),
    openOrderLines: await cnt(`SELECT COUNT(*) n FROM order_lines WHERE product_id = ? AND order_id IN (SELECT id FROM orders WHERE status IN ('draft','new','confirmed','preparing','shipping','awaiting_payment'))`),
  };
  const openStatuses = `'draft','new','confirmed','preparing','shipping','awaiting_payment','delivery_failed'`;
  // K-KHO3: PO đang chạy (chưa nhận đủ/đóng/huỷ) + phần thiếu SO đang mở + liên kết NCC chuyển sang mã đích
  const poLive = `SELECT id FROM purchase_orders WHERE status NOT IN ('received','closed','cancelled','rejected')`;
  const poClash = await db
    .prepare(
      `SELECT po.code AS code FROM purchase_order_lines a JOIN purchase_order_lines b ON b.po_id = a.po_id AND b.product_id = ?2
         JOIN purchase_orders po ON po.id = a.po_id
        WHERE a.product_id = ?1 AND po.status NOT IN ('received','closed','cancelled','rejected')`,
    )
    .bind(src, tgt)
    .all<{ code: string }>();
  if (poClash.results.length)
    throw conflict("merge_po_conflict", `Đơn đặt NCC ${poClash.results.map((x) => x.code).join(", ")} có cả hai mã: sửa/huỷ dòng của mã nguồn rồi gộp lại`, { pos: poClash.results.map((x) => x.code) });
  moved.openOrderLines = await cnt(`SELECT COUNT(*) n FROM order_lines WHERE product_id = ? AND order_id IN (SELECT id FROM orders WHERE status IN (${openStatuses}))`);
  (moved as Record<string, number>).poLines = await cnt(`SELECT COUNT(*) n FROM purchase_order_lines WHERE product_id = ? AND po_id IN (${poLive})`);
  (moved as Record<string, number>).shortages = await cnt(`SELECT COUNT(*) n FROM so_shortages WHERE product_id = ? AND status = 'open'`);
  (moved as Record<string, number>).suppliers = await cnt(`SELECT COUNT(*) n FROM product_suppliers WHERE product_id = ?`);
  await guarded(() =>
    db.batch([
      assertStmt(db, "product.merge", `SELECT (SELECT merged_into IS NULL FROM products WHERE id = ?) AND (SELECT merged_into IS NULL AND active = 1 FROM products WHERE id = ?)`, [src, tgt]),
      onceStmt(db, "product.merge", src),
      // đơn vị quy đổi/mã vạch đơn vị chưa có ở mã đích → chuyển sang mã đích
      db.prepare(`UPDATE product_units SET product_id = ?2 WHERE product_id = ?1 AND unit NOT IN (SELECT unit FROM product_units WHERE product_id = ?2)`).bind(src, tgt),
      // lô + giữ tồn (reservations trỏ theo lô nên đi theo lô)
      db.prepare(`UPDATE lots SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      // giá: bảng giá đã có giá ở mã đích thì dòng của mã nguồn bị thay thế/từ chối, còn lại chuyển sang mã đích
      db.prepare(`UPDATE prices SET status = 'superseded', effective_to = COALESCE(effective_to, ?3) WHERE product_id = ?1 AND status = 'active' AND price_list_id IN (SELECT price_list_id FROM prices WHERE product_id = ?2 AND status = 'active')`).bind(src, tgt, now),
      db.prepare(`UPDATE prices SET status = 'rejected' WHERE product_id = ?1 AND status = 'pending' AND price_list_id IN (SELECT price_list_id FROM prices WHERE product_id = ?2 AND status = 'active')`).bind(src, tgt),
      db.prepare(`UPDATE prices SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      db.prepare(`UPDATE external_products SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      db.prepare(`UPDATE order_lines SET product_id = ?2 WHERE product_id = ?1 AND order_id IN (SELECT id FROM orders WHERE status IN (${openStatuses}))`).bind(src, tgt),
      db.prepare(`UPDATE stock_doc_lines SET product_id = ?2 WHERE product_id = ?1 AND doc_id IN (SELECT id FROM stock_docs WHERE status IN ('draft','pending_approval'))`).bind(src, tgt),
      db.prepare(`UPDATE quote_lines SET product_id = ?2 WHERE product_id = ?1 AND quote_id IN (SELECT id FROM quotes WHERE status IN ('draft','pending_approval','sent'))`).bind(src, tgt),
      db.prepare(`UPDATE promotion_items SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      // đơn sỉ lặp lưu dòng hàng dạng JSON → đổi productId nguồn sang đích
      db.prepare(
        `UPDATE recurring_orders SET lines_json = (SELECT json_group_array(CASE WHEN json_extract(value, '$.productId') = ?1 THEN json_set(value, '$.productId', ?2) ELSE json(value) END) FROM json_each(lines_json))
          WHERE EXISTS (SELECT 1 FROM json_each(lines_json) WHERE json_extract(value, '$.productId') = ?1)`,
      ).bind(src, tgt),
      db.prepare(`UPDATE OR IGNORE bundle_components SET bundle_product_id = ?2 WHERE bundle_product_id = ?1`).bind(src, tgt),
      db.prepare(`UPDATE OR IGNORE bundle_components SET component_product_id = ?2 WHERE component_product_id = ?1`).bind(src, tgt),
      db.prepare(`UPDATE OR IGNORE product_matches SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      // quy chuẩn tên gọi: tên gọi chung + tên riêng theo khách chuyển sang mã đích; tên của mã nguồn thành tên gọi của mã đích
      db.prepare(`UPDATE OR IGNORE product_aliases SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      db.prepare(`DELETE FROM product_aliases WHERE product_id = ?1`).bind(src),
      db.prepare(`UPDATE customer_product_aliases SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      db.prepare(`INSERT OR IGNORE INTO product_aliases(product_id, alias_norm, alias, created_by) VALUES (?,?,?,?)`).bind(tgt, normName(s.name), s.name, u.id),
      db.prepare(`UPDATE OR IGNORE product_suppliers SET product_id = ?2 WHERE product_id = ?1`).bind(src, tgt),
      db.prepare(`DELETE FROM product_suppliers WHERE product_id = ?1`).bind(src), // liên kết trùng với mã đích: giữ cấu hình của mã đích
      assertStmt(db, "product.merge.po", `SELECT NOT EXISTS (SELECT 1 FROM purchase_order_lines a JOIN purchase_order_lines b ON b.po_id = a.po_id AND b.product_id = ? JOIN purchase_orders po ON po.id = a.po_id WHERE a.product_id = ? AND po.status NOT IN ('received','closed','cancelled','rejected'))`, [tgt, src]),
      db.prepare(`UPDATE purchase_order_lines SET product_id = ?2 WHERE product_id = ?1 AND po_id IN (${poLive})`).bind(src, tgt),
      db.prepare(`UPDATE so_shortages SET product_id = ?2 WHERE product_id = ?1 AND status = 'open'`).bind(src, tgt),
      db.prepare(`UPDATE products SET merged_into = ?2, active = 0, published_online = 0, version = version + 1, updated_at = ?3 WHERE id = ?1 AND merged_into IS NULL`).bind(src, tgt, now),
      db.prepare(`INSERT INTO product_merges(source_id, target_id, reason, moved_json, merged_by) VALUES (?,?,?,?,?)`).bind(src, tgt, b.reason, JSON.stringify(moved), u.id),
      auditStmt(c, { action: "product.merge", entity: "product", entityId: src, before: { sku: s.sku, name: s.name }, after: { mergedInto: tgt, targetSku: t.sku, moved }, reason: b.reason }),
    ]),
  );
  const row = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(tgt).first<any>();
  return c.json({ source: src, target: shape(row, (await loadUnits(db, [tgt])).get(tgt) ?? []), moved });
});

productRoutes.get("/products/:id", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = Number(c.req.param("id"));
  const p = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound();
  const units = (await loadUnits(db, [id])).get(id) ?? [];
  const { results: lots } = await db
    .prepare(
      `SELECT id, lot_code AS lotCode, location_id AS locationId, supplier_id AS supplierId, received_at AS receivedAt,
              expires_at AS expiresAt, unit_cost AS unitCost, qty_in_milli AS qtyInMilli, qty_on_hand_milli AS qtyOnHandMilli,
              qty_reserved_milli AS qtyReservedMilli, status
         FROM lots WHERE product_id = ? AND qty_on_hand_milli > 0 ORDER BY (expires_at IS NULL), expires_at, id`,
    )
    .bind(id)
    .all<any>();
  const seeCost = can(u.role, "prices.view_cost");
  const out: any = { ...shape(p, units), lots: seeCost ? lots : lots.map(({ unitCost, ...r }) => r) };
  if (can(u.role, "prices.view_sell")) out.price = await resolvePrice(db, id, { channel: "pos" }).then((r) => r.unitPrice, () => null);
  if (seeCost) out.avgCost = await currentAvgCost(db, id);
  return c.json(out);
});

/** Quy tắc riêng của loại Dịch vụ: không cân, không tồn tối thiểu, không hạn dùng, chỉ đơn vị chính. */
function applyKindRules(b: z.infer<typeof productBody>) {
  if ((b.kind ?? "goods") !== "service") return;
  if (b.sellByWeight) throw new AppError(422, "validation_error", "Dịch vụ không bán theo cân", { fields: { sellByWeight: "Dịch vụ không bán theo cân" } });
  if (b.minStockMilli) throw new AppError(422, "validation_error", "Dịch vụ không có tồn tối thiểu", { fields: { minStockMilli: "Dịch vụ không có tồn tối thiểu" } });
  if (b.shelfLifeDays) throw new AppError(422, "validation_error", "Dịch vụ không có hạn dùng", { fields: { shelfLifeDays: "Dịch vụ không có hạn dùng" } });
  if (b.units.some((u) => u.unit !== b.baseUnit)) throw new AppError(422, "validation_error", "Dịch vụ không có đơn vị quy đổi");
}

async function checkLocation(db: D1Database, id: number | null | undefined) {
  if (!id) return;
  const l = await db.prepare(`SELECT id FROM locations WHERE id = ?`).bind(id).first();
  if (!l) throw new AppError(422, "invalid_location", "Vị trí mặc định không tồn tại", { fields: { defaultLocationId: "Vị trí không tồn tại" } });
}

productRoutes.post("/products", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, productBody);
  applyKindRules(b);
  await checkLocation(db, b.defaultLocationId);
  const units = normalizeUnits(b.baseUnit, b.units);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO products(sku, barcode, name, group_id, base_unit, sell_by_weight, origin, shelf_life_days, min_stock_milli, active, vat_rate_bp, kind, description, default_location_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(b.sku, b.barcode ?? null, b.name, b.groupId ?? null, b.baseUnit, b.sellByWeight ? 1 : 0, b.origin ?? null, b.shelfLifeDays ?? null, b.minStockMilli, b.active === false ? 0 : 1, b.vatRateBp ?? null, b.kind ?? "goods", b.description ?? null, b.defaultLocationId ?? null),
    // M2-15: không có barcode → sinh mã nội bộ HMP + id (khớp internalBarcode('P', id))
    db.prepare(`UPDATE products SET barcode = 'HMP' || substr('00000000' || id, -8) WHERE sku = ? AND barcode IS NULL`).bind(b.sku),
    ...units.map((u) =>
      db
        .prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) SELECT id, ?, ?, ? FROM products WHERE sku = ?`)
        .bind(u.unit, u.factorMilli, u.barcode ?? null, b.sku),
    ),
    auditStmt(c, { action: "product.create", entity: "product", entityId: b.sku, after: { ...b, units } }),
  ];
  await guarded(() => db.batch(stmts), "SKU hoặc mã vạch đã tồn tại");
  const row = await db.prepare(`SELECT * FROM products WHERE sku = ?`).bind(b.sku).first<any>();
  const us = (await loadUnits(db, [row.id])).get(row.id) ?? [];
  return c.json(shape(row, us), 201);
});

productRoutes.put("/products/:id", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, productBody.extend({ version: z.number().int().positive() }));
  const cur = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  if (cur.version !== b.version) throw conflict("version_conflict", "Mặt hàng đã được người khác sửa, hãy tải lại", { currentVersion: cur.version });
  applyKindRules({ ...b, kind: b.kind ?? cur.kind ?? "goods" });
  await checkLocation(db, b.defaultLocationId);
  const units = normalizeUnits(b.baseUnit, b.units);
  const kind = b.kind ?? cur.kind ?? "goods";
  if (b.baseUnit !== cur.base_unit || kind !== (cur.kind ?? "goods")) {
    // N1: đơn vị chính / loại hàng bị khoá khi hàng đã có lô hoặc phát sinh chứng từ (đổi sẽ làm lệch số lượng milli của mọi lô, dòng đơn)
    const refs = await hardRefs(db, id);
    if (refs.length) throw conflict(b.baseUnit !== cur.base_unit ? "base_unit_locked" : "kind_locked", b.baseUnit !== cur.base_unit ? "Không đổi đơn vị chính khi mặt hàng đã có lô hoặc chứng từ — hãy thêm đơn vị quy đổi" : "Không đổi loại hàng khi mặt hàng đã phát sinh chứng từ", { refs });
  }
  const newVer = b.version + 1;
  const guard = `EXISTS (SELECT 1 FROM products WHERE id = ? AND version = ?)`;
  const before = shape(cur, (await loadUnits(db, [id])).get(id) ?? []);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE products SET sku=?, barcode=COALESCE(?, barcode), name=?, group_id=?, base_unit=?, sell_by_weight=?, origin=?,
                shelf_life_days=?, min_stock_milli=?, active=?, vat_rate_bp=?, kind=?, description=?, default_location_id=?, version=version+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE id=? AND version=?`,
      )
      .bind(b.sku, b.barcode ?? null, b.name, b.groupId ?? null, b.baseUnit, b.sellByWeight ? 1 : 0, b.origin ?? null, b.shelfLifeDays ?? null, b.minStockMilli, b.active === false ? 0 : 1, b.vatRateBp === undefined ? (cur.vat_rate_bp ?? null) : b.vatRateBp, kind, b.description === undefined ? (cur.description ?? null) : b.description, b.defaultLocationId === undefined ? (cur.default_location_id ?? null) : b.defaultLocationId, id, b.version),
    db
      .prepare(`DELETE FROM product_units WHERE product_id = ? AND unit NOT IN (${units.map(() => "?").join(",")}) AND ${guard}`)
      .bind(id, ...units.map((u) => u.unit), id, newVer),
    ...units.map((u) =>
      db
        .prepare(
          `INSERT INTO product_units(product_id, unit, factor_milli, barcode)
           SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM products WHERE id = ?1 AND version = ?5)
           ON CONFLICT(product_id, unit) DO UPDATE SET factor_milli = excluded.factor_milli, barcode = excluded.barcode`,
        )
        .bind(id, u.unit, u.factorMilli, u.barcode ?? null, newVer),
    ),
    auditStmt(c, { action: "product.update", entity: "product", entityId: id, before, after: { ...b, units, version: newVer } }),
  ];
  await guarded(() => db.batch(stmts), "SKU hoặc mã vạch đã tồn tại");
  const row = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<any>();
  if (row.version !== newVer) throw conflict("version_conflict", "Mặt hàng đã được người khác sửa, hãy tải lại");
  return c.json(shape(row, (await loadUnits(db, [id])).get(id) ?? []));
});

// ---- Nhóm hàng (tối đa 2 cấp: nhóm gốc › nhóm con) ----
const groupSel = `SELECT g.id, g.name, g.target_margin_bp AS targetMarginBp, g.is_packaging AS isPackaging, g.parent_id AS parentId, g.sort_order AS sortOrder,
                         (SELECT COUNT(*) FROM products p WHERE p.group_id = g.id AND p.merged_into IS NULL) AS productCount,
                         (SELECT COUNT(*) FROM product_groups c WHERE c.parent_id = g.id) AS childCount
                    FROM product_groups g`;

productRoutes.get("/product-groups", requirePerm("inventory.view"), async (c) => {
  const { results } = await c.env.DB.prepare(`${groupSel} ORDER BY g.sort_order, g.name`).all<any>();
  // totalCount của nhóm gốc = hàng của nhóm + hàng của mọi nhóm con (khớp bộ lọc nhóm gồm nhóm con)
  const byParent = new Map<number, number>();
  for (const g of results) if (g.parentId) byParent.set(g.parentId, (byParent.get(g.parentId) ?? 0) + g.productCount);
  // Biên lãi mục tiêu suy ra được giá vốn từ giá bán → chỉ trả cho vai trò được xem giá vốn
  const seeMargin = can(c.get("user").role, "prices.view_cost");
  return c.json({
    items: results.map(({ targetMarginBp, ...g }) => ({ ...g, ...(seeMargin ? { targetMarginBp } : {}), isPackaging: !!g.isPackaging, totalCount: g.productCount + (byParent.get(g.id) ?? 0) })),
    nextCursor: null,
  });
});

const groupFields = {
  name: z.string().trim().min(1).max(100),
  targetMarginBp: z.number().int().min(0).max(100000),
  parentId: z.number().int().positive().nullish(),
  sortOrder: z.number().int().min(0).max(100000),
};

/** Đặt/sửa biên lãi mục tiêu cần quyền xem giá vốn (biên lãi + giá bán ⇒ giá vốn). */
function assertMarginPerm(c: { get: (k: "user") => { role: any } }, targetMarginBp: number | undefined) {
  if (targetMarginBp !== undefined && !can(c.get("user").role, "prices.view_cost")) throw forbidden("forbidden", "Không có quyền đặt biên lãi mục tiêu của nhóm");
}
const groupOut = (c: { get: (k: "user") => { role: any } }, row: any) => {
  if (!row || can(c.get("user").role, "prices.view_cost")) return row;
  const { targetMarginBp: _m, ...r } = row;
  return r;
};

/** Nhóm cha phải là nhóm gốc (2 cấp) và khác chính nó; nhóm đang có nhóm con không được làm con của nhóm khác. */
async function checkGroupParent(db: D1Database, id: number | null, parentId: number | null | undefined) {
  if (!parentId) return;
  if (id != null && parentId === id) throw new AppError(422, "validation_error", "Nhóm không thể là nhóm cha của chính nó", { fields: { parentId: "Chọn nhóm khác" } });
  const par = await db.prepare(`SELECT id, parent_id FROM product_groups WHERE id = ?`).bind(parentId).first<any>();
  if (!par) throw new AppError(422, "invalid_group", "Nhóm cha không tồn tại", { fields: { parentId: "Nhóm cha không tồn tại" } });
  if (par.parent_id) throw new AppError(422, "group_depth", "Nhóm hàng chỉ có tối đa 2 cấp", { fields: { parentId: "Chỉ chọn được nhóm gốc làm nhóm cha" } });
  if (id != null) {
    const kids = await db.prepare(`SELECT 1 FROM product_groups WHERE parent_id = ? LIMIT 1`).bind(id).first();
    if (kids) throw new AppError(422, "group_depth", "Nhóm đang có nhóm con nên không thể trở thành nhóm con", { fields: { parentId: "Nhóm đang có nhóm con" } });
  }
}

productRoutes.post("/product-groups", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, z.object({ ...groupFields, targetMarginBp: groupFields.targetMarginBp.optional(), sortOrder: groupFields.sortOrder.default(0) }));
  assertMarginPerm(c, b.targetMarginBp);
  const targetMarginBp = b.targetMarginBp ?? 3000;
  const db = c.env.DB;
  await checkGroupParent(db, null, b.parentId);
  await guarded(
    () =>
      db.batch([
        db.prepare(`INSERT INTO product_groups(name, target_margin_bp, parent_id, sort_order) VALUES (?,?,?,?)`).bind(b.name, targetMarginBp, b.parentId ?? null, b.sortOrder),
        auditStmt(c, { action: "product_group.create", entity: "product_group", entityId: b.name, after: { ...b, targetMarginBp } }),
      ]),
    "Tên nhóm hàng đã tồn tại",
  );
  const row = await db.prepare(`${groupSel} WHERE g.name = ?`).bind(b.name).first();
  return c.json(groupOut(c, row), 201);
});

// kéo thả: đặt lại nhóm cha + thứ tự cho nhiều nhóm trong một lần. Phải đăng ký trước /product-groups/:id.
productRoutes.put("/product-groups/reorder", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ items: z.array(z.object({ id: z.number().int().positive(), parentId: z.number().int().positive().nullable(), sortOrder: z.number().int().min(0).max(100000) })).min(1).max(200) }));
  const { results: all } = await db.prepare(`SELECT id, parent_id FROM product_groups`).all<{ id: number; parent_id: number | null }>();
  const next = new Map(all.map((g) => [g.id, g.parent_id]));
  for (const it of b.items) {
    if (!next.has(it.id)) throw new AppError(422, "invalid_group", "Nhóm không tồn tại", { id: it.id });
    next.set(it.id, it.parentId);
  }
  for (const [id, par] of next) {
    if (par == null) continue;
    if (par === id || !next.has(par) || next.get(par) != null) throw new AppError(422, "group_depth", "Nhóm hàng chỉ có tối đa 2 cấp", { id });
  }
  await db.batch([
    ...b.items.map((it) => db.prepare(`UPDATE product_groups SET parent_id = ?, sort_order = ? WHERE id = ?`).bind(it.parentId, it.sortOrder, it.id)),
    auditStmt(c, { action: "product_group.reorder", entity: "product_group", entityId: "bulk", after: b.items }),
  ]);
  return c.json({ ok: true });
});

const updateGroup = async (c: import("hono").Context<AppBindings>) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const cur = await db.prepare(`SELECT * FROM product_groups WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("not_found", "Không tìm thấy nhóm hàng");
  const b = await parseBody(c, z.object(groupFields).partial().extend({ isPackaging: z.boolean().optional() }));
  assertMarginPerm(c, b.targetMarginBp);
  const parentId = b.parentId === undefined ? cur.parent_id : b.parentId;
  await checkGroupParent(db, id, parentId);
  const row = {
    name: b.name ?? cur.name, targetMarginBp: b.targetMarginBp ?? cur.target_margin_bp, sortOrder: b.sortOrder ?? cur.sort_order,
    isPackaging: b.isPackaging === undefined ? cur.is_packaging : b.isPackaging ? 1 : 0, parentId: parentId ?? null,
  };
  await guarded(
    () =>
      db.batch([
        db.prepare(`UPDATE product_groups SET name=?, target_margin_bp=?, sort_order=?, is_packaging=?, parent_id=? WHERE id=?`).bind(row.name, row.targetMarginBp, row.sortOrder, row.isPackaging, row.parentId, id),
        auditStmt(c, { action: "product_group.update", entity: "product_group", entityId: id, before: { name: cur.name, parentId: cur.parent_id, targetMarginBp: cur.target_margin_bp }, after: row }),
      ]),
    "Tên nhóm hàng đã tồn tại",
  );
  return c.json(groupOut(c, await db.prepare(`${groupSel} WHERE g.id = ?`).bind(id).first()));
};
productRoutes.put("/product-groups/:id", requirePerm("products.write"), updateGroup);
productRoutes.patch("/product-groups/:id", requirePerm("products.write"), updateGroup);

// N4: xoá nhóm chỉ khi rỗng (không hàng, không nhóm con)
productRoutes.delete("/product-groups/:id", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const cur = await db.prepare(`${groupSel} WHERE g.id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("not_found", "Không tìm thấy nhóm hàng");
  if (cur.productCount || cur.childCount) throw conflict("group_not_empty", `Nhóm còn ${cur.productCount} mặt hàng và ${cur.childCount} nhóm con — chuyển đi hết rồi mới xoá được`, { productCount: cur.productCount, childCount: cur.childCount });
  await db.batch([
    assertStmt(db, "product_group.delete", `SELECT NOT EXISTS (SELECT 1 FROM products WHERE group_id = ?) AND NOT EXISTS (SELECT 1 FROM product_groups WHERE parent_id = ?)`, [id, id]),
    db.prepare(`DELETE FROM product_groups WHERE id = ?`).bind(id),
    auditStmt(c, { action: "product_group.delete", entity: "product_group", entityId: id, before: { name: cur.name, parentId: cur.parentId } }),
  ]);
  return c.json({ ok: true });
});

// ---- Nhà cung cấp ----
// DX-14: hồ sơ đầy đủ (nhóm, liên hệ, Zalo, email, ngân hàng, ghi chú, loại NCC hàng/dịch vụ, chiết khấu trả sớm) + cảnh báo trùng SĐT / MST.
const supplierBody = z.object({
  code: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(30).nullish(),
  address: z.string().trim().max(300).nullish(),
  taxCode: z.string().trim().max(30).nullish(),
  paymentTermsDays: z.number().int().min(0).default(0),
  active: z.boolean().default(true),
  groupId: z.number().int().positive().nullish(),
  kind: z.enum(["goods", "service"]).default("goods"),
  contactName: z.string().trim().max(100).nullish(),
  zalo: z.string().trim().max(30).nullish(),
  email: z.string().trim().max(200).nullish(),
  bankCode: z.string().trim().max(30).nullish(),
  bankAccount: z.string().trim().max(40).nullish(),
  bankHolder: z.string().trim().max(100).nullish(),
  note: z.string().trim().max(500).nullish(),
  earlyPayDays: z.number().int().min(0).max(365).nullish(),
  earlyPayDiscountBp: z.number().int().min(0).max(10000).nullish(),
  allowDuplicate: z.boolean().optional(), // bỏ qua cảnh báo trùng SĐT / MST
});
export const supplierSel = `SELECT s.id, s.code, s.name, s.phone, s.address, s.tax_code AS taxCode, s.payment_terms_days AS paymentTermsDays, s.active,
  s.group_id AS groupId, g.name AS groupName, s.kind, s.contact_name AS contactName, s.zalo, s.email, s.bank_code AS bankCode, s.bank_account AS bankAccount,
  s.bank_holder AS bankHolder, s.note, s.early_pay_days AS earlyPayDays, s.early_pay_discount_bp AS earlyPayDiscountBp, s.created_at AS createdAt
  FROM suppliers s LEFT JOIN supplier_groups g ON g.id = s.group_id`;
/** Số tài khoản ngân hàng chỉ cho vai trò xem công nợ (không lộ cho thu ngân / bán hàng online). */
function supplierOut(r: any, role: any) {
  const o = { ...r, active: !!r.active };
  if (!can(role, "debt.view")) { delete o.bankCode; delete o.bankAccount; delete o.bankHolder; }
  return o;
}
const normPhone = (p: string | null | undefined) => (p ?? "").replace(/[\s.\-()]/g, "");

async function supplierDuplicates(db: D1Database, b: { phone?: string | null; taxCode?: string | null }, exceptId: number | null) {
  const out: { id: number; code: string; name: string; field: "phone" | "taxCode" }[] = [];
  const phone = normPhone(b.phone);
  if (phone) {
    const r = await db.prepare(`SELECT id, code, name FROM suppliers WHERE REPLACE(REPLACE(REPLACE(phone,' ',''),'.',''),'-','') = ? AND id <> ? LIMIT 3`).bind(phone, exceptId ?? 0).all<any>();
    for (const x of r.results) out.push({ ...x, field: "phone" });
  }
  const tax = (b.taxCode ?? "").trim();
  if (tax) {
    const r = await db.prepare(`SELECT id, code, name FROM suppliers WHERE REPLACE(tax_code,' ','') = ? AND id <> ? LIMIT 3`).bind(tax.replace(/\s/g, ""), exceptId ?? 0).all<any>();
    for (const x of r.results) out.push({ ...x, field: "taxCode" });
  }
  return out;
}
async function checkSupplierGroup(db: D1Database, groupId: number | null | undefined) {
  if (!groupId) return;
  if (!(await db.prepare(`SELECT id FROM supplier_groups WHERE id = ?`).bind(groupId).first())) throw new AppError(422, "invalid_group", "Nhóm nhà cung cấp không tồn tại");
}

const idsParam = z.string().max(2000).transform((v) => [...new Set(v.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100));
productRoutes.get("/suppliers", requirePerm("inventory.view"), async (c) => {
  const q = c.req.query("q")?.trim();
  const { limit, cursor } = pageParams(c);
  const where = ["s.id > ?"];
  const binds: unknown[] = [cursor];
  if (q) {
    where.push("(s.name LIKE ? OR s.code LIKE ? OR s.phone LIKE ? OR s.tax_code LIKE ?)");
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  // DX-5: bộ chọn (phiếu nhập, PO) chỉ lấy NCC đang giao dịch bằng ?activeOnly=1; mặc định vẫn trả cả NCC ngừng (kèm cờ active) cho màn quản lý
  if (c.req.query("activeOnly") === "1") where.push("s.active = 1");
  if (c.req.query("kind") === "goods" || c.req.query("kind") === "service") (where.push("s.kind = ?"), binds.push(c.req.query("kind")));
  if (c.req.query("groupId")) (where.push("s.group_id = ?"), binds.push(Number(c.req.query("groupId"))));
  // ids=1,2,3: lấy đúng các NCC (ô chọn NCC hiển thị NCC đã chọn dù không nằm trong kết quả tìm gần nhất)
  const rawIds = c.req.query("ids");
  if (rawIds != null) {
    const ids = idsParam.parse(rawIds);
    where.push(ids.length ? `s.id ${IN_J}` : "0");
    if (ids.length) binds.push(jarr(ids));
  }
  const role = c.get("user").role;
  const { results } = await c.env.DB.prepare(`${supplierSel} WHERE ${where.join(" AND ")} ORDER BY s.id LIMIT ?`).bind(...binds, limit + 1).all<any>();
  return c.json({ items: results.slice(0, limit).map((r) => supplierOut(r, role)), nextCursor: results.length > limit ? results[limit - 1].id : null });
});
productRoutes.post("/suppliers", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, supplierBody);
  await checkSupplierGroup(db, b.groupId);
  if (!b.allowDuplicate) {
    const dup = await supplierDuplicates(db, b, null);
    if (dup.length) throw conflict("duplicate_supplier_contact", "Số điện thoại hoặc mã số thuế đã có ở nhà cung cấp khác", { duplicates: dup });
  }
  const code = b.code ?? (await nextCode(db, "NCC"));
  await guarded(
    () =>
      db.batch([
        db
          .prepare(
            `INSERT INTO suppliers(code, name, phone, address, tax_code, payment_terms_days, active, group_id, kind, contact_name, zalo, email, bank_code, bank_account, bank_holder, note, early_pay_days, early_pay_discount_bp, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
          )
          .bind(code, b.name, b.phone ?? null, b.address ?? null, b.taxCode ?? null, b.paymentTermsDays, b.active ? 1 : 0, b.groupId ?? null, b.kind, b.contactName ?? null, b.zalo ?? null, b.email ?? null, b.bankCode ?? null, b.bankAccount ?? null, b.bankHolder ?? null, b.note ?? null, b.earlyPayDays ?? null, b.earlyPayDiscountBp ?? null),
        auditStmt(c, { action: "supplier.create", entity: "supplier", entityId: code, after: { ...b, code, bankAccount: b.bankAccount ? "***" : null } }),
      ]),
    "Mã nhà cung cấp đã tồn tại",
  );
  const row = await db.prepare(`${supplierSel} WHERE s.code = ?`).bind(code).first<any>();
  return c.json(supplierOut(row, c.get("user").role), 201);
});
productRoutes.put("/suppliers/:id", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, supplierBody.omit({ code: true }));
  const cur = await db.prepare(`${supplierSel} WHERE s.id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  await checkSupplierGroup(db, b.groupId);
  if (!b.allowDuplicate) {
    const dup = await supplierDuplicates(db, b, id);
    if (dup.length) throw conflict("duplicate_supplier_contact", "Số điện thoại hoặc mã số thuế đã có ở nhà cung cấp khác", { duplicates: dup });
  }
  const { allowDuplicate: _ad, ...rest } = b;
  void _ad;
  await db.batch([
    db
      .prepare(
        `UPDATE suppliers SET name=?, phone=?, address=?, tax_code=?, payment_terms_days=?, active=?, group_id=?, kind=?, contact_name=?, zalo=?, email=?, bank_code=?, bank_account=?, bank_holder=?, note=?, early_pay_days=?, early_pay_discount_bp=? WHERE id=?`,
      )
      .bind(b.name, b.phone ?? null, b.address ?? null, b.taxCode ?? null, b.paymentTermsDays, b.active ? 1 : 0, b.groupId ?? null, b.kind, b.contactName ?? null, b.zalo ?? null, b.email ?? null, b.bankCode ?? null, b.bankAccount ?? null, b.bankHolder ?? null, b.note ?? null, b.earlyPayDays ?? null, b.earlyPayDiscountBp ?? null, id),
    // đổi MST khi đã có hoá đơn: lịch sử giữ trong nhật ký (edge case 16)
    auditStmt(c, { action: "supplier.update", entity: "supplier", entityId: id, before: { ...cur, bankAccount: cur.bankAccount ? "***" : null }, after: { ...rest, bankAccount: rest.bankAccount ? "***" : null } }),
  ]);
  const row = await db.prepare(`${supplierSel} WHERE s.id = ?`).bind(id).first<any>();
  return c.json(supplierOut(row, c.get("user").role));
});

productRoutes.get("/locations", requirePerm("inventory.view"), async (c) => {
  const { results } = await c.env.DB
    .prepare(`SELECT id, store_id AS storeId, code, name, sellable FROM locations ORDER BY id`)
    .all<any>();
  return c.json({ items: results.map((r) => ({ ...r, sellable: !!r.sellable })), nextCursor: null });
});
