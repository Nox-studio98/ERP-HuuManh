import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can, maskPhone } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { customerDebtStatus } from "../services/debt";
import { guarded, pageParams } from "../services/http";
import { WITH, FROM, SORTS, listQuery, customerFilter } from "../services/customer-query";
import { vnDate } from "../lib/time";
import { nextRetailCode } from "../lib/codes";
import { assertGroupFits } from "../services/customer-groups";
import { retailExtras } from "./retail-customers";
import { pointsStmts } from "../services/loyalty-points";
import { assertStmt } from "../services/guard";
import { getSettingInt } from "../services/settings";
import { registerApprovalHandler } from "../services/approval-registry";
import { nextBranchCode } from "../services/branch-code";
import { customerHistory, deleteCustomerStmts, HAS_HISTORY_SQL } from "../services/customer-delete";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";

import { IN_J, jarr } from "../lib/sql-in";
export const customerRoutes = new Hono<AppBindings>();

type Ctx = Context<AppBindings>;
const idParam = z.coerce.number().int().positive();
const parse = async <T extends z.ZodTypeAny>(c: Ctx, s: T): Promise<z.infer<T>> => s.parse(await c.req.json().catch(() => ({})));
const maskEmail = (e: string | null, ok: boolean) => (e && !ok ? "***" : e ?? null);

const contactSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().max(120).nullish(),
  role: z.string().trim().max(50).nullish(),
  isReceiver: z.boolean().default(false),
});
const codeField = (max: number) =>
  z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới").min(2).max(max);
const addressSchema = z.object({
  /** Mã chi nhánh nhập tay (trống = tự sinh <mã khách>-CN01, -CN02…). Không trùng trong cùng khách. */
  code: codeField(40).nullish(),
  label: z.string().trim().min(1).max(60),
  address: z.string().trim().min(3).max(300),
  receiverContactIndex: z.number().int().min(0).optional(),
  deliveryNote: z.string().trim().max(300).nullish(),
  /** Tiêu đề / ghi chú in riêng của chi nhánh trên phiếu soạn, phiếu giao, PDF hoá đơn. */
  printTitle: z.string().trim().max(80).nullish(),
  printNote: z.string().trim().max(300).nullish(),
  isDefault: z.boolean().default(false),
});

const createSchema = z.object({
  /** Mã khách nhập tay (trống = tự sinh KH-0007). Không trùng khách khác. */
  code: codeField(30).nullish(),
  name: z.string().trim().min(1).max(150),
  type: z.literal("b2b").default("b2b"),
  taxCode: z.string().trim().max(20).nullish(),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().max(120).nullish(),
  billingAddress: z.string().trim().max(300).nullish(),
  /** Ngôn xưng trong tin nhắn ("anh", "chị", "cô"…). Trống = "quý khách". */
  honorific: z.string().trim().max(30).nullish(),
  note: z.string().trim().max(500).nullish(),
  customerGroupId: z.number().int().positive(),
  creditLimit: z.number().int().min(0),
  paymentTermsDays: z.number().int().min(0).max(365),
  ownerUserId: z.number().int().positive().nullish(),
  contacts: z.array(contactSchema).max(20),
  addresses: z.array(addressSchema).max(20),
  creditReason: z.string().trim().min(3).max(300).optional(), // A-10: lý do khi đặt hạn mức / hạn thanh toán vượt ngưỡng
});

// ---------------------------------------------------------------- A-10: hạn mức nợ / hạn thanh toán
/**
 * Chỉ người có `b2b.credit_override` (chủ) được tự đặt hạn mức nợ / hạn thanh toán tuỳ ý. Người khác (quản lý) chỉ tự đặt trong ngưỡng
 * (settings b2b.new_credit_limit_max_vnd, b2b.new_payment_terms_max_days) hoặc hạ xuống; phần vượt ngưỡng thành yêu cầu duyệt `customer.credit_change` gửi chủ.
 */
async function creditThresholds(c: Ctx) {
  const db = c.env.DB;
  return {
    maxLimit: await getSettingInt(db, "b2b.new_credit_limit_max_vnd", 50_000_000),
    maxDays: await getSettingInt(db, "b2b.new_payment_terms_max_days", 30),
    owner: can(c.get("user").role, "b2b.credit_override"),
  };
}

registerApprovalHandler("customer.credit_change", {
  perm: "b2b.credit_override",
  async onApprove(c, a, note) {
    const db = c.env.DB;
    const id = Number(a.ref_id);
    const cur = await db.prepare(`SELECT id, credit_limit, payment_terms_days FROM customers WHERE id = ?`).bind(id).first<any>();
    if (!cur) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
    let p: { creditLimit?: number; paymentTermsDays?: number } = {};
    try { p = JSON.parse(a.payload_json ?? "{}"); } catch { /* bỏ qua */ }
    const next = { credit_limit: p.creditLimit ?? cur.credit_limit, payment_terms_days: p.paymentTermsDays ?? cur.payment_terms_days };
    return [
      c.env.DB.prepare(`UPDATE customers SET credit_limit = ?, payment_terms_days = ?, version = version + 1 WHERE id = ?`).bind(next.credit_limit, next.payment_terms_days, id),
      auditStmt(c, { action: "customer.credit_approved", entity: "customer", entityId: id, before: { credit_limit: cur.credit_limit, payment_terms_days: cur.payment_terms_days }, after: next, reason: note ?? a.reason ?? undefined }),
    ];
  },
});

/** KH-0001: số tăng liên tục, nguyên tử qua doc_sequences (day cố định). */
async function nextCustomerCode(db: D1Database) {
  const r = await db
    .prepare(`INSERT INTO doc_sequences(prefix, day, seq) VALUES ('KH','-',1) ON CONFLICT(prefix, day) DO UPDATE SET seq = seq + 1 RETURNING seq`)
    .first<{ seq: number }>();
  return `KH-${String(r!.seq).padStart(4, "0")}`;
}

const SEL = `SELECT cu.*, g.name AS group_name, u.full_name AS owner_name
               FROM customers cu LEFT JOIN customer_groups g ON g.id = cu.customer_group_id LEFT JOIN users u ON u.id = cu.owner_user_id`;

/** `dv` = người xem có debt.view: thiếu thì KHÔNG trả hạn mức / kỳ hạn / công nợ (N7). */
function shape(r: any, pii: boolean, dv = true) {
  return {
    id: r.id, code: r.code, type: r.type, name: r.name,
    phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), email: maskEmail(r.email, pii),
    taxCode: r.tax_code, billingAddress: r.billing_address, honorific: r.honorific ?? null, note: r.note,
    customerGroupId: r.customer_group_id, groupName: r.group_name,
    ...(dv ? { creditLimit: r.credit_limit, paymentTermsDays: r.payment_terms_days } : {}),
    ownerUserId: r.owner_user_id, ownerName: r.owner_name, active: !!r.active, version: r.version,
  };
}

/** Trường cá nhân (một hồ sơ chung cho mọi khách): che khi thiếu customers.view_pii như khách lẻ cũ (C2-11). */
const personalShape = (r: any, pii: boolean) => ({
  birthday: pii ? r.birthday ?? null : r.birthday ? String(r.birthday).slice(-5) : null, gender: r.gender ?? null,
  address: pii ? r.address ?? null : r.address ? "***" : null,
});

const contactShape = (r: any, pii: boolean) => ({
  id: r.id, name: r.name, phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), email: maskEmail(r.email, pii), role: r.role, isReceiver: !!r.is_receiver, active: !!r.active,
});
const addressShape = (r: any) => ({
  id: r.id, code: r.code ?? null, label: r.label, address: r.address, receiverContactId: r.receiver_contact_id, deliveryNote: r.delivery_note, printTitle: r.print_title ?? null, printNote: r.print_note ?? null, isDefault: !!r.is_default, active: !!r.active,
});

async function loadCustomer(db: D1Database, id: number) {
  const r = await db.prepare(`${SEL} WHERE cu.id = ?`).bind(id).first<any>();
  if (!r) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  return r;
}

async function customerDetail(c: Ctx, id: number) {
  const db = c.env.DB;
  const role = c.get("user").role;
  const pii = can(role, "customers.view_pii");
  const dv = can(role, "debt.view");
  const r = await loadCustomer(db, id);
  const sp = await db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN kind = 'sale' THEN total ELSE -total END), 0) AS spend, COALESCE(SUM(CASE WHEN kind = 'sale' THEN 1 ELSE 0 END), 0) AS n, MAX(CASE WHEN kind = 'sale' THEN created_at END) AS last_at FROM orders WHERE customer_id = ? AND status = 'completed'`)
    .bind(id)
    .first<{ spend: number; n: number; last_at: string | null }>();
  const base = {
    ...shape(r, pii, dv),
    points: r.points, spend: sp?.spend ?? 0, ordersCount: sp?.n ?? 0, lastPurchaseAt: sp?.last_at ?? null,
    area: r.area ?? null, anonymized: !!r.anonymized_at, mergedInto: r.merged_into ?? null, groupLocked: !!r.group_locked,
    marketingConsentAt: pii ? r.marketing_consent_at ?? null : null, marketingConsentSource: pii ? r.marketing_consent_source ?? null : null,
    ...(dv ? { debt: await customerDebtStatus(db, id) } : {}),
    ...personalShape(r, pii),
    createdAt: r.created_at ?? null,
  };
  // Một hồ sơ chung (PR 4a): mọi khách đều trả đủ khối điểm/đơn/web (retail) + liên hệ/chi nhánh/giá riêng. `type` vẫn trả để tương thích.
  const retail = await retailExtras(c, r);
  const contacts = (await db.prepare(`SELECT * FROM customer_contacts WHERE customer_id = ? ORDER BY id`).bind(id).all<any>()).results;
  const addresses = (await db.prepare(`SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY id`).bind(id).all<any>()).results;
  const pl = await db.prepare(`SELECT id FROM price_lists WHERE customer_id = ? AND kind = 'customer' AND active = 1 ORDER BY id LIMIT 1`).bind(id).first<{ id: number }>();
  const lr = r.linked_retail_id
    ? await db.prepare(`SELECT id, code, name, points FROM customers WHERE id = ?`).bind(r.linked_retail_id).first<any>()
    : null;
  return {
    ...base,
    retail,
    contacts: contacts.map((x) => contactShape(x, pii)),
    addresses: addresses.map(addressShape),
    priceListId: pl?.id ?? null,
    linkedRetail: lr ? { id: lr.id, code: lr.code, name: lr.name, points: lr.points } : null,
  };
}

// ---------------------------------------------------------------- danh sách / chi tiết (một điểm vào cho khách lẻ + sỉ)
function listItem(r: any, pii: boolean, dv: boolean, today: string) {
  const base = {
    ...shape(r, pii, dv),
    area: r.area ?? null, points: r.points ?? 0, anonymized: !!r.anonymized_at, merged: !!r.merged_into, groupLocked: !!r.group_locked,
    spend: r.spend ?? 0, ordersCount: r.orders_count ?? 0, lastPurchaseAt: r.last_purchase_at ?? null, branchCount: r.branch_count ?? 0,
    birthday: pii ? r.birthday ?? null : r.birthday ? String(r.birthday).slice(-5) : null, linkedRetailId: r.linked_retail_id ?? null,
  };
  if (!dv) return base;
  const bal = r.balance ?? 0;
  return {
    ...base,
    debt: {
      balance: bal, outstanding: r.outstanding ?? 0, overdueAmount: r.overdue_amount ?? 0, overdueCount: r.overdue_count ?? 0,
      oldestOverdueDays: r.oldest_due ? Math.max(0, Math.round((Date.parse(today) - Date.parse(r.oldest_due)) / 86400_000)) : 0,
      overLimit: bal > 0 && bal > (r.credit_limit ?? 0),
    },
  };
}

customerRoutes.get("/customers", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const pii = can(role, "customers.view_pii");
  const dv = can(role, "debt.view");
  const { limit, cursor } = pageParams(c);
  const q = listQuery.parse(c.req.query());
  const today = vnDate();
  const f = customerFilter(q, dv, pii);
  const where = [...f.where];
  const binds = [...f.binds];
  const defaultSort = q.sort === "id_desc";
  if (defaultSort && cursor) (where.push("cu.id < ?"), binds.push(cursor));
  const w = where.length ? "WHERE " + where.join(" AND ") : "";
  const rows = (
    await db
      .prepare(
        `${WITH}
         SELECT cu.*, g.name AS group_name, u.full_name AS owner_name, COALESCE(sp.spend, 0) AS spend, sp.last_at AS last_purchase_at, COALESCE(sp.n, 0) AS orders_count,
                d.outstanding, d.balance, d.overdue_amount, d.overdue_count, d.oldest_due,
                (SELECT COUNT(*) FROM customer_addresses a WHERE a.customer_id = cu.id AND a.active = 1) AS branch_count
           ${FROM} ${w} ORDER BY ${SORTS[q.sort]} LIMIT ? OFFSET ?`,
      )
      .bind(today, ...binds, limit + 1, defaultSort ? 0 : q.offset)
      .all<any>()
  ).results;
  const page = rows.slice(0, limit);
  // Tổng hợp trên TOÀN BỘ kết quả lọc (không chỉ trang đã tải) — lọc nặng ở server theo UI-KIT
  const fb = f.binds;
  const sum = await db
    .prepare(
      `${WITH}
       SELECT COUNT(*) AS n, COALESCE(SUM(sp.spend), 0) AS spend,
              COALESCE(SUM(CASE WHEN d.balance > 0 THEN d.balance ELSE 0 END), 0) AS debt,
              COALESCE(SUM(d.overdue_amount), 0) AS overdue,
              COALESCE(SUM(CASE WHEN d.overdue_count > 0 THEN 1 ELSE 0 END), 0) AS overdue_customers
         ${FROM} ${f.where.length ? "WHERE " + f.where.join(" AND ") : ""}`,
    )
    .bind(today, ...fb)
    .first<any>();
  // Số khách theo loại (cho thẻ Tất cả / Khách lẻ / Khách sỉ) — bỏ điều kiện loại
  // + số khách có MST / có chi nhánh (thẻ lọc nhanh PR 4a) — bỏ chính hai điều kiện đó
  const t = customerFilter({ ...q, hasTaxCode: undefined, hasBranch: undefined }, dv, pii, true);
  const types = (
    await db
      .prepare(
        `${WITH} SELECT cu.type AS type, COUNT(*) AS n, SUM(CASE WHEN COALESCE(TRIM(cu.tax_code), '') <> '' THEN 1 ELSE 0 END) AS tax,
                SUM(CASE WHEN EXISTS (SELECT 1 FROM customer_addresses a WHERE a.customer_id = cu.id AND a.active = 1) THEN 1 ELSE 0 END) AS br
           ${FROM} ${t.where.length ? "WHERE " + t.where.join(" AND ") : ""} GROUP BY cu.type`,
      )
      .bind(today, ...t.binds)
      .all<{ type: string; n: number; tax: number; br: number }>()
  ).results;
  const byType = { retail: 0, b2b: 0 } as Record<string, number>;
  let withTaxCode = 0;
  let withBranch = 0;
  for (const x of types) (byType[x.type] = x.n), (withTaxCode += x.tax ?? 0), (withBranch += x.br ?? 0);
  const more = rows.length > limit;
  return c.json({
    items: page.map((r) => listItem(r, pii, dv, today)),
    nextCursor: defaultSort && more ? page[page.length - 1].id : null,
    nextOffset: !defaultSort && more ? q.offset + limit : null,
    summary: {
      count: sum?.n ?? 0, totalSpend: sum?.spend ?? 0, byType: { retail: byType.retail, b2b: byType.b2b, all: byType.retail + byType.b2b }, withTaxCode, withBranch,
      ...(dv ? { totalDebt: sum?.debt ?? 0, totalOverdue: sum?.overdue ?? 0, overdueCustomers: sum?.overdue_customers ?? 0 } : {}),
    },
  });
});

customerRoutes.get("/customers/:id", requirePerm("b2b.view"), async (c) => c.json(await customerDetail(c, Number(c.req.param("id")))));

// ---------------------------------------------------------------- tạo / sửa
const retailCreateSchema = z.object({
  type: z.literal("retail"),
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().regex(/^[0-9+ ]{8,15}$/, "Số điện thoại không hợp lệ").nullish(),
  email: z.string().trim().email().max(120).nullish(),
  birthday: z.string().trim().regex(/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Ngày sinh dạng YYYY-MM-DD hoặc MM-DD").nullish(),
  gender: z.enum(["male", "female", "other"]).nullish(),
  address: z.string().trim().max(300).nullish(),
  area: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(500).nullish(),
  customerGroupId: z.number().int().positive().nullish(),
  ownerUserId: z.number().int().positive().nullish(),
  /** NĐ13: ghi nhận khách đồng ý nhận ưu đãi (kèm nguồn). Không gửi = chưa đồng ý. */
  marketingConsent: z.object({ source: z.enum(["store", "web", "phone", "import"]) }).nullish(),
});

async function createRetail(c: Ctx, b: z.infer<typeof retailCreateSchema>) {
  const db = c.env.DB;
  const phone = b.phone ? b.phone.replace(/\s/g, "") : null;
  const warnings: Record<string, unknown> = {};
  if (phone) {
    const dup = await db.prepare(`SELECT id, code, name FROM customers WHERE phone = ? AND type = 'retail' AND active = 1 AND merged_into IS NULL ORDER BY id LIMIT 1`).bind(phone).first<any>();
    if (dup) throw conflict("phone_duplicate", `Số điện thoại đã thuộc khách ${dup.code} (${dup.name})`, { customerId: dup.id, code: dup.code });
    const b2b = await db.prepare(`SELECT id, code, name FROM customers WHERE phone = ? AND type = 'b2b' ORDER BY id LIMIT 1`).bind(phone).first<any>();
    if (b2b) warnings.sameB2b = { id: b2b.id, code: b2b.code, name: b2b.name }; // cùng người? → liên kết, không gộp (N5)
  }
  let groupId = b.customerGroupId ?? null;
  if (groupId) await assertGroupFits(db, groupId, "retail");
  else groupId = (await db.prepare(`SELECT id FROM customer_groups WHERE code = 'le'`).first<{ id: number }>())?.id ?? null;
  const defLimit = await getSettingInt(db, "pos.retail_credit_default_limit", 0);
  const defTerms = await getSettingInt(db, "pos.retail_credit_default_terms_days", 7);
  const code = await nextRetailCode(db);
  await guarded(() =>
    db.batch([
      db
        .prepare(
          `INSERT INTO customers(code, type, name, phone, email, birthday, gender, address, area, note, customer_group_id, owner_user_id, credit_limit, payment_terms_days,
                                 marketing_consent_at, marketing_consent_source, created_at)
           VALUES (?, 'retail', ?,?,?,?,?,?,?,?,?,?,?,?, ?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        )
        .bind(code, b.name, phone, b.email ?? null, b.birthday ?? null, b.gender ?? null, b.address ?? null, b.area ?? null, b.note ?? null, groupId, b.ownerUserId ?? null, defLimit, defTerms,
          b.marketingConsent ? new Date().toISOString() : null, b.marketingConsent?.source ?? null),
      auditStmt(c, { action: "customer.create_retail", entity: "customer", entityId: code, after: { name: b.name, phone, groupId, consent: b.marketingConsent?.source ?? null } }),
    ]),
  );
  const row = await db.prepare(`SELECT id FROM customers WHERE code = ?`).bind(code).first<{ id: number }>();
  return c.json({ ...(await customerDetail(c, row!.id)), ...(Object.keys(warnings).length ? { warnings } : {}) }, 201);
}

/**
 * Biểu mẫu thống nhất (PR 4a "Bỏ phân biệt lẻ/sỉ"): chỉ cần tên (+ SĐT); mọi trường khác tuỳ chọn, không bắt buộc địa chỉ / người nhận.
 * Mã mới luôn theo dãy KH-xxxx. Cột `type` vẫn được lưu để các quy tắc nghiệp vụ hiện có (POS bán nợ, đơn sỉ, báo giá, ẩn danh…)
 * chạy như cũ cho tới PR 4b: xem `inferType`.
 */
const unifiedCreateSchema = z.object({
  code: codeField(30).nullish(),
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().max(120).nullish(),
  taxCode: z.string().trim().max(20).nullish(),
  billingAddress: z.string().trim().max(300).nullish(),
  honorific: z.string().trim().max(30).nullish(),
  note: z.string().trim().max(500).nullish(),
  birthday: z.string().trim().regex(/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Ngày sinh dạng YYYY-MM-DD hoặc MM-DD").nullish(),
  gender: z.enum(["male", "female", "other"]).nullish(),
  address: z.string().trim().max(300).nullish(),
  area: z.string().trim().max(60).nullish(),
  customerGroupId: z.number().int().positive().nullish(),
  ownerUserId: z.number().int().positive().nullish(),
  creditLimit: z.number().int().min(0).max(10_000_000_000).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  creditReason: z.string().trim().min(3).max(300).optional(),
  contacts: z.array(contactSchema).max(20).default([]),
  addresses: z.array(addressSchema).max(20).default([]),
  marketingConsent: z.object({ source: z.enum(["store", "web", "phone", "import"]) }).nullish(),
});
type UnifiedCreate = z.infer<typeof unifiedCreateSchema>;

/**
 * `type` lưu cho khách mới (tạm thời, tới PR 4b): 'b2b' khi có MST, hạn mức nợ > 0, chi nhánh/địa chỉ giao,
 * hoặc nhóm khách chỉ áp dụng cho khách sỉ (nhóm quyết định bảng giá); còn lại 'retail'.
 */
export function inferType(b: { taxCode?: string | null; creditLimit?: number; addresses?: unknown[] }, groupAppliesTo: string | null): "retail" | "b2b" {
  if (b.taxCode?.trim() || (b.creditLimit ?? 0) > 0 || (b.addresses?.length ?? 0) > 0 || groupAppliesTo === "b2b") return "b2b";
  return "retail";
}

async function createUnified(c: Ctx, b: UnifiedCreate, forcedType?: "b2b") {
  const db = c.env.DB;
  const phone = b.phone ? b.phone.replace(/\s/g, "") : null;
  const group = b.customerGroupId ? await db.prepare(`SELECT id, applies_to FROM customer_groups WHERE id = ?`).bind(b.customerGroupId).first<{ id: number; applies_to: string }>() : null;
  if (b.customerGroupId && !group) throw new AppError(422, "invalid_group", "Nhóm khách hàng không tồn tại");
  const type = forcedType ?? inferType(b, group?.applies_to ?? null);
  const warnings: Record<string, unknown> = {};
  if (type === "retail" && phone) {
    // Quy tắc khách lẻ giữ nguyên tới PR 4b: SĐT là khoá tra cứu ở quầy, không trùng giữa các khách lẻ đang hoạt động
    const dup = await db.prepare(`SELECT id, code, name FROM customers WHERE phone = ? AND type = 'retail' AND active = 1 AND merged_into IS NULL ORDER BY id LIMIT 1`).bind(phone).first<any>();
    if (dup) throw conflict("phone_duplicate", `Số điện thoại đã thuộc khách ${dup.code} (${dup.name})`, { customerId: dup.id, code: dup.code });
  }
  if (phone) {
    const other = await db.prepare(`SELECT id, code, name FROM customers WHERE phone = ? AND merged_into IS NULL ORDER BY id LIMIT 1`).bind(phone).first<any>();
    if (other) warnings.samePhone = { id: other.id, code: other.code, name: other.name };
  }
  let groupId = b.customerGroupId ?? null;
  if (groupId) await assertGroupFits(db, groupId, type);
  else groupId = (await db.prepare(`SELECT id FROM customer_groups WHERE code = 'le' AND applies_to IN ('all', ?)`).bind(type).first<{ id: number }>())?.id ?? null;
  for (const a of b.addresses)
    if (a.receiverContactIndex != null && a.receiverContactIndex >= b.contacts.length) throw new AppError(422, "validation_error", "receiverContactIndex vượt quá số liên hệ");
  // Hạn mức: không gửi = mặc định cho nợ lẻ (pos.retail_credit_default_*); A-10 áp cho mọi khách
  const defLimit = await getSettingInt(db, "pos.retail_credit_default_limit", 0);
  const defTerms = await getSettingInt(db, "pos.retail_credit_default_terms_days", 7);
  const reqLimit = b.creditLimit ?? defLimit;
  const reqDays = b.paymentTermsDays ?? defTerms;
  const th = await creditThresholds(c);
  const overLimit = !th.owner && (reqLimit > Math.max(th.maxLimit, defLimit) || reqDays > Math.max(th.maxDays, defTerms));
  if (overLimit && !b.creditReason) throw new AppError(422, "credit_reason_required", "Hạn mức / hạn thanh toán vượt ngưỡng cho phép, cần nhập lý do để gửi chủ duyệt", { maxLimit: th.maxLimit, maxDays: th.maxDays });
  const startLimit = overLimit ? Math.min(reqLimit, Math.max(th.maxLimit, defLimit)) : reqLimit;
  const startDays = overLimit ? Math.min(reqDays, Math.max(th.maxDays, defTerms)) : reqDays;
  // Mã khách: nhập tay (kiểm trùng) hoặc tự sinh KH-xxxx (bỏ qua số đã bị mã nhập tay chiếm)
  let code: string;
  if (b.code) {
    if (await db.prepare(`SELECT 1 FROM customers WHERE code = ?`).bind(b.code).first()) throw conflict("customer_code_taken", `Mã khách ${b.code} đã có, hãy nhập mã khác hoặc để trống để hệ thống tự sinh`);
    code = b.code;
  } else {
    code = await nextCustomerCode(db);
    for (let i = 0; i < 50 && (await db.prepare(`SELECT 1 FROM customers WHERE code = ?`).bind(code).first()); i++) code = await nextCustomerCode(db);
  }
  // Mã chi nhánh: nhập tay (kiểm trùng trong phiếu) hoặc tự sinh theo mã khách
  const manual = b.addresses.map((a) => a.code).filter((x): x is string => !!x);
  if (new Set(manual).size !== manual.length) throw conflict("branch_code_taken", "Hai chi nhánh trùng mã, hãy đổi mã");
  const taken = new Set(manual);
  const branchCodes = b.addresses.map((a) => {
    if (a.code) return a.code;
    const c2 = nextBranchCode(code, taken);
    taken.add(c2);
    return c2;
  });
  const firstReceiver = b.contacts.findIndex((x) => x.isReceiver);
  const defaultIdx = Math.max(0, b.addresses.findIndex((a) => a.isDefault));
  const byCode = `(SELECT id FROM customers WHERE code = ?)`;
  const consentAt = b.marketingConsent ? new Date().toISOString() : null;
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO customers(code, type, name, phone, email, customer_group_id, tax_code, credit_limit, payment_terms_days, owner_user_id, billing_address, note, honorific,
                               birthday, gender, address, area, marketing_consent_at, marketing_consent_source, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      )
      .bind(code, type, b.name, phone, b.email || null, groupId, b.taxCode || null, startLimit, startDays, b.ownerUserId ?? null, b.billingAddress || null, b.note || null, b.honorific || null,
        b.birthday || null, b.gender ?? null, b.address || null, b.area || null, consentAt, b.marketingConsent?.source ?? null),
    ...b.contacts.map((x) =>
      db
        .prepare(`INSERT INTO customer_contacts(customer_id, name, phone, email, role, is_receiver) VALUES (${byCode},?,?,?,?,?)`)
        .bind(code, x.name, x.phone ?? null, x.email ?? null, x.role ?? null, x.isReceiver ? 1 : 0),
    ),
    ...b.addresses.map((a, i) => {
      const idx = a.receiverContactIndex ?? firstReceiver;
      return db
        .prepare(
          `INSERT INTO customer_addresses(customer_id, code, label, address, receiver_contact_id, delivery_note, print_title, print_note, is_default)
           VALUES (${byCode},?,?,?,${idx >= 0 ? `(SELECT id FROM customer_contacts WHERE customer_id = ${byCode} ORDER BY id LIMIT 1 OFFSET ?)` : "NULL"},?,?,?,?)`,
        )
        .bind(code, branchCodes[i], a.label, a.address, ...(idx >= 0 ? [code, idx] : []), a.deliveryNote ?? null, a.printTitle || null, a.printNote || null, i === defaultIdx ? 1 : 0);
    }),
    auditStmt(c, {
      action: "customer.create", entity: "customer", entityId: code,
      after: { name: b.name, type, phone, taxCode: b.taxCode || null, creditLimit: startLimit, paymentTermsDays: startDays, requestedCreditLimit: reqLimit, requestedPaymentTermsDays: reqDays, customerGroupId: groupId, branches: b.addresses.length, consent: b.marketingConsent?.source ?? null },
      reason: b.creditReason,
    }),
  ];
  if (overLimit)
    stmts.push(
      db
        .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('customer.credit_change','customer',(SELECT CAST(id AS TEXT) FROM customers WHERE code = ?),?,?,?)`)
        .bind(code, JSON.stringify({ creditLimit: reqLimit, paymentTermsDays: reqDays, code }), b.creditReason!, c.get("user").id),
    );
  await guarded(() => db.batch(stmts));
  const row = await db.prepare(`SELECT id FROM customers WHERE code = ?`).bind(code).first<{ id: number }>();
  return c.json(
    {
      ...(await customerDetail(c, row!.id)),
      ...(overLimit ? { creditApprovalPending: true, requestedCreditLimit: reqLimit, requestedPaymentTermsDays: reqDays } : {}),
      ...(Object.keys(warnings).length ? { warnings } : {}),
    },
    201,
  );
}

/**
 * Tạo khách. Không gửi `type` = biểu mẫu thống nhất (PR 4a). Gửi `type` = luồng cũ, giữ tương thích:
 * 'retail' → khách lẻ mã KL-; 'b2b' → khách sỉ bắt buộc ≥1 địa chỉ + người nhận, nhóm khách.
 */
customerRoutes.post("/customers", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (raw.type === "retail") return createRetail(c, retailCreateSchema.parse(raw));
  if (raw.type === undefined || raw.type === null) return createUnified(c, unifiedCreateSchema.parse(raw));
  const b = createSchema.parse(raw);
  await assertGroupFits(db, b.customerGroupId, "b2b");
  if (b.addresses.length < 1) throw new AppError(422, "address_required", "Khách sỉ phải có ít nhất 1 địa chỉ giao hàng");
  if (!b.contacts.some((x) => x.isReceiver)) throw new AppError(422, "receiver_required", "Khách sỉ phải có ít nhất 1 người nhận hàng");
  return createUnified(c, { ...b, creditReason: b.creditReason }, "b2b");
});

const updateSchema = z.object({
  version: z.number().int().positive(),
  /** Đổi mã khách (cần quyền duyệt). Trùng khách khác → 409. Mã chi nhánh cũ KHÔNG tự đổi, trừ khi renameBranches = true. */
  code: codeField(30).optional(),
  renameBranches: z.boolean().optional(),
  name: z.string().trim().min(1).max(150).optional(),
  taxCode: z.string().trim().max(20).nullish(),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().max(120).nullish(),
  billingAddress: z.string().trim().max(300).nullish(),
  honorific: z.string().trim().max(30).nullish(),
  note: z.string().trim().max(500).nullish(),
  customerGroupId: z.number().int().positive().optional(),
  creditLimit: z.number().int().min(0).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  ownerUserId: z.number().int().positive().nullish(),
  active: z.boolean().optional(),
  confirmOpenDocs: z.boolean().optional(),
  area: z.string().trim().max(60).nullish(),
  creditReason: z.string().trim().min(3).max(300).optional(), // A-10: bắt buộc khi đổi hạn mức / hạn thanh toán
  // PR 4a: trường cá nhân sửa được cho mọi khách qua cùng một API
  birthday: z.string().trim().regex(/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Ngày sinh dạng YYYY-MM-DD hoặc MM-DD").nullish(),
  gender: z.enum(["male", "female", "other"]).nullish(),
  address: z.string().trim().max(300).nullish(),
  /** NĐ13: ghi nhận / thu hồi đồng ý nhận ưu đãi. */
  marketingConsent: z.object({ source: z.enum(["store", "web", "phone", "import"]) }).nullish(),
});

/** Sửa khách (PUT, PATCH là bí danh): một API cho mọi khách; chỉ gửi trường cần đổi + version. */
async function updateCustomer(c: Ctx) {
  const db = c.env.DB;
  const id = idParam.parse(c.req.param("id"));
  const b = await parse(c, updateSchema);
  const cur = await loadCustomer(db, id);
  if (cur.version !== b.version) throw conflict("version_conflict", "Khách hàng đã được người khác cập nhật", { currentVersion: cur.version });
  if (cur.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  const phone = b.phone === undefined ? undefined : b.phone ? b.phone.replace(/\s/g, "") : null;
  if (cur.type === "retail") {
    // Quy tắc khách lẻ giữ nguyên tới PR 4b: SĐT không trùng giữa các khách lẻ đang hoạt động (đổi số hoặc kích hoạt lại)
    const ph = phone !== undefined ? phone : cur.phone;
    const willBeActive = b.active !== undefined ? b.active : !!cur.active;
    if (ph && willBeActive && (ph !== cur.phone || (b.active === true && !cur.active))) {
      const dup = await db.prepare(`SELECT id, code FROM customers WHERE phone = ? AND type = 'retail' AND active = 1 AND merged_into IS NULL AND id <> ?`).bind(ph, id).first<any>();
      if (dup) throw conflict("phone_duplicate", `Số điện thoại đã thuộc khách ${dup.code} — hãy dùng chức năng Gộp khách`, { customerId: dup.id });
    }
  }
  const limitChanged = b.creditLimit !== undefined && b.creditLimit !== cur.credit_limit;
  const termsChanged = b.paymentTermsDays !== undefined && b.paymentTermsDays !== cur.payment_terms_days;
  const groupChanged = b.customerGroupId !== undefined && b.customerGroupId !== cur.customer_group_id;
  const user = c.get("user");
  if (cur.anonymized_at) throw new AppError(422, "customer_anonymized", "Hồ sơ đã ẩn danh theo yêu cầu của khách (NĐ13), không sửa được");
  if (groupChanged) await assertGroupFits(db, b.customerGroupId!, cur.type);
  if (b.active === true && !cur.active && cur.anonymized_at) throw new AppError(422, "customer_anonymized", "Hồ sơ đã ẩn danh, không kích hoạt lại được");
  if (b.active === false && cur.active && cur.type === "b2b" && !b.confirmOpenDocs) {
    // edge 14: ngừng khách sỉ còn báo giá mở / đơn lặp đang chạy → phải xác nhận
    const open = await db
      .prepare(`SELECT (SELECT COUNT(*) FROM quotes WHERE customer_id = ?1 AND status IN ('draft','pending_approval','sent')) AS quotes, (SELECT COUNT(*) FROM recurring_orders WHERE customer_id = ?1 AND active = 1) AS recurring`)
      .bind(id)
      .first<{ quotes: number; recurring: number }>()
      .catch(() => null);
    if (open && (open.quotes || open.recurring)) throw new AppError(422, "has_open_b2b_documents", `Khách còn ${open.quotes} báo giá mở và ${open.recurring} đơn lặp đang chạy. Gửi confirmOpenDocs = true để vẫn ngừng`, open);
  }
  // Khách lẻ cũ: đổi nhóm chỉ cần b2b.write (như PATCH /retail-customers) — giữ tới PR 4b
  if ((limitChanged || termsChanged || (groupChanged && cur.type !== "retail")) && !can(user.role, "b2b.approve")) throw new AppError(403, "forbidden", "Đổi hạn mức, hạn thanh toán hoặc nhóm khách cần quyền duyệt");
  // A-10: đổi hạn mức / hạn thanh toán phải có lý do; quản lý nâng vượt ngưỡng → yêu cầu duyệt của chủ (các thay đổi khác vẫn lưu ngay)
  if ((limitChanged || termsChanged) && !b.creditReason) throw new AppError(422, "credit_reason_required", "Đổi hạn mức hoặc hạn thanh toán cần nhập lý do");
  const codeChanged = b.code !== undefined && b.code !== cur.code;
  if (codeChanged) {
    if (!can(user.role, "b2b.approve")) throw new AppError(403, "forbidden", "Đổi mã khách cần quyền duyệt");
    if (await db.prepare(`SELECT 1 FROM customers WHERE code = ? AND id <> ?`).bind(b.code, id).first()) throw conflict("customer_code_taken", `Mã khách ${b.code} đã có, hãy nhập mã khác`);
  }
  const th = await creditThresholds(c);
  const needApproval =
    !th.owner &&
    ((limitChanged && b.creditLimit! > Math.max(th.maxLimit, cur.credit_limit)) || (termsChanged && b.paymentTermsDays! > Math.max(th.maxDays, cur.payment_terms_days)));
  const deferred = needApproval
    ? { creditLimit: limitChanged && b.creditLimit! > Math.max(th.maxLimit, cur.credit_limit) ? b.creditLimit : undefined, paymentTermsDays: termsChanged && b.paymentTermsDays! > Math.max(th.maxDays, cur.payment_terms_days) ? b.paymentTermsDays : undefined }
    : null;
  const next = {
    code: codeChanged ? b.code! : cur.code,
    name: b.name ?? cur.name,
    tax_code: b.taxCode !== undefined ? b.taxCode : cur.tax_code,
    phone: phone !== undefined ? phone : cur.phone,
    email: b.email !== undefined ? b.email : cur.email,
    billing_address: b.billingAddress !== undefined ? b.billingAddress : cur.billing_address,
    honorific: b.honorific !== undefined ? (b.honorific || null) : cur.honorific,
    note: b.note !== undefined ? b.note : cur.note,
    customer_group_id: b.customerGroupId ?? cur.customer_group_id,
    credit_limit: deferred?.creditLimit !== undefined ? cur.credit_limit : (b.creditLimit ?? cur.credit_limit),
    payment_terms_days: deferred?.paymentTermsDays !== undefined ? cur.payment_terms_days : (b.paymentTermsDays ?? cur.payment_terms_days),
    owner_user_id: b.ownerUserId !== undefined ? b.ownerUserId : cur.owner_user_id,
    active: b.active !== undefined ? (b.active ? 1 : 0) : cur.active,
    birthday: b.birthday !== undefined ? b.birthday || null : cur.birthday,
    gender: b.gender !== undefined ? b.gender : cur.gender,
    address: b.address !== undefined ? b.address || null : cur.address,
    marketing_consent_at: b.marketingConsent !== undefined ? (b.marketingConsent ? new Date().toISOString() : null) : cur.marketing_consent_at,
    marketing_consent_source: b.marketingConsent !== undefined ? b.marketingConsent?.source ?? null : cur.marketing_consent_source,
  };
  const pick = (o: any) => ({
    code: o.code, name: o.name, phone: o.phone ?? null, tax_code: o.tax_code, billing_address: o.billing_address, honorific: o.honorific ?? null, customer_group_id: o.customer_group_id, credit_limit: o.credit_limit,
    payment_terms_days: o.payment_terms_days, owner_user_id: o.owner_user_id, active: o.active, birthday: o.birthday ?? null, gender: o.gender ?? null, address: o.address ?? null, marketing_consent_source: o.marketing_consent_source ?? null,
  });
  const res = await db.batch([
    assertStmt(db, "customer.update", `SELECT version = ? FROM customers WHERE id = ?`, [b.version, id]),
    db
      .prepare(
        `UPDATE customers SET code=?, name=?, tax_code=?, phone=?, email=?, billing_address=?, note=?, honorific=?, customer_group_id=?, credit_limit=?, payment_terms_days=?, owner_user_id=?, active=?, area=?,
                birthday=?, gender=?, address=?, marketing_consent_at=?, marketing_consent_source=?, group_locked = CASE WHEN ? THEN 1 ELSE group_locked END, version = version + 1
          WHERE id = ? AND version = ?`,
      )
      .bind(next.code, next.name, next.tax_code, next.phone, next.email, next.billing_address, next.note, next.honorific, next.customer_group_id, next.credit_limit, next.payment_terms_days, next.owner_user_id, next.active, b.area !== undefined ? b.area : cur.area,
        next.birthday, next.gender, next.address, next.marketing_consent_at, next.marketing_consent_source, groupChanged ? 1 : 0, id, b.version),
    // "đổi theo mã khách mới": chỉ chi nhánh có dạng <mã cũ>-CN… được đổi tiền tố; chi nhánh nhập tay mã riêng giữ nguyên
    ...(codeChanged && b.renameBranches
      ? [db.prepare(`UPDATE customer_addresses SET code = ? || substr(code, ?) WHERE customer_id = ? AND code LIKE ? ESCAPE '\\'`).bind(next.code, cur.code.length + 1, id, `${cur.code.replace(/[%_\\]/g, "\\$&")}-CN%`)]
      : []),
    auditStmt(c, { action: "customer.update", entity: "customer", entityId: id, before: pick(cur), after: pick(next), reason: limitChanged || termsChanged ? b.creditReason : undefined }),
    ...(deferred
      ? [
          db
            .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('customer.credit_change','customer',?,?,?,?)`)
            .bind(String(id), JSON.stringify({ ...deferred, code: cur.code, currentCreditLimit: cur.credit_limit, currentPaymentTermsDays: cur.payment_terms_days }), b.creditReason!, user.id),
        ]
      : []),
  ]);
  if (res[1].meta.changes === 0) throw conflict("version_conflict", "Khách hàng đã được người khác cập nhật");
  return c.json({ ...(await customerDetail(c, id)), ...(deferred ? { creditApprovalPending: true, requestedCreditLimit: deferred.creditLimit ?? null, requestedPaymentTermsDays: deferred.paymentTermsDays ?? null } : {}) });
}

customerRoutes.put("/customers/:id", requirePerm("b2b.write"), updateCustomer);
customerRoutes.patch("/customers/:id", requirePerm("b2b.write"), updateCustomer);

// ---------------------------------------------------------------- xoá khách (chỉ khi chưa có lịch sử)
/**
 * DELETE /customers/:id?version=N — xoá hẳn khách + liên hệ + chi nhánh + cấu hình gắn kèm khi khách CHƯA có lịch sử (xem services/customer-delete).
 * Có lịch sử → 409 `customer_has_history` kèm `suggestions`: "deactivate" (còn hoạt động) và "anonymize" (chỉ khi route ẩn danh hiện tại cho phép).
 * Một batch: assertStmt kiểm lại version + "không có lịch sử" ở đầu batch, phiếu chờ đổi hạn mức bị từ chối, audit ghi ảnh chụp hồ sơ.
 */
customerRoutes.delete("/customers/:id", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const id = idParam.parse(c.req.param("id"));
  const q = z.object({ version: z.coerce.number().int().positive().optional() }).parse(c.req.query());
  const body = z.object({ version: z.number().int().positive().optional(), reason: z.string().trim().max(300).optional() }).parse(await c.req.json().catch(() => ({})));
  const version = body.version ?? q.version;
  const cur = await loadCustomer(db, id);
  if (version !== undefined && cur.version !== version) throw conflict("version_conflict", "Khách hàng đã được người khác cập nhật", { currentVersion: cur.version });
  const h = await customerHistory(db, id);
  if (h.hasHistory) {
    const suggestions: string[] = [];
    if (cur.active && !cur.merged_into) suggestions.push("deactivate");
    if (cur.type === "retail" && !cur.anonymized_at && !cur.merged_into) {
      const blk = await db
        .prepare(`SELECT (SELECT COUNT(*) FROM shop_accounts WHERE customer_id = ?1 AND deleted_at IS NULL) AS acc,
                         EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ?1 AND i.status = 'open' AND i.kind IN ('sale','replacement') AND ${INVOICE_OUTSTANDING_SQL} > 0) AS unpaid`)
        .bind(id)
        .first<{ acc: number; unpaid: number }>();
      if (!blk?.acc && !blk?.unpaid) suggestions.push("anonymize");
    }
    throw new AppError(409, "customer_has_history", `Khách đã có ${h.reasons.join(", ")} nên không xoá được. Hãy ngừng hoạt động${suggestions.includes("anonymize") ? " hoặc ẩn danh theo NĐ 13" : ""}.`, { suggestions, history: h.counts });
  }
  const contacts = (await db.prepare(`SELECT COUNT(*) AS n FROM customer_contacts WHERE customer_id = ?`).bind(id).first<{ n: number }>())?.n ?? 0;
  const branches = (await db.prepare(`SELECT COUNT(*) AS n FROM customer_addresses WHERE customer_id = ?`).bind(id).first<{ n: number }>())?.n ?? 0;
  const user = c.get("user");
  await guarded(() =>
    db.batch([
      // assertStmt dùng ?1 cho mã chốt chặn → điều kiện đánh số từ ?2 (id) và ?3 (version)
      assertStmt(db, "customer.delete", `SELECT version = ?3 AND NOT (${HAS_HISTORY_SQL.replaceAll("?1", "?2")}) FROM customers WHERE id = ?2`, [id, cur.version]),
      db
        .prepare(`UPDATE approvals SET status = 'rejected', decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), decision_note = ? WHERE ref_type = 'customer' AND ref_id = ? AND status = 'pending'`)
        .bind(user.id, `Hồ sơ khách ${cur.code} đã bị xoá`, String(id)),
      ...deleteCustomerStmts(db, id),
      auditStmt(c, {
        action: "customer.delete", entity: "customer", entityId: id,
        before: { code: cur.code, type: cur.type, name: cur.name, taxCode: cur.tax_code ?? null, customerGroupId: cur.customer_group_id, creditLimit: cur.credit_limit, active: !!cur.active, contacts, branches },
        reason: body.reason,
      }),
    ]),
  );
  return c.json({ id, code: cur.code, deleted: true });
});

// ---------------------------------------------------------------- liên hệ & địa chỉ
customerRoutes.post("/customers/:id/contacts", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  await loadCustomer(db, id);
  const b = await parse(c, contactSchema);
  await db.batch([
    db.prepare(`INSERT INTO customer_contacts(customer_id, name, phone, email, role, is_receiver) VALUES (?,?,?,?,?,?)`).bind(id, b.name, b.phone ?? null, b.email ?? null, b.role ?? null, b.isReceiver ? 1 : 0),
    auditStmt(c, { action: "customer.contact_add", entity: "customer", entityId: id, after: { name: b.name, isReceiver: b.isReceiver } }),
  ]);
  return c.json(await customerDetail(c, id), 201);
});

customerRoutes.put("/customers/:id/contacts/:cid", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const cid = Number(c.req.param("cid"));
  const cur = await db.prepare(`SELECT * FROM customer_contacts WHERE id = ? AND customer_id = ?`).bind(cid, id).first<any>();
  if (!cur) throw notFound("contact_not_found", "Không tìm thấy liên hệ");
  const b = await parse(c, contactSchema.partial().extend({ active: z.boolean().optional() }));
  const n = {
    name: b.name ?? cur.name,
    phone: b.phone !== undefined ? b.phone : cur.phone,
    email: b.email !== undefined ? b.email : cur.email,
    role: b.role !== undefined ? b.role : cur.role,
    is_receiver: b.isReceiver !== undefined ? (b.isReceiver ? 1 : 0) : cur.is_receiver,
    active: b.active !== undefined ? (b.active ? 1 : 0) : cur.active,
  };
  if (cur.is_receiver && cur.active && (!n.is_receiver || !n.active)) {
    const other = await db.prepare(`SELECT COUNT(*) n FROM customer_contacts WHERE customer_id = ? AND is_receiver = 1 AND active = 1 AND id <> ?`).bind(id, cid).first<{ n: number }>();
    if (!other!.n) throw new AppError(422, "receiver_required", "Khách sỉ phải còn ít nhất 1 người nhận hàng");
  }
  await db.batch([
    db.prepare(`UPDATE customer_contacts SET name=?, phone=?, email=?, role=?, is_receiver=?, active=? WHERE id=?`).bind(n.name, n.phone, n.email, n.role, n.is_receiver, n.active, cid),
    auditStmt(c, { action: "customer.contact_update", entity: "customer", entityId: id, before: { contactId: cid, name: cur.name, isReceiver: cur.is_receiver, active: cur.active }, after: { contactId: cid, ...n } }),
  ]);
  return c.json(await customerDetail(c, id));
});

customerRoutes.post("/customers/:id/addresses", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const cu = await loadCustomer(db, id);
  const b = await parse(c, addressSchema.extend({ receiverContactId: z.number().int().positive().optional() }));
  const existing = new Set((await db.prepare(`SELECT code FROM customer_addresses WHERE customer_id = ? AND code IS NOT NULL`).bind(id).all<{ code: string }>()).results.map((x) => x.code));
  if (b.code && existing.has(b.code)) throw conflict("branch_code_taken", `Mã chi nhánh ${b.code} đã có trong khách này`);
  const branchCode = b.code ?? nextBranchCode(cu.code, existing);
  if (b.receiverContactId) {
    const ct = await db.prepare(`SELECT id FROM customer_contacts WHERE id = ? AND customer_id = ?`).bind(b.receiverContactId, id).first();
    if (!ct) throw new AppError(422, "contact_not_found", "Người nhận không thuộc khách hàng");
  }
  const stmts = [
    ...(b.isDefault ? [db.prepare(`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?`).bind(id)] : []),
    db
      .prepare(`INSERT INTO customer_addresses(customer_id, code, label, address, receiver_contact_id, delivery_note, print_title, print_note, is_default) VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(id, branchCode, b.label, b.address, b.receiverContactId ?? null, b.deliveryNote ?? null, b.printTitle || null, b.printNote || null, b.isDefault ? 1 : 0),
    auditStmt(c, { action: "customer.address_add", entity: "customer", entityId: id, after: { code: branchCode, label: b.label, address: b.address } }),
  ];
  await guarded(() => db.batch(stmts), "Mã chi nhánh đã có trong khách này");
  return c.json(await customerDetail(c, id), 201);
});

customerRoutes.put("/customers/:id/addresses/:aid", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const aid = Number(c.req.param("aid"));
  const cur = await db.prepare(`SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ?`).bind(aid, id).first<any>();
  if (!cur) throw notFound("address_not_found", "Không tìm thấy địa chỉ");
  const b = await parse(c, addressSchema.partial().extend({ active: z.boolean().optional(), receiverContactId: z.number().int().positive().nullish() }));
  if (b.code && b.code !== cur.code && (await db.prepare(`SELECT 1 FROM customer_addresses WHERE customer_id = ? AND code = ? AND id <> ?`).bind(id, b.code, aid).first()))
    throw conflict("branch_code_taken", `Mã chi nhánh ${b.code} đã có trong khách này`);
  const n = {
    code: b.code ?? cur.code,
    label: b.label ?? cur.label,
    address: b.address ?? cur.address,
    receiver_contact_id: b.receiverContactId !== undefined ? b.receiverContactId : cur.receiver_contact_id,
    delivery_note: b.deliveryNote !== undefined ? b.deliveryNote : cur.delivery_note,
    print_title: b.printTitle !== undefined ? (b.printTitle || null) : cur.print_title,
    print_note: b.printNote !== undefined ? (b.printNote || null) : cur.print_note,
    is_default: b.isDefault !== undefined ? (b.isDefault ? 1 : 0) : cur.is_default,
    active: b.active !== undefined ? (b.active ? 1 : 0) : cur.active,
  };
  if (n.receiver_contact_id) {
    const ct = await db.prepare(`SELECT id FROM customer_contacts WHERE id = ? AND customer_id = ?`).bind(n.receiver_contact_id, id).first();
    if (!ct) throw new AppError(422, "contact_not_found", "Người nhận không thuộc khách hàng");
  }
  if (cur.active && !n.active) {
    const other = await db.prepare(`SELECT COUNT(*) n FROM customer_addresses WHERE customer_id = ? AND active = 1 AND id <> ?`).bind(id, aid).first<{ n: number }>();
    if (!other!.n) throw new AppError(422, "address_required", "Khách sỉ phải còn ít nhất 1 địa chỉ giao hàng");
  }
  await db.batch([
    ...(n.is_default ? [db.prepare(`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ? AND id <> ?`).bind(id, aid)] : []),
    db.prepare(`UPDATE customer_addresses SET code=?, label=?, address=?, receiver_contact_id=?, delivery_note=?, print_title=?, print_note=?, is_default=?, active=? WHERE id=?`).bind(n.code, n.label, n.address, n.receiver_contact_id, n.delivery_note, n.print_title, n.print_note, n.is_default, n.active, aid),
    auditStmt(c, { action: "customer.address_update", entity: "customer", entityId: id, before: { addressId: aid, code: cur.code, label: cur.label, address: cur.address, printTitle: cur.print_title, printNote: cur.print_note, active: cur.active }, after: { addressId: aid, ...n } }),
  ]);
  return c.json(await customerDetail(c, id));
});

// ---------------------------------------------------------------- lịch sử M4-09
customerRoutes.get("/customers/:id/history", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  await loadCustomer(db, id);
  const orders = (
    await db
      .prepare(`SELECT id, code, status, delivery_date, total, created_at FROM orders WHERE customer_id = ? AND channel = 'b2b' AND kind = 'sale' ORDER BY id DESC LIMIT 100`)
      .bind(id)
      .all<any>()
  ).results;
  const invoices = (
    await db
      .prepare(`SELECT id, code, kind, issue_date, due_date, total, einvoice_status FROM invoices WHERE customer_id = ? AND status = 'open' ORDER BY id DESC LIMIT 100`)
      .bind(id)
      .all<any>()
  ).results;
  // A11-01: doanh thu theo tháng = tiền hàng chưa thuế (invoices.subtotal)
  const rev = (
    await db
      .prepare(`SELECT substr(issue_date,1,7) AS month, SUM(subtotal) AS revenue FROM invoices WHERE customer_id = ? AND status = 'open' GROUP BY 1 ORDER BY 1`)
      .bind(id)
      .all<any>()
  ).results;
  return c.json({
    orders: orders.map((o) => ({ id: o.id, code: o.code, status: o.status, deliveryDate: o.delivery_date, total: o.total, createdAt: o.created_at })),
    invoices: invoices.map((i) => ({ id: i.id, code: i.code, kind: i.kind, issueDate: i.issue_date, dueDate: i.due_date, total: i.total, einvoiceStatus: i.einvoice_status })),
    revenueByMonth: rev.map((r) => ({ month: r.month, revenue: r.revenue })),
    debt: await customerDebtStatus(db, id),
  });
});

// ---------------------------------------------------------------- giá riêng theo khách (EC-13)
const pricesSchema = z.object({
  items: z.array(z.object({ productId: z.number().int().positive(), unitPrice: z.number().int().min(0) })).min(1).max(500),
  note: z.string().trim().max(300).optional(),
});

customerRoutes.put("/customers/:id/prices", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const id = Number(c.req.param("id"));
  const cu = await loadCustomer(db, id);
  const b = await parse(c, pricesSchema);
  const ids = b.items.map((i) => i.productId);
  if (new Set(ids).size !== ids.length) throw new AppError(422, "validation_error", "Mặt hàng bị lặp trong danh sách");
  const found = await db.prepare(`SELECT id FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all();
  if (found.results.length !== ids.length) throw new AppError(422, "invalid_product", "Có mặt hàng không tồn tại");
  let list = await db.prepare(`SELECT id FROM price_lists WHERE customer_id = ? AND kind = 'customer' ORDER BY id LIMIT 1`).bind(id).first<{ id: number }>();
  if (!list) {
    const r = await db
      .prepare(`INSERT INTO price_lists(name, channel, customer_group_id, kind, priority, customer_id) VALUES (?, 'b2b', NULL, 'customer', 100, ?)`)
      .bind(`Giá riêng ${cu.code}`, id)
      .run();
    list = { id: r.meta.last_row_id as number };
  }
  const from = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const i of b.items)
    stmts.push(
      db.prepare(`UPDATE prices SET effective_to = ? WHERE price_list_id = ? AND product_id = ? AND status = 'active' AND effective_to IS NULL AND effective_from <= ?`).bind(from, list.id, i.productId, from),
      db
        .prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by, approved_by, note) VALUES (?,?,?,?,'active',?,?,?)`)
        .bind(list.id, i.productId, i.unitPrice, from, user.id, user.id, b.note ?? null),
    );
  stmts.push(auditStmt(c, { action: "customer.prices", entity: "customer", entityId: id, after: { priceListId: list.id, items: b.items }, reason: b.note }));
  await guarded(() => db.batch(stmts));
  return c.json({ priceListId: list.id, effectiveFrom: from, items: b.items });
});
