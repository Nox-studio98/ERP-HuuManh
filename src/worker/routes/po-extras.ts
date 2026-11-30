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
