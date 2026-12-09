import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { parseBody } from "../services/http";
import { IN_J, jarr } from "../lib/sql-in";

/**
 * Đơn mẫu theo khách sỉ (migration 0093): danh sách hàng hay đặt của KHÁCH MẸ, dùng để đặt một lượt cho nhiều chi nhánh
 * (màn tạo đơn sỉ → "Đặt theo mẫu"). Mẫu không lưu giá: giá luôn tính lại theo bảng giá lúc lưu đơn.
 * Mọi đường dẫn có :id của khách — mẫu của khách khác trả 404 (không lộ mẫu chéo khách).
 * Số lượng mặc định: `defaultQty` (số thập phân theo đơn vị của dòng) ↔ cột `default_qty_milli` (× 1000); null = để trống.
 */
export const orderTemplateRoutes = new Hono<AppBindings>();

export const TEMPLATE_MAX_LINES = 300;

const lineSchema = z.object({
  productId: z.number().int().positive(),
  unit: z.string().trim().min(1).max(20),
  defaultQty: z.number().positive().max(1_000_000).nullish(),
});
const bodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  note: z.string().trim().max(300).nullish(),
  active: z.boolean().optional(),
  lines: z.array(lineSchema).max(TEMPLATE_MAX_LINES).optional(),
  /** Lưu thành mẫu từ một đơn sỉ cũ của chính khách này (thay cho `lines`). */
  fromOrderId: z.number().int().positive().optional(),
  /** Với `fromOrderId`: giữ số lượng của đơn làm số lượng mặc định (mặc định: để trống). */
  withQty: z.boolean().optional(),
});
type LineIn = z.infer<typeof lineSchema>;

const idParam = (v: string | undefined) => z.coerce.number().int().positive().parse(v);

async function activeCustomer(db: D1Database, id: number) {
  const cu = await db.prepare(`SELECT id, active, merged_into FROM customers WHERE id = ?`).bind(id).first<{ id: number; active: number; merged_into: number | null }>();
  if (!cu || cu.merged_into != null) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  return cu;
}

async function templateOf(db: D1Database, customerId: number, tid: number) {
  const t = await db.prepare(`SELECT * FROM order_templates WHERE id = ? AND customer_id = ?`).bind(tid, customerId).first<any>();
  if (!t) throw notFound("template_not_found", "Không tìm thấy đơn mẫu của khách này");
  return t;
}

/**
 * Kiểm dòng mẫu: hàng phải đang bán (không ngừng, không bị gộp), đơn vị có trong danh mục của hàng; trùng hàng → giữ dòng đầu.
 * `skipInactive`: bỏ qua hàng ngừng bán thay vì báo lỗi (dùng khi lưu mẫu từ đơn cũ). Hai lệnh D1 cho cả mẫu.
 */
async function checkLines(db: D1Database, lines: LineIn[], skipInactive = false) {
  const seen = new Set<number>();
  const uniq = lines.filter((l) => (seen.has(l.productId) ? false : (seen.add(l.productId), true)));
  if (!uniq.length) return { lines: [] as LineIn[], skipped: 0 };
  const ids = uniq.map((l) => l.productId);
  const { results: ps } = await db.prepare(`SELECT id, name, base_unit, active, merged_into FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all<{ id: number; name: string; base_unit: string; active: number; merged_into: number | null }>();
  const { results: us } = await db.prepare(`SELECT product_id, unit FROM product_units WHERE product_id ${IN_J}`).bind(jarr(ids)).all<{ product_id: number; unit: string }>();
  const pm = new Map(ps.map((p) => [p.id, p]));
  const units = new Set(us.map((u) => `${u.product_id}|${u.unit}`));
  const out: LineIn[] = [];
  let skipped = 0;
  for (const l of uniq) {
    const p = pm.get(l.productId);
    if (!p) throw new AppError(422, "product_not_found", `Không tìm thấy mặt hàng #${l.productId}`, { productId: l.productId });
    if (!p.active || p.merged_into != null) {
      if (skipInactive) { skipped++; continue; }
      throw new AppError(422, "product_inactive", `“${p.name}” đã ngừng bán — bỏ dòng này khỏi mẫu`, { productId: p.id });
    }
    let unit = l.unit;
    if (unit !== p.base_unit && !units.has(`${p.id}|${unit}`)) {
      if (skipInactive) unit = p.base_unit;
      else throw new AppError(422, "unknown_unit", `Đơn vị “${unit}” không có trong danh mục của “${p.name}”`, { productId: p.id });
    }
    out.push({ ...l, unit });
  }
  return { lines: out, skipped };
}

/** Dòng của một đơn sỉ cũ (phải của chính khách này) → dòng mẫu. */
async function linesFromOrder(db: D1Database, customerId: number, orderId: number, withQty: boolean): Promise<LineIn[]> {
  const o = await db.prepare(`SELECT id FROM orders WHERE id = ? AND customer_id = ? AND channel = 'b2b' AND kind = 'sale'`).bind(orderId, customerId).first();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn sỉ của khách này");
  // qty_milli theo đơn vị chính → đổi về đơn vị của dòng (factor_milli = số milli đơn vị chính trong 1 đơn vị dòng)
  const { results } = await db
    .prepare(
      `SELECT ol.product_id, ol.unit, COALESCE(ol.ordered_qty_milli, ol.qty_milli) AS q,
              COALESCE((SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = ol.product_id AND pu.unit = ol.unit), 1000) AS f
         FROM order_lines ol WHERE ol.order_id = ? ORDER BY ol.id`,
    )
    .bind(orderId)
    .all<{ product_id: number; unit: string; q: number; f: number }>();
  return results.map((r) => ({ productId: r.product_id, unit: r.unit, defaultQty: withQty && r.q > 0 ? Math.round((r.q / r.f) * 1000) / 1000 : null }));
}

const linesJson = (lines: LineIn[]) => JSON.stringify(lines.map((l, i) => ({ p: l.productId, u: l.unit, q: l.defaultQty ? Math.round(l.defaultQty * 1000) : null, s: i })));
/** Thêm dòng mẫu bằng MỘT lệnh (json_each); `tidSql` = biểu thức id mẫu. */
const insertLines = (db: D1Database, tidSql: string, binds: unknown[], json: string) =>
  db.prepare(
    `INSERT INTO order_template_lines(template_id, product_id, unit, default_qty_milli, sort)
     SELECT ${tidSql}, json_extract(value,'$.p'), json_extract(value,'$.u'), json_extract(value,'$.q'), json_extract(value,'$.s') FROM json_each(?)`,
  ).bind(...binds, json);

const shape = (t: any) => ({
  id: t.id, customerId: t.customer_id, name: t.name, note: t.note ?? null, active: !!t.active,
  lineCount: t.line_count ?? undefined, createdAt: t.created_at, updatedAt: t.updated_at, createdByName: t.created_by_name ?? undefined,
});

async function detail(db: D1Database, t: any) {
  const { results } = await db
    .prepare(
      `SELECT l.product_id, l.unit, l.default_qty_milli, l.sort, p.name, p.sku, p.base_unit, p.kind, p.active, p.merged_into
         FROM order_template_lines l JOIN products p ON p.id = l.product_id WHERE l.template_id = ? ORDER BY l.sort, l.product_id`,
    )
    .bind(t.id)
    .all<any>();
  return {
    ...shape(t),
    lineCount: results.length,
    lines: results.map((r) => ({
      productId: r.product_id, name: r.name, sku: r.sku, baseUnit: r.base_unit, kind: r.kind ?? "goods", unit: r.unit,
      defaultQty: r.default_qty_milli != null ? r.default_qty_milli / 1000 : null,
      // hàng đã ngừng bán / đã gộp: vẫn trả để người dùng thấy, màn đặt hàng tự bỏ
      productActive: !!r.active && r.merged_into == null,
    })),
  };
}

orderTemplateRoutes.get("/b2b/customers/:id/templates", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const cid = idParam(c.req.param("id"));
  await activeCustomer(db, cid);
  const all = c.req.query("all") === "1";
  const { results } = await db
    .prepare(
      `SELECT t.*, u.full_name AS created_by_name, (SELECT COUNT(*) FROM order_template_lines l WHERE l.template_id = t.id) AS line_count
         FROM order_templates t LEFT JOIN users u ON u.id = t.created_by
        WHERE t.customer_id = ? ${all ? "" : "AND t.active = 1"} ORDER BY t.active DESC, t.name, t.id`,
    )
    .bind(cid)
    .all<any>();
  return c.json({ items: results.map(shape), nextCursor: null });
});

orderTemplateRoutes.get("/b2b/customers/:id/templates/:tid", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const cid = idParam(c.req.param("id"));
  const t = await templateOf(db, cid, idParam(c.req.param("tid")));
  return c.json(await detail(db, t));
});

orderTemplateRoutes.post("/b2b/customers/:id/templates", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const cid = idParam(c.req.param("id"));
  const b = await parseBody(c, bodySchema);
  const cu = await activeCustomer(db, cid);
  if (!cu.active) throw new AppError(422, "customer_inactive", "Khách đang ngừng hoạt động");
  const fromOrder = b.fromOrderId != null;
  const raw = fromOrder ? await linesFromOrder(db, cid, b.fromOrderId!, !!b.withQty) : b.lines ?? [];
  const { lines, skipped } = await checkLines(db, raw, fromOrder);
  if (!lines.length) throw new AppError(422, "empty_template", fromOrder && skipped ? "Mọi hàng của đơn này đã ngừng bán" : "Mẫu cần ít nhất một mặt hàng");
  const user = c.get("user");
  const newId = `(SELECT MAX(id) FROM order_templates WHERE customer_id = ?)`;
  const [ins] = await db.batch([
    db.prepare(`INSERT INTO order_templates(customer_id, name, note, active, created_by) VALUES (?,?,?,?,?)`).bind(cid, b.name, b.note ?? null, b.active === false ? 0 : 1, user.id),
    // D1 chạy cả batch tuần tự trong một giao dịch: MAX(id) ngay sau INSERT là mẫu vừa tạo
    insertLines(db, newId, [cid], linesJson(lines)),
    auditStmt(c, { action: "b2b_template.create", entity: "order_template", entityId: cid, after: { name: b.name, fromOrderId: b.fromOrderId, lines: lines.length, skipped } }),
  ]);
  const t = await db.prepare(`SELECT * FROM order_templates WHERE id = ?`).bind(ins.meta.last_row_id).first<any>();
  return c.json({ ...(await detail(db, t)), skipped }, 201);
});

orderTemplateRoutes.put("/b2b/customers/:id/templates/:tid", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const cid = idParam(c.req.param("id"));
  const cur = await templateOf(db, cid, idParam(c.req.param("tid")));
  const b = await parseBody(c, bodySchema.partial().omit({ fromOrderId: true, withQty: true }));
  const stmts: D1PreparedStatement[] = [
    db.prepare(`UPDATE order_templates SET name = ?, note = ?, active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .bind(b.name ?? cur.name, b.note !== undefined ? b.note ?? null : cur.note, b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id),
  ];
  let n: number | undefined;
  if (b.lines) {
    const { lines } = await checkLines(db, b.lines);
    if (!lines.length) throw new AppError(422, "empty_template", "Mẫu cần ít nhất một mặt hàng");
    n = lines.length;
    stmts.push(db.prepare(`DELETE FROM order_template_lines WHERE template_id = ?`).bind(cur.id), insertLines(db, "?", [cur.id], linesJson(lines)));
  }
  stmts.push(auditStmt(c, { action: "b2b_template.update", entity: "order_template", entityId: cur.id, before: shape(cur), after: { name: b.name, note: b.note, active: b.active, lines: n } }));
  await db.batch(stmts);
  return c.json(await detail(db, await templateOf(db, cid, cur.id)));
});

orderTemplateRoutes.delete("/b2b/customers/:id/templates/:tid", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const cid = idParam(c.req.param("id"));
  const cur = await templateOf(db, cid, idParam(c.req.param("tid")));
  await db.batch([
    db.prepare(`DELETE FROM order_template_lines WHERE template_id = ?`).bind(cur.id),
    db.prepare(`DELETE FROM order_templates WHERE id = ?`).bind(cur.id),
    auditStmt(c, { action: "b2b_template.delete", entity: "order_template", entityId: cur.id, before: shape(cur) }),
  ]);
  return c.json({ ok: true });
});
