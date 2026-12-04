import { AppError } from "../lib/errors";

/** Nguồn đơn mặc định theo kênh (giống trigger orders_default_source ở migration 0089). */
export const DEFAULT_SOURCE_BY_CHANNEL: Record<string, string> = { pos: "quay", online: "website", b2b: "si", fresco: "fresco", social: "mang_xa_hoi" };

/**
 * Kiểm tra nguồn đơn người dùng chọn: phải có trong order_sources và đang dùng; bỏ trống → nguồn mặc định (nguồn hệ thống).
 * Sai/đã ẩn → 422 để màn hình báo ngay ở ô chọn.
 */
export async function resolveOrderSource(db: D1Database, code: string | null | undefined, fallback: string): Promise<string> {
  if (!code) return fallback;
  const r = await db.prepare(`SELECT code FROM order_sources WHERE code = ? AND active = 1`).bind(code).first<{ code: string }>();
  if (!r) throw new AppError(422, "invalid_source", "Nguồn đơn không tồn tại hoặc đã ẩn", { fields: { sourceCode: "Chọn nguồn đơn khác" } });
  return r.code;
}
