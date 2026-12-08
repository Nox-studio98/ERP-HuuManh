// Danh mục đơn vị tính: GET/POST/PATCH /units. Không xoá đơn vị đang dùng — chỉ ngừng dùng.
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, notFound } from "../lib/errors";
import { parseBody } from "../services/http";

export const unitRoutes = new Hono<AppBindings>();

const codeSchema = z.string().trim().min(1).max(20).regex(/^[a-z0-9_]+$/, "Mã chỉ gồm chữ thường không dấu, số, gạch dưới");
const SEL = `SELECT u.code, u.name, u.is_weight AS isWeight, u.active, u.sort,
  (SELECT COUNT(*) FROM products p WHERE p.base_unit = u.code) + (SELECT COUNT(*) FROM product_units pu WHERE pu.unit = u.code) AS usedCount FROM units u`;
const out = (r: any) => ({ ...r, isWeight: !!r.isWeight, active: !!r.active });

unitRoutes.get("/units", requirePerm("inventory.view"), async (c) => {
  const { results } = await c.env.DB.prepare(`${SEL} ORDER BY u.sort, u.name`).all<any>();
  return c.json({ items: results.map(out), nextCursor: null });
});

unitRoutes.post("/units", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, z.object({ code: codeSchema, name: z.string().trim().min(1).max(40), isWeight: z.boolean().default(false) }));
  const db = c.env.DB;
  if (await db.prepare(`SELECT 1 FROM units WHERE code = ?`).bind(b.code).first()) throw new AppError(409, "duplicate", "Mã đơn vị đã tồn tại", { fields: { code: "Mã đơn vị đã tồn tại" } });
  const next = ((await db.prepare(`SELECT COALESCE(MAX(sort),0) m FROM units WHERE sort < 900`).first<{ m: number }>())?.m ?? 0) + 10;
  await db.batch([
    db.prepare(`INSERT INTO units(code, name, is_weight, active, sort) VALUES (?,?,?,1,?)`).bind(b.code, b.name, b.isWeight ? 1 : 0, next),
    auditStmt(c, { action: "unit.create", entity: "unit", entityId: b.code, after: b }),
  ]);
  return c.json(out(await db.prepare(`${SEL} WHERE u.code = ?`).bind(b.code).first()), 201);
});

unitRoutes.patch("/units/:code", requirePerm("products.write"), async (c) => {
  const code = c.req.param("code");
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(40).optional(), isWeight: z.boolean().optional(), active: z.boolean().optional(), sort: z.number().int().min(0).max(100000).optional() }));
  const db = c.env.DB;
  const cur = await db.prepare(`${SEL} WHERE u.code = ?`).bind(code).first<any>();
  if (!cur) throw notFound("not_found", "Không có đơn vị này");
  await db.batch([
    db.prepare(`UPDATE units SET name = COALESCE(?2, name), is_weight = COALESCE(?3, is_weight), active = COALESCE(?4, active), sort = COALESCE(?5, sort) WHERE code = ?1`)
      .bind(code, b.name ?? null, b.isWeight == null ? null : b.isWeight ? 1 : 0, b.active == null ? null : b.active ? 1 : 0, b.sort ?? null),
    auditStmt(c, { action: "unit.update", entity: "unit", entityId: code, before: out(cur), after: b }),
  ]);
  return c.json(out(await db.prepare(`${SEL} WHERE u.code = ?`).bind(code).first()));
});
