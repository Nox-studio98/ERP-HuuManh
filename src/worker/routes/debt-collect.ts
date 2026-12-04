import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { nextCode } from "../lib/codes";
import { getSettingInt } from "../services/settings";
import { assertPeriodOpen } from "../services/period";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { vnDate } from "../lib/time";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { openB2bExposure } from "../services/debt";
import { allocStmt, camel, openDocs, planOldestFirst } from "../services/debt-ledger";
import { assertStmt } from "../services/guard";
import { parseBody } from "../services/http";
import { collectTargets, PAY_CODE_DIGITS, sepayConfig, type CollectRow } from "../services/sepay";
import { monthlyStatement, monthlyStatementSheets } from "../services/monthly-statement";
import { renderMonthlyStatementPdf } from "../services/report-pdf";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import { audit } from "../lib/audit";
import { buildVietQr } from "../../shop/worker/lib/vietqr";

/**
 * Công nợ khách sỉ theo chi nhánh + thu nợ QR theo tổng (nhiều hoá đơn của một khách mẹ).
 * Hợp đồng: GET /debts/customers/:id/by-branch · POST /debts/collect-requests · GET /debts/collect-requests/:id · POST /debts/collect-requests/:id/cancel
 */
export const debtCollectRoutes = new Hono<AppBindings>();

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

// ---------------------------------------------------------------- công nợ theo chi nhánh
export interface BranchDebt { addressId: number | null; code: string | null; label: string; outstanding: number; overdue: number; invoices: number }

/** Dư nợ từng chi nhánh của một khách mẹ (chi nhánh = customer_addresses; hoá đơn chưa gán chi nhánh nằm ở `unassigned`). */
export async function debtByBranch(db: D1Database, customerId: number, today = vnDate()) {
  const cu = await db.prepare(`SELECT id, code, name, credit_limit, tax_code FROM customers WHERE id = ?`).bind(customerId).first<{ id: number; code: string; name: string; credit_limit: number; tax_code: string | null }>();
  if (!cu) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  const rows = (
    await db
      .prepare(
        `SELECT COALESCE(i.address_id, o.address_id) AS aid, i.due_date AS due, ${INVOICE_OUTSTANDING_SQL} AS os
           FROM invoices i LEFT JOIN orders o ON o.id = i.order_id
          WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement')`,
      )
      .bind(customerId)
      .all<{ aid: number | null; due: string; os: number }>()
  ).results.filter((r) => r.os > 0);
  const addrs = (await db.prepare(`SELECT id, code, label, active FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id`).bind(customerId).all<{ id: number; code: string | null; label: string; active: number }>()).results;
  const agg = new Map<number | null, BranchDebt>();
  const blank = (addressId: number | null, code: string | null, label: string): BranchDebt => ({ addressId, code, label, outstanding: 0, overdue: 0, invoices: 0 });
  for (const a of addrs) agg.set(a.id, blank(a.id, a.code, a.label));
  agg.set(null, blank(null, null, "Chưa gán chi nhánh"));
  for (const r of rows) {
    const k = r.aid != null && agg.has(r.aid) ? r.aid : null;
    const b = agg.get(k)!;
    b.outstanding += r.os;
    b.invoices += 1;
    if (daysBetween(r.due, today) > 0) b.overdue += r.os;
  }
  const unassigned = agg.get(null)!;
  const branches = addrs
    .map((a) => ({ ...agg.get(a.id)!, active: !!a.active }))
    .filter((b) => b.active || b.outstanding > 0) // chi nhánh ngừng hoạt động vẫn hiện nếu còn nợ
    .map(({ active: _a, ...b }) => b);
  const total = rows.reduce((s, r) => s + r.os, 0);
  const openOrders = await openB2bExposure(db, customerId);
  return { customerId: cu.id, customerCode: cu.code, customerName: cu.name, taxCode: cu.tax_code ?? null, branches, unassigned, total, creditLimit: cu.credit_limit ?? 0, openOrders, available: (cu.credit_limit ?? 0) - total - openOrders };
}

debtCollectRoutes.get("/debts/customers/:id/by-branch", requirePerm("debt.view"), async (c) => c.json(await debtByBranch(c.env.DB, Number(c.req.param("id")))));

// ---------------------------------------------------------------- thu nợ QR theo tổng
const randDigits = (n: number) => [...crypto.getRandomValues(new Uint32Array(n))].map((x) => String(x % 10)).join("");

async function newCollectCode(db: D1Database, prefix: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = prefix + randDigits(PAY_CODE_DIGITS);
    const a = await db.prepare(`SELECT 1 FROM pay_codes WHERE code = ?`).bind(code).first();
    const b = await db.prepare(`SELECT 1 FROM debt_collect_requests WHERE code = ?`).bind(code).first();
    if (!a && !b) return code;
  }
  throw new AppError(500, "pay_code_failed", "Không tạo được mã thanh toán");
}

const createSchema = z.object({
  customerId: z.number().int().positive(),
  /** selected: chỉ các hoá đơn chọn; oldest: gạch cũ nhất trước (kèm addressId = chỉ một chi nhánh) */
  mode: z.enum(["oldest", "selected"]),
  addressId: z.number().int().positive().optional(),
  items: z.array(z.object({ invoiceId: z.number().int().positive(), amount: z.number().int().positive().optional() })).min(1).max(200).optional(),
  /** oldest: số tiền muốn thu (trống = toàn bộ dư nợ trong phạm vi) */
  amount: z.number().int().positive().max(10_000_000_000).optional(),
  note: z.string().max(200).optional(),
});

/** Còn hiệu lực? Lười đánh dấu hết hạn khi đọc. */
async function loadRequest(db: D1Database, id: number) {
  const r = await db.prepare(`SELECT * FROM debt_collect_requests WHERE id = ?`).bind(id).first<CollectRow & { paid_amount: number | null; paid_at: string | null; payment_id: number | null; note: string | null; created_at: string; event_id: number | null }>();
  if (!r) throw notFound("collect_request_not_found", "Không tìm thấy yêu cầu thu nợ");
  if (r.status === "pending" && r.expires_at < new Date().toISOString()) {
    await db.prepare(`UPDATE debt_collect_requests SET status = 'expired' WHERE id = ? AND status = 'pending'`).bind(id).run();
    r.status = "expired";
  }
  return r;
}

async function view(db: D1Database, r: Awaited<ReturnType<typeof loadRequest>>) {
  const cfg = await sepayConfig(db);
  const targets = await collectTargets(db, r);
  const allocs = r.payment_id
    ? (await db.prepare(`SELECT a.invoice_id AS invoiceId, i.code AS invoiceCode, COALESCE(i.address_id, o.address_id) AS addressId, a.amount FROM debt_allocations a JOIN invoices i ON i.id = a.invoice_id LEFT JOIN orders o ON o.id = i.order_id WHERE a.payment_id = ? ORDER BY a.id`).bind(r.payment_id).all<any>()).results
    : [];
  const allocated = allocs.reduce((s: number, a: any) => s + a.amount, 0);
  return {
    id: r.id, code: r.code, customerId: r.customer_id, mode: r.mode, addressId: r.address_id, amount: r.amount, status: r.status, expiresAt: r.expires_at, createdAt: r.created_at, note: r.note,
    paidAmount: r.paid_amount, paidAt: r.paid_at, paymentId: r.payment_id,
    shortfallAdjustmentId: (r as any).shortfall_adjustment_id ?? null,
    shortfall: r.status === "paid" ? Math.max(0, r.amount - (r.paid_amount ?? 0)) : 0, // khách chuyển thiếu
    unapplied: r.status === "paid" ? Math.max(0, (r.paid_amount ?? 0) - allocated) : 0, // khách chuyển dư → số dư có
    allocations: allocs,
    invoices: r.status === "pending" ? targets.map((d) => ({ invoiceId: d.id, code: d.code, dueDate: d.dueDate, outstanding: d.outstanding })) : undefined,
    bank: cfg.bank,
    qrPayload: r.status === "pending" ? buildVietQr({ bankBin: cfg.bank.bin, accountNo: cfg.bank.account, amount: r.amount, content: r.code }) : null,
  };
}

debtCollectRoutes.post("/debts/collect-requests", requirePerm("debt.write"), async (c) => {
  const b = await parseBody(c, createSchema);
  const db = c.env.DB;
  const user = c.get("user");
  const cfg = await sepayConfig(db);
  if (!cfg.enabled || !cfg.flow.b2b) throw new AppError(422, "sepay_not_enabled", "Chưa bật tự xác nhận chuyển khoản SePay cho nợ sỉ");
  if (!cfg.bank.account) throw new AppError(422, "bank_not_configured", "Chưa cấu hình số tài khoản nhận tiền");
  const cu = await db.prepare(`SELECT id FROM customers WHERE id = ?`).bind(b.customerId).first();
  if (!cu) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  const docs = await openDocs(db, "customer", b.customerId);
  let amount: number;
  let itemsJson: string | null = null;
  let addressId: number | null = null;
  if (b.mode === "selected") {
    if (!b.items?.length) throw new AppError(422, "items_required", "Chọn ít nhất một hoá đơn");
    const seen = new Set<number>();
    const items: { invoiceId: number; amount: number }[] = [];
    for (const it of b.items) {
      const d = docs.find((x) => x.id === it.invoiceId);
      if (!d) throw new AppError(422, "invoice_not_collectable", "Hoá đơn không thuộc khách này, đã huỷ hoặc đã thu đủ", { invoiceId: it.invoiceId });
      if (seen.has(d.id)) throw new AppError(422, "duplicate_invoice", "Hoá đơn bị chọn hai lần", { invoiceId: d.id });
      seen.add(d.id);
      const a = it.amount ?? d.outstanding;
      if (a > d.outstanding) throw new AppError(422, "allocation_exceeds_outstanding", `Số thu vượt còn nợ của ${d.code} (${d.outstanding}đ)`, { invoiceId: d.id, outstanding: d.outstanding });
      items.push({ invoiceId: d.id, amount: a });
    }
    amount = items.reduce((s, x) => s + x.amount, 0);
    itemsJson = JSON.stringify(items);
  } else {
    if (b.addressId != null) {
      const ad = await db.prepare(`SELECT id FROM customer_addresses WHERE id = ? AND customer_id = ?`).bind(b.addressId, b.customerId).first();
      if (!ad) throw new AppError(422, "address_not_found", "Chi nhánh không thuộc khách này");
      addressId = b.addressId;
    }
    const scope = await collectTargets(db, { customer_id: b.customerId, mode: "oldest", address_id: addressId, items_json: null });
    const max = scope.reduce((s, d) => s + d.outstanding, 0);
    if (max <= 0) throw new AppError(422, "nothing_to_collect", "Không có hoá đơn còn nợ để thu");
    amount = b.amount ?? max;
    if (amount > max) throw new AppError(422, "amount_exceeds_outstanding", `Số thu vượt tổng còn nợ (${max}đ)`, { outstanding: max });
  }
  if (amount <= 0) throw new AppError(422, "nothing_to_collect", "Không có hoá đơn còn nợ để thu");
  const code = await newCollectCode(db, cfg.prefixB2b);
  const ttlH = Math.max(1, Number((await db.prepare(`SELECT value FROM settings WHERE key = 'sepay.collect_qr_ttl_hours'`).first<{ value: string }>())?.value ?? 48) || 48);
  const expires = new Date(Date.now() + ttlH * 3600_000).toISOString();
  await db.batch([
    db
      .prepare(`INSERT INTO debt_collect_requests(code, customer_id, mode, address_id, items_json, amount, expires_at, note, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(code, b.customerId, b.mode, addressId, itemsJson, amount, expires, b.note ?? null, user.id),
    auditStmt(c, { action: "debt.collect_request", entity: "debt_collect_request", entityId: code, after: { customerId: b.customerId, mode: b.mode, amount, addressId } }),
  ]);
  const row = (await db.prepare(`SELECT id FROM debt_collect_requests WHERE code = ?`).bind(code).first<{ id: number }>())!;
  return c.json(await view(db, await loadRequest(db, row.id)), 201);
});

debtCollectRoutes.get("/debts/collect-requests", requirePerm("debt.view"), async (c) => {
  const cid = Number(c.req.query("customerId"));
  if (!cid) throw new AppError(422, "customer_required", "Thiếu customerId");
  const { results } = await c.env.DB.prepare(`SELECT id FROM debt_collect_requests WHERE customer_id = ? ORDER BY id DESC LIMIT 20`).bind(cid).all<{ id: number }>();
  const items = [];
  for (const r of results) items.push(await view(c.env.DB, await loadRequest(c.env.DB, r.id)));
  return c.json({ items });
});

/** Trạng thái chờ tiền về (giao diện hỏi lại định kỳ): pending → paid / expired / cancelled. */
debtCollectRoutes.get("/debts/collect-requests/:id", requirePerm("debt.view"), async (c) => c.json(await view(c.env.DB, await loadRequest(c.env.DB, Number(c.req.param("id"))))));

debtCollectRoutes.post("/debts/collect-requests/:id/cancel", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const r = await loadRequest(db, Number(c.req.param("id")));
  if (r.status !== "pending") throw conflict("not_pending", "Yêu cầu thu nợ không còn chờ tiền về");
  await db.batch([
    assertStmt(db, "debt.collect_cancel", `SELECT status = 'pending' FROM debt_collect_requests WHERE id = ?`, [r.id]),
    db.prepare(`UPDATE debt_collect_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending'`).bind(r.id),
    auditStmt(c, { action: "debt.collect_cancel", entity: "debt_collect_request", entityId: r.code, before: { status: "pending" }, after: { status: "cancelled" } }),
  ]);
  return c.json(await view(db, await loadRequest(db, r.id)));
});

/**
 * N7: khách chuyển thiếu — chấp nhận một chạm: ghi xoá nợ phần thiếu (kèm lý do) lên các hoá đơn của yêu cầu còn nợ, cũ nhất trước.
 * Phần thiếu ≤ debt.small_writeoff_vnd: ghi ngay; lớn hơn: chờ người có quyền debt.approve duyệt (như xoá nợ thường).
 */
debtCollectRoutes.post("/debts/collect-requests/:id/accept-shortfall", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const r = await loadRequest(db, Number(c.req.param("id")));
  if (r.status !== "paid") throw conflict("not_paid", "Yêu cầu chưa nhận được tiền");
  if ((r as any).shortfall_adjustment_id) throw conflict("already_done", "Phần thiếu đã được xử lý");
  const shortfall = r.amount - (r.paid_amount ?? 0);
  if (shortfall <= 0) throw new AppError(422, "no_shortfall", "Khách không chuyển thiếu");
  await assertPeriodOpen(db, new Date(), "xoá nợ phần thiếu");
  const docs = await collectTargets(db, r);
  const total = docs.reduce((s, d) => s + d.outstanding, 0);
  const amount = Math.min(shortfall, total);
  if (amount <= 0) throw new AppError(422, "nothing_outstanding", "Các hoá đơn của yêu cầu này không còn nợ");
  const small = await getSettingInt(db, "debt.small_writeoff_vnd", 50000);
  const pending = amount > small && !can(user.role, "debt.approve");
  const code = await nextCode(db, "DCN");
  const plan = planOldestFirst(docs, amount);
  const reason = `Chấp nhận thiếu ${r.code}: ${b.reason}`;
  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "debt.collect_shortfall", `SELECT status = 'paid' AND shortfall_adjustment_id IS NULL FROM debt_collect_requests WHERE id = ?`, [r.id]),
    db
      .prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at) VALUES (?, 'write_off', 'customer', ?, ?, ?, ?, ?, CASE WHEN ? = 'posted' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END)`)
      .bind(code, r.customer_id, amount, pending ? "pending_approval" : "posted", reason, user.id, pending ? "pending_approval" : "posted"),
    db.prepare(`UPDATE debt_collect_requests SET shortfall_adjustment_id = (SELECT id FROM debt_adjustments WHERE code = ?) WHERE id = ? AND shortfall_adjustment_id IS NULL`).bind(code, r.id),
  ];
  if (pending) {
    stmts.push(
      db
        .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('debt_adjustment.post','debt_adjustment', CAST((SELECT id FROM debt_adjustments WHERE code = ?) AS TEXT), ?, ?, ?)`)
        .bind(code, JSON.stringify({ code, type: "write_off", partnerType: "customer", partnerId: r.customer_id, amount, invoiceId: null, billId: null }), `Xoá nợ ${amount}đ do khách chuyển thiếu (${r.code})`, user.id),
      db.prepare(`UPDATE debt_adjustments SET approval_id = (SELECT MAX(id) FROM approvals WHERE type='debt_adjustment.post' AND ref_id = CAST(debt_adjustments.id AS TEXT)) WHERE code = ?`).bind(code),
    );
  } else stmts.push(...plan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { adjustmentCode: code })));
  stmts.push(auditStmt(c, { action: "debt.write_off", entity: "debt_adjustment", entityId: code, after: { collectRequest: r.code, amount, shortfall, pending }, reason }));
  await db.batch(stmts);
  const adj = await db.prepare(`SELECT * FROM debt_adjustments WHERE code = ?`).bind(code).first<any>();
  return c.json({ adjustment: camel(adj), status: adj.status, approvalId: adj.approval_id ?? null, amount }, 201);
});

/** Bảng kê cuối tháng của khách mẹ (tuỳ chọn tách theo chi nhánh): JSON để xem, hoặc ?format=pdf|xlsx. Cùng quyền với sao kê công nợ (debt.view). */
debtCollectRoutes.get("/debts/statements/customer/:id/monthly", requirePerm("debt.view"), async (c) => {
  const q = c.req.query();
  const cid = Number(c.req.param("id"));
  const period = q.period ?? vnDate().slice(0, 7);
  const st = await monthlyStatement(c.env.DB, cid, period, q.byBranch === "1" || q.byBranch === "true");
  const format = q.format ?? "json";
  if (format === "json") return c.json(st);
  await audit(c, { action: "debt.monthly_statement_export", entity: "customer", entityId: st.customer.code, after: { period, format, byBranch: st.byBranch, closing: st.closing } });
  const name = `bang-ke-${st.customer.code}-${period}`;
  if (format === "pdf") {
    const bytes = await renderMonthlyStatementPdf(c.env, st);
    return new Response(bytes as unknown as BodyInit, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}.pdf"` } });
  }
  if (format === "xlsx") return new Response(buildXlsx(monthlyStatementSheets(st)) as BodyInit, { headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="${name}.xlsx"` } });
  throw new AppError(422, "invalid_format", "format phải là json, pdf hoặc xlsx");
});
