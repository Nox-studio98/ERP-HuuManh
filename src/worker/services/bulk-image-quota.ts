/**
 * Hạn mức đọc ảnh bằng AI mỗi ngày (giờ VN), DÙNG CHUNG cho mọi nguồn "Ảnh": bảng đặt hàng sỉ (routes/bulk-image.ts)
 * và hoá đơn / phiếu giao của NCC (routes/receipt-import.ts). Khoá `bulk.image_daily_limit`, bảng `bulk_image_reads`.
 */
import { AppError } from "../lib/errors";
import { getSetting } from "./http";
import { assertStmt } from "./guard";

export const DEFAULT_DAILY_LIMIT = 10;
/** A11-04: dòng 'started' cũ hơn ngưỡng này coi như yêu cầu đã chết (Worker bị cắt) → không còn giữ chỗ hạn mức. */
const STARTED_STALE_MIN = 5;
const COUNTED = `status <> 'failed' AND NOT (status = 'started' AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-${STARTED_STALE_MIN} minutes'))`;

export async function imageUsage(db: D1Database, day: string) {
  const used = (await db.prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE day = ? AND ${COUNTED}`).bind(day).first<{ n: number }>())!.n;
  const limit = await getSetting(db, "bulk.image_daily_limit", DEFAULT_DAILY_LIMIT);
  return { used, limit };
}

/** Giữ chỗ nguyên tử trong hạn mức ngày (chỉ chèn khi còn chỗ); hết chỗ → 429. Trả về id dòng đọc. */
export async function reserveImageRead(db: D1Database, o: { day: string; userId: number; customerId: number | null; tiles: number }): Promise<{ readId: number; limit: number }> {
  const limit = (await imageUsage(db, o.day)).limit;
  const quotaMsg = `Hôm nay đã đọc đủ ${limit} ảnh (giới hạn đặt ở Cài đặt › Bán hàng & giá). Hãy dùng “Dán từ Excel” hoặc thử lại vào ngày mai.`;
  const cond = `(SELECT COUNT(*) FROM bulk_image_reads WHERE day = ? AND ${COUNTED}) < ?`;
  try {
    // assertStmt đầu batch: hai yêu cầu song song không thể cùng lọt hạn mức (yêu cầu chậm hơn rollback → 429)
    const resv = await db.batch([
      assertStmt(db, "bulk.image_quota", `SELECT ${cond}`, [o.day, limit]),
      db.prepare(`INSERT INTO bulk_image_reads(day, user_id, customer_id, tiles, status) VALUES (?, ?, ?, ?, 'started')`).bind(o.day, o.userId, o.customerId, o.tiles),
    ]);
    return { readId: resv[1].meta.last_row_id as number, limit };
  } catch (e) {
    if (/state_changed/.test(String((e as Error)?.message))) throw new AppError(429, "image_daily_limit", quotaMsg);
    throw e;
  }
}

export const failImageRead = (db: D1Database, readId: number, t0: number) =>
  db.prepare(`UPDATE bulk_image_reads SET status = 'failed', duration_ms = ? WHERE id = ? AND status = 'started'`).bind(Date.now() - t0, readId).run();
