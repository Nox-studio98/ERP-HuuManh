import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { audit, auditStmt } from "../lib/audit";
import { renderAgingPdf } from "../services/report-pdf";
import { nextCode, PREFIX } from "../lib/codes";
import { vnDate } from "../lib/time";
import { addDays, BILL_OUTSTANDING_SQL, customerCreditSql, customerInvoiceCredit, INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { assertPeriodOpen, periodOf } from "../services/period";
import { enqueueJobStmt, kickJobs } from "../services/outbox";
import { registerApprovalHandler } from "../services/approval-registry";
import { matchOnlineOrder } from "../services/online-payments";
import { linkBankToSepay, sepayCandidates } from "../services/sepay-ledger";
import { assertStmt } from "../services/guard";
import { getSettingInt } from "../services/settings";
import { guarded, parseBody } from "../services/http";
import { debtByBranch } from "./debt-collect";
import { statementEvents } from "../services/debt-statement";
import { IN_J, jarr } from "../lib/sql-in";
import { branchSummary, companySummary, summarySheet } from "../services/debt-summary";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import {
  allocStmt, camel, categoryId, createPayment, normDate, openDocs, parseAmount, parseCsv, partnerInfo, paymentResult,
  planExplicit, planOldestFirst, toCsv, voucherStmt, type PartnerType,
} from "../services/debt-ledger";

export const debtRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

const money = z.number().int().positive().max(10_000_000_000);
const allocItem = z.object({ invoiceId: z.number().int().positive().optional(), billId: z.number().int().positive().optional(), amount: money });
const partnerTypeEnum = z.enum(["customer", "supplier"]);
const lim = (c: Ctx) => Math.min(Math.max(Number(c.req.query("limit")) || 50, 1), 200);

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

async function agingBounds(db: D1Database): Promise<[number, number, number]> {
  const r = await db.prepare(`SELECT value FROM settings WHERE key='debt.aging_buckets'`).first<{ value: string }>();
  const n = (r?.value ?? "30,60,90").split(",").map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x > 0);
  return [n[0] ?? 30, n[1] ?? 60, n[2] ?? 90];
}
type Buckets = { current: number; d1_30: number; d31_60: number; d61_90: number; over90: number };
const emptyBuckets = (): Buckets => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 });
function bucketOf(overdueDays: number, b: [number, number, number]): keyof Buckets {
  if (overdueDays <= 0) return "current";
  if (overdueDays <= b[0]) return "d1_30";
  if (overdueDays <= b[1]) return "d31_60";
  if (overdueDays <= b[2]) return "d61_90";
  return "over90";
}

// ---------------------------------------------------------------- tổng hợp công nợ
interface DocRow { pid: number; id: number; code: string; issue_date: string; due_date: string; total: number; os: number }

async function allOpenDocs(db: D1Database, side: "receivable" | "payable"): Promise<DocRow[]> {
  const sql =
    side === "receivable"
      ? `SELECT i.customer_id pid, i.id, i.code, i.issue_date, i.due_date, i.total, ${INVOICE_OUTSTANDING_SQL} AS os
           FROM invoices i WHERE i.status='open' AND i.kind IN ('sale','replacement') AND i.customer_id IS NOT NULL ORDER BY i.due_date, i.id`
      : `SELECT b.supplier_id pid, b.id, b.code, b.issue_date, b.due_date, b.total, ${BILL_OUTSTANDING_SQL} AS os
           FROM supplier_bills b WHERE b.status='open' ORDER BY b.due_date, b.id`;
  return (await db.prepare(sql).all<DocRow>()).results.filter((r) => r.os > 0);
}

async function unappliedMap(db: D1Database, side: "receivable" | "payable") {
  const pt = side === "receivable" ? "customer" : "supplier";
  const m = new Map<number, number>();
  const pay = await db
    .prepare(
      `SELECT p.partner_id pid, SUM(p.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.payment_id = p.id), 0)) u
         FROM debt_payments p WHERE p.partner_type = ? AND p.direction = ? AND p.status = 'posted' GROUP BY p.partner_id`,
    )
    .bind(pt, side === "receivable" ? "in" : "out")
    .all<{ pid: number; u: number }>();
  for (const r of pay.results) m.set(r.pid, (m.get(r.pid) ?? 0) + r.u);
  if (side === "payable") {
    // dư có NCC từ trả hàng sau khi đã thanh toán (chế độ "trừ nợ lần sau")
    const adj = await db
      .prepare(
        `SELECT d.partner_id pid, SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0)) u
           FROM debt_adjustments d WHERE d.partner_type = 'supplier' AND d.type = 'return_credit' AND d.status = 'posted' GROUP BY d.partner_id`,
      )
      .all<{ pid: number; u: number }>();
    for (const r of adj.results) if (r.u > 0) m.set(r.pid, (m.get(r.pid) ?? 0) + r.u);
  }
  if (side === "receivable") {
    const adj = await db
      .prepare(
        `SELECT d.partner_id pid, SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0)) u
           FROM debt_adjustments d WHERE d.partner_type = 'customer' AND d.status = 'posted' AND d.type <> 'opening_balance' GROUP BY d.partner_id`,
      )
      .all<{ pid: number; u: number }>();
    for (const r of adj.results) m.set(r.pid, (m.get(r.pid) ?? 0) + r.u);
  }
  return m;
}

/** Số dư có khả dụng của khách (trả hàng sau thanh toán + số dư có đầu kỳ) theo khách: Σ(−còn nợ âm) + Σ(dư có đầu kỳ chưa gạch) − đã cấn − đã hoàn. */
async function creditMap(db: D1Database) {
  const m = new Map<number, number>();
  const neg = await db
    .prepare(
      `SELECT pid, SUM(-os) AS c FROM (SELECT i.customer_id AS pid, ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i
          WHERE i.status = 'open' AND i.kind IN ('sale','replacement') AND i.customer_id IS NOT NULL) WHERE os < 0 GROUP BY pid`,
    )
    .all<{ pid: number; c: number }>();
  for (const r of neg.results) m.set(r.pid, r.c);
  const openCr = await db
    .prepare(
      `SELECT d.partner_id pid, SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0)) c
         FROM debt_adjustments d WHERE d.partner_type = 'customer' AND d.type = 'opening_balance' AND d.status = 'posted' GROUP BY d.partner_id`,
    )
    .all<{ pid: number; c: number }>();
  for (const r of openCr.results) m.set(r.pid, (m.get(r.pid) ?? 0) + r.c);
  const used = await db
    .prepare(`SELECT partner_id pid, SUM(amount) c FROM debt_adjustments WHERE partner_type = 'customer' AND type = 'return_credit' AND status = 'posted' GROUP BY partner_id`)
    .all<{ pid: number; c: number }>();
  for (const r of used.results) m.set(r.pid, (m.get(r.pid) ?? 0) - r.c);
  const out = await db
    .prepare(`SELECT partner_id pid, SUM(amount) c FROM debt_payments WHERE partner_type = 'customer' AND direction = 'out' AND status = 'posted' GROUP BY partner_id`)
    .all<{ pid: number; c: number }>();
  for (const r of out.results) m.set(r.pid, (m.get(r.pid) ?? 0) - r.c);
  for (const [k, v] of m) if (v <= 0) m.delete(k);
  return m;
}

async function summarize(c: Ctx, side: "receivable" | "payable") {
  const db = c.env.DB;
  const today = vnDate();
  const bounds = await agingBounds(db);
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const overdueOnly = c.req.query("overdueOnly") === "1" || c.req.query("overdueOnly") === "true";
  const docs = await allOpenDocs(db, side);
  const un = await unappliedMap(db, side);
  const cr = side === "receivable" ? await creditMap(db) : new Map<number, number>();
  const partners = (
    await db
      .prepare(side === "receivable" ? `SELECT id, code, name, tax_code FROM customers` : `SELECT id, code, name, tax_code FROM suppliers`)
      .all<{ id: number; code: string; name: string; tax_code?: string | null }>()
  ).results;
  const qTax = q.replace(/\s/g, "");
  const items: any[] = [];
  const totals = { outstanding: 0, unapplied: 0, invoiceCredit: 0, credit: 0, balance: 0, overdueAmount: 0 };
  for (const p of partners) {
    // tìm theo tên, mã hoặc MST (MST bỏ khoảng trắng)
    if (q && !`${p.name} ${p.code}`.toLowerCase().includes(q) && !(qTax && (p.tax_code ?? "").replace(/\s/g, "").toLowerCase().includes(qTax))) continue;
    const mine = docs.filter((d) => d.pid === p.id);
    const unapplied = un.get(p.id) ?? 0;
    const invoiceCredit = cr.get(p.id) ?? 0;
    if (!mine.length && !unapplied && !invoiceCredit) continue;
    const buckets = emptyBuckets();
    let outstanding = 0, overdueAmount = 0, oldest = 0;
    for (const d of mine) {
      const od = daysBetween(d.due_date, today);
      outstanding += d.os;
      buckets[bucketOf(od, bounds)] += d.os;
      if (od > 0) { overdueAmount += d.os; oldest = Math.max(oldest, od); }
    }
    if (overdueOnly && overdueAmount <= 0) continue;
    // balance âm = "Khách dư có" (tiền đã trả trước chưa gạch + số dư có do trả hàng sau thanh toán); aging chỉ tính phần còn nợ dương
    const balance = outstanding - unapplied - invoiceCredit;
    const base: any = { outstanding, unapplied, invoiceCredit, credit: Math.max(0, -balance), balance, overdueAmount, oldestOverdueDays: oldest, buckets };
    totals.outstanding += outstanding; totals.unapplied += unapplied; totals.invoiceCredit += invoiceCredit; totals.balance += base.balance; totals.overdueAmount += overdueAmount;
    totals.credit += base.credit;
    if (side === "receivable") items.push({ customerId: p.id, customerCode: p.code, customerName: p.name, taxCode: p.tax_code ?? null, ...base });
    else
      items.push({
        supplierId: p.id, supplierCode: p.code, supplierName: p.name, ...base,
        bills: mine.map((d) => ({ id: d.id, code: d.code, issueDate: d.issue_date, dueDate: d.due_date, total: d.total, outstanding: d.os, overdueDays: Math.max(0, daysBetween(d.due_date, today)) })),
      });
  }
  items.sort((a, b) => b.balance - a.balance);
  return { items, nextCursor: null, totals };
}

debtRoutes.get("/debts/receivables", requirePerm("debt.view"), async (c) => c.json(await summarize(c, "receivable")));

/**
 * Tổng hợp phải thu theo công ty (MST / mã khách mẹ) hoặc theo từng cơ sở (chi nhánh). ?format=xlsx tải Excel của đúng góc nhìn đang xem.
 * Σ dòng cơ sở của một công ty (kể cả "Chưa gán cơ sở") = còn nợ hoá đơn của công ty đó.
 */
const summaryQuery = z.object({
  group: z.enum(["company", "branch"]).default("company"),
  q: z.string().trim().max(100).optional(),
  overdueOnly: z.enum(["0", "1", "true", "false"]).optional(),
  format: z.enum(["json", "xlsx"]).default("json"),
});
debtRoutes.get("/debts/summary", requirePerm("debt.view"), async (c) => {
  const p = summaryQuery.parse(c.req.query());
  const today = vnDate();
  const opts = { group: p.group, q: p.q || undefined, overdueOnly: p.overdueOnly === "1" || p.overdueOnly === "true" };
  const s = p.group === "branch" ? await branchSummary(c.env.DB, today, opts) : await companySummary(c.env.DB, today, opts);
  if (p.format === "json") return c.json(s);
  await audit(c, { action: "export.debt_summary", entity: "export", entityId: "debt_summary", after: { group: p.group, q: opts.q ?? null, overdueOnly: opts.overdueOnly, rows: s.items.length } });
  const name = `cong-no-${p.group === "branch" ? "theo-co-so" : "theo-cong-ty"}_${today}.xlsx`;
  return new Response(buildXlsx([summarySheet(s)]) as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
});
debtRoutes.get("/debts/payables", requirePerm("debt.view"), async (c) => c.json(await summarize(c, "payable")));

async function buildAging(c: Ctx) {
  const side = c.req.query("side") === "payable" ? "payable" : "receivable";
  const asOf = c.req.query("asOf") && /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("asOf")!) ? c.req.query("asOf")! : vnDate();
  const db = c.env.DB;
  const bounds = await agingBounds(db);
  const docs = await allOpenDocs(db, side);
  const names = new Map<number, string>(
    (await db.prepare(side === "receivable" ? `SELECT id, name FROM customers` : `SELECT id, name FROM suppliers`).all<{ id: number; name: string }>()).results.map((r) => [r.id, r.name]),
  );
  const totals = emptyBuckets();
  const items = docs
    .filter((d) => d.issue_date <= asOf)
    .map((d) => {
      const overdueDays = Math.max(0, daysBetween(d.due_date, asOf));
      const bucket = bucketOf(daysBetween(d.due_date, asOf), bounds);
      totals[bucket] += d.os;
      return { docType: side === "receivable" ? "invoice" : "bill", docId: d.id, docCode: d.code, partnerId: d.pid, partnerName: names.get(d.pid) ?? "", issueDate: d.issue_date, dueDate: d.due_date, total: d.total, outstanding: d.os, overdueDays, bucket };
    });
  return { side, asOf, items, nextCursor: null, totals, bounds };
}
debtRoutes.get("/debts/aging", requirePerm("debt.view"), async (c) => c.json(await buildAging(c)));
// C-28: PDF tuổi nợ — cùng quyền debt.view và cùng số liệu với màn xem
debtRoutes.get("/debts/aging.pdf", requirePerm("debt.view"), async (c) => {
  const a = await buildAging(c);
  const bytes = await renderAgingPdf(c.env, a);
  await audit(c, { action: "export.aging.pdf", entity: "export", entityId: "aging", after: { side: a.side, asOf: a.asOf } });
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="tuoi-no-${a.side === "payable" ? "phai-tra" : "phai-thu"}_${a.asOf}.pdf"`, "cache-control": "no-store" } });
});

// ---------------------------------------------------------------- hoá đơn mua (phải trả)
debtRoutes.get("/suppliers/:id/bills", requirePerm("debt.view"), async (c) => {
  const id = Number(c.req.param("id"));
  const cursor = Number(c.req.query("cursor")) || 0;
  const limit = lim(c);
  const rows = (
    await c.env.DB
      .prepare(
        `SELECT b.*, ${BILL_OUTSTANDING_SQL} AS outstanding FROM supplier_bills b
          WHERE b.supplier_id = ?1 AND (?2 = 0 OR b.id < ?2) ORDER BY b.id DESC LIMIT ?3`,
      )
      .bind(id, cursor, limit + 1)
      .all<any>()
  ).results;
  const items = rows.slice(0, limit).map(camel);
  return c.json({ items, nextCursor: rows.length > limit ? String(items[items.length - 1].id) : null });
});

debtRoutes.get("/bills/:id", requirePerm("debt.view"), async (c) => {
  const id = Number(c.req.param("id"));
  const db = c.env.DB;
  const b = await db
    .prepare(`SELECT b.*, s.name AS supplier_name, d.code AS stock_doc_code, ${BILL_OUTSTANDING_SQL} AS outstanding FROM supplier_bills b
                JOIN suppliers s ON s.id = b.supplier_id LEFT JOIN stock_docs d ON d.id = b.stock_doc_id WHERE b.id = ?`)
    .bind(id)
    .first<any>();
  if (!b) throw notFound("bill_not_found", "Không tìm thấy hoá đơn mua");
  const { results } = await db
    .prepare(
      `SELECT x.id, x.amount, x.payment_id, x.adjustment_id, x.created_at, COALESCE(p.status, d.status) AS source_status, COALESCE(p.code, d.code) AS source_code
         FROM debt_allocations x LEFT JOIN debt_payments p ON p.id = x.payment_id LEFT JOIN debt_adjustments d ON d.id = x.adjustment_id
        WHERE x.bill_id = ? ORDER BY x.id`,
    )
    .bind(id)
    .all<any>();
  return c.json({ ...camel(b), allocations: results.map(camel) });
});

debtRoutes.post("/bills/:id/finalize", requirePerm("debt.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const body = await parseBody(c, z.object({ supplierRef: z.string().trim().min(1).max(100), total: z.number().int().positive().optional(), vatAmount: z.number().int().min(0).max(10_000_000_000).optional(), reason: z.string().trim().max(300).optional() }));
  const db = c.env.DB;
  const b = await db.prepare(`SELECT * FROM supplier_bills WHERE id = ?`).bind(id).first<any>();
  if (!b) throw notFound("bill_not_found", "Không tìm thấy hoá đơn mua");
  if (!b.is_provisional) throw conflict("not_provisional", "Hoá đơn đã được chốt");
  if (b.status !== "open") throw conflict("bill_cancelled", "Hoá đơn đã huỷ");
  const newTotal = body.total ?? b.total;
  if (newTotal !== b.total && !body.reason) throw new AppError(422, "reason_required", "Chênh lệch giá khi chốt hoá đơn phải ghi lý do");
  const paid = await db.prepare(`SELECT COALESCE(SUM(x.amount),0) s FROM debt_allocations x LEFT JOIN debt_payments p ON p.id=x.payment_id LEFT JOIN debt_adjustments d ON d.id=x.adjustment_id
                                  WHERE x.bill_id = ? AND (p.status='posted' OR d.status='posted')`).bind(id).first<{ s: number }>();
  if (newTotal < (paid?.s ?? 0)) throw new AppError(422, "total_below_paid", "Tổng chốt nhỏ hơn số đã thanh toán");
  const newVat = body.vatAmount ?? b.vat_amount ?? 0; // B-07: VAT đầu vào, không vượt tổng hoá đơn
  if (newVat > newTotal) throw new AppError(422, "vat_exceeds_total", "VAT đầu vào không được lớn hơn tổng hoá đơn", { vatAmount: newVat, total: newTotal });
  // B-08: chốt hoá đơn mua đổi AP/VAT của kỳ phát hành → kỳ đã khoá thì không được chốt (và hôm nay cũng không được ghi vào kỳ khoá)
  await assertPeriodOpen(db, b.issue_date, "chốt hoá đơn mua");
  await assertPeriodOpen(db, new Date(), "chốt hoá đơn mua");
  // B-09 (EC-30): chênh lệch giá chốt phân bổ theo tỉ lệ thành tiền các dòng của phiếu nhập → giá vốn lô còn tồn + chênh lệch giá mua (đã bán)
  const diff = newTotal - b.total;
  const costStmts: D1PreparedStatement[] = [];
  const costDetail: unknown[] = [];
  if (diff !== 0 && b.stock_doc_id) {
    const lines = (
      await db
        .prepare(
          `SELECT l.id AS line_id, l.lot_id, COALESCE(l.amount, CAST(ROUND(l.unit_cost * l.qty_milli / 1000.0) AS INTEGER)) AS amt,
                  lo.unit_cost AS unit_cost, lo.qty_in_milli AS qty_in, lo.qty_on_hand_milli AS on_hand
             FROM stock_doc_lines l JOIN lots lo ON lo.id = l.lot_id WHERE l.doc_id = ? AND l.lot_id IS NOT NULL ORDER BY l.id`,
        )
        .bind(b.stock_doc_id)
        .all<{ line_id: number; lot_id: number; amt: number; unit_cost: number; qty_in: number; on_hand: number }>()
    ).results;
    const weight = lines.reduce((n, l) => n + Math.max(0, l.amt), 0);
    // K-KHO1: lô gốc của phiếu nhập + mọi lô con sinh ra do chuyển kho (theo chuỗi received_lot_id) + phần đang đi đường
    const famRows = (
      await db
        .prepare(
          `WITH RECURSIVE fam(root, lot) AS (
             SELECT l.lot_id, l.lot_id FROM stock_doc_lines l WHERE l.doc_id = ? AND l.lot_id IS NOT NULL
             UNION
             SELECT f.root, sl.received_lot_id FROM fam f
               JOIN stock_doc_lines sl ON sl.lot_id = f.lot AND sl.received_lot_id IS NOT NULL
               JOIN stock_docs d ON d.id = sl.doc_id AND d.type = 'transfer' AND d.status = 'posted'
           )
           SELECT f.root AS root, lo.id AS lot_id, lo.unit_cost AS unit_cost, lo.qty_on_hand_milli AS on_hand,
                  COALESCE((SELECT SUM(sl.qty_milli) FROM stock_doc_lines sl JOIN stock_docs d ON d.id = sl.doc_id
                             WHERE sl.lot_id = lo.id AND d.type = 'transfer' AND d.status = 'posted' AND d.transfer_status = 'in_transit'), 0) AS transit
             FROM fam f JOIN lots lo ON lo.id = f.lot ORDER BY lo.id`,
        )
        .bind(b.stock_doc_id)
        .all<{ root: number; lot_id: number; unit_cost: number; on_hand: number; transit: number }>()
    ).results;
    let left = diff;
    lines.forEach((l, i) => {
      const last = i === lines.length - 1;
      const share = last ? left : weight > 0 ? Number((BigInt(diff) * BigInt(Math.max(0, l.amt))) / BigInt(weight)) : 0; // cắt về 0, phần dư dồn dòng cuối
      left -= share;
      if (share === 0) return;
      // phần còn tồn ở mọi lô con (kể cả hàng đang đi đường) → đổi đơn giá lô; phần đã bán / hao hụt + làm tròn → chênh lệch giá mua vào giá vốn
      const fam = famRows.filter((f) => f.root === l.lot_id);
      const members = fam.some((f) => f.lot_id === l.lot_id) ? fam : [{ root: l.lot_id, lot_id: l.lot_id, unit_cost: l.unit_cost, on_hand: l.on_hand, transit: 0 }];
      type Part = { lotId: number; oldUnit: number; newUnit: number; reval: number; onHand: number };
      const parts: Part[] = members.map((m) => {
        const stock = m.on_hand + m.transit;
        let newUnit = m.unit_cost;
        let reval = 0;
        if (stock > 0 && l.qty_in > 0) {
          const onhandShare = Math.round((share * stock) / l.qty_in);
          newUnit = Math.max(0, m.unit_cost + Math.round((onhandShare * 1000) / stock));
          reval = Math.round(((newUnit - m.unit_cost) * stock) / 1000);
        }
        return { lotId: m.lot_id, oldUnit: m.unit_cost, newUnit, reval, onHand: m.on_hand };
      });
      const totalReval = parts.reduce((n, p) => n + p.reval, 0);
      for (const p of parts) {
        const isRoot = p.lotId === l.lot_id;
        const diffAmt = isRoot ? share - (totalReval - (parts.find((x) => x.lotId === l.lot_id)?.reval ?? 0)) : p.reval;
        const cogs = isRoot ? share - totalReval : 0;
        costDetail.push({ lotId: p.lotId, rootLotId: l.lot_id, share: diffAmt, reval: p.reval, cogs, oldUnitCost: p.oldUnit, newUnitCost: p.newUnit });
        costStmts.push(
          assertStmt(db, "bill.finalize.lot", `SELECT qty_on_hand_milli = ? AND unit_cost = ? FROM lots WHERE id = ?`, [p.onHand, p.oldUnit, p.lotId]),
          db.prepare(`UPDATE lots SET unit_cost = ? WHERE id = ?`).bind(p.newUnit, p.lotId),
          db
            .prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id) SELECT id, product_id, 0, ?, 'cost_adjust', 'supplier_bill', ?, ? FROM lots WHERE id = ?`)
            .bind(p.newUnit, id, c.get("user").id, p.lotId),
          db
            .prepare(`INSERT INTO purchase_cost_adjustments(bill_id, lot_id, diff_amount, onhand_amount, cogs_amount, old_unit_cost, new_unit_cost, reason, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
            .bind(id, p.lotId, diffAmt, p.reval, cogs, p.oldUnit, p.newUnit, body.reason ?? null, c.get("user").id),
        );
      }
    });
  }
  const r = await db.batch([
    assertStmt(db, "bill.finalize", `SELECT is_provisional = 1 AND status = 'open' FROM supplier_bills WHERE id = ?`, [id]),
    db.prepare(`UPDATE supplier_bills SET supplier_ref = ?, total = ?, vat_amount = ?, is_provisional = 0 WHERE id = ? AND is_provisional = 1`).bind(body.supplierRef, newTotal, newVat, id),
    ...costStmts,
    auditStmt(c, { action: "bill.finalize", entity: "supplier_bill", entityId: id, before: { total: b.total, vat: b.vat_amount ?? 0, supplierRef: b.supplier_ref, provisional: true }, after: { total: newTotal, vat: newVat, supplierRef: body.supplierRef, provisional: false, costAdjustments: costDetail }, reason: body.reason }),
  ]);
  if (!r[1].meta.changes) throw conflict("not_provisional", "Hoá đơn đã được chốt");
  return c.json(camel(await db.prepare(`SELECT * FROM supplier_bills WHERE id = ?`).bind(id).first()));
});

// ---------------------------------------------------------------- thu / chi công nợ
const paymentSchema = z.object({
  direction: z.enum(["in", "out"]),
  partnerType: partnerTypeEnum,
  partnerId: z.number().int().positive(),
  fundId: z.number().int().positive(),
  amount: money,
  method: z.enum(["cash", "transfer"]),
  ref: z.string().max(100).optional(),
  paidAt: z.string().max(40).optional(),
  note: z.string().max(300).optional(),
  allocations: z.array(allocItem).max(200).optional(),
  bankTxnId: z.number().int().positive().optional(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
});

debtRoutes.post("/debts/payments", requirePerm("debt.write"), async (c) => {
  const body = await parseBody(c, paymentSchema);
  return c.json(await createPayment(c, body), 201);
});

debtRoutes.post("/debts/payments/:id/allocate", requirePerm("debt.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const body = await parseBody(c, z.object({ allocations: z.array(allocItem).max(200).optional() }));
  const db = c.env.DB;
  const p = await db.prepare(`SELECT * FROM debt_payments WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound("payment_not_found", "Không tìm thấy phiếu thu/chi công nợ");
  if (p.status !== "posted") throw conflict("payment_reversed", p.status === "pending_approval" ? "Phiếu đang chờ duyệt, chưa gạch nợ được" : "Phiếu đã bị đảo / từ chối");
  if (p.direction === "out" && p.partner_type === "customer") throw conflict("refund_not_allocatable", "Phiếu hoàn tiền dư có cho khách không gạch vào hoá đơn");
  await assertPeriodOpen(db, p.paid_at, "gạch nợ");
  await assertPeriodOpen(db, new Date(), "gạch nợ");
  const cur = await paymentResult(db, id);
  if (cur.unapplied <= 0) throw conflict("nothing_to_allocate", "Phiếu đã gạch hết");
  const docs = await openDocs(db, p.partner_type, p.partner_id, true);
  const plan = body.allocations?.length ? planExplicit(docs, body.allocations, cur.unapplied) : planOldestFirst(docs.filter((d) => d.outstanding > 0), cur.unapplied);
  if (!plan.allocs.length) throw new AppError(422, "no_open_documents", "Không có hoá đơn còn nợ để gạch");
  const planned = plan.allocs.reduce((s, a) => s + a.amount, 0);
  await db.batch([
    // Chốt chặn (audit #5): phiếu còn 'posted' và số chưa gạch còn đủ — hai lần gạch đồng thời không vượt số tiền phiếu
    assertStmt(
      db,
      "debt.allocate",
      `SELECT status = 'posted' AND amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.payment_id = debt_payments.id), 0) >= ? FROM debt_payments WHERE id = ?`,
      [planned, id],
    ),
    ...plan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { paymentId: id })),
    auditStmt(c, { action: "debt.allocate", entity: "debt_payment", entityId: id, after: { allocations: plan.allocs.map((a) => ({ [a.doc.kind]: a.doc.id, amount: a.amount })) } }),
  ]);
  return c.json(await paymentResult(db, id));
});

debtRoutes.post("/debts/payments/:id/reverse", requirePerm("debt.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const body = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const db = c.env.DB;
  const user = c.get("user");
  const p = await db.prepare(`SELECT * FROM debt_payments WHERE id = ?`).bind(id).first<any>();
  if (!p) throw notFound("payment_not_found", "Không tìm thấy phiếu thu/chi công nợ");
  if (p.status !== "posted") throw conflict("already_reversed", "Phiếu đã được đảo");
  // Chốt chặn (audit #6): đảo đồng thời — chỉ một request qua; phiếu thu/chi gốc cũng chỉ được đảo một lần (unique reverses_id → 409)
  const stmts: D1PreparedStatement[] = [assertStmt(db, "debt.reverse", `SELECT status = 'posted' FROM debt_payments WHERE id = ?`, [id])];
  if (p.cash_voucher_id) {
    const v = await db.prepare(`SELECT * FROM cash_vouchers WHERE id = ?`).bind(p.cash_voucher_id).first<any>();
    if (v && v.status === "posted") {
      const dir = v.direction === "in" ? "out" : "in";
      const code = await nextCode(db, dir === "in" ? PREFIX.cashIn : PREFIX.cashOut);
      stmts.push(voucherStmt(db, { code, direction: dir, fundId: v.fund_id, categoryId: v.category_id, amount: v.amount, counterparty: v.counterparty, refType: "debt_payment", refId: id, note: `Đảo phiếu ${v.code}: ${body.reason}`, userId: user.id, reversesId: v.id }));
    }
  }
  stmts.push(
    db.prepare(`UPDATE debt_payments SET status='reversed' WHERE id = ? AND status='posted'`).bind(id),
    db.prepare(`UPDATE bank_transactions SET status='unmatched', matched_type=NULL, matched_id=NULL WHERE id = ?`).bind(p.bank_txn_id ?? 0),
    auditStmt(c, { action: "debt.payment_reverse", entity: "debt_payment", entityId: id, before: { status: "posted" }, after: { status: "reversed" }, reason: body.reason }),
  );
  await db.batch(stmts); // kỳ khoá → trigger period_locked → 423, toàn bộ rollback
  return c.json(await paymentResult(db, id));
});

debtRoutes.get("/debts/payments", requirePerm("debt.view"), async (c) => {
  const q = c.req.query();
  const conds: string[] = [];
  const params: unknown[] = [];
  if (q.partnerType === "customer" || q.partnerType === "supplier") { conds.push(`p.partner_type = ?`); params.push(q.partnerType); }
  if (q.partnerId) { conds.push(`p.partner_id = ?`); params.push(Number(q.partnerId)); }
  if (q.direction === "in" || q.direction === "out") { conds.push(`p.direction = ?`); params.push(q.direction); }
  if (q.status === "posted" || q.status === "reversed" || q.status === "pending_approval" || q.status === "rejected") { conds.push(`p.status = ?`); params.push(q.status); }
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) { conds.push(`substr(datetime(substr(p.paid_at,1,19), '+7 hours'),1,10) >= ?`); params.push(q.from); }
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) { conds.push(`substr(datetime(substr(p.paid_at,1,19), '+7 hours'),1,10) <= ?`); params.push(q.to); }
  if (q.cursor) { conds.push(`p.id < ?`); params.push(Number(q.cursor)); }
  const limit = lim(c);
  const rows = (await c.env.DB.prepare(
    `SELECT p.*, CASE p.partner_type WHEN 'customer' THEN (SELECT name FROM customers WHERE id = p.partner_id) ELSE (SELECT name FROM suppliers WHERE id = p.partner_id) END AS partner_name
     FROM debt_payments p ${conds.length ? "WHERE " + conds.join(" AND ") : ""} ORDER BY p.id DESC LIMIT ?`,
  ).bind(...params, limit + 1).all<any>()).results;
  const items = rows.slice(0, limit).map(camel);
  return c.json({ items, nextCursor: rows.length > limit ? String(items[items.length - 1].id) : null });
});

// ---------------------------------------------------------------- điều chỉnh: chiết khấu, xoá nợ, cấn trừ
const adjSchema = z.object({
  type: z.enum(["discount", "write_off", "offset", "return_credit"]),
  partnerType: partnerTypeEnum,
  partnerId: z.number().int().positive(),
  amount: money,
  reason: z.string().trim().min(3).max(300),
  invoiceId: z.number().int().positive().optional(),
  billId: z.number().int().positive().optional(),
});

async function adjDocs(db: D1Database, partnerType: PartnerType, partnerId: number, invoiceId?: number, billId?: number) {
  const docs = (await openDocs(db, partnerType, partnerId)).filter((d) => d.outstanding > 0);
  if (invoiceId != null || billId != null) {
    const t = docs.find((d) => (invoiceId != null ? d.kind === "invoice" && d.id === invoiceId : d.kind === "bill" && d.id === billId));
    if (!t) throw new AppError(422, "allocation_invalid", "Hoá đơn không thuộc đối tác này hoặc đã hết nợ");
    return [t];
  }
  return docs;
}

debtRoutes.post("/debts/adjustments", requirePerm("debt.write"), async (c) => {
  const body = await parseBody(c, adjSchema);
  const db = c.env.DB;
  const user = c.get("user");
  const partner = await partnerInfo(db, body.partnerType, body.partnerId);
  // B-08: điều chỉnh công nợ không tạo phiếu quỹ nên trigger khoá sổ không chặn → kiểm ở đây (bút toán ghi vào kỳ hiện tại)
  await assertPeriodOpen(db, new Date(), "điều chỉnh công nợ");

  if (body.type === "return_credit") {
    // A-01: cấn số dư có của khách (do trả hàng sau thanh toán) vào hoá đơn còn nợ khác của chính khách
    if (body.partnerType !== "customer") throw new AppError(422, "validation_error", "Chỉ cấn số dư có cho khách hàng");
    const credit = await customerInvoiceCredit(db, body.partnerId);
    if (body.amount > credit) throw new AppError(422, "credit_exceeds_balance", `Số cấn vượt số dư có của khách (${credit}đ)`, { credit });
    const docs = await adjDocs(db, "customer", body.partnerId, body.invoiceId, undefined);
    const total = docs.reduce((s, d) => s + d.outstanding, 0);
    if (body.amount > total) throw new AppError(422, "adjustment_exceeds_outstanding", `Số cấn vượt số còn nợ của hoá đơn (${total}đ)`, { outstanding: total });
    const plan = planOldestFirst(docs, body.amount);
    const code = await nextCode(db, "DCN");
    const q = customerCreditSql(body.partnerId);
    await db.batch([
      assertStmt(db, "debt.credit_apply", `SELECT ${q.sql} >= ?`, [...q.binds, body.amount]),
      db.prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at) VALUES (?, 'return_credit', 'customer', ?, ?, 'posted', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`).bind(code, body.partnerId, body.amount, body.reason, user.id),
      ...plan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { adjustmentCode: code })),
      auditStmt(c, { action: "debt.return_credit", entity: "debt_adjustment", entityId: code, after: { partnerId: body.partnerId, amount: body.amount, allocations: plan.allocs.map((a) => ({ invoice: a.doc.id, amount: a.amount })) }, reason: body.reason }),
    ]);
    const adj = await db.prepare(`SELECT * FROM debt_adjustments WHERE code = ?`).bind(code).first<any>();
    return c.json({ adjustment: camel(adj), status: adj.status, approvalId: null }, 201);
  }

  if (body.type === "offset") {
    // M5-09: cấn trừ khách ↔ NCC cùng đối tác
    let customerId: number, supplierId: number;
    if (body.partnerType === "customer") {
      if (!partner.linked_supplier_id) throw new AppError(422, "no_linked_supplier", "Khách hàng chưa liên kết nhà cung cấp để cấn trừ");
      customerId = body.partnerId; supplierId = partner.linked_supplier_id;
    } else {
      const cu = await db.prepare(`SELECT id FROM customers WHERE linked_supplier_id = ?`).bind(body.partnerId).first<{ id: number }>();
      if (!cu) throw new AppError(422, "no_linked_customer", "Nhà cung cấp chưa liên kết khách hàng để cấn trừ");
      customerId = cu.id; supplierId = body.partnerId;
    }
    const cDocs = await openDocs(db, "customer", customerId);
    const sDocs = await openDocs(db, "supplier", supplierId);
    const cOut = cDocs.reduce((s, d) => s + d.outstanding, 0);
    const sOut = sDocs.reduce((s, d) => s + d.outstanding, 0);
    if (body.amount > Math.min(cOut, sOut)) throw new AppError(422, "offset_exceeds_outstanding", `Số cấn trừ vượt công nợ của một bên (phải thu ${cOut}đ, phải trả ${sOut}đ)`, { receivable: cOut, payable: sOut });
    const cPlan = planOldestFirst(cDocs, body.amount);
    const sPlan = planOldestFirst(sDocs, body.amount);
    const cCode = await nextCode(db, "DCN");
    const sCode = await nextCode(db, "DCN");
    const ins = (code: string, pt: PartnerType, pid: number) =>
      db.prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at) VALUES (?, 'offset', ?, ?, ?, 'posted', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`).bind(code, pt, pid, body.amount, body.reason, user.id);
    await db.batch([
      ins(cCode, "customer", customerId),
      ins(sCode, "supplier", supplierId),
      ...cPlan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { adjustmentCode: cCode })),
      ...sPlan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { adjustmentCode: sCode })),
      auditStmt(c, { action: "debt.offset", entity: "debt_adjustment", entityId: cCode, after: { customerId, supplierId, amount: body.amount, supplierAdjustment: sCode }, reason: body.reason }),
    ]);
    const { results } = await db.prepare(`SELECT * FROM debt_adjustments WHERE code IN (?, ?) ORDER BY id`).bind(cCode, sCode).all<any>();
    return c.json({ adjustments: results.map(camel), status: "posted" }, 201);
  }

  // discount / write_off
  const docs = await adjDocs(db, body.partnerType, body.partnerId, body.invoiceId, body.billId);
  const total = docs.reduce((s, d) => s + d.outstanding, 0);
  if (body.amount > total) throw new AppError(422, "adjustment_exceeds_outstanding", `Số điều chỉnh vượt số còn nợ (${total}đ)`, { outstanding: total });
  const threshold = await getSettingInt(db, "approval.writeoff_vnd", 0);
  const needApproval = body.amount > threshold && !can(user.role, "debt.approve");
  const code = await nextCode(db, "DCN");
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at) VALUES (?,?,?,?,?,?,?,?, CASE WHEN ? = 'posted' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END)`)
      .bind(code, body.type, body.partnerType, body.partnerId, body.amount, needApproval ? "pending_approval" : "posted", body.reason, user.id, needApproval ? "pending_approval" : "posted"),
  ];
  if (needApproval) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by)
           VALUES ('debt_adjustment.post','debt_adjustment', CAST((SELECT id FROM debt_adjustments WHERE code = ?) AS TEXT), ?, ?, ?)`,
        )
        .bind(code, JSON.stringify({ code, type: body.type, partnerType: body.partnerType, partnerId: body.partnerId, amount: body.amount, invoiceId: body.invoiceId ?? null, billId: body.billId ?? null }), `${body.type === "write_off" ? "Xoá nợ" : "Chiết khấu"} ${body.amount}đ ${partner.name}: ${body.reason}`, user.id),
      db.prepare(`UPDATE debt_adjustments SET approval_id = (SELECT MAX(id) FROM approvals WHERE type='debt_adjustment.post' AND ref_id = CAST(debt_adjustments.id AS TEXT)) WHERE code = ?`).bind(code),
    );
  } else {
    const plan = planOldestFirst(docs, body.amount);
    stmts.push(...plan.allocs.map((a) => allocStmt(db, a.doc, a.amount, { adjustmentCode: code })));
  }
  stmts.push(auditStmt(c, { action: `debt.${body.type}`, entity: "debt_adjustment", entityId: code, after: { amount: body.amount, partnerType: body.partnerType, partnerId: body.partnerId, pending: needApproval }, reason: body.reason }));
  await db.batch(stmts);
  const adj = await db.prepare(`SELECT * FROM debt_adjustments WHERE code = ?`).bind(code).first<any>();
  return c.json({ adjustment: camel(adj), status: adj.status, approvalId: adj.approval_id ?? null }, 201);
});

/**
 * Chiết khấu / xoá nợ cho NHIỀU hoá đơn của một đối tác trong MỘT batch (thay vòng lặp POST /debts/adjustments
 * ở "Chiết khấu thanh toán sớm" của NCC). Mỗi dòng một chứng từ DCN gắn đúng hoá đơn, luật như bản đơn lẻ
 * (không vượt số còn nợ; vượt ngưỡng approval.writeoff_vnd mà không có debt.approve → chờ duyệt). Mỗi hoá đơn một
 * assertStmt "còn nợ ≥ số điều chỉnh" ở đầu batch; một dòng lỗi → không ghi gì.
 */
const bulkAdjSchema = z.object({
  type: z.enum(["discount", "write_off"]),
  partnerType: partnerTypeEnum,
  partnerId: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
  items: z.array(z.object({ invoiceId: z.number().int().positive().optional(), billId: z.number().int().positive().optional(), amount: money }).refine((x) => (x.invoiceId != null) !== (x.billId != null), "Mỗi dòng gắn đúng một hoá đơn")).min(1).max(100),
});

debtRoutes.post("/debts/adjustments/bulk", requirePerm("debt.write"), async (c) => {
  const body = await parseBody(c, bulkAdjSchema);
  const db = c.env.DB;
  const user = c.get("user");
  const partner = await partnerInfo(db, body.partnerType, body.partnerId);
  await assertPeriodOpen(db, new Date(), "điều chỉnh công nợ");
  const keys = body.items.map((x) => (x.invoiceId != null ? `i${x.invoiceId}` : `b${x.billId}`));
  if (new Set(keys).size !== keys.length) throw new AppError(422, "validation_error", "Hoá đơn bị lặp");
  const threshold = await getSettingInt(db, "approval.writeoff_vnd", 0);
  const guards: D1PreparedStatement[] = [];
  const stmts: D1PreparedStatement[] = [];
  const codes: string[] = [];
  for (const [n, x] of body.items.entries()) {
    const [doc] = await adjDocs(db, body.partnerType, body.partnerId, x.invoiceId, x.billId);
    if (x.amount > doc.outstanding) throw new AppError(422, "adjustment_exceeds_outstanding", `Số điều chỉnh vượt số còn nợ của ${doc.code} (${doc.outstanding}đ)`, { line: n + 1, outstanding: doc.outstanding });
    guards.push(doc.kind === "bill"
      ? assertStmt(db, "debt.adjust_bulk", `SELECT ${BILL_OUTSTANDING_SQL} >= ? FROM supplier_bills b WHERE b.id = ?`, [x.amount, doc.id])
      : assertStmt(db, "debt.adjust_bulk", `SELECT ${INVOICE_OUTSTANDING_SQL} >= ? FROM invoices i WHERE i.id = ?`, [x.amount, doc.id]));
    const needApproval = x.amount > threshold && !can(user.role, "debt.approve");
    const code = await nextCode(db, "DCN");
    codes.push(code);
    stmts.push(
      db
        .prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason, created_by, posted_at) VALUES (?,?,?,?,?,?,?,?, CASE WHEN ? = 'posted' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END)`)
        .bind(code, body.type, body.partnerType, body.partnerId, x.amount, needApproval ? "pending_approval" : "posted", body.reason, user.id, needApproval ? "pending_approval" : "posted"),
    );
    if (needApproval) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by)
             VALUES ('debt_adjustment.post','debt_adjustment', CAST((SELECT id FROM debt_adjustments WHERE code = ?) AS TEXT), ?, ?, ?)`,
          )
          .bind(code, JSON.stringify({ code, type: body.type, partnerType: body.partnerType, partnerId: body.partnerId, amount: x.amount, invoiceId: x.invoiceId ?? null, billId: x.billId ?? null }), `${body.type === "write_off" ? "Xoá nợ" : "Chiết khấu"} ${x.amount}đ ${partner.name}: ${body.reason}`, user.id),
        db.prepare(`UPDATE debt_adjustments SET approval_id = (SELECT MAX(id) FROM approvals WHERE type='debt_adjustment.post' AND ref_id = CAST(debt_adjustments.id AS TEXT)) WHERE code = ?`).bind(code),
      );
    } else {
      stmts.push(allocStmt(db, doc, x.amount, { adjustmentCode: code }));
    }
    stmts.push(auditStmt(c, { action: `debt.${body.type}`, entity: "debt_adjustment", entityId: code, after: { amount: x.amount, partnerType: body.partnerType, partnerId: body.partnerId, pending: needApproval, invoiceId: x.invoiceId ?? null, billId: x.billId ?? null, bulk: body.items.length }, reason: body.reason }));
  }
  await db.batch([...guards, ...stmts]);
  const { results } = await db.prepare(`SELECT * FROM debt_adjustments WHERE code ${IN_J} ORDER BY id`).bind(jarr(codes)).all<any>();
  return c.json({ adjustments: results.map(camel), posted: results.filter((a) => a.status === "posted").length, pending: results.filter((a) => a.status === "pending_approval").length }, 201);
});

registerApprovalHandler("debt_adjustment.post", {
  perm: "debt.approve",
  async onApprove(c, a) {
    const db = c.env.DB;
    const adjId = Number(a.ref_id);
    const adj = await db.prepare(`SELECT * FROM debt_adjustments WHERE id = ?`).bind(adjId).first<any>();
    if (!adj) throw notFound("adjustment_not_found", "Không tìm thấy điều chỉnh");
    if (adj.status !== "pending_approval") throw conflict("not_pending", "Điều chỉnh không còn chờ duyệt");
    await assertPeriodOpen(db, new Date(), "điều chỉnh công nợ");
    let payload: any = {};
    try { payload = a.payload_json ? JSON.parse(a.payload_json) : {}; } catch { /* bỏ qua */ }
    const docs = await adjDocs(db, adj.partner_type, adj.partner_id, payload.invoiceId ?? undefined, payload.billId ?? undefined);
    const plan = planOldestFirst(docs, adj.amount);
    if (plan.leftover > 0) throw conflict("outstanding_changed", "Số còn nợ đã thay đổi, nhỏ hơn số điều chỉnh — hãy từ chối và lập lại");
    return [
      assertStmt(db, "debt.adj_approve", `SELECT status = 'pending_approval' FROM debt_adjustments WHERE id = ?`, [adjId]),
      db.prepare(`UPDATE debt_adjustments SET status='posted', posted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status='pending_approval'`).bind(adjId),
      ...plan.allocs.map((x) => allocStmt(db, x.doc, x.amount, { adjustmentId: adjId })),
      auditStmt(c, { action: "debt.adjustment_approved", entity: "debt_adjustment", entityId: adjId, before: { status: "pending_approval" }, after: { status: "posted" } }),
    ];
  },
  async onReject(c, a) {
    const db = c.env.DB;
    return [
      db.prepare(`UPDATE debt_adjustments SET status='rejected' WHERE id = ? AND status='pending_approval'`).bind(Number(a.ref_id)),
      auditStmt(c, { action: "debt.adjustment_rejected", entity: "debt_adjustment", entityId: a.ref_id ?? "" }),
    ];
  },
});

debtRoutes.get("/debts/adjustments", requirePerm("debt.view"), async (c) => {
  const status = c.req.query("status");
  const { results } = await c.env.DB
    .prepare(`SELECT * FROM debt_adjustments ${status ? "WHERE status = ?" : ""} ORDER BY id DESC LIMIT 200`)
    .bind(...(status ? [status] : []))
    .all<any>();
  return c.json({ items: results.map(camel), nextCursor: null });
});

// ---------------------------------------------------------------- số dư đầu kỳ
async function readOpeningRows(c: Ctx): Promise<any[]> {
  const ct = c.req.header("content-type") ?? "";
  if (ct.includes("json")) {
    const raw: any = await c.req.json().catch(() => null);
    const arr = Array.isArray(raw) ? raw : raw?.items;
    if (!Array.isArray(arr)) throw new AppError(422, "validation_error", "Cần mảng [{partnerType, partnerCode, amount, dueDate}]");
    return arr;
  }
  const rows = parseCsv(await c.req.text());
  const head = rows.shift()?.map((h) => h.toLowerCase().replace(/[^a-z]/g, "")) ?? [];
  const idx = (n: string) => head.indexOf(n);
  return rows.map((r) => ({ partnerType: r[idx("partnertype")], partnerCode: r[idx("partnercode")], amount: parseAmount(r[idx("amount")] ?? ""), dueDate: r[idx("duedate")] }));
}

const openingRow = z.object({ partnerType: partnerTypeEnum, partnerCode: z.string().trim().min(1), amount: money, dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

debtRoutes.post("/debts/opening-balances", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  if (await db.prepare(`SELECT 1 FROM opening_balances_lock`).first()) throw new AppError(423, "opening_locked", "Số dư đầu kỳ đã khoá, không nhập thêm được");
  const raw = await readOpeningRows(c);
  if (!raw.length || raw.length > 500) throw new AppError(422, "validation_error", "Cần từ 1 đến 500 dòng số dư đầu kỳ");
  const rows = raw.map((r) => openingRow.parse(r));
  const stmts: D1PreparedStatement[] = [];
  const errors: { row: number; message: string }[] = [];
  const today = vnDate();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const issue = r.issueDate ?? today;
    if (r.partnerType === "customer") {
      const cu = await db.prepare(`SELECT id, name FROM customers WHERE code = ?`).bind(r.partnerCode).first<{ id: number; name: string }>();
      if (!cu) { errors.push({ row: i + 1, message: `Không tìm thấy khách ${r.partnerCode}` }); continue; }
      stmts.push(
        db
          .prepare(`INSERT INTO invoices(code, kind, customer_id, issue_date, due_date, subtotal, total, einvoice_status, note, buyer_name, created_by, is_opening) VALUES (?, 'sale', ?, ?, ?, ?, ?, 'not_required', 'Số dư đầu kỳ', ?, ?, 1)`)
          .bind(await nextCode(db, "HDB"), cu.id, issue, r.dueDate, r.amount, r.amount, cu.name, user.id),
      );
    } else {
      const su = await db.prepare(`SELECT id FROM suppliers WHERE code = ?`).bind(r.partnerCode).first<{ id: number }>();
      if (!su) { errors.push({ row: i + 1, message: `Không tìm thấy NCC ${r.partnerCode}` }); continue; }
      stmts.push(
        db
          .prepare(`INSERT INTO supplier_bills(code, supplier_id, issue_date, due_date, total, note, created_by, is_opening) VALUES (?,?,?,?,?, 'Số dư đầu kỳ', ?, 1)`)
          .bind(await nextCode(db, "CNP"), su.id, issue, r.dueDate, r.amount, user.id),
      );
    }
  }
  if (errors.length) throw new AppError(422, "opening_invalid", "Có dòng không hợp lệ, chưa ghi gì", errors);
  stmts.push(auditStmt(c, { action: "debt.opening_import", entity: "debt", after: { rows: rows.length, total: rows.reduce((s, r) => s + r.amount, 0) } }));
  // Chặn đua với /lock: chèn có điều kiện thông qua kiểm tra lại trước batch
  if (await db.prepare(`SELECT 1 FROM opening_balances_lock`).first()) throw new AppError(423, "opening_locked", "Số dư đầu kỳ đã khoá, không nhập thêm được");
  await db.batch(stmts);
  return c.json({ created: rows.length, total: rows.reduce((s, r) => s + r.amount, 0) }, 201);
});

debtRoutes.post("/debts/opening-balances/lock", requirePerm("debt.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  if (await db.prepare(`SELECT 1 FROM opening_balances_lock`).first()) throw conflict("already_locked", "Số dư đầu kỳ đã khoá");
  await db.batch([
    db.prepare(`INSERT INTO opening_balances_lock(id, locked_at, locked_by) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)`).bind(user.id),
    auditStmt(c, { action: "debt.opening_lock", entity: "debt", after: { locked: true } }),
  ]);
  return c.json({ locked: true });
});

debtRoutes.get("/debts/opening-balances/status", requirePerm("debt.view"), async (c) => {
  const r = await c.env.DB.prepare(`SELECT locked_at, locked_by FROM opening_balances_lock`).first<any>();
  return c.json({ locked: !!r, lockedAt: r?.locked_at ?? null, lockedBy: r?.locked_by ?? null });
});

// ---------------------------------------------------------------- sao kê
debtRoutes.get("/debts/statements/:partnerType/:partnerId", requirePerm("debt.view"), async (c) => {
  const pt = partnerTypeEnum.parse(c.req.param("partnerType"));
  const pid = Number(c.req.param("partnerId"));
  const db = c.env.DB;
  const partner = await partnerInfo(db, pt, pid);
  const from = c.req.query("from") && /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("from")!) ? c.req.query("from")! : "0000-01-01";
  const to = c.req.query("to") && /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("to")!) ? c.req.query("to")! : "9999-12-31";

  const ev = await statementEvents(db, pt, pid);

  let opening = 0;
  let bal = 0;
  const lines: any[] = [];
  for (const e of ev) {
    if (e.date > to) continue;
    if (e.date < from) { opening += e.debit - e.credit; bal = opening; continue; }
    bal += e.debit - e.credit;
    lines.push({ date: e.date, docType: e.docType, docCode: e.docCode, debit: e.debit, credit: e.credit, balance: bal });
  }
  const closing = lines.length ? lines[lines.length - 1].balance : opening;
  if (c.req.query("format") === "csv") {
    const csv = toCsv([
      ["Sao kê công nợ", partner.name, partner.code, `${from} → ${to}`],
      ["Ngày", "Loại chứng từ", "Số chứng từ", "Phát sinh tăng", "Phát sinh giảm", "Số dư"],
      ["", "Số dư đầu kỳ", "", "", "", opening],
      ...lines.map((l) => [l.date, l.docType, l.docCode, l.debit, l.credit, l.balance]),
      ["", "Số dư cuối kỳ", "", "", "", closing],
    ]);
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sao-ke-${partner.code}.csv"`, "cache-control": "no-store" } });
  }
  if (pt === "customer" && c.req.query("groupBy") === "branch") {
    // N5: mỗi dòng ghi chi nhánh (hoá đơn: chi nhánh giao; phiếu thu: chi nhánh của từng hoá đơn được gạch) + dư nợ từng chi nhánh
    const invBranch = new Map<string, { addressId: number | null; code: string | null }>();
    const ir = (await db.prepare(`SELECT i.code AS icode, COALESCE(i.address_id, o.address_id) AS aid, a.code AS acode FROM invoices i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN customer_addresses a ON a.id = COALESCE(i.address_id, o.address_id) WHERE i.customer_id = ?`).bind(pid).all<any>()).results;
    for (const r of ir) invBranch.set(r.icode, { addressId: r.aid ?? null, code: r.acode ?? null });
    const payBranches = new Map<string, { addressId: number | null; code: string | null; amount: number }[]>();
    const pr = (await db.prepare(`SELECT p.code AS pcode, COALESCE(i.address_id, o.address_id) AS aid, a.code AS acode, SUM(x.amount) AS amt FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id JOIN invoices i ON i.id = x.invoice_id LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN customer_addresses a ON a.id = COALESCE(i.address_id, o.address_id) WHERE p.partner_type = 'customer' AND p.partner_id = ? AND p.status = 'posted' GROUP BY p.code, aid`).bind(pid).all<any>()).results;
    for (const r of pr) payBranches.set(r.pcode, [...(payBranches.get(r.pcode) ?? []), { addressId: r.aid ?? null, code: r.acode ?? null, amount: r.amt }]);
    const withBranch = lines.map((l) => ({ ...l, branch: l.docType === "invoice" || l.docType === "invoice_adjustment" || l.docType === "opening_balance_receivable" ? invBranch.get(l.docCode) ?? null : undefined, branches: payBranches.get(l.docCode) }));
    return c.json({ partnerType: pt, partnerId: pid, partnerName: partner.name, from, to, opening, lines: withBranch, closing, byBranch: await debtByBranch(db, pid) });
  }
  return c.json({ partnerType: pt, partnerId: pid, partnerName: partner.name, from, to, opening, lines, closing });
});

// ---------------------------------------------------------------- nhắc nợ
debtRoutes.get("/debts/reminders", requirePerm("debt.view"), async (c) => {
  const db = c.env.DB;
  const days = Number(c.req.query("days")) || (await getSettingInt(db, "remind.days_before_due", 3));
  const today = vnDate();
  const limitDate = addDays(today, days);
  const docs = (await allOpenDocs(db, "receivable")).filter((d) => d.due_date <= limitDate);
  const byCust = new Map<number, DocRow[]>();
  for (const d of docs) byCust.set(d.pid, [...(byCust.get(d.pid) ?? []), d]);
  const items: any[] = [];
  for (const [cid, ds] of byCust) {
    const cu = await db.prepare(`SELECT id, code, name, phone FROM customers WHERE id = ?`).bind(cid).first<any>();
    const overdue = ds.filter((d) => d.due_date < today);
    items.push({
      customerId: cid, customerCode: cu?.code, customerName: cu?.name,
      total: ds.reduce((s, d) => s + d.os, 0),
      overdueAmount: overdue.reduce((s, d) => s + d.os, 0),
      invoices: ds.map((d) => ({ id: d.id, code: d.code, dueDate: d.due_date, outstanding: d.os, overdueDays: Math.max(0, daysBetween(d.due_date, today)) })),
    });
  }
  items.sort((a, b) => b.overdueAmount - a.overdueAmount);
  return c.json({ days, items, nextCursor: null });
});

debtRoutes.post("/debts/reminders/send", requirePerm("debt.write"), async (c) => {
  const body = await parseBody(c, z.object({ customerIds: z.array(z.number().int().positive()).min(1).max(200) }));
  const db = c.env.DB;
  const stmts: D1PreparedStatement[] = [];
  for (const id of body.customerIds) {
    if (!(await db.prepare(`SELECT 1 FROM customers WHERE id = ?`).bind(id).first())) throw new AppError(422, "partner_not_found", `Không tìm thấy khách ${id}`);
    stmts.push(enqueueJobStmt(db, "debt.remind", "customer", id, { customerId: id, at: vnDate() }));
  }
  stmts.push(auditStmt(c, { action: "debt.remind", entity: "customer", after: { customerIds: body.customerIds } }));
  await db.batch(stmts);
  for (const id of body.customerIds) await kickJobs(c.env, "customer", id);
  return c.json({ queued: body.customerIds.length });
});

// ---------------------------------------------------------------- giao dịch ngân hàng (EC-24)
const bankRow = (r: any) => camel(r);

/** Mã phải đứng riêng: không dính chữ/số ngay trước, và không có chữ số ngay sau (KH-0001 không khớp trong KH-00012). */
export function containsCode(text: string, code: string) {
  const t = text.toUpperCase();
  const k = code.toUpperCase();
  if (!k) return false;
  for (let i = t.indexOf(k); i >= 0; i = t.indexOf(k, i + 1)) {
    const before = i === 0 ? "" : t[i - 1];
    const after = t[i + k.length] ?? "";
    if (!/[A-Z0-9]/.test(before) && !/[0-9]/.test(after)) return true;
  }
  return false;
}

async function autoMatch(c: Ctx, txn: { id: number; fund_id: number; amount: number; description: string; bank_ref: string }): Promise<boolean> {
  const db = c.env.DB;
  if (txn.amount <= 0 || !txn.description) return false;
  if (await matchOnlineOrder(c, txn)) return true; // Đợt 3: nội dung chứa mã đơn online DH... + đúng số tiền intent pending
  const inv = {
    results: (
      await db
        .prepare(`SELECT id, customer_id, code FROM invoices WHERE customer_id IS NOT NULL AND status='open' AND instr(upper(?1), upper(code)) > 0`)
        .bind(txn.description)
        .all<{ id: number; customer_id: number; code: string }>()
    ).results.filter((r) => containsCode(txn.description, r.code)),
  };
  let customerId: number | null = null;
  let allocations: { invoiceId: number; amount: number }[] | undefined;
  const custs = new Set(inv.results.map((r) => r.customer_id));
  if (custs.size === 1) {
    customerId = [...custs][0];
    const docs = await openDocs(db, "customer", customerId);
    let left = txn.amount;
    allocations = [];
    for (const r of inv.results) {
      const d = docs.find((x) => x.id === r.id);
      if (!d || left <= 0) continue;
      const a = Math.min(left, d.outstanding);
      allocations.push({ invoiceId: d.id, amount: a });
      left -= a;
    }
    if (left > 0) {
      // phần còn lại gạch cũ nhất trước (các hoá đơn khác)
      const rest = planOldestFirst(docs.map((d) => ({ ...d, outstanding: d.outstanding - (allocations!.find((x) => x.invoiceId === d.id)?.amount ?? 0) })), left);
      for (const a of rest.allocs) allocations.push({ invoiceId: a.doc.id, amount: a.amount });
    }
  } else if (custs.size === 0) {
    const cu = (
      await db
        .prepare(`SELECT id, code FROM customers WHERE code != '' AND instr(upper(?1), upper(code)) > 0`)
        .bind(txn.description)
        .all<{ id: number; code: string }>()
    ).results.filter((r) => containsCode(txn.description, r.code));
    if (cu.length === 1) customerId = cu[0].id;
  }
  if (customerId == null) return false;
  try {
    await createPayment(c, { direction: "in", partnerType: "customer", partnerId: customerId, fundId: txn.fund_id, amount: txn.amount, method: "transfer", ref: txn.bank_ref, allocations: allocations?.length ? allocations : undefined, bankTxnId: txn.id });
    return true;
  } catch {
    return false; // kỳ khoá / thiếu khoản mục → giữ unmatched để xử lý tay
  }
}

debtRoutes.post("/bank-transactions/import", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  let fundId: number;
  let csv: string;
  if ((c.req.header("content-type") ?? "").includes("json")) {
    const b = await parseBody(c, z.object({ fundId: z.number().int().positive(), csv: z.string().min(1).max(900_000) }));
    fundId = b.fundId; csv = b.csv;
  } else {
    fundId = Number(c.req.query("fundId"));
    csv = await c.req.text();
  }
  const fund = await db.prepare(`SELECT id FROM funds WHERE id = ? AND active = 1`).bind(fundId).first();
  if (!fund) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
  const rows = parseCsv(csv);
  const head = (rows.shift() ?? []).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const col = (names: string[]) => head.findIndex((h) => names.includes(h));
  const iDate = col(["date", "ngay"]), iAmt = col(["amount", "sotien"]), iDesc = col(["description", "noidung", "desc"]), iRef = col(["ref", "reference", "sogd", "magd"]);
  if (iDate < 0 || iAmt < 0) throw new AppError(422, "csv_invalid", "CSV cần các cột date, amount, description, ref");
  if (rows.length > 1000) throw new AppError(422, "csv_too_large", "Tối đa 1000 dòng mỗi lần nhập");
  let imported = 0, duplicates = 0, matched = 0, invalid = 0, sepayLinked = 0;
  const out: any[] = [];
  for (const r of rows) {
    const date = normDate(r[iDate] ?? "");
    const amount = parseAmount(r[iAmt] ?? "");
    if (!date || amount == null || amount === 0) { invalid++; continue; }
    const desc = iDesc >= 0 ? r[iDesc] ?? "" : "";
    const ref = (iRef >= 0 ? r[iRef] : "") || `${date}|${amount}|${desc}`;
    const ins = await db
      .prepare(`INSERT OR IGNORE INTO bank_transactions(fund_id, txn_date, amount, description, bank_ref, imported_by) VALUES (?,?,?,?,?,?)`)
      .bind(fundId, date, amount, desc, ref, user.id)
      .run();
    if (!ins.meta.changes) { duplicates++; continue; }
    imported++;
    const id = ins.meta.last_row_id as number;
    // Đã ghi vào quỹ qua SePay → chỉ đánh dấu liên kết (không tạo phiếu thu / thanh toán lần hai); nhiều ứng viên → để người xử lý chọn
    const cands = await sepayCandidates(db, { fund_id: fundId, amount, txn_date: date, bank_ref: ref });
    let ok = false;
    let sepayEventId: number | null = null;
    if (cands.length === 1) {
      try { await linkBankToSepay(c, id, cands[0], "auto"); ok = true; sepayEventId = cands[0]; sepayLinked++; } catch { /* vừa được gắn ở nơi khác: để unmatched */ }
    } else if (cands.length === 0) ok = await autoMatch(c, { id, fund_id: fundId, amount, description: desc, bank_ref: ref });
    if (ok) matched++;
    out.push({ id, date, amount, description: desc, ref, status: ok ? "matched" : "unmatched", sepayEventId, ...(cands.length > 1 ? { sepayCandidates: cands } : {}) });
  }
  await auditStmt(c, { action: "bank.import", entity: "fund", entityId: fundId, after: { imported, duplicates, matched, invalid, sepayLinked } }).run();
  return c.json({ imported, duplicates, matched, unmatched: imported - matched, invalid, sepayLinked, items: out }, 201);
});

// C-22: sao kê ngân hàng thuộc M6 (tài chính) — thủ kho (chỉ có debt.view, M6 = "Không") không xem
debtRoutes.get("/bank-transactions", requirePerm("debt.view", "finance.view"), async (c) => {
  const q = c.req.query();
  const conds: string[] = [];
  const params: unknown[] = [];
  if (q.status) { conds.push(`status = ?`); params.push(q.status); }
  if (q.fundId) { conds.push(`fund_id = ?`); params.push(Number(q.fundId)); }
  if (q.cursor) { conds.push(`id < ?`); params.push(Number(q.cursor)); }
  const limit = lim(c);
  const rows = (await c.env.DB.prepare(`SELECT * FROM bank_transactions ${conds.length ? "WHERE " + conds.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`).bind(...params, limit + 1).all<any>()).results;
  const items = rows.slice(0, limit).map(bankRow);
  return c.json({ items, nextCursor: rows.length > limit ? String(items[items.length - 1].id) : null });
});

/** Giao dịch SePay đã ghi vào quỹ mà dòng sao kê này có thể trùng (để liên kết thay vì tạo phiếu thu mới). */
debtRoutes.get("/bank-transactions/:id/sepay-candidates", requirePerm("debt.view", "finance.view"), async (c) => {
  const db = c.env.DB;
  const t = await db.prepare(`SELECT * FROM bank_transactions WHERE id = ?`).bind(Number(c.req.param("id"))).first<any>();
  if (!t) throw notFound("bank_txn_not_found", "Không tìm thấy giao dịch ngân hàng");
  const ids = t.status === "unmatched" ? await sepayCandidates(db, { fund_id: t.fund_id, amount: t.amount, txn_date: t.txn_date, bank_ref: t.bank_ref }) : [];
  if (!ids.length) return c.json({ items: [] });
  const { results } = await db.prepare(`SELECT id, txn_at, code, reference_code, amount, status FROM sepay_events WHERE id ${IN_J} ORDER BY id`).bind(jarr(ids)).all<any>();
  return c.json({ items: results.map(camel) });
});

debtRoutes.post("/bank-transactions/:id/match", requirePerm("debt.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const body = await parseBody(
    c,
    z.union([
      z.object({ ignore: z.literal(true), reason: z.string().trim().min(3).max(300) }),
      z.object({ sepayEventId: z.number().int().positive() }),
      z.object({ partnerType: partnerTypeEnum, partnerId: z.number().int().positive(), allocations: z.array(allocItem).max(200).optional() }),
    ]),
  );
  const db = c.env.DB;
  const t = await db.prepare(`SELECT * FROM bank_transactions WHERE id = ?`).bind(id).first<any>();
  if (!t) throw notFound("bank_txn_not_found", "Không tìm thấy giao dịch ngân hàng");
  if (t.status !== "unmatched") throw conflict("not_unmatched", "Giao dịch đã được xử lý");
  if ("ignore" in body) {
    await db.batch([
      assertStmt(db, "bank.ignore", `SELECT status = 'unmatched' FROM bank_transactions WHERE id = ?`, [id]),
      db.prepare(`UPDATE bank_transactions SET status='ignored' WHERE id = ? AND status='unmatched'`).bind(id),
      auditStmt(c, { action: "bank.ignore", entity: "bank_transaction", entityId: id, reason: body.reason }),
    ]);
    return c.json(bankRow(await db.prepare(`SELECT * FROM bank_transactions WHERE id = ?`).bind(id).first()));
  }
  // Tiền đã vào quỹ qua SePay: chọn đúng giao dịch SePay để liên kết; không cho tạo phiếu thu lần hai
  const cands = await sepayCandidates(db, { fund_id: t.fund_id, amount: t.amount, txn_date: t.txn_date, bank_ref: t.bank_ref });
  if ("sepayEventId" in body) {
    if (!cands.includes(body.sepayEventId)) throw new AppError(422, "sepay_event_invalid", "Giao dịch SePay này không khớp dòng sao kê (khác số tiền/ngày/quỹ hoặc đã gắn dòng khác)", { candidates: cands });
    await linkBankToSepay(c, id, body.sepayEventId, "manual");
    return c.json({ bankTransaction: bankRow(await db.prepare(`SELECT * FROM bank_transactions WHERE id = ?`).bind(id).first()) });
  }
  if (cands.length) throw conflict("already_recorded_by_sepay", "Khoản tiền này đã được SePay ghi vào quỹ — hãy liên kết với giao dịch SePay thay vì tạo phiếu thu mới", { candidates: cands });
  const direction = t.amount > 0 ? "in" : "out";
  if ((direction === "in") !== (body.partnerType === "customer")) throw new AppError(422, "direction_mismatch", "Tiền vào ứng với khách hàng, tiền ra ứng với nhà cung cấp");
  const res = await createPayment(c, { direction, partnerType: body.partnerType, partnerId: body.partnerId, fundId: t.fund_id, amount: Math.abs(t.amount), method: "transfer", ref: t.bank_ref, allocations: body.allocations, bankTxnId: id });
  return c.json({ ...res, bankTransaction: bankRow(await db.prepare(`SELECT * FROM bank_transactions WHERE id = ?`).bind(id).first()) });
});

// ---------------------------------------------------------------- đối soát COD / sàn (M6-03)
const settlementSchema = z.object({
  source: z.string().trim().min(1).max(40),
  externalRef: z.string().trim().min(1).max(100),
  fundId: z.number().int().positive(),
  periodFrom: z.string().optional(),
  periodTo: z.string().optional(),
  diffReason: z.string().trim().max(300).optional(),
  lines: z
    .array(
      z.object({
        orderId: z.number().int().positive().optional(),
        externalOrderId: z.string().max(100).optional(),
        expectedAmount: z.number().int().min(0).max(10_000_000_000),
        receivedAmount: z.number().int().min(0).max(10_000_000_000),
        feeAmount: z.number().int().min(0).max(10_000_000_000).default(0),
        note: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(500),
});

debtRoutes.get("/settlements", requirePerm("finance.write"), async (c) => {
  const limit = lim(c);
  const cursor = Number(c.req.query("cursor")) || 0;
  const rows = (await c.env.DB.prepare(`SELECT * FROM settlements WHERE (?1 = 0 OR id < ?1) ORDER BY id DESC LIMIT ?2`).bind(cursor, limit + 1).all<any>()).results;
  const items = rows.slice(0, limit).map(camel);
  return c.json({ items, nextCursor: rows.length > limit ? String(items[items.length - 1].id) : null });
});

debtRoutes.get("/settlements/:id", requirePerm("finance.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const s = await c.env.DB.prepare(`SELECT * FROM settlements WHERE id = ?`).bind(id).first<any>();
  if (!s) throw notFound("settlement_not_found", "Không tìm thấy đợt đối soát");
  const { results } = await c.env.DB.prepare(`SELECT * FROM settlement_lines WHERE settlement_id = ? ORDER BY id`).bind(id).all<any>();
  return c.json({ ...camel(s), lines: results.map(camel) });
});

debtRoutes.post("/settlements", requirePerm("finance.write"), async (c) => {
  const body = await parseBody(c, settlementSchema);
  const db = c.env.DB;
  const user = c.get("user");
  if (!(await db.prepare(`SELECT 1 FROM funds WHERE id = ? AND active = 1`).bind(body.fundId).first())) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
  if (!(await isRealFund(db, body.fundId))) throw new AppError(422, "fund_is_clearing", "Quỹ nhận tiền đối soát phải là quỹ thật (tiền mặt/ngân hàng/ví), không phải quỹ chờ đối soát");
  for (const l of body.lines) if (l.orderId == null && !l.externalOrderId) throw new AppError(422, "validation_error", "Mỗi dòng cần orderId hoặc externalOrderId");
  const expected = body.lines.reduce((s, l) => s + l.expectedAmount, 0);
  const received = body.lines.reduce((s, l) => s + l.receivedAmount, 0);
  const fee = body.lines.reduce((s, l) => s + l.feeAmount, 0);
  // received = tiền thực nhận; kỳ vọng thực nhận = expected − fee. diff > 0: nhận dư, < 0: nhận thiếu.
  const diff = received - (expected - fee);
  if (diff !== 0 && !body.diffReason) throw new AppError(422, "diff_reason_required", `Chênh lệch ${diff}đ, bắt buộc ghi lý do chênh lệch`, { diff });
  const code = await nextCode(db, "DS");
  await guarded(
    () =>
      db.batch([
        db
          .prepare(`INSERT INTO settlements(code, source, external_ref, period_from, period_to, fund_id, expected_amount, received_amount, fee_amount, diff_amount, diff_reason, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(code, body.source, body.externalRef, body.periodFrom ?? null, body.periodTo ?? null, body.fundId, expected, received, fee, diff, body.diffReason ?? null, user.id),
        ...body.lines.map((l) =>
          db
            .prepare(`INSERT INTO settlement_lines(settlement_id, order_id, external_order_id, expected_amount, received_amount, fee_amount, note) VALUES ((SELECT id FROM settlements WHERE code = ?),?,?,?,?,?,?)`)
            .bind(code, l.orderId ?? null, l.externalOrderId ?? null, l.expectedAmount, l.receivedAmount, l.feeAmount, l.note ?? null),
        ),
        auditStmt(c, { action: "settlement.create", entity: "settlement", entityId: code, after: { source: body.source, expected, received, fee, diff }, reason: body.diffReason }),
      ]),
    "Đợt đối soát này đã tồn tại (trùng nguồn và mã tham chiếu), hoặc có đơn đã nằm trong đợt đối soát khác",
  );
  const s = await db.prepare(`SELECT * FROM settlements WHERE code = ?`).bind(code).first<any>();
  return c.json(camel(s), 201);
});

debtRoutes.post("/settlements/:id/confirm", requirePerm("finance.write"), async (c) => {
  const id = Number(c.req.param("id"));
  const db = c.env.DB;
  const user = c.get("user");
  const s = await db.prepare(`SELECT * FROM settlements WHERE id = ?`).bind(id).first<any>();
  if (!s) throw notFound("settlement_not_found", "Không tìm thấy đợt đối soát");
  if (s.status !== "draft") throw conflict("already_confirmed", "Đợt đối soát đã xác nhận");
  if (!(await isRealFund(db, s.fund_id))) throw new AppError(422, "fund_is_clearing", "Quỹ nhận tiền đối soát phải là quỹ thật (tiền mặt/ngân hàng/ví), không phải quỹ chờ đối soát");
  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "settlement.confirm", `SELECT status = 'draft' FROM settlements WHERE id = ?`, [id]),
    db.prepare(`UPDATE settlements SET status='confirmed' WHERE id = ? AND status='draft'`).bind(id),
  ];
  const note = `Đối soát ${s.source} ${s.code}${s.external_ref ? " / " + s.external_ref : ""}`;
  const mk = async (direction: "in" | "out", fundId: number, amount: number, cat: string, label: string) => {
    if (amount <= 0) return;
    const catId = await categoryId(db, [cat], direction);
    const code = await nextCode(db, direction === "in" ? PREFIX.cashIn : PREFIX.cashOut);
    stmts.push(voucherStmt(db, { code, direction, fundId, categoryId: catId, amount, counterparty: s.source, refType: "settlement", refId: id, note: `${label}: ${note}`, userId: user.id }));
  };
  // Hạch toán (A-03/B-05, B-13): `received` là tiền THỰC NHẬN (đã trừ phí) về quỹ thật.
  //   quỹ thật  : +received (chuyển nội bộ DOI_SOAT)
  //   quỹ chờ   : −received (chuyển DOI_SOAT_RA) − phí (chi phí PHI_DOI_SOAT) − thiếu (CHENH_LECH_DOI_SOAT) + thừa (THU_CHENH_LECH_DOI_SOAT)
  // Tổng ra khỏi quỹ chờ = expected nên quỹ chờ về 0; phí và chênh lệch là chi phí/thu khác của P&L và không bao giờ chạm quỹ thật.
  const clearing = new Map<number, number>();
  const rows = (
    await db
      .prepare(
        `SELECT p.fund_id AS fundId, SUM(p.amount) AS amt
           FROM payments p JOIN funds f ON f.id = p.fund_id
          WHERE p.status = 'confirmed' AND f.type IN ('cod_clearing','marketplace_clearing')
            AND p.order_id IN (SELECT order_id FROM settlement_lines WHERE settlement_id = ? AND order_id IS NOT NULL)
          GROUP BY p.fund_id HAVING SUM(p.amount) > 0`,
      )
      .bind(id)
      .all<{ fundId: number; amt: number }>()
  ).results;
  for (const r of rows) clearing.set(r.fundId, (clearing.get(r.fundId) ?? 0) + r.amt);
  // dòng chỉ có mã đơn sàn (không map đơn nội bộ): không có payment để truy → rút phần expected khỏi quỹ chờ mặc định của nguồn
  const ext = await db.prepare(`SELECT COALESCE(SUM(expected_amount),0) AS s FROM settlement_lines WHERE settlement_id = ? AND order_id IS NULL`).bind(id).first<{ s: number }>();
  const defaultClearing = await db
    .prepare(`SELECT id FROM funds WHERE active = 1 AND type IN ('cod_clearing','marketplace_clearing') ORDER BY (type = ?) DESC, id LIMIT 1`)
    .bind(s.source === "cod" ? "cod_clearing" : "marketplace_clearing")
    .first<{ id: number }>();
  if (!defaultClearing && (!clearing.size || ext!.s > 0)) throw new AppError(422, "no_clearing_fund", "Chưa có quỹ chờ đối soát để ghi phí/chênh lệch của đợt này");
  if (ext!.s > 0) clearing.set(defaultClearing!.id, (clearing.get(defaultClearing!.id) ?? 0) + ext!.s);
  if (!clearing.size) clearing.set(defaultClearing!.id, 0);

  const fee = s.fee_amount as number;
  const diff = s.diff_amount as number;
  let feeLeft = fee, shortLeft = diff < 0 ? -diff : 0;
  const entries = [...clearing.entries()];
  await mk("in", s.fund_id, s.received_amount, "DOI_SOAT", "Tiền đối soát về quỹ");
  for (const [i, [fundId, cap]] of entries.entries()) {
    let left = cap + (i === 0 && diff > 0 ? diff : 0);
    const last = i === entries.length - 1;
    const f = last ? feeLeft : Math.min(feeLeft, left);
    left -= f; feeLeft -= f;
    const sh = last ? shortLeft : Math.min(shortLeft, Math.max(0, left));
    left -= sh; shortLeft -= sh;
    if (i === 0 && diff > 0) await mk("in", fundId, diff, "THU_CHENH_LECH_DOI_SOAT", "Chênh lệch đối soát (thừa)");
    await mk("out", fundId, Math.max(0, left), "DOI_SOAT_RA", "Chuyển khỏi quỹ chờ đối soát");
    await mk("out", fundId, f, "PHI_DOI_SOAT", "Phí sàn/vận chuyển thu hộ");
    await mk("out", fundId, sh, "CHENH_LECH_DOI_SOAT", "Chênh lệch đối soát (thiếu)");
  }
  stmts.push(auditStmt(c, { action: "settlement.confirm", entity: "settlement", entityId: id, before: { status: "draft" }, after: { status: "confirmed", received: s.received_amount, fee: s.fee_amount, diff } }));
  await db.batch(stmts);
  const { results } = await db.prepare(`SELECT * FROM cash_vouchers WHERE ref_type='settlement' AND ref_id = ? ORDER BY id`).bind(id).all<any>();
  return c.json({ ...camel(await db.prepare(`SELECT * FROM settlements WHERE id = ?`).bind(id).first()), vouchers: results.map(camel) });
});

async function isRealFund(db: D1Database, fundId: number) {
  const f = await db.prepare(`SELECT type FROM funds WHERE id = ?`).bind(fundId).first<{ type: string }>();
  return !!f && ["cash", "bank", "ewallet"].includes(f.type);
}

