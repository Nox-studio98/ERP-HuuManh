import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { nextCode, PREFIX } from "../lib/codes";
import { vnDate } from "../lib/time";
import { addDays, BILL_OUTSTANDING_SQL } from "../services/debt";
import { assertPeriodOpen } from "../services/period";
import { assertStmt } from "../services/guard";
import { voucherStmt, outNeedsApproval } from "../services/debt-ledger";
import { addVnRange, guarded, likeOf, pageParams, parseBody } from "../services/http";
import { findDuplicateRef } from "../services/purchase-post";

/**
 * Mua dịch vụ (DX-12, GD6): điện, nước, thuê xe, kho lạnh… ghi vào CÙNG sổ phải trả NCC (supplier_bills kind='service'), thanh toán nhiều lần,
 * sao chép hằng tháng. Chi phí vào lãi lỗ khi trả (phiếu chi theo khoản mục của phiếu). Huỷ chỉ khi chưa có khoản trả nào còn hiệu lực.
 */
export const servicePurchaseRoutes = new Hono<AppBindings>();
const DEFAULT_SERVICE_SUPPLIER = 940;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idOf = (c: any) => {
  const n = Number(c.req.param("id"));
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};

const sel = `SELECT sp.*, s.name AS supplier_name, cc.name AS category_name, b.code AS bill_code, b.due_date, b.status AS bill_status, ${BILL_OUTSTANDING_SQL} AS os
  FROM service_purchases sp JOIN suppliers s ON s.id = sp.supplier_id JOIN cash_categories cc ON cc.id = sp.category_id LEFT JOIN supplier_bills b ON b.id = sp.bill_id`;
const shape = (r: any) => ({
  id: r.id, code: r.code, supplierId: r.supplier_id, supplierName: r.supplier_name, categoryId: r.category_id, categoryName: r.category_name,
  invoiceRef: r.invoice_ref, invoiceDate: r.invoice_date, serviceDate: r.service_date, subtotal: r.subtotal, vatAmount: r.vat_amount, total: r.total,
  billId: r.bill_id, billCode: r.bill_code, dueDate: r.due_date, status: r.status, recurring: !!r.recurring, copiedFromId: r.copied_from_id, note: r.note,
  paid: r.status === "posted" && r.bill_id ? r.total - r.os : 0, outstanding: r.status === "posted" && r.bill_id ? Math.max(r.os, 0) : 0, createdAt: r.created_at, invoiceId: r.invoice_id,
});

const createBody = z.object({
  supplierId: z.number().int().positive().optional(),
  categoryId: z.number().int().positive(),
  invoiceRef: z.string().trim().max(60).nullish(),
  invoiceDate: dateStr.nullish(),
  serviceDate: dateStr.optional(),
  subtotal: z.number().int().min(0).max(10_000_000_000),
  vatAmount: z.number().int().min(0).max(10_000_000_000).default(0),
  note: z.string().trim().max(300).nullish(),
  recurring: z.boolean().default(false),
  invoiceId: z.number().int().positive().optional(),
  copiedFromId: z.number().int().positive().optional(),
  pay: z.object({ amount: z.number().int().positive().max(10_000_000_000), method: z.enum(["cash", "transfer"]), fundId: z.number().int().positive() }).optional(),
});

async function payStmts(c: any, sp: { id: number; supplier_id: number; category_id: number; code: string }, billSql: { sql: string; binds: unknown[] }, pay: { amount: number; method: string; fundId: number }, supplierName: string) {
  const db: D1Database = c.env.DB;
  const u = c.get("user");
  const gate = await outNeedsApproval(db, u.role, pay.amount);
  if (gate.needApproval) throw new AppError(422, "pay_needs_approval", `Khoản chi ${pay.amount}đ vượt ngưỡng duyệt (${gate.threshold}đ), chủ cần thanh toán`, { threshold: gate.threshold });
  const fund = await db.prepare(`SELECT id FROM funds WHERE id = ? AND active = 1`).bind(pay.fundId).first();
  if (!fund) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
  const pCode = await nextCode(db, "TTN");
  const vCode = await nextCode(db, PREFIX.cashOut);
  return [
    voucherStmt(db, { code: vCode, direction: "out", fundId: pay.fundId, categoryId: sp.category_id, amount: pay.amount, counterparty: supplierName, refType: "debt_payment", note: `Thanh toán ${sp.code}`, userId: u.id }),
    db
      .prepare(`INSERT INTO debt_payments(code, direction, partner_type, partner_id, fund_id, amount, method, ref, paid_at, cash_voucher_id, note, created_by) VALUES (?, 'out','supplier',?,?,?,?,?,?, (SELECT id FROM cash_vouchers WHERE code = ?), ?, ?)`)
      .bind(pCode, sp.supplier_id, pay.fundId, pay.amount, pay.method, sp.code, new Date().toISOString(), vCode, `Thanh toán ${sp.code}`, u.id),
    db.prepare(`UPDATE cash_vouchers SET ref_id = (SELECT id FROM debt_payments WHERE code = ?) WHERE code = ?`).bind(pCode, vCode),
    db.prepare(`INSERT INTO debt_allocations(payment_id, adjustment_id, invoice_id, bill_id, amount) VALUES ((SELECT id FROM debt_payments WHERE code = ?), NULL, NULL, (${billSql.sql}), ?)`).bind(pCode, ...billSql.binds, pay.amount),
  ];
}

servicePurchaseRoutes.get("/service-purchases", requirePerm("debt.view"), async (c) => {
  const db = c.env.DB;
  const q = c.req.query();
  const { limit, cursor } = pageParams(c);
  const where = ["1=1"];
  const binds: unknown[] = [];
  if (q.status) (where.push("sp.status = ?"), binds.push(q.status));
  if (q.supplierId) (where.push("sp.supplier_id = ?"), binds.push(Number(q.supplierId)));
  if (q.categoryId) (where.push("sp.category_id = ?"), binds.push(Number(q.categoryId)));
  if (q.hasDebt === "1") where.push(`sp.status = 'posted' AND ${BILL_OUTSTANDING_SQL} > 0`);
  if (q.q?.trim()) (where.push(`(sp.code LIKE ? ESCAPE '\\' OR sp.invoice_ref LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')`), binds.push(likeOf(q.q), likeOf(q.q), likeOf(q.q)));
  if (q.from || q.to) {
    const f = q.from ?? q.to!, t = q.to ?? q.from!;
    where.push("sp.service_date >= ? AND sp.service_date <= ?");
    binds.push(f, t);
  }
  void addVnRange;
  if (cursor) (where.push("sp.id < ?"), binds.push(cursor));
  const { results } = await db.prepare(`${sel} WHERE ${where.join(" AND ")} ORDER BY sp.id DESC LIMIT ?`).bind(...binds, limit + 1).all<any>();
  const monthStart = vnDate().slice(0, 7) + "-01";
  const k = await db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN sp.service_date >= ? THEN sp.total ELSE 0 END),0) AS month_total, COALESCE(SUM(MAX(${BILL_OUTSTANDING_SQL},0)),0) AS debt,
                     COALESCE(SUM(CASE WHEN b.due_date < ? AND ${BILL_OUTSTANDING_SQL} > 0 THEN ${BILL_OUTSTANDING_SQL} ELSE 0 END),0) AS overdue,
                     SUM(CASE WHEN sp.recurring = 1 THEN 1 ELSE 0 END) AS recurring
                FROM service_purchases sp JOIN supplier_bills b ON b.id = sp.bill_id WHERE sp.status = 'posted'`)
    .bind(monthStart, vnDate())
    .first<any>();
  return c.json({ items: results.slice(0, limit).map(shape), nextCursor: results.length > limit ? results[limit - 1].id : null, kpi: { monthTotal: k?.month_total ?? 0, debt: k?.debt ?? 0, overdue: k?.overdue ?? 0, recurring: k?.recurring ?? 0 } });
});

servicePurchaseRoutes.get("/service-purchases/:id", requirePerm("debt.view"), async (c) => {
  const db = c.env.DB;
  const r = await db.prepare(`${sel} WHERE sp.id = ?`).bind(idOf(c)).first<any>();
  if (!r) throw notFound("not_found", "Không tìm thấy phiếu mua dịch vụ");
  const payments = r.bill_id
    ? (await db.prepare(`SELECT x.amount, p.code, p.method, p.paid_at AS paidAt, p.status FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id WHERE x.bill_id = ? ORDER BY p.id`).bind(r.bill_id).all<any>()).results
    : [];
  return c.json({ ...shape(r), payments });
});

servicePurchaseRoutes.post("/service-purchases", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, createBody);
  const supplierId = b.supplierId ?? DEFAULT_SERVICE_SUPPLIER;
  const sup = await db.prepare(`SELECT id, name, active, payment_terms_days d, kind FROM suppliers WHERE id = ?`).bind(supplierId).first<any>();
  if (!sup) throw new AppError(422, "invalid_supplier", "Nhà cung cấp không tồn tại");
  if (!sup.active) throw new AppError(422, "supplier_inactive", "Nhà cung cấp đã ngừng giao dịch");
  const cat = await db.prepare(`SELECT id, direction, pnl_line FROM cash_categories WHERE id = ?`).bind(b.categoryId).first<any>();
  if (!cat || cat.direction !== "out" || cat.pnl_line === "transfer") throw new AppError(422, "invalid_category", "Loại chi không hợp lệ (chọn khoản mục chi)");
  const total = b.subtotal + b.vatAmount;
  if (total <= 0) throw new AppError(422, "validation_error", "Tổng tiền phải lớn hơn 0");
  const serviceDate = b.serviceDate ?? vnDate();
  await assertPeriodOpen(db, serviceDate, "phiếu mua dịch vụ");
  await assertPeriodOpen(db, new Date(), "phiếu mua dịch vụ");
  if (b.invoiceRef) {
    const dup = await findDuplicateRef(db, supplierId, b.invoiceRef, null);
    const dupSvc = await db.prepare(`SELECT code FROM service_purchases WHERE supplier_id = ? AND status = 'posted' AND UPPER(TRIM(invoice_ref)) = ? LIMIT 1`).bind(supplierId, b.invoiceRef.trim().toUpperCase()).first<any>();
    if (dup || dupSvc) throw conflict("duplicate_supplier_ref", `Số hoá đơn ${b.invoiceRef} của nhà cung cấp này đã nhập (${dup?.code ?? dupSvc.code})`);
  }
  if (b.pay && b.pay.amount > total) throw new AppError(422, "pay_exceeds_due", "Số trả vượt tổng tiền phiếu");
  const code = await nextCode(db, "MDV");
  const billCode = await nextCode(db, "CNP");
  const due = addDays(b.invoiceDate || serviceDate, sup.d ?? 0);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`INSERT INTO service_purchases(code, supplier_id, category_id, invoice_ref, invoice_date, service_date, subtotal, vat_amount, total, recurring, copied_from_id, invoice_id, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(code, supplierId, b.categoryId, b.invoiceRef?.trim() || null, b.invoiceDate ?? null, serviceDate, b.subtotal, b.vatAmount, total, b.recurring ? 1 : 0, b.copiedFromId ?? null, b.invoiceId ?? null, b.note ?? null, u.id),
    db
      .prepare(`INSERT INTO supplier_bills(code, supplier_id, supplier_ref, is_provisional, issue_date, due_date, total, created_by, vat_amount, invoice_date, kind, note) VALUES (?,?,?,?,?,?,?,?,?,?, 'service', ?)`)
      .bind(billCode, supplierId, b.invoiceRef?.trim() || null, 0, serviceDate, due, total, u.id, b.vatAmount, b.invoiceDate ?? null, `Mua dịch vụ ${code}`),
    db.prepare(`UPDATE service_purchases SET bill_id = (SELECT id FROM supplier_bills WHERE code = ?) WHERE code = ?`).bind(billCode, code),
  ];
  if (b.invoiceId) stmts.push(assertStmt(db, "service.invoice", `SELECT status IN ('new') AND service_purchase_id IS NULL AND stock_doc_id IS NULL FROM purchase_invoices WHERE id = ?`, [b.invoiceId]), db.prepare(`UPDATE purchase_invoices SET status = 'service_created', service_purchase_id = (SELECT id FROM service_purchases WHERE code = ?) WHERE id = ?`).bind(code, b.invoiceId));
  if (b.pay) stmts.push(...(await payStmts(c, { id: 0, supplier_id: supplierId, category_id: b.categoryId, code }, { sql: `SELECT id FROM supplier_bills WHERE code = ?`, binds: [billCode] }, b.pay, sup.name)));
  stmts.push(auditStmt(c, { action: "service_purchase.create", entity: "service_purchase", entityId: code, after: { ...b, supplierId, total } }));
  await guarded(() => db.batch(stmts));
  const r = await db.prepare(`${sel} WHERE sp.code = ?`).bind(code).first<any>();
  return c.json(shape(r), 201);
});

servicePurchaseRoutes.post("/service-purchases/:id/pay", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const b = await parseBody(c, z.object({ amount: z.number().int().positive().max(10_000_000_000), method: z.enum(["cash", "transfer"]), fundId: z.number().int().positive() }));
  const r = await db.prepare(`${sel} WHERE sp.id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "posted") throw conflict("not_posted", "Phiếu đã huỷ");
  if (b.amount > r.os) throw new AppError(422, "pay_exceeds_due", `Số trả vượt số còn nợ (${r.os}đ)`, { outstanding: r.os });
  await assertPeriodOpen(db, new Date(), "khoản thanh toán dịch vụ");
  const stmts = [
    assertStmt(db, "service.pay", `SELECT sp.status = 'posted' FROM service_purchases sp WHERE sp.id = ?`, [id]),
    ...(await payStmts(c, r, { sql: `SELECT ${r.bill_id}`, binds: [] }, b, r.supplier_name)),
    auditStmt(c, { action: "service_purchase.pay", entity: "service_purchase", entityId: id, after: b }),
  ];
  await db.batch(stmts);
  return c.json(shape((await db.prepare(`${sel} WHERE sp.id = ?`).bind(id).first<any>())!));
});

servicePurchaseRoutes.post("/service-purchases/:id/cancel", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const r = await db.prepare(`${sel} WHERE sp.id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "posted") throw conflict("not_posted", "Phiếu đã huỷ");
  if (r.total - r.os > 0) throw conflict("has_payments", "Phiếu đã có khoản thanh toán — đảo các phiếu chi (màn Công nợ) trước khi huỷ");
  await assertPeriodOpen(db, r.service_date, "huỷ phiếu mua dịch vụ");
  await assertPeriodOpen(db, new Date(), "huỷ phiếu mua dịch vụ");
  await db.batch([
    assertStmt(db, "service.cancel", `SELECT sp.status = 'posted' AND ${BILL_OUTSTANDING_SQL} = b.total FROM service_purchases sp JOIN supplier_bills b ON b.id = sp.bill_id WHERE sp.id = ?`, [id]),
    db.prepare(`UPDATE service_purchases SET status = 'cancelled', cancel_reason = ? WHERE id = ? AND status = 'posted'`).bind(b.reason, id),
    db.prepare(`UPDATE supplier_bills SET status = 'cancelled' WHERE id = ? AND status = 'open'`).bind(r.bill_id),
    db.prepare(`UPDATE purchase_invoices SET status = 'new', service_purchase_id = NULL WHERE service_purchase_id = ?`).bind(id),
    auditStmt(c, { action: "service_purchase.cancel", entity: "service_purchase", entityId: id, reason: b.reason, before: { status: "posted" }, after: { status: "cancelled" } }),
  ]);
  return c.json(shape((await db.prepare(`${sel} WHERE sp.id = ?`).bind(id).first<any>())!));
});

/** Sao chép từ phiếu cũ (điện, thuê kho hằng tháng): trả thông tin điền sẵn, người dùng sửa số tiền rồi POST /service-purchases với copiedFromId. */
servicePurchaseRoutes.get("/service-purchases/:id/copy-template", requirePerm("debt.view"), async (c) => {
  const r = await c.env.DB.prepare(`${sel} WHERE sp.id = ?`).bind(idOf(c)).first<any>();
  if (!r) throw notFound();
  return c.json({ supplierId: r.supplier_id, categoryId: r.category_id, subtotal: r.subtotal, vatAmount: r.vat_amount, recurring: !!r.recurring, note: r.note, copiedFromId: r.id, serviceDate: vnDate() });
});

/** Phiếu lặp hằng tháng chưa có bản của tháng này (nhắc sao chép). */
servicePurchaseRoutes.get("/service-purchases-due-recurring", requirePerm("debt.view"), async (c) => {
  const month = vnDate().slice(0, 7);
  const { results } = await c.env.DB
    .prepare(`${sel} WHERE sp.recurring = 1 AND sp.status = 'posted' AND substr(sp.service_date,1,7) < ? AND NOT EXISTS (SELECT 1 FROM service_purchases n WHERE n.copied_from_id = sp.id AND n.status = 'posted' AND substr(n.service_date,1,7) = ?) ORDER BY sp.id DESC LIMIT 100`)
    .bind(month, month)
    .all<any>();
  return c.json({ items: results.map(shape), nextCursor: null });
});
