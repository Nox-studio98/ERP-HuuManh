import { Hono } from "hono";
import { vatBpForTaxType, type TaxType } from "../lib/customer-vat";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can } from "../lib/rbac";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode, PREFIX } from "../lib/codes";
import { vnPeriod } from "../lib/time";
import { verifyPassword } from "../lib/crypto";
import { assertStmt } from "../services/guard";
import { assertPeriodOpen } from "../services/period";
import { getSettingInt } from "../services/settings";
import { cashFormula } from "../services/shift-report";
import { SHIFT_CASH_KINDS } from "../services/shift-cash";
import { PIN_RE, hashPin, pinEnabled, verifyApproverPin } from "../services/approval-pin";
import { parseBody } from "../services/http";
import { CLEARING_FUND_TYPES } from "../services/finance-reports";
import { FUND_ORDER_OK } from "../services/fund-sql";
import { vnDayRangeUtc, parseDayRange } from "../lib/time";

/** Nhóm Bán lẻ (KiotViet-gap): PIN duyệt tại quầy (N6), bì cân (N4), thu/chi két trong ca (N9), QR quầy thiếu/thủ công (N1). */
export const posBanLeRoutes = new Hono<AppBindings>();

const MAX_VND = 10_000_000_000;

// ===================== N6: PIN duyệt tại quầy =====================

/** Người có quyền duyệt tự đặt / đổi PIN (4–8 chữ số); phải nhập lại mật khẩu đăng nhập. */
posBanLeRoutes.put("/approval-pin", requirePerm("approvals.decide"), async (c) => {
  const body = await parseBody(c, z.object({ pin: z.string().regex(PIN_RE, "PIN gồm 4–8 chữ số"), password: z.string().min(1).max(200) }));
  const db = c.env.DB;
  const user = c.get("user");
  const u = await db.prepare(`SELECT pass_hash FROM users WHERE id = ?`).bind(user.id).first<{ pass_hash: string }>();
  if (!u || !(await verifyPassword(body.password, u.pass_hash))) throw new AppError(403, "wrong_password", "Mật khẩu đăng nhập không đúng");
  const hash = await hashPin(body.pin);
  await db.batch([
    db.prepare(`INSERT INTO approval_pins(user_id, pin_hash) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET pin_hash = excluded.pin_hash, failed = 0, locked_until = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(user.id, hash),
    auditStmt(c, { action: "approval.pin_set", entity: "user", entityId: user.id }),
  ]);
  return c.json({ ok: true });
});

posBanLeRoutes.delete("/approval-pin", requirePerm("approvals.decide"), async (c) => {
  const user = c.get("user");
  await c.env.DB.batch([c.env.DB.prepare(`DELETE FROM approval_pins WHERE user_id = ?`).bind(user.id), auditStmt(c, { action: "approval.pin_remove", entity: "user", entityId: user.id })]);
  return c.json({ ok: true });
});

posBanLeRoutes.get("/approval-pin", requirePerm("approvals.decide"), async (c) => {
  const r = await c.env.DB.prepare(`SELECT updated_at FROM approval_pins WHERE user_id = ?`).bind(c.get("user").id).first<{ updated_at: string }>();
  return c.json({ hasPin: !!r, updatedAt: r?.updated_at ?? null });
});

/** Danh sách người có thể duyệt bằng PIN tại quầy (chỉ id + tên). */
posBanLeRoutes.get("/pos/pin-approvers", requirePerm("pos.sell"), async (c) => {
  if (!(await pinEnabled(c.env.DB))) return c.json({ enabled: false, items: [] });
  const { results } = await c.env.DB
    .prepare(`SELECT u.id, u.full_name AS name, u.role FROM users u JOIN approval_pins p ON p.user_id = u.id WHERE u.active = 1 AND u.id <> ? ORDER BY u.full_name`)
    .bind(c.get("user").id)
    .all<{ id: number; name: string; role: any }>();
  return c.json({ enabled: true, items: results.filter((r) => can(r.role, "approvals.decide")).map(({ id, name }) => ({ id, name })) });
});

const PIN_TYPES = new Set(["order.discount", "order.below_cost", "order.return"]);

/**
 * Duyệt tại quầy: người yêu cầu gửi kèm PIN của quản lý. Chỉ áp cho yêu cầu duyệt của chính mình ở bán hàng/trả hàng.
 * Tác động giống POST /approvals/:id/decide (approved): thu ngân gửi lại checkout kèm approvalId; phiếu vẫn dùng một lần.
 */
posBanLeRoutes.post("/approvals/:id/pin-decide", requirePerm("pos.sell"), async (c) => {
  const id = Number(c.req.param("id"));
  const body = await parseBody(c, z.object({ approverId: z.number().int().positive(), pin: z.string().regex(PIN_RE) }));
  const db = c.env.DB;
  const user = c.get("user");
  const a = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(id).first<any>();
  if (!a) throw notFound("approval_not_found", "Không tìm thấy yêu cầu duyệt");
  if (a.requested_by !== user.id) throw forbidden("forbidden", "Chỉ người gửi yêu cầu mới duyệt tại quầy bằng PIN");
  if (!PIN_TYPES.has(a.type)) throw new AppError(422, "pin_not_allowed", "Loại yêu cầu này không duyệt bằng PIN");
  if (a.status !== "pending") throw conflict("already_decided", "Yêu cầu đã được xử lý");
  const approver = await verifyApproverPin(c, body.approverId, body.pin, a.type);
  await db.batch([
    assertStmt(db, "approval.pin_decide", `SELECT status = 'pending' FROM approvals WHERE id = ?`, [id]),
    db.prepare(`UPDATE approvals SET status='approved', decided_by=?, decided_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), decision_note=? WHERE id=? AND status='pending'`).bind(approver.id, "Duyệt bằng PIN tại quầy", id),
    auditStmt(c, { action: "approval.approved", entity: "approval", entityId: id, before: { status: "pending", type: a.type }, after: { status: "approved", viaPin: true, approverId: approver.id, cashierId: user.id } }, approver.id),
  ]);
  return c.json(await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(id).first());
});

// ===================== Thuế GTGT theo loại khách (12/12/2026) =====================

/** Giỏ Thu tiền ngay: bật pos.vat_by_customer → thuế cả đơn khoá theo loại khách (máy chủ cũng tính lại khi lưu). */
posBanLeRoutes.get("/pos-vat-mode", async (c) => {
  // quầy bán lẻ (pos.sell) hoặc tài khoản chỉ lập đơn sỉ ở Bán hàng (b2b.write)
  const role = c.get("user").role;
  if (!can(role, "pos.sell") && !can(role, "b2b.write")) throw forbidden();
  const db = c.env.DB;
  const cid = Number(c.req.query("customerId") ?? 0);
  const r = Number.isInteger(cid) && cid > 0 ? await db.prepare(`SELECT tax_type FROM customers WHERE id = ?`).bind(cid).first<{ tax_type: string | null }>() : null;
  const taxType = (r?.tax_type ?? "personal") as TaxType;
  // byCustomer: bán lẻ khoá theo khách (tham số); đơn sỉ luôn khoá. bp: thuế suất cả đơn theo loại khách (không chọn khách = Cá nhân).
  return c.json({ byCustomer: (await getSettingInt(db, "pos.vat_by_customer", 1)) === 1, b2bByCustomer: (await getSettingInt(db, "b2b.vat_by_customer", 1)) === 1, taxType, bp: vatBpForTaxType(taxType) });
});

// ===================== N4: bì cân =====================

posBanLeRoutes.get("/tare-types", requirePerm("pos.sell"), async (c) => {
  const all = c.req.query("all") === "1" && can(c.get("user").role, "settings.manage");
  const { results } = await c.env.DB.prepare(`SELECT id, name, tare_milli AS tareMilli, active FROM tare_types ${all ? "" : "WHERE active = 1"} ORDER BY tare_milli, id`).all();
  return c.json({ enabled: (await getSettingInt(c.env.DB, "pos.tare_enabled", 0)) === 1, items: results });
});

const tareBody = z.object({ name: z.string().trim().min(1).max(60), tareMilli: z.number().int().min(1).max(100_000) });
posBanLeRoutes.post("/tare-types", requirePerm("settings.manage"), async (c) => {
  const b = await parseBody(c, tareBody);
  try {
    const r = await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO tare_types(name, tare_milli) VALUES (?,?)`).bind(b.name, b.tareMilli),
      auditStmt(c, { action: "tare_type.create", entity: "tare_type", entityId: b.name, after: b }),
    ]);
    return c.json({ id: r[0].meta.last_row_id, ...b, active: 1 }, 201);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as Error)?.message))) throw conflict("duplicate", "Đã có loại bì cùng tên");
    throw e;
  }
});
posBanLeRoutes.patch("/tare-types/:id", requirePerm("settings.manage"), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, tareBody.partial().extend({ active: z.boolean().optional() }));
  const cur = await c.env.DB.prepare(`SELECT * FROM tare_types WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("not_found", "Không tìm thấy loại bì");
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE tare_types SET name = ?, tare_milli = ?, active = ? WHERE id = ?`).bind(b.name ?? cur.name, b.tareMilli ?? cur.tare_milli, b.active === undefined ? cur.active : b.active ? 1 : 0, id),
    auditStmt(c, { action: "tare_type.update", entity: "tare_type", entityId: id, before: cur, after: b }),
  ]);
  return c.json({ ok: true });
});

// ===================== N9: thu/chi két trong ca =====================

const cashMoveBody = z.object({
  kind: z.enum(Object.keys(SHIFT_CASH_KINDS) as [keyof typeof SHIFT_CASH_KINDS, ...(keyof typeof SHIFT_CASH_KINDS)[]]),
  amount: z.number().int().positive().max(MAX_VND),
  reason: z.string().trim().min(3).max(300),
  approverId: z.number().int().positive().optional(), // người duyệt khi chi vượt ngưỡng (nhập PIN tại quầy)
  pin: z.string().regex(PIN_RE).optional(),
  clientKey: z.string().min(8).max(64).optional(),
});

/**
 * Phiếu thu/chi tiền mặt gắn ca (ref_type 'shift_cash'), tính vào tiền mặt dự kiến của ca. Chỉ người mở ca ghi trong ca đang mở.
 * Chi không được vượt két dự kiến; chi vượt `approval.shift_cash_out_vnd` cần quản lý (tự thao tác nếu có quyền duyệt, hoặc nhập PIN).
 */
posBanLeRoutes.post("/shifts/:id/cash-moves", requirePerm("pos.shift"), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, cashMoveBody);
  const db = c.env.DB;
  const user = c.get("user");
  const shift = await db.prepare(`SELECT * FROM shifts WHERE id = ?`).bind(id).first<any>();
  if (!shift) throw notFound("shift_not_found", "Không tìm thấy ca");
  if (shift.status !== "open") throw conflict("shift_closed", "Ca đã được chốt");
  if (shift.user_id !== user.id) throw forbidden("forbidden", "Chỉ người mở ca ghi thu/chi két trong ca của mình");
  const k = SHIFT_CASH_KINDS[b.kind];
  await assertPeriodOpen(db, new Date(), "thu/chi két trong ca");
  let approverId: number | null = null;
  if (k.dir === "out") {
    const expected = (await cashFormula(db, shift)).expected;
    if (b.amount > expected) throw new AppError(422, "exceeds_drawer", "Số tiền chi lớn hơn tiền mặt dự kiến trong két", { expected, amount: b.amount });
    const limit = await getSettingInt(db, "approval.shift_cash_out_vnd", 500_000);
    if (b.amount > limit && !can(user.role, "approvals.decide")) {
      if (!b.approverId || !b.pin) throw conflict("approval_required", "Chi két vượt ngưỡng, cần quản lý duyệt (nhập PIN)", { limit });
      approverId = (await verifyApproverPin(c, b.approverId, b.pin, "shift_cash_out")).id;
    }
  }
  const code = await nextCode(db, k.dir === "in" ? PREFIX.cashIn : PREFIX.cashOut);
  await db.batch([
    assertStmt(db, "shift.cash_move", `SELECT status = 'open' FROM shifts WHERE id = ?`, [id]),
    db
      .prepare(
        `INSERT INTO cash_vouchers(code, direction, fund_id, category_id, amount, ref_type, ref_id, status, period, note, created_by, approved_by)
         VALUES (?,?,?, (SELECT id FROM cash_categories WHERE code = ?), ?, 'shift_cash', ?, 'posted', ?,?,?,?)`,
      )
      .bind(code, k.dir, shift.fund_id, k.code, b.amount, id, vnPeriod(), `${k.label} (ca #${id}): ${b.reason}`, user.id, approverId ?? user.id),
    auditStmt(c, { action: "shift.cash_move", entity: "shift", entityId: id, after: { code, kind: b.kind, direction: k.dir, amount: b.amount, approverId }, reason: b.reason }),
  ]);
  const expected = (await cashFormula(db, shift)).expected;
  return c.json({ code, kind: b.kind, direction: k.dir, amount: b.amount, expectedCash: expected }, 201);
});

posBanLeRoutes.get("/shifts/:id/cash-moves", requirePerm("pos.shift"), async (c) => {
  const id = Number(c.req.param("id"));
  const db = c.env.DB;
  const shift = await db.prepare(`SELECT user_id, fund_id FROM shifts WHERE id = ?`).bind(id).first<any>();
  if (!shift) throw notFound("shift_not_found", "Không tìm thấy ca");
  if (shift.user_id !== c.get("user").id && !can(c.get("user").role, "approvals.decide")) throw forbidden();
  const { results } = await db
    .prepare(`SELECT v.code, v.direction, v.amount, v.note, v.created_at AS createdAt, v.reverses_id AS reversesId, cc.code AS category FROM cash_vouchers v LEFT JOIN cash_categories cc ON cc.id = v.category_id WHERE v.ref_type = 'shift_cash' AND v.ref_id = ? AND v.status = 'posted' ORDER BY v.id`)
    .bind(id)
    .all();
  return c.json({ items: results, kinds: Object.entries(SHIFT_CASH_KINDS).map(([kind, v]) => ({ kind, direction: v.dir, label: v.label })) });
});

// ===================== N1: QR quầy nhận thiếu / xác nhận thủ công =====================

/** Xác nhận thủ công mã VietQR khi SePay chậm: quản lý (hoặc thu ngân + PIN quản lý), kèm lý do và mã tham chiếu ngân hàng. */
posBanLeRoutes.post("/pos/qr-requests/:id/manual-confirm", requirePerm("pos.sell"), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300), bankRef: z.string().trim().min(3).max(60), approverId: z.number().int().positive().optional(), pin: z.string().regex(PIN_RE).optional() }));
  const db = c.env.DB;
  const user = c.get("user");
  if ((await getSettingInt(db, "pos.manual_qr_confirm_enabled", 1)) !== 1) throw new AppError(422, "manual_qr_disabled", "Chưa bật xác nhận VietQR thủ công");
  const q = await db.prepare(`SELECT id, user_id, status, amount, received_amount, expires_at FROM pos_qr_requests WHERE id = ?`).bind(id).first<any>();
  if (!q || (q.user_id !== user.id && !can(user.role, "approvals.decide"))) throw notFound("qr_not_found", "Không tìm thấy mã QR");
  if (q.status !== "pending") throw conflict("qr_not_pending", "Mã QR không còn ở trạng thái chờ");
  let approverId = user.id;
  if (!can(user.role, "approvals.decide")) {
    if (!b.approverId || !b.pin) throw conflict("approval_required", "Cần quản lý xác nhận (nhập PIN quản lý)");
    approverId = (await verifyApproverPin(c, b.approverId, b.pin, "qr_manual")).id;
  }
  await db.batch([
    assertStmt(db, "pos.qr_manual", `SELECT status = 'pending' FROM pos_qr_requests WHERE id = ?`, [id]),
    db.prepare(`UPDATE pos_qr_requests SET status = 'paid', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), manual_by = ?, manual_ref = ?, manual_reason = ?, manual_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'pending'`).bind(approverId, b.bankRef, b.reason, id),
    auditStmt(c, { action: "pos.qr_manual_confirm", entity: "pos_qr", entityId: id, after: { amount: q.amount, bankRef: b.bankRef, approverId, cashierId: q.user_id }, reason: b.reason }, approverId),
  ]);
  return c.json({ id, status: "paid", manual: true, amount: q.amount });
});

/** Mã QR xác nhận thủ công mà giao dịch thật chưa về (để đối soát / theo dõi xác nhận nhầm). */
posBanLeRoutes.get("/pos/qr-requests/manual/unmatched", requirePerm("approvals.decide"), async (c) => {
  const { results } = await c.env.DB
    .prepare(`SELECT id, amount, status, manual_ref AS bankRef, manual_reason AS reason, manual_at AS manualAt, manual_by AS manualBy, user_id AS cashierId, order_id AS orderId FROM pos_qr_requests WHERE manual_by IS NOT NULL AND event_id IS NULL ORDER BY id DESC LIMIT 200`)
    .all();
  return c.json({ items: results });
});

/**
 * Mã QR đã nhận thiếu (received_amount > 0, status vẫn 'pending'):
 *  - settle: chốt theo số đã nhận — QR chuyển 'paid' với số tiền đã nhận; thu ngân tính tiếp phần còn lại bằng tiền mặt / ghi nợ trong cùng đơn;
 *  - cancel: huỷ mã, tiền đã nhận ở lại khoản chờ xử lý để hoàn lại cho khách.
 */
posBanLeRoutes.post("/pos/qr-requests/:id/resolve", requirePerm("pos.sell"), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await parseBody(c, z.object({ action: z.enum(["settle", "cancel"]) }));
  const db = c.env.DB;
  const user = c.get("user");
  const q = await db.prepare(`SELECT id, user_id, status, amount, received_amount, partial_event_id FROM pos_qr_requests WHERE id = ?`).bind(id).first<any>();
  if (!q || q.user_id !== user.id) throw notFound("qr_not_found", "Không tìm thấy mã QR");
  if (q.status !== "pending" || !(q.received_amount > 0) || !q.partial_event_id) throw conflict("qr_not_partial", "Mã QR này không ở trạng thái nhận thiếu");
  if (b.action === "cancel") {
    await db.batch([
      assertStmt(db, "pos.qr_resolve", `SELECT status = 'pending' AND received_amount > 0 FROM pos_qr_requests WHERE id = ?`, [id]),
      db.prepare(`UPDATE pos_qr_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending'`).bind(id),
      auditStmt(c, { action: "pos.qr_partial_cancel", entity: "pos_qr", entityId: id, after: { expected: q.amount, received: q.received_amount } }),
    ]);
    return c.json({ id, status: "cancelled", receivedAmount: q.received_amount });
  }
  // settle: sự kiện SePay đang 'unmatched/amount_mismatch' → 'matched' gắn vào QR; số tiền QR = số đã nhận (khớp điều kiện dùng QR ở checkout)
  await db.batch([
    assertStmt(db, "pos.qr_resolve", `SELECT status = 'pending' AND received_amount > 0 FROM pos_qr_requests WHERE id = ?`, [id]),
    assertStmt(db, "pos.qr_resolve_event", `SELECT status IN ('unmatched','refund_pending') FROM sepay_events WHERE id = ?`, [q.partial_event_id]),
    db.prepare(`UPDATE sepay_events SET status = 'matched', verdict = 1, reason = NULL, kind = 'pos', ref_id = ?, resolution = 'partial_settled', resolved_by = ?, resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).bind(id, user.id, q.partial_event_id),
    db.prepare(`UPDATE pos_qr_requests SET status = 'paid', amount = received_amount, event_id = partial_event_id, paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'pending'`).bind(id),
    auditStmt(c, { action: "pos.qr_partial_settle", entity: "pos_qr", entityId: id, after: { expected: q.amount, received: q.received_amount, shortfall: q.amount - q.received_amount } }),
  ]);
  return c.json({ id, status: "paid", amount: q.received_amount, shortfall: q.amount - q.received_amount });
});

/** N8: quỹ có thể nhận tiền nộp khi đóng ca (đang hoạt động, không phải quỹ tiền mặt của ca, không phải quỹ chờ đối soát). */
posBanLeRoutes.get("/shifts/deposit-funds", requirePerm("pos.shift"), async (c) => {
  const cur = await c.env.DB.prepare(`SELECT fund_id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1`).bind(c.get("user").id).first<{ fund_id: number }>();
  const { results } = await c.env.DB.prepare(`SELECT id, name, type FROM funds WHERE active = 1 AND id <> ? ORDER BY type, id`).bind(cur?.fund_id ?? 0).all<{ id: number; name: string; type: string }>();
  return c.json({ items: results.filter((f) => !CLEARING_FUND_TYPES.includes(f.type)) });
});

/**
 * Sổ quỹ có số dư luỹ kế (M20): mỗi dòng là một phiếu thu/chi đã ghi sổ hoặc một khoản thanh toán đơn vào quỹ, theo thời gian.
 * Quỹ đầu kỳ = số dư trước ngày bắt đầu; tồn quỹ = đầu kỳ + thu − chi. Phiếu đảo hiện như phiếu ngược chiều. Chỉ đọc.
 */
posBanLeRoutes.get("/funds/:id/ledger", requirePerm("finance.view"), async (c) => {
  const id = Number(c.req.param("id"));
  const q = c.req.query();
  const db = c.env.DB;
  const fund = await db.prepare(`SELECT id, name, type FROM funds WHERE id = ?`).bind(id).first<any>();
  if (!fund) throw notFound("fund_not_found", "Không tìm thấy quỹ");
  const range = parseDayRange(q.from, q.to);
  if (!range) throw new AppError(422, "validation_error", "Cần from và to (YYYY-MM-DD)");
  const { from } = vnDayRangeUtc(range.from);
  const { to } = vnDayRangeUtc(range.to);
  const sens = can(c.get("user").role, "hr.sensitive");
  const rows = (
    await db
      .prepare(
        `SELECT * FROM (
           SELECT v.created_at AS at, v.code AS code, 'voucher' AS source, CASE WHEN v.reverses_id IS NOT NULL THEN 1 ELSE 0 END AS reversal, v.direction AS direction, v.amount AS amount,
                  COALESCE(v.counterparty, v.note, cc.name) AS label, cc.name AS category
             FROM cash_vouchers v LEFT JOIN cash_categories cc ON cc.id = v.category_id
            WHERE v.fund_id = ?1 AND v.status = 'posted' ${sens ? "" : "AND COALESCE(v.ref_type,'') NOT IN ('payroll_item','salary_advance','payroll') AND COALESCE(cc.code,'') <> 'LUONG'"}
           UNION ALL
           SELECT p.created_at, o.code, 'payment', 0, CASE WHEN p.amount >= 0 THEN 'in' ELSE 'out' END, ABS(p.amount), 'Thanh toán đơn ' || o.code, 'Bán hàng'
             FROM payments p JOIN orders o ON o.id = p.order_id
            WHERE p.fund_id = ?1 AND p.status = 'confirmed' AND ${FUND_ORDER_OK}
         ) WHERE at < ?2 ORDER BY at, code`,
      )
      .bind(id, to)
      .all<any>()
  ).results;
  // Số dư luỹ kế dùng đúng quy tắc số dư quỹ của GET /funds (cộng theo chiều ghi trên từng phiếu).
  let bal = 0;
  let opening = 0, totalIn = 0, totalOut = 0;
  const out: any[] = [];
  for (const r of rows) {
    const delta = r.direction === "in" ? r.amount : -r.amount;
    if (r.at < from) { opening += delta; bal += delta; continue; }
    bal += delta;
    if (delta > 0) totalIn += delta; else totalOut += -delta;
    out.push({ at: r.at, code: r.code, source: r.source, reversal: !!r.reversal, direction: r.direction, amount: r.amount, label: r.label, category: r.category, balance: bal });
  }
  return c.json({ fund, from: range.from, to: range.to, opening, totalIn, totalOut, closing: bal, items: out });
});
