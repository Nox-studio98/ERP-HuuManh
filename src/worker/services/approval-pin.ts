import type { Context } from "hono";
import type { AppBindings } from "../env";
import { AppError } from "../lib/errors";
import { can } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { hashPassword, verifyPassword } from "../lib/crypto";
import { getSettingInt } from "./settings";

type Ctx = Context<AppBindings>;
export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 15 * 60_000;
export const PIN_RE = /^\d{4,8}$/;

export const hashPin = (pin: string) => hashPassword(pin);

export async function pinEnabled(db: D1Database) {
  return (await getSettingInt(db, "pos.approval_pin_enabled", 1)) === 1;
}

/**
 * N6: xác thực PIN của một người có quyền duyệt. Sai 5 lần → khoá 15 phút. Mọi lần sai/đúng đều ghi nhật ký.
 * Trả về người duyệt. Người duyệt khác người đang thao tác (trừ chủ cửa hàng).
 */
export async function verifyApproverPin(c: Ctx, approverId: number, pin: string, purpose: string) {
  const db = c.env.DB;
  const user = c.get("user");
  if (!(await pinEnabled(db))) throw new AppError(422, "pin_disabled", "Chưa bật duyệt bằng PIN tại quầy (Cài đặt → Bán hàng & giá)");
  const a = await db.prepare(`SELECT id, full_name, role, active FROM users WHERE id = ?`).bind(approverId).first<{ id: number; full_name: string; role: any; active: number }>();
  const row = a ? await db.prepare(`SELECT pin_hash, failed, locked_until FROM approval_pins WHERE user_id = ?`).bind(approverId).first<{ pin_hash: string; failed: number; locked_until: string | null }>() : null;
  if (!a || !a.active || !row || !can(a.role, "approvals.decide")) throw new AppError(403, "pin_invalid", "Người duyệt hoặc PIN không đúng");
  if (a.id === user.id && user.role !== "owner") throw new AppError(403, "self_approval", "Không được tự duyệt bằng PIN của chính mình");
  const now = new Date();
  if (row.locked_until && row.locked_until > now.toISOString()) throw new AppError(423, "pin_locked", "PIN đang bị khoá do nhập sai nhiều lần, thử lại sau", { lockedUntil: row.locked_until });
  if (row.locked_until) await db.prepare(`UPDATE approval_pins SET failed = 0, locked_until = NULL WHERE user_id = ?`).bind(approverId).run();
  if (!(await verifyPassword(pin, row.pin_hash))) {
    const lockAt = new Date(now.getTime() + PIN_LOCK_MS).toISOString();
    await db.batch([
      db.prepare(`UPDATE approval_pins SET failed = failed + 1, locked_until = CASE WHEN failed + 1 >= ? THEN ? ELSE locked_until END WHERE user_id = ?`).bind(PIN_MAX_FAILS, lockAt, approverId),
      auditStmt(c, { action: "approval.pin_failed", entity: "user", entityId: approverId, after: { purpose } }),
    ]);
    throw new AppError(403, "pin_invalid", "Người duyệt hoặc PIN không đúng");
  }
  if (row.failed > 0) await db.prepare(`UPDATE approval_pins SET failed = 0 WHERE user_id = ?`).bind(approverId).run();
  return a;
}
