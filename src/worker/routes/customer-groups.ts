import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can, maskPhone } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { guarded, parseBody } from "../services/http";
import {
  FIELDS, RULE_TEMPLATES, countEligible, eligibleIds, fallbackGroupId, isWholesaleGroup, parseRule, ruleSchema, runGroup, validateRule, type Rule,
} from "../services/customer-groups";
import { SPEND } from "../services/customer-query";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Nhóm khách hàng (N3, N4): danh sách, mẫu gợi ý, đếm trước, tạo/sửa/xoá, chạy ngay, thành viên (đủ điều kiện / ghim tay / loại khỏi điều kiện).
 * Xem = b2b.view; ghim/loại thành viên = b2b.write; tạo/sửa/xoá/chạy nhóm = b2b.approve (vì nhóm quyết định giá).
 */
export const customerGroupRoutes = new Hono<AppBindings>();

const idOf = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(422, "validation_error", "Mã nhóm không hợp lệ");
  return n;
};

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "nhom";

/**
 * `canCost` (prices.view_cost): % lãi gợi ý giá của nhóm. Giá gợi ý ai cũng thấy, biết thêm % lãi là suy ra được giá nhập (A11-02).
 */
function groupView(g: any, extra: Record<string, unknown> = {}, canCost = false) {
  return {
    id: g.id, code: g.code, name: g.name, appliesTo: g.applies_to, discountBp: g.discount_bp, updateMode: g.update_mode, priority: g.priority,
    loyaltyEarn: g.loyalty_earn !== 0,
    ...(canCost ? { suggestMarginBp: g.suggest_margin_bp ?? null } : {}),
    rule: parseRule(g.auto_rule_json), ownerUserId: g.owner_user_id ?? null, ownerName: g.owner_name ?? null, note: g.note ?? null,
    createdAt: g.created_at ?? null, lastAutoRunAt: g.last_auto_run_at ?? null, lastAutoReason: g.last_auto_reason ?? null,
    ...extra,
  };
}

const SEL = `SELECT g.*, u.full_name AS owner_name FROM customer_groups g LEFT JOIN users u ON u.id = g.owner_user_id`;

async function loadGroup(db: D1Database, id: number) {
  const g = await db.prepare(`${SEL} WHERE g.id = ?`).bind(id).first<any>();
  if (!g) throw notFound("group_not_found", "Không tìm thấy nhóm khách hàng");
  return g;
}

// ---------------------------------------------------------------- danh sách + mẫu + đếm trước
customerGroupRoutes.get("/customer-groups", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const q = c.req.query("q")?.trim();
  const rows = (await db.prepare(`${SEL} ${q ? "WHERE g.name LIKE ? ESCAPE '\\'" : ""} ORDER BY g.id`).bind(...(q ? [`%${q.replace(/[\\%_]/g, "\\$&")}%`] : [])).all<any>()).results;
  const counts = new Map(
    (await db.prepare(`SELECT customer_group_id AS gid, COUNT(*) AS n FROM customers WHERE merged_into IS NULL AND customer_group_id IS NOT NULL GROUP BY customer_group_id`).all<{ gid: number; n: number }>()).results.map((r) => [r.gid, r.n]),
  );
  const lists = new Map(
    (await db.prepare(`SELECT customer_group_id AS gid, COUNT(*) AS n FROM price_lists WHERE customer_group_id IS NOT NULL AND active = 1 GROUP BY customer_group_id`).all<{ gid: number; n: number }>()).results.map((r) => [r.gid, r.n]),
  );
  return c.json({ items: rows.map((g) => groupView(g, { memberCount: counts.get(g.id) ?? 0, priceListCount: lists.get(g.id) ?? 0 }, can(c.get("user").role, "prices.view_cost"))) });
});

customerGroupRoutes.get("/customer-groups/fields", requirePerm("b2b.view"), (c) => c.json({ fields: Object.entries(FIELDS).map(([key, v]) => ({ key, ...v })) }));

customerGroupRoutes.get("/customer-groups/templates", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const items = [];
  for (const t of RULE_TEMPLATES) items.push({ ...t, count: await countEligible(db, t.rule, t.appliesTo) });
  return c.json({ items });
});

const groupBase = z.object({
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_]*$/, "Mã nhóm chỉ gồm chữ thường không dấu, số, gạch dưới").max(30).optional(),
  appliesTo: z.enum(["all", "retail", "b2b"]).default("all"),
  discountBp: z.number().int().min(0).max(10000).default(0),
  rule: ruleSchema.nullish(),
  updateMode: z.enum(["manual", "add_only", "add_remove"]).default("manual"),
  priority: z.number().int().min(0).max(1000).default(0),
  ownerUserId: z.number().int().positive().nullish(),
  note: z.string().trim().max(300).nullish(),
  /** PR 4b: khách trong nhóm có được tích điểm không (mặc định có). */
  loyaltyEarn: z.boolean().default(true),
  /** % lãi gợi ý giá (bp) cho khách trong nhóm: giá nhập gần nhất × (1 + %). null = dùng mức chung b2b.suggest_margin_bp. */
  suggestMarginBp: z.number().int().min(0).max(10000).nullish(),
});

/** Đặt % lãi gợi ý giá cần prices.view_cost (người không xem được giá vốn không thấy ô này). */
function assertMarginPerm(role: string, v: unknown) {
  if (v !== undefined && !can(role as any, "prices.view_cost")) throw new AppError(403, "forbidden", "Đặt % lãi gợi ý giá cần quyền xem giá vốn");
}

function checkConsistency(b: { appliesTo: string; discountBp: number; rule?: Rule | null; updateMode: string }) {
  if (b.rule) validateRule(b.rule);
  if (b.updateMode !== "manual" && !b.rule) throw new AppError(422, "rule_required", "Nhóm tự động cần ít nhất một điều kiện");
  if (b.updateMode !== "manual" && b.appliesTo === "b2b") throw new AppError(422, "b2b_group_manual", "Nhóm khách sỉ chỉ cập nhật thủ công và dùng bảng giá (không tự động)");
}

customerGroupRoutes.post("/customer-groups/preview", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ appliesTo: z.enum(["all", "retail", "b2b"]).default("all"), rule: ruleSchema }));
  validateRule(b.rule);
  const ids = await eligibleIds(db, b.rule, b.appliesTo);
  const pii = can(c.get("user").role, "customers.view_pii");
  const sample = ids.length
    ? (await db.prepare(`SELECT id, code, name, type, phone FROM customers WHERE id ${IN_J} ORDER BY id`).bind(jarr(ids.slice(0, 8))).all<any>()).results
    : [];
  return c.json({ count: ids.length, sample: sample.map((r) => ({ id: r.id, code: r.code, name: r.name, type: r.type, phone: pii ? r.phone : maskPhone(r.phone, "warehouse") })) });
});

// ---------------------------------------------------------------- tạo / sửa / xoá
customerGroupRoutes.post("/customer-groups", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const b = await parseBody(c, groupBase);
  assertMarginPerm(user.role, b.suggestMarginBp);
  checkConsistency(b);
  if (b.ownerUserId && !(await db.prepare(`SELECT 1 FROM users WHERE id = ?`).bind(b.ownerUserId).first())) throw new AppError(422, "invalid_owner", "Người phụ trách không tồn tại");
  let code = b.code ?? slug(b.name);
  for (let i = 2; i < 50 && (await db.prepare(`SELECT 1 FROM customer_groups WHERE code = ?`).bind(code).first()); i++) {
    if (b.code) throw conflict("group_code_taken", `Mã nhóm ${b.code} đã có`);
    code = `${slug(b.name)}_${i}`;
  }
  if (await db.prepare(`SELECT 1 FROM customer_groups WHERE lower(name) = lower(?)`).bind(b.name).first()) throw conflict("group_name_taken", "Đã có nhóm khách trùng tên");
  const r = await guarded(() =>
    db.batch([
      db
        .prepare(
          `INSERT INTO customer_groups(code, name, applies_to, discount_bp, auto_rule_json, update_mode, priority, owner_user_id, note, loyalty_earn, suggest_margin_bp, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        )
        .bind(code, b.name, b.appliesTo, b.discountBp, b.rule ? JSON.stringify(b.rule) : null, b.updateMode, b.priority, b.ownerUserId ?? null, b.note ?? null, b.loyaltyEarn ? 1 : 0, b.suggestMarginBp ?? null),
      auditStmt(c, { action: "customer_group.create", entity: "customer_group", entityId: code, after: { name: b.name, appliesTo: b.appliesTo, updateMode: b.updateMode, rule: b.rule ?? null, discountBp: b.discountBp, loyaltyEarn: b.loyaltyEarn, suggestMarginBp: b.suggestMarginBp ?? null } }, user.id),
    ]),
  );
  const id = r[0].meta.last_row_id as number;
  const applyNow = c.req.query("applyNow") === "1";
  const run = applyNow ? await runGroup(db, await loadGroup(db, id)) : null;
  return c.json(groupView(await loadGroup(db, id), run ? { applied: run } : {}, can(user.role, "prices.view_cost")), 201);
});

customerGroupRoutes.get("/customer-groups/:id", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const memberCount = (await db.prepare(`SELECT COUNT(*) n FROM customers WHERE customer_group_id = ? AND merged_into IS NULL`).bind(id).first<{ n: number }>())!.n;
  const locked = (await db.prepare(`SELECT COUNT(*) n FROM customers WHERE customer_group_id = ? AND group_locked = 1 AND merged_into IS NULL`).bind(id).first<{ n: number }>())!.n;
  const excluded = (await db.prepare(`SELECT COUNT(*) n FROM customer_group_exclusions WHERE group_id = ?`).bind(id).first<{ n: number }>())!.n;
  const rule = parseRule(g.auto_rule_json);
  const eligible = rule ? await countEligible(db, rule, g.applies_to) : 0;
  const priceLists = (await db.prepare(`SELECT id, name, channel, active FROM price_lists WHERE customer_group_id = ? ORDER BY id`).bind(id).all<any>()).results;
  return c.json(groupView(g, { memberCount, lockedCount: locked, excludedCount: excluded, eligibleCount: eligible, priceLists: priceLists.map((p) => ({ id: p.id, name: p.name, channel: p.channel, active: !!p.active })) }, can(c.get("user").role, "prices.view_cost")));
});

customerGroupRoutes.put("/customer-groups/:id", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const id = idOf(c.req.param("id"));
  const cur = await loadGroup(db, id);
  const b = await parseBody(c, groupBase.omit({ code: true, loyaltyEarn: true }).partial().extend({ loyaltyEarn: z.boolean().optional() }));
  assertMarginPerm(user.role, b.suggestMarginBp);
  const next = {
    name: b.name ?? cur.name,
    appliesTo: (b.appliesTo ?? cur.applies_to) as "all" | "retail" | "b2b",
    discountBp: b.discountBp ?? cur.discount_bp,
    rule: b.rule !== undefined ? b.rule : parseRule(cur.auto_rule_json),
    updateMode: (b.updateMode ?? cur.update_mode) as "manual" | "add_only" | "add_remove",
    priority: b.priority ?? cur.priority,
    ownerUserId: b.ownerUserId !== undefined ? b.ownerUserId : cur.owner_user_id,
    note: b.note !== undefined ? b.note : cur.note,
    loyaltyEarn: b.loyaltyEarn ?? cur.loyalty_earn !== 0,
    suggestMarginBp: (b.suggestMarginBp !== undefined ? b.suggestMarginBp : cur.suggest_margin_bp) ?? null,
  };
  checkConsistency(next);
  if (b.name && b.name.toLowerCase() !== String(cur.name).toLowerCase() && (await db.prepare(`SELECT 1 FROM customer_groups WHERE lower(name) = lower(?) AND id <> ?`).bind(b.name, id).first()))
    throw conflict("group_name_taken", "Đã có nhóm khách trùng tên");
  if (next.ownerUserId && !(await db.prepare(`SELECT 1 FROM users WHERE id = ?`).bind(next.ownerUserId).first())) throw new AppError(422, "invalid_owner", "Người phụ trách không tồn tại");
  await db.batch([
    db
      .prepare(`UPDATE customer_groups SET name=?, applies_to=?, discount_bp=?, auto_rule_json=?, update_mode=?, priority=?, owner_user_id=?, note=?, loyalty_earn=?, suggest_margin_bp=? WHERE id=?`)
      .bind(next.name, next.appliesTo, next.discountBp, next.rule ? JSON.stringify(next.rule) : null, next.updateMode, next.priority, next.ownerUserId ?? null, next.note ?? null, next.loyaltyEarn ? 1 : 0, next.suggestMarginBp, id),
    auditStmt(c, {
      action: "customer_group.update", entity: "customer_group", entityId: id,
      before: { name: cur.name, appliesTo: cur.applies_to, discountBp: cur.discount_bp, updateMode: cur.update_mode, rule: parseRule(cur.auto_rule_json), priority: cur.priority, loyaltyEarn: cur.loyalty_earn !== 0, suggestMarginBp: cur.suggest_margin_bp ?? null },
      after: next,
    }, user.id),
  ]);
  const applied = c.req.query("applyNow") === "1" ? await runGroup(db, await loadGroup(db, id)) : null;
  return c.json(groupView(await loadGroup(db, id), applied ? { applied } : {}, can(user.role, "prices.view_cost")));
});

customerGroupRoutes.delete("/customer-groups/:id", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const used = await db
    .prepare(`SELECT (SELECT COUNT(*) FROM customers WHERE customer_group_id = ?1) AS members, (SELECT COUNT(*) FROM price_lists WHERE customer_group_id = ?1) AS lists`)
    .bind(id)
    .first<{ members: number; lists: number }>();
  if (used!.members || used!.lists) throw conflict("group_in_use", `Không xoá được: nhóm còn ${used!.members} khách và ${used!.lists} bảng giá`, used);
  await db.batch([
    db.prepare(`DELETE FROM customer_group_exclusions WHERE group_id = ?`).bind(id),
    db.prepare(`DELETE FROM customer_groups WHERE id = ?`).bind(id),
    auditStmt(c, { action: "customer_group.delete", entity: "customer_group", entityId: id, before: { code: g.code, name: g.name } }),
  ]);
  return c.json({ ok: true });
});

customerGroupRoutes.post("/customer-groups/:id/apply", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  if (g.update_mode === "manual" || !g.auto_rule_json) throw new AppError(422, "group_manual", "Nhóm này cập nhật thủ công, không có điều kiện tự động");
  const r = await runGroup(db, g);
  await auditStmt(c, { action: "customer_group.apply", entity: "customer_group", entityId: id, after: r }).run();
  return c.json(r);
});

// ---------------------------------------------------------------- thành viên
customerGroupRoutes.get("/customer-groups/:id/members", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const q = c.req.query();
  const tab = q.tab ?? "members";
  if (!["members", "eligible", "excluded"].includes(tab)) throw new AppError(422, "validation_error", "tab không hợp lệ");
  const limit = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(q.offset ?? 0) || 0, 0);
  const pii = can(c.get("user").role, "customers.view_pii");
  const rule = parseRule(g.auto_rule_json);
  const eligible = rule ? new Set(await eligibleIds(db, rule, g.applies_to)) : new Set<number>();
  let idList: number[];
  if (tab === "members") idList = (await db.prepare(`SELECT id FROM customers WHERE customer_group_id = ? AND merged_into IS NULL ORDER BY id DESC`).bind(id).all<{ id: number }>()).results.map((r) => r.id);
  else if (tab === "eligible") idList = [...eligible].sort((a, b) => b - a);
  else idList = (await db.prepare(`SELECT customer_id AS id FROM customer_group_exclusions WHERE group_id = ? ORDER BY customer_id DESC`).bind(id).all<{ id: number }>()).results.map((r) => r.id);
  const total = idList.length;
  const pageIds = idList.slice(offset, offset + limit);
  const excluded = new Set((await db.prepare(`SELECT customer_id AS id FROM customer_group_exclusions WHERE group_id = ?`).bind(id).all<{ id: number }>()).results.map((r) => r.id));
  const rows = pageIds.length
    ? (await db.prepare(`SELECT cu.id, cu.code, cu.name, cu.type, cu.phone, cu.customer_group_id AS gid, cu.group_locked AS locked, ${SPEND} AS spend FROM customers cu WHERE cu.id ${IN_J}`).bind(jarr(pageIds)).all<any>()).results
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return c.json({
    total,
    items: pageIds.filter((x) => byId.has(x)).map((x) => {
      const r = byId.get(x)!;
      return {
        id: r.id, code: r.code, name: r.name, type: r.type, phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), spend: r.spend,
        member: r.gid === id, pinned: r.gid === id && !!r.locked, eligible: eligible.has(r.id), excluded: excluded.has(r.id),
      };
    }),
  });
});

const idsBody = z.object({ customerIds: z.array(z.number().int().positive()).min(1).max(200) });

async function loadCustomers(db: D1Database, ids: number[]) {
  const uniq = [...new Set(ids)];
  const rows = (await db.prepare(`SELECT id, type, customer_group_id AS gid, group_locked AS locked, active, merged_into, anonymized_at FROM customers WHERE id ${IN_J}`).bind(jarr(uniq)).all<any>()).results;
  if (rows.length !== uniq.length) throw new AppError(422, "customer_not_found", "Có khách không tồn tại");
  return rows;
}

/** Thêm thủ công = chuyển khách vào nhóm và GHIM (cron không chuyển đi). Gỡ luôn việc "loại khỏi điều kiện" nếu có. */
customerGroupRoutes.post("/customer-groups/:id/members", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const b = await parseBody(c, idsBody);
  const rows = await loadCustomers(db, b.customerIds);
  for (const r of rows) {
    if (r.merged_into || r.anonymized_at) throw new AppError(422, "customer_unavailable", "Có khách đã gộp hoặc đã ẩn danh");
  }
  const rowIds = jarr(rows.map((r) => r.id));
  await db.batch([
    db.prepare(`UPDATE customers SET customer_group_id = ?, group_locked = 1, version = version + 1 WHERE id ${IN_J}`).bind(id, rowIds),
    db.prepare(`DELETE FROM customer_group_exclusions WHERE group_id = ? AND customer_id ${IN_J}`).bind(id, rowIds),
    ...rows.map((r) => auditStmt(c, { action: "customer.group_change", entity: "customer", entityId: r.id, before: { customerGroupId: r.gid, locked: !!r.locked }, after: { customerGroupId: id, locked: true }, reason: `Thêm thủ công vào nhóm "${g.name}"` })),
  ]);
  return c.json({ updated: rows.length });
});

async function leaveStmts(c: any, db: D1Database, g: any, rows: any[], toGroupId: number | undefined, reason: string, exclude: boolean) {
  const stmts: D1PreparedStatement[] = [];
  for (const r of rows) {
    if (r.gid !== g.id) {
      if (!exclude) continue; // không ở nhóm này thì không có gì để gỡ
    } else {
      // PR 4b: khách đang ở nhóm giá sỉ không tự rơi về nhóm "le" (đổi giá) — phải chọn nhóm đích
      const to = toGroupId ?? ((await isWholesaleGroup(db, g.id)) ? null : await fallbackGroupId(db));
      if (!to) throw new AppError(422, "target_group_required", "Cần chọn nhóm khác để chuyển khách (nhóm giá sỉ không có nhóm mặc định)");
      if (to === g.id) throw new AppError(422, "target_same_group", "Nhóm đích trùng nhóm hiện tại");
      const t = await db.prepare(`SELECT id FROM customer_groups WHERE id = ?`).bind(to).first<{ id: number }>();
      if (!t) throw new AppError(422, "invalid_group", "Nhóm đích không tồn tại");
      stmts.push(
        db.prepare(`UPDATE customers SET customer_group_id = ?, group_locked = 0, version = version + 1 WHERE id = ? AND customer_group_id = ?`).bind(to, r.id, g.id),
        auditStmt(c, { action: "customer.group_change", entity: "customer", entityId: r.id, before: { customerGroupId: g.id, locked: !!r.locked }, after: { customerGroupId: to, locked: false }, reason }),
      );
    }
    if (exclude) stmts.push(db.prepare(`INSERT OR IGNORE INTO customer_group_exclusions(group_id, customer_id, created_by) VALUES (?,?,?)`).bind(g.id, r.id, c.get("user").id));
  }
  return stmts;
}

/** Bỏ khỏi nhóm: về nhóm chỉ định (hoặc nhóm mặc định "le" cho khách lẻ). Không loại khỏi điều kiện. */
customerGroupRoutes.post("/customer-groups/:id/members/remove", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const b = await parseBody(c, idsBody.extend({ toGroupId: z.number().int().positive().optional() }));
  const rows = await loadCustomers(db, b.customerIds);
  const stmts = await leaveStmts(c, db, g, rows, b.toGroupId, `Bỏ khỏi nhóm "${g.name}"`, false);
  if (stmts.length) await db.batch(stmts);
  return c.json({ updated: stmts.length / 2 });
});

/** Loại khỏi điều kiện: bỏ khỏi nhóm (nếu đang ở) và KHÔNG bao giờ tự thêm lại dù đủ điều kiện. */
customerGroupRoutes.post("/customer-groups/:id/members/exclude", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const g = await loadGroup(db, id);
  const b = await parseBody(c, idsBody.extend({ toGroupId: z.number().int().positive().optional() }));
  const rows = await loadCustomers(db, b.customerIds);
  const stmts = await leaveStmts(c, db, g, rows, b.toGroupId, `Loại khỏi điều kiện nhóm "${g.name}"`, true);
  stmts.push(auditStmt(c, { action: "customer_group.exclude", entity: "customer_group", entityId: id, after: { customerIds: rows.map((r) => r.id) } }));
  await db.batch(stmts);
  return c.json({ excluded: rows.length });
});

customerGroupRoutes.post("/customer-groups/:id/members/restore", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  await loadGroup(db, id);
  const b = await parseBody(c, idsBody);
  const r = await db.batch([
    db.prepare(`DELETE FROM customer_group_exclusions WHERE group_id = ? AND customer_id ${IN_J}`).bind(id, jarr(b.customerIds)),
    auditStmt(c, { action: "customer_group.restore", entity: "customer_group", entityId: id, after: { customerIds: b.customerIds } }),
  ]);
  return c.json({ restored: r[0].meta.changes });
});
