import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { nextCode, PREFIX } from "../lib/codes";
import { assertPeriodOpen } from "../services/period";
import { assertStmt } from "../services/guard";
import { categoryId, outNeedsApproval, voucherStmt } from "../services/debt-ledger";
import { createManualPo } from "../services/po";
import { parseBody, unitFactor } from "../services/http";

/** Đặt cọc PO (DX-13): phiếu chi trả trước, chưa gạch; tự gạch vào hoá đơn mua khi nhận hàng (services/po.ts). Sao chép PO ("Đặt lại như lần trước"). */
export const poExtraRoutes = new Hono<AppBindings>();
const idOf = (c: any) => {
  const n = Number(c.req.param("id"));
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};
const DEPOSIT_STATUSES = ["sent", "supplier_proposed", "confirmed", "partially_received"];

poExtraRoutes.get("/purchase-orders/:id/deposits", requirePerm("purchasing.view", "debt.view"), async (c) => {
  const { results } = await c.env.DB
    .prepare(
      `SELECT d.id, d.amount, d.created_at, p.code AS payment_code, p.method, p.status,
              d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.payment_id = p.id), 0) AS remaining
         FROM po_deposits d JOIN debt_payments p ON p.id = d.payment_id WHERE d.po_id = ? ORDER BY d.id`,
    )
    .bind(idOf(c))
    .all<any>();
  return c.json({ items: results.map((r) => ({ id: r.id, amount: r.amount, paymentCode: r.payment_code, method: r.method, status: r.status, remaining: r.remaining, createdAt: r.created_at })), nextCursor: null });
});

poExtraRoutes.post("/purchase-orders/:id/deposit", requirePerm("purchasing.approve", "debt.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const b = await parseBody(c, z.object({ amount: z.number().int().positive().max(10_000_000_000), method: z.enum(["cash", "transfer"]), fundId: z.number().int().positive() }));
  const po = await db.prepare(`SELECT po.*, s.name AS supplier_name FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id WHERE po.id = ?`).bind(id).first<any>();
  if (!po) throw notFound("not_found", "Không tìm thấy PO");
  if (!DEPOSIT_STATUSES.includes(po.status)) throw conflict("po_not_depositable", "Chỉ đặt cọc cho PO đã gửi NCC và chưa nhận đủ");
  const done = (await db.prepare(`SELECT COALESCE(SUM(d.amount),0) AS s FROM po_deposits d JOIN debt_payments p ON p.id = d.payment_id WHERE d.po_id = ? AND p.status = 'posted'`).bind(id).first<{ s: number }>())!.s;
  if (done + b.amount > po.total) throw new AppError(422, "deposit_exceeds_po", `Tiền cọc vượt giá trị PO (đã cọc ${done}đ / PO ${po.total}đ)`, { deposited: done, total: po.total });
  const gate = await outNeedsApproval(db, u.role, b.amount);
  if (gate.needApproval) throw new AppError(422, "pay_needs_approval", `Khoản chi ${b.amount}đ vượt ngưỡng duyệt (${gate.threshold}đ), chủ cần đặt cọc`, { threshold: gate.threshold });
  if (!(await db.prepare(`SELECT id FROM funds WHERE id = ? AND active = 1`).bind(b.fundId).first())) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
  await assertPeriodOpen(db, new Date(), "khoản đặt cọc");
  const pCode = await nextCode(db, "TTN");
  const vCode = await nextCode(db, PREFIX.cashOut);
  const cat = await categoryId(db, ["TIEN_HANG"], "out");
  await db.batch([
    assertStmt(db, "po.deposit", `SELECT status IN ('sent','supplier_proposed','confirmed','partially_received') FROM purchase_orders WHERE id = ?`, [id]),
    voucherStmt(db, { code: vCode, direction: "out", fundId: b.fundId, categoryId: cat, amount: b.amount, counterparty: po.supplier_name, refType: "debt_payment", note: `Đặt cọc ${po.code}`, userId: u.id }),
    db
      .prepare(`INSERT INTO debt_payments(code, direction, partner_type, partner_id, fund_id, amount, method, ref, paid_at, cash_voucher_id, note, created_by) VALUES (?, 'out','supplier',?,?,?,?,?,?, (SELECT id FROM cash_vouchers WHERE code = ?), ?, ?)`)
      .bind(pCode, po.supplier_id, b.fundId, b.amount, b.method, `COC:${po.code}`, new Date().toISOString(), vCode, `Đặt cọc ${po.code}`, u.id),
    db.prepare(`UPDATE cash_vouchers SET ref_id = (SELECT id FROM debt_payments WHERE code = ?) WHERE code = ?`).bind(pCode, vCode),
    db.prepare(`INSERT INTO po_deposits(po_id, payment_id, amount, created_by) VALUES (?, (SELECT id FROM debt_payments WHERE code = ?), ?, ?)`).bind(id, pCode, b.amount, u.id),
    auditStmt(c, { action: "po.deposit", entity: "purchase_order", entityId: id, after: { amount: b.amount, payment: pCode, method: b.method } }),
  ]);
  return c.json({ paymentCode: pCode, amount: b.amount, deposited: done + b.amount }, 201);
});

poExtraRoutes.post("/purchase-orders/:id/copy", requirePerm("purchasing.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const po = await db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).bind(id).first<any>();
  if (!po) throw notFound("not_found", "Không tìm thấy PO");
  const { results: lines } = await db.prepare(`SELECT l.*, p.base_unit FROM purchase_order_lines l JOIN products p ON p.id = l.product_id AND p.active = 1 WHERE l.po_id = ? ORDER BY l.id`).bind(id).all<any>();
  if (!lines.length) throw new AppError(422, "no_lines", "PO không còn dòng hàng nào còn bán để sao chép");
  const newId = await createManualPo(
    db,
    { type: "staff", userId: u.id, role: u.role, c },
    {
      supplierId: po.supplier_id,
      note: `Đặt lại như ${po.code}`,
      // giá = để trống → lấy giá nhập gần nhất (giá trái cây đổi từng ngày), SL theo lần đặt trước
      lines: await Promise.all(lines.map(async (l) => ({ productId: l.product_id, unit: l.order_unit, qty: l.qty_milli / (await unitFactor(db, l.product_id, l.order_unit)), note: l.line_note }))),
    },
  );
  await db.prepare(`UPDATE purchase_orders SET copied_from_id = ? WHERE id = ?`).bind(id, newId).run();
  return c.json({ id: newId, copiedFromId: id }, 201);
});

// ---------------------------------------------------------------- phía ERP của cổng NCC mở rộng (DX-16): xem bảng giá, báo giao hàng, hoá đơn NCC gửi, xác nhận số dư
poExtraRoutes.get("/supplier-quotes", requirePerm("purchasing.view", "prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("date") ?? "") ? c.req.query("date")! : new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const supplierId = Number(c.req.query("supplierId")) || null;
  const { results } = await db
    .prepare(
      `SELECT q.*, s.name AS supplier_name, p.name AS product_name, p.base_unit,
              (SELECT l.unit_cost FROM lots l WHERE l.product_id = q.product_id AND l.supplier_id = q.supplier_id ORDER BY l.received_at DESC, l.id DESC LIMIT 1) AS last_cost
         FROM supplier_quotes q JOIN suppliers s ON s.id = q.supplier_id JOIN products p ON p.id = q.product_id
        WHERE q.quote_date = ? ${supplierId ? "AND q.supplier_id = ?" : ""} ORDER BY p.name, q.price LIMIT 500`,
    )
    .bind(date, ...(supplierId ? [supplierId] : []))
    .all<any>();
  return c.json({
    date,
    items: results.map((q) => ({
      supplierId: q.supplier_id, supplierName: q.supplier_name, productId: q.product_id, productName: q.product_name, unit: q.base_unit, price: q.price, note: q.note, lastCost: q.last_cost ?? null,
      vsLastPct: q.last_cost ? Math.round(((q.price - q.last_cost) / q.last_cost) * 1000) / 10 : null,
    })),
    nextCursor: null,
  });
});

poExtraRoutes.get("/supplier-submissions", requirePerm("purchasing.view"), async (c) => {
  const db = c.env.DB;
  const deliveries = (
    await db
      .prepare(`SELECT d.code, d.eta, d.vehicle, d.driver_phone, d.note, d.status, po.code AS po_code, po.id AS po_id, s.name AS supplier_name FROM po_deliveries d JOIN purchase_orders po ON po.id = d.po_id JOIN suppliers s ON s.id = d.supplier_id WHERE d.status = 'announced' ORDER BY d.eta LIMIT 100`)
      .all<any>()
  ).results;
  const invoices = (
    await db
      .prepare(`SELECT u.id, u.invoice_no, u.invoice_date, u.total, u.vat_amount, u.status, s.name AS supplier_name, u.supplier_id FROM supplier_invoice_uploads u JOIN suppliers s ON s.id = u.supplier_id WHERE u.status = 'new' ORDER BY u.id DESC LIMIT 100`)
      .all<any>()
  ).results;
  const disputes = (
    await db
      .prepare(`SELECT b.period, b.our_balance, b.their_balance, b.note, s.name AS supplier_name, b.supplier_id FROM supplier_balance_confirms b JOIN suppliers s ON s.id = b.supplier_id WHERE b.result = 'dispute' ORDER BY b.id DESC LIMIT 50`)
      .all<any>()
  ).results;
  return c.json({
    deliveries: deliveries.map((d) => ({ code: d.code, eta: d.eta, vehicle: d.vehicle, driverPhone: d.driver_phone, note: d.note, poId: d.po_id, poCode: d.po_code, supplierName: d.supplier_name })),
    invoices: invoices.map((i) => ({ id: i.id, supplierId: i.supplier_id, supplierName: i.supplier_name, invoiceNo: i.invoice_no, invoiceDate: i.invoice_date, total: i.total, vatAmount: i.vat_amount })),
    balanceDisputes: disputes.map((d) => ({ supplierId: d.supplier_id, supplierName: d.supplier_name, period: d.period, ourBalance: d.our_balance, theirBalance: d.their_balance, note: d.note })),
  });
});

/** Nhận hoá đơn NCC gửi lên vào danh sách hoá đơn đầu vào (trạng thái Mới) hoặc từ chối. */
poExtraRoutes.post("/supplier-invoice-uploads/:id/accept", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const r = await db.prepare(`SELECT u.*, s.name AS sname, s.tax_code FROM supplier_invoice_uploads u JOIN suppliers s ON s.id = u.supplier_id WHERE u.id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "new") throw conflict("not_new", "Hoá đơn đã xử lý");
  const code = await nextCode(db, "HDV");
  await db.batch([
    assertStmt(db, "upload.accept", `SELECT status = 'new' FROM supplier_invoice_uploads WHERE id = ?`, [id]),
    db
      .prepare(`INSERT INTO purchase_invoices(code, supplier_id, seller_name, seller_tax_code, series, invoice_no, invoice_date, subtotal, vat_amount, total, source, status, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?, 'manual','new',?,?)`)
      .bind(code, r.supplier_id, r.sname, r.tax_code ?? null, r.series, r.invoice_no, r.invoice_date, Math.max(r.total - r.vat_amount, 0), r.vat_amount, r.total, `NCC gửi qua cổng${r.note ? ": " + r.note : ""}`, u.id),
    db.prepare(`UPDATE supplier_invoice_uploads SET status = 'accepted', purchase_invoice_id = (SELECT id FROM purchase_invoices WHERE code = ?) WHERE id = ? AND status = 'new'`).bind(code, id),
    auditStmt(c, { action: "supplier_invoice.accept", entity: "supplier_invoice_upload", entityId: id, after: { purchaseInvoice: code } }),
  ]);
  return c.json({ purchaseInvoiceCode: code }, 201);
});

poExtraRoutes.post("/supplier-invoice-uploads/:id/reject", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(200) }));
  const r = await db.prepare(`SELECT status FROM supplier_invoice_uploads WHERE id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "new") throw conflict("not_new", "Hoá đơn đã xử lý");
  await db.batch([
    db.prepare(`UPDATE supplier_invoice_uploads SET status = 'rejected', note = COALESCE(note || ' — ', '') || ? WHERE id = ? AND status = 'new'`).bind(b.reason, id),
    auditStmt(c, { action: "supplier_invoice.reject", entity: "supplier_invoice_upload", entityId: id, reason: b.reason }),
  ]);
  return c.json({ ok: true });
});

poExtraRoutes.post("/po-deliveries/:code/received", requirePerm("purchasing.write"), async (c) => {
  const db = c.env.DB;
  const code = c.req.param("code");
  const d = await db.prepare(`SELECT id, status FROM po_deliveries WHERE code = ?`).bind(code).first<any>();
  if (!d) throw notFound();
  if (d.status !== "announced") throw conflict("not_announced", "Phiếu báo giao đã xử lý");
  await db.batch([db.prepare(`UPDATE po_deliveries SET status = 'received' WHERE id = ? AND status = 'announced'`).bind(d.id), auditStmt(c, { action: "po_delivery.received", entity: "po_delivery", entityId: code })]);
  return c.json({ code, status: "received" });
});
