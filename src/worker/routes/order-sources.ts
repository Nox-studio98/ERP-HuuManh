import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { assertStmt } from "../services/guard";
import { guarded, parseBody } from "../services/http";

/** Danh mục nguồn đơn (Cài đặt → Nguồn đơn): Website, Zalo, Facebook, Điện thoại… gán cho từng đơn ở orders.source_code. */
export const orderSourceRoutes = new Hono<AppBindings>();

const sel = `SELECT s.code, s.name, s.channel, s.is_builtin AS isBuiltin, s.active, s.sort, s.created_at AS createdAt,
                    (SELECT COUNT(*) FROM orders o WHERE o.source_code = s.code) AS orderCount
               FROM order_sources s`;
const shape = (r: any) => ({ ...r, isBuiltin: !!r.isBuiltin, active: !!r.active });

orderSourceRoutes.get("/order-sources", requirePerm("orders.view"), async (c) => {
  const all = c.req.query("all") === "1";
  const { results } = await c.env.DB.prepare(`${sel} ${all ? "" : "WHERE s.active = 1"} ORDER BY s.sort, s.name`).all<any>();
  return c.json({ items: results.map(shape), nextCursor: null });
});

const name = z.string().trim().min(1, "Nhập tên nguồn").max(60);
const createSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,30}$/, "Mã chỉ gồm chữ thường không dấu, số, gạch dưới (2–30 ký tự)").optional(),
  name,
  channel: z.enum(["pos", "online", "b2b", "fresco", "social"]).nullish(),
  sort: z.number().int().min(0).max(100000).optional(),
});

/** Mã tự sinh từ tên: bỏ dấu, chữ thường, gạch dưới. */
const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);

orderSourceRoutes.post("/order-sources", requirePerm("settings.manage"), async (c) => {
  const b = await parseBody(c, createSchema);
  const db = c.env.DB;
  const code = b.code ?? slug(b.name);
  if (code.length < 2) throw new AppError(422, "validation_error", "Nhập mã nguồn (chữ không dấu)", { fields: { code: "Nhập mã nguồn" } });
  const sort = b.sort ?? ((await db.prepare(`SELECT COALESCE(MAX(sort), 0) + 10 AS s FROM order_sources`).first<{ s: number }>())?.s ?? 10);
  await guarded(
    () =>
      db.batch([
        db.prepare(`INSERT INTO order_sources(code, name, channel, sort) VALUES (?,?,?,?)`).bind(code, b.name, b.channel ?? "social", sort),
        auditStmt(c, { action: "order_source.create", entity: "order_source", entityId: code, after: { code, name: b.name, channel: b.channel ?? "social", sort } }),
      ]),
    "Mã nguồn đơn đã tồn tại",
  );
  return c.json(shape(await db.prepare(`${sel} WHERE s.code = ?`).bind(code).first()), 201);
});

const patchSchema = z
  .object({ name: name.optional(), active: z.boolean().optional(), sort: z.number().int().min(0).max(100000).optional() })
  .refine((b) => b.name !== undefined || b.active !== undefined || b.sort !== undefined, { message: "Không có gì để sửa" });

orderSourceRoutes.patch("/order-sources/:code", requirePerm("settings.manage"), async (c) => {
  const db = c.env.DB;
  const code = c.req.param("code");
  const cur = await db.prepare(`SELECT * FROM order_sources WHERE code = ?`).bind(code).first<any>();
  if (!cur) throw notFound("not_found", "Không tìm thấy nguồn đơn");
  const b = await parseBody(c, patchSchema);
  if (b.active === false && cur.is_builtin) throw new AppError(422, "builtin_source", "Nguồn hệ thống tự gán cho đơn nên không ẩn được (chỉ đổi tên)");
  const next = { name: b.name ?? cur.name, active: b.active === undefined ? cur.active : b.active ? 1 : 0, sort: b.sort ?? cur.sort };
  await db.batch([
    assertStmt(db, "order_source.patch", `SELECT EXISTS (SELECT 1 FROM order_sources WHERE code = ?)`, [code]),
    db.prepare(`UPDATE order_sources SET name = ?, active = ?, sort = ? WHERE code = ?`).bind(next.name, next.active, next.sort, code),
    auditStmt(c, { action: "order_source.update", entity: "order_source", entityId: code, before: { name: cur.name, active: cur.active, sort: cur.sort }, after: next }),
  ]);
  return c.json(shape(await db.prepare(`${sel} WHERE s.code = ?`).bind(code).first()));
});
