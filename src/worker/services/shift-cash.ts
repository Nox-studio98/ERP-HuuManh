import type { Context } from "hono";
import type { AppBindings } from "../env";
import { auditStmt } from "../lib/audit";
import { nextCode, PREFIX } from "../lib/codes";
import { vnPeriod } from "../lib/time";

type Ctx = Context<AppBindings>;

/** Khoản mục chuyển quỹ (migrations/0035): chi ở quỹ nguồn, thu ở quỹ đích; không vào lãi lỗ. */
const OUT_CAT = 910;
const IN_CAT = 911;

/**
 * N8: nộp két khi đóng ca = cặp phiếu chuyển quỹ (cùng cấu trúc POST /fund-transfers) để GỘP vào batch chốt ca.
 * Không kiểm số dư quỹ ledger: tiền đầu ca (float) chưa từng là phiếu thu nên số dư sổ có thể thấp hơn tiền thực trong két;
 * giới hạn đã kiểm ở route (nộp ≤ tiền kiểm đếm − tiền giữ lại).
 */
export async function shiftDepositStmts(
  db: D1Database,
  c: Ctx,
  o: { shiftId: number; fromFundId: number; to: { id: number; name: string }; amount: number },
): Promise<D1PreparedStatement[]> {
  const user = c.get("user");
  const from = await db.prepare(`SELECT name FROM funds WHERE id = ?`).bind(o.fromFundId).first<{ name: string }>();
  const code = await nextCode(db, PREFIX.fundTransfer);
  const outCode = await nextCode(db, PREFIX.cashOut);
  const inCode = await nextCode(db, PREFIX.cashIn);
  const period = vnPeriod();
  const note = `Chuyển quỹ ${code}: ${from?.name ?? "Quỹ ca"} → ${o.to.name} — nộp két đóng ca #${o.shiftId}`;
  const insV = `INSERT INTO cash_vouchers(code, direction, fund_id, category_id, amount, counterparty, ref_type, ref_id, status, period, note, created_by, approved_by)
                VALUES (?,?,?,?,?,?, 'fund_transfer', (SELECT id FROM fund_transfers WHERE code = ?), 'posted', ?,?,?,?)`;
  return [
    db.prepare(`INSERT INTO fund_transfers(code, from_fund_id, to_fund_id, amount, note, period, created_by) VALUES (?,?,?,?,?,?,?)`).bind(code, o.fromFundId, o.to.id, o.amount, note, period, user.id),
    db.prepare(insV).bind(outCode, "out", o.fromFundId, OUT_CAT, o.amount, o.to.name, code, period, note, user.id, user.id),
    db.prepare(insV).bind(inCode, "in", o.to.id, IN_CAT, o.amount, from?.name ?? null, code, period, note, user.id, user.id),
    db.prepare(`UPDATE fund_transfers SET out_voucher_id = (SELECT id FROM cash_vouchers WHERE code = ?), in_voucher_id = (SELECT id FROM cash_vouchers WHERE code = ?) WHERE code = ?`).bind(outCode, inCode, code),
    db.prepare(`UPDATE shifts SET deposit_transfer_id = (SELECT id FROM fund_transfers WHERE code = ?) WHERE id = ?`).bind(code, o.shiftId),
    auditStmt(c, { action: "fund_transfer.create", entity: "fund_transfer", entityId: code, after: { from: o.fromFundId, to: o.to.id, amount: o.amount, outVoucher: outCode, inVoucher: inCode, shiftId: o.shiftId, note } }),
  ];
}

/** N9: loại thu/chi két trong ca → khoản mục (migrations/0058). */
export const SHIFT_CASH_KINDS = {
  petty: { code: "CHI_LAT_VAT_CA", dir: "out", label: "Chi lặt vặt" },
  advance: { code: "TAM_UNG_CA", dir: "out", label: "Tạm ứng" },
  deposit: { code: "NOP_KET_GIUA_CA", dir: "out", label: "Nộp két giữa ca" },
  float_in: { code: "BO_SUNG_KET_CA", dir: "in", label: "Bổ sung tiền lẻ vào két" },
  other_in: { code: "THU_KHAC_KET_CA", dir: "in", label: "Thu khác vào két" },
} as const;
export type ShiftCashKind = keyof typeof SHIFT_CASH_KINDS;

/**
 * N9: ca mở quá `pos.shift_max_open_hours` giờ → báo quản lý (push) và ghi nhật ký `shift.stale_alert`, mỗi ca một lần.
 * Chạy trong cron "*\/30" (không thêm cron mới). Trả danh sách ca vừa báo.
 */
export async function staleShiftAlerts(env: import("../env").Env, now = new Date()) {
  const db = env.DB;
  const hours = Number((await db.prepare(`SELECT value FROM settings WHERE key = 'pos.shift_max_open_hours'`).first<{ value: string }>())?.value ?? 14) || 14;
  const cutoff = new Date(now.getTime() - hours * 3600_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT s.id, s.opened_at, u.full_name FROM shifts s JOIN users u ON u.id = s.user_id
        WHERE s.status = 'open' AND s.opened_at <= ? AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'shift.stale_alert' AND a.entity = 'shift' AND a.entity_id = CAST(s.id AS TEXT))`,
    )
    .bind(cutoff)
    .all<{ id: number; opened_at: string; full_name: string }>();
  for (const s of results) {
    const r = await db
      .prepare(`INSERT INTO audit_log(user_id, action, entity, entity_id, after_json, reason) SELECT NULL,'shift.stale_alert','shift',?,?,? WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE action='shift.stale_alert' AND entity='shift' AND entity_id=?)`)
      .bind(String(s.id), JSON.stringify({ openedAt: s.opened_at, hours }), `Ca #${s.id} của ${s.full_name} đã mở quá ${hours} giờ`, String(s.id))
      .run();
    if (r.meta.changes > 0) {
      const { notifyManagers } = await import("./notify");
      await notifyManagers(env, { title: "Ca bán hàng mở quá lâu", body: `Ca #${s.id} của ${s.full_name} đã mở quá ${hours} giờ — nhắc đóng ca.`, url: "/shift-history" }).catch(() => {});
    }
  }
  return results;
}
