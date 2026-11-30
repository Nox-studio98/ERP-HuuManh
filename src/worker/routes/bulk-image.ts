/**
 * Nhập đơn hàng loạt › nguồn "Ảnh bảng": đọc ảnh bằng Cloudflare Workers AI + mẫu vạch cột theo khách.
 * Hợp đồng: docs/API-BULK-IMPORT.md. Thiết kế: docs/ZALO-ORDER.md mục 9.8.
 * Ảnh KHÔNG được lưu (không R2, không D1): chỉ ghi số liệu lần đọc (bulk_image_reads) và audit.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError } from "../lib/errors";
import { vnDate } from "../lib/time";
import { getSetting, parseBody } from "../services/http";
import { assertStmt } from "../services/guard";
import { mockAi, useAiMock } from "../services/bulk-image-mock";
import { AiQuotaError, MAX_TILES, buildGrid, readTile, type AiRunner, type TileInput } from "../services/bulk-image";

export const bulkImageRoutes = new Hono<AppBindings>();

const DEFAULT_DAILY_LIMIT = 10;
const MAX_TILE_BYTES = 2_500_000; // chuỗi data URL của một dải
const MAX_TOTAL_BYTES = 12_000_000;
const MAX_BRANCHES = 40;

const imageUrl = z.string().max(MAX_TILE_BYTES).refine((s) => /^data:image\/(png|jpeg|webp);base64,/.test(s.slice(0, 40)), "Dải ảnh phải là data URL png/jpeg/webp");

const readSchema = z.object({
  customerId: z.number().int().positive(),
  branchCount: z.number().int().min(1).max(MAX_BRANCHES),
  /** số dòng dữ liệu dò được trên ảnh (để đối chiếu với số dòng model đọc) */
  rowCount: z.number().int().min(1).max(200).nullish(),
  /** mặt nạ ô có màu: mỗi dòng dữ liệu một chuỗi '0'/'1' dài = branchCount; bỏ trống = không dùng */
  mask: z.array(z.string().regex(/^[01]+$/).max(MAX_BRANCHES)).max(200).nullish(),
  tiles: z.array(z.object({ image: imageUrl, cols: z.array(z.number().int().min(0).max(MAX_BRANCHES - 1)).min(1).max(8) })).min(1).max(MAX_TILES),
});

/** Workers AI thật; chỉ khi APP_ENV = 'dev' và AI_MOCK = '1' (E2E local) mới dùng AI giả. */
const aiOf = (env: AppBindings["Bindings"]): AiRunner | undefined => (useAiMock(env) ? mockAi : (env.AI as unknown as AiRunner | undefined));

/** A11-04: dòng 'started' cũ hơn ngưỡng này coi như yêu cầu đã chết (Worker bị cắt) → không còn giữ chỗ hạn mức. */
const STARTED_STALE_MIN = 5;
const COUNTED = `status <> 'failed' AND NOT (status = 'started' AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-${STARTED_STALE_MIN} minutes'))`;

async function usage(db: D1Database, day: string) {
  const used = (await db.prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE day = ? AND ${COUNTED}`).bind(day).first<{ n: number }>())!.n;
  const limit = await getSetting(db, "bulk.image_daily_limit", DEFAULT_DAILY_LIMIT);
  return { used, limit };
}

/** Số ảnh đã đọc hôm nay / hạn mức + binding AI có sẵn không (để giao diện báo trước). */
bulkImageRoutes.get("/bulk-import/image-status", requirePerm("b2b.write"), async (c) => {
  const u = await usage(c.env.DB, vnDate());
  return c.json({ aiConfigured: !!aiOf(c.env), usedToday: u.used, dailyLimit: u.limit });
});

bulkImageRoutes.post("/bulk-import/read-image", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, readSchema);
  const total = b.tiles.reduce((s, t) => s + t.image.length, 0);
  if (total > MAX_TOTAL_BYTES) throw new AppError(422, "image_too_large", "Ảnh quá lớn — hãy cắt gọn vùng bảng rồi thử lại");
  if (b.tiles.some((t) => t.cols.some((j) => j >= b.branchCount))) throw new AppError(422, "validation_error", "Chỉ số cột chi nhánh vượt quá số chi nhánh");
  if (b.mask && (b.rowCount == null || b.mask.length !== b.rowCount || b.mask.some((m) => m.length !== b.branchCount))) throw new AppError(422, "validation_error", "Mặt nạ màu không khớp số dòng / số chi nhánh");
  const ai = aiOf(c.env);
  if (!ai) throw new AppError(503, "ai_not_configured", "Chưa bật AI đọc ảnh trên máy chủ này (thiếu Workers AI) — hãy dùng “Dán từ Excel”");

  const db = c.env.DB;
  const cu = await db.prepare(`SELECT id, name FROM customers WHERE id = ? AND type = 'b2b' AND active = 1`).bind(b.customerId).first<{ id: number; name: string }>();
  if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng sỉ");

  // giữ chỗ trong hạn mức ngày (nguyên tử: chỉ chèn khi còn chỗ); lần lỗi sẽ chuyển 'failed' và không tính
  const day = vnDate();
  const limit = (await usage(db, day)).limit;
  const t0 = Date.now();
  const quotaMsg = `Hôm nay đã đọc đủ ${limit} ảnh bảng (giới hạn đặt ở Cài đặt › Bán hàng & giá). Hãy dùng “Dán từ Excel” hoặc thử lại vào ngày mai.`;
  const cond = `(SELECT COUNT(*) FROM bulk_image_reads WHERE day = ? AND ${COUNTED}) < ?`;
  let resv: D1Result[];
  try {
    // assertStmt đầu batch: hai yêu cầu song song không thể cùng lọt hạn mức (yêu cầu chậm hơn rollback → 429)
    resv = await db.batch([
      assertStmt(db, "bulk.image_quota", `SELECT ${cond}`, [day, limit]),
      db.prepare(`INSERT INTO bulk_image_reads(day, user_id, customer_id, tiles, status) VALUES (?, ?, ?, ?, 'started')`).bind(day, c.get("user").id, b.customerId, b.tiles.length),
    ]);
  } catch (e) {
    if (/state_changed/.test(String((e as Error)?.message))) throw new AppError(429, "image_daily_limit", quotaMsg);
    throw e;
  }
  const readId = resv[1].meta.last_row_id;
  const fail = (status: "failed") => db.prepare(`UPDATE bulk_image_reads SET status = ?, duration_ms = ? WHERE id = ? AND status = 'started'`).bind(status, Date.now() - t0, readId).run();

  // A11-04: mọi đường lỗi sau khi giữ chỗ (kể cả ngoại lệ bất ngờ) đều trả lại chỗ hạn mức — không để dòng 'started' treo
  try {
    const settled = await Promise.allSettled(b.tiles.map((t) => readTile(ai, { image: t.image, branchCount: t.cols.length }, { rowCount: b.rowCount ?? null })));
    const quota = settled.find((s) => s.status === "rejected" && (s.reason instanceof AiQuotaError));
    if (quota) {
      await fail("failed");
      throw new AppError(429, "ai_quota_exhausted", "Workers AI đã hết hạn mức miễn phí trong ngày (đặt lại lúc 07:00 giờ Việt Nam). Hãy dùng “Dán từ Excel” hoặc thử lại sau.");
    }
    const okTiles = settled.filter((s) => s.status === "fulfilled").length;
    const mask = b.mask ? b.mask.map((m) => [...m].map((ch) => ch === "1")) : null;
    // dải lỗi mà không có mặt nạ thì không biết ô nào có số → không thể đưa ra kết quả an toàn
    if (okTiles === 0 || (okTiles < settled.length && !mask)) {
      await fail("failed");
      throw new AppError(502, "ai_failed", "AI đọc ảnh đang quá tải hoặc không đọc được — thử lại sau ít phút, hoặc dùng “Dán từ Excel”");
    }
    const tiles: TileInput[] = settled.map((s, i) => ({ cols: b.tiles[i].cols, read: s.status === "fulfilled" ? s.value.read : null }));
    const neurons = settled.reduce((n, s) => n + (s.status === "fulfilled" ? s.value.neurons : 0), 0);
    const grid = buildGrid({ branchCount: b.branchCount, tiles, mask, rowCount: b.rowCount ?? null });
    const ms = Date.now() - t0;
    await db.batch([
      db.prepare(`UPDATE bulk_image_reads SET status = 'done', cells = ?, duration_ms = ? WHERE id = ?`).bind(grid.stats.cells, ms, readId),
      auditStmt(c, { action: "bulk.image_read", entity: "customer", entityId: b.customerId, after: { customer: cu.name, tiles: b.tiles.length, cells: grid.stats.cells, reviewRows: grid.stats.reviewRows, ms, neurons } }),
    ]);
    const u = await usage(db, day);
    return c.json({ ...grid, ms, neurons, usedToday: u.used, dailyLimit: u.limit });
  } catch (e) {
    await fail("failed").catch(() => { /* dòng 'started' cũ tự hết hiệu lực sau STARTED_STALE_MIN phút */ });
    throw e;
  }
});

// ---------------------------------------------------------------- mẫu vạch cột theo khách

bulkImageRoutes.get("/bulk-import/image-template", requirePerm("b2b.view"), async (c) => {
  const cid = Number(c.req.query("customerId")) || 0;
  const r = await c.env.DB.prepare(`SELECT left_cols, header_rows, col_lines_json, ref_width, updated_at FROM customer_image_template WHERE customer_id = ?`).bind(cid).first<any>();
  if (!r) return c.json({ template: null });
  return c.json({ template: { leftCols: r.left_cols, headerRows: r.header_rows, colLines: JSON.parse(r.col_lines_json) as number[], refWidth: r.ref_width, updatedAt: r.updated_at } });
});

const templateSchema = z.object({
  customerId: z.number().int().positive(),
  leftCols: z.number().int().min(1).max(6),
  headerRows: z.number().int().min(0).max(6),
  colLines: z.array(z.number().min(0).max(1)).min(3).max(60).refine((a) => a.every((v, i) => i === 0 || v > a[i - 1]), "Vạch cột phải tăng dần"),
  refWidth: z.number().int().min(50).max(20000).nullish(),
});

bulkImageRoutes.put("/bulk-import/image-template", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, templateSchema);
  const db = c.env.DB;
  const cu = await db.prepare(`SELECT id FROM customers WHERE id = ? AND type = 'b2b'`).bind(b.customerId).first();
  if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng sỉ");
  const lines = b.colLines.map((v) => Math.round(v * 10000) / 10000);
  await db.batch([
    db.prepare(
      `INSERT INTO customer_image_template(customer_id, left_cols, header_rows, col_lines_json, ref_width, updated_by) VALUES (?,?,?,?,?,?)
       ON CONFLICT(customer_id) DO UPDATE SET left_cols = excluded.left_cols, header_rows = excluded.header_rows, col_lines_json = excluded.col_lines_json,
         ref_width = excluded.ref_width, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).bind(b.customerId, b.leftCols, b.headerRows, JSON.stringify(lines), b.refWidth ?? null, c.get("user").id),
    auditStmt(c, { action: "bulk.image_template_save", entity: "customer", entityId: b.customerId, after: { leftCols: b.leftCols, headerRows: b.headerRows, lines: lines.length } }),
  ]);
  return c.json({ ok: true });
});

bulkImageRoutes.delete("/bulk-import/image-template", requirePerm("b2b.write"), async (c) => {
  const cid = Number(c.req.query("customerId")) || 0;
  const db = c.env.DB;
  const had = await db.prepare(`SELECT 1 FROM customer_image_template WHERE customer_id = ?`).bind(cid).first();
  if (!had) return c.json({ ok: true });
  await db.batch([
    db.prepare(`DELETE FROM customer_image_template WHERE customer_id = ?`).bind(cid),
    auditStmt(c, { action: "bulk.image_template_delete", entity: "customer", entityId: cid }),
  ]);
  return c.json({ ok: true });
});
