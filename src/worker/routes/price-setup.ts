import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { guarded, parseBody } from "../services/http";
import { getSettingInt } from "../services/settings";
import { groupIdsWithChildren } from "../services/product-meta";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import { looksLikeFormula, normHeader, parseImportFile, IMPORT_MAX_ROWS } from "../services/import-parse";
import { listAppliesAt } from "../lib/price-schedule";
import { vnDate } from "../lib/time";
import { applyBulkPrices, formulaPrice } from "./prices";
import { readUpload } from "./imports";

/**
 * Thiết lập giá kiểu KiotViet: lưới hàng × bảng giá (nhiều bảng cạnh nhau), thêm / bỏ hàng khỏi bảng, đặt giá theo công thức,
 * xoá bảng giá (chỉ khi chưa phát sinh giao dịch), xuất / nhập Excel. Mọi ghi giá đều đi qua applyBulkPrices (lịch sử, duyệt, biên tối thiểu).
 * Danh sách id luôn truyền qua json_each (D1 giới hạn 100 tham số).
 */
export const priceSetupRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

const ids = (a: number[]) => JSON.stringify(a);
const csvIds = (s: string | undefined, max: number) => [...new Set((s ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
const CHUNK = 200;
const MAX_PRODUCTS = 5000;

type ListRow = {
  id: number; name: string; kind: string; channel: string; priority: number; active: number; version: number;
  base_list_id: number | null; formula_pct_bp: number; formula_vnd: number; formula_unit: string; formula_base: string; round_to: number; round_mode: "nearest" | "up" | "down";
  auto_follow: number; fill_missing: number; valid_from: string | null; valid_to: string | null; schedule_json: string | null;
};

async function getList(db: D1Database, id: number) {
  const l = await db.prepare(`SELECT * FROM price_lists WHERE id = ?`).bind(id).first<ListRow>();
  if (!l) throw notFound("price_list_not_found", "Không tìm thấy bảng giá");
  return l;
}
const hasFormula = (l: ListRow) => l.formula_base !== "list" || !!l.base_list_id;
/** Bảng giá tự tính theo bảng gốc (tự cập nhật): khoá sửa tay. */
const isLocked = (l: ListRow) => !!l.auto_follow && !!l.base_list_id;

/** Bảng giá "chung" = bảng nền đang áp dụng, ưu tiên kênh all/pos. */
export async function commonList(db: D1Database) {
  return db.prepare(`SELECT id, name FROM price_lists WHERE kind = 'base' AND active = 1 ORDER BY (channel = 'all') DESC, (channel = 'pos') DESC, id LIMIT 1`).first<{ id: number; name: string }>();
}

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

const NOW_PRICE = `pr.status = 'active' AND pr.effective_from <= ?NOW AND (pr.effective_to IS NULL OR pr.effective_to > ?NOW)`;
const AVG_SQL = `(SELECT CASE WHEN SUM(l.qty_on_hand_milli) > 0 THEN SUM(l.unit_cost * l.qty_on_hand_milli) * 1.0 / SUM(l.qty_on_hand_milli) END
                   FROM lots l JOIN locations loc ON loc.id = l.location_id
                  WHERE l.product_id = p.id AND l.status = 'active' AND loc.sellable = 1 AND l.qty_on_hand_milli > 0 AND (l.expires_at IS NULL OR l.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')))`;
const LAST_SQL = `(SELECT unit_cost FROM lots WHERE product_id = p.id ORDER BY received_at DESC, id DESC LIMIT 1)`;

function listMeta(l: ListRow) {
  return {
    id: l.id, name: l.name, kind: l.kind, channel: l.channel, active: !!l.active, locked: isLocked(l), hasFormula: hasFormula(l),
    baseListId: l.base_list_id, formulaBase: l.formula_base, formulaUnit: l.formula_unit, formulaPctBp: l.formula_pct_bp, formulaVnd: l.formula_vnd,
    roundTo: l.round_to, validFrom: l.valid_from, validTo: l.valid_to, hasSchedule: !!l.schedule_json,
    applyingNow: !!l.active && listAppliesAt(l, new Date().toISOString()),
  };
}

// ---------------------------------------------------------------- lưới thiết lập giá
priceSetupRoutes.get("/price-setup/grid", requirePerm("prices.view_sell"), async (c) => {
  const db = c.env.DB;
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const common = await commonList(db);
  const sel = csvIds(c.req.query("lists"), 4);
  const lists: ListRow[] = [];
  for (const id of sel) if (id !== common?.id) lists.push(await getList(db, id));
  const q = c.req.query("q")?.trim();
  const groupId = Number(c.req.query("groupId")) || null;
  const idFilter = csvIds(c.req.query("ids"), 500);
  const scope = c.req.query("scope") === "in" ? "in" : c.req.query("scope") === "out" ? "out" : "all";
  const page = Math.max(1, Number(c.req.query("page")) || 1);
  const pageSize = Math.min(200, Math.max(5, Number(c.req.query("pageSize")) || 20));
  const dir = c.req.query("dir") === "desc" ? "DESC" : "ASC";
  const sort = c.req.query("sort") ?? "sku";
  const now = new Date().toISOString();

  const where = ["p.active = 1", "p.merged_into IS NULL", "p.kind = 'goods'"];
  const binds: unknown[] = [];
  if (q) { where.push(`(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')`); const l = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`; binds.push(l, l); }
  if (groupId) { where.push(`p.group_id IN (SELECT value FROM json_each(?))`); binds.push(ids(await groupIdsWithChildren(db, groupId))); }
  if (idFilter.length) { where.push(`p.id IN (SELECT value FROM json_each(?))`); binds.push(ids(idFilter)); }
  const inList = (listId: number) => `EXISTS (SELECT 1 FROM prices pr WHERE pr.product_id = p.id AND pr.price_list_id = ${listId} AND ${NOW_PRICE.replaceAll("?NOW", "?")})`;
  if (scope !== "all" && lists[0]) { where.push(scope === "in" ? inList(lists[0].id) : `NOT ${inList(lists[0].id)}`); binds.push(now, now); }
  const total = (await db.prepare(`SELECT COUNT(*) n FROM products p WHERE ${where.join(" AND ")}`).bind(...binds).first<{ n: number }>())?.n ?? 0;

  let order = "p.sku";
  const orderBinds: unknown[] = [];
  const listPriceSql = (id: number) => `(SELECT pr.unit_price FROM prices pr WHERE pr.product_id = p.id AND pr.price_list_id = ${id} AND ${NOW_PRICE.replaceAll("?NOW", "?")} ORDER BY pr.effective_from DESC, pr.id DESC LIMIT 1)`;
  if (sort === "name") order = "p.name COLLATE NOCASE";
  else if (sort === "cost" && seeCost) order = `${AVG_SQL}`;
  else if (sort === "lastCost" && seeCost) order = LAST_SQL;
  else if (sort === "base" && common) { order = listPriceSql(common.id); orderBinds.push(now, now); }
  else if (/^l\d+$/.test(sort) && lists.some((l) => `l${l.id}` === sort)) { order = listPriceSql(Number(sort.slice(1))); orderBinds.push(now, now); }
  const { results: prods } = await db
    .prepare(`SELECT p.id, p.sku, p.name, p.base_unit, g.name AS group_name FROM products p LEFT JOIN product_groups g ON g.id = p.group_id WHERE ${where.join(" AND ")} ORDER BY (${order}) IS NULL, ${order} ${dir}, p.id LIMIT ? OFFSET ?`)
    .bind(...binds, ...orderBinds, ...orderBinds, pageSize, (page - 1) * pageSize)
    .all<any>();
  const pids = prods.map((p) => p.id);
  const lp = await listPrices(db, [...(common ? [common.id] : []), ...lists.map((l) => l.id)], pids, now);
  const costs = seeCost ? await costMaps(db, pids) : null;
  const items = prods.map((p) => {
    const prices: Record<string, { price: number; priceId: number } | null> = {};
    for (const l of lists) { const v = lp.get(l.id)?.get(p.id); prices[String(l.id)] = v ? { price: v.price, priceId: v.id } : null; }
    return {
      productId: p.id, sku: p.sku, name: p.name, baseUnit: p.base_unit, groupName: p.group_name,
      basePrice: common ? lp.get(common.id)?.get(p.id)?.price ?? null : null, prices,
      ...(costs ? { avgCost: costs.avg.get(p.id) ?? null, lastCost: costs.last.get(p.id) ?? null } : {}),
    };
  });
  const minBp = seeCost ? await getSettingInt(db, "prices.min_margin_bp", 0) : undefined;
  const allLists = (await db.prepare(`SELECT * FROM price_lists ORDER BY priority DESC, id`).all<ListRow>()).results;
  return c.json({ common: common ?? null, lists: lists.map(listMeta), allLists: allLists.map(listMeta), total, page, pageSize, minMarginBp: minBp, canCost: seeCost, items });
});

// ---------------------------------------------------------------- công thức dùng chung
const formulaSpec = z.object({
  base: z.enum(["current", "list", "cost", "last_cost"]),
  baseListId: z.number().int().positive().optional(),
  sign: z.enum(["+", "-"]).default("+"),
  amount: z.number().min(0).max(1_000_000_000),
  unit: z.enum(["pct", "vnd"]),
  roundTo: z.number().int().min(0).max(1_000_000).optional(),
  roundMode: z.enum(["nearest", "up", "down"]).optional(),
});
type Spec = z.infer<typeof formulaSpec>;

async function computeFromSpec(c: Ctx, list: ListRow, spec: Spec, productIds: number[]) {
  const db = c.env.DB;
  if ((spec.base === "cost" || spec.base === "last_cost") && !can(c.get("user").role, "prices.view_cost")) throw forbidden("cost_forbidden", "Công thức theo giá vốn cần quyền xem giá vốn");
  if (spec.base === "list" && !spec.baseListId) throw new AppError(422, "no_base_list", "Chọn bảng giá gốc", { fields: { baseListId: "Chọn bảng giá" } });
  const srcList = spec.base === "current" ? list.id : spec.base === "list" ? spec.baseListId! : 0;
  if (spec.base === "list" && spec.baseListId === list.id) throw new AppError(422, "validation_error", "Bảng giá không thể lấy chính nó làm gốc");
  const src = srcList ? (await listPrices(db, [srcList], productIds)).get(srcList) ?? new Map() : new Map();
  const costs = spec.base === "cost" || spec.base === "last_cost" ? await costMaps(db, productIds) : null;
  const signed = spec.sign === "-" ? -spec.amount : spec.amount;
  const out: { productId: number; basePrice: number; unitPrice: number }[] = [];
  for (const pid of productIds) {
    const base = costs ? (spec.base === "cost" ? costs.avg.get(pid) : costs.last.get(pid)) : src.get(pid)?.price;
    if (base == null) continue;
    const unitPrice = spec.unit === "pct" ? formulaPrice(base, Math.round(signed * 100), spec.roundTo ?? list.round_to, spec.roundMode ?? list.round_mode) : formulaPrice(base, 0, spec.roundTo ?? list.round_to, spec.roundMode ?? list.round_mode, Math.round(signed));
    out.push({ productId: pid, basePrice: base, unitPrice });
  }
  return out;
}

/** Công thức đã lưu trong bảng giá → spec. */
function listSpec(l: ListRow): Spec | null {
  if (l.formula_base === "list" && !l.base_list_id) return null;
  const v = l.formula_unit === "vnd" ? l.formula_vnd : l.formula_pct_bp / 100;
  return { base: l.formula_base === "list" ? "list" : (l.formula_base as "cost" | "last_cost"), baseListId: l.base_list_id ?? undefined, sign: v < 0 ? "-" : "+", amount: Math.abs(v), unit: l.formula_unit as "pct" | "vnd" };
}

/** Ghi giá theo lô ≤ CHUNK; hàng chạm biên tối thiểu bị bỏ qua (trừ khi được bỏ qua kèm lý do). */
async function applyItems(c: Ctx, listId: number, items: { productId: number; unitPrice: number }[], note: string, overrideMargin?: boolean) {
  let status: "active" | "pending_approval" = "active";
  const skipped: any[] = [];
  let applied = 0;
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    const r: any = await applyBulkPrices(c, { priceListId: listId, items: chunk, note, overrideMargin }, { skipBlocked: !overrideMargin });
    if (r.status === "pending_approval") status = "pending_approval";
    const sk = r.skipped ?? [];
    skipped.push(...sk);
    applied += chunk.length - sk.length;
  }
  return { status, applied, skipped };
}

async function productScope(db: D1Database, b: { productIds?: number[]; groupId?: number; all?: boolean; q?: string }) {
  if (b.productIds?.length) return b.productIds;
  const where = ["p.active = 1", "p.merged_into IS NULL", "p.kind = 'goods'"];
  const binds: unknown[] = [];
  if (b.groupId) { where.push(`p.group_id IN (SELECT value FROM json_each(?))`); binds.push(ids(await groupIdsWithChildren(db, b.groupId))); }
  else if (!b.all && !b.q) return [];
  if (b.q) { where.push(`(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')`); const l = `%${b.q.replace(/[\\%_]/g, (m) => "\\" + m)}%`; binds.push(l, l); }
  const { results } = await db.prepare(`SELECT p.id FROM products p WHERE ${where.join(" AND ")} ORDER BY p.id LIMIT ${MAX_PRODUCTS}`).bind(...binds).all<{ id: number }>();
  return results.map((r) => r.id);
}

const scopeFields = {
  productIds: z.array(z.number().int().positive()).max(500).optional(),
  groupId: z.number().int().positive().optional(),
  all: z.boolean().optional(),
  q: z.string().trim().max(100).optional(),
};
const noteField = { note: z.string().trim().max(300).optional(), overrideMargin: z.boolean().optional() };

const resultOut = (r: { status: string; applied: number; skipped: any[] }, extra: object = {}) => ({ status: r.status, applied: r.applied, skipped: r.skipped, ...extra });

// ---------------------------------------------------------------- thêm hàng vào bảng giá
/** Thêm hàng (từng hàng / cả nhóm / tất cả / theo ô tìm). Giá khởi tạo: công thức của bảng (nếu có), không thì bằng "Bảng giá chung". */
priceSetupRoutes.post("/price-lists/:id/products", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await getList(db, id);
  const b = await parseBody(c, z.object({ ...scopeFields, ...noteField }));
  const scope = await productScope(db, b);
  if (!scope.length) throw new AppError(422, "validation_error", "Chọn hàng, nhóm hàng hoặc tất cả để thêm");
  const common = await commonList(db);
  const spec = listSpec(list);
  if (!spec && (!common || common.id === id)) throw new AppError(422, "no_base_list", "Không có bảng giá chung để lấy giá khởi tạo");
  // đã có giá → bỏ qua
  const have = (await listPrices(db, [id], scope)).get(id) ?? new Map();
  const todo = scope.filter((p) => !have.has(p));
  const calc = spec ? await computeFromSpec(c, list, { ...spec, base: spec.base === "current" ? "list" : spec.base }, todo) : [];
  let items: { productId: number; unitPrice: number }[];
  if (spec) items = calc.map((x) => ({ productId: x.productId, unitPrice: x.unitPrice }));
  else {
    const bp = (await listPrices(db, [common!.id], todo)).get(common!.id) ?? new Map();
    items = todo.filter((p) => bp.has(p)).map((p) => ({ productId: p, unitPrice: bp.get(p)!.price }));
  }
  const noSource = todo.length - items.length;
  if (!items.length) return c.json({ status: "active", added: 0, existing: scope.length - todo.length, noSource, skipped: [] });
  const r = await applyItems(c, id, items, b.note ?? `Thêm vào bảng giá ${list.name}`, b.overrideMargin);
  return c.json({ status: r.status, added: r.applied, existing: scope.length - todo.length, noSource, skipped: r.skipped }, 201);
});

/** Bỏ hàng khỏi bảng giá: đóng hiệu lực dòng giá hiện hành (lịch sử giữ nguyên). */
priceSetupRoutes.post("/price-lists/:id/remove-products", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await getList(db, id);
  const b = await parseBody(c, z.object({ productIds: z.array(z.number().int().positive()).max(500).optional(), all: z.boolean().optional() }));
  if (!b.productIds?.length && !b.all) throw new AppError(422, "validation_error", "Chọn hàng cần bỏ khỏi bảng giá");
  if (b.all && list.kind === "base") throw conflict("base_list_protected", "Không xoá toàn bộ giá của bảng giá nền");
  const now = new Date().toISOString();
  const pl = b.all ? [] : [ids(b.productIds!)];
  const cond = `price_list_id = ?2 ${b.all ? "" : "AND product_id IN (SELECT value FROM json_each(?3))"} AND status = 'active' AND (effective_to IS NULL OR effective_to > ?1)`;
  const cnt = (await db.prepare(`SELECT COUNT(DISTINCT product_id) n FROM prices WHERE ${cond}`).bind(now, id, ...pl).first<{ n: number }>())?.n ?? 0;
  if (!cnt) return c.json({ removed: 0 });
  await guarded(() =>
    db.batch([
      // dòng giá hiện hành đóng lại; dòng hẹn tương lai thành khoảng rỗng
      db.prepare(`UPDATE prices SET effective_to = CASE WHEN effective_from > ?1 THEN effective_from ELSE ?1 END WHERE ${cond}`).bind(now, id, ...pl),
      auditStmt(c, { action: "price_list.remove_products", entity: "price_list", entityId: id, after: { count: cnt, all: !!b.all, productIds: b.productIds?.slice(0, 50) } }),
    ]),
  );
  return c.json({ removed: cnt });
});

// ---------------------------------------------------------------- đặt giá theo công thức
/** "Đặt giá theo công thức": Giá mới = [Giá hiện tại | Giá vốn | Giá nhập cuối | bảng giá khác] ± số tiền / %. Một hàng hoặc mọi hàng trong bảng giá. */
priceSetupRoutes.post("/price-lists/:id/formula-set", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await getList(db, id);
  if (isLocked(list)) throw conflict("formula_locked", "Bảng giá đang tự cập nhật theo bảng gốc, không đặt giá tay được");
  const b = await parseBody(c, z.object({ spec: formulaSpec, productIds: z.array(z.number().int().positive()).max(500).optional(), allInList: z.boolean().optional(), preview: z.boolean().optional(), ...noteField }));
  let scope = b.productIds ?? [];
  if (b.allInList) {
    const { results } = await db.prepare(`SELECT DISTINCT product_id AS id FROM prices WHERE price_list_id = ? AND status = 'active' AND (effective_to IS NULL OR effective_to > ?) LIMIT ${MAX_PRODUCTS}`).bind(id, new Date().toISOString()).all<{ id: number }>();
    scope = results.map((r) => r.id);
  }
  if (!scope.length) throw new AppError(422, "validation_error", "Chưa có hàng nào để đặt giá");
  const calc = await computeFromSpec(c, list, b.spec, scope);
  if (b.preview) return c.json({ items: calc.slice(0, 200), count: calc.length });
  if (!calc.length) throw new AppError(422, "nothing_to_apply", "Không tính được giá nào (hàng chưa có giá gốc / giá vốn)");
  const r = await applyItems(c, id, calc.map((x) => ({ productId: x.productId, unitPrice: x.unitPrice })), b.note ?? "Đặt giá theo công thức", b.overrideMargin);
  return c.json(resultOut(r, { requested: calc.length }), r.status === "active" ? 201 : 202);
});

/** Tính lại mọi giá đang có của bảng giá theo công thức đã lưu (sau khi sửa công thức). */
priceSetupRoutes.post("/price-lists/:id/recalc", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await getList(db, id);
  const spec = listSpec(list);
  if (!spec) throw new AppError(422, "no_base_list", "Bảng giá chưa có công thức");
  const b = await parseBody(c, z.object({ ...noteField }).default({}));
  const { results } = await db.prepare(`SELECT DISTINCT product_id AS id FROM prices WHERE price_list_id = ? AND status = 'active' AND (effective_to IS NULL OR effective_to > ?) LIMIT ${MAX_PRODUCTS}`).bind(id, new Date().toISOString()).all<{ id: number }>();
  const cur = (await listPrices(db, [id], results.map((r) => r.id))).get(id) ?? new Map();
  const calc = (await computeFromSpec(c, list, spec, results.map((r) => r.id))).filter((x) => cur.get(x.productId)?.price !== x.unitPrice);
  if (!calc.length) return c.json({ status: "active", applied: 0, skipped: [] });
  const r = await applyItems(c, id, calc.map((x) => ({ productId: x.productId, unitPrice: x.unitPrice })), b.note ?? "Tính lại theo công thức bảng giá", b.overrideMargin);
  return c.json(resultOut(r), r.status === "active" ? 201 : 202);
});

// ---------------------------------------------------------------- xoá bảng giá
/** Chỉ xoá khi chưa phát sinh giao dịch (không có dòng đơn dùng bảng giá, không là bảng gốc của bảng khác, không còn giá chờ duyệt / gợi ý giá). */
priceSetupRoutes.delete("/price-lists/:id", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const list = await getList(db, id);
  if (list.kind === "base") {
    const other = await db.prepare(`SELECT COUNT(*) n FROM price_lists WHERE kind = 'base' AND active = 1 AND id <> ?`).bind(id).first<{ n: number }>();
    if (list.active && !other?.n) throw conflict("last_base_price_list", "Phải còn ít nhất một bảng giá nền đang dùng");
  }
  const used = await db.prepare(`SELECT 1 x FROM order_lines WHERE price_list_id = ? LIMIT 1`).bind(id).first();
  if (used) throw conflict("price_list_used", "Bảng giá đã phát sinh giao dịch bán hàng nên không xoá được. Hãy chuyển sang \"Chưa áp dụng\" để ngừng dùng.", { hint: "deactivate" });
  const child = await db.prepare(`SELECT name FROM price_lists WHERE base_list_id = ? LIMIT 1`).bind(id).first<{ name: string }>();
  if (child) throw conflict("price_list_is_base", `Bảng giá đang là bảng gốc của "${child.name}". Hãy đổi công thức của bảng đó trước.`);
  const pend = await db.prepare(`SELECT 1 x FROM prices WHERE price_list_id = ? AND status = 'pending' LIMIT 1`).bind(id).first();
  if (pend) throw conflict("price_list_pending", "Bảng giá còn giá chờ duyệt, hãy xử lý trước khi xoá");
  const sug = await db.prepare(`SELECT 1 x FROM price_suggestions WHERE price_list_id = ? LIMIT 1`).bind(id).first();
  if (sug) throw conflict("price_list_used", "Bảng giá đã có gợi ý giá liên quan nên không xoá được. Hãy chuyển sang \"Chưa áp dụng\".", { hint: "deactivate" });
  await guarded(() =>
    db.batch([
      db.prepare(`DELETE FROM prices WHERE price_list_id = ?`).bind(id),
      db.prepare(`DELETE FROM price_lists WHERE id = ?`).bind(id),
      auditStmt(c, { action: "price_list.delete", entity: "price_list", entityId: id, before: { name: list.name, kind: list.kind } }),
    ]),
  );
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- bảng giá áp dụng được (POS)
/** Bảng giá đang áp dụng được ở thời điểm này theo kênh / khách; `current` = bảng thắng ưu tiên. Dùng cho ô "Bảng giá" ở POS. */
priceSetupRoutes.get("/price-lists/applicable", requirePerm("prices.view_sell"), async (c) => {
  const db = c.env.DB;
  const q = z.object({ channel: z.enum(["pos", "online", "b2b"]).default("pos"), customerId: z.coerce.number().int().positive().optional() }).parse(c.req.query());
  let group: number | null = null;
  if (q.customerId) group = (await db.prepare(`SELECT customer_group_id g FROM customers WHERE id = ?`).bind(q.customerId).first<{ g: number | null }>())?.g ?? null;
  const at = new Date().toISOString();
  const { results } = await db
    .prepare(`SELECT * FROM price_lists WHERE active = 1 AND channel IN (?1, 'all') AND (customer_id IS NULL OR customer_id = ?2) ORDER BY priority DESC, id`)
    .bind(q.channel, q.customerId ?? null)
    .all<ListRow & { customer_group_id: number | null }>();
  const ok = results.filter((l) => listAppliesAt(l, at));
  const auto = ok.find((l) => l.customer_group_id == null || l.customer_group_id === group);
  return c.json({ items: ok.filter((l) => l.kind !== "customer").map((l) => ({ id: l.id, name: l.name, kind: l.kind, priority: l.priority })), current: auto ? { id: auto.id, name: auto.name } : null });
});

// ---------------------------------------------------------------- Excel
const HEAD_SKU = ["mahang", "mahanghoa", "sku", "ma"];
const HEAD_NAME = ["tenhang", "tenhanghoa", "ten"];

priceSetupRoutes.get("/price-setup/export", requirePerm("prices.view_sell"), async (c) => {
  const db = c.env.DB;
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const common = await commonList(db);
  const sel = csvIds(c.req.query("lists"), 10);
  const lists: ListRow[] = [];
  for (const id of sel) if (id !== common?.id) lists.push(await getList(db, id));
  const where = ["p.active = 1", "p.merged_into IS NULL", "p.kind = 'goods'"];
  const binds: unknown[] = [];
  const q = c.req.query("q")?.trim();
  if (q) { const l = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`; where.push(`(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')`); binds.push(l, l); }
  const groupId = Number(c.req.query("groupId")) || null;
  if (groupId) { where.push(`p.group_id IN (SELECT value FROM json_each(?))`); binds.push(ids(await groupIdsWithChildren(db, groupId))); }
  const { results: prods } = await db.prepare(`SELECT p.id, p.sku, p.name FROM products p WHERE ${where.join(" AND ")} ORDER BY p.sku LIMIT ${MAX_PRODUCTS}`).bind(...binds).all<any>();
  const pids = prods.map((p) => p.id);
  const lp = await listPrices(db, [...(common ? [common.id] : []), ...lists.map((l) => l.id)], pids);
  const costs = seeCost ? await costMaps(db, pids) : null;
  const columns = [
    { header: "Mã hàng", width: 16 }, { header: "Tên hàng", width: 38 },
    ...(costs ? [{ header: "Giá vốn", type: "money" as const, width: 14 }, { header: "Giá nhập cuối", type: "money" as const, width: 14 }] : []),
    ...(common ? [{ header: common.name, type: "money" as const, width: 16 }] : []),
    ...lists.map((l) => ({ header: l.name, type: "money" as const, width: 16 })),
  ];
  const rows = prods.map((p) => [
    p.sku, p.name,
    ...(costs ? [costs.avg.get(p.id) ?? null, costs.last.get(p.id) ?? null] : []),
    ...(common ? [lp.get(common.id)?.get(p.id)?.price ?? null] : []),
    ...lists.map((l) => lp.get(l.id)?.get(p.id)?.price ?? null),
  ]);
  const bytes = buildXlsx([{ name: "Thiết lập giá", columns, rows }]);
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="thiet-lap-gia-${vnDate()}.xlsx"`, "cache-control": "no-store" } });
});

priceSetupRoutes.get("/price-setup/template.xlsx", requirePerm("prices.setup"), async (c) => {
  const db = c.env.DB;
  const common = await commonList(db);
  const lists = (await db.prepare(`SELECT name FROM price_lists WHERE active = 1 AND auto_follow = 0 ORDER BY priority DESC, id LIMIT 5`).all<{ name: string }>()).results;
  const names = lists.map((l) => l.name);
  const columns = [{ header: "Mã hàng", width: 16 }, { header: "Tên hàng (tham khảo)", width: 34 }, ...names.map((n) => ({ header: n, type: "money" as const, width: 16 }))];
  const rows = [["SP000001", "Ví dụ: Cam sành loại 1", ...names.map((_, i) => 35000 + i * 5000)], ["SP000002", "Ví dụ: Táo Mỹ", ...names.map((_, i) => 80000 + i * 5000)]];
  const guide = buildXlsx([
    { name: "Giá", columns, rows },
    { name: "Hướng dẫn", columns: [{ header: "Cách nhập", width: 100 }], rows: [
      ["Cột \"Mã hàng\" bắt buộc. Mỗi cột còn lại có tên TRÙNG tên một bảng giá sẽ ghi đè giá của bảng đó theo mã hàng."],
      ["Ô trống = giữ nguyên giá. Giá là số nguyên đồng (VD 35000 hoặc 35.000). Không dùng công thức Excel."],
      ["Bảng giá đang tự cập nhật theo bảng gốc bị khoá, cột đó được bỏ qua. Giá thấp hơn biên lãi tối thiểu bị bỏ qua và báo ở kết quả."],
      [`Bảng giá hiện có: ${[common?.name, ...names].filter(Boolean).join(", ")}`],
    ] },
  ]);
  void common;
  return new Response(guide as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="mau-nhap-gia.xlsx"`, "cache-control": "no-store" } });
});

const parseMoney = (s: string): number | "bad" | null => {
  const t = s.replace(/[\s₫đ]/gi, "");
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  if (/^\d+[.,]0+$/.test(t)) return Number(t.replace(/[.,]0+$/, ""));
  return "bad";
};

async function analyzePriceImport(c: Ctx, bytes: Uint8Array, filename: string, onlyListId?: number) {
  const db = c.env.DB;
  const sheet = parseImportFile(bytes, filename);
  if (sheet.rows.length > IMPORT_MAX_ROWS) throw new AppError(422, "too_many_rows", `Tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần nhập`);
  const hn = sheet.header.map(normHeader);
  const skuCol = hn.findIndex((h) => HEAD_SKU.includes(h));
  if (skuCol < 0) throw new AppError(422, "missing_columns", "File thiếu cột \"Mã hàng\"");
  const all = (await db.prepare(`SELECT * FROM price_lists`).all<ListRow>()).results;
  const common = await commonList(db);
  const byName = new Map(all.map((l) => [normHeader(l.name), l]));
  const colLists: { col: number; list: ListRow; locked: boolean }[] = [];
  const ignored: string[] = [];
  const warnings: string[] = [];
  hn.forEach((h, col) => {
    if (col === skuCol || HEAD_NAME.includes(h) || !sheet.header[col]) return;
    const l = byName.get(h);
    if (!l) { ignored.push(sheet.header[col]); return; }
    if (onlyListId && l.id !== onlyListId) { ignored.push(sheet.header[col]); return; }
    if (isLocked(l)) { warnings.push(`Cột "${l.name}" đang tự cập nhật theo bảng gốc nên bị bỏ qua`); return; }
    colLists.push({ col, list: l, locked: false });
  });
  if (!colLists.length) throw new AppError(422, "missing_columns", `File không có cột bảng giá nào khớp tên (bảng giá hiện có: ${all.map((l) => l.name).join(", ")})`);
  const skus = [...new Set(sheet.rows.map((r) => (r.cells[skuCol] ?? "").trim()).filter(Boolean))];
  const prod = new Map<string, { id: number; name: string }>();
  if (skus.length) for (const r of (await db.prepare(`SELECT id, sku, name FROM products WHERE sku IN (SELECT value FROM json_each(?)) AND merged_into IS NULL`).bind(JSON.stringify(skus)).all<any>()).results) prod.set(r.sku, { id: r.id, name: r.name });
  const seen = new Set<string>();
  const rows: { line: number; sku: string; name: string; errors: string[]; changes: { listId: number; listName: string; price: number }[] }[] = [];
  for (const r of sheet.rows) {
    const sku = (r.cells[skuCol] ?? "").trim();
    if (!sku && r.cells.every((x) => !x?.trim())) continue;
    const row = { line: r.line, sku, name: "", errors: [] as string[], changes: [] as { listId: number; listName: string; price: number }[] };
    rows.push(row);
    if (!sku) { row.errors.push("Thiếu mã hàng"); continue; }
    const p = prod.get(sku);
    if (!p) { row.errors.push("Không tìm thấy mã hàng"); continue; }
    row.name = p.name;
    if (seen.has(sku)) { row.errors.push("Mã hàng bị lặp trong file"); continue; }
    seen.add(sku);
    for (const cl of colLists) {
      const raw = (r.cells[cl.col] ?? "").trim();
      if (!raw) continue;
      if (sheet.formulas.has(`${r.line}:${cl.col}`) || looksLikeFormula(raw)) { row.errors.push(`${cl.list.name}: ô công thức không được chấp nhận`); continue; }
      const v = parseMoney(raw);
      if (v === "bad" || v === null) { row.errors.push(`${cl.list.name}: giá "${raw}" không hợp lệ`); continue; }
      if (v > 1_000_000_000) { row.errors.push(`${cl.list.name}: giá quá lớn`); continue; }
      row.changes.push({ listId: cl.list.id, listName: cl.list.name, price: v });
    }
    if (!row.changes.length && !row.errors.length) warnings.push(`Dòng ${r.line} (${sku}): không có giá để ghi`);
  }
  void common;
  return { rows, ignoredColumns: ignored, warnings, listNames: colLists.map((x) => x.list.name), productIds: new Map([...prod].map(([k, v]) => [k, v.id])) };
}

priceSetupRoutes.post("/price-setup/import/preview", requirePerm("prices.setup"), async (c) => {
  const { bytes, filename } = await readUpload(c);
  const a = await analyzePriceImport(c, bytes, filename);
  const ok = a.rows.filter((r) => !r.errors.length && r.changes.length);
  return c.json({ filename, lists: a.listNames, ignoredColumns: a.ignoredColumns, warnings: a.warnings.slice(0, 20), summary: { lines: a.rows.length, ok: ok.length, error: a.rows.filter((r) => r.errors.length).length, cells: ok.reduce((s, r) => s + r.changes.length, 0) }, rows: a.rows.slice(0, 300) });
});

/** Nhập ghi đè theo mã hàng. Dòng lỗi bị bỏ, dòng hợp lệ vẫn ghi; qua applyBulkPrices (lịch sử, duyệt, biên tối thiểu). */
priceSetupRoutes.post("/price-setup/import/commit", requirePerm("prices.setup"), async (c) => {
  const { bytes, filename } = await readUpload(c);
  const a = await analyzePriceImport(c, bytes, filename);
  const byList = new Map<number, { name: string; items: { productId: number; unitPrice: number }[] }>();
  for (const r of a.rows) {
    if (r.errors.length) continue;
    const pid = a.productIds.get(r.sku)!;
    for (const ch of r.changes) {
      let e = byList.get(ch.listId);
      if (!e) byList.set(ch.listId, (e = { name: ch.listName, items: [] }));
      e.items.push({ productId: pid, unitPrice: ch.price });
    }
  }
  if (!byList.size) throw new AppError(422, "nothing_to_import", "Không có dòng hợp lệ nào để ghi — hãy sửa các dòng lỗi rồi tải lại", { errors: a.rows.filter((r) => r.errors.length).length });
  let status: "active" | "pending_approval" = "active";
  let applied = 0;
  const skipped: any[] = [];
  for (const [listId, e] of byList) {
    const r = await applyItems(c, listId, e.items, `Nhập từ Excel: ${filename.slice(0, 80)}`);
    if (r.status === "pending_approval") status = "pending_approval";
    applied += r.applied;
    skipped.push(...r.skipped.map((s: any) => ({ ...s, listName: e.name })));
  }
  return c.json({ status, applied, skipped, errors: a.rows.filter((r) => r.errors.length).length, errorRows: a.rows.filter((r) => r.errors.length).slice(0, 50) }, status === "active" ? 201 : 202);
});

/** Sửa giá trực tiếp trong ô lưới Thiết lập giá (chỉ chủ). Đi qua luồng đổi giá chung: lịch sử, duyệt, chặn biên tối thiểu. */
priceSetupRoutes.post("/price-setup/cells", requirePerm("prices.setup"), async (c) => {
  const b = await parseBody(c, z.object({
    priceListId: z.number().int().positive(),
    items: z.array(z.object({ productId: z.number().int().positive(), unitPrice: z.number().int().min(0).max(10_000_000_000) })).min(1).max(500),
    note: z.string().trim().max(300).optional(),
    overrideMargin: z.boolean().optional(),
  }));
  const list = await getList(c.env.DB, b.priceListId);
  if (isLocked(list)) throw conflict("formula_locked", `Bảng giá "${list.name}" tự cập nhật theo bảng giá gốc nên không sửa tay từng giá được. Tắt "Tự động cập nhật" trong bảng giá nếu muốn nhập giá riêng.`);
  const r = await applyBulkPrices(c, b);
  return c.json(r, r.status === "active" ? 201 : 202);
});
