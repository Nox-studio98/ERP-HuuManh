/**
 * Nhập dòng phiếu nhập từ Excel/CSV, bảng dán, ảnh hoá đơn NCC. CHỈ PHÂN TÍCH (không ghi hàng/tồn/công nợ): trả về các dòng đã khớp hàng
 * để màn duyệt của phiếu nhập sửa rồi thêm vào phiếu nháp; ghi sổ vẫn đi qua POST /stock-docs/:id/post như cũ.
 * Quyền: inventory.write (giống tạo phiếu nhập). Giá gợi ý (giá thoả thuận / lần nhập gần nhất) chỉ trả khi có prices.view_cost.
 * Ảnh: hạn mức `bulk.image_daily_limit` dùng chung với nhập đơn hàng loạt (bulk-image-quota.ts); ảnh không được lưu.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError } from "../lib/errors";
import { vnDate } from "../lib/time";
import { parseBody } from "../services/http";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, parseImportFile } from "../services/import-parse";
import { sampleRows } from "../services/import-excel";
import { AiQuotaError, runVision } from "../services/bulk-image";
import { aiRunnerOf } from "../services/bulk-image-mock";
import { failImageRead, imageUsage, reserveImageRead } from "../services/bulk-image-quota";
import {
  RECEIPT_IMPORT_COLS, RECEIPT_IMPORT_MAX_LINES, RECEIPT_IMPORT_NOTES, analyzeReceiptRows, checkTotal, pasteToSheet, rawTotals, resolveManual, sheetToRawRows,
  type ImportContext, type RawReceiptRow,
} from "../services/receipt-import";
import { invoiceToRaw, parseInvoiceJson, receiptPrompt } from "../services/receipt-image";
import { csvCell, readUpload } from "./imports";
import { NUM_LOCALE } from "../lib/num";

export const receiptImportRoutes = new Hono<AppBindings>();

const BASE = "/purchase-receipts/import-lines";
const MAX_IMAGE_CHARS = 3_500_000; // data URL base64 (~2,6 MB ảnh) — trình duyệt thu nhỏ trước khi gửi
const imageUrl = z.string().max(MAX_IMAGE_CHARS).refine((s) => /^data:image\/(png|jpeg|webp);base64,/.test(s.slice(0, 40)), "Ảnh phải là png/jpeg/webp");
const supplierIdOf = z.number().int().positive().nullish();

const ctxOf = (c: any, supplierId: number | null | undefined): ImportContext => ({ supplierId: supplierId ?? null, canCost: can(c.get("user").role, "prices.view_cost") });
const aiOf = aiRunnerOf;

receiptImportRoutes.get(`${BASE}/info`, requirePerm("inventory.write"), async (c) => {
  const u = await imageUsage(c.env.DB, vnDate());
  return c.json({
    title: "Nhập dòng vào phiếu nhập", notes: RECEIPT_IMPORT_NOTES,
    limits: { maxBytes: IMPORT_MAX_BYTES, maxRows: Math.min(IMPORT_MAX_ROWS, RECEIPT_IMPORT_MAX_LINES) },
    columns: RECEIPT_IMPORT_COLS.map((x) => ({ key: x.key, header: x.header, required: !!x.required, hint: x.hint })),
    ai: { configured: !!aiOf(c.env), usedToday: u.used, dailyLimit: u.limit },
  });
});

// ---------------------------------------------------------------- file mẫu
const templateSheets = () => {
  const header = RECEIPT_IMPORT_COLS.map((x) => x.header);
  const rows = sampleRows(RECEIPT_IMPORT_COLS);
  return { header, rows };
};
receiptImportRoutes.get(`${BASE}/template.xlsx`, requirePerm("inventory.write"), (c) => {
  const t = templateSheets();
  const bytes = buildXlsx([
    { name: "Dòng nhập", columns: t.header.map((h, i) => ({ header: h, type: "text" as const, width: i === 1 ? 30 : 16 })), rows: t.rows },
    {
      name: "Hướng dẫn",
      columns: [{ header: "Cột", type: "text", width: 18 }, { header: "Bắt buộc", type: "text", width: 11 }, { header: "Ý nghĩa", type: "text", width: 100 }],
      rows: [
        ...RECEIPT_IMPORT_COLS.map((x) => [x.header, x.required ? "Có" : "", x.hint]),
        ["", "", ""],
        ["Lưu ý", "", `Ghi Mã hàng HOẶC Tên hàng (mã khớp chắc hơn). Xoá các dòng ví dụ trước khi tải lên. Tối đa ${RECEIPT_IMPORT_MAX_LINES} dòng mỗi lần.`],
        ...RECEIPT_IMPORT_NOTES.map((n) => ["", "", n]),
      ],
    },
  ]);
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="mau-nhap-dong-phieu-nhap.xlsx"`, "cache-control": "no-store" } });
});
receiptImportRoutes.get(`${BASE}/template.csv`, requirePerm("inventory.write"), (c) => {
  const t = templateSheets();
  const csv = "﻿" + [t.header, ...t.rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="mau-nhap-dong-phieu-nhap.csv"`, "cache-control": "no-store" } });
});

// ---------------------------------------------------------------- Excel/CSV
receiptImportRoutes.post(`${BASE}/file`, requirePerm("inventory.write"), async (c) => {
  const { bytes, filename } = await readUpload(c);
  let sid: number | null = null;
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  if (typeof form.supplierId === "string" && /^\d+$/.test(form.supplierId)) sid = Number(form.supplierId);
  const sheet = parseImportFile(bytes, filename);
  const t = sheetToRawRows(sheet);
  if (!t.rows.length) throw new AppError(422, "empty_file", "File không có dòng hàng nào");
  const res = await analyzeReceiptRows(c.env.DB, t.rows, ctxOf(c, sid), t.errorsByLine);
  return c.json({ source: "file", filename, format: sheet.format, headerless: t.headerless, ignoredColumns: t.ignoredColumns, ...res });
});

// ---------------------------------------------------------------- dán bảng
const pasteSchema = z.object({ text: z.string().min(1).max(400_000), supplierId: supplierIdOf });
receiptImportRoutes.post(`${BASE}/paste`, requirePerm("inventory.write"), async (c) => {
  const b = await parseBody(c, pasteSchema);
  const sheet = pasteToSheet(b.text);
  if (sheet.rows.length + 1 > IMPORT_MAX_ROWS + 1) throw new AppError(422, "too_many_rows", `Tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần`);
  const t = sheetToRawRows(sheet);
  if (!t.rows.length) throw new AppError(422, "empty_file", "Chưa có dòng hàng nào trong bảng dán");
  const res = await analyzeReceiptRows(c.env.DB, t.rows, ctxOf(c, b.supplierId), t.errorsByLine);
  return c.json({ source: "paste", headerless: t.headerless, ignoredColumns: t.ignoredColumns, ...res });
});

// ---------------------------------------------------------------- ảnh
const imageSchema = z.object({ image: imageUrl, supplierId: supplierIdOf });
receiptImportRoutes.post(`${BASE}/image`, requirePerm("inventory.write"), async (c) => {
  const b = await parseBody(c, imageSchema);
  const ai = aiOf(c.env);
  if (!ai) throw new AppError(503, "ai_not_configured", "Chưa bật AI đọc ảnh trên máy chủ này (thiếu Workers AI) — hãy dùng Excel/CSV hoặc dán bảng");
  const db = c.env.DB;
  const day = vnDate();
  const t0 = Date.now();
  const { readId } = await reserveImageRead(db, { day, userId: c.get("user").id, customerId: null, tiles: 1 });
  try {
    let read;
    try {
      read = await runVision(ai, { prompt: receiptPrompt(), image: b.image, parse: parseInvoiceJson, maxTokens: 8000 });
    } catch (e) {
      await failImageRead(db, readId, t0);
      if (e instanceof AiQuotaError) throw new AppError(429, "ai_quota_exhausted", "Workers AI đã hết hạn mức miễn phí trong ngày (đặt lại lúc 07:00 giờ Việt Nam). Hãy dùng Excel/CSV hoặc dán bảng.");
      throw new AppError(502, "ai_failed", "AI đọc ảnh đang quá tải hoặc không đọc được — thử lại sau ít phút, hoặc dùng Excel/CSV / dán bảng");
    }
    if (!read.read.rows.length) {
      await failImageRead(db, readId, t0);
      throw new AppError(422, "no_rows", "Không thấy dòng hàng nào trong ảnh — chụp rõ bảng hàng hoá, đủ sáng rồi thử lại");
    }
    const raws: RawReceiptRow[] = invoiceToRaw(read.read);
    const res = await analyzeReceiptRows(db, raws, ctxOf(c, b.supplierId));
    const total = checkTotal(rawTotals(raws), read.read.total);
    const warnings = [...res.warnings];
    if (total.mismatch) warnings.push(`Tổng các dòng đọc được (${total.computed.toLocaleString(NUM_LOCALE)} ₫) lệch tổng in trên ảnh (${total.declared!.toLocaleString(NUM_LOCALE)} ₫) ${total.diff > 0 ? "+" : "−"}${Math.abs(total.diff).toLocaleString(NUM_LOCALE)} ₫ — kiểm lại số lượng/đơn giá từng dòng`);
    const ms = Date.now() - t0;
    await db.batch([
      db.prepare(`UPDATE bulk_image_reads SET status = 'done', cells = ?, duration_ms = ? WHERE id = ?`).bind(res.lines.length, ms, readId),
      auditStmt(c, { action: "receipt.image_read", entity: "supplier", entityId: b.supplierId ?? 0, after: { rows: res.lines.length, ready: res.summary.ready, unmatched: res.summary.unmatched, totalMismatch: total.mismatch, ms, neurons: read.neurons } }),
    ]);
    const u = await imageUsage(db, day);
    return c.json({
      source: "image", ...res, warnings, ms,
      invoice: { supplier: read.read.supplier, invoiceNo: read.read.invoiceNo, invoiceDate: read.read.invoiceDate },
      total, ai: { usedToday: u.used, dailyLimit: u.limit },
    });
  } catch (e) {
    await failImageRead(db, readId, t0).catch(() => {});
    throw e;
  }
});

// ---------------------------------------------------------------- chọn tay hàng cho một dòng
const resolveSchema = z.object({
  productId: z.number().int().positive(),
  supplierId: supplierIdOf,
  raw: z.object({
    code: z.string().max(100).default(""), name: z.string().max(200).default(""), qty: z.string().max(40).default(""), unit: z.string().max(40).default(""),
    cost: z.string().max(40).default(""), discount: z.string().max(40).default(""), expires: z.string().max(40).default(""), lot: z.string().max(60).default(""),
  }),
});
receiptImportRoutes.post(`${BASE}/resolve`, requirePerm("inventory.write"), async (c) => {
  const b = await parseBody(c, resolveSchema);
  const line = await resolveManual(c.env.DB, { line: 0, ...b.raw }, b.productId, ctxOf(c, b.supplierId));
  if (!line) throw new AppError(422, "invalid_product", "Mặt hàng không tồn tại hoặc đã ngừng kinh doanh");
  return c.json({ line });
});
