/**
 * Nhập dòng hàng vào Báo giá từ Excel (.xlsx), CSV (UTF-8) hoặc bảng dán từ Excel/Google Sheets.
 * CHỈ PHÂN TÍCH (không ghi DB): trả về các dòng đã khớp hàng + đơn vị + giá bảng để người dùng duyệt rồi thêm vào form Tạo báo giá.
 * Quyền: b2b.write (giống tạo báo giá). Đơn giá ghi tay trong file chỉ áp khi người dùng có quyền duyệt giá (b2b.approve).
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { AppError } from "../lib/errors";
import { parseBody } from "../services/http";
import { buildXlsx, XLSX_MIME } from "../services/xlsx";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, parseImportFile } from "../services/import-parse";
import { sampleRows } from "../services/import-excel";
import {
  QUOTE_IMPORT_COLS,
  QUOTE_IMPORT_MAX_LINES,
  QUOTE_IMPORT_NOTES,
  analyzeQuoteRows,
  pasteToSheet,
  quoteSheetToRawRows,
  resolveQuoteLineManual,
  type QuoteImportContext,
} from "../services/quote-import";
import { csvCell, readUpload } from "./imports";

export const quoteImportRoutes = new Hono<AppBindings>();

const BASE = "/quotes/import-lines";

async function loadQuoteImportCtx(c: Context<AppBindings>, customerId: number | null | undefined): Promise<QuoteImportContext> {
  const canEditPrice = can(c.get("user").role, "b2b.approve");
  if (!customerId) return { customerId: null, customerGroupId: null, canEditPrice };
  const cu = await c.env.DB
    .prepare(`SELECT id, customer_group_id FROM customers WHERE id = ? AND active = 1 AND merged_into IS NULL`)
    .bind(customerId)
    .first<{ id: number; customer_group_id: number | null }>();
  if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng đang hoạt động");
  return { customerId: cu.id, customerGroupId: cu.customer_group_id, canEditPrice };
}

// ---------------------------------------------------------------- file mẫu
const templateData = () => ({
  header: QUOTE_IMPORT_COLS.map((x) => x.header),
  rows: sampleRows(QUOTE_IMPORT_COLS),
});

quoteImportRoutes.get(`${BASE}/template.xlsx`, requirePerm("b2b.write"), () => {
  const t = templateData();
  const bytes = buildXlsx([
    {
      name: "Báo giá",
      columns: t.header.map((h, i) => ({ header: h, type: "text" as const, width: i === 1 ? 30 : i === 5 ? 24 : 16 })),
      rows: t.rows,
    },
    {
      name: "Hướng dẫn",
      columns: [
        { header: "Cột", type: "text", width: 18 },
        { header: "Bắt buộc", type: "text", width: 11 },
        { header: "Ý nghĩa", type: "text", width: 96 },
      ],
      rows: [
        ...QUOTE_IMPORT_COLS.map((x) => [x.header, x.required ? "Có" : "", x.hint]),
        ["", "", ""],
        ["Lưu ý", "", `Điền Mã hàng HOẶC Tên hàng (Mã hàng khớp chắc chắn nhất). Xoá các dòng ví dụ trước khi tải lên. Tối đa ${QUOTE_IMPORT_MAX_LINES} dòng mỗi báo giá.`],
        ...QUOTE_IMPORT_NOTES.map((n) => ["", "", n]),
      ],
    },
  ]);
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "content-type": XLSX_MIME,
      "content-disposition": `attachment; filename="mau-nhap-bao-gia.xlsx"`,
      "cache-control": "no-store",
    },
  });
});

quoteImportRoutes.get(`${BASE}/template.csv`, requirePerm("b2b.write"), () => {
  const t = templateData();
  const csv = "\uFEFF" + [t.header, ...t.rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="mau-nhap-bao-gia.csv"`,
      "cache-control": "no-store",
    },
  });
});

// ---------------------------------------------------------------- tải file Excel / CSV
quoteImportRoutes.post(`${BASE}/file`, requirePerm("b2b.write"), async (c) => {
  const { bytes, filename } = await readUpload(c);
  let cid: number | null = null;
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  if (typeof form.customerId === "string" && /^\d+$/.test(form.customerId)) cid = Number(form.customerId);
  const ctx = await loadQuoteImportCtx(c, cid);
  const sheet = parseImportFile(bytes, filename);
  const t = quoteSheetToRawRows(sheet);
  if (!t.rows.length) throw new AppError(422, "empty_file", "File không có dòng hàng nào");
  const res = await analyzeQuoteRows(c.env.DB, t.rows, ctx, t.errorsByLine);
  return c.json({ source: "file", filename, format: sheet.format, headerless: t.headerless, ignoredColumns: t.ignoredColumns, ...res });
});

// ---------------------------------------------------------------- dán từ Excel / Google Sheets
const pasteSchema = z.object({
  text: z.string().min(1).max(400_000),
  customerId: z.number().int().positive().nullish(),
});
quoteImportRoutes.post(`${BASE}/paste`, requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, pasteSchema);
  const ctx = await loadQuoteImportCtx(c, b.customerId);
  const sheet = pasteToSheet(b.text);
  if (sheet.rows.length + 1 > IMPORT_MAX_ROWS + 1) throw new AppError(422, "too_many_rows", `Tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần`);
  const t = quoteSheetToRawRows(sheet);
  if (!t.rows.length) throw new AppError(422, "empty_file", "Chưa có dòng hàng nào trong bảng dán");
  const res = await analyzeQuoteRows(c.env.DB, t.rows, ctx, t.errorsByLine);
  return c.json({ source: "paste", headerless: t.headerless, ignoredColumns: t.ignoredColumns, ...res });
});

// ---------------------------------------------------------------- chọn tay hàng cho một dòng
const resolveSchema = z.object({
  productId: z.number().int().positive(),
  customerId: z.number().int().positive().nullish(),
  raw: z.object({
    code: z.string().max(100).default(""),
    name: z.string().max(200).default(""),
    qty: z.string().max(40).default(""),
    unit: z.string().max(40).default(""),
    price: z.string().max(40).default(""),
    note: z.string().max(200).default(""),
  }),
});
quoteImportRoutes.post(`${BASE}/resolve`, requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, resolveSchema);
  const ctx = await loadQuoteImportCtx(c, b.customerId);
  const line = await resolveQuoteLineManual(c.env.DB, { line: 0, ...b.raw }, b.productId, ctx);
  if (!line) throw new AppError(422, "invalid_product", "Mặt hàng không tồn tại hoặc đã ngừng bán");
  return c.json({ line });
});

export const QUOTE_IMPORT_LIMITS = { maxBytes: IMPORT_MAX_BYTES, maxLines: QUOTE_IMPORT_MAX_LINES };
