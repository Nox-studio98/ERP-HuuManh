/**
 * Thiết kế giỏ quà (migration 0049): mẫu giỏ + biến thể size, thành phần phân loại, chi phí khác, định giá.
 * Giá vốn chỉ trả cho vai trò có prices.view_cost. Giá bán ghi qua applyBulkPrices (luồng giá có sẵn, có duyệt giá khi cần).
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { guarded, parseBody } from "../services/http";
import { assertStmt } from "../services/guard";
import { availableQty } from "../services/stock";
import { applyBulkPrices } from "./prices";
import {
  EXPIRY_WARN_DAYS, ROUND_STEPS, basePriceList, componentList, componentStock, costBreakdown, extraCostList, getDesign, giftDefaults,
  giftGroup, marginBpOf, pricingConfigOf, retailPriceOf, suggestPrice, type DesignRow,
} from "../services/gift";

export const giftRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toUpperCase().slice(0, 28) || "GQ";

async function storeIdOf(c: Ctx) {
  const db = c.env.DB;
  return c.get("user").storeId ?? (await db.prepare(`SELECT id FROM stores WHERE active=1 ORDER BY id LIMIT 1`).first<{ id: number }>())?.id ?? 1;
}

async function productRow(db: D1Database, id: number) {
  const p = await db.prepare(`SELECT id, sku, name, base_unit, group_id, active FROM products WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy giỏ quà");
  return p;
}

async function uniqueSku(db: D1Database, base: string, taken: Set<string>) {
  for (let i = 0; i < 200; i++) {
    const sku = i === 0 ? base : `${base}-${i + 1}`;
    if (taken.has(sku)) continue;
    const ex = await db.prepare(`SELECT 1 FROM products WHERE sku = ?`).bind(sku).first();
    if (!ex) { taken.add(sku); return sku; }
  }
  throw new AppError(409, "sku_exists", "Không sinh được mã giỏ mới, hãy đặt tên khác");
}

/** Statement tạo sản phẩm giỏ quà mới (kèm mã vạch nội bộ + đơn vị chính), id lấy lại qua sku. */
function newProductStmts(db: D1Database, o: { sku: string; name: string; baseUnit: string; groupName: string }) {
  return [
    db
      .prepare(
        `INSERT INTO products(sku, name, group_id, base_unit, sell_by_weight, origin, shelf_life_days, min_stock_milli, active)
         VALUES (?, ?, (SELECT id FROM product_groups WHERE name = ?), ?, 0, 'Việt Nam', 14, 0, 1)`,
      )
      .bind(o.sku, o.name, o.groupName, o.baseUnit),
    db.prepare(`UPDATE products SET barcode = 'HMP' || substr('00000000' || id, -8) WHERE sku = ? AND barcode IS NULL`).bind(o.sku),
    db.prepare(`INSERT INTO product_units(product_id, unit, factor_milli) SELECT id, ?, 1000 FROM products WHERE sku = ?`).bind(o.baseUnit, o.sku),
  ];
}
const groupStmt = (db: D1Database, name: string) => db.prepare(`INSERT OR IGNORE INTO product_groups(name, target_margin_bp, is_packaging) VALUES (?, 4000, 0)`).bind(name);

/** Giỏ chưa thuộc mẫu nào → tạo mẫu (tên theo giỏ) + dòng thiết kế trong MỘT batch. Trả id mẫu. */
async function ensureTemplate(c: Ctx, p: any, d: DesignRow | null): Promise<number> {
  if (d?.template_id) return d.template_id;
  const db = c.env.DB;
  const taken = await db.prepare(`SELECT 1 FROM gift_templates WHERE name = ?`).bind(p.name).first();
  const name = taken ? `${p.name} #${p.id}` : p.name;
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO gift_templates(name) VALUES (?)`).bind(name),
      db.prepare(`INSERT OR IGNORE INTO gift_designs(product_id, version) VALUES (?, 0)`).bind(p.id),
      db.prepare(`UPDATE gift_designs SET template_id = (SELECT id FROM gift_templates WHERE name = ?) WHERE product_id = ? AND template_id IS NULL`).bind(name, p.id),
      auditStmt(c, { action: "gift.template_create", entity: "gift_template", entityId: name, after: { name, fromProductId: p.id } }),
    ]),
  "Tên mẫu giỏ đã tồn tại");
  const row = await db.prepare(`SELECT template_id FROM gift_designs WHERE product_id = ?`).bind(p.id).first<{ template_id: number }>();
  return row!.template_id;
}

// ---------------------------------------------------------------- danh sách mẫu + biến thể
async function variantSummary(c: Ctx, p: any, d: DesignRow | null, minDefault: number) {
  const db = c.env.DB;
  const role = c.get("user").role;
  const storeId = await storeIdOf(c);
  const out: any = {
    productId: p.id, sku: p.sku, name: p.name, active: !!p.active, sizeLabel: d?.size_label ?? "M", sort: d?.sort ?? 0,
    availableMilli: await availableQty(db, p.id, storeId),
  };
  const price = can(role, "prices.view_sell") || can(role, "prices.view_cost") ? await retailPriceOf(db, p.id) : null;
  if (can(role, "prices.view_sell")) out.price = price;
  if (can(role, "prices.view_cost")) {
    const comps = await componentList(db, p.id);
    const extra = (await extraCostList(db, p.id)).reduce((s, x) => s + x.amount, 0);
    const cost = await costBreakdown(db, comps, extra);
    const real = price != null && cost.total > 0 ? marginBpOf(price, cost.total) : null;
    const min = d?.min_margin_bp ?? minDefault;
    if (can(role, "prices.view_sell")) out.realMarginBp = real;
    out.marginAlert = real != null && real < min;
  }
  return out;
}

giftRoutes.get("/gift/templates", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const def = await giftDefaults(db);
  const g = await giftGroup(db);
  const tpls = (await db.prepare(`SELECT id, name, note, active, version FROM gift_templates WHERE active = 1 ORDER BY name`).all<any>()).results;
  const rows = g
    ? (await db
        .prepare(
          `SELECT p.id, p.sku, p.name, p.active, d.product_id AS d_pid, d.template_id, d.size_label, d.sort, d.pricing_mode, d.margin_bp, d.markup_milli, d.round_to, d.manual_price, d.min_margin_bp, d.version
             FROM products p LEFT JOIN gift_designs d ON d.product_id = p.id
            WHERE p.group_id = ? AND p.merged_into IS NULL AND p.active = 1 ORDER BY COALESCE(d.sort, 0), p.id`,
        )
        .bind(g.id)
        .all<any>()).results
    : [];
  const byTpl = new Map<number | null, any[]>();
  for (const r of rows) {
    const d: DesignRow | null = r.d_pid ? { product_id: r.id, template_id: r.template_id, size_label: r.size_label, sort: r.sort, pricing_mode: r.pricing_mode, margin_bp: r.margin_bp, markup_milli: r.markup_milli, round_to: r.round_to, manual_price: r.manual_price, min_margin_bp: r.min_margin_bp, version: r.version } : null;
    const v = await variantSummary(c, r, d, def.minMarginBp);
    const k = d?.template_id ?? null;
    (byTpl.get(k) ?? byTpl.set(k, []).get(k)!).push(v);
  }
  return c.json({
    templates: tpls.map((t) => ({ id: t.id, name: t.name, note: t.note, version: t.version, variants: byTpl.get(t.id) ?? [] })),
    loose: byTpl.get(null) ?? [],
    defaults: can(c.get("user").role, "prices.view_cost") ? def : undefined,
  });
});

// ---------------------------------------------------------------- chi tiết một giỏ (biến thể)
async function designView(c: Ctx, productId: number) {
  const db = c.env.DB;
  const role = c.get("user").role;
  const seeCost = can(role, "prices.view_cost");
  const seeSell = can(role, "prices.view_sell");
  const p = await productRow(db, productId);
  const d = await getDesign(db, productId);
  const storeId = await storeIdOf(c);
  const comps = await componentList(db, productId);
  const extras = await extraCostList(db, productId);
  const extraTotal = extras.reduce((s, x) => s + x.amount, 0);
  const cost = seeCost ? await costBreakdown(db, comps, extraTotal) : null;
  const now = Date.now();

  let maxQty: number | null = comps.length ? Infinity : 0;
  let limiting: number | null = null;
  let deadline: string | null = null;
  const expiring: { productId: number; name: string; expiresAt: string }[] = [];
  const compViews: any[] = [];
  let retailFruit: number | null = seeSell ? 0 : null;
  for (const cm of comps) {
    const st = await componentStock(db, cm.productId, storeId);
    const can1 = Math.floor(st.availableMilli / cm.qtyMilli);
    if (can1 < (maxQty as number)) { maxQty = can1; limiting = cm.productId; }
    if (st.earliestExpiresAt && (!deadline || st.earliestExpiresAt < deadline)) deadline = st.earliestExpiresAt;
    const soon = !!st.earliestExpiresAt && Date.parse(st.earliestExpiresAt) - now <= EXPIRY_WARN_DAYS * 86400_000;
    if (soon) expiring.push({ productId: cm.productId, name: cm.name, expiresAt: st.earliestExpiresAt! });
    const v: any = { productId: cm.productId, name: cm.name, sku: cm.sku, baseUnit: cm.baseUnit, kind: cm.kind, qtyMilli: cm.qtyMilli, qty: cm.qtyMilli / 1000, availableMilli: st.availableMilli, earliestExpiresAt: st.earliestExpiresAt, expiresSoon: soon };
    if (seeSell) {
      v.retailPrice = await retailPriceOf(db, cm.productId);
      if (cm.kind === "fruit" && v.retailPrice != null) retailFruit! += Math.round((v.retailPrice * cm.qtyMilli) / 1000);
    }
    if (cost) {
      const l = cost.lines.get(cm.productId)!;
      v.unitCost = l.unitCost;
      v.lineCost = l.lineCost;
      v.shareBp = cost.total > 0 ? Math.round((l.lineCost * 10000) / cost.total) : 0;
    }
    compViews.push(v);
  }
  const siblings = d?.template_id
    ? (await db.prepare(`SELECT p.id AS productId, p.name, d.size_label AS sizeLabel FROM gift_designs d JOIN products p ON p.id = d.product_id WHERE d.template_id = ? AND p.active = 1 ORDER BY d.sort, p.id`).bind(d.template_id).all<any>()).results
    : [{ productId: p.id, name: p.name, sizeLabel: d?.size_label ?? "M" }];
  if (seeSell) for (const s of siblings) s.price = await retailPriceOf(db, s.productId);
  const tpl = d?.template_id ? await db.prepare(`SELECT id, name, note, version FROM gift_templates WHERE id = ?`).bind(d.template_id).first<any>() : null;

  const out: any = {
    productId: p.id, sku: p.sku, name: p.name, baseUnit: p.base_unit, version: d?.version ?? 0,
    sizeLabel: d?.size_label ?? "M", template: tpl, variants: siblings,
    components: compViews,
    extraCosts: extras.map((x) => (seeCost ? { id: x.id, name: x.name, amount: x.amount } : { id: x.id, name: x.name })),
    assemble: { maxQty: maxQty === Infinity ? 0 : maxQty, limitingProductId: limiting, expiresAt: deadline, expiringComponents: expiring, availableMilli: await availableQty(db, p.id, storeId) },
  };
  if (cost) {
    const cfg = await pricingConfigOf(db, d);
    const sug = cost.total > 0 && !(cfg.mode === "manual" && cfg.manualPrice == null) ? suggestPrice(cost.total, cfg) : null;
    const currentPrice = await retailPriceOf(db, productId);
    const curMargin = currentPrice != null && cost.total > 0 ? marginBpOf(currentPrice, cost.total) : null;
    const pending = seeSell
      ? await db.prepare(`SELECT id, unit_price AS unitPrice FROM prices WHERE product_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`).bind(productId).first<any>()
      : null;
    out.cost = { fruit: cost.fruit, packaging: cost.packaging, extra: cost.extra, total: cost.total, incomplete: cost.incomplete, computedAt: new Date().toISOString() };
    out.assemble.defaultExtraCostPerBasket = extraTotal;
    out.pricing = {
      ...cfg, suggestion: sug, currentPrice: seeSell ? currentPrice : null, currentMarginBp: seeSell ? curMargin : null,
      belowMin: curMargin != null && curMargin < cfg.effectiveMinMarginBp,
      retailFruitTotal: retailFruit, premium: sug && retailFruit != null ? sug.price - retailFruit : null,
      pendingPrice: pending, canWritePrice: can(role, "prices.write"),
    };
  }
  return out;
}

giftRoutes.get("/gift/designs/:productId", requirePerm("inventory.view"), async (c) => c.json(await designView(c, Number(c.req.param("productId")))));

// ---------------------------------------------------------------- lưu thiết kế (thành phần + chi phí khác + size)
const designBody = z.object({
  version: z.number().int().min(0),
  sizeLabel: z.string().trim().min(1).max(20).optional(),
  components: z.array(z.object({ productId: z.number().int().positive(), qty: z.number().positive().max(100000).optional(), qtyMilli: z.number().int().positive().optional() })
    .refine((x) => (x.qty != null) !== (x.qtyMilli != null), { message: "Cần đúng một trong qty / qtyMilli" })).max(50),
  extraCosts: z.array(z.object({ name: z.string().trim().min(1).max(100), amount: z.number().int().min(0).max(1_000_000_000) })).max(20).optional(),
});

giftRoutes.put("/gift/designs/:productId", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("productId"));
  const b = await parseBody(c, designBody);
  const p = await productRow(db, id);
  if (b.extraCosts && !can(c.get("user").role, "prices.view_cost")) throw new AppError(403, "forbidden", "Không có quyền sửa chi phí khác");
  const seen = new Set<number>();
  for (const cmp of b.components) {
    if (cmp.productId === id) throw new AppError(422, "invalid_component", "Giỏ quà không thể chứa chính nó");
    if (seen.has(cmp.productId)) throw new AppError(422, "duplicate_component", "Thành phần bị trùng", { productId: cmp.productId });
    seen.add(cmp.productId);
    const cp = await db.prepare(`SELECT id, active FROM products WHERE id = ?`).bind(cmp.productId).first<any>();
    if (!cp) throw notFound("product_not_found", "Không tìm thấy thành phần");
    if (!cp.active) throw new AppError(422, "product_not_found", "Thành phần đã ngừng bán", { productId: cmp.productId });
  }
  const cur = await getDesign(db, id);
  if ((cur?.version ?? 0) !== b.version) throw conflict("version_conflict", "Giỏ đã được người khác cập nhật, hãy tải lại", { currentVersion: cur?.version ?? 0 });
  if (b.sizeLabel && cur?.template_id) {
    const dup = await db.prepare(`SELECT 1 FROM gift_designs WHERE template_id = ? AND product_id <> ? AND lower(size_label) = lower(?)`).bind(cur.template_id, id, b.sizeLabel).first();
    if (dup) throw conflict("size_exists", "Mẫu này đã có biến thể cùng size");
  }
  const u = c.get("user");
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO gift_designs(product_id, version) SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM gift_designs WHERE product_id = ?)`).bind(id, id),
      assertStmt(db, "gift.design", `SELECT version = ? FROM gift_designs WHERE product_id = ?`, [b.version, id]),
      db.prepare(`DELETE FROM bundle_components WHERE bundle_product_id = ?`).bind(id),
      ...b.components.map((x) => db.prepare(`INSERT INTO bundle_components(bundle_product_id, component_product_id, qty_milli) VALUES (?,?,?)`).bind(id, x.productId, x.qtyMilli ?? Math.round(x.qty! * 1000))),
      ...(b.extraCosts
        ? [db.prepare(`DELETE FROM gift_extra_costs WHERE bundle_product_id = ?`).bind(id),
           ...b.extraCosts.map((x, i) => db.prepare(`INSERT INTO gift_extra_costs(bundle_product_id, name, amount, sort) VALUES (?,?,?,?)`).bind(id, x.name, x.amount, i))]
        : []),
      db.prepare(`UPDATE gift_designs SET size_label = COALESCE(?, size_label), version = version + 1, updated_at = ?, updated_by = ? WHERE product_id = ? AND version = ?`)
        .bind(b.sizeLabel ?? null, new Date().toISOString(), u.id, id, b.version),
      auditStmt(c, { action: "gift.design_save", entity: "product", entityId: id, after: { sizeLabel: b.sizeLabel, components: b.components, ...(b.extraCosts ? { extraCosts: b.extraCosts } : {}) } }),
    ]),
  "Dữ liệu bị trùng");
  void p;
  return c.json(await designView(c, id));
});

// ---------------------------------------------------------------- cấu hình định giá (chỉ người xem được giá vốn + sửa được giá)
const pricingBody = z.object({
  version: z.number().int().min(0),
  mode: z.enum(["margin", "markup", "manual"]),
  marginBp: z.number().int().min(0).max(9500).optional(),
  markupMilli: z.number().int().min(1000).max(20000).optional(),
  roundTo: z.number().int().refine((n) => (ROUND_STEPS as readonly number[]).includes(n), "Chỉ làm tròn 1.000 / 10.000 / 50.000"),
  manualPrice: z.number().int().min(0).max(1_000_000_000).optional(),
  minMarginBp: z.number().int().min(0).max(9500).nullable().optional(),
});

giftRoutes.put("/gift/designs/:productId/pricing", requirePerm("prices.write", "prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("productId"));
  const b = await parseBody(c, pricingBody);
  await productRow(db, id);
  if (b.mode === "margin" && b.marginBp == null) throw new AppError(422, "validation_error", "Thiếu biên lãi");
  if (b.mode === "markup" && b.markupMilli == null) throw new AppError(422, "validation_error", "Thiếu hệ số");
  if (b.mode === "manual" && b.manualPrice == null) throw new AppError(422, "validation_error", "Thiếu giá nhập tay");
  const cur = await getDesign(db, id);
  if ((cur?.version ?? 0) !== b.version) throw conflict("version_conflict", "Giỏ đã được người khác cập nhật, hãy tải lại", { currentVersion: cur?.version ?? 0 });
  const u = c.get("user");
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO gift_designs(product_id, version) SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM gift_designs WHERE product_id = ?)`).bind(id, id),
      assertStmt(db, "gift.pricing", `SELECT version = ? FROM gift_designs WHERE product_id = ?`, [b.version, id]),
      db.prepare(`UPDATE gift_designs SET pricing_mode = ?, margin_bp = COALESCE(?, margin_bp), markup_milli = COALESCE(?, markup_milli), round_to = ?, manual_price = COALESCE(?, manual_price),
                    min_margin_bp = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE product_id = ? AND version = ?`)
        .bind(b.mode, b.marginBp ?? null, b.markupMilli ?? null, b.roundTo, b.manualPrice ?? null, b.minMarginBp === undefined ? (cur?.min_margin_bp ?? null) : b.minMarginBp, new Date().toISOString(), u.id, id, b.version),
      auditStmt(c, { action: "gift.pricing_save", entity: "product", entityId: id, before: cur ? { mode: cur.pricing_mode, marginBp: cur.margin_bp, markupMilli: cur.markup_milli, roundTo: cur.round_to, manualPrice: cur.manual_price, minMarginBp: cur.min_margin_bp } : undefined, after: b }),
    ]),
  );
  return c.json(await designView(c, id));
});

/**
 * Áp giá bán: giá tính từ cấu hình ĐÃ LƯU + giá vốn hiện tại (server tự tính, không nhận giá từ client), ghi qua applyBulkPrices
 * (người không có prices.approve → giá chờ duyệt + yêu cầu duyệt như thường).
 */
giftRoutes.post("/gift/designs/:productId/apply-price", requirePerm("prices.write", "prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("productId"));
  const b = await parseBody(c, z.object({ note: z.string().trim().max(300).optional() }).default({}));
  await productRow(db, id);
  const d = await getDesign(db, id);
  const cfg = await pricingConfigOf(db, d);
  const comps = await componentList(db, id);
  if (!comps.length) throw new AppError(422, "no_components", "Giỏ quà chưa khai báo thành phần");
  const extra = (await extraCostList(db, id)).reduce((s, x) => s + x.amount, 0);
  const cost = await costBreakdown(db, comps, extra);
  if (cfg.mode === "manual" && cfg.manualPrice == null) throw new AppError(422, "validation_error", "Chưa nhập giá bán");
  if (cost.total <= 0 && cfg.mode !== "manual") throw new AppError(422, "no_cost", "Chưa có giá vốn để tính giá bán");
  const sug = suggestPrice(cost.total, cfg);
  if (sug.price <= 0) throw new AppError(422, "validation_error", "Giá bán phải lớn hơn 0");
  const listId = await basePriceList(db);
  if (!listId) throw new AppError(422, "invalid_price_list", "Chưa có bảng giá nền đang dùng");
  const r = await applyBulkPrices(c, { priceListId: listId, items: [{ productId: id, unitPrice: sug.price }], note: b.note ?? "Đặt giá từ màn Thiết kế giỏ quà" });
  return c.json({ ...r, unitPrice: sug.price, costTotal: cost.total, realMarginBp: sug.realMarginBp, view: await designView(c, id) }, r.status === "active" ? 201 : 202);
});

// ---------------------------------------------------------------- mẫu giỏ: tạo / đổi tên / nhân bản; biến thể
const sizeSchema = z.string().trim().min(1).max(20);

giftRoutes.post("/gift/templates", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(120), sizeLabel: sizeSchema.default("M"), baseUnit: z.string().trim().min(1).max(20).default("hop") }));
  if (await db.prepare(`SELECT 1 FROM gift_templates WHERE name = ?`).bind(b.name).first()) throw conflict("template_exists", "Tên mẫu giỏ đã tồn tại");
  const g = await giftGroup(db);
  const groupName = g?.name ?? "Giỏ quà";
  const sku = await uniqueSku(db, `GQ-${slug(b.name)}-${slug(b.sizeLabel)}`, new Set());
  const name = `${b.name} — size ${b.sizeLabel}`;
  const u = c.get("user");
  await guarded(() =>
    db.batch([
      groupStmt(db, groupName),
      db.prepare(`INSERT INTO gift_templates(name) VALUES (?)`).bind(b.name),
      ...newProductStmts(db, { sku, name, baseUnit: b.baseUnit, groupName }),
      db.prepare(`INSERT INTO gift_designs(product_id, template_id, size_label, sort, version, updated_by) VALUES ((SELECT id FROM products WHERE sku = ?), (SELECT id FROM gift_templates WHERE name = ?), ?, 0, 1, ?)`).bind(sku, b.name, b.sizeLabel, u.id),
      auditStmt(c, { action: "gift.template_create", entity: "gift_template", entityId: b.name, after: { name: b.name, firstVariant: { sku, name, sizeLabel: b.sizeLabel } } }),
    ]),
  "Tên mẫu hoặc mã giỏ đã tồn tại");
  const row = await db.prepare(`SELECT id FROM products WHERE sku = ?`).bind(sku).first<{ id: number }>();
  return c.json({ productId: row!.id, view: await designView(c, row!.id) }, 201);
});

giftRoutes.put("/gift/templates/:id", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(120), note: z.string().trim().max(300).nullish(), version: z.number().int().positive() }));
  const cur = await db.prepare(`SELECT * FROM gift_templates WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("template_not_found", "Không tìm thấy mẫu giỏ");
  if (cur.version !== b.version) throw conflict("version_conflict", "Mẫu đã được người khác sửa, hãy tải lại", { currentVersion: cur.version });
  await guarded(() =>
    db.batch([
      assertStmt(db, "gift.template", `SELECT version = ? FROM gift_templates WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE gift_templates SET name = ?, note = ?, version = version + 1 WHERE id = ? AND version = ?`).bind(b.name, b.note ?? null, id, b.version),
      auditStmt(c, { action: "gift.template_update", entity: "gift_template", entityId: id, before: { name: cur.name, note: cur.note }, after: { name: b.name, note: b.note ?? null } }),
    ]),
  "Tên mẫu giỏ đã tồn tại");
  return c.json({ id, name: b.name, note: b.note ?? null, version: b.version + 1 });
});

/** Biến thể mới: sản phẩm giỏ quà mới trong cùng mẫu, sao chép thành phần + chi phí khác + cấu hình định giá (KHÔNG sao chép giá bán). */
giftRoutes.post("/gift/designs/:productId/variants", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("productId"));
  const b = await parseBody(c, z.object({ sizeLabel: sizeSchema, name: z.string().trim().min(1).max(200).optional() }));
  const src = await productRow(db, id);
  const d = await getDesign(db, id);
  const tplId = await ensureTemplate(c, src, d);
  const tpl = await db.prepare(`SELECT name FROM gift_templates WHERE id = ?`).bind(tplId).first<{ name: string }>();
  if (await db.prepare(`SELECT 1 FROM gift_designs WHERE template_id = ? AND lower(size_label) = lower(?)`).bind(tplId, b.sizeLabel).first())
    throw conflict("size_exists", "Mẫu này đã có biến thể cùng size");
  const g = await giftGroup(db);
  const groupName = g?.name ?? "Giỏ quà";
  const sku = await uniqueSku(db, `${src.sku}-${slug(b.sizeLabel)}`.slice(0, 40), new Set());
  const name = b.name ?? `${tpl!.name} — size ${b.sizeLabel}`;
  const u = c.get("user");
  await guarded(() =>
    db.batch([
      groupStmt(db, groupName),
      ...newProductStmts(db, { sku, name, baseUnit: src.base_unit, groupName }),
      db
        .prepare(
          `INSERT INTO gift_designs(product_id, template_id, size_label, sort, pricing_mode, margin_bp, markup_milli, round_to, manual_price, min_margin_bp, version, updated_by)
           SELECT (SELECT id FROM products WHERE sku = ?), template_id, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM gift_designs WHERE template_id = ?), pricing_mode, margin_bp, markup_milli, round_to, NULL, min_margin_bp, 1, ?
             FROM gift_designs WHERE product_id = ?`,
        )
        .bind(sku, b.sizeLabel, tplId, u.id, id),
      db.prepare(`INSERT INTO bundle_components(bundle_product_id, component_product_id, qty_milli) SELECT (SELECT id FROM products WHERE sku = ?), component_product_id, qty_milli FROM bundle_components WHERE bundle_product_id = ?`).bind(sku, id),
      db.prepare(`INSERT INTO gift_extra_costs(bundle_product_id, name, amount, sort) SELECT (SELECT id FROM products WHERE sku = ?), name, amount, sort FROM gift_extra_costs WHERE bundle_product_id = ?`).bind(sku, id),
      auditStmt(c, { action: "gift.variant_create", entity: "product", entityId: sku, after: { templateId: tplId, sizeLabel: b.sizeLabel, name, copiedFrom: id } }),
    ]),
  "Mã giỏ đã tồn tại");
  const row = await db.prepare(`SELECT id FROM products WHERE sku = ?`).bind(sku).first<{ id: number }>();
  return c.json({ productId: row!.id, view: await designView(c, row!.id) }, 201);
});

/** Nhân bản cả mẫu: mọi biến thể đang dùng được sao chép (thành phần, chi phí khác, cấu hình định giá); giá bán KHÔNG sao chép. */
giftRoutes.post("/gift/templates/:id/duplicate", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(120) }));
  const tpl = await db.prepare(`SELECT id, name FROM gift_templates WHERE id = ?`).bind(id).first<any>();
  if (!tpl) throw notFound("template_not_found", "Không tìm thấy mẫu giỏ");
  if (await db.prepare(`SELECT 1 FROM gift_templates WHERE name = ?`).bind(b.name).first()) throw conflict("template_exists", "Tên mẫu giỏ đã tồn tại");
  const vars = (await db
    .prepare(`SELECT d.product_id AS id, d.size_label AS size, d.sort, p.sku, p.base_unit FROM gift_designs d JOIN products p ON p.id = d.product_id WHERE d.template_id = ? AND p.active = 1 ORDER BY d.sort, p.id`)
    .bind(id).all<any>()).results;
  if (!vars.length) throw new AppError(422, "no_variants", "Mẫu chưa có biến thể nào để nhân bản");
  const g = await giftGroup(db);
  const groupName = g?.name ?? "Giỏ quà";
  const taken = new Set<string>();
  const u = c.get("user");
  const stmts: D1PreparedStatement[] = [groupStmt(db, groupName), db.prepare(`INSERT INTO gift_templates(name) VALUES (?)`).bind(b.name)];
  const created: { sku: string; size: string }[] = [];
  for (const v of vars) {
    const sku = await uniqueSku(db, `GQ-${slug(b.name)}-${slug(v.size)}`.slice(0, 40), taken);
    created.push({ sku, size: v.size });
    stmts.push(
      ...newProductStmts(db, { sku, name: `${b.name} — size ${v.size}`, baseUnit: v.base_unit, groupName }),
      db
        .prepare(
          `INSERT INTO gift_designs(product_id, template_id, size_label, sort, pricing_mode, margin_bp, markup_milli, round_to, manual_price, min_margin_bp, version, updated_by)
           SELECT (SELECT id FROM products WHERE sku = ?), (SELECT id FROM gift_templates WHERE name = ?), size_label, sort, pricing_mode, margin_bp, markup_milli, round_to, manual_price, min_margin_bp, 1, ?
             FROM gift_designs WHERE product_id = ?`,
        )
        .bind(sku, b.name, u.id, v.id),
      db.prepare(`INSERT INTO bundle_components(bundle_product_id, component_product_id, qty_milli) SELECT (SELECT id FROM products WHERE sku = ?), component_product_id, qty_milli FROM bundle_components WHERE bundle_product_id = ?`).bind(sku, v.id),
      db.prepare(`INSERT INTO gift_extra_costs(bundle_product_id, name, amount, sort) SELECT (SELECT id FROM products WHERE sku = ?), name, amount, sort FROM gift_extra_costs WHERE bundle_product_id = ?`).bind(sku, v.id),
    );
  }
  stmts.push(auditStmt(c, { action: "gift.template_duplicate", entity: "gift_template", entityId: b.name, after: { fromTemplateId: id, from: tpl.name, variants: created } }));
  await guarded(() => db.batch(stmts), "Tên mẫu hoặc mã giỏ đã tồn tại");
  const nt = await db.prepare(`SELECT id FROM gift_templates WHERE name = ?`).bind(b.name).first<{ id: number }>();
  const first = await db.prepare(`SELECT id FROM products WHERE sku = ?`).bind(created[0].sku).first<{ id: number }>();
  return c.json({ templateId: nt!.id, firstProductId: first!.id, variants: created }, 201);
});
