import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { audit, auditStmt } from "../lib/audit";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { assertStmt } from "../services/guard";
import { currentAvgCost, resolvePrice } from "../services/pricing";
import { guarded, parseBody } from "../services/http";
import { productRefTables, hardRefs, coverFor, coverWindowDays } from "../services/product-meta";
import { productFilter } from "./products";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import { encodeWeightBarcode } from "../lib/weight-barcode";
import { internalBarcode } from "../lib/codes";
import { vnDate, vnDayRangeUtc } from "../lib/time";

/**
 * Hàng hoá — phần mở rộng theo đối chiếu KiotViet (HH-): tóm tắt, tác động ngừng bán, hàng loạt, xoá có kiểm tra,
 * sao chép, xuất file, tồn theo vị trí, phân tích, in tem, kế hoạch đặt NCC.
 * Đăng ký TRƯỚC productRoutes (các đường tĩnh /products/summary, /products/export… phải đứng trước /products/:id).
 */
export const productExtRoutes = new Hono<AppBindings>();

const OPEN_ORDER = `'draft','new','confirmed','preparing','shipping','awaiting_payment','delivery_failed'`;

const idParam = (c: { req: { param(k: string): string } }) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) throw notFound("not_found", "Không tìm thấy mặt hàng");
  return id;
};

async function loadProduct(db: D1Database, id: number) {
  const p = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound("not_found", "Không tìm thấy mặt hàng");
  return p;
}

// ---------------------------------------------------------------- KPI + giá trị bộ lọc
productExtRoutes.get("/products/summary", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const f = await productFilter({ req: { query: (k?: string) => (k === "coverDays" ? c.req.query("coverDays") : undefined) } }, db);
  // KPI toàn cục (không theo bộ lọc): đếm bằng chính bộ lọc để khớp số hiển thị khi bấm KPI
  const count = async (q: Record<string, string>) => {
    const ff = await productFilter({ req: { query: (k?: string) => (k ? q[k] ?? c.req.query(k === "coverDays" ? k : "__") : undefined) } }, db, f.nowIso);
    const r = await db.prepare(`SELECT COUNT(*) n FROM products p WHERE ${ff.where.join(" AND ")}`).bind(...ff.binds).first<{ n: number }>();
    return r?.n ?? 0;
  };
  const [active, inactive, belowMin, cover3, cover7, expSoon, expired, services] = await Promise.all([
    count({ active: "1" }), count({ active: "0" }), count({ active: "1", stock: "low" }),
    count({ active: "1", coverMax: "3" }), count({ active: "1", coverMax: "7" }),
    count({ active: "1", expiry: "soon" }), count({ active: "1", expiry: "expired" }), count({ kind: "service" }),
  ]);
  return c.json({ active, inactive, belowMin, coverLe3: cover3, coverLe7: cover7, expiringSoon: expSoon, expired, services, coverWindowDays: f.window });
});

/** Giá trị cho bộ lọc: xuất xứ đang dùng, vị trí kho. */
productExtRoutes.get("/products/filter-options", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const [origins, locations, suppliers] = await Promise.all([
    db.prepare(`SELECT origin, COUNT(*) n FROM products WHERE origin IS NOT NULL AND origin <> '' AND merged_into IS NULL GROUP BY origin ORDER BY n DESC, origin`).all<any>(),
    db.prepare(`SELECT id, code, name FROM locations ORDER BY id`).all<any>(),
    db.prepare(`SELECT s.id, s.name FROM suppliers s WHERE EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.supplier_id = s.id) ORDER BY s.name`).all<any>(),
  ]);
  return c.json({ origins: origins.results, locations: locations.results, suppliers: suppliers.results });
});

// ---------------------------------------------------------------- tác động ngừng bán / xoá
async function impactOf(db: D1Database, id: number, p: any) {
  const nowIso = new Date().toISOString();
  const stock = await db
    .prepare(`SELECT COALESCE(SUM(qty_on_hand_milli),0) onHand, COALESCE(SUM(qty_reserved_milli),0) reserved, COUNT(CASE WHEN qty_on_hand_milli > 0 THEN 1 END) lots FROM lots WHERE product_id = ? AND status <> 'closed'`)
    .bind(id)
    .first<{ onHand: number; reserved: number; lots: number }>();
  const { results: orders } = await db
    .prepare(
      `SELECT o.id, o.code, o.channel, o.status, SUM(ol.qty_milli) qtyMilli FROM order_lines ol JOIN orders o ON o.id = ol.order_id
        WHERE ol.product_id = ? AND o.status IN (${OPEN_ORDER}) GROUP BY o.id ORDER BY o.id DESC LIMIT 20`,
    )
    .bind(id)
    .all<any>();
  const po = await db
    .prepare(`SELECT COUNT(*) n FROM purchase_order_lines l JOIN purchase_orders po ON po.id = l.po_id WHERE l.product_id = ? AND po.status NOT IN ('received','closed','cancelled','rejected')`)
    .bind(id)
    .first<{ n: number }>();
  return {
    productId: id, sku: p.sku, name: p.name, kind: p.kind ?? "goods", active: !!p.active,
    onHandMilli: stock?.onHand ?? 0, reservedMilli: stock?.reserved ?? 0, lotCount: stock?.lots ?? 0,
    openOrders: orders, openOrderCount: orders.length, openPoLines: po?.n ?? 0, publishedOnline: !!p.published_online,
  };
}

productExtRoutes.get("/products/:id/impact", requirePerm("inventory.view"), async (c) => {
  const id = idParam(c);
  const p = await loadProduct(c.env.DB, id);
  const impact = await impactOf(c.env.DB, id, p);
  const refs = await hardRefs(c.env.DB, id);
  return c.json({
    ...impact,
    // N2: xoá được khi chưa có lô/chứng từ nào trỏ tới; còn lại chỉ ngừng bán
    canDelete: refs.length === 0, deleteBlockedBy: refs,
    deleteHint: refs.length ? (impact.onHandMilli > 0 ? "Còn tồn kho: lập phiếu huỷ hoặc kiểm kê đưa tồn về 0 rồi chuyển sang Ngừng bán" : "Đã có chứng từ: chỉ Ngừng bán, không xoá được") : null,
  });
});

const reasonBody = z.object({ reason: z.string().trim().max(300).optional() }).default({});

async function setActive(c: any, id: number, active: boolean) {
  const db = c.env.DB as D1Database;
  const p = await loadProduct(db, id);
  if (p.merged_into != null) throw conflict("already_merged", "Mặt hàng đã được gộp sang mã khác");
  const { reason } = await parseBody(c, reasonBody).catch(() => ({ reason: undefined }));
  if (!!p.active === active) return { changed: false, impact: await impactOf(db, id, p) };
  const impact = await impactOf(db, id, p);
  await guarded(() =>
    db.batch([
      assertStmt(db, active ? "product.activate" : "product.deactivate", `SELECT active = ? FROM products WHERE id = ?`, [active ? 0 : 1, id]),
      // ngừng bán: ẩn luôn khỏi website; lô, thẻ kho, báo cáo, đơn đã giữ hàng giữ nguyên (đơn đã giữ vẫn giao)
      db.prepare(`UPDATE products SET active = ?2, ${active ? "" : "published_online = 0,"} version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1`).bind(id, active ? 1 : 0),
      auditStmt(c, { action: active ? "product.activate" : "product.deactivate", entity: "product", entityId: id, before: { active: !!p.active, publishedOnline: !!p.published_online }, after: { active, impact: { onHandMilli: impact.onHandMilli, reservedMilli: impact.reservedMilli, openOrders: impact.openOrderCount } }, reason }),
    ]),
  );
  return { changed: true, impact };
}

productExtRoutes.post("/products/:id/deactivate", requirePerm("products.write"), async (c) => c.json(await setActive(c, idParam(c), false)));
productExtRoutes.post("/products/:id/activate", requirePerm("products.write"), async (c) => c.json(await setActive(c, idParam(c), true)));

// ---------------------------------------------------------------- xoá (chỉ khi chưa có chứng từ)
productExtRoutes.delete("/products/:id", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c);
  const p = await loadProduct(db, id);
  const refs = await hardRefs(db, id);
  if (refs.length) {
    const impact = await impactOf(db, id, p);
    throw conflict("product_has_documents", impact.onHandMilli > 0 ? "Hàng còn tồn kho và đã có chứng từ: đưa tồn về 0 rồi chuyển sang Ngừng bán, không xoá được" : "Hàng đã có lô/chứng từ nên không xoá được — hãy chuyển sang Ngừng bán", { refs, onHandMilli: impact.onHandMilli, suggest: "deactivate" });
  }
  const links = await productRefTables(db);
  const SOFT = new Set(["product_units", "product_aliases", "customer_product_aliases", "product_suppliers", "prices", "external_products", "product_matches", "promotion_items", "bundle_components"]);
  const guardParts = links.filter((l) => !SOFT.has(l.table)).map((l) => ({ sql: `NOT EXISTS (SELECT 1 FROM "${l.table}" WHERE "${l.column}" = ?)` }));
  const before = {
    sku: p.sku, name: p.name, groupId: p.group_id, baseUnit: p.base_unit, barcode: p.barcode, kind: p.kind,
    prices: (await db.prepare(`SELECT price_list_id, unit_price, status FROM prices WHERE product_id = ?`).bind(id).all()).results,
  };
  await guarded(() =>
    db.batch([
      // không có chứng từ nào tham chiếu tại thời điểm ghi (chốt chặn chống ghi đồng thời)
      assertStmt(db, "product.delete", `SELECT ${guardParts.map((x) => x.sql).join(" AND ") || "1"} AND NOT EXISTS (SELECT 1 FROM products WHERE merged_into = ?)`, [...guardParts.map(() => id), id]),
      ...links.map((l) => db.prepare(`DELETE FROM "${l.table}" WHERE "${l.column}" = ?`).bind(id)),
      db.prepare(`DELETE FROM products WHERE id = ?`).bind(id),
      auditStmt(c, { action: "product.delete", entity: "product", entityId: id, before }),
    ]),
    "Không xoá được mặt hàng",
  );
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- hàng loạt
const bulkBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_group"), ids: z.array(z.number().int().positive()).min(1).max(200), groupId: z.number().int().positive().nullable() }),
  z.object({ action: z.enum(["deactivate", "activate"]), ids: z.array(z.number().int().positive()).min(1).max(200), reason: z.string().trim().max(300).optional() }),
]);

productExtRoutes.post("/products/bulk", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, bulkBody);
  const ids = [...new Set(b.ids)];
  const ph = ids.map(() => "?").join(",");
  const { results: rows } = await db.prepare(`SELECT id, sku, active, group_id, merged_into FROM products WHERE id IN (${ph})`).bind(...ids).all<any>();
  if (rows.length !== ids.length) throw new AppError(422, "invalid_product", "Có mặt hàng không tồn tại");
  if (rows.some((r) => r.merged_into != null)) throw new AppError(422, "invalid_product", "Có mặt hàng đã gộp sang mã khác");
  if (b.action === "set_group") {
    if (b.groupId != null) {
      const g = await db.prepare(`SELECT id FROM product_groups WHERE id = ?`).bind(b.groupId).first();
      if (!g) throw new AppError(422, "invalid_group", "Nhóm hàng không tồn tại");
    }
    await db.batch([
      db.prepare(`UPDATE products SET group_id = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id IN (${ph})`).bind(b.groupId, ...ids),
      auditStmt(c, { action: "product.bulk_set_group", entity: "product", entityId: "bulk", before: rows.map((r) => ({ id: r.id, groupId: r.group_id })), after: { ids, groupId: b.groupId } }),
    ]);
    return c.json({ updated: ids.length });
  }
  const active = b.action === "activate";
  const targets = rows.filter((r) => !!r.active !== active);
  if (!targets.length) return c.json({ updated: 0 });
  const tph = targets.map(() => "?").join(",");
  await db.batch([
    assertStmt(db, `product.bulk_${b.action}`, `SELECT COUNT(*) = ${targets.length} FROM products WHERE id IN (${tph}) AND active = ${active ? 0 : 1}`, targets.map((t) => t.id)),
    db.prepare(`UPDATE products SET active = ?, ${active ? "" : "published_online = 0,"} version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id IN (${tph})`).bind(active ? 1 : 0, ...targets.map((t) => t.id)),
    auditStmt(c, { action: `product.bulk_${b.action}`, entity: "product", entityId: "bulk", before: targets.map((t) => ({ id: t.id, active: !!t.active })), after: { ids: targets.map((t) => t.id), active }, reason: b.reason }),
  ]);
  return c.json({ updated: targets.length });
});

// ---------------------------------------------------------------- sao chép
productExtRoutes.post("/products/:id/copy", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c);
  const src = await loadProduct(db, id);
  const b = await parseBody(c, z.object({ sku: z.string().trim().min(1).max(40).optional(), name: z.string().trim().min(1).max(200).optional() }).default({}));
  let sku = b.sku ?? `${src.sku}-COPY`;
  if (!b.sku) for (let n = 2; await db.prepare(`SELECT 1 FROM products WHERE sku = ?`).bind(sku).first(); n++) sku = `${src.sku}-COPY${n}`;
  const name = b.name ?? `${src.name} (bản sao)`;
  const { results: units } = await db.prepare(`SELECT unit, factor_milli FROM product_units WHERE product_id = ?`).bind(id).all<any>();
  await guarded(
    () =>
      db.batch([
        // mã vạch KHÔNG sao chép (mã vạch phải duy nhất) → để trống, bước sau tự sinh mã nội bộ HMP
        db
          .prepare(
            `INSERT INTO products(sku, barcode, name, group_id, base_unit, sell_by_weight, origin, shelf_life_days, min_stock_milli, active, vat_rate_bp, kind, description, default_location_id)
             VALUES (?,NULL,?,?,?,?,?,?,?,1,?,?,?,?)`,
          )
          .bind(sku, name, src.group_id, src.base_unit, src.sell_by_weight, src.origin, src.shelf_life_days, src.min_stock_milli, src.vat_rate_bp ?? null, src.kind ?? "goods", src.description, src.default_location_id ?? null),
        db.prepare(`UPDATE products SET barcode = 'HMP' || substr('00000000' || id, -8) WHERE sku = ? AND barcode IS NULL`).bind(sku),
        ...units.map((u) => db.prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) SELECT id, ?, ?, NULL FROM products WHERE sku = ?`).bind(u.unit, u.factor_milli, sku)),
        auditStmt(c, { action: "product.copy", entity: "product", entityId: sku, after: { from: id, fromSku: src.sku, sku, name } }),
      ]),
    "SKU đã tồn tại",
  );
  const row = await db.prepare(`SELECT * FROM products WHERE sku = ?`).bind(sku).first<any>();
  return c.json({ id: row.id, sku: row.sku, name: row.name, barcode: row.barcode, copiedFrom: id }, 201);
});

// ---------------------------------------------------------------- tồn theo vị trí (tab Tồn kho)
productExtRoutes.get("/products/:id/stock", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c);
  const p = await loadProduct(db, id);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT loc.id AS locationId, loc.code, loc.name, loc.sellable,
              COALESCE(SUM(CASE WHEN l.status = 'active' AND (l.expires_at IS NULL OR l.expires_at > ?2) THEN l.qty_on_hand_milli END), 0) AS onHandMilli,
              COALESCE(SUM(CASE WHEN l.status = 'active' AND (l.expires_at IS NULL OR l.expires_at > ?2) THEN l.qty_reserved_milli END), 0) AS reservedMilli,
              COALESCE(SUM(CASE WHEN l.status = 'quarantine' THEN l.qty_on_hand_milli END), 0) AS quarantineMilli,
              COALESCE(SUM(CASE WHEN l.expires_at IS NOT NULL AND l.expires_at <= ?2 AND l.status <> 'closed' THEN l.qty_on_hand_milli END), 0) AS expiredMilli,
              COUNT(CASE WHEN l.qty_on_hand_milli > 0 THEN 1 END) AS lotCount
         FROM locations loc LEFT JOIN lots l ON l.location_id = loc.id AND l.product_id = ?1 GROUP BY loc.id ORDER BY loc.id`,
    )
    .bind(id, nowIso)
    .all<any>();
  const items = results.filter((r) => r.lotCount > 0 || r.locationId === p.default_location_id).map((r) => ({ ...r, sellable: !!r.sellable, availableMilli: r.onHandMilli - r.reservedMilli }));
  const total = items.reduce((t, r) => ({ onHandMilli: t.onHandMilli + r.onHandMilli, reservedMilli: t.reservedMilli + r.reservedMilli, availableMilli: t.availableMilli + r.availableMilli }), { onHandMilli: 0, reservedMilli: 0, availableMilli: 0 });
  return c.json({ productId: id, kind: p.kind ?? "goods", defaultLocationId: p.default_location_id ?? null, items, total });
});

// ---------------------------------------------------------------- phân tích một hàng (M11)
productExtRoutes.get("/products/:id/analysis", requirePerm("reports.view"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c);
  const p = await loadProduct(db, id);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const to = day.test(c.req.query("to") ?? "") ? c.req.query("to")! : vnDate();
  const from = day.test(c.req.query("from") ?? "") ? c.req.query("from")! : vnDate(new Date(Date.parse(to) - 29 * 86400_000));
  if (to < from) throw new AppError(422, "validation_error", "to phải sau hoặc bằng from");
  if ((Date.parse(to) - Date.parse(from)) / 86400_000 > 366) throw new AppError(422, "validation_error", "Khoảng thời gian tối đa 366 ngày");
  const f = vnDayRangeUtc(from).from, t = vnDayRangeUtc(to).to;
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const base = `FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE ol.product_id = ?1 AND o.status = 'completed' AND o.completed_at >= ?2 AND o.completed_at < ?3`;
  const sg = `CASE WHEN o.kind = 'return' THEN -1 ELSE 1 END`;
  const tot = await db.prepare(`SELECT COALESCE(SUM(${sg} * ol.line_total),0) revenue, COALESCE(SUM(${sg} * ol.qty_milli),0) qtyMilli, COALESCE(SUM(${sg} * ol.cost_amount),0) cost, COUNT(DISTINCT o.id) orders ${base}`).bind(id, f, t).first<any>();
  const waste = await db.prepare(`SELECT COALESCE(-SUM(qty_delta_milli),0) qtyMilli, COALESCE(-SUM(CAST(ROUND(1.0 * qty_delta_milli * unit_cost / 1000) AS INTEGER)),0) value FROM stock_moves WHERE product_id = ? AND move_type = 'waste' AND at >= ? AND at < ?`).bind(id, f, t).first<any>();
  const { results: daily } = await db.prepare(`SELECT substr(datetime(o.completed_at, '+7 hours'), 1, 10) AS day, SUM(${sg} * ol.qty_milli) qtyMilli, SUM(${sg} * ol.line_total) revenue ${base} GROUP BY day ORDER BY day`).bind(id, f, t).all<any>();
  const { results: channels } = await db.prepare(`SELECT o.channel, SUM(${sg} * ol.qty_milli) qtyMilli, SUM(${sg} * ol.line_total) revenue ${base} GROUP BY o.channel ORDER BY revenue DESC`).bind(id, f, t).all<any>();
  const { results: customers } = await db.prepare(`SELECT cu.id, cu.name, SUM(${sg} * ol.qty_milli) qtyMilli, SUM(${sg} * ol.line_total) revenue ${base} AND o.channel = 'b2b' AND cu.id IS NOT NULL GROUP BY cu.id ORDER BY revenue DESC LIMIT 10`.replace("WHERE ol.product_id", "LEFT JOIN customers cu ON cu.id = o.customer_id WHERE ol.product_id")).bind(id, f, t).all<any>();
  const out: any = {
    productId: id, name: p.name, from, to,
    revenue: tot?.revenue ?? 0, qtyMilli: tot?.qtyMilli ?? 0, orders: tot?.orders ?? 0, waste: { qtyMilli: waste?.qtyMilli ?? 0, ...(seeCost ? { value: waste?.value ?? 0 } : {}) },
    daily, channels, topCustomers: customers,
  };
  if (seeCost) {
    out.cost = tot?.cost ?? 0;
    out.grossProfit = (tot?.revenue ?? 0) - (tot?.cost ?? 0);
    const { results: lots } = await db.prepare(`SELECT l.id, l.lot_code AS lotCode, l.received_at AS receivedAt, l.unit_cost AS unitCost, l.qty_in_milli AS qtyInMilli, s.name AS supplierName FROM lots l LEFT JOIN suppliers s ON s.id = l.supplier_id WHERE l.product_id = ? AND l.received_at >= ? AND l.received_at < ? ORDER BY l.received_at DESC LIMIT 50`).bind(id, f, t).all<any>();
    out.costByLot = lots;
  }
  return c.json(out);
});

// ---------------------------------------------------------------- xuất file (N14)
const EXPORT_COLS: Record<string, { header: string; type?: "text" | "money" | "qty" | "int"; cost?: boolean; price?: boolean }> = {
  sku: { header: "Mã hàng" }, name: { header: "Tên hàng" }, group: { header: "Nhóm hàng" }, kind: { header: "Loại hàng" }, baseUnit: { header: "Đơn vị" },
  barcode: { header: "Mã vạch" }, origin: { header: "Xuất xứ" }, onHand: { header: "Tồn khả dụng", type: "qty" }, minStock: { header: "Tồn tối thiểu", type: "qty" },
  price: { header: "Giá bán", type: "money", price: true }, avgCost: { header: "Giá vốn", type: "money", cost: true }, active: { header: "Đang bán" },
  byWeight: { header: "Bán theo cân" }, shelfLife: { header: "Hạn dùng (ngày)", type: "int" }, vat: { header: "Thuế GTGT (%)" }, description: { header: "Mô tả" }, location: { header: "Vị trí mặc định" },
};
const DEFAULT_EXPORT = ["sku", "name", "group", "kind", "baseUnit", "barcode", "origin", "onHand", "price", "active"];

productExtRoutes.get("/products/export", requirePerm("products.export"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const cols = (c.req.query("columns") ?? "").split(",").filter(Boolean);
  const keys = cols.length ? cols : DEFAULT_EXPORT;
  for (const k of keys) if (!EXPORT_COLS[k]) throw new AppError(422, "validation_error", `Cột không hợp lệ: ${k}`);
  const withCost = keys.some((k) => EXPORT_COLS[k].cost);
  if (withCost && !can(u.role, "prices.view_cost")) throw forbidden("cost_forbidden", "Bạn không có quyền xuất giá vốn");
  if (keys.some((k) => EXPORT_COLS[k].price) && !can(u.role, "prices.view_sell")) throw forbidden("price_forbidden", "Bạn không có quyền xuất giá bán");
  const format = c.req.query("format") === "csv" ? "csv" : "xlsx";
  // scope=selected → bắt buộc ids; filtered/all dùng bộ lọc hiện tại (all = bỏ bộ lọc, giữ q rỗng)
  const scope = c.req.query("scope") ?? "filtered";
  const query = (k?: string) => (scope === "all" && k !== "ids" ? undefined : c.req.query(k as string));
  if (scope === "selected" && !c.req.query("ids")) throw new AppError(422, "validation_error", "Chưa chọn mặt hàng nào");
  const f = await productFilter({ req: { query } }, db);
  const { results } = await db
    .prepare(`SELECT p.*, g.name AS group_name, loc.name AS loc_name FROM products p LEFT JOIN product_groups g ON g.id = p.group_id LEFT JOIN locations loc ON loc.id = p.default_location_id WHERE ${f.where.join(" AND ")} ORDER BY p.name, p.id LIMIT 20001`)
    .bind(...f.binds)
    .all<any>();
  if (results.length > 20000) throw new AppError(422, "too_many_rows", "Quá 20.000 dòng — hãy lọc bớt rồi xuất lại");
  const cover = await coverFor(db, results.map((r) => r.id), f.window, f.nowIso);
  const rows: unknown[][] = [];
  for (const p of results) {
    const row: unknown[] = [];
    for (const k of keys) {
      switch (k) {
        case "sku": row.push(p.sku); break;
        case "name": row.push(p.name); break;
        case "group": row.push(p.group_name ?? ""); break;
        case "kind": row.push(p.kind === "service" ? "Dịch vụ" : "Hàng hoá"); break;
        case "baseUnit": row.push(p.base_unit); break;
        case "barcode": row.push(p.barcode ?? ""); break;
        case "origin": row.push(p.origin ?? ""); break;
        case "onHand": row.push(p.kind === "service" ? "" : (cover.get(p.id)?.availableMilli ?? 0) / 1000); break;
        case "minStock": row.push(p.min_stock_milli / 1000); break;
        case "price": row.push(await resolvePrice(db, p.id, { channel: "pos" }).then((r) => r.unitPrice, () => "")); break;
        case "avgCost": row.push(p.kind === "service" ? "" : ((await currentAvgCost(db, p.id)) ?? "")); break;
        case "active": row.push(p.active ? "Có" : "Không"); break;
        case "byWeight": row.push(p.sell_by_weight ? "Có" : "Không"); break;
        case "shelfLife": row.push(p.shelf_life_days ?? ""); break;
        case "vat": row.push(p.vat_rate_bp == null ? "" : p.vat_rate_bp === -1 ? "KCT" : p.vat_rate_bp / 100); break;
        case "description": row.push(p.description ?? ""); break;
        case "location": row.push(p.loc_name ?? ""); break;
      }
    }
    rows.push(row);
  }
  await audit(c, { action: "product.export", entity: "product", entityId: "export", after: { scope, format, columns: keys, rows: rows.length, includesCost: withCost } });
  const stamp = vnDate().replaceAll("-", "");
  if (format === "csv") {
    const cell = (v: unknown) => {
      const s = v == null ? "" : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
      return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    };
    const csv = "﻿" + [keys.map((k) => EXPORT_COLS[k].header), ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    return new Response(csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="hang-hoa-${stamp}.csv"`, "cache-control": "no-store" } });
  }
  const bytes = buildXlsx([{ name: "Hàng hoá", columns: keys.map((k) => ({ header: EXPORT_COLS[k].header, type: EXPORT_COLS[k].type ?? ("text" as const), width: k === "name" || k === "description" ? 40 : 16 })), rows }]);
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="hang-hoa-${stamp}.xlsx"`, "cache-control": "no-store" } });
});

// ---------------------------------------------------------------- in tem (M8, N6, N7)
const labelBody = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        kind: z.enum(["product", "weight", "lot"]).default("product"),
        copies: z.number().int().min(1).max(500).default(1),
        weightMilli: z.number().int().min(1).max(999_999).optional(), // tem cân: khối lượng milli của đơn vị chính (kg)
        lotId: z.number().int().positive().optional(), // tem lô
        unit: z.string().trim().max(20).optional(), // in mã vạch của đơn vị quy đổi
      }),
    )
    .min(1)
    .max(200),
});

/**
 * Dữ liệu in tem. KHÔNG BAO GIỜ trả giá vốn. Tem cân: EAN-13 "2…" mang mã hàng + khối lượng; tiền do POS tính theo giá hiện hành
 * (N6) — `printedAt` + `unitPrice` cho phép tem hiển thị giá tại lúc in. Tem lô (N7): mã tem = mã lô (lots.lot_code).
 */
productExtRoutes.post("/labels/render", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, labelBody);
  const seePrice = can(u.role, "prices.view_sell");
  const printedAt = new Date().toISOString();
  const labels: any[] = [];
  const warnings: { productId: number; code: string; message: string }[] = [];
  for (const it of b.items) {
    const p = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(it.productId).first<any>();
    if (!p || p.merged_into != null) throw new AppError(422, "invalid_product", "Mặt hàng không tồn tại hoặc đã gộp", { productId: it.productId });
    if (p.kind === "service") throw new AppError(422, "service_no_label", "Dịch vụ không có tem", { productId: it.productId });
    const unitPrice = seePrice ? await resolvePrice(db, p.id, { channel: "pos" }).then((r) => r.unitPrice, () => null) : null;
    if (seePrice && unitPrice == null) warnings.push({ productId: p.id, code: "no_price", message: `${p.name} chưa có giá bán` });
    let barcode: string | null = p.barcode ?? null;
    let unit = p.base_unit;
    if (it.unit && it.unit !== p.base_unit) {
      const un = await db.prepare(`SELECT barcode FROM product_units WHERE product_id = ? AND unit = ?`).bind(p.id, it.unit).first<any>();
      if (!un) throw new AppError(422, "invalid_unit", "Đơn vị không thuộc mặt hàng", { productId: p.id, unit: it.unit });
      unit = it.unit;
      if (un.barcode) barcode = un.barcode;
    }
    if (!barcode) { barcode = internalBarcode("P", p.id); warnings.push({ productId: p.id, code: "no_barcode", message: `${p.name} chưa có mã vạch — dùng mã nội bộ ${barcode}` }); }
    const lbl: any = { kind: it.kind, copies: it.copies, productId: p.id, sku: p.sku, name: p.name, origin: p.origin, unit, barcode, unitPrice, printedAt };
    if (it.kind === "weight") {
      if (!p.sell_by_weight) throw new AppError(422, "not_weighed", "Mặt hàng không bán theo cân", { productId: p.id });
      if (!it.weightMilli) throw new AppError(422, "validation_error", "Tem cân cần khối lượng", { productId: p.id });
      if (p.id > 99999) throw new AppError(422, "label_range", "Mã hàng vượt phạm vi tem cân", { productId: p.id });
      lbl.barcode = encodeWeightBarcode(p.id, it.weightMilli);
      lbl.weightMilli = it.weightMilli;
      lbl.amount = unitPrice == null ? null : Math.round((unitPrice * it.weightMilli) / 1000);
    } else if (it.kind === "lot") {
      if (!it.lotId) throw new AppError(422, "validation_error", "Tem lô cần lô hàng", { productId: p.id });
      const lot = await db.prepare(`SELECT l.*, d.status AS doc_status FROM lots l LEFT JOIN stock_docs d ON d.id = l.receipt_doc_id WHERE l.id = ? AND l.product_id = ?`).bind(it.lotId, p.id).first<any>();
      if (!lot) throw new AppError(422, "unknown_lot", "Không tìm thấy lô của mặt hàng", { lotId: it.lotId });
      // N7: tem lô chỉ in từ lô đã ghi sổ (phiếu nhập posted) — lô luôn sinh ra khi ghi sổ nên lô tồn tại = đã ghi sổ
      lbl.barcode = lot.lot_code;
      lbl.lotCode = lot.lot_code;
      lbl.receivedAt = lot.received_at;
      lbl.expiresAt = lot.expires_at;
    }
    labels.push(lbl);
  }
  return c.json({ printedAt, total: labels.reduce((s, l) => s + l.copies, 0), labels, warnings });
});

// ---------------------------------------------------------------- kế hoạch đặt NCC từ hàng đã chọn (N9) — chỉ đọc; tạo PO bằng POST /purchase-orders
productExtRoutes.post("/products/po-plan", requirePerm("purchasing.view"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ productIds: z.array(z.number().int().positive()).min(1).max(200), coverDays: z.number().int().min(1).max(60).default(7) }));
  const ids = [...new Set(b.productIds)];
  const ph = ids.map(() => "?").join(",");
  const window = await coverWindowDays(db);
  const cover = await coverFor(db, ids, window);
  const { results: prods } = await db.prepare(`SELECT id, name, base_unit, kind, active FROM products WHERE id IN (${ph})`).bind(...ids).all<any>();
  const { results: links } = await db
    .prepare(`SELECT ps.*, s.name AS supplier_name FROM product_suppliers ps JOIN suppliers s ON s.id = ps.supplier_id AND s.active = 1 WHERE ps.product_id IN (${ph}) ORDER BY ps.preferred DESC, ps.lead_time_days, ps.supplier_id`)
    .bind(...ids)
    .all<any>();
  const link = new Map<number, any>();
  for (const l of links) if (!link.has(l.product_id)) link.set(l.product_id, l);
  const groups = new Map<number | null, { supplierId: number | null; supplierName: string | null; lines: any[] }>();
  const skipped: { productId: number; reason: string }[] = [];
  for (const p of prods) {
    if (p.kind === "service") { skipped.push({ productId: p.id, reason: "service" }); continue; }
    const l = link.get(p.id) ?? null;
    const cv = cover.get(p.id)!;
    const need = Math.max(0, Math.ceil(cv.avgDailyMilli * ((l?.lead_time_days ?? 0) + b.coverDays) - cv.availableMilli));
    const qty = Math.max(need, l?.min_order_milli ?? 0);
    const key = l?.supplier_id ?? null;
    if (!groups.has(key)) groups.set(key, { supplierId: key, supplierName: l?.supplier_name ?? null, lines: [] });
    groups.get(key)!.lines.push({ productId: p.id, name: p.name, baseUnit: p.base_unit, availableMilli: cv.availableMilli, avgDailyMilli: cv.avgDailyMilli, daysCover: cv.daysCover, suggestedMilli: qty, minOrderMilli: l?.min_order_milli ?? 0 });
  }
  return c.json({ coverWindowDays: window, coverDays: b.coverDays, suppliers: [...groups.values()], skipped });
});
