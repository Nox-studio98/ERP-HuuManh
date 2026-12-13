/**
 * Số dư nợ đầu kỳ 2 chiều cho khách hàng (chuyển đổi sổ sách thủ công):
 *  - Quy ước dấu đầu vào (từ form Tạo / Sửa khách và Hồ sơ khách):
 *      • amount < 0: Khách đang nợ cửa hàng |amount| → ghi `invoices(kind='sale', is_opening=1, order_id=NULL, einvoice_status='not_required')`.
 *      • amount > 0: Cửa hàng đang nợ khách (khách dư có / trả trước) → ghi `debt_adjustments(type='opening_balance', partner_type='customer', status='posted')`.
 *      • amount = 0: không tạo chứng từ.
 *  - Không làm phồng Doanh thu / P&L (orders) và không tạo phiếu thu/chi quỹ ảo (cash_vouchers).
 *  - Cho phép sửa (kể cả đổi chiều âm ↔ dương) hoặc huỷ khi chưa khoá số dư đầu kỳ và chưa phát sinh thu tiền / hoàn tiền / cấn trừ.
 */
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { AppError, conflict, notFound } from "../lib/errors";
import { vnDate } from "../lib/time";
import { addDays, customerCreditSql, customerInvoiceCredit, INVOICE_OUTSTANDING_SQL } from "./debt";
import { assertStmt } from "./guard";

type Ctx = Context<AppBindings>;
export type OpeningKind = "invoice" | "adjustment";

const MAX_OPENING_VND = 10_000_000_000;
const ymdStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải có định dạng YYYY-MM-DD");

export const openingDebtInputSchema = z.object({
  amount: z.number().int().min(-MAX_OPENING_VND).max(MAX_OPENING_VND),
  issueDate: ymdStr.optional(),
  dueDate: ymdStr.optional(),
  note: z.string().trim().max(300).optional(),
});
export type OpeningDebtInput = z.infer<typeof openingDebtInputSchema>;

export const openingDebtNonZeroSchema = openingDebtInputSchema.refine((x) => x.amount !== 0, "Số dư nợ đầu kỳ phải khác 0");

export const openingDebtDeleteSchema = z.object({
  reason: z.string().trim().min(3, "Cần nhập lý do huỷ tối thiểu 3 ký tự").max(300),
});

export interface OpeningDebtEntry {
  kind: OpeningKind;
  id: number;
  code: string;
  /** Số tiền có dấu theo quy ước nhập: âm (< 0) = khách nợ cửa hàng, dương (> 0) = cửa hàng nợ khách (dư có). */
  amount: number;
  absAmount: number;
  issueDate: string;
  dueDate: string | null;
  note: string;
  editable: boolean;
  lockReason: string | null;
  usedAmount: number;
  createdAt: string;
}

export interface OpeningDebtList {
  locked: boolean;
  entries: OpeningDebtEntry[];
}

export async function isOpeningLocked(db: D1Database): Promise<boolean> {
  return !!(await db.prepare(`SELECT 1 FROM opening_balances_lock`).first());
}

export async function assertOpeningUnlocked(db: D1Database): Promise<void> {
  if (await isOpeningLocked(db)) throw new AppError(423, "opening_locked", "Số dư đầu kỳ đã khoá, không thể nhập hoặc sửa thêm");
}

export function openingUnlockedGuard(db: D1Database) {
  return assertStmt(db, "opening.unlocked", `SELECT NOT EXISTS (SELECT 1 FROM opening_balances_lock)`);
}

/** Chuyển ngày YYYY-MM-DD (giờ VN) sang mốc ISO UTC ổn định (00:00Z = 07:00 VN cùng ngày) để sao kê hiện đúng ngày chốt. */
export const openingPostedAt = (issueDate: string) => `${issueDate}T00:00:00.000Z`;

const INV_UNTOUCHED_SQL = `status = 'open' AND COALESCE(is_opening, 0) = 1 AND COALESCE(paid_at_sale, 0) = 0
  AND NOT EXISTS (SELECT 1 FROM debt_allocations x LEFT JOIN debt_payments p ON p.id = x.payment_id LEFT JOIN debt_adjustments d ON d.id = x.adjustment_id
                   WHERE x.invoice_id = invoices.id AND (p.status = 'posted' OR d.status = 'posted'))
  AND NOT EXISTS (SELECT 1 FROM invoices a WHERE a.original_invoice_id = invoices.id AND a.status = 'open')`;

const ADJ_UNTOUCHED_SQL = `status = 'posted' AND type = 'opening_balance' AND partner_type = 'customer'
  AND NOT EXISTS (SELECT 1 FROM debt_allocations x WHERE x.adjustment_id = debt_adjustments.id)`;

/** Tạo các câu lệnh ghi chứng từ đầu kỳ (1 dòng invoices nếu < 0, hoặc 1 dòng debt_adjustments nếu > 0) để nhúng chung batch. */
export async function buildOpeningInsertStmts(
  db: D1Database,
  c: Ctx,
  opts: {
    customerIdExpr: string;
    customerBinds: unknown[];
    customerName: string;
    paymentTermsDays: number;
    input: OpeningDebtInput;
    auditAction?: string;
    auditMeta?: Record<string, unknown>;
  },
): Promise<{ kind: OpeningKind; code: string; stmts: D1PreparedStatement[] }> {
  const { input } = opts;
  if (input.amount === 0) throw new AppError(422, "validation_error", "Số dư nợ đầu kỳ phải khác 0");
  const user = c.get("user");
  const issueDate = input.issueDate ?? vnDate();
  const absAmount = Math.abs(input.amount);
  const stmts: D1PreparedStatement[] = [];

  if (input.amount < 0) {
    const code = await nextCode(db, "HDB");
    const dueDate = input.dueDate ?? addDays(issueDate, Math.max(0, opts.paymentTermsDays));
    const note = input.note?.trim() || "Số dư nợ đầu kỳ";
    stmts.push(
      db
        .prepare(
          `INSERT INTO invoices(code, kind, customer_id, issue_date, due_date, subtotal, total, einvoice_status, note, buyer_name, created_by, is_opening)
           VALUES (?, 'sale', ${opts.customerIdExpr}, ?, ?, ?, ?, 'not_required', ?, ?, ?, 1)`,
        )
        .bind(code, ...opts.customerBinds, issueDate, dueDate, absAmount, absAmount, note, opts.customerName, user.id),
    );
    if (opts.auditAction) {
      stmts.push(
        auditStmt(c, {
          action: opts.auditAction,
          entity: "invoice",
          entityId: code,
          after: { kind: "invoice", signedAmount: input.amount, absAmount, issueDate, dueDate, note, ...(opts.auditMeta ?? {}) },
        }),
      );
    }
    return { kind: "invoice", code, stmts };
  }

  const code = await nextCode(db, "DCN");
  const reason = input.note?.trim() || "Số dư có đầu kỳ";
  stmts.push(
    db
      .prepare(
        `INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at)
         VALUES (?, 'opening_balance', 'customer', ${opts.customerIdExpr}, ?, 'posted', ?, ?, ?)`,
      )
      .bind(code, ...opts.customerBinds, absAmount, reason, user.id, openingPostedAt(issueDate)),
  );
  if (opts.auditAction) {
    stmts.push(
      auditStmt(c, {
        action: opts.auditAction,
        entity: "debt_adjustment",
        entityId: code,
        after: { kind: "adjustment", signedAmount: input.amount, absAmount, issueDate, note: reason, ...(opts.auditMeta ?? {}) },
      }),
    );
  }
  return { kind: "adjustment", code, stmts };
}

/** Danh sách chứng từ số dư đầu kỳ đang có hiệu lực của một khách (cả nợ phải thu lẫn dư có đầu kỳ). */
export async function listOpeningDebts(db: D1Database, customerId: number): Promise<OpeningDebtList> {
  const locked = await isOpeningLocked(db);
  const invRows = (
    await db
      .prepare(
        `SELECT i.id, i.code, i.issue_date, i.due_date, i.total, COALESCE(i.paid_at_sale, 0) AS paid_at_sale, i.note, i.created_at,
                ${INVOICE_OUTSTANDING_SQL} AS outstanding,
                (SELECT COUNT(*) FROM debt_allocations x LEFT JOIN debt_payments p ON p.id = x.payment_id LEFT JOIN debt_adjustments d ON d.id = x.adjustment_id
                  WHERE x.invoice_id = i.id AND (p.status = 'posted' OR d.status = 'posted')) AS alloc_count,
                (SELECT COUNT(*) FROM invoices a WHERE a.original_invoice_id = i.id AND a.status = 'open') AS adj_count
           FROM invoices i
          WHERE i.customer_id = ? AND i.status = 'open' AND COALESCE(i.is_opening, 0) = 1
          ORDER BY i.id`,
      )
      .bind(customerId)
      .all<any>()
  ).results;

  const adjRows = (
    await db
      .prepare(
        `SELECT d.id, d.code, d.amount, d.reason, COALESCE(d.posted_at, d.created_at) AS posted_at, d.created_at,
                COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0) AS alloc_amt
           FROM debt_adjustments d
          WHERE d.partner_type = 'customer' AND d.partner_id = ? AND d.type = 'opening_balance' AND d.status = 'posted'
          ORDER BY d.id`,
      )
      .bind(customerId)
      .all<any>()
  ).results;

  const availableCredit = adjRows.length ? await customerInvoiceCredit(db, customerId) : 0;

  const entries: OpeningDebtEntry[] = [];
  for (const r of invRows) {
    const usedAmount = Math.max(0, r.total - r.outstanding);
    const touched = r.alloc_count > 0 || r.adj_count > 0 || r.paid_at_sale > 0 || usedAmount > 0;
    const lockReason = locked ? "Số dư đầu kỳ đã khoá" : touched ? "Đã phát sinh thu tiền hoặc điều chỉnh trên chứng từ này" : null;
    entries.push({
      kind: "invoice",
      id: r.id,
      code: r.code,
      amount: -r.total,
      absAmount: r.total,
      issueDate: r.issue_date,
      dueDate: r.due_date,
      note: r.note ?? "Số dư nợ đầu kỳ",
      editable: !lockReason,
      lockReason,
      usedAmount,
      createdAt: r.created_at,
    });
  }

  for (const r of adjRows) {
    const usedAmount = Math.max(r.alloc_amt, Math.max(0, r.amount - availableCredit));
    const touched = r.alloc_amt > 0 || availableCredit < r.amount;
    const lockReason = locked ? "Số dư đầu kỳ đã khoá" : touched ? "Số dư có đầu kỳ đã được hoàn tiền hoặc cấn trừ một phần" : null;
    entries.push({
      kind: "adjustment",
      id: r.id,
      code: r.code,
      amount: r.amount,
      absAmount: r.amount,
      issueDate: vnDate(new Date(r.posted_at)),
      dueDate: null,
      note: r.reason ?? "Số dư có đầu kỳ",
      editable: !lockReason,
      lockReason,
      usedAmount,
      createdAt: r.created_at,
    });
  }

  entries.sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
  return { locked, entries };
}

async function loadCustomerBasic(db: D1Database, customerId: number) {
  const cu = await db
    .prepare(`SELECT id, code, name, payment_terms_days, merged_into, anonymized_at FROM customers WHERE id = ?`)
    .bind(customerId)
    .first<{ id: number; code: string; name: string; payment_terms_days: number; merged_into: number | null; anonymized_at: string | null }>();
  if (!cu) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  if (cu.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  if (cu.anonymized_at) throw new AppError(422, "customer_anonymized", "Hồ sơ đã ẩn danh theo NĐ 13, không thao tác được");
  return cu;
}

/** Thêm chứng từ số dư đầu kỳ cho khách đã có sẵn. */
export async function createOpeningDebt(c: Ctx, customerId: number, input: OpeningDebtInput) {
  const db = c.env.DB;
  await assertOpeningUnlocked(db);
  const cu = await loadCustomerBasic(db, customerId);
  const built = await buildOpeningInsertStmts(db, c, {
    customerIdExpr: "?",
    customerBinds: [cu.id],
    customerName: cu.name,
    paymentTermsDays: cu.payment_terms_days ?? 0,
    input,
    auditAction: "customer.opening_debt_create",
    auditMeta: { customerId: cu.id, customerCode: cu.code },
  });
  await db.batch([openingUnlockedGuard(db), ...built.stmts]);
  return { code: built.code, kind: built.kind, ...(await listOpeningDebts(db, cu.id)) };
}

/** Sửa chứng từ số dư đầu kỳ (hỗ trợ cả sửa cùng chiều lẫn đổi dấu âm ↔ dương trong một batch nguyên tử). */
export async function updateOpeningDebt(c: Ctx, customerId: number, kind: OpeningKind, entryId: number, input: OpeningDebtInput) {
  const db = c.env.DB;
  if (input.amount === 0) throw new AppError(422, "validation_error", "Số dư nợ đầu kỳ phải khác 0; hãy dùng thao tác Huỷ để xoá");
  await assertOpeningUnlocked(db);
  const cu = await loadCustomerBasic(db, customerId);
  const curList = await listOpeningDebts(db, cu.id);
  const entry = curList.entries.find((e) => e.kind === kind && e.id === entryId);
  if (!entry) throw notFound("opening_not_found", "Không tìm thấy chứng từ số dư đầu kỳ");
  if (!entry.editable) throw conflict("opening_in_use", entry.lockReason ?? "Chứng từ đầu kỳ đã phát sinh giao dịch, không sửa trực tiếp được");

  const issueDate = input.issueDate ?? entry.issueDate;
  const absAmount = Math.abs(input.amount);
  const sameSign = (kind === "invoice" && input.amount < 0) || (kind === "adjustment" && input.amount > 0);

  if (sameSign && kind === "invoice") {
    const dueDate = input.dueDate ?? entry.dueDate ?? addDays(issueDate, Math.max(0, cu.payment_terms_days ?? 0));
    const note = input.note !== undefined ? (input.note.trim() || "Số dư nợ đầu kỳ") : entry.note;
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.inv_edit", `SELECT ${INV_UNTOUCHED_SQL} FROM invoices WHERE id = ? AND customer_id = ?`, [entryId, cu.id]),
      db
        .prepare(`UPDATE invoices SET issue_date = ?, due_date = ?, subtotal = ?, total = ?, note = ? WHERE id = ? AND customer_id = ? AND status = 'open' AND is_opening = 1`)
        .bind(issueDate, dueDate, absAmount, absAmount, note, entryId, cu.id),
      auditStmt(c, {
        action: "customer.opening_debt_update",
        entity: "invoice",
        entityId: entry.code,
        before: { signedAmount: entry.amount, issueDate: entry.issueDate, dueDate: entry.dueDate, note: entry.note },
        after: { signedAmount: input.amount, issueDate, dueDate, note, customerId: cu.id },
      }),
    ]);
    return { code: entry.code, kind: "invoice" as OpeningKind, ...(await listOpeningDebts(db, cu.id)) };
  }

  if (sameSign && kind === "adjustment") {
    const note = input.note !== undefined ? (input.note.trim() || "Số dư có đầu kỳ") : entry.note;
    const cr = customerCreditSql(cu.id);
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.adj_edit", `SELECT ${ADJ_UNTOUCHED_SQL} FROM debt_adjustments WHERE id = ? AND partner_id = ?`, [entryId, cu.id]),
      assertStmt(db, "opening.adj_credit", `SELECT ${cr.sql} >= ?`, [...cr.binds, entry.absAmount]),
      db
        .prepare(`UPDATE debt_adjustments SET amount = ?, reason = ?, posted_at = ? WHERE id = ? AND partner_type = 'customer' AND partner_id = ? AND type = 'opening_balance' AND status = 'posted'`)
        .bind(absAmount, note, openingPostedAt(issueDate), entryId, cu.id),
      auditStmt(c, {
        action: "customer.opening_debt_update",
        entity: "debt_adjustment",
        entityId: entry.code,
        before: { signedAmount: entry.amount, issueDate: entry.issueDate, note: entry.note },
        after: { signedAmount: input.amount, issueDate, note, customerId: cu.id },
      }),
    ]);
    return { code: entry.code, kind: "adjustment" as OpeningKind, ...(await listOpeningDebts(db, cu.id)) };
  }

  // Đổi chiều âm ↔ dương nguyên tử: huỷ chứng từ cũ + tạo chứng từ chiều mới trong cùng batch
  const built = await buildOpeningInsertStmts(db, c, {
    customerIdExpr: "?",
    customerBinds: [cu.id],
    customerName: cu.name,
    paymentTermsDays: cu.payment_terms_days ?? 0,
    input: {
      amount: input.amount,
      issueDate,
      dueDate: input.dueDate,
      note: input.note !== undefined ? input.note : entry.note === "Số dư nợ đầu kỳ" || entry.note === "Số dư có đầu kỳ" ? undefined : entry.note,
    },
  });

  if (kind === "invoice") {
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.inv_flip", `SELECT ${INV_UNTOUCHED_SQL} FROM invoices WHERE id = ? AND customer_id = ?`, [entryId, cu.id]),
      db.prepare(`UPDATE invoices SET status = 'cancelled' WHERE id = ? AND customer_id = ? AND status = 'open' AND is_opening = 1`).bind(entryId, cu.id),
      ...built.stmts,
      auditStmt(c, {
        action: "customer.opening_debt_update",
        entity: "customer",
        entityId: cu.id,
        before: { kind: "invoice", code: entry.code, signedAmount: entry.amount, issueDate: entry.issueDate, dueDate: entry.dueDate, note: entry.note },
        after: { kind: built.kind, code: built.code, signedAmount: input.amount, issueDate, flipped: true },
      }),
    ]);
  } else {
    const cr = customerCreditSql(cu.id);
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.adj_flip", `SELECT ${ADJ_UNTOUCHED_SQL} FROM debt_adjustments WHERE id = ? AND partner_id = ?`, [entryId, cu.id]),
      assertStmt(db, "opening.adj_credit", `SELECT ${cr.sql} >= ?`, [...cr.binds, entry.absAmount]),
      db.prepare(`UPDATE debt_adjustments SET status = 'rejected' WHERE id = ? AND partner_type = 'customer' AND partner_id = ? AND type = 'opening_balance' AND status = 'posted'`).bind(entryId, cu.id),
      ...built.stmts,
      auditStmt(c, {
        action: "customer.opening_debt_update",
        entity: "customer",
        entityId: cu.id,
        before: { kind: "adjustment", code: entry.code, signedAmount: entry.amount, issueDate: entry.issueDate, note: entry.note },
        after: { kind: built.kind, code: built.code, signedAmount: input.amount, issueDate, flipped: true },
      }),
    ]);
  }
  return { code: built.code, kind: built.kind, ...(await listOpeningDebts(db, cu.id)) };
}

/** Huỷ chứng từ số dư đầu kỳ khi chưa khoá và chưa phát sinh thu / hoàn / cấn trừ. */
export async function deleteOpeningDebt(c: Ctx, customerId: number, kind: OpeningKind, entryId: number, reason: string) {
  const db = c.env.DB;
  await assertOpeningUnlocked(db);
  const cu = await loadCustomerBasic(db, customerId);
  const curList = await listOpeningDebts(db, cu.id);
  const entry = curList.entries.find((e) => e.kind === kind && e.id === entryId);
  if (!entry) throw notFound("opening_not_found", "Không tìm thấy chứng từ số dư đầu kỳ");
  if (!entry.editable) throw conflict("opening_in_use", entry.lockReason ?? "Chứng từ đầu kỳ đã phát sinh giao dịch, không huỷ trực tiếp được");

  if (kind === "invoice") {
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.inv_del", `SELECT ${INV_UNTOUCHED_SQL} FROM invoices WHERE id = ? AND customer_id = ?`, [entryId, cu.id]),
      db.prepare(`UPDATE invoices SET status = 'cancelled' WHERE id = ? AND customer_id = ? AND status = 'open' AND is_opening = 1`).bind(entryId, cu.id),
      auditStmt(c, {
        action: "customer.opening_debt_delete",
        entity: "invoice",
        entityId: entry.code,
        before: { signedAmount: entry.amount, issueDate: entry.issueDate, dueDate: entry.dueDate, note: entry.note },
        after: { status: "cancelled", customerId: cu.id },
        reason,
      }),
    ]);
  } else {
    const cr = customerCreditSql(cu.id);
    await db.batch([
      openingUnlockedGuard(db),
      assertStmt(db, "opening.adj_del", `SELECT ${ADJ_UNTOUCHED_SQL} FROM debt_adjustments WHERE id = ? AND partner_id = ?`, [entryId, cu.id]),
      assertStmt(db, "opening.adj_credit", `SELECT ${cr.sql} >= ?`, [...cr.binds, entry.absAmount]),
      db.prepare(`UPDATE debt_adjustments SET status = 'rejected' WHERE id = ? AND partner_type = 'customer' AND partner_id = ? AND type = 'opening_balance' AND status = 'posted'`).bind(entryId, cu.id),
      auditStmt(c, {
        action: "customer.opening_debt_delete",
        entity: "debt_adjustment",
        entityId: entry.code,
        before: { signedAmount: entry.amount, issueDate: entry.issueDate, note: entry.note },
        after: { status: "rejected", customerId: cu.id },
        reason,
      }),
    ]);
  }
  return { deleted: true, code: entry.code, ...(await listOpeningDebts(db, cu.id)) };
}
