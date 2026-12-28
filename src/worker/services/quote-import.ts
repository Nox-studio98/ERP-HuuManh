/**
 * Nhập dòng hàng vào BÁO GIÁ từ file Excel (.xlsx), CSV (UTF-8) hoặc bảng dán từ Excel/Google Sheets.
 * CHỈ PHÂN TÍCH (không ghi DB): trả về danh sách dòng đã khớp hàng + quy đổi đơn vị + giá bán theo bảng giá khách
 * để người dùng duyệt/chọn lại rồi thêm vào form Tạo báo giá; lưu báo giá vẫn đi qua POST /quotes như cũ.
 */
import type { ParsedSheet } from "./import-parse";
import { IMPORT_MAX_ROWS } from "./import-parse";
import { mapColumns, parseDecimal, readRow, type ColDef } from "./import-excel";
import { foldVi, matchNames, type MatchCandidate, type MatchStatus } from "./name-match";
import { convertQty, loadProducts, type ProductInfo } from "./bulk-lines";
import { chatUnitOf } from "./chat-parse";
import { b2bPricesFor } from "./pricing";
import { parseVnd, pasteToSheet } from "./receipt-import";
import { IN_J, jarr } from "../lib/sql-in";

export const QUOTE_IMPORT_MAX_LINES = 200;

/** Cột chỉ để người dùng dễ lọc trong Excel (như Nhóm hàng ở file mẫu kèm bảng giá khách) — bỏ qua im lặng khi tải lên. */
const INFO_ONLY_COLS: ColDef[] = [
  { key: "group", header: "Nhóm hàng", aliases: ["Nhóm", "Danh mục", "Nhóm sản phẩm"], example: [""], hint: "Chỉ để tham khảo/lọc trong Excel." },
];

export const QUOTE_IMPORT_COLS: ColDef[] = [
  {
    key: "code",
    header: "Mã hàng",
    aliases: ["Mã", "SKU", "Mã vạch", "Barcode", "Mã hàng / mã vạch", "Mã hàng hoá"],
    example: ["CA-ROT", "", ""],
    hint: "Mã hàng (SKU) hoặc mã vạch — khớp chính xác nhất. Có thể để trống để khớp theo Tên hàng.",
  },
  {
    key: "name",
    header: "Tên hàng",
    aliases: ["Tên", "Tên hàng hoá", "Tên sản phẩm", "Hàng hoá", "Mặt hàng", "Diễn giải"],
    example: ["Cà rốt", "Cà chua", "Dưa leo"],
    hint: "Tên hàng; hệ thống tự khớp theo danh mục, từ điển tên gọi của khách và tìm gần đúng.",
  },
  {
    key: "qty",
    header: "Số lượng",
    aliases: ["SL", "Số lượng báo giá", "Khối lượng"],
    example: ["20", "15", "10"],
    hint: "Số lượng theo Đơn vị bên cạnh (dùng dấu . hoặc , cho số thập phân). Có thể để trống rồi nhập sau trên báo giá.",
  },
  {
    key: "unit",
    header: "Đơn vị",
    aliases: ["ĐVT", "Đơn vị tính"],
    example: ["kg", "kg", "kg"],
    hint: "Đơn vị của hàng (kg, thùng, bó…) hoặc g/lạng để tự đổi sang kg. Để trống = đơn vị chính.",
  },
  {
    key: "price",
    header: "Đơn giá",
    aliases: ["Giá báo", "Giá bán", "Giá", "Đơn giá báo", "Đơn giá bán"],
    example: ["", "28000", ""],
    hint: "Tuỳ chọn (VND theo đúng Đơn vị ở cột bên cạnh, vd đ/kg hoặc đ/Quả). Để trống = tự lấy theo bảng giá / giá gợi ý của khách hàng.",
  },
  {
    key: "note",
    header: "Ghi chú",
    aliases: ["Ghi chú dòng", "Note", "Diễn giải thêm"],
    example: ["Hàng loại 1", "", ""],
    hint: "Tuỳ chọn, tối đa 200 ký tự.",
  },
];

export const QUOTE_IMPORT_NOTES = [
  "Chỉ thêm các dòng hợp lệ vào báo giá đang soạn; mọi quy tắc duyệt giảm giá sâu / dưới giá vốn và thuế GTGT vẫn áp dụng khi bấm Lưu báo giá.",
  "Cột Đơn giá để trống sẽ tự lấy theo bảng giá sỉ hoặc giá gợi ý (lần bán gần nhất / giá nhập + % lãi) của khách hàng đang chọn.",
  "Nếu file chưa có cột Số lượng, các dòng vẫn được nạp vào báo giá để bạn điền số lượng nhanh ngay trên bảng.",
];

export interface RawQuoteRow {
  line: number;
  code: string;
  name: string;
  qty: string;
  unit: string;
  price: string;
  note: string;
}

export type QuoteMatchVia = "code" | "barcode" | "unit_barcode" | "alias" | "rule" | "fuzzy" | "manual";

export interface QuoteImportLine {
  idx: number;
  line: number;
  raw: { code: string; name: string; qty: string; unit: string; price: string; note: string };
  status: MatchStatus | "error";
  via?: QuoteMatchVia;
  reason?: string;
  productId?: number;
  productName?: string;
  sku?: string;
  baseUnit?: string;
  units: string[];
  candidates: MatchCandidate[];
  unit: string | null;
  /** Hệ số quy đổi của đơn vị `unit` so với đơn vị chính (1000 = đơn vị chính; vd 570 cho Quả, 10000 cho thùng 10kg). */
  factor: number;
  qty: number | null;
  /** Đơn giá trên 1 đơn vị bán `unit` dùng để hiển thị/xem trước (ưu tiên giá file nếu có quyền sửa giá, không thì giá bảng/gợi ý quy đổi theo `unit`). */
  unitPrice: number | null;
  /** Đơn giá từ bảng giá / gợi ý của khách quy đổi theo đơn vị `unit`. */
  listPrice: number | null;
  /** Giá nhập tay trong file (VND / đơn vị `unit`), chỉ áp vào dòng khi có quyền sửa giá (b2b.approve). */
  filePrice: number | null;
  priceSource: "file" | "price_list" | "suggested" | null;
  note: string | null;
  issues: string[];
  notes: string[];
  ready: boolean;
}

export interface QuoteImportContext {
  customerId: number | null;
  customerGroupId: number | null;
  canEditPrice: boolean;
}

export interface QuoteImportResult {
  lines: QuoteImportLine[];
  summary: { rows: number; ready: number; needReview: number; unmatched: number };
  warnings: string[];
}

const POSITIONAL = ["name", "qty", "unit", "price", "note"] as const;

export { pasteToSheet };

/** Chuyển bảng đọc từ file/dán thành danh sách dòng thô. Nếu không có dòng tiêu đề khớp Mã hàng / Tên hàng thì coi là bảng không tiêu đề. */
export function quoteSheetToRawRows(sheet: ParsedSheet): {
  rows: RawQuoteRow[];
  errorsByLine: Map<number, string[]>;
  ignoredColumns: string[];
  headerless: boolean;
  hasGroupCol: boolean;
} {
  const cols = QUOTE_IMPORT_COLS;
  const allCols = [...cols, ...INFO_ONLY_COLS];
  const errorsByLine = new Map<number, string[]>();
  let { idx, ignored } = mapColumns(allCols, sheet);
  const hasGroupCol = idx.has("group");
  let headerless = false;
  let dataRows = sheet.rows;
  let work = sheet;
  if (!idx.has("name") && !idx.has("code")) {
    headerless = true;
    work = {
      ...sheet,
      header: POSITIONAL.map((k) => cols.find((c) => c.key === k)!.header),
      rows: [{ line: 0, cells: sheet.header }, ...sheet.rows],
    };
    dataRows = work.rows;
    ({ idx, ignored } = mapColumns(cols, work));
    ignored = [];
  }
  const out: RawQuoteRow[] = [];
  for (const r of dataRows) {
    const errs: string[] = [];
    const f = readRow(work, cols, idx, r, errs);
    if (!Object.values(f).some((v) => v)) continue;
    const line = r.line || 1;
    if (errs.length) errorsByLine.set(line, errs);
    out.push({
      line,
      code: f.code ?? "",
      name: f.name ?? "",
      qty: f.qty ?? "",
      unit: f.unit ?? "",
      price: f.price ?? "",
      note: f.note ?? "",
    });
  }
  return { rows: out, errorsByLine, ignoredColumns: ignored.filter(Boolean), headerless, hasGroupCol };
}

export type EmptyQtyMode = "auto" | "1" | "0";

/** Lọc bớt các dòng để trống Số lượng trước khi áp giới hạn 200 dòng (dùng khi chủ tải bảng danh mục hàng của khách rồi chỉ điền SL ở những món cần báo giá). */
export function filterEmptyQtyRows(
  rows: RawQuoteRow[],
  mode: EmptyQtyMode,
  hasGroupCol: boolean,
): { rows: RawQuoteRow[]; skippedEmptyQty: number; autoFiltered: boolean } {
  if (mode === "0") return { rows, skippedEmptyQty: 0, autoFiltered: false };
  const withQty = rows.filter((r) => r.qty.trim() !== "");
  const emptyCount = rows.length - withQty.length;
  if (mode === "1") return { rows: withQty, skippedEmptyQty: emptyCount, autoFiltered: false };
  if (hasGroupCol && withQty.length > 0 && emptyCount > 0) {
    return { rows: withQty, skippedEmptyQty: emptyCount, autoFiltered: true };
  }
  return { rows, skippedEmptyQty: 0, autoFiltered: false };
}

/** Dựng dữ liệu bảng danh mục hàng đang bán + đơn giá hiện tại theo khách hàng để tải xuống file mẫu .xlsx / .csv. */
export async function buildCustomerQuoteTemplate(
  db: D1Database,
  opts: { customerId: number; customerGroupId: number | null; groupId?: number | null },
): Promise<{
  rows: (string | number)[][];
  totalProducts: number;
  pricedCount: number;
  truncated: boolean;
}> {
  const where = [`p.active = 1`, `p.merged_into IS NULL`, `p.kind = 'goods'`];
  const binds: unknown[] = [];
  if (opts.groupId) {
    where.push(`(p.group_id = ? OR p.group_id IN (SELECT id FROM product_groups WHERE parent_id = ?))`);
    binds.push(opts.groupId, opts.groupId);
  }
  const { results } = await db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.base_unit, pg.name AS group_name
         FROM products p
         LEFT JOIN product_groups pg ON pg.id = p.group_id
        WHERE ${where.join(" AND ")}
        ORDER BY COALESCE(pg.name, 'zzzz'), p.name, p.id
        LIMIT ?`,
    )
    .bind(...binds, IMPORT_MAX_ROWS + 1)
    .all<{ id: number; sku: string; name: string; base_unit: string; group_name: string | null }>();

  const truncated = results.length > IMPORT_MAX_ROWS;
  const list = truncated ? results.slice(0, IMPORT_MAX_ROWS) : results;
  const ids = list.map((p) => p.id);
  const priceMap = new Map<number, number>();
  if (ids.length) {
    const { prices, sugs } = await b2bPricesFor(db, {
      productIds: ids,
      customerGroupId: opts.customerGroupId,
      customerId: opts.customerId,
    });
    for (const id of ids) {
      const v = prices.get(id)?.unitPrice ?? sugs.get(id)?.suggested;
      if (v != null && v > 0) priceMap.set(id, v);
    }
  }
  const rows: (string | number)[][] = list.map((p) => [
    p.sku,
    p.name,
    p.group_name ?? "",
    "",
    p.base_unit,
    priceMap.get(p.id) ?? "",
    "",
  ]);
  return { rows, totalProducts: list.length, pricedCount: priceMap.size, truncated };
}

interface ProdRow {
  id: number;
  name: string;
  sku: string;
  baseUnit: string;
  matchedUnit: string | null;
}

async function findByCode(db: D1Database, code: string): Promise<{ p: ProdRow; via: QuoteMatchVia } | null> {
  const sel = `SELECT p.id, p.name, p.sku, p.base_unit AS baseUnit`;
  let p = await db
    .prepare(
      `${sel}, NULL AS matchedUnit, (p.sku = ?1) AS isSku
         FROM products p
        WHERE (p.sku = ?1 OR p.barcode = ?1 OR upper(p.sku) = upper(?1)) AND p.active = 1 AND p.merged_into IS NULL
        ORDER BY (p.sku = ?1) DESC LIMIT 1`,
    )
    .bind(code)
    .first<any>();
  if (p) return { p, via: p.isSku || p.sku.toUpperCase() === code.toUpperCase() ? "code" : "barcode" };
  p = await db
    .prepare(
      `${sel}, pu.unit AS matchedUnit
         FROM product_units pu JOIN products p ON p.id = pu.product_id
        WHERE pu.barcode = ? AND p.active = 1 AND p.merged_into IS NULL`,
    )
    .bind(code)
    .first<any>();
  return p ? { p, via: "unit_barcode" } : null;
}

const unitNames = (p: ProductInfo) => [...new Set([p.baseUnit, ...p.units.map((u) => u.unit)])];
const factorOf = (p: ProductInfo, unit: string) => (unit === p.baseUnit ? 1000 : p.units.find((u) => u.unit === unit)?.factorMilli ?? 1000);

function resolveUnit(p: ProductInfo, text: string, defaultUnit: string): { unit: string; qtyMul: number } | { error: string } {
  const t = text.trim();
  if (!t) return { unit: defaultUnit, qtyMul: 1 };
  const names = unitNames(p);
  const exact = names.find((n) => foldVi(n) === foldVi(t));
  if (exact) return { unit: exact, qtyMul: 1 };
  const cu = chatUnitOf(t);
  if (cu) {
    const probe = convertQty(1, cu, p, null);
    if (probe.ok) return { unit: probe.unit, qtyMul: probe.qty };
  }
  return { error: `Đơn vị “${t}” chưa có ở hàng này (có: ${names.join(", ")})` };
}

const blankLine = (r: RawQuoteRow, idx: number): QuoteImportLine => ({
  idx,
  line: r.line,
  raw: { code: r.code, name: r.name, qty: r.qty, unit: r.unit, price: r.price, note: r.note },
  status: "missing",
  units: [],
  candidates: [],
  unit: null,
  factor: 1000,
  qty: null,
  unitPrice: null,
  listPrice: null,
  filePrice: null,
  priceSource: null,
  note: r.note.trim() ? r.note.trim().slice(0, 200) : null,
  issues: [],
  notes: [],
  ready: false,
});

function applyProductToQuoteLine(
  base: QuoteImportLine,
  r: RawQuoteRow,
  p: ProductInfo,
  extra: { sku: string; matchedUnit: string | null },
  resolvedPrice: { price: number; source: "price_list" | "suggested" } | null,
  canEditPrice: boolean,
): QuoteImportLine {
  const out: QuoteImportLine = {
    ...base,
    productId: p.id,
    productName: p.name,
    sku: extra.sku,
    baseUnit: p.baseUnit,
    units: unitNames(p),
    listPrice: null,
    issues: [...base.issues],
    notes: [...base.notes],
  };

  // Số lượng: tuỳ chọn; nếu nhập phải > 0
  const qtyText = r.qty.trim();
  let qty: number | null = null;
  if (qtyText) {
    const q = parseDecimal(qtyText);
    if (q === undefined || q === null || q <= 0) out.issues.push(`Số lượng “${r.qty}” không hợp lệ (phải là số > 0)`);
    else if (q > 1_000_000) out.issues.push("Số lượng quá lớn (tối đa 1.000.000)");
    else qty = q;
  } else {
    out.notes.push("Chưa có số lượng — có thể điền sau trên bảng báo giá");
  }

  // Đơn vị & hệ số quy đổi
  const ru = resolveUnit(p, r.unit, extra.matchedUnit ?? p.baseUnit);
  let qtyMul = 1;
  if ("error" in ru) {
    out.issues.push(ru.error);
    out.unit = null;
    out.factor = 1000;
  } else {
    out.unit = ru.unit;
    out.factor = factorOf(p, ru.unit);
    qtyMul = ru.qtyMul;
  }
  if (qty != null && qtyMul !== 1) {
    qty = Math.round(qty * qtyMul * 1000) / 1000;
    out.notes.push(`Đổi ${qtyText} ${r.unit.trim()} → ${qty} ${out.unit}`);
  }
  out.qty = qty;

  // Quy đổi đơn giá bảng / giá gợi ý sang đúng đơn vị bán của dòng (`out.unit`)
  const listPerUnit = resolvedPrice
    ? out.factor === 1000
      ? resolvedPrice.price
      : Math.round((resolvedPrice.price * out.factor) / 1000)
    : null;
  out.listPrice = listPerUnit;

  // Đơn giá trong file hiểu theo ĐÚNG đơn vị bán của dòng (`out.unit`, vd 3.000đ/Quả, 20.000đ/trái, 220.000đ/thùng).
  // Nếu trùng giá bảng/gợi ý đã quy đổi thì giữ nguyên nguồn giá bảng; khác giá bảng & có quyền b2b.approve thì lưu filePrice.
  const pv = parseVnd(r.price);
  if (pv === undefined) {
    out.issues.push(`Đơn giá “${r.price}” không hợp lệ`);
  } else if (pv !== null) {
    if (pv <= 0) {
      out.issues.push("Đơn giá phải lớn hơn 0");
    } else if (resolvedPrice && listPerUnit != null && pv === listPerUnit) {
      out.unitPrice = listPerUnit;
      out.priceSource = resolvedPrice.source;
      if (resolvedPrice.source === "suggested") out.notes.push("Đang dùng giá gợi ý");
    } else if (canEditPrice) {
      out.filePrice = pv;
      out.unitPrice = pv;
      out.priceSource = "file";
    } else {
      out.notes.push("Chỉ chủ/quản lý mới sửa đơn giá tay — đang áp giá theo bảng giá khách");
    }
  }
  if (out.unitPrice == null && resolvedPrice && listPerUnit != null) {
    out.unitPrice = listPerUnit;
    out.priceSource = resolvedPrice.source;
    if (resolvedPrice.source === "suggested") out.notes.push("Đang dùng giá gợi ý");
  }
  if (out.unitPrice == null || out.unitPrice <= 0) {
    out.issues.push(canEditPrice ? "Chưa có giá bán — nhập đơn giá hoặc cài bảng giá" : "Mặt hàng chưa có giá bán trong bảng giá");
  }

  if (r.note.trim().length > 200) out.notes.push("Ghi chú dài quá 200 ký tự, đã rút gọn");

  out.ready = !out.issues.length && !!out.unit && (out.unitPrice ?? 0) > 0;
  return out;
}

/** Phân tích danh sách dòng thô cho báo giá (chỉ đọc DB). */
export async function analyzeQuoteRows(
  db: D1Database,
  raws: RawQuoteRow[],
  ctx: QuoteImportContext,
  errorsByLine?: Map<number, string[]>,
): Promise<QuoteImportResult> {
  const warnings: string[] = [];
  if (raws.length > QUOTE_IMPORT_MAX_LINES) {
    warnings.push(`Chỉ đọc ${QUOTE_IMPORT_MAX_LINES} dòng đầu (file có ${raws.length} dòng) — mỗi báo giá tối đa ${QUOTE_IMPORT_MAX_LINES} dòng`);
    raws = raws.slice(0, QUOTE_IMPORT_MAX_LINES);
  }

  // 1) Khớp theo mã hàng / mã vạch
  const byCode = new Map<number, { p: ProdRow; via: QuoteMatchVia }>();
  const codeCache = new Map<string, { p: ProdRow; via: QuoteMatchVia } | null>();
  for (let i = 0; i < raws.length; i++) {
    const code = raws[i].code.trim();
    if (!code) continue;
    if (!codeCache.has(code)) codeCache.set(code, await findByCode(db, code));
    const hit = codeCache.get(code);
    if (hit) byCode.set(i, hit);
  }

  // 2) Khớp theo tên (tận dụng từ điển tên gọi của chính khách hàng này + tìm gần đúng)
  const nameIdx = raws.map((r, i) => (byCode.has(i) || !r.name.trim() ? -1 : i)).filter((i) => i >= 0);
  const nameMatches = nameIdx.length ? await matchNames(db, ctx.customerId, nameIdx.map((i) => raws[i].name)) : [];
  const nameOf = new Map(nameIdx.map((i, k) => [i, nameMatches[k]]));

  // Nạp thông tin hàng + bảng giá sỉ / giá gợi ý theo khách trong 1 lượt
  const ids = new Set<number>();
  byCode.forEach((h) => ids.add(h.p.id));
  nameMatches.forEach((m) => {
    if (m.productId) ids.add(m.productId);
    m.candidates.forEach((c) => ids.add(c.productId));
  });
  const idList = [...ids];
  const infos = await loadProducts(db, idList);
  const skuMap = new Map<number, string>();
  if (idList.length) {
    const { results } = await db.prepare(`SELECT id, sku FROM products WHERE id ${IN_J}`).bind(jarr(idList)).all<{ id: number; sku: string }>();
    for (const r of results) skuMap.set(r.id, r.sku);
  }
  const priceMap = new Map<number, { price: number; source: "price_list" | "suggested" }>();
  if (idList.length) {
    const { prices, sugs } = await b2bPricesFor(db, {
      productIds: idList,
      customerGroupId: ctx.customerGroupId,
      customerId: ctx.customerId,
    });
    for (const id of idList) {
      const pr = prices.get(id);
      const sg = sugs.get(id);
      if (pr) priceMap.set(id, { price: pr.unitPrice, source: "price_list" });
      else if (sg) priceMap.set(id, { price: sg.suggested, source: "suggested" });
    }
  }

  const lines: QuoteImportLine[] = [];
  raws.forEach((r, i) => {
    let ln = blankLine(r, i);
    const fileErrs = errorsByLine?.get(r.line);
    if (fileErrs?.length) {
      ln.issues.push(...fileErrs);
      ln.status = "error";
      lines.push(ln);
      return;
    }
    if (!r.code.trim() && !r.name.trim()) {
      ln.issues.push("Thiếu mã hàng hoặc tên hàng");
      ln.status = "error";
      lines.push(ln);
      return;
    }

    let pid: number | undefined;
    let matchedUnit: string | null = null;
    const hit = byCode.get(i);
    if (hit) {
      pid = hit.p.id;
      matchedUnit = hit.p.matchedUnit;
      ln.status = "ok";
      ln.via = hit.via;
      ln.reason =
        hit.via === "code"
          ? `Khớp mã hàng ${hit.p.sku}`
          : hit.via === "barcode"
            ? "Khớp mã vạch"
            : `Khớp mã vạch đơn vị ${hit.p.matchedUnit}`;
    } else {
      const m = nameOf.get(i);
      if (m) {
        ln.status = m.status;
        ln.reason = m.reason;
        ln.candidates = m.candidates;
        ln.via = m.via === "customer_alias" ? "alias" : (m.via as QuoteMatchVia | undefined);
        if (m.productId) pid = m.productId;
      } else if (r.code.trim()) {
        ln.status = "missing";
        ln.reason = `Không tìm thấy hàng mang mã / mã vạch “${r.code.trim()}”`;
      }
    }

    const p = pid ? infos.get(pid) : undefined;
    if (!p || !pid) {
      if (ln.status === "ok" || ln.status === "guess") ln.status = "missing";
      ln.issues.push(ln.status === "choose" ? "Chọn một mặt hàng trong gợi ý (hoặc tìm tay)" : "Chưa khớp được hàng — chọn tay hoặc bỏ dòng này");
      lines.push(ln);
      return;
    }
    ln = applyProductToQuoteLine(ln, r, p, { sku: skuMap.get(pid) ?? "", matchedUnit }, priceMap.get(pid) ?? null, ctx.canEditPrice);
    if (ln.status === "guess") ln.ready = false;
    lines.push(ln);
  });

  // Đánh dấu hàng trùng trong file
  const seen = new Map<string, number>();
  for (const l of lines) {
    if (!l.productId || !l.unit) continue;
    const k = `${l.productId}|${l.unit}`;
    if (seen.has(k)) l.notes.push(`Trùng mặt hàng với dòng ${seen.get(k)} — sẽ cộng gộp số lượng khi thêm vào báo giá`);
    else seen.set(k, l.line);
  }

  return {
    lines,
    summary: {
      rows: lines.length,
      ready: lines.filter((l) => l.ready).length,
      needReview: lines.filter((l) => !l.ready && !!l.productId).length,
      unmatched: lines.filter((l) => !l.productId).length,
    },
    warnings,
  };
}

/** Chọn tay mặt hàng cho một dòng bị lỗi/chưa khớp → tính lại đơn vị, số lượng và giá bán. */
export async function resolveQuoteLineManual(
  db: D1Database,
  raw: RawQuoteRow,
  productId: number,
  ctx: QuoteImportContext,
  idx = 0,
): Promise<QuoteImportLine | null> {
  const p = (await loadProducts(db, [productId])).get(productId);
  const ex = await db
    .prepare(`SELECT sku FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`)
    .bind(productId)
    .first<{ sku: string }>();
  if (!p || !ex) return null;
  const { prices, sugs } = await b2bPricesFor(db, {
    productIds: [productId],
    customerGroupId: ctx.customerGroupId,
    customerId: ctx.customerId,
  });
  const pr = prices.get(productId);
  const sg = sugs.get(productId);
  const resolved = pr ? { price: pr.unitPrice, source: "price_list" as const } : sg ? { price: sg.suggested, source: "suggested" as const } : null;
  const base = blankLine(raw, idx);
  base.status = "ok";
  base.via = "manual";
  base.reason = "Chọn tay";
  return applyProductToQuoteLine(base, raw, p, { sku: ex.sku, matchedUnit: null }, resolved, ctx.canEditPrice);
}
