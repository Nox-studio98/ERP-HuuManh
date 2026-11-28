/**
 * Nhập đơn hàng loạt: đọc tin nhắn chat, bộ khớp tên, quy chuẩn tên gọi (từ điển, tên riêng theo khách, tên chưa nhận ra).
 * Các route đọc/khớp KHÔNG ghi gì. Tạo đơn đi qua POST /b2b/orders (aliasesToRemember / unmatchedNames).
 * Hợp đồng: docs/API-BULK-IMPORT.md.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { guarded, parseBody } from "../services/http";
import { matchNames, normName, loadRules, type MatchRules } from "../services/name-match";
import { loadBulkCustomer, parseChatLines, resolveChosen } from "../services/bulk-lines";
import { chatUnitOf, type ChatUnit } from "../services/chat-parse";

export const bulkImportRoutes = new Hono<AppBindings>();

const MAX_TEXT = 4000;
const MAX_LINES = 100;
const RULE_KEY: Record<keyof MatchRules, string> = { accent: "bulk.rule_accent", reorder: "bulk.rule_reorder", generic: "bulk.rule_generic", typo: "bulk.rule_typo" };

// ---------------------------------------------------------------- quy tắc tự hiểu

bulkImportRoutes.get("/bulk-import/rules", requirePerm("b2b.view"), async (c) => c.json(await loadRules(c.env.DB)));

bulkImportRoutes.put("/bulk-import/rules", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ accent: z.boolean().optional(), reorder: z.boolean().optional(), generic: z.boolean().optional(), typo: z.boolean().optional() }).strict());
  const before = await loadRules(db);
  const keys = (Object.keys(b) as (keyof MatchRules)[]).filter((k) => b[k] !== undefined);
  if (!keys.length) throw new AppError(422, "validation_error", "Không có quy tắc nào để đổi");
  await db.batch([
    ...keys.map((k) => db.prepare(`INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(RULE_KEY[k], b[k] ? "1" : "0")),
    auditStmt(c, { action: "bulk.rules_update", entity: "settings", entityId: "bulk.rule", before, after: { ...before, ...b } }),
  ]);
  return c.json(await loadRules(db));
});

// ---------------------------------------------------------------- khớp tên / đọc tin nhắn (chỉ đọc)

bulkImportRoutes.post("/bulk-import/match", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive().nullish(), names: z.array(z.string().max(200)).min(1).max(MAX_LINES) }));
  return c.json({ items: await matchNames(c.env.DB, b.customerId ?? null, b.names) });
});

bulkImportRoutes.post("/bulk-import/parse-chat", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive().nullish(), text: z.string().max(MAX_TEXT) }));
  if (b.text.split(/\r?\n/).filter((l) => l.trim()).length > MAX_LINES) throw new AppError(422, "too_many_lines", `Tin nhắn tối đa ${MAX_LINES} dòng`);
  const customer = b.customerId ? await loadBulkCustomer(c.env.DB, b.customerId) : null;
  return c.json(await parseChatLines(c.env.DB, customer, b.text));
});

const unitEnum = z.string().max(20).nullish();
bulkImportRoutes.post("/bulk-import/resolve", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive(), productId: z.number().int().positive(), qty: z.number().positive().max(1_000_000), unit: unitEnum }));
  const customer = await loadBulkCustomer(c.env.DB, b.customerId);
  const unit = b.unit ? (chatUnitOf(b.unit) as ChatUnit | null) : null;
  const line = await resolveChosen(c.env.DB, customer, b.productId, b.qty, unit);
  if (!line) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại, đã ngừng bán hoặc đã gộp mã");
  return c.json(line);
});

/** Ngữ cảnh tạo nhanh sản phẩm: bảng giá sỉ đang áp cho khách (nơi ghi giá của sản phẩm mới). */
bulkImportRoutes.get("/bulk-import/context", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const cid = Number(c.req.query("customerId")) || 0;
  const customer = cid ? await loadBulkCustomer(db, cid) : { id: 0, customer_group_id: null };
  const pl = await db
    .prepare(
      `SELECT id, name, kind FROM price_lists
        WHERE active = 1 AND channel IN ('b2b','all') AND customer_id IS NULL AND kind IN ('group','base')
          AND (customer_group_id IS NULL OR customer_group_id = ?)
        ORDER BY (customer_group_id IS NOT NULL) DESC, (channel = 'b2b') DESC, priority DESC, id LIMIT 1`,
    )
    .bind(customer.customer_group_id)
    .first<{ id: number; name: string; kind: string }>();
  const groups = (await db.prepare(`SELECT id, name FROM product_groups ORDER BY name`).all<{ id: number; name: string }>()).results;
  return c.json({ priceList: pl ?? null, productGroups: groups });
});

/** Thêm đơn vị quy đổi cho sản phẩm (vd 1 mớ = 0,3 kg) ngay khi nhập đơn. factorMilli = số milli đơn vị chính trong 1 đơn vị mới. */
bulkImportRoutes.post("/bulk-import/product-unit", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ productId: z.number().int().positive(), unit: z.string().regex(/^[a-z0-9_]{1,20}$/), factorMilli: z.number().int().min(1).max(1_000_000_000) }));
  const p = await db.prepare(`SELECT id, name, base_unit FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(b.productId).first<any>();
  if (!p) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại hoặc đã ngừng bán");
  if (b.unit === p.base_unit) throw conflict("duplicate", "Đây là đơn vị chính của sản phẩm");
  const has = await db.prepare(`SELECT 1 AS x FROM product_units WHERE product_id = ? AND unit = ?`).bind(b.productId, b.unit).first();
  if (has) throw conflict("duplicate", "Sản phẩm đã có đơn vị này");
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO product_units(product_id, unit, factor_milli) VALUES (?,?,?)`).bind(b.productId, b.unit, b.factorMilli),
      auditStmt(c, { action: "product.unit_add", entity: "product", entityId: b.productId, after: { unit: b.unit, factorMilli: b.factorMilli, productName: p.name } }),
    ]),
  );
  return c.json({ ok: true }, 201);
});

// ---------------------------------------------------------------- thẻ Quy chuẩn tên gọi

bulkImportRoutes.get("/bulk-import/summary", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const r = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM unmatched_names WHERE status = 'open') AS unmatched,
              (SELECT COUNT(*) FROM product_aliases) AS dictionary,
              (SELECT COUNT(*) FROM customer_product_aliases) AS customerAliases`,
    )
    .first<any>();
  return c.json({ unmatched: r.unmatched, dictionary: r.dictionary, customerAliases: r.customerAliases });
});

bulkImportRoutes.get("/bulk-import/unmatched", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const rows = (
    await db
      .prepare(
        `SELECT u.name_norm, u.name, u.seen_count, u.last_seen_at,
                (SELECT COUNT(*) FROM unmatched_name_customers x WHERE x.name_norm = u.name_norm) AS customer_count
           FROM unmatched_names u WHERE u.status = 'open' ORDER BY u.seen_count DESC, u.last_seen_at DESC LIMIT 100`,
      )
      .all<any>()
  ).results;
  const matches = await matchNames(db, null, rows.map((r) => r.name));
  return c.json({
    items: rows.map((r, i) => ({
      nameNorm: r.name_norm, name: r.name, seenCount: r.seen_count, customerCount: r.customer_count, lastSeenAt: r.last_seen_at,
      status: matches[i].status, candidates: matches[i].candidates, reason: matches[i].reason ?? null,
    })),
  });
});

/** Ghép tên chưa nhận ra vào một sản phẩm: thêm vào từ điển chung và đóng mục. */
bulkImportRoutes.post("/bulk-import/unmatched/resolve", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, z.object({ nameNorm: z.string().min(1).max(100), productId: z.number().int().positive() }));
  const row = await db.prepare(`SELECT * FROM unmatched_names WHERE name_norm = ?`).bind(b.nameNorm).first<any>();
  if (!row) throw notFound("not_found", "Không tìm thấy tên chưa nhận ra");
  const p = await db.prepare(`SELECT id, name FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(b.productId).first<any>();
  if (!p) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại hoặc đã ngừng bán");
  const now = new Date().toISOString();
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT OR IGNORE INTO product_aliases(product_id, alias_norm, alias, created_by) VALUES (?,?,?,?)`).bind(b.productId, b.nameNorm, row.name, u.id),
      db.prepare(`UPDATE unmatched_names SET status='resolved', resolved_product_id=?, resolved_by=?, resolved_at=? WHERE name_norm=?`).bind(b.productId, u.id, now, b.nameNorm),
      auditStmt(c, { action: "alias.resolve_unmatched", entity: "product", entityId: b.productId, after: { alias: row.name, aliasNorm: b.nameNorm, productName: p.name } }),
    ]),
  );
  return c.json({ ok: true });
});

bulkImportRoutes.post("/bulk-import/unmatched/dismiss", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, z.object({ nameNorm: z.string().min(1).max(100) }));
  const row = await db.prepare(`SELECT name FROM unmatched_names WHERE name_norm = ?`).bind(b.nameNorm).first<any>();
  if (!row) throw notFound("not_found", "Không tìm thấy tên chưa nhận ra");
  await db.batch([
    db.prepare(`UPDATE unmatched_names SET status='dismissed', resolved_by=?, resolved_at=? WHERE name_norm=? AND status='open'`).bind(u.id, new Date().toISOString(), b.nameNorm),
    auditStmt(c, { action: "alias.dismiss_unmatched", entity: "unmatched_name", entityId: b.nameNorm, after: { name: row.name } }),
  ]);
  return c.json({ ok: true });
});

// ---- Từ điển (tên gọi chung)

bulkImportRoutes.get("/bulk-import/dictionary", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const q = c.req.query("q")?.trim() ?? "";
  const qn = q ? normName(q) : "";
  const prods = (
    await db
      .prepare(
        `SELECT p.id, p.name, p.base_unit, g.name AS group_name FROM products p LEFT JOIN product_groups g ON g.id = p.group_id
          WHERE p.active = 1 AND p.merged_into IS NULL
            AND (EXISTS (SELECT 1 FROM product_aliases a WHERE a.product_id = p.id) OR ?1 <> '')
          ORDER BY p.name COLLATE NOCASE`,
      )
      .bind(qn)
      .all<any>()
  ).results;
  const aliases = (await db.prepare(`SELECT product_id, alias_norm, alias FROM product_aliases ORDER BY alias`).all<any>()).results;
  const custAliases = (
    await db
      .prepare(`SELECT a.product_id, a.alias, cu.name AS customer_name FROM customer_product_aliases a JOIN customers cu ON cu.id = a.customer_id ORDER BY a.alias`)
      .all<any>()
  ).results;
  const byProd = new Map<number, { alias: string; aliasNorm: string }[]>();
  for (const a of aliases) (byProd.get(a.product_id) ?? byProd.set(a.product_id, []).get(a.product_id)!).push({ alias: a.alias, aliasNorm: a.alias_norm });
  const cust = new Map<number, { alias: string; customerName: string }[]>();
  for (const a of custAliases) (cust.get(a.product_id) ?? cust.set(a.product_id, []).get(a.product_id)!).push({ alias: a.alias, customerName: a.customer_name });
  const items = prods
    .filter((p) => {
      if (!qn) return true;
      const hay = [normName(p.name), ...(byProd.get(p.id) ?? []).map((a) => a.aliasNorm)];
      return hay.some((h) => h.includes(qn));
    })
    .slice(0, 200)
    .map((p) => ({ productId: p.id, name: p.name, groupName: p.group_name, baseUnit: p.base_unit, aliases: byProd.get(p.id) ?? [], customerAliases: cust.get(p.id) ?? [] }));
  return c.json({ items });
});

bulkImportRoutes.post("/bulk-import/dictionary", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, z.object({ productId: z.number().int().positive(), alias: z.string().trim().min(1).max(100) }));
  const norm = normName(b.alias);
  if (!norm) throw new AppError(422, "validation_error", "Tên gọi không hợp lệ");
  const p = await db.prepare(`SELECT id, name FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(b.productId).first<any>();
  if (!p) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại hoặc đã ngừng bán");
  if (norm === normName(p.name)) throw conflict("alias_same_as_name", "Tên gọi trùng tên sản phẩm");
  const dup = await db.prepare(`SELECT 1 AS x FROM product_aliases WHERE alias_norm = ? AND product_id = ?`).bind(norm, b.productId).first();
  if (dup) throw conflict("duplicate", "Tên gọi này đã có cho sản phẩm");
  const other = await db
    .prepare(`SELECT p.name FROM product_aliases a JOIN products p ON p.id = a.product_id WHERE a.alias_norm = ? AND a.product_id <> ? LIMIT 1`)
    .bind(norm, b.productId)
    .first<{ name: string }>();
  const now = new Date().toISOString();
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO product_aliases(product_id, alias_norm, alias, created_by) VALUES (?,?,?,?)`).bind(b.productId, norm, b.alias, u.id),
      db.prepare(`UPDATE unmatched_names SET status='resolved', resolved_product_id=?, resolved_by=?, resolved_at=? WHERE name_norm=? AND status='open'`).bind(b.productId, u.id, now, norm),
      auditStmt(c, { action: "alias.add", entity: "product", entityId: b.productId, after: { alias: b.alias, aliasNorm: norm, productName: p.name } }),
    ]),
  );
  return c.json({ ok: true, alsoUsedBy: other?.name ?? null }, 201);
});

bulkImportRoutes.delete("/bulk-import/dictionary/:productId/:aliasNorm", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const pid = Number(c.req.param("productId"));
  const norm = c.req.param("aliasNorm");
  const row = await db.prepare(`SELECT alias FROM product_aliases WHERE product_id = ? AND alias_norm = ?`).bind(pid, norm).first<{ alias: string }>();
  if (!row) throw notFound("not_found", "Không tìm thấy tên gọi");
  await db.batch([
    db.prepare(`DELETE FROM product_aliases WHERE product_id = ? AND alias_norm = ?`).bind(pid, norm),
    auditStmt(c, { action: "alias.remove", entity: "product", entityId: pid, before: { alias: row.alias, aliasNorm: norm } }),
  ]);
  return c.json({ ok: true });
});

// ---- Tên riêng theo khách

bulkImportRoutes.get("/bulk-import/customer-aliases", requirePerm("b2b.view"), async (c) => {
  const customerId = Number(c.req.query("customerId")) || null;
  const { results } = await c.env.DB
    .prepare(
      `SELECT a.customer_id, cu.name AS customer_name, a.alias, a.alias_norm, a.product_id, p.name AS product_name, a.unit, a.uses, a.last_used_at
         FROM customer_product_aliases a JOIN customers cu ON cu.id = a.customer_id JOIN products p ON p.id = a.product_id
        ${customerId ? "WHERE a.customer_id = ?" : ""} ORDER BY a.last_used_at DESC LIMIT 300`,
    )
    .bind(...(customerId ? [customerId] : []))
    .all<any>();
  return c.json({
    items: results.map((r) => ({
      customerId: r.customer_id, customerName: r.customer_name, alias: r.alias, aliasNorm: r.alias_norm, productId: r.product_id, productName: r.product_name,
      unit: r.unit, uses: r.uses, lastUsedAt: r.last_used_at,
    })),
  });
});

/** Nâng tên riêng của khách lên dùng chung (từ điển). */
bulkImportRoutes.post("/bulk-import/customer-aliases/promote", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive(), aliasNorm: z.string().min(1).max(100) }));
  const row = await db.prepare(`SELECT * FROM customer_product_aliases WHERE customer_id = ? AND alias_norm = ?`).bind(b.customerId, b.aliasNorm).first<any>();
  if (!row) throw notFound("not_found", "Không tìm thấy tên riêng của khách");
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO product_aliases(product_id, alias_norm, alias, created_by) VALUES (?,?,?,?)`).bind(row.product_id, row.alias_norm, row.alias, u.id),
    db.prepare(`DELETE FROM customer_product_aliases WHERE customer_id = ? AND alias_norm = ?`).bind(b.customerId, b.aliasNorm),
    auditStmt(c, { action: "alias.promote", entity: "product", entityId: row.product_id, before: { customerId: b.customerId }, after: { alias: row.alias, aliasNorm: row.alias_norm } }),
  ]);
  return c.json({ ok: true });
});

bulkImportRoutes.delete("/bulk-import/customer-aliases/:customerId/:aliasNorm", requirePerm("products.write"), async (c) => {
  const db = c.env.DB;
  const cid = Number(c.req.param("customerId"));
  const norm = c.req.param("aliasNorm");
  const row = await db.prepare(`SELECT alias, product_id FROM customer_product_aliases WHERE customer_id = ? AND alias_norm = ?`).bind(cid, norm).first<any>();
  if (!row) throw notFound("not_found", "Không tìm thấy tên riêng của khách");
  await db.batch([
    db.prepare(`DELETE FROM customer_product_aliases WHERE customer_id = ? AND alias_norm = ?`).bind(cid, norm),
    auditStmt(c, { action: "customer_alias.remove", entity: "customer", entityId: cid, before: { alias: row.alias, productId: row.product_id } }),
  ]);
  return c.json({ ok: true });
});


