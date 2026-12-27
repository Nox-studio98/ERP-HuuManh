/**
 * G9 — Trả hàng nhanh (không cần hoá đơn gốc) và Sửa chi tiết hoá đơn POS đã lập (docs/API.md cuối tệp).
 *
 * Trả hàng nhanh: phiếu `orders(kind='return')` KHÔNG có original_order_id, kênh pos; hoàn theo GIÁ BÁN HIỆN HÀNH (chỉ được sửa giảm),
 *   bắt buộc lý do, thu ngân cần quản lý duyệt (phiếu một lần, gắn đúng hàng + số tiền), hoàn tiền từ két ca đang mở / quỹ khác.
 * Sửa hoá đơn: cập nhật trực tiếp trên chính đơn gốc (giữ nguyên mã đơn HD-..., mã hoá đơn HDB-... và ngày bán/hạn thanh toán gốc),
 *   tự ghi bút toán chênh lệch tồn kho theo lô gốc, chênh lệch tiền mặt gắn đúng ca hiện tại, và lưu lịch sử kiểm toán đầy đủ.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode, PREFIX } from "../lib/codes";
import { lineAmount } from "../lib/money";
import { vnDate, vnPeriod } from "../lib/time";
import { allocateForSale, allocationCost, LOT_NOT_LOCKED_SQL, moveStatements, type LotAllocation } from "../services/stock";
import { resolvePrice } from "../services/pricing";
import { vatAmountOf } from "../services/b2b-orders";
import { posVatLockBp } from "../services/customer-vat";
import { assertStmt, onceStmt } from "../services/guard";
import { assertPeriodOpen } from "../services/period";
import { retireStaleDraft } from "../services/online-ops";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { creditInvoiceOf, creditInvoiceStmt, creditSettings, creditTermsDays } from "../services/pos-credit";
import { earnFor, loyaltyConfig, pointsStmts } from "../services/loyalty-points";
import { parseBody } from "../services/http";
import {
  fundFor, getOrderFull, isCheckFail, MAX_QTY, MAX_VND, METHODS, openShiftOf, returnApprovalReasons,
  splitAlloc, unitFactor, type Ctx,
} from "./pos";

export const posReturnRoutes = new Hono<AppBindings>();

type Method = (typeof METHODS)[number];

/** Băm SHA-256 của nội dung chuẩn hoá — gắn phiếu duyệt với đúng yêu cầu (hàng, số lượng, giá, số tiền). */
async function sha256(canon: unknown) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canon)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Phiếu duyệt dùng chung cho trả hàng nhanh (`order.quick_return`) và sửa hoá đơn (`order.correct`): trả approvalId đã duyệt còn hiệu lực
 * (đúng người yêu cầu, đúng băm, chưa dùng), hoặc tạo/tái dùng phiếu chờ rồi ném 409 approval_required. Không tự duyệt.
 */
async function requireDocApproval(c: Ctx, type: string, approvalId: number | undefined, hash: string, reasons: string[], payload: object, label: string): Promise<number> {
  const db = c.env.DB;
  const user = c.get("user");
  if (approvalId) {
    const a = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(approvalId).first<any>();
    const match = a && a.type === type && a.requested_by === user.id && (() => { try { return JSON.parse(a.payload_json ?? "{}").hash === hash; } catch { return false; } })();
    if (match) {
      if (a.status === "approved" && !a.ref_id) return a.id;
      if (a.status === "rejected") throw new AppError(403, "approval_rejected", `Yêu cầu duyệt ${label} đã bị từ chối`, { approvalId: a.id });
      if (a.status === "pending") throw conflict("approval_required", `Đang chờ quản lý duyệt ${label}`, { approvalId: a.id, reasons });
    }
    throw conflict("approval_invalid", "Mã duyệt không hợp lệ, không khớp nội dung hoặc đã được sử dụng", { approvalId });
  }
  const pending = await db
    .prepare(`SELECT id FROM approvals WHERE type=? AND status='pending' AND requested_by=? AND json_extract(payload_json,'$.hash')=?`)
    .bind(type, user.id, hash)
    .first<{ id: number }>();
  let id = pending?.id;
  if (!id) {
    const r = await db
      .prepare(`INSERT INTO approvals(type, ref_type, payload_json, reason, requested_by) VALUES (?,?,?,?,?)`)
      .bind(type, "order_return_draft", JSON.stringify({ hash, reasons, ...payload }), reasons.join(","), user.id)
      .run();
    id = r.meta.last_row_id as number;
    await auditStmt(c, { action: "approval.request", entity: "approval", entityId: id, after: { type, reasons, ...payload } }).run();
  }
  throw conflict("approval_required", `Cần quản lý duyệt ${label}`, { approvalId: id, reasons });
}

// ===================== Trả hàng nhanh (không cần hoá đơn gốc) =====================

const quickSchema = z.object({
  clientUuid: z.string().min(8).max(64),
  customerId: z.number().int().positive().optional(),
  lines: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        unit: z.string().min(1).max(20),
        qty: z.number().positive().max(MAX_QTY),
        unitPrice: z.number().int().min(0).max(MAX_VND).optional(), // VND / đơn vị chính, chỉ được GIẢM so với giá hiện hành
        restock: z.boolean(), // true: nhập lại kho; false: hao hụt (không nhập)
      }),
    )
    .min(1)
    .max(100),
  reason: z.string().trim().min(3).max(300),
  refundMethod: z.enum(METHODS).default("cash"),
  approvalId: z.number().int().positive().optional(),
});

/** Lô nhận hàng trả: lô FEFO gần nhất (đang bán được ở cửa hàng); không có thì null → tạo lô mới. */
async function nearestLot(db: D1Database, productId: number, storeId: number) {
  return db
    .prepare(
      `SELECT l.id, l.unit_cost FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND loc.store_id = ? AND loc.sellable = 1 AND l.status = 'active' AND (l.expires_at IS NULL OR l.expires_at > ?) AND ${LOT_NOT_LOCKED_SQL}
        ORDER BY l.is_deficit, (l.expires_at IS NULL), l.expires_at, l.received_at, l.id LIMIT 1`, // lô âm chỉ khi không còn lô thường: hàng trả giảm phần âm
    )
    .bind(productId, storeId, new Date().toISOString())
    .first<{ id: number; unit_cost: number }>();
}

posReturnRoutes.post("/pos/quick-return", requirePerm("pos.return"), async (c) => {
  const body = await parseBody(c, quickSchema);
  const db = c.env.DB;
  const user = c.get("user");
  const done = async (id: number, status: 200 | 201) => c.json(await getOrderFull(c, id), status);

  let existing = await db.prepare(`SELECT id, status, created_at FROM orders WHERE client_uuid = ?`).bind(body.clientUuid).first<{ id: number; status: string; created_at: string }>();
  if (existing && existing.status === "draft" && Date.parse(existing.created_at) < Date.now() - 120_000) {
    await retireStaleDraft(db, existing.id);
    existing = null;
  }
  if (existing && existing.status === "completed") return done(existing.id, 200);
  if (existing) throw conflict("order_in_progress", "Phiếu đang xử lý hoặc đã huỷ, vui lòng tạo phiếu mới với clientUuid khác");

  const shift = await openShiftOf(db, user.id);
  if (!shift) throw conflict("no_open_shift", "Cần mở ca để trả hàng (tiền hoàn đi qua két của ca)");
  const storeId = shift.store_id as number;
  await assertPeriodOpen(db, new Date(), "trả hàng");

  const customer = body.customerId ? await db.prepare(`SELECT id, customer_group_id FROM customers WHERE id = ? AND active = 1`).bind(body.customerId).first<any>() : null;
  if (body.customerId && !customer) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng");

  // Giá hoàn = giá bán HIỆN HÀNH (nhóm giá của khách); thu ngân chỉ được sửa giảm
  type Item = { productId: number; unit: string; qtyMilli: number; unitPrice: number; priceListId: number; listGross: number; lineTotal: number; restock: boolean; lotId: number | null; unitCost: number; cost: number };
  const items: Item[] = [];
  for (const l of body.lines) {
    const { factor } = await unitFactor(db, l.productId, l.unit);
    const qtyMilli = Math.round(l.qty * factor);
    if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng không hợp lệ");
    const cur = await resolvePrice(db, l.productId, { channel: "pos", customerGroupId: customer?.customer_group_id, customerId: customer?.id });
    if (l.unitPrice != null && l.unitPrice > cur.unitPrice)
      throw new AppError(422, "price_above_current", "Giá hoàn không được cao hơn giá bán hiện hành", { productId: l.productId, current: cur.unitPrice, requested: l.unitPrice });
    const price = l.unitPrice ?? cur.unitPrice;
    const lot = await nearestLot(db, l.productId, storeId);
    // Giá vốn tham chiếu: lô nhận hàng; chưa có lô nào thì lấy lô nhập gần nhất (mọi trạng thái), cuối cùng 0
    const unitCost = lot?.unit_cost ?? (await db.prepare(`SELECT unit_cost FROM lots WHERE product_id = ? ORDER BY received_at DESC, id DESC LIMIT 1`).bind(l.productId).first<{ unit_cost: number }>())?.unit_cost ?? 0;
    items.push({
      productId: l.productId, unit: l.unit, qtyMilli, unitPrice: price, priceListId: cur.priceListId, listGross: lineAmount(cur.unitPrice, qtyMilli),
      lineTotal: lineAmount(price, qtyMilli), restock: l.restock, lotId: l.restock ? lot?.id ?? null : null, unitCost,
      cost: allocationCost([{ lotId: lot?.id ?? 0, qtyMilli, unitCost }]),
    });
  }
  const total = items.reduce((s, i) => s + i.lineTotal, 0);
  const costTotal = items.reduce((s, i) => s + i.cost, 0);
  if (total <= 0) throw new AppError(422, "invalid_amount", "Giá trị hàng trả phải lớn hơn 0");
  if (total > MAX_VND) throw new AppError(422, "invalid_amount", "Giá trị hàng trả quá lớn");
  const fundId = await fundFor(db, storeId, body.refundMethod, shift);

  // Mọi phiếu trả nhanh đều cần quản lý duyệt (quản lý/chủ có approvals.decide tự lập, vẫn bắt buộc lý do + ghi nhật ký)
  let approvalUsed: number | null = null;
  if (!can(user.role, "approvals.decide")) {
    const hash = await sha256({
      k: "quick_return", c: body.customerId ?? null, m: body.refundMethod, r: body.reason, t: total,
      l: items.map((i) => [i.productId, i.unit, i.qtyMilli, i.unitPrice, i.restock]).sort((a, b) => Number(a[0]) - Number(b[0]) || String(a[1]).localeCompare(String(b[1])) || Number(a[2]) - Number(b[2])),
    });
    approvalUsed = await requireDocApproval(c, "order.quick_return", body.approvalId, hash, ["quick_return"], { total, customerId: body.customerId ?? null, reason: body.reason, lines: items.length }, "trả hàng nhanh");
  }

  const code = await nextCode(db, PREFIX.return);
  const note = `Trả hàng nhanh: ${body.reason}`.slice(0, 500);
  let retId: number;
  try {
    const r = await db
      .prepare(`INSERT INTO orders(code, client_uuid, channel, kind, store_id, shift_id, customer_id, status, note, created_by) VALUES (?,?,?,'return',?,?,?,'draft',?,?)`)
      .bind(code, body.clientUuid, "pos", storeId, shift.id, body.customerId ?? null, note, user.id)
      .run();
    retId = r.meta.last_row_id as number;
  } catch (e) {
    const again = await db.prepare(`SELECT id FROM orders WHERE client_uuid = ?`).bind(body.clientUuid).first<{ id: number }>();
    if (again) return done(again.id, 200);
    throw e;
  }
  const nowIso = new Date().toISOString();
  try {
    const stmts: D1PreparedStatement[] = [
      assertStmt(db, "order.quick_return.shift", `SELECT status = 'open' FROM shifts WHERE id = ?`, [shift.id]),
      assertStmt(db, "order.quick_return.period", `SELECT NOT EXISTS (SELECT 1 FROM periods WHERE period = ? AND locked_at IS NOT NULL)`, [vnPeriod(new Date())]),
      onceStmt(db, "order.quick_return", retId),
      ...(approvalUsed
        ? [assertStmt(db, "order.quick_return.approval", `SELECT status = 'approved' AND ref_id IS NULL FROM approvals WHERE id = ?`, [approvalUsed]), onceStmt(db, "order.quick_return.approval", approvalUsed)]
        : []),
    ];
    let lotSeq = 0;
    for (const it of items) {
      const row = await db
        .prepare(`INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, price_list_id, discount, line_total, cost_amount) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`)
        .bind(retId, it.productId, it.unit, it.qtyMilli, it.unitPrice, it.priceListId, Math.max(0, it.listGross - it.lineTotal), it.lineTotal, it.cost)
        .first<{ id: number }>();
      const lineId = row!.id;
      if (!it.restock) continue; // hao hụt: không nhập kho (báo cáo ghi vào hao hụt theo giá vốn dòng)
      if (it.lotId) {
        stmts.push(
          assertStmt(db, "order.quick_return.lot", `SELECT status = 'active' FROM lots WHERE id = ?`, [it.lotId]),
          db.prepare(`INSERT INTO order_line_lots(order_line_id, lot_id, qty_milli, unit_cost) VALUES (?,?,?,?)`).bind(lineId, it.lotId, it.qtyMilli, it.unitCost),
          ...moveStatements(db, it.productId, [{ lotId: it.lotId, qtyMilli: it.qtyMilli, unitCost: it.unitCost }], 1, "return", "order", retId, user.id),
        );
      } else {
        // Chưa có lô nào nhận được: tạo lô mới (cùng batch) ở vị trí bán được đầu tiên của cửa hàng
        const loc = await db.prepare(`SELECT id FROM locations WHERE store_id = ? AND sellable = 1 ORDER BY id LIMIT 1`).bind(storeId).first<{ id: number }>();
        if (!loc) throw new AppError(422, "no_location", "Chưa có vị trí kho bán được để nhập lại hàng trả");
        const lotCode = `TH-${code}-${++lotSeq}`;
        stmts.push(
          db.prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (?,?,?,?,?,?,?)`).bind(lotCode, it.productId, loc.id, nowIso, it.unitCost, it.qtyMilli, it.qtyMilli),
          db.prepare(`INSERT INTO order_line_lots(order_line_id, lot_id, qty_milli, unit_cost) SELECT ?, id, ?, ? FROM lots WHERE lot_code = ?`).bind(lineId, it.qtyMilli, it.unitCost, lotCode),
          db
            .prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id) SELECT id, ?, ?, ?, 'return', 'order', ?, ? FROM lots WHERE lot_code = ?`)
            .bind(it.productId, it.qtyMilli, it.unitCost, retId, user.id, lotCode),
        );
      }
    }
    stmts.push(
      db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status) VALUES (?,?,?,?,?, 'confirmed')`).bind(retId, body.refundMethod, -total, fundId, "quick_return"),
      db
        .prepare(`UPDATE orders SET status='completed', subtotal=?, total=?, cost_total=?, paid_total=?, completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='draft'`)
        .bind(total, total, costTotal, total, retId),
      ...(approvalUsed ? [db.prepare(`UPDATE approvals SET ref_type='order', ref_id=? WHERE id=? AND ref_id IS NULL`).bind(String(retId), approvalUsed)] : []),
      auditStmt(c, {
        action: "order.quick_return", entity: "order", entityId: retId,
        after: { code, total, refundMethod: body.refundMethod, customerId: body.customerId ?? null, approvalId: approvalUsed, shiftId: shift.id, lines: items.map((i) => ({ productId: i.productId, qtyMilli: i.qtyMilli, unitPrice: i.unitPrice, restock: i.restock })) },
        reason: body.reason,
      }),
    );
    await db.batch(stmts);
  } catch (e) {
    await db.prepare(`DELETE FROM order_lines WHERE order_id = ? AND (SELECT status FROM orders WHERE id = ?) = 'draft'`).bind(retId, retId).run();
    await db.prepare(`UPDATE orders SET status='cancelled' WHERE id=? AND status='draft'`).bind(retId).run();
    if (/state_changed/.test(String((e as Error)?.message))) {
      if (!(await db.prepare(`SELECT 1 AS x FROM shifts WHERE id = ? AND status = 'open'`).bind(shift.id).first())) throw conflict("shift_closed", "Ca bán hàng vừa được chốt — mở ca mới để trả hàng");
      throw conflict("state_changed", "Dữ liệu vừa thay đổi (phiếu duyệt đã dùng, lô không còn hoạt động hoặc kỳ vừa khoá) — thử lại");
    }
    if (/already_done|UNIQUE constraint failed: once_keys/.test(String((e as Error)?.message))) throw conflict("already_done", "Phiếu duyệt đã được dùng cho một phiếu trả khác");
    throw e;
  }
  return done(retId, 201);
});

// ===================== Sửa chi tiết hoá đơn đã lập (sửa trực tiếp, giữ nguyên mã đơn & mã hoá đơn) =====================

const correctSchema = z.object({
  clientUuid: z.string().min(8).max(64),
  reason: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        unit: z.string().min(1).max(20),
        qty: z.number().positive().max(MAX_QTY),
        originalLineId: z.number().int().positive().optional(), // dòng của đơn cũ: giữ giá (và giảm giá theo tỷ lệ) của dòng đó
        unitPrice: z.number().int().min(0).max(MAX_VND).optional(), // VND / đơn vị chính — chủ được sửa tăng/giảm; quản lý chỉ giảm; dòng 0đ có thể điền giá mới
        unitPricePerUnit: z.number().int().min(0).max(MAX_VND).optional(), // VND / đơn vị bán của dòng (l.unit) — ưu tiên dùng để tính chính xác thành tiền = giá × SL bán
      }),
    )
    .min(1)
    .max(200),
  refundMethod: z.enum(METHODS).default("cash"), // hình thức hoàn phần chênh khi đơn mới nhỏ hơn tiền đã thu trực tiếp
  payments: z.array(z.object({ method: z.enum(METHODS), amount: z.number().int().positive().max(MAX_VND), ref: z.string().max(100).optional() })).max(10).default([]), // khách trả thêm
  credit: z.boolean().optional(), // ghi nợ phần chưa thanh toán trên đơn (cần đơn có gắn khách hàng)
  approvalId: z.number().int().positive().optional(),
});

posReturnRoutes.post("/orders/:id/correct", requirePerm("orders.edit", "pos.sell", "pos.return"), async (c) => {
  const origId = Number(c.req.param("id"));
  if (!Number.isInteger(origId) || origId <= 0) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  const body = await parseBody(c, correctSchema);
  const db = c.env.DB;
  const user = c.get("user");
  const uuidKey = `${origId}:${body.clientUuid}`;
  const done = async (status: 200 | 201, extra: object = {}) =>
    c.json({ sale: await getOrderFull(c, origId), return: null, inPlace: true, ...extra }, status);

  // Idempotent theo (origId, clientUuid) qua once_keys
  const seenUuid = await db.prepare(`SELECT 1 AS x FROM once_keys WHERE scope = 'order.correct.uuid' AND key = ?`).bind(uuidKey).first();
  if (seenUuid) return done(200, { replay: true });

  const orig = await db.prepare(`SELECT * FROM orders WHERE id = ?`).bind(origId).first<any>();
  if (!orig) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  if (orig.kind !== "sale" || orig.status !== "completed") throw conflict("not_correctable", "Chỉ sửa được đơn bán đã hoàn tất");
  if (orig.channel !== "pos" || orig.source || orig.pos_shift_id) throw conflict("not_correctable", "Chỉ sửa hoá đơn bán tại quầy POS (đơn giao hàng/online/sỉ có luồng riêng)");
  if (await db.prepare(`SELECT 1 AS x FROM orders WHERE original_order_id = ? AND kind = 'return' AND status = 'completed' LIMIT 1`).bind(origId).first())
    throw conflict("not_correctable", "Đơn đã có phiếu trả hàng — không sửa trực tiếp được");
  if (await db.prepare(`SELECT 1 AS x FROM orders WHERE corrected_from_order_id = ? AND status <> 'cancelled' LIMIT 1`).bind(origId).first())
    throw conflict("not_correctable", "Đơn cũ đã được thay thế bởi đơn mới — hãy sửa trên đơn thay thế");
  if (await db.prepare(`SELECT 1 AS x FROM order_discounts WHERE order_id = ? LIMIT 1`).bind(origId).first())
    throw conflict("promo_order_no_correct", "Đơn có khuyến mãi / voucher / điểm đổi không sửa được — dùng Trả hàng rồi bán đơn mới");
  if (await db.prepare(`SELECT 1 AS x FROM order_deposits WHERE order_id = ? LIMIT 1`).bind(origId).first())
    throw conflict("preorder_no_correct", "Đơn đặt trước (có cọc) không sửa được — dùng Trả hàng để hoàn đủ tiền");
  // Kỳ của đơn gốc và kỳ hiện tại đều phải mở
  const origWhen = orig.completed_at ?? orig.created_at;
  await assertPeriodOpen(db, origWhen, "sửa hoá đơn");
  await assertPeriodOpen(db, new Date(), "sửa hoá đơn");
  const shift = await openShiftOf(db, user.id);
  const storeId = shift ? (shift.store_id as number) : (orig.store_id as number);

  // 1) Đọc hiện trạng dòng hàng + lô đã xuất + thu khác của đơn gốc
  const origLines = (
    await db
      .prepare(`SELECT ol.*, p.name AS product_name, p.base_unit FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id = ? ORDER BY ol.id`)
      .bind(origId)
      .all<any>()
  ).results;
  const origLineLots = (
    await db
      .prepare(`SELECT oll.order_line_id, ol.product_id, oll.lot_id, oll.qty_milli, oll.unit_cost FROM order_line_lots oll JOIN order_lines ol ON ol.id = oll.order_line_id WHERE ol.order_id = ? ORDER BY oll.id`)
      .bind(origId)
      .all<{ order_line_id: number; product_id: number; lot_id: number; qty_milli: number; unit_cost: number }>()
  ).results;
  const oldCharges = (await db.prepare(`SELECT charge_type_id, name, amount, refunded_amount FROM order_charges WHERE order_id = ? ORDER BY id`).bind(origId).all<any>()).results;
  const chargesTotal = oldCharges.reduce((s, x) => s + (x.amount - x.refunded_amount), 0);
  const oldLinesSum = origLines.reduce((s, l) => s + Number(l.line_total ?? 0), 0);
  if (oldLinesSum + chargesTotal !== orig.total)
    throw conflict("not_correctable", "Dữ liệu đơn không khớp (đã có điều chỉnh) — không sửa tự động được");

  // 2) Tính dòng hàng mới: giữ nguyên mã đơn & mã dòng nếu khớp originalLineId;
  //    dòng chờ giá (0đ) giữ 0đ hoặc điền giá mới (cần sales.price_edit);
  //    dòng đã có giá (>0): chủ cửa hàng (owner) được sửa tăng/giảm, quản lý chỉ được giảm.
  const customer = orig.customer_id
    ? await db.prepare(`SELECT id, customer_group_id, name, tax_code, billing_address, email, payment_terms_days FROM customers WHERE id = ?`).bind(orig.customer_id).first<any>()
    : null;
  const vatLock = await posVatLockBp(db, orig.customer_id ?? null);
  const isOwner = user.role === "owner";
  type Item = {
    updateLineId: number | null;
    productId: number;
    unit: string;
    qtyMilli: number;
    unitPrice: number;
    priceListId: number | null;
    discount: number;
    lineTotal: number;
    vatRateBp: number;
    vatAmount: number;
  };
  const usedOrigIds = new Set<number>();
  const items: Item[] = [];
  for (const l of body.lines) {
    const { factor } = await unitFactor(db, l.productId, l.unit);
    const qtyMilli = Math.round(l.qty * factor);
    if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng không hợp lệ");
    let basePrice: number;
    let priceListId: number | null;
    let keptDiscount = 0;
    let origVatBp = 0;
    let updateLineId: number | null = null;
    let origLine: any = null;
    if (l.originalLineId) {
      const ol = origLines.find((x) => x.id === l.originalLineId);
      if (!ol || ol.product_id !== l.productId)
        throw new AppError(422, "line_mismatch", "Dòng giữ giá không thuộc đơn cũ hoặc khác mặt hàng", { originalLineId: l.originalLineId });
      origLine = ol;
      basePrice = ol.unit_price;
      priceListId = ol.price_list_id;
      keptDiscount = Math.round((ol.discount * qtyMilli) / ol.qty_milli);
      origVatBp = Number(ol.vat_rate_bp ?? 0);
      if (!usedOrigIds.has(ol.id)) {
        usedOrigIds.add(ol.id);
        updateLineId = ol.id;
      }
    } else {
      try {
        const cur = await resolvePrice(db, l.productId, { channel: "pos", customerGroupId: customer?.customer_group_id, customerId: customer?.id });
        basePrice = cur.unitPrice;
        priceListId = cur.priceListId;
      } catch (e) {
        if (e instanceof AppError && e.code === "no_price" && (l.unitPrice != null || l.unitPricePerUnit != null)) {
          basePrice = 0;
          priceListId = null;
        } else throw e;
      }
    }
    let price: number;
    let gross: number;
    if (l.unitPricePerUnit != null) {
      const basePerUnit = Math.round((basePrice * factor) / 1000);
      if (basePrice === 0) {
        if (l.unitPricePerUnit > 0 && !can(user.role, "sales.price_edit"))
          throw forbidden("price_edit_forbidden", "Điền giá cho dòng chờ giá cần quyền Sửa giá bán (chủ cửa hàng hoặc quản lý)");
      } else if (l.unitPricePerUnit > basePerUnit && !isOwner) {
        throw new AppError(422, "price_above_current", "Giá không được cao hơn giá hiện hành (hoặc giá cũ của dòng giữ nguyên)", { productId: l.productId, base: basePerUnit, requested: l.unitPricePerUnit });
      }
      price = factor === 1000 ? l.unitPricePerUnit : Math.round((l.unitPricePerUnit * 1000) / factor);
      gross = Math.round(l.unitPricePerUnit * l.qty);
    } else if (l.unitPrice != null) {
      if (basePrice === 0) {
        if (l.unitPrice > 0 && !can(user.role, "sales.price_edit"))
          throw forbidden("price_edit_forbidden", "Điền giá cho dòng chờ giá cần quyền Sửa giá bán (chủ cửa hàng hoặc quản lý)");
      } else if (l.unitPrice > basePrice && !isOwner) {
        throw new AppError(422, "price_above_current", "Giá không được cao hơn giá hiện hành (hoặc giá cũ của dòng giữ nguyên)", { productId: l.productId, base: basePrice, requested: l.unitPrice });
      }
      price = l.unitPrice;
      gross = lineAmount(price, qtyMilli);
    } else {
      price = basePrice;
      gross = origLine && origLine.unit === l.unit && qtyMilli === origLine.qty_milli
        ? Math.max(0, Number(origLine.line_total ?? 0) - Number(origLine.vat_amount ?? 0) + Number(origLine.discount ?? 0))
        : lineAmount(price, qtyMilli);
    }
    const discount = Math.min(keptDiscount, gross);
    const lineTotal = gross - discount;
    const vatRateBp = vatLock ?? origVatBp;
    const vatAmount = vatAmountOf(lineTotal, vatRateBp);
    items.push({ updateLineId, productId: l.productId, unit: l.unit, qtyMilli, unitPrice: price, priceListId, discount, lineTotal, vatRateBp, vatAmount });
  }
  const removedLineIds = origLines.filter((ol) => !usedOrigIds.has(ol.id)).map((ol) => ol.id as number);
  const goodsTotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const subtotal = items.reduce((s, i) => s + i.lineTotal + i.discount, 0);
  const vatTotal = items.reduce((s, i) => s + i.vatAmount, 0);
  const newTotal = goodsTotal + vatTotal + chargesTotal;

  // 3) Dòng tiền & công nợ (giữ nguyên mã hoá đơn HDB-... và ngày hoá đơn/hạn thanh toán gốc!)
  const oldPays = (await db.prepare(`SELECT id, method, amount, fund_id FROM payments WHERE order_id = ? AND status = 'confirmed' ORDER BY id`).bind(origId).all<any>()).results;
  if (oldPays.some((p) => p.method !== "credit" && !(METHODS as readonly string[]).includes(p.method)))
    throw conflict("not_correctable", "Đơn có hình thức thanh toán không sửa tự động được (COD/sàn)");
  const oldCashPaid = oldPays.filter((p) => p.method !== "credit").reduce((s, p) => s + Number(p.amount), 0);
  const oldCreditPaid = oldPays.filter((p) => p.method === "credit").reduce((s, p) => s + Number(p.amount), 0);

  const credInv = await creditInvoiceOf(db, origId);
  if (credInv) {
    if (!customer) throw conflict("credit_order_no_correct", "Đơn ghi nợ thiếu thông tin khách hàng — không sửa tự động được");
    if (credInv.einvoice_status === "issued" || credInv.einvoice_status === "queued")
      throw conflict("credit_order_no_correct", "Hoá đơn đã phát hành HĐĐT — không sửa tự động được, hãy lập chứng từ điều chỉnh");
    const hasAlloc = await db
      .prepare(
        `SELECT 1 AS x FROM debt_allocations x
           LEFT JOIN debt_payments xp ON xp.id = x.payment_id
           LEFT JOIN debt_adjustments xd ON xd.id = x.adjustment_id
          WHERE x.invoice_id = ? AND (xp.status = 'posted' OR xd.status = 'posted') LIMIT 1`,
      )
      .bind(credInv.id)
      .first();
    if (hasAlloc) throw conflict("credit_order_no_correct", "Hoá đơn ghi nợ đã có phiếu thu / cấn trừ công nợ — hãy dùng Trả hàng rồi lập đơn mới");
    if (oldCreditPaid <= 0 || credInv.os !== oldCreditPaid)
      throw conflict("credit_order_no_correct", "Hoá đơn ghi nợ đã có điều chỉnh công nợ — hãy dùng Trả hàng rồi lập đơn mới");
  } else if (oldCreditPaid > 0) {
    throw conflict("credit_order_no_correct", "Không tìm thấy hoá đơn ghi nợ gốc — không sửa tự động được");
  }
  if (oldCashPaid + oldCreditPaid !== orig.total)
    throw conflict("not_correctable", "Đơn chưa thu đủ hoặc có điều chỉnh tiền — không sửa tự động được");

  const carryTotal = Math.min(newTotal, oldCashPaid);
  const refundAmount = oldCashPaid - carryTotal;
  const extraDue = newTotal - carryTotal;
  let recorded: { method: Method; amount: number; ref?: string }[] = [];
  let change = 0;
  let creditAmount = 0;
  if (extraDue > 0) {
    const paid = body.payments.reduce((s, p) => s + p.amount, 0);
    if (body.credit) {
      if (!customer) throw new AppError(422, "customer_required", "Ghi nợ phần chênh lệch cần đơn hàng có gắn khách hàng");
      const creditCfg = await creditSettings(db);
      if (!creditCfg.enabled) throw conflict("credit_disabled", "Chưa bật bán nợ tại quầy (Cài đặt → Công nợ)");
      if (paid > extraDue) throw new AppError(422, "payment_mismatch", "Số tiền thanh toán vượt phần chênh lệch cần thu", { extraDue, paid });
      creditAmount = extraDue - paid;
      recorded = body.payments.map((p) => ({ ...p }));
    } else {
      if (paid < extraDue) throw new AppError(422, "payment_mismatch", "Khách chưa trả đủ phần chênh lệch", { extraDue, paid });
      const cashTotal = body.payments.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0);
      change = paid - extraDue;
      if (change > cashTotal) throw new AppError(422, "payment_mismatch", "Thanh toán vượt phần chênh lệch (chỉ tiền mặt được thối lại)", { extraDue, paid });
      recorded = body.payments.map((p) => ({ ...p }));
      let toCut = change;
      for (let i = recorded.length - 1; i >= 0 && toCut > 0; i--) {
        if (recorded[i].method !== "cash") continue;
        const cut = Math.min(recorded[i].amount, toCut);
        recorded[i].amount -= cut;
        toCut -= cut;
      }
    }
  } else if (body.payments.length || (body.credit && !credInv)) {
    throw new AppError(422, "payment_not_needed", "Không có phần chênh lệch khách phải trả, không nhập thanh toán", { extraDue });
  }

  // Ca bán hàng chỉ bắt buộc khi có dòng tiền mặt thu thêm / hoàn từ két
  const needsCashDrawer =
    (extraDue > 0 && recorded.some((p) => p.method === "cash" && p.amount > 0)) ||
    (refundAmount > 0 && body.refundMethod === "cash");
  if (needsCashDrawer && !shift) throw conflict("no_open_shift", "Cần mở ca để sửa hoá đơn có thu/hoàn tiền mặt (tiền chênh lệch đi qua két của ca)");

  const payFunds = new Map<string, number>();
  for (const p of recorded) if (p.amount > 0 && !payFunds.has(p.method)) payFunds.set(p.method, await fundFor(db, storeId, p.method, shift));
  const refundFund = refundAmount > 0 ? await fundFor(db, storeId, body.refundMethod, shift) : null;

  let newCreditInvCode: string | null = null;
  let creditTerms = 7;
  let origAddrText: string | null = null;
  if (creditAmount > 0 && customer && !credInv) {
    const creditCfg = await creditSettings(db);
    creditTerms = creditTermsDays(customer.payment_terms_days, creditCfg.defaultTermsDays);
    newCreditInvCode = await nextCode(db, "HDB");
    if (orig.address_id) {
      origAddrText = (await db.prepare(`SELECT address FROM customer_addresses WHERE id = ?`).bind(orig.address_id).first<{ address: string | null }>())?.address ?? null;
    }
  }
  const finalCreditCode = creditAmount > 0 ? (credInv?.code ?? newCreditInvCode) : null;

  // 4) Quyền + ngưỡng duyệt như Trả hàng (quản lý/chủ có approvals.decide tự làm)
  let approvalUsed: number | null = null;
  if (!can(user.role, "approvals.decide")) {
    const reasons = await returnApprovalReasons(db, orig, shift, [], orig.total);
    if (reasons.length) {
      const hash = await sha256({
        k: "correct", o: origId, m: body.refundMethod, r: body.reason, t: newTotal,
        l: items.map((i) => [i.productId, i.unit, i.qtyMilli, i.unitPrice, i.discount]).sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[2]) - Number(b[2])),
      });
      approvalUsed = await requireDocApproval(c, "order.correct", body.approvalId, hash, reasons, { originalOrderId: origId, oldTotal: orig.total, total: newTotal, newTotal, reason: body.reason }, "sửa hoá đơn");
    }
  }

  // 5) Kho: tái sử dụng đúng lô gốc đã xuất cho từng mặt hàng; phần tăng lấy FEFO (hoặc lô âm), rồi tính chênh lệch ròng từng lô (stock_moves)
  const oldAllocsByProduct = new Map<number, LotAllocation[]>();
  for (const row of origLineLots) {
    const arr = oldAllocsByProduct.get(row.product_id) ?? [];
    arr.push({ lotId: row.lot_id, qtyMilli: row.qty_milli, unitCost: row.unit_cost });
    oldAllocsByProduct.set(row.product_id, arr);
  }
  const mergeLineAllocs = (arr: LotAllocation[]): LotAllocation[] => {
    const m = new Map<string, LotAllocation>();
    for (const a of arr) {
      const k = `${a.lotId}:${a.unitCost}`;
      const prev = m.get(k);
      if (prev) prev.qtyMilli += a.qtyMilli;
      else m.set(k, { lotId: a.lotId, qtyMilli: a.qtyMilli, unitCost: a.unitCost });
    }
    return [...m.values()];
  };

  const plan = async () => {
    const byProduct = new Map<number, number[]>();
    items.forEach((it, i) => byProduct.set(it.productId, [...(byProduct.get(it.productId) ?? []), i]));
    const lineAllocs: LotAllocation[][] = new Array(items.length);
    const productAllocs = new Map<number, LotAllocation[]>();
    for (const [pid, idxs] of byProduct) {
      const need = idxs.reduce((s, i) => s + items[i].qtyMilli, 0);
      const alloc: LotAllocation[] = [];
      let remaining = need;
      for (const a of oldAllocsByProduct.get(pid) ?? []) {
        if (remaining <= 0) break;
        const take = Math.min(a.qtyMilli, remaining);
        alloc.push({ lotId: a.lotId, unitCost: a.unitCost, qtyMilli: take });
        remaining -= take;
      }
      if (remaining > 0) alloc.push(...(await allocateForSale(db, pid, remaining, storeId)));
      productAllocs.set(pid, alloc);
      splitAlloc(alloc, idxs.map((i) => items[i].qtyMilli)).forEach((a, k) => (lineAllocs[idxs[k]] = mergeLineAllocs(a)));
    }
    const costs = lineAllocs.map((a) => allocationCost(a));
    if (items.some((it, i) => it.unitPrice > 0 && it.lineTotal < costs[i]) && !can(user.role, "approvals.decide"))
      throw new AppError(422, "correct_below_cost", "Giá dòng mới thấp hơn giá vốn — nhờ quản lý thực hiện");

    // Tính chênh lệch kho ròng theo từng (productId, lotId) để chỉ ghi thẻ kho cho phần tăng/giảm thực tế
    const stockDeltas: { pid: number; sign: 1 | -1; moveType: "sale" | "return"; alloc: LotAllocation }[] = [];
    const allPids = new Set<number>([...oldAllocsByProduct.keys(), ...byProduct.keys()]);
    for (const pid of allPids) {
      const oldMap = new Map<number, { qtyMilli: number; unitCost: number }>();
      for (const a of oldAllocsByProduct.get(pid) ?? []) {
        const prev = oldMap.get(a.lotId);
        if (prev) prev.qtyMilli += a.qtyMilli;
        else oldMap.set(a.lotId, { qtyMilli: a.qtyMilli, unitCost: a.unitCost });
      }
      const newMap = new Map<number, { qtyMilli: number; unitCost: number; deficit?: boolean }>();
      for (const a of productAllocs.get(pid) ?? []) {
        const prev = newMap.get(a.lotId);
        if (prev) {
          prev.qtyMilli += a.qtyMilli;
          if (a.deficit) {
            prev.deficit = true;
            prev.unitCost = a.unitCost;
          }
        } else {
          newMap.set(a.lotId, { qtyMilli: a.qtyMilli, unitCost: a.unitCost, deficit: a.deficit });
        }
      }
      const lotIds = new Set<number>([...oldMap.keys(), ...newMap.keys()]);
      for (const lotId of lotIds) {
        const oldE = oldMap.get(lotId);
        const newE = newMap.get(lotId);
        const delta = (newE?.qtyMilli ?? 0) - (oldE?.qtyMilli ?? 0);
        if (delta > 0 && newE) {
          stockDeltas.push({ pid, sign: -1, moveType: "sale", alloc: { lotId, qtyMilli: delta, unitCost: newE.unitCost, deficit: newE.deficit } });
        } else if (delta < 0 && oldE) {
          stockDeltas.push({ pid, sign: 1, moveType: "return", alloc: { lotId, qtyMilli: -delta, unitCost: oldE.unitCost } });
        }
      }
    }
    return { lineAllocs, costs, stockDeltas };
  };
  let p = await plan();

  // 6) MỘT batch nguyên tử cập nhật trực tiếp đơn gốc + dòng hàng + chênh lệch kho + hoá đơn công nợ gốc + nhật ký kiểm toán
  const commit = async () => {
    const saleCost = p.costs.reduce((s, x) => s + x, 0);
    const stmts: D1PreparedStatement[] = [
      ...(shift ? [assertStmt(db, "order.correct.shift", `SELECT status = 'open' FROM shifts WHERE id = ?`, [shift.id])] : []),
      assertStmt(db, "order.correct.period", `SELECT NOT EXISTS (SELECT 1 FROM periods WHERE period IN (?,?) AND locked_at IS NOT NULL)`, [vnPeriod(new Date(origWhen)), vnPeriod(new Date())]),
      assertStmt(db, "order.correct.state", `SELECT status = 'completed' AND kind = 'sale' AND total = ? AND cost_total = ? FROM orders WHERE id = ?`, [orig.total, orig.cost_total ?? 0, origId]),
      assertStmt(db, "order.correct.no_return", `SELECT NOT EXISTS (SELECT 1 FROM orders WHERE original_order_id = ? AND kind = 'return' AND status = 'completed')`, [origId]),
      assertStmt(db, "order.correct.lines_cnt", `SELECT COUNT(*) = ? FROM order_lines WHERE order_id = ?`, [origLines.length, origId]),
      onceStmt(db, "order.correct.uuid", uuidKey),
      ...(approvalUsed
        ? [assertStmt(db, "order.correct.approval_ok", `SELECT status = 'approved' AND ref_id IS NULL FROM approvals WHERE id = ?`, [approvalUsed]), onceStmt(db, "order.correct.approval", approvalUsed)]
        : []),
    ];

    if (credInv) {
      stmts.push(
        assertStmt(
          db,
          "order.correct.credit_os",
          `SELECT (${INVOICE_OUTSTANDING_SQL}) = ? AND einvoice_status NOT IN ('issued','queued') FROM invoices i WHERE i.id = ? AND i.status = 'open'`,
          [oldCreditPaid, credInv.id],
        ),
        assertStmt(
          db,
          "order.correct.credit_no_alloc",
          `SELECT NOT EXISTS (SELECT 1 FROM debt_allocations x LEFT JOIN debt_payments xp ON xp.id = x.payment_id LEFT JOIN debt_adjustments xd ON xd.id = x.adjustment_id WHERE x.invoice_id = ? AND (xp.status = 'posted' OR xd.status = 'posted'))`,
          [credInv.id],
        ),
      );
    }

    // Dọn order_line_lots cũ trước khi cập nhật/xoá dòng hàng
    stmts.push(db.prepare(`DELETE FROM order_line_lots WHERE order_line_id IN (SELECT id FROM order_lines WHERE order_id = ?)`).bind(origId));

    // Xoá các dòng bị bỏ (dọn trước dòng tham chiếu trên hoá đơn chưa phát hành / điều chỉnh giá nếu có)
    for (const delId of removedLineIds) {
      stmts.push(
        db.prepare(`DELETE FROM invoice_lines WHERE order_line_id = ?`).bind(delId),
        db.prepare(`DELETE FROM order_price_adjustment_items WHERE order_line_id = ?`).bind(delId),
        db.prepare(`DELETE FROM order_lines WHERE id = ? AND order_id = ?`).bind(delId, origId),
      );
    }

    // Cập nhật tại chỗ các dòng giữ lại + chèn các dòng mới thêm
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.updateLineId != null) {
        stmts.push(
          db
            .prepare(`UPDATE order_lines SET unit=?, qty_milli=?, unit_price=?, price_list_id=?, discount=?, line_total=?, cost_amount=?, vat_rate_bp=?, vat_amount=? WHERE id=? AND order_id=?`)
            .bind(it.unit, it.qtyMilli, it.unitPrice, it.priceListId, it.discount, it.lineTotal + it.vatAmount, p.costs[i], it.vatRateBp, it.vatAmount, it.updateLineId, origId),
        );
        for (const a of p.lineAllocs[i]) {
          stmts.push(db.prepare(`INSERT INTO order_line_lots(order_line_id, lot_id, qty_milli, unit_cost) VALUES (?,?,?,?)`).bind(it.updateLineId, a.lotId, a.qtyMilli, a.unitCost));
        }
      } else {
        stmts.push(
          db
            .prepare(`INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, price_list_id, discount, line_total, cost_amount, vat_rate_bp, vat_amount) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(origId, it.productId, it.unit, it.qtyMilli, it.unitPrice, it.priceListId, it.discount, it.lineTotal + it.vatAmount, p.costs[i], it.vatRateBp, it.vatAmount),
        );
        for (const a of p.lineAllocs[i]) {
          stmts.push(
            db
              .prepare(`INSERT INTO order_line_lots(order_line_id, lot_id, qty_milli, unit_cost) SELECT MAX(id), ?, ?, ? FROM order_lines WHERE order_id = ?`)
              .bind(a.lotId, a.qtyMilli, a.unitCost, origId),
          );
        }
      }
    }

    // Ghi chênh lệch tồn kho (nhập lại phần giảm trước, xuất phần tăng sau để tránh chạm CHECK tồn âm trên lô thường)
    for (const d of p.stockDeltas.filter((x) => x.sign === 1)) {
      stmts.push(...moveStatements(db, d.pid, [d.alloc], 1, d.moveType, "order", origId, user.id));
    }
    for (const d of p.stockDeltas.filter((x) => x.sign === -1)) {
      stmts.push(...moveStatements(db, d.pid, [d.alloc], -1, d.moveType, "order", origId, user.id));
    }

    // Dòng tiền trực tiếp (tiền mặt/CK/QR/thẻ): ghi nhận phần chênh lệch thu thêm hoặc hoàn lại gắn đúng ca hiện tại (refund_shift_id)
    if (refundAmount > 0) {
      stmts.push(
        db
          .prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status, refund_shift_id) VALUES (?,?,?,?,?, 'confirmed', ?)`)
          .bind(origId, body.refundMethod, -refundAmount, refundFund, "correct-refund", body.refundMethod === "cash" ? (shift?.id ?? null) : null),
      );
    }
    for (const r of recorded) {
      if (r.amount > 0) {
        stmts.push(
          db
            .prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status, refund_shift_id) VALUES (?,?,?,?,?, 'confirmed', ?)`)
            .bind(origId, r.method, r.amount, payFunds.get(r.method)!, r.ref ?? "correct-extra", r.method === "cash" ? (shift?.id ?? null) : null),
        );
      }
    }

    // Hoá đơn công nợ: giữ nguyên mã HDB-..., issue_date và due_date gốc!
    const invVatBp = vatTotal > 0 ? (items.find((it) => it.vatAmount > 0 && it.vatRateBp > 0)?.vatRateBp ?? 0) : 0;
    if (credInv) {
      if (creditAmount > 0) {
        const newInvTotal = creditAmount + (credInv.paid_at_sale ?? 0);
        const newInvVat = vatTotal > 0 ? Math.min(vatTotal, newInvTotal) : 0;
        const newInvSub = newInvTotal - newInvVat;
        stmts.push(
          db
            .prepare(`UPDATE invoices SET subtotal=?, vat_rate_bp=?, vat_amount=?, total=?, vat_by_line=0 WHERE id=? AND einvoice_status NOT IN ('issued','queued')`)
            .bind(newInvSub, newInvVat > 0 ? invVatBp : 0, newInvVat, newInvTotal, credInv.id),
          db.prepare(`DELETE FROM invoice_lines WHERE invoice_id = ?`).bind(credInv.id),
          db.prepare(`DELETE FROM payments WHERE order_id = ? AND method = 'credit' AND status = 'confirmed'`).bind(origId),
          db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status) VALUES (?, 'credit', ?, NULL, NULL, 'confirmed')`).bind(origId, creditAmount),
        );
      } else {
        stmts.push(
          db.prepare(`UPDATE invoices SET status = 'cancelled' WHERE id = ? AND einvoice_status NOT IN ('issued','queued')`).bind(credInv.id),
          db.prepare(`DELETE FROM payments WHERE order_id = ? AND method = 'credit' AND status = 'confirmed'`).bind(origId),
        );
      }
    } else if (creditAmount > 0 && customer && newCreditInvCode) {
      stmts.push(
        db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status) VALUES (?, 'credit', ?, NULL, NULL, 'confirmed')`).bind(origId, creditAmount),
        creditInvoiceStmt(db, {
          code: newCreditInvCode,
          orderId: origId,
          customerId: customer.id,
          customerName: customer.name,
          amount: creditAmount,
          termsDays: creditTerms,
          userId: user.id,
          soldDate: vnDate(new Date(origWhen)),
          addressId: orig.address_id ?? null,
          buyerTaxCode: customer.tax_code ?? null,
          buyerAddress: customer.billing_address ?? origAddrText ?? null,
          buyerEmail: customer.email ?? null,
          vatRateBp: invVatBp,
          vatAmount: vatTotal,
          note: `Bán nợ cho đơn ${orig.code}`,
        }),
      );
    }

    // Đồng bộ điểm tích luỹ của khách hàng theo giá trị mới của đơn (chưa kể thu khác):
    // tăng giá trị → cộng thêm điểm; giảm giá trị → thu hồi điểm (kẹp không âm, khớp invLoyalty & reversalStatements khi huỷ).
    if (customer) {
      const led = await db
        .prepare(
          `SELECT COALESCE(SUM(points), 0) AS net,
                  COALESCE(SUM(CASE WHEN kind = 'earn' THEN 1 ELSE 0 END), 0) AS had_earn
             FROM loyalty_ledger WHERE order_id = ?`,
        )
        .bind(origId)
        .first<{ net: number; had_earn: number }>();
      const curNet = led?.net ?? 0;
      const hadEarn = (led?.had_earn ?? 0) > 0;
      const newPayable = Math.max(0, newTotal - chargesTotal);
      const oldPayable = Math.max(0, (orig.total ?? 0) - chargesTotal);
      const lcfg = await loyaltyConfig(db);
      let targetPts = curNet;
      if (lcfg.enabled) {
        const computed = await earnFor(db, newPayable, customer.id);
        if (hadEarn || computed > 0) targetPts = computed;
      } else if (hadEarn && curNet > 0 && newPayable < oldPayable) {
        targetPts = oldPayable > 0 ? Math.floor((curNet * newPayable) / oldPayable) : 0;
      }
      const ptsDelta = targetPts - curNet;
      if (ptsDelta > 0) {
        stmts.push(...pointsStmts(db, { sql: "?", bind: origId }, customer.id, "earn", ptsDelta, `Tích thêm điểm do sửa hoá đơn ${orig.code}`, user.id));
      } else if (ptsDelta < 0) {
        const bal = (await db.prepare(`SELECT points FROM customers WHERE id = ?`).bind(customer.id).first<{ points: number }>())?.points ?? 0;
        const rev = Math.min(-ptsDelta, bal);
        if (rev > 0) {
          stmts.push(...pointsStmts(db, { sql: "?", bind: origId }, customer.id, "reverse", -rev, `Thu hồi điểm do sửa hoá đơn ${orig.code}`, user.id, true));
        }
      }
    }

    // Cập nhật tổng đơn gốc (giữ nguyên code, created_at, completed_at, address_id, source_code, shift_id, người bán gốc)
    stmts.push(
      db
        .prepare(`UPDATE orders SET subtotal=?, discount=?, total=?, cost_total=?, paid_total=?, charges_total=?, seller_id=COALESCE(seller_id, created_by) WHERE id=? AND status='completed'`)
        .bind(subtotal, subtotal - goodsTotal, newTotal, saleCost, newTotal - creditAmount, chargesTotal, origId),
      ...(approvalUsed ? [db.prepare(`UPDATE approvals SET ref_type='order', ref_id=? WHERE id=? AND ref_id IS NULL`).bind(String(origId), approvalUsed)] : []),
      auditStmt(c, {
        action: "order.correct",
        entity: "order",
        entityId: origId,
        before: {
          code: orig.code,
          total: orig.total,
          creditAmount: oldCreditPaid,
          lines: origLines.map((l) => ({ productId: l.product_id, name: l.product_name, unit: l.unit, qtyMilli: l.qty_milli, unitPrice: l.unit_price, lineTotal: l.line_total })),
        },
        after: {
          code: orig.code,
          inPlace: true,
          oldTotal: orig.total,
          newTotal,
          refundAmount,
          extraDue: Math.max(0, extraDue),
          creditAmount,
          creditInvoiceCode: finalCreditCode,
          change,
          refundMethod: body.refundMethod,
          approvalId: approvalUsed,
          shiftId: shift?.id ?? null,
          lines: items.map((it) => ({ productId: it.productId, unit: it.unit, qtyMilli: it.qtyMilli, unitPrice: it.unitPrice, lineTotal: it.lineTotal + it.vatAmount })),
        },
        reason: body.reason,
      }),
    );
    await db.batch(stmts);
  };

  try {
    try {
      await commit();
    } catch (e) {
      if (!isCheckFail(e)) throw e;
      p = await plan(); // tồn vừa đổi: phân bổ lại 1 lần
      await commit();
    }
  } catch (e) {
    const msg = String((e as Error)?.message ?? "");
    if (/UNIQUE constraint failed: once_keys/.test(msg)) {
      if (await db.prepare(`SELECT 1 AS x FROM once_keys WHERE scope = 'order.correct.uuid' AND key = ?`).bind(uuidKey).first()) {
        return done(200, { replay: true });
      }
      throw conflict("already_done", "Phiếu duyệt đã được sử dụng");
    }
    if (/state_changed/.test(msg)) {
      if (shift && !(await db.prepare(`SELECT 1 AS x FROM shifts WHERE id = ? AND status = 'open'`).bind(shift.id).first()))
        throw conflict("shift_closed", "Ca bán hàng vừa được chốt — mở ca mới để sửa hoá đơn");
      throw conflict("state_changed", "Đơn vừa được sửa/trả bởi thao tác khác, hoặc kỳ vừa khoá — tải lại và thử lại");
    }
    if (isCheckFail(e)) throw conflict("insufficient_stock", "Không đủ tồn khả dụng (tồn vừa thay đổi), vui lòng thử lại");
    throw e;
  }
  return done(201, {
    oldTotal: orig.total,
    newTotal,
    refundAmount,
    extraDue: Math.max(0, extraDue),
    change,
    ...(creditAmount > 0 ? { creditAmount, creditInvoiceCode: finalCreditCode } : {}),
  });
});
