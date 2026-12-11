import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { nextCode, PREFIX } from "../lib/codes";
import { vnDate } from "../lib/time";
import { addDays, BILL_OUTSTANDING_SQL, supplierDebtStatus } from "../services/debt";
import { assertPeriodOpen } from "../services/period";
import { assertStmt } from "../services/guard";
import { getSettingInt } from "../services/settings";
import { addVnRange, guarded, likeOf, pageParams, parseBody } from "../services/http";
import { calcFromDoc, findDuplicateRef, getVatMode, loadDocCosts, normRef, priceWarnings, supplierCredits } from "../services/purchase-post";
import { unitCostOf } from "../services/purchase-calc";
import { docShape, loadDoc, loadLines } from "./inventory";
import { fmtDate, fmtVnd } from "../services/pdf";
import { renderReportPdf, type PdfBlock } from "../services/report-pdf";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Màn "Nhập hàng" (nhóm Mua hàng): danh sách phiếu nhập kèm NCC / số HĐ / còn nợ, chi tiết (hàng, chi phí, thanh toán, trả hàng),
 * thông tin phụ của phiếu nháp (giảm giá, ngày HĐ, chi phí, trả NCC ngay), xem trước giá vốn, sao chép phiếu, sửa thông tin phiếu đã ghi sổ,
 * đối soát khoản thủ kho đã trả tiền mặt, danh mục loại chi phí nhập hàng. Phần ghi sổ nằm ở services/purchase-post.ts (gọi từ inventory.ts).
 */
export const purchaseReceiptRoutes = new Hono<AppBindings>();

const idOf = (c: any, name = "id") => {
  const n = Number(c.req.param(name));
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải dạng YYYY-MM-DD");

// ---------------------------------------------------------------- danh sách
purchaseReceiptRoutes.get("/purchase-receipts", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const q = c.req.query();
  const { limit, cursor } = pageParams(c);
  const where = [`d.type = 'receipt'`];
  const binds: unknown[] = [];
  if (q.status) (where.push("d.status = ?"), binds.push(q.status));
  if (q.supplierId) (where.push("d.supplier_id = ?"), binds.push(Number(q.supplierId)));
  if (q.createdBy) (where.push("d.created_by = ?"), binds.push(Number(q.createdBy)));
  if (q.q?.trim()) {
    where.push(
      `(d.code LIKE ?1 ESCAPE '\\' OR d.supplier_ref LIKE ?1 ESCAPE '\\' OR s.name LIKE ?1 ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM stock_doc_lines l JOIN products p ON p.id = l.product_id WHERE l.doc_id = d.id AND (p.name LIKE ?1 ESCAPE '\\' OR p.sku LIKE ?1 ESCAPE '\\')))`.replaceAll("?1", "?"),
    );
    const l = likeOf(q.q);
    binds.push(l, l, l, l, l);
  }
  addVnRange(q, "d.created_at", where, binds);
  if (q.hasDebt === "1") where.push(`b.id IS NOT NULL AND b.status = 'open' AND ${BILL_OUTSTANDING_SQL} > 0`);
  if (q.provisional === "1") where.push(`b.is_provisional = 1 AND b.status = 'open'`);
  if (q.vat === "1") where.push(`b.vat_amount > 0`);
  if (cursor) (where.push("d.id < ?"), binds.push(cursor));
  const sql = `SELECT d.*, u.full_name AS created_by_name, s.name AS supplier_name, s.code AS supplier_code,
                      b.id AS bill_id, b.code AS bill_code, b.status AS bill_status, b.is_provisional, b.due_date, b.total AS bill_total, b.vat_amount AS bill_vat,
                      ${BILL_OUTSTANDING_SQL} AS outstanding,
                      (SELECT COALESCE(SUM(l.amount), 0) FROM stock_doc_lines l WHERE l.doc_id = d.id) AS gross,
                      (SELECT COALESCE(SUM(l.discount), 0) FROM stock_doc_lines l WHERE l.doc_id = d.id) AS line_discount,
                      (SELECT COUNT(*) FROM stock_doc_lines l WHERE l.doc_id = d.id) AS line_count
                 FROM stock_docs d LEFT JOIN users u ON u.id = d.created_by LEFT JOIN suppliers s ON s.id = d.supplier_id LEFT JOIN supplier_bills b ON b.stock_doc_id = d.id
                WHERE ${where.join(" AND ")} ORDER BY d.id DESC LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...binds, limit + 1).all<any>();
  const debtView = can(role, "debt.view");
  const costView = can(role, "prices.view_cost");
  const alertDays = await getSettingInt(db, "purchase.provisional_alert_days", 7);
  const today = vnDate();
  const items = results.slice(0, limit).map((r) => {
    const billOpen = r.bill_id && r.bill_status === "open";
    const paid = billOpen ? r.bill_total - r.outstanding : 0;
    const provisionalDays = r.is_provisional && billOpen ? Math.round((Date.parse(today) - Date.parse(r.posted_at ?? r.created_at)) / 86400_000) : 0;
    return {
      ...docShape(r),
      supplierName: r.supplier_name ?? null, supplierCode: r.supplier_code ?? null, lineCount: r.line_count,
      billId: r.bill_id ?? null, billCode: r.bill_code ?? null, isProvisional: !!r.is_provisional && !!billOpen,
      provisionalOverdue: provisionalDays > alertDays, dueDate: r.due_date ?? null,
      ...(costView ? { gross: r.gross, lineDiscount: r.line_discount, vatAmount: r.bill_vat ?? 0 } : {}),
      ...(debtView && r.bill_id ? { payable: billOpen ? r.bill_total : 0, paid, outstanding: billOpen ? Math.max(r.outstanding, 0) : 0 } : {}),
    };
  });
  // KPI toàn bộ (không theo trang): đếm phiếu theo bộ lọc thời gian, còn nợ, tạm tính
  const kpiWhere = [`d.type = 'receipt'`, `d.status = 'posted'`];
  const kb: unknown[] = [];
  addVnRange(q, "d.created_at", kpiWhere, kb);
  if (q.supplierId) (kpiWhere.push("d.supplier_id = ?"), kb.push(Number(q.supplierId)));
  const kpi = await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(d.total_amount),0) AS value,
              COALESCE(SUM(CASE WHEN b.status='open' THEN MAX(${BILL_OUTSTANDING_SQL},0) ELSE 0 END),0) AS debt,
              SUM(CASE WHEN b.is_provisional = 1 AND b.status='open' THEN 1 ELSE 0 END) AS provisional,
              SUM(CASE WHEN d.pay_recon_status = 'pending' THEN 1 ELSE 0 END) AS recon_pending
         FROM stock_docs d LEFT JOIN supplier_bills b ON b.stock_doc_id = d.id WHERE ${kpiWhere.join(" AND ")}`,
    )
    .bind(...kb)
    .first<any>();
  return c.json({
    items,
    nextCursor: results.length > limit ? results[limit - 1].id : null,
    kpi: { count: kpi?.n ?? 0, value: kpi?.value ?? 0, ...(debtView ? { debt: kpi?.debt ?? 0 } : {}), provisional: kpi?.provisional ?? 0, reconPending: kpi?.recon_pending ?? 0 },
  });
});

// ---------------------------------------------------------------- chi tiết
purchaseReceiptRoutes.get("/purchase-receipts/:id", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const id = idOf(c);
  const d = await loadDoc(db, id);
  if (d.type !== "receipt") throw notFound("not_found", "Không phải phiếu nhập hàng");
  const costView = can(role, "prices.view_cost");
  const debtView = can(role, "debt.view");
  const lines = (await loadLines(db, id, role)).map((l) => ({ ...l, factorMilli: 1000 }));
  // hệ số quy đổi của đơn vị trên dòng (1 thùng = 10 kg → 10000): để màn sửa phiếu hiện đúng số lượng/đơn giá theo đơn vị của dòng
  const nonBase = lines.filter((l) => l.unit);
  if (nonBase.length) {
    const ids = [...new Set(nonBase.map((l) => l.productId))];
    const { results: fu } = await db.prepare(`SELECT product_id, unit, factor_milli FROM product_units WHERE product_id ${IN_J}`).bind(jarr(ids)).all<any>();
    for (const l of lines) l.factorMilli = fu.find((u) => u.product_id === l.productId && u.unit === l.unit)?.factor_milli ?? 1000;
  }
  const costs = await loadDocCosts(db, id);
  const bill = await db
    .prepare(`SELECT b.*, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.stock_doc_id = ?`)
    .bind(id)
    .first<any>();
  const supplier = d.supplier_id ? await db.prepare(`SELECT id, code, name, phone, active FROM suppliers WHERE id = ?`).bind(d.supplier_id).first<any>() : null;
  let payments: any[] = [];
  if (bill && debtView) {
    payments = (
      await db
        .prepare(
          `SELECT x.amount, p.code, p.method, p.paid_at AS paidAt, p.status, 'payment' AS kind FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id WHERE x.bill_id = ?
           UNION ALL
           SELECT x.amount, a.code, a.type AS method, a.created_at AS paidAt, a.status, 'adjustment' AS kind FROM debt_allocations x JOIN debt_adjustments a ON a.id = x.adjustment_id WHERE x.bill_id = ?
           ORDER BY paidAt`,
        )
        .bind(bill.id, bill.id)
        .all<any>()
    ).results;
  }
  const returns = (
    await db
      .prepare(`SELECT id, code, status, total, settle_mode AS settleMode, created_at AS createdAt FROM purchase_returns WHERE receipt_doc_id = ? ORDER BY id`)
      .bind(id)
      .all<any>()
  ).results;
  const out: any = {
    ...docShape(d), supplier, lines, returns,
    costs: costs.map((x) => ({ id: x.id, typeId: x.type_id, typeName: x.type_name, amount: x.amount, payer: x.payer, method: x.method, fundId: x.fund_id, voucherId: x.voucher_id, note: x.note })),
  };
  if (bill) {
    out.bill = {
      id: bill.id, code: bill.code, status: bill.status, supplierRef: bill.supplier_ref, isProvisional: !!bill.is_provisional, issueDate: bill.issue_date, dueDate: bill.due_date,
      invoiceDate: bill.invoice_date, ...(costView ? { vatAmount: bill.vat_amount, discountAmount: bill.discount_amount, costAmount: bill.cost_amount } : {}),
      ...(debtView ? { total: bill.total, outstanding: Math.max(bill.os, 0), paid: bill.total - bill.os } : {}),
    };
    if (debtView) out.payments = payments;
  }
  if (d.status === "draft" || d.status === "pending_approval") out.preview = await buildPreview(c.env.DB, d, role);
  return c.json(out);
});

// ---------------------------------------------------------------- thông tin phụ của phiếu nháp
const costRow = z.object({
  typeId: z.number().int().positive(),
  amount: z.number().int().positive().max(10_000_000_000),
  payer: z.enum(["supplier", "third_party"]).optional(),
  method: z.enum(["value", "weight", "equal"]).optional(),
  fundId: z.number().int().positive().nullish(),
  note: z.string().trim().max(200).nullish(),
});
const purchaseBody = z.object({
  supplierId: z.number().int().positive().nullish(),
  supplierRef: z.string().trim().max(60).nullish(),
  invoiceDate: dateStr.nullish(),
  note: z.string().trim().max(500).nullish(),
  discountAmount: z.number().int().min(0).max(10_000_000_000).optional(),
  dupRefReason: z.string().trim().max(200).nullish(),
  payNow: z.object({ amount: z.number().int().min(0).max(10_000_000_000), method: z.enum(["cash", "transfer"]), fundId: z.number().int().positive() }).nullish(),
  costs: z.array(costRow).max(10).optional(),
});

async function requireDraftReceipt(db: D1Database, id: number) {
  const d = await loadDoc(db, id);
  if (d.type !== "receipt") throw new AppError(422, "not_receipt", "Chỉ áp dụng cho phiếu nhập hàng");
  if (d.status !== "draft") throw conflict("doc_not_draft", "Phiếu không còn ở trạng thái nháp");
  return d;
}

purchaseReceiptRoutes.put("/stock-docs/:id/purchase", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const doc = await requireDraftReceipt(db, id);
  const b = await parseBody(c, purchaseBody);

  const supplierId = b.supplierId === undefined ? doc.supplier_id : b.supplierId;
  if (b.supplierId) {
    const s = await db.prepare(`SELECT id, active FROM suppliers WHERE id = ?`).bind(b.supplierId).first<any>();
    if (!s) throw new AppError(422, "invalid_supplier", "Nhà cung cấp không tồn tại");
    if (!s.active) throw new AppError(422, "supplier_inactive", "Nhà cung cấp đã ngừng giao dịch", { supplierId: b.supplierId });
  }
  if (b.invoiceDate) await assertPeriodOpen(db, b.invoiceDate, "phiếu nhập (ngày hoá đơn NCC)");
  const supplierRef = b.supplierRef === undefined ? doc.supplier_ref : b.supplierRef;
  let duplicate: { id: number; code: string } | null = null;
  if (supplierId && supplierRef) duplicate = await findDuplicateRef(db, supplierId, supplierRef, id);
  const dupReason = b.dupRefReason === undefined ? doc.dup_ref_reason : b.dupRefReason?.trim() || null;
  if (dupReason && dupReason.length < 3) throw new AppError(422, "validation_error", "Lý do mở khoá trùng số hoá đơn cần ít nhất 3 ký tự");
  if (duplicate && !dupReason) {
    throw conflict("duplicate_supplier_ref", `Số hoá đơn ${supplierRef} của nhà cung cấp này đã nhập ở hoá đơn mua ${duplicate.code}. Nếu thật sự nhập lại, ghi lý do mở khoá.`, { billCode: duplicate.code, billId: duplicate.id });
  }

  const stmts: D1PreparedStatement[] = [];
  const set: string[] = [];
  const bind: unknown[] = [];
  const upd = (col: string, v: unknown) => (set.push(`${col} = ?`), bind.push(v));
  if (b.supplierId !== undefined) upd("supplier_id", b.supplierId ?? null);
  if (b.supplierRef !== undefined) upd("supplier_ref", b.supplierRef ?? null);
  if (b.invoiceDate !== undefined) upd("invoice_date", b.invoiceDate ?? null);
  if (b.note !== undefined) upd("note", b.note ?? null);
  if (b.discountAmount !== undefined) upd("discount_amount", b.discountAmount);
  if (b.dupRefReason !== undefined || duplicate) upd("dup_ref_reason", dupReason);
  if (b.payNow !== undefined) {
    if (b.payNow && b.payNow.amount > 0) {
      if (!supplierId) throw new AppError(422, "pay_needs_supplier", "Trả tiền ngay cần chọn nhà cung cấp");
      const f = await db.prepare(`SELECT id, type FROM funds WHERE id = ? AND active = 1`).bind(b.payNow.fundId).first<any>();
      if (!f) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
      if (!can(u.role, "debt.write") && (b.payNow.method !== "cash" || f.type !== "cash")) {
        throw new AppError(403, "pay_cash_only", "Thủ kho chỉ ghi được khoản trả bằng tiền mặt (quỹ tiền mặt)");
      }
      upd("pay_now_amount", b.payNow.amount);
      upd("pay_now_method", b.payNow.method);
      upd("pay_now_fund_id", b.payNow.fundId);
    } else {
      upd("pay_now_amount", 0);
      upd("pay_now_method", null);
      upd("pay_now_fund_id", null);
    }
  }
  if (set.length) stmts.push(db.prepare(`UPDATE stock_docs SET ${set.join(", ")}, version = version + 1 WHERE id = ? AND status = 'draft'`).bind(...bind, id));

  if (b.costs) {
    for (const x of b.costs) {
      const t = await db.prepare(`SELECT * FROM purchase_cost_types WHERE id = ?`).bind(x.typeId).first<any>();
      if (!t || !t.active) throw new AppError(422, "invalid_cost_type", "Loại chi phí không tồn tại hoặc đã ngừng dùng", { typeId: x.typeId });
      const payer = x.payer ?? t.payer;
      if (payer === "supplier" && !supplierId) throw new AppError(422, "cost_needs_supplier", "Chi phí do NCC thu hộ cần chọn nhà cung cấp");
      if (payer === "third_party" && x.fundId) {
        const f = await db.prepare(`SELECT id FROM funds WHERE id = ? AND active = 1`).bind(x.fundId).first();
        if (!f) throw new AppError(422, "fund_not_found", "Quỹ trả chi phí không tồn tại hoặc đã ngừng");
      }
    }
    stmts.push(db.prepare(`DELETE FROM stock_doc_costs WHERE doc_id = ?`).bind(id));
    for (const x of b.costs) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO stock_doc_costs(doc_id, type_id, amount, payer, method, fund_id, note)
             SELECT ?, t.id, ?, COALESCE(?, t.payer), COALESCE(?, t.method), ?, ? FROM purchase_cost_types t WHERE t.id = ?`,
          )
          .bind(id, x.amount, x.payer ?? null, x.method ?? null, x.payer === "supplier" ? null : (x.fundId ?? null), x.note ?? null, x.typeId),
      );
    }
  }
  if (!stmts.length) return c.json({ ...docShape(doc), preview: await buildPreview(db, doc, u.role) });
  stmts.unshift(assertStmt(db, "purchase.draft", `SELECT status = 'draft' FROM stock_docs WHERE id = ?`, [id]));
  stmts.push(auditStmt(c, { action: "stock_doc.purchase_update", entity: "stock_doc", entityId: id, after: { ...b, duplicateOf: duplicate?.code ?? null }, reason: dupReason && duplicate ? dupReason : undefined }));
  await guarded(() => db.batch(stmts));
  const d = await loadDoc(db, id);
  return c.json({ ...docShape(d), duplicateRef: duplicate ? { billCode: duplicate.code, billId: duplicate.id } : null, preview: await buildPreview(db, d, u.role) });
});

// ---------------------------------------------------------------- xem trước giá vốn + cảnh báo
async function buildPreview(db: D1Database, doc: any, role: any) {
  const { results: lines } = await db.prepare(`SELECT l.*, p.name AS product_name FROM stock_doc_lines l JOIN products p ON p.id = l.product_id WHERE l.doc_id = ? ORDER BY l.id`).bind(doc.id).all<any>();
  const costs = await loadDocCosts(db, doc.id);
  const vatMode = await getVatMode(db);
  const calc = calcFromDoc(doc, lines, costs, vatMode);
  const warnings = await priceWarnings(db, doc, lines, calc);
  const costView = can(role, "prices.view_cost");
  const debtView = can(role, "debt.view");
  let supplier: any = null;
  if (doc.supplier_id && debtView) {
    const s = await supplierDebtStatus(db, doc.supplier_id);
    const credits = await supplierCredits(db, doc.supplier_id);
    supplier = { outstanding: s.outstanding, balance: s.balance, overdueAmount: s.overdueAmount, credit: credits.reduce((a, x) => a + x.remaining, 0) };
  }
  let duplicate: any = null;
  if (doc.supplier_id && doc.supplier_ref) duplicate = await findDuplicateRef(db, doc.supplier_id, doc.supplier_ref, doc.id);
  const limit = await getSettingInt(db, "purchase.warehouse_cash_limit_vnd", 2_000_000);
  return {
    vatMode,
    ...(costView
      ? {
          lines: lines.map((l) => {
            const r = calc.lines.find((x) => x.id === l.id)!;
            return {
              lineId: l.id, productId: l.product_id, productName: l.product_name, amount: r.amount, lineDiscount: r.lineDiscount, docDiscountShare: r.docDiscountShare,
              costShare: r.costShare, net: r.net, vat: r.vat, landed: r.landed, oldUnitCost: l.unit_cost, newUnitCost: r.adjusted ? unitCostOf(r.landed, l.qty_milli) : l.unit_cost,
            };
          }),
          grossTotal: calc.grossTotal, lineDiscountTotal: calc.lineDiscountTotal, docDiscount: calc.docDiscount, goodsNet: calc.goodsNet,
          supplierCost: calc.supplierCost, thirdPartyCost: calc.thirdPartyCost, vatTotal: calc.vatTotal, vatPayable: calc.vatPayable, billTotal: calc.billTotal,
          warnings,
        }
      : {}),
    supplier,
    duplicateRef: duplicate ? { billCode: duplicate.code, billId: duplicate.id, unlocked: !!(doc.dup_ref_reason ?? "").trim() } : null,
    canPayNow: can(role, "debt.write"),
    warehouseCashLimit: can(role, "debt.write") ? null : limit,
  };
}

purchaseReceiptRoutes.get("/stock-docs/:id/purchase-preview", requirePerm("inventory.view"), async (c) => {
  const d = await loadDoc(c.env.DB, idOf(c));
  if (d.type !== "receipt") throw new AppError(422, "not_receipt", "Chỉ áp dụng cho phiếu nhập hàng");
  return c.json(await buildPreview(c.env.DB, d, c.get("user").role));
});

/** Cảnh báo giá cho MỘT dòng đang nhập (chưa lưu): so với lần nhập trước và giá bán hiện hành. */
purchaseReceiptRoutes.get("/purchase-receipts/price-check/line", requirePerm("inventory.view", "prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const q = z.object({ productId: z.coerce.number().int().positive(), supplierId: z.coerce.number().int().positive().optional(), unitCost: z.coerce.number().min(0) }).parse(c.req.query());
  const fake = { id: 0, supplier_id: q.supplierId ?? null };
  const line = { id: 0, product_id: q.productId, qty_milli: 1000, unit_cost: Math.round(q.unitCost), amount: Math.round(q.unitCost) };
  const calc = calcFromDoc({ ...fake, discount_amount: 0, vat_amount: 0 }, [line], [], "cost");
  return c.json({ warnings: await priceWarnings(db, fake, [line], calc) });
});

// ---------------------------------------------------------------- sao chép phiếu (DX-17)
purchaseReceiptRoutes.post("/purchase-receipts/:id/copy", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const src = await loadDoc(db, id);
  if (src.type !== "receipt") throw new AppError(422, "not_receipt", "Chỉ sao chép phiếu nhập hàng");
  if (src.supplier_id) {
    const s = await db.prepare(`SELECT active FROM suppliers WHERE id = ?`).bind(src.supplier_id).first<any>();
    if (!s?.active) throw new AppError(422, "supplier_inactive", "Nhà cung cấp đã ngừng giao dịch, không sao chép được");
  }
  const { results: lines } = await db.prepare(`SELECT l.*, p.active, p.merged_into FROM stock_doc_lines l JOIN products p ON p.id = l.product_id WHERE l.doc_id = ? ORDER BY l.id`).bind(id).all<any>();
  const usable = lines.filter((l) => l.active && l.merged_into == null);
  const code = await nextCode(db, PREFIX.receipt);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO stock_docs(code, type, store_id, location_id, supplier_id, note, created_by, source_doc_id) VALUES (?, 'receipt', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(code, src.store_id, src.location_id, src.supplier_id, src.note, u.id, id),
  ];
  for (const l of usable) {
    // giá điền sẵn: lần nhập gần nhất của mặt hàng (ưu tiên cùng NCC) — giá nhập trái cây đổi từng ngày, nhưng lần gần nhất sát hơn phiếu cũ
    const last = await db
      .prepare(`SELECT unit_cost FROM lots WHERE product_id = ? AND receipt_doc_id IS NOT NULL ORDER BY (supplier_id IS ?) DESC, received_at DESC, id DESC LIMIT 1`)
      .bind(l.product_id, src.supplier_id ?? null)
      .first<{ unit_cost: number }>();
    stmts.push(
      db
        .prepare(
          `INSERT INTO stock_doc_lines(doc_id, product_id, unit, doc_qty_milli, qty_milli, unit_cost, amount, vat_rate_bp) VALUES ((SELECT id FROM stock_docs WHERE code = ?), ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(code, l.product_id, l.unit, l.qty_milli, l.qty_milli, last?.unit_cost ?? l.unit_cost, Math.round(((last?.unit_cost ?? l.unit_cost ?? 0) * l.qty_milli) / 1000), l.vat_rate_bp ?? null),
    );
  }
  stmts.push(auditStmt(c, { action: "stock_doc.copy", entity: "stock_doc", entityId: code, after: { sourceDocId: id, lines: usable.length, skipped: lines.length - usable.length } }));
  await db.batch(stmts);
  const d = await db.prepare(`SELECT * FROM stock_docs WHERE code = ?`).bind(code).first<any>();
  return c.json({ ...docShape(d), lines: await loadLines(db, d.id, u.role), skippedLines: lines.length - usable.length }, 201);
});

// ---------------------------------------------------------------- sửa thông tin phiếu đã ghi sổ (DX-6, DX-17): chỉ trường phụ, có nhật ký
const infoBody = z.object({
  note: z.string().trim().max(500).nullish(),
  supplierRef: z.string().trim().max(60).nullish(),
  invoiceDate: dateStr.nullish(),
  dupRefReason: z.string().trim().min(3).max(200).nullish(),
});
purchaseReceiptRoutes.patch("/purchase-receipts/:id/info", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const doc = await loadDoc(db, id);
  if (doc.type !== "receipt" || doc.status !== "posted") throw conflict("doc_not_posted", "Chỉ sửa thông tin phiếu nhập đã ghi sổ");
  const b = await parseBody(c, infoBody);
  const bill = await db.prepare(`SELECT b.*, s.payment_terms_days AS terms FROM supplier_bills b JOIN suppliers s ON s.id = b.supplier_id WHERE b.stock_doc_id = ?`).bind(id).first<any>();
  const stmts: D1PreparedStatement[] = [assertStmt(db, "purchase.info", `SELECT status = 'posted' FROM stock_docs WHERE id = ?`, [id])];
  const after: Record<string, unknown> = {};
  const set: string[] = [];
  const bind: unknown[] = [];
  if (b.note !== undefined) (set.push("note = ?"), bind.push(b.note ?? null), (after.note = b.note));
  if (b.supplierRef !== undefined) (set.push("supplier_ref = ?"), bind.push(b.supplierRef ?? null), (after.supplierRef = b.supplierRef));
  if (b.invoiceDate !== undefined) (set.push("invoice_date = ?"), bind.push(b.invoiceDate ?? null), (after.invoiceDate = b.invoiceDate));
  if (!set.length) return c.json(docShape(doc));
  if (bill) {
    if (bill.status !== "open") throw conflict("bill_not_open", "Hoá đơn mua đã huỷ, không sửa thông tin được");
    await assertPeriodOpen(db, bill.issue_date, "hoá đơn mua");
    if (b.invoiceDate) await assertPeriodOpen(db, b.invoiceDate, "phiếu nhập (ngày hoá đơn NCC)");
    if (b.supplierRef) {
      const dup = await findDuplicateRef(db, bill.supplier_id, b.supplierRef, id);
      if (dup && !b.dupRefReason) throw conflict("duplicate_supplier_ref", `Số hoá đơn ${b.supplierRef} đã nhập ở hoá đơn mua ${dup.code}. Nếu thật sự nhập lại, ghi lý do mở khoá.`, { billCode: dup.code });
      if (dup) (set.push("dup_ref_reason = ?"), bind.push(b.dupRefReason));
    }
    const newRef = b.supplierRef === undefined ? bill.supplier_ref : b.supplierRef?.trim() || null;
    const newInv = b.invoiceDate === undefined ? bill.invoice_date : b.invoiceDate;
    // hạn trả tính lại từ ngày hoá đơn NCC; có số HĐ thì hết "tạm tính" (giá chênh lệch xử lý ở Chốt hoá đơn tạm)
    stmts.push(
      db
        .prepare(`UPDATE supplier_bills SET supplier_ref = ?, invoice_date = ?, due_date = ?, is_provisional = ? WHERE id = ? AND status = 'open'`)
        .bind(newRef, newInv ?? null, addDays(newInv || bill.issue_date, bill.terms ?? 0), newRef ? 0 : 1, bill.id),
    );
    after.billDueDate = addDays(newInv || bill.issue_date, bill.terms ?? 0);
  }
  stmts.push(
    db.prepare(`UPDATE stock_docs SET ${set.join(", ")}, version = version + 1 WHERE id = ? AND status = 'posted'`).bind(...bind, id),
    auditStmt(c, {
      action: "stock_doc.info_update", entity: "stock_doc", entityId: id,
      before: { note: doc.note, supplierRef: doc.supplier_ref, invoiceDate: doc.invoice_date }, after, reason: b.dupRefReason ?? undefined,
    }),
  );
  await guarded(() => db.batch(stmts));
  return c.json(docShape(await loadDoc(db, id)));
});

// ---------------------------------------------------------------- kế toán đối soát khoản thủ kho đã trả tiền mặt (GD2)
purchaseReceiptRoutes.post("/purchase-receipts/:id/reconcile-payment", requirePerm("debt.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const u = c.get("user");
  const d = await loadDoc(db, id);
  if (d.type !== "receipt" || d.pay_recon_status !== "pending") throw conflict("not_pending", "Phiếu không có khoản trả tiền mặt chờ đối soát");
  await db.batch([
    assertStmt(db, "purchase.recon", `SELECT pay_recon_status = 'pending' FROM stock_docs WHERE id = ?`, [id]),
    db.prepare(`UPDATE stock_docs SET pay_recon_status = 'confirmed', pay_recon_by = ?, pay_recon_at = ? WHERE id = ? AND pay_recon_status = 'pending'`).bind(u.id, new Date().toISOString(), id),
    auditStmt(c, { action: "stock_doc.pay_reconcile", entity: "stock_doc", entityId: id, before: { payReconStatus: "pending" }, after: { payReconStatus: "confirmed", payNowAmount: d.pay_now_amount } }),
  ]);
  return c.json(docShape(await loadDoc(db, id)));
});

// ---------------------------------------------------------------- loại chi phí nhập hàng (Cài đặt → Mua hàng)
const typeShape = (t: any) => ({
  id: t.id, code: t.code, name: t.name, payer: t.payer, method: t.method, defaultAmount: t.default_amount, sortOrder: t.sort_order, active: !!t.active, used: t.used ?? undefined,
});
purchaseReceiptRoutes.get("/purchase-cost-types", requirePerm("inventory.view"), async (c) => {
  const { results } = await c.env.DB
    .prepare(`SELECT t.*, (SELECT COUNT(*) FROM stock_doc_costs x WHERE x.type_id = t.id) AS used FROM purchase_cost_types t ORDER BY t.sort_order, t.id`)
    .all<any>();
  return c.json({ items: results.map(typeShape), nextCursor: null });
});
const typeBody = z.object({
  name: z.string().trim().min(1).max(80),
  payer: z.enum(["supplier", "third_party"]).default("third_party"),
  method: z.enum(["value", "weight", "equal"]).default("weight"),
  defaultAmount: z.number().int().min(0).max(10_000_000_000).default(0),
  sortOrder: z.number().int().min(0).max(999).optional(),
  active: z.boolean().default(true),
});
purchaseReceiptRoutes.post("/purchase-cost-types", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, typeBody);
  const code = `CP${Date.now().toString(36).toUpperCase()}`;
  await guarded(
    () =>
      db.batch([
        db
          .prepare(`INSERT INTO purchase_cost_types(code, name, payer, method, default_amount, sort_order, active) VALUES (?,?,?,?,?, COALESCE(?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM purchase_cost_types)), ?)`)
          .bind(code, b.name, b.payer, b.method, b.defaultAmount, b.sortOrder ?? null, b.active ? 1 : 0),
        auditStmt(c, { action: "purchase_cost_type.create", entity: "purchase_cost_type", entityId: code, after: b }),
      ]),
  );
  const t = await db.prepare(`SELECT * FROM purchase_cost_types WHERE code = ?`).bind(code).first<any>();
  return c.json(typeShape(t), 201);
});
purchaseReceiptRoutes.put("/purchase-cost-types/:id", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const cur = await db.prepare(`SELECT * FROM purchase_cost_types WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  const b = await parseBody(c, typeBody);
  await db.batch([
    db
      .prepare(`UPDATE purchase_cost_types SET name = ?, payer = ?, method = ?, default_amount = ?, sort_order = COALESCE(?, sort_order), active = ? WHERE id = ?`)
      .bind(b.name, b.payer, b.method, b.defaultAmount, b.sortOrder ?? null, b.active ? 1 : 0, id),
    auditStmt(c, { action: "purchase_cost_type.update", entity: "purchase_cost_type", entityId: id, before: cur, after: b }),
  ]);
  return c.json(typeShape((await db.prepare(`SELECT * FROM purchase_cost_types WHERE id = ?`).bind(id).first<any>())!));
});
purchaseReceiptRoutes.delete("/purchase-cost-types/:id", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const cur = await db.prepare(`SELECT * FROM purchase_cost_types WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  const used = await db.prepare(`SELECT COUNT(*) n FROM stock_doc_costs WHERE type_id = ?`).bind(id).first<{ n: number }>();
  if ((used?.n ?? 0) > 0) throw conflict("cost_type_used", "Loại chi phí đã dùng trong phiếu nhập, chỉ ngừng dùng được (không xoá)");
  await db.batch([db.prepare(`DELETE FROM purchase_cost_types WHERE id = ? AND NOT EXISTS (SELECT 1 FROM stock_doc_costs WHERE type_id = ?)`).bind(id, id), auditStmt(c, { action: "purchase_cost_type.delete", entity: "purchase_cost_type", entityId: id, before: cur })]);
  return c.json({ ok: true });
});

void normRef;

// ---------------------------------------------------------------- PDF phiếu nhập (DX-17): không có giá nếu người xem không có prices.view_cost
purchaseReceiptRoutes.get("/purchase-receipts/:id/pdf", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const id = idOf(c);
  const d = await loadDoc(db, id);
  if (d.type !== "receipt") throw notFound("not_found", "Không phải phiếu nhập hàng");
  const cost = can(role, "prices.view_cost");
  const debt = can(role, "debt.view");
  const lines = await loadLines(db, id, role);
  const sup = d.supplier_id ? await db.prepare(`SELECT name, phone FROM suppliers WHERE id = ?`).bind(d.supplier_id).first<any>() : null;
  const bill = debt ? await db.prepare(`SELECT b.total, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.stock_doc_id = ?`).bind(id).first<any>() : null;
  const qty = (m: number) => String(m / 1000);
  const unitOf = (l: any) => (l.unit === "kg" ? "kg" : "đv chính");
  const rows = lines.map((l: any, i: number) => [String(i + 1), l.productName, unitOf(l), qty(l.qtyMilli), ...(cost ? [fmtVnd(l.unitCost ?? 0), fmtVnd(l.discount ?? 0), fmtVnd(l.amount ?? 0)] : [])]);
  const cols = cost
    ? [{ header: "STT", w: 0.9, align: "center" as const }, { header: "Tên hàng", w: 4 }, { header: "ĐVT", w: 1, align: "center" as const }, { header: "Thực nhận", w: 1.4, align: "right" as const }, { header: "Đơn giá", w: 1.6, align: "right" as const }, { header: "Giảm giá", w: 1.4, align: "right" as const }, { header: "Thành tiền", w: 1.9, align: "right" as const }]
    : [{ header: "STT", w: 0.9, align: "center" as const }, { header: "Tên hàng", w: 5 }, { header: "ĐVT", w: 1.2, align: "center" as const }, { header: "Thực nhận", w: 2, align: "right" as const }];
  const blocks: PdfBlock[] = [
    { t: "party", items: [
      { label: "Nhà cung cấp", value: sup?.name ?? "—", bold: true, wide: !sup?.phone },
      ...(sup?.phone ? [{ label: "Điện thoại", value: sup.phone }] : []),
      ...(d.supplier_ref ? [{ label: "Số hoá đơn NCC", value: d.supplier_ref }] : []),
      ...(d.invoice_date ? [{ label: "Ngày hoá đơn", value: fmtDate(d.invoice_date) }] : []),
    ] },
    { t: "table", cols, rows },
  ];
  if (cost && bill) {
    blocks.push({ t: "pay", totals: [["Giảm giá phiếu", fmtVnd(d.discount_amount ?? 0)], ["Chi phí nhập", fmtVnd(d.cost_amount ?? 0)], ["Còn nợ NCC", fmtVnd(Math.max(bill.os, 0))], ["Cần trả NCC", fmtVnd(bill.total)]] });
    blocks.push({ t: "words", amount: bill.total });
  }
  if (d.note) blocks.push({ t: "text", label: "Ghi chú:", text: d.note });
  blocks.push({ t: "signatures", labels: ["Người giao hàng", "Thủ kho", "Người lập phiếu"] });
  const bytes = await renderReportPdf(c.env, { title: "Phiếu nhập hàng", code: d.code, meta: [`Ngày nhập: ${fmtDate(vnDate(new Date(d.posted_at ?? d.created_at)))}`], subtitle: d.status !== "posted" ? ["(Chưa ghi sổ)"] : [], blocks });
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${d.code}.pdf"`, "cache-control": "no-store" } });
});

/** Quỹ dùng để trả NCC khi nhập hàng: kế toán/quản lý thấy quỹ tiền mặt + ngân hàng; thủ kho chỉ thấy quỹ tiền mặt (hạn mức/ngày). */
purchaseReceiptRoutes.get("/purchase-funds", requirePerm("inventory.write"), async (c) => {
  const full = can(c.get("user").role, "debt.write");
  const { results } = await c.env.DB
    .prepare(`SELECT id, code, name, type FROM funds WHERE active = 1 AND type IN (${full ? "'cash','bank'" : "'cash'"}) ORDER BY id`)
    .all<any>();
  return c.json({ items: results, canPayAny: full, nextCursor: null });
});
