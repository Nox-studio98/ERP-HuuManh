import { Hono } from "hono";
import { foldLike } from "../lib/fold";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can, maskPhone } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { assertStmt } from "../services/guard";
import { addVnRange, guarded, likeOf, pageParams, parseBody } from "../services/http";
import { pointsStmts, loyaltyConfig } from "../services/loyalty-points";
import { customerDebtStatus, INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { getSettingInt } from "../services/settings";
import { vnDate } from "../lib/time";
import { assertGroupExists, groupChangeAffectsPrice } from "../services/customer-groups";
import { assertPhoneFree } from "./customers";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * API cũ /api/v1/retail-customers — giữ để tương thích client cũ. PR 4b: KHÔNG còn lọc theo `customers.type`; mọi khách (chưa gộp)
 * xem/sửa/gộp được qua đây như qua /customers. Giao diện mới dùng /customers.
 * Quyền: xem = b2b.view (như khách sỉ; SĐT/email che nếu thiếu customers.view_pii); sửa / ngừng / gộp / gán nhóm = b2b.write (chủ, quản lý).
 */
export const retailCustomerRoutes = new Hono<AppBindings>();

// Chi tiêu = đơn bán hoàn tất trừ phiếu trả hoàn tất (mọi kênh: POS, online, social)
const SPEND = `(SELECT COALESCE(SUM(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END), 0) FROM orders o WHERE o.customer_id = cu.id AND o.status = 'completed')`;
const LAST = `(SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = cu.id AND o.kind = 'sale' AND o.status = 'completed')`;
const ORDERS_N = `(SELECT COUNT(*) FROM orders o WHERE o.customer_id = cu.id AND o.kind = 'sale' AND o.status = 'completed')`;

const SEL = `SELECT cu.*, g.name AS group_name, ${SPEND} AS spend, ${LAST} AS last_purchase_at, ${ORDERS_N} AS orders_count
               FROM customers cu LEFT JOIN customer_groups g ON g.id = cu.customer_group_id`;

const phoneOf = (r: any, pii: boolean) => (pii ? r.phone : maskPhone(r.phone, "warehouse"));
const maskEmail = (e: string | null, pii: boolean) => (e && !pii ? "***" : e ?? null);

function shape(r: any, pii: boolean, dv = true) {
  return {
    id: r.id, code: r.code, name: r.name, phone: phoneOf(r, pii), email: maskEmail(r.email, pii),
    // C2-11: ngày sinh (chỉ giữ MM-DD cho khuyến mãi sinh nhật), ghi chú và địa chỉ che khi thiếu customers.view_pii
    birthday: pii ? r.birthday ?? null : r.birthday ? String(r.birthday).slice(-5) : null, gender: r.gender ?? null,
    address: pii ? r.address ?? null : r.address ? "***" : null, note: pii ? r.note ?? null : r.note ? "***" : null,
    customerGroupId: r.customer_group_id, groupName: r.group_name ?? null,
    points: r.points, active: !!r.active, mergedInto: r.merged_into ?? null, version: r.version, createdAt: r.created_at ?? null,
    spend: r.spend ?? 0, ordersCount: r.orders_count ?? 0, lastPurchaseAt: r.last_purchase_at ?? null,
    // B1: bán nợ khách lẻ — hạn mức / kỳ hạn chỉ cho người có debt.view (N7)
    ...(dv ? { creditLimit: r.credit_limit ?? 0, paymentTermsDays: r.payment_terms_days ?? 0 } : {}),
    area: r.area ?? null, anonymized: !!r.anonymized_at, groupLocked: !!r.group_locked,
    marketingConsentAt: pii ? r.marketing_consent_at ?? null : null, marketingConsentSource: pii ? r.marketing_consent_source ?? null : null,
  };
}

async function loadRetail(db: D1Database, id: number) {
  const r = await db.prepare(`${SEL} WHERE cu.id = ?`).bind(id).first<any>();
  if (!r) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  return r;
}

const idParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(422, "validation_error", "Mã khách không hợp lệ");
  return n;
};

const birthdaySchema = z.string().trim().regex(/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Ngày sinh dạng YYYY-MM-DD hoặc MM-DD");
const phoneSchema = z.string().trim().regex(/^[0-9+ ]{8,15}$/, "Số điện thoại không hợp lệ");
const normPhone = (p: string) => p.replace(/\s/g, "");

// ---------------------------------------------------------------- danh sách
retailCustomerRoutes.get("/retail-customers", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const pii = can(c.get("user").role, "customers.view_pii");
  const { limit, cursor } = pageParams(c);
  const q = c.req.query();
  const where: string[] = [`cu.merged_into IS NULL`];
  const binds: unknown[] = [];
  const status = q.status ?? "active";
  if (!["active", "inactive", "all"].includes(status)) throw new AppError(422, "validation_error", "status không hợp lệ");
  if (status !== "all") where.push(`cu.active = ${status === "active" ? 1 : 0}`);
  if (q.q?.trim()) {
    // SĐT chỉ tìm được khi có customers.view_pii (tránh dò danh bạ qua kết quả lọc)
    const like = likeOf(q.q);
    where.push(pii ? `(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR cu.phone LIKE ? ESCAPE '\\')` : `(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\')`);
    binds.push(foldLike(q.q), like);
    if (pii) binds.push(like);
  }
  if (q.customerGroupId) (where.push(`cu.customer_group_id = ?`), binds.push(Number(q.customerGroupId) || 0));
  if (q.hasPoints === "1") where.push(`cu.points > 0`);
  if (q.hasPoints === "0") where.push(`cu.points = 0`);
  if (q.purchased === "0") where.push(`${LAST} IS NULL`);
  if (q.purchased === "1") where.push(`${LAST} IS NOT NULL`);
  addVnRange({ from: q.lastFrom, to: q.lastTo }, LAST, where, binds); // ngày mua gần nhất trong khoảng
  const filterWhere = where.join(" AND ");
  const filterBinds = [...binds];
  if (cursor) (where.push(`cu.id < ?`), binds.push(cursor));
  const rows = (await db.prepare(`${SEL} WHERE ${where.join(" AND ")} ORDER BY cu.id DESC LIMIT ?`).bind(...binds, limit + 1).all<any>()).results;
  const page = rows.slice(0, limit);
  const sum = await db
    .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${SPEND}), 0) AS spend, COALESCE(SUM(cu.points), 0) AS points FROM customers cu WHERE ${filterWhere}`)
    .bind(...filterBinds)
    .first<{ n: number; spend: number; points: number }>();
  return c.json({
    items: page.map((r) => shape(r, pii, can(c.get("user").role, "debt.view"))),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    summary: { count: sum?.n ?? 0, totalSpend: sum?.spend ?? 0, totalPoints: sum?.points ?? 0 },
  });
});

// ---------------------------------------------------------------- chi tiết
/** Khối riêng của khách lẻ: công nợ (chỉ khi có debt.view), điểm, đơn, tài khoản website, hồ sơ đã gộp, khách sỉ liên kết. */
export async function retailExtras(c: Context<AppBindings>, r: any) {
  const db = c.env.DB;
  const id = r.id as number;
  const pii = can(c.get("user").role, "customers.view_pii");
  const cfg = await loyaltyConfig(db);
  const ledger = (
    await db.prepare(`SELECT id, order_id, kind, points, note, created_by, created_at FROM loyalty_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 200`).bind(id).all<any>()
  ).results;
  const orders = (
    await db
      .prepare(`SELECT id, code, channel, kind, status, total, paid_total, created_at FROM orders WHERE customer_id = ? AND status <> 'draft' ORDER BY id DESC LIMIT 100`)
      .bind(id)
      .all<any>()
  ).results;
  const accounts = (
    await db.prepare(`SELECT id, email, phone, full_name, active, created_at FROM shop_accounts WHERE customer_id = ? AND deleted_at IS NULL ORDER BY id`).bind(id).all<any>()
  ).results;
  const merged = (await db.prepare(`SELECT id, code, name FROM customers WHERE merged_into = ? ORDER BY id`).bind(id).all<any>()).results;
  // B1: công nợ (hoá đơn mở, phiếu thu) — chỉ người có quyền xem công nợ
  let debt: unknown = null;
  if (can(c.get("user").role, "debt.view")) {
    const st = await customerDebtStatus(db, id);
    const today = vnDate();
    const invoices = (
      await db
        .prepare(
          `SELECT i.id, i.code, i.kind, i.issue_date, i.due_date, i.total, ${INVOICE_OUTSTANDING_SQL} AS os, (SELECT o.code FROM orders o WHERE o.id = i.order_id) AS order_code
             FROM invoices i WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement') ORDER BY i.id DESC LIMIT 100`,
        )
        .bind(id)
        .all<any>()
    ).results;
    const payments = (
      await db
        .prepare(`SELECT code, amount, method, paid_at, status, note FROM debt_payments WHERE partner_type = 'customer' AND partner_id = ? AND direction = 'in' ORDER BY id DESC LIMIT 50`)
        .bind(id)
        .all<any>()
    ).results;
    debt = {
      outstanding: st.outstanding, balance: st.balance, unapplied: st.unapplied, overdueAmount: st.overdueAmount, oldestOverdueDays: st.oldestOverdueDays, available: Math.max(0, st.creditLimit - st.outstanding),
      invoices: invoices.map((i) => ({ id: i.id, code: i.code, orderCode: i.order_code, issueDate: i.issue_date, dueDate: i.due_date, total: i.total, outstanding: i.os, overdueDays: i.os > 0 ? Math.max(0, Math.round((Date.parse(today) - Date.parse(i.due_date)) / 86400_000)) : 0 })),
      payments: payments.map((p) => ({ code: p.code, amount: p.amount, method: p.method, paidAt: p.paid_at, status: p.status, note: p.note })),
    };
  }
  const linkedB2b = (await db.prepare(`SELECT id, code, name FROM customers WHERE linked_retail_id = ? ORDER BY id`).bind(id).all<any>()).results;
  return {
    debt,
    loyalty: {
      enabled: cfg.enabled, pointValueVnd: cfg.pointValueVnd,
      ledger: ledger.map((l) => ({ id: l.id, orderId: l.order_id, kind: l.kind, points: l.points, note: l.note, createdBy: l.created_by, createdAt: l.created_at })),
    },
    orders: orders.map((o) => ({ id: o.id, code: o.code, channel: o.channel, kind: o.kind, status: o.status, total: o.total, paidTotal: o.paid_total, createdAt: o.created_at })),
    shopAccounts: accounts.map((a) => ({
      id: a.id, email: pii ? a.email : "***", phone: pii ? a.phone : maskPhone(a.phone, "warehouse"), fullName: a.full_name, active: !!a.active, createdAt: a.created_at,
    })),
    mergedFrom: merged,
    linkedB2b,
  };
}

retailCustomerRoutes.get("/retail-customers/:id", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const r = await loadRetail(db, idParam(c.req.param("id")));
  return c.json({ ...shape(r, can(role, "customers.view_pii"), can(role, "debt.view")), ...(await retailExtras(c, r)) });
});

// ---------------------------------------------------------------- sửa thông tin (có version)
const patchSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().trim().min(1).max(150).optional(),
  phone: phoneSchema.nullable().optional(),
  email: z.string().trim().email().max(120).nullable().optional(),
  birthday: birthdaySchema.nullable().optional(),
  gender: z.enum(["male", "female", "other"]).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  customerGroupId: z.number().int().positive().optional(),
  area: z.string().trim().max(60).nullable().optional(),
  ownerUserId: z.number().int().positive().nullable().optional(),
  /** NĐ13: ghi nhận / thu hồi đồng ý nhận ưu đãi. */
  marketingConsent: z.object({ source: z.enum(["store", "web", "phone", "import"]) }).nullable().optional(),
});

retailCustomerRoutes.patch("/retail-customers/:id", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c.req.param("id"));
  const b = await parseBody(c, patchSchema);
  const cur = await loadRetail(db, id);
  if (cur.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  if (cur.version !== b.version) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: cur.version });
  if (cur.anonymized_at) throw new AppError(422, "customer_anonymized", "Hồ sơ đã ẩn danh theo yêu cầu của khách (NĐ13), không sửa được");
  const groupChanged = b.customerGroupId !== undefined && b.customerGroupId !== cur.customer_group_id;
  if (b.customerGroupId) await assertGroupExists(db, b.customerGroupId);
  // cùng luật với PUT /customers/:id: đổi nhóm làm đổi giá bán cần quyền duyệt
  if (groupChanged && !can(c.get("user").role, "b2b.approve") && (await groupChangeAffectsPrice(db, cur.customer_group_id, b.customerGroupId)))
    throw new AppError(403, "forbidden", "Đổi sang/khỏi nhóm khách có bảng giá riêng cần quyền duyệt");
  const phone = b.phone === undefined ? undefined : b.phone === null ? null : normPhone(b.phone);
  if (phone && phone !== cur.phone && cur.active) await assertPhoneFree(db, phone, id, cur.tax_code);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const set = (col: string, key: string, v: unknown) => {
    if (v === undefined) return;
    sets.push(`${col} = ?`);
    vals.push(v);
    before[key] = cur[col];
    after[key] = v;
  };
  set("name", "name", b.name);
  set("phone", "phone", phone);
  set("email", "email", b.email);
  set("birthday", "birthday", b.birthday);
  set("gender", "gender", b.gender);
  set("address", "address", b.address);
  set("note", "note", b.note);
  set("customer_group_id", "customerGroupId", b.customerGroupId);
  set("area", "area", b.area);
  set("owner_user_id", "ownerUserId", b.ownerUserId);
  if (groupChanged) sets.push("group_locked = 1"); // đổi nhóm bằng tay = ghim, cron nhóm tự động không chuyển đi
  if (b.marketingConsent !== undefined) {
    set("marketing_consent_at", "marketingConsentAt", b.marketingConsent ? new Date().toISOString() : null);
    set("marketing_consent_source", "marketingConsentSource", b.marketingConsent?.source ?? null);
  }
  if (!sets.length) throw new AppError(422, "validation_error", "Không có thông tin nào để cập nhật");
  await guarded(() =>
    db.batch([
      assertStmt(db, "retail_customer.update", `SELECT version = ? AND merged_into IS NULL FROM customers WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE customers SET ${sets.join(", ")}, version = version + 1 WHERE id = ?`).bind(...vals, id),
      auditStmt(c, { action: "retail_customer.update", entity: "customer", entityId: id, before, after }),
    ]),
  );
  const pii = can(c.get("user").role, "customers.view_pii");
  return c.json(shape(await loadRetail(db, id), pii, can(c.get("user").role, "debt.view")));
});

// ---------------------------------------------------------------- B1: hạn mức nợ + kỳ hạn (luồng A-10 như khách sỉ)
const creditSchema = z.object({
  version: z.number().int().positive(),
  creditLimit: z.number().int().min(0).max(10_000_000_000).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  reason: z.string().trim().min(3).max(300),
});

/**
 * Đặt hạn mức nợ / kỳ hạn cho khách lẻ. Cần b2b.write + b2b.approve (quản lý, chủ). Chủ (b2b.credit_override) đặt tuỳ ý; quản lý chỉ đặt tới
 * `b2b.new_credit_limit_max_vnd` / `b2b.new_payment_terms_max_days` (hoặc hạ xuống) — phần vượt thành yêu cầu duyệt `customer.credit_change` gửi chủ (A-10).
 */
retailCustomerRoutes.put("/retail-customers/:id/credit", requirePerm("b2b.write", "b2b.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const id = idParam(c.req.param("id"));
  const b = await parseBody(c, creditSchema);
  const cur = await loadRetail(db, id);
  if (cur.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  if (cur.version !== b.version) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: cur.version });
  const limitChanged = b.creditLimit !== undefined && b.creditLimit !== cur.credit_limit;
  const termsChanged = b.paymentTermsDays !== undefined && b.paymentTermsDays !== cur.payment_terms_days;
  if (!limitChanged && !termsChanged) throw new AppError(422, "validation_error", "Không có thay đổi hạn mức hoặc kỳ hạn");
  const owner = can(user.role, "b2b.credit_override");
  const maxLimit = await getSettingInt(db, "b2b.new_credit_limit_max_vnd", 50_000_000);
  const maxDays = await getSettingInt(db, "b2b.new_payment_terms_max_days", 30);
  const overLimit = limitChanged && b.creditLimit! > Math.max(maxLimit, cur.credit_limit);
  const overTerms = termsChanged && b.paymentTermsDays! > Math.max(maxDays, cur.payment_terms_days);
  const deferred = !owner && (overLimit || overTerms) ? { creditLimit: overLimit ? b.creditLimit : undefined, paymentTermsDays: overTerms ? b.paymentTermsDays : undefined } : null;
  const nextLimit = deferred?.creditLimit !== undefined ? cur.credit_limit : b.creditLimit ?? cur.credit_limit;
  const nextTerms = deferred?.paymentTermsDays !== undefined ? cur.payment_terms_days : b.paymentTermsDays ?? cur.payment_terms_days;
  await guarded(() =>
    db.batch([
      assertStmt(db, "retail_customer.credit", `SELECT version = ? AND merged_into IS NULL FROM customers WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE customers SET credit_limit = ?, payment_terms_days = ?, version = version + 1 WHERE id = ?`).bind(nextLimit, nextTerms, id),
      auditStmt(c, {
        action: "retail_customer.credit", entity: "customer", entityId: id,
        before: { credit_limit: cur.credit_limit, payment_terms_days: cur.payment_terms_days }, after: { credit_limit: nextLimit, payment_terms_days: nextTerms }, reason: b.reason,
      }),
      ...(deferred
        ? [
            db
              .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('customer.credit_change','customer',?,?,?,?)`)
              .bind(String(id), JSON.stringify({ ...deferred, code: cur.code, currentCreditLimit: cur.credit_limit, currentPaymentTermsDays: cur.payment_terms_days }), b.reason, user.id),
          ]
        : []),
    ]),
  );
  const pii = can(user.role, "customers.view_pii");
  return c.json({ ...shape(await loadRetail(db, id), pii, true), ...(deferred ? { creditApprovalPending: true, requestedCreditLimit: deferred.creditLimit ?? null, requestedPaymentTermsDays: deferred.paymentTermsDays ?? null } : {}) });
});

// ---------------------------------------------------------------- ngừng / kích hoạt
retailCustomerRoutes.post("/retail-customers/:id/active", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idParam(c.req.param("id"));
  const b = await parseBody(c, z.object({ active: z.boolean(), version: z.number().int().positive(), reason: z.string().trim().max(300).optional() }));
  const cur = await loadRetail(db, id);
  if (cur.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  if (cur.version !== b.version) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: cur.version });
  if (b.active && cur.anonymized_at) throw new AppError(422, "customer_anonymized", "Hồ sơ đã ẩn danh theo yêu cầu của khách (NĐ13), không kích hoạt lại được");
  if (b.active && !cur.active) await assertPhoneFree(db, cur.phone, id, cur.tax_code);
  await guarded(() =>
    db.batch([
      assertStmt(db, "retail_customer.active", `SELECT version = ? AND merged_into IS NULL FROM customers WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE customers SET active = ?, version = version + 1 WHERE id = ?`).bind(b.active ? 1 : 0, id),
      auditStmt(c, { action: b.active ? "retail_customer.activate" : "retail_customer.deactivate", entity: "customer", entityId: id, before: { active: !!cur.active }, after: { active: b.active }, reason: b.reason }),
    ]),
  );
  return c.json(shape(await loadRetail(db, id), can(c.get("user").role, "customers.view_pii"), can(c.get("user").role, "debt.view")));
});

// ---------------------------------------------------------------- gán nhóm khách hàng loạt
retailCustomerRoutes.post("/retail-customers/assign-group", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), customerGroupId: z.number().int().positive() }));
  const ids = [...new Set(b.ids)];
  const g = await db.prepare(`SELECT id, name FROM customer_groups WHERE id = ?`).bind(b.customerGroupId).first<any>();
  if (!g) throw new AppError(422, "invalid_group", "Nhóm khách hàng không tồn tại");
  const found = (await db.prepare(`SELECT id, customer_group_id AS gid FROM customers WHERE merged_into IS NULL AND id ${IN_J}`).bind(jarr(ids)).all<{ id: number; gid: number | null }>()).results;
  if (found.length !== ids.length) throw new AppError(422, "customer_not_found", "Có khách không tồn tại hoặc đã gộp");
  if (!can(c.get("user").role, "b2b.approve"))
    for (const f of found) if (await groupChangeAffectsPrice(db, f.gid, b.customerGroupId)) throw new AppError(403, "forbidden", "Đổi sang/khỏi nhóm khách có bảng giá riêng cần quyền duyệt");
  await db.batch([
    db.prepare(`UPDATE customers SET customer_group_id = ?, version = version + 1 WHERE merged_into IS NULL AND id ${IN_J}`).bind(b.customerGroupId, jarr(ids)),
    auditStmt(c, { action: "retail_customer.assign_group", entity: "customer", entityId: ids.length === 1 ? ids[0] : "bulk", after: { ids, customerGroupId: b.customerGroupId, groupName: g.name } }),
  ]);
  return c.json({ updated: ids.length });
});

// ---------------------------------------------------------------- gộp khách trùng
/** 1 nếu khách (bind ?) còn hoá đơn bán/thay thế đang mở mà chưa trả hết. */
const UNPAID_INVOICES_SQL = `EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement') AND ${INVOICE_OUTSTANDING_SQL} > 0)`;

/**
 * Gộp khách `:id` (nguồn, bị ngừng) vào `targetId` (đích, giữ lại) — PR 4b: MỌI khách (khách lẻ cũ + khách sỉ cũ cùng người gộp được):
 *  - chuyển đơn hàng, báo giá, đơn lặp, chi nhánh, người liên hệ, bảng giá riêng, voucher cá nhân + lượt dùng voucher, tài khoản website sang khách đích;
 *  - điểm: sổ điểm bất biến nên ghi 2 bút toán `adjust` (trừ nguồn, cộng đích), KHÔNG sửa/xoá dòng cũ;
 *  - bổ sung vào đích các trường còn trống (SĐT, email, ngày sinh, giới tính, địa chỉ, MST, địa chỉ xuất hoá đơn);
 *  - hoá đơn ĐÃ TRẢ HẾT ở lại hồ sơ nguồn (lịch sử, hoá đơn đã phát hành bất biến); còn hoá đơn chưa trả hết → chặn;
 *  - nguồn: active = 0, merged_into = đích. Một batch + audit; assertStmt kiểm version hai bên và số điểm nguồn ở đầu batch.
 */
retailCustomerRoutes.post("/retail-customers/:id/merge", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const srcId = idParam(c.req.param("id"));
  const b = await parseBody(
    c,
    z.object({
      targetId: z.number().int().positive(),
      version: z.number().int().positive(),
      targetVersion: z.number().int().positive(),
      reason: z.string().trim().min(3).max(300),
    }),
  );
  if (b.targetId === srcId) throw new AppError(422, "merge_same", "Không thể gộp khách vào chính nó");
  const src = await loadRetail(db, srcId);
  const dst = await loadRetail(db, b.targetId);
  if (src.merged_into) throw conflict("customer_merged", "Khách nguồn đã được gộp trước đó");
  if (dst.merged_into) throw conflict("customer_merged", "Khách đích đã được gộp vào hồ sơ khác");
  if (!dst.active) throw new AppError(422, "target_inactive", "Khách đích đang ngừng hoạt động");
  if (src.version !== b.version || dst.version !== b.targetVersion) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: src.version, targetVersion: dst.version });
  // C2-09: chỉ chặn khi khách nguồn còn hoá đơn CHƯA trả hết (hoá đơn đã trả hết ở lại hồ sơ nguồn làm lịch sử). PR 4b: báo giá / đơn lặp chuyển sang đích.
  const unpaid = await db.prepare(`SELECT ${UNPAID_INVOICES_SQL} AS bad`).bind(srcId).first<{ bad: number }>();
  if (unpaid?.bad) throw new AppError(422, "has_unpaid_invoices", "Khách nguồn còn hoá đơn chưa trả hết — hãy thu/xử lý hết công nợ rồi mới gộp");
  const pts = src.points as number;
  const moved = await db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?`).bind(srcId).first<{ n: number }>();
  const note = (dir: "to" | "from") => (dir === "to" ? `Gộp khách: chuyển ${pts} điểm sang ${dst.code}` : `Gộp khách: nhận ${pts} điểm từ ${src.code}`);
  await guarded(() =>
    db.batch([
      assertStmt(
        db,
        "retail_customer.merge",
        `SELECT (SELECT version = ? AND points = ? AND merged_into IS NULL FROM customers WHERE id = ?)
            AND (SELECT version = ? AND active = 1 AND merged_into IS NULL FROM customers WHERE id = ?)`,
        [b.version, pts, srcId, b.targetVersion, b.targetId],
      ),
      // Hoá đơn còn nợ kiểm TRONG batch: đơn ghi nợ đồng thời không để lại hoá đơn nợ trên hồ sơ đã gộp
      assertStmt(db, "retail_customer.merge.invoices", `SELECT NOT (${UNPAID_INVOICES_SQL})`, [srcId]),
      db.prepare(`UPDATE orders SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      // C2-09: dữ liệu gắn với khách nguồn — địa chỉ giao, người liên hệ, bảng giá riêng; phiếu chờ đổi hạn mức của nguồn bị huỷ (từ chối)
      db
        .prepare(`UPDATE customer_addresses SET is_default = CASE WHEN EXISTS (SELECT 1 FROM customer_addresses d WHERE d.customer_id = ?1 AND d.is_default = 1) THEN 0 ELSE is_default END, customer_id = ?1 WHERE customer_id = ?2`)
        .bind(b.targetId, srcId),
      db.prepare(`UPDATE customer_contacts SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE price_lists SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE quotes SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE recurring_orders SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE customers SET linked_retail_id = NULL WHERE id = ? AND linked_retail_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE customers SET linked_retail_id = ? WHERE linked_retail_id = ? AND id <> ?`).bind(b.targetId, srcId, b.targetId),
      db
        .prepare(`UPDATE approvals SET status = 'rejected', decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), decision_note = ? WHERE type = 'customer.credit_change' AND ref_type = 'customer' AND ref_id = ? AND status = 'pending'`)
        .bind(user.id, `Hồ sơ khách đã gộp vào ${dst.code}`, String(srcId)),
      db.prepare(`UPDATE voucher_redemptions SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE vouchers SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db.prepare(`UPDATE shop_accounts SET customer_id = ? WHERE customer_id = ?`).bind(b.targetId, srcId),
      db
        .prepare(
          `UPDATE customers SET
             phone = COALESCE(NULLIF(phone, ''), ?1), email = COALESCE(NULLIF(email, ''), ?2), birthday = COALESCE(birthday, ?3),
             gender = COALESCE(gender, ?4), address = COALESCE(NULLIF(address, ''), ?5),
             tax_code = COALESCE(NULLIF(tax_code, ''), ?7), billing_address = COALESCE(NULLIF(billing_address, ''), ?8), version = version + 1
           WHERE id = ?6`,
        )
        .bind(src.phone ?? null, src.email ?? null, src.birthday ?? null, src.gender ?? null, src.address ?? null, b.targetId, src.tax_code ?? null, src.billing_address ?? null),
      ...pointsStmts(db, null, srcId, "adjust", -pts, note("to"), user.id),
      ...pointsStmts(db, null, b.targetId, "adjust", pts, note("from"), user.id),
      db.prepare(`UPDATE customers SET active = 0, merged_into = ?, version = version + 1 WHERE id = ?`).bind(b.targetId, srcId),
      auditStmt(c, {
        action: "retail_customer.merge", entity: "customer", entityId: srcId,
        before: { source: { code: src.code, name: src.name, points: pts, active: !!src.active }, target: { code: dst.code, name: dst.name, points: dst.points } },
        after: { targetId: b.targetId, ordersMoved: moved?.n ?? 0, pointsMoved: pts },
        reason: b.reason,
      }),
    ]),
  );
  const pii = can(user.role, "customers.view_pii");
  return c.json({ target: shape(await loadRetail(db, b.targetId), pii, can(user.role, "debt.view")), ordersMoved: moved?.n ?? 0, pointsMoved: pts });
});
