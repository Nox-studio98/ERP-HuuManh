/**
 * Nhập dòng hàng vào PHIẾU NHẬP từ Excel/CSV, bảng dán từ Excel hoặc ảnh hoá đơn/phiếu giao của NCC (docs/BAN-GIAO-ASTRYX.md, nhóm Giao dịch).
 * CHỈ PHÂN TÍCH: không ghi DB. Kết quả là các dòng đã khớp hàng + đổi đơn vị để màn duyệt cho nhân viên sửa rồi mới thêm vào phiếu nháp
 * (mọi quy tắc phiếu nhập — giảm giá, chi phí, VAT, cảnh báo giá, trùng số HĐ, biên lãi, hàng Dịch vụ — vẫn áp ở bước lưu/ghi sổ như cũ).
 *
 * Khớp hàng (không nhân đôi logic nhập hàng loạt):
 *   1. mã hàng (SKU) → mã vạch hàng → mã vạch đơn vị quy đổi;
 *   2. tên: dùng lại `matchNames` (từ điển tên gọi + quy tắc `bulk.rule_*` + so gần đúng) của nhập đơn hàng loạt;
 *   3. gợi ý theo NCC: tên mơ hồ mà đúng MỘT ứng viên là hàng NCC này hay cung cấp (product_suppliers / lô đã nhập từ NCC) → "đoán".
 * Đơn vị: tên đơn vị của hàng (bỏ dấu) → không thì quy đổi cân (g/lạng → kg) bằng `convertQty` của nhập hàng loạt. Số lượng lưu milli.
 */
import type { ParsedSheet } from "./import-parse";
import { mapColumns, parseDecimal, parseMoney, readRow, type ColDef } from "./import-excel";
import { foldVi, matchNames, type MatchCandidate, type MatchStatus } from "./name-match";
import { convertQty, loadProducts, type ProductInfo } from "./bulk-lines";
import { chatUnitOf } from "./chat-parse";

export const RECEIPT_IMPORT_MAX_LINES = 300;

export const RECEIPT_IMPORT_COLS: ColDef[] = [
  { key: "code", header: "Mã hàng", aliases: ["Mã", "SKU", "Mã vạch", "Barcode", "Mã hàng / mã vạch", "Mã hàng hoá"], example: ["CA-ROT", "", ""], hint: "Mã hàng (SKU) hoặc mã vạch — khớp chắc chắn nhất. Để trống thì khớp theo Tên hàng." },
  { key: "name", header: "Tên hàng", aliases: ["Tên", "Tên hàng hoá", "Tên sản phẩm", "Hàng hoá", "Mặt hàng", "Diễn giải"], example: ["Cà rốt", "Cà chua", "Dưa leo"], hint: "Tên hàng theo hoá đơn NCC; hệ thống tự khớp với danh mục (bỏ dấu, đảo từ, sai chính tả nhẹ, tên gọi trong từ điển)." },
  { key: "qty", header: "Số lượng", aliases: ["SL", "Số lượng nhập", "Thực nhận", "Số lượng thực nhận"], required: true, example: ["20", "15", "10"], hint: "Số lượng theo Đơn vị bên cạnh (số thập phân dùng dấu , hoặc .)." },
  { key: "unit", header: "Đơn vị", aliases: ["ĐVT", "Đơn vị tính"], example: ["kg", "kg", "kg"], hint: "Đơn vị của hàng (kg, thùng, bó…) hoặc g/lạng để đổi sang kg. Để trống = đơn vị chính (hoặc đơn vị của mã vạch)." },
  { key: "cost", header: "Đơn giá nhập", aliases: ["Đơn giá", "Giá nhập", "Giá"], example: ["18000", "22000", "15000"], hint: "Giá nhập VND trên MỘT đơn vị ở cột Đơn vị. Để trống = lấy giá thoả thuận với NCC hoặc giá lần nhập gần nhất (nếu có quyền xem giá vốn)." },
  { key: "discount", header: "Chiết khấu", aliases: ["Giảm giá", "CK", "Chiết khấu dòng", "Giảm giá dòng"], example: ["", "5%", "10000"], hint: "Tuỳ chọn. Số tiền (VND) hoặc phần trăm kèm dấu %, tính trên thành tiền dòng." },
  { key: "expires", header: "HSD", aliases: ["Hạn dùng", "Hạn sử dụng", "Hết hạn", "Ngày hết hạn"], example: ["", "", "20/12/2026"], hint: "Tuỳ chọn. Hạn dùng dạng dd/mm/yyyy hoặc yyyy-mm-dd; để trống = tự tính theo hạn dùng của hàng." },
  { key: "lot", header: "Số lô", aliases: ["Lô", "Lô NCC", "Mã lô NCC"], example: ["", "", ""], hint: "Tuỳ chọn, chỉ để đọc: hệ thống tự sinh mã lô khi ghi sổ, số lô của NCC chưa được lưu." },
];
export const RECEIPT_IMPORT_NOTES = [
  "Chỉ thêm dòng NHÁP vào phiếu nhập đang mở: giảm giá, chi phí nhập, VAT, cảnh báo giá tăng, chặn trùng số hoá đơn và biên lãi vẫn kiểm ở bước lưu / ghi sổ.",
  "Dòng chưa khớp được hàng thì chọn tay hoặc bỏ ở màn duyệt; hàng loại Dịch vụ không nhập kho.",
  "Ảnh hoá đơn: tối đa theo hạn mức ảnh mỗi ngày của cửa hàng (dùng chung với nhập đơn hàng loạt).",
];

// ---------------------------------------------------------------- kiểu dữ liệu
export interface RawReceiptRow {
  /** số dòng trong file / văn bản gốc (hoặc thứ tự dòng trong ảnh) */
  line: number;
  code: string; name: string; qty: string; unit: string; cost: string; discount: string; expires: string; lot: string;
  /** thành tiền in trên chứng từ (chỉ ảnh) — để đối chiếu */
  amount?: number | null;
}

export type ImportMatchVia = "code" | "barcode" | "unit_barcode" | "alias" | "rule" | "fuzzy" | "supplier" | "manual";

export interface ReceiptImportLine {
  /** số thứ tự dòng trong kết quả (0-based) */
  idx: number;
  line: number;
  raw: { code: string; name: string; qty: string; unit: string; cost: string; discount: string; expires: string; lot: string };
  status: MatchStatus | "error";
  via?: ImportMatchVia;
  reason?: string;
  productId?: number;
  productName?: string;
  sku?: string;
  baseUnit?: string;
  /** các đơn vị nhận được của hàng (để chọn lại) */
  units: string[];
  isService: boolean;
  candidates: (MatchCandidate & { fromSupplier?: boolean })[];
  /** số lượng ở đơn vị `unit` (số thập phân) và milli đơn vị chính */
  unit: string | null;
  qty: number | null;
  qtyMilli: number | null;
  unitCost: number | null;
  /** nguồn của đơn giá: file/ảnh | giá thoả thuận NCC | lần nhập gần nhất | chưa có */
  costSource: "file" | "agreed" | "last" | null;
  discount: number;
  expiresAt: string | null;
  /** thành tiền in trên chứng từ (ảnh), nếu có */
  declaredAmount: number | null;
  issues: string[];
  notes: string[];
  /** đủ điều kiện để thêm vào phiếu ngay */
  ready: boolean;
}

export interface ImportContext {
  supplierId: number | null;
  /** người dùng có quyền xem giá vốn → mới được gợi ý giá thoả thuận / lần nhập gần nhất */
  canCost: boolean;
}

// ---------------------------------------------------------------- phân tích số / ngày
/** "18.000", "18,000", "18000", "18000đ", "18000.5" → số nguyên VND; trống → null; sai → undefined. */
export function parseVnd(s: string): number | null | undefined {
  const t = s.trim();
  if (!t) return null;
  const m = parseMoney(t);
  if (m !== undefined) return m;
  const d = parseDecimal(t.replace(/[đ₫]|vnd/gi, "").trim());
  if (d === undefined || d === null) return d as undefined | null;
  return Math.round(d);
}

/** dd/mm/yyyy, d-m-yy, yyyy-mm-dd, số serial Excel → YYYY-MM-DD; trống → null; sai → undefined. */
export function parseDateLoose(s: string): string | null | undefined {
  const t = s.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t))) { d = +r[1]; m = +r[2]; y = r[3].length === 2 ? 2000 + +r[3] : +r[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(t) && Number(t) > 30000 && Number(t) < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400_000);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return undefined;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- bảng → dòng thô
const POSITIONAL: string[] = ["name", "qty", "unit", "cost", "discount", "expires"];

/** Bảng đọc từ file/dán → dòng thô. Không có dòng tiêu đề nhận ra được → coi là bảng không tiêu đề theo thứ tự Tên hàng, Số lượng, Đơn vị, Đơn giá nhập, Chiết khấu, HSD. */
export function sheetToRawRows(sheet: ParsedSheet): { rows: RawReceiptRow[]; errorsByLine: Map<number, string[]>; ignoredColumns: string[]; headerless: boolean } {
  const cols = RECEIPT_IMPORT_COLS;
  const errorsByLine = new Map<number, string[]>();
  let { idx, ignored } = mapColumns(cols, sheet);
  let headerless = false;
  let dataRows = sheet.rows;
  let work = sheet;
  if (!idx.has("qty") || (!idx.has("name") && !idx.has("code"))) {
    // bảng không tiêu đề: dòng đầu cũng là dữ liệu
    headerless = true;
    work = { ...sheet, header: POSITIONAL.map((k) => cols.find((c) => c.key === k)!.header), rows: [{ line: 0, cells: sheet.header }, ...sheet.rows] };
    dataRows = work.rows;
    ({ idx, ignored } = mapColumns(cols, work));
    ignored = [];
  }
  const out: RawReceiptRow[] = [];
  for (const r of dataRows) {
    const errs: string[] = [];
    const f = readRow(work, cols, idx, r, errs);
    if (!Object.values(f).some((v) => v)) continue;
    const line = r.line || 1;
    if (errs.length) errorsByLine.set(line, errs);
    out.push({ line, code: f.code ?? "", name: f.name ?? "", qty: f.qty ?? "", unit: f.unit ?? "", cost: f.cost ?? "", discount: f.discount ?? "", expires: f.expires ?? "", lot: f.lot ?? "" });
  }
  return { rows: out, errorsByLine, ignoredColumns: ignored.filter(Boolean), headerless };
}

/** Văn bản dán từ Excel/Google Sheets (TSV; chấp nhận cả ; hoặc , nếu không có tab) → ParsedSheet. */
export function pasteToSheet(text: string): ParsedSheet {
  const norm = text.replace(/\r\n?/g, "\n");
  const first = norm.split("\n").find((l) => l.trim()) ?? "";
  const delim = first.includes("\t") ? "\t" : (first.match(/;/g)?.length ?? 0) > 0 ? ";" : ",";
  const lines = norm.split("\n").map((l, i) => ({ l, line: i + 1 })).filter((x) => x.l.trim() !== "");
  const cell = (c: string) => { const t = c.trim(); return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/""/g, '"').trim() : t; };
  const grid = lines.map((x) => ({ line: x.line, cells: x.l.split(delim).map(cell) }));
  const [head, ...rest] = grid;
  return { header: head?.cells ?? [], rows: rest, formulas: new Set(), format: "csv" };
}

// ---------------------------------------------------------------- khớp + đổi đơn vị
interface ProdRow { id: number; name: string; sku: string; baseUnit: string; kind: string; shelfLifeDays: number | null; matchedUnit: string | null }

async function findByCode(db: D1Database, code: string): Promise<{ p: ProdRow; via: ImportMatchVia } | null> {
  const sel = `SELECT p.id, p.name, p.sku, p.base_unit AS baseUnit, p.kind, p.shelf_life_days AS shelfLifeDays`;
  let p = await db.prepare(`${sel}, NULL AS matchedUnit, (p.sku = ?1) AS isSku FROM products p WHERE (p.sku = ?1 OR p.barcode = ?1 OR upper(p.sku) = upper(?1)) AND p.active = 1 AND p.merged_into IS NULL ORDER BY (p.sku = ?1) DESC LIMIT 1`).bind(code).first<any>();
  if (p) return { p, via: p.isSku ? "code" : p.sku.toUpperCase() === code.toUpperCase() ? "code" : "barcode" };
  p = await db.prepare(`${sel}, pu.unit AS matchedUnit FROM product_units pu JOIN products p ON p.id = pu.product_id WHERE pu.barcode = ? AND p.active = 1 AND p.merged_into IS NULL`).bind(code).first<any>();
  return p ? { p, via: "unit_barcode" } : null;
}

/** Hàng NCC này hay cung cấp: khai báo (product_suppliers) + từng nhập về (lô). */
async function supplierProducts(db: D1Database, supplierId: number | null): Promise<Set<number>> {
  if (!supplierId) return new Set();
  const { results } = await db
    .prepare(`SELECT product_id AS id FROM product_suppliers WHERE supplier_id = ?1 UNION SELECT DISTINCT product_id FROM lots WHERE supplier_id = ?1`)
    .bind(supplierId)
    .all<{ id: number }>();
  return new Set(results.map((r) => r.id));
}

/** Giá gợi ý trên MỘT đơn vị chính: giá thoả thuận với NCC, không có thì giá lô gần nhất (ưu tiên lô của NCC). */
async function suggestedCosts(db: D1Database, ids: number[], supplierId: number | null): Promise<Map<number, { cost: number; source: "agreed" | "last" }>> {
  const m = new Map<number, { cost: number; source: "agreed" | "last" }>();
  if (!ids.length) return m;
  const ph = ids.map(() => "?").join(",");
  if (supplierId) {
    const { results } = await db.prepare(`SELECT product_id AS id, agreed_price AS v FROM product_suppliers WHERE supplier_id = ? AND agreed_price IS NOT NULL AND product_id IN (${ph})`).bind(supplierId, ...ids).all<{ id: number; v: number }>();
    for (const r of results) m.set(r.id, { cost: r.v, source: "agreed" });
  }
  const rest = ids.filter((i) => !m.has(i));
  if (rest.length) {
    const ph2 = rest.map(() => "?").join(",");
    const { results } = await db
      .prepare(`SELECT l.product_id AS id, l.unit_cost AS v FROM lots l WHERE l.id IN (SELECT MAX(id) FROM lots WHERE product_id IN (${ph2}) AND unit_cost > 0 GROUP BY product_id)`)
      .bind(...rest)
      .all<{ id: number; v: number }>();
    for (const r of results) m.set(r.id, { cost: r.v, source: "last" });
  }
  return m;
}

const unitNames = (p: ProductInfo) => [...new Set([p.baseUnit, ...p.units.map((u) => u.unit)])];
const factorOf = (p: ProductInfo, unit: string) => (unit === p.baseUnit ? 1000 : p.units.find((u) => u.unit === unit)?.factorMilli ?? 1000);

/** Tìm đơn vị của hàng theo chữ nhân viên viết. Trả về đơn vị + hệ số nhân số lượng/giá nếu phải đổi cân. */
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

const blankLine = (r: RawReceiptRow, idx: number): ReceiptImportLine => ({
  idx, line: r.line, raw: { code: r.code, name: r.name, qty: r.qty, unit: r.unit, cost: r.cost, discount: r.discount, expires: r.expires, lot: r.lot },
  status: "missing", units: [], isService: false, candidates: [], unit: null, qty: null, qtyMilli: null, unitCost: null, costSource: null,
  discount: 0, expiresAt: null, declaredAmount: r.amount ?? null, issues: [], notes: [], ready: false,
});

/** Gắn một hàng đã chọn vào dòng: đổi đơn vị, đổi số lượng sang milli, giá (từ file hoặc gợi ý), chiết khấu, HSD. Dùng cho cả khớp tự động lẫn chọn tay. */
export function applyProduct(
  base: ReceiptImportLine, r: RawReceiptRow, p: ProductInfo, extra: { sku: string; kind: string; shelfLifeDays: number | null; matchedUnit: string | null },
  suggest: { cost: number; source: "agreed" | "last" } | undefined,
): ReceiptImportLine {
  const out: ReceiptImportLine = { ...base, productId: p.id, productName: p.name, sku: extra.sku, baseUnit: p.baseUnit, units: unitNames(p), isService: extra.kind === "service", issues: [...base.issues], notes: [...base.notes] };
  if (out.isService) out.issues.push("Hàng loại Dịch vụ không nhập kho — hãy bỏ dòng này (dùng Mua dịch vụ)");

  // số lượng
  const q = parseDecimal(r.qty.trim());
  if (q === undefined || q === null || q <= 0) out.issues.push(r.qty.trim() ? `Số lượng “${r.qty}” không hợp lệ (phải là số > 0)` : "Thiếu số lượng");
  else if (q > 1_000_000) out.issues.push("Số lượng quá lớn (tối đa 1.000.000)");

  // đơn vị (đơn vị của mã vạch quy đổi là mặc định khi file để trống)
  const ru = resolveUnit(p, r.unit, extra.matchedUnit ?? p.baseUnit);
  let qty: number | null = q != null && q !== undefined && q > 0 && q <= 1_000_000 ? q : null;
  let qtyMul = 1;
  if ("error" in ru) { out.issues.push(ru.error); out.unit = null; }
  else { out.unit = ru.unit; qtyMul = ru.qtyMul; }
  if (qty != null && qtyMul !== 1) { qty = Math.round(qty * qtyMul * 1000) / 1000; out.notes.push(`Đổi ${r.qty.trim()} ${r.unit.trim()} → ${qty} ${out.unit}`); }
  out.qty = qty;
  out.qtyMilli = qty != null && out.unit ? Math.round(qty * factorOf(p, out.unit)) : null;

  // đơn giá: file trước, không có thì gợi ý (đã chặn theo quyền ở nơi gọi)
  const cv = parseVnd(r.cost);
  if (cv === undefined) out.issues.push(`Đơn giá “${r.cost}” không hợp lệ`);
  else if (cv !== null) {
    // giá ghi theo đơn vị người viết; nếu đã đổi cân thì quy về giá trên đơn vị đã đổi
    out.unitCost = qtyMul !== 1 ? Math.round(cv / qtyMul) : cv;
    out.costSource = "file";
  } else if (suggest && out.unit) {
    out.unitCost = Math.round((suggest.cost * factorOf(p, out.unit)) / 1000);
    out.costSource = suggest.source;
    out.notes.push(suggest.source === "agreed" ? "Giá thoả thuận với NCC" : "Giá lần nhập gần nhất");
  }
  if (out.unitCost == null && cv === null) out.issues.push("Chưa có đơn giá nhập");

  // chiết khấu: số tiền hoặc %
  const dRaw = r.discount.trim();
  if (dRaw) {
    const gross = out.qty != null && out.unitCost != null ? Math.round(out.qty * out.unitCost) : null;
    if (dRaw.endsWith("%")) {
      const pct = parseDecimal(dRaw.slice(0, -1).trim());
      if (pct === undefined || pct === null || pct > 100) out.issues.push(`Chiết khấu “${dRaw}” không hợp lệ`);
      else if (gross != null) out.discount = Math.round((gross * pct) / 100);
    } else {
      const dv = parseVnd(dRaw);
      if (dv === undefined || dv === null) out.issues.push(`Chiết khấu “${dRaw}” không hợp lệ`);
      else out.discount = dv;
    }
    if (gross != null && out.discount > gross) { out.issues.push("Chiết khấu lớn hơn thành tiền của dòng"); out.discount = 0; }
  }

  // HSD
  const ex = parseDateLoose(r.expires);
  if (ex === undefined) out.issues.push(`HSD “${r.expires}” không đọc được (dùng dd/mm/yyyy)`);
  else if (ex) {
    out.expiresAt = ex;
    if (ex < new Date().toISOString().slice(0, 10)) out.notes.push("HSD đã qua");
  }
  if (r.lot.trim()) out.notes.push(`Số lô NCC “${r.lot.trim()}” chưa lưu (hệ thống tự sinh mã lô)`);

  // thành tiền in trên chứng từ khác qty × giá − chiết khấu → báo (không chặn)
  if (out.declaredAmount != null && out.qty != null && out.unitCost != null) {
    const calc = Math.round(out.qty * out.unitCost) - out.discount;
    if (Math.abs(calc - out.declaredAmount) > Math.max(1, Math.round(out.declaredAmount * 0.001))) out.notes.push(`Thành tiền trên ảnh ${out.declaredAmount.toLocaleString("vi-VN")} ≠ ${calc.toLocaleString("vi-VN")} (số lượng × đơn giá)`);
  }
  out.ready = !out.issues.length && out.qty != null && !!out.unit && out.unitCost != null;
  return out;
}

export interface ReceiptImportResult {
  lines: ReceiptImportLine[];
  summary: { rows: number; ready: number; needReview: number; unmatched: number };
  warnings: string[];
}

/** Khớp hàng + đổi đơn vị cho các dòng thô. Chỉ đọc DB. */
export async function analyzeReceiptRows(db: D1Database, raws: RawReceiptRow[], ctx: ImportContext, errorsByLine?: Map<number, string[]>): Promise<ReceiptImportResult> {
  const warnings: string[] = [];
  if (raws.length > RECEIPT_IMPORT_MAX_LINES) { warnings.push(`Chỉ đọc ${RECEIPT_IMPORT_MAX_LINES} dòng đầu (có ${raws.length} dòng) — hãy chia nhỏ`); raws = raws.slice(0, RECEIPT_IMPORT_MAX_LINES); }
  const supplier = await supplierProducts(db, ctx.supplierId);

  // 1. theo mã
  const byCode = new Map<number, { p: ProdRow; via: ImportMatchVia }>();
  const codeCache = new Map<string, { p: ProdRow; via: ImportMatchVia } | null>();
  for (let i = 0; i < raws.length; i++) {
    const code = raws[i].code.trim();
    if (!code) continue;
    if (!codeCache.has(code)) codeCache.set(code, await findByCode(db, code));
    const hit = codeCache.get(code);
    if (hit) byCode.set(i, hit);
  }
  // 2. theo tên (bộ khớp của nhập hàng loạt) cho dòng chưa có mã khớp
  const nameIdx = raws.map((r, i) => (byCode.has(i) || !r.name.trim() ? -1 : i)).filter((i) => i >= 0);
  const nameMatches = nameIdx.length ? await matchNames(db, null, nameIdx.map((i) => raws[i].name)) : [];
  const nameOf = new Map(nameIdx.map((i, k) => [i, nameMatches[k]]));

  // sản phẩm cần nạp thông tin
  const ids = new Set<number>();
  byCode.forEach((h) => ids.add(h.p.id));
  nameMatches.forEach((m) => { if (m.productId) ids.add(m.productId); m.candidates.forEach((c) => ids.add(c.productId)); });
  const idList = [...ids];
  const infos = await loadProducts(db, idList);
  const extras = new Map<number, { sku: string; kind: string; shelfLifeDays: number | null }>();
  if (idList.length) {
    const ph = idList.map(() => "?").join(",");
    for (const r of (await db.prepare(`SELECT id, sku, kind, shelf_life_days AS s FROM products WHERE id IN (${ph})`).bind(...idList).all<any>()).results) extras.set(r.id, { sku: r.sku, kind: r.kind, shelfLifeDays: r.s });
  }
  const sug = ctx.canCost ? await suggestedCosts(db, idList, ctx.supplierId) : new Map();

  const lines: ReceiptImportLine[] = [];
  raws.forEach((r, i) => {
    let ln = blankLine(r, i);
    const fileErrs = errorsByLine?.get(r.line);
    if (fileErrs?.length) { ln.issues.push(...fileErrs); ln.status = "error"; lines.push(ln); return; }
    if (!r.code.trim() && !r.name.trim()) { ln.issues.push("Thiếu mã hàng hoặc tên hàng"); ln.status = "error"; lines.push(ln); return; }

    let pid: number | undefined;
    let matchedUnit: string | null = null;
    const hit = byCode.get(i);
    if (hit) {
      pid = hit.p.id; matchedUnit = hit.p.matchedUnit;
      ln.status = "ok"; ln.via = hit.via;
      ln.reason = hit.via === "code" ? `Khớp mã hàng ${hit.p.sku}` : hit.via === "barcode" ? "Khớp mã vạch" : `Khớp mã vạch đơn vị ${hit.p.matchedUnit}`;
    } else {
      const m = nameOf.get(i);
      if (m) {
        ln.status = m.status; ln.reason = m.reason;
        ln.candidates = m.candidates.map((c) => ({ ...c, fromSupplier: supplier.has(c.productId) }));
        ln.via = m.via === "customer_alias" ? "alias" : (m.via as ImportMatchVia | undefined);
        if (m.productId) pid = m.productId;
        else if (m.status === "choose") {
          // gợi ý theo NCC: đúng một ứng viên là hàng NCC này hay cung cấp
          const fromSup = m.candidates.filter((c) => supplier.has(c.productId));
          if (fromSup.length === 1) { pid = fromSup[0].productId; ln.status = "guess"; ln.via = "supplier"; ln.reason = `Đoán: ${m.candidates.length} hàng gần giống, chỉ “${fromSup[0].name}” là hàng NCC này hay cung cấp — xem lại`; }
        }
      } else if (r.code.trim()) { ln.status = "missing"; ln.reason = `Không có hàng nào mang mã / mã vạch “${r.code.trim()}”`; }
    }
    // dòng "đoán" mà NCC cũng hay cung cấp hàng đó: ghi chú thêm
    if (pid && ln.status === "guess" && ln.via !== "supplier" && supplier.has(pid)) ln.notes.push("Hàng NCC này hay cung cấp");
    const p = pid ? infos.get(pid) : undefined;
    if (!p || !pid) {
      if (ln.status === "ok" || ln.status === "guess") ln.status = "missing";
      ln.issues.push(ln.status === "choose" ? "Chọn một trong các hàng gần giống (hoặc tìm hàng khác)" : "Chưa khớp được hàng — chọn tay hoặc bỏ dòng này");
      lines.push(ln);
      return;
    }
    const ex = extras.get(pid)!;
    ln = applyProduct(ln, r, p, { sku: ex.sku, kind: ex.kind, shelfLifeDays: ex.shelfLifeDays, matchedUnit }, sug.get(pid));
    // đoán / không chắc phải được người duyệt xác nhận → chưa "ready"
    if (ln.status === "guess") { ln.ready = false; }
    lines.push(ln);
  });

  // trùng hàng trong cùng file
  const seen = new Map<string, number>();
  for (const l of lines) {
    if (!l.productId || !l.unit) continue;
    const k = `${l.productId}|${l.unit}`;
    if (seen.has(k)) l.notes.push(`Trùng hàng với dòng ${seen.get(k)} của file — khi thêm vào phiếu sẽ gộp số lượng nếu cùng giá`);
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

/** Chọn tay hàng cho một dòng thô → tính lại dòng. */
export async function resolveManual(db: D1Database, raw: RawReceiptRow, productId: number, ctx: ImportContext, idx = 0): Promise<ReceiptImportLine | null> {
  const p = (await loadProducts(db, [productId])).get(productId);
  const ex = await db.prepare(`SELECT sku, kind, shelf_life_days AS shelfLifeDays FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(productId).first<{ sku: string; kind: string; shelfLifeDays: number | null }>();
  if (!p || !ex) return null;
  const sug = ctx.canCost ? (await suggestedCosts(db, [productId], ctx.supplierId)).get(productId) : undefined;
  const sup = await supplierProducts(db, ctx.supplierId);
  const base = blankLine(raw, idx);
  base.status = "ok"; base.via = "manual"; base.reason = "Chọn tay";
  const out = applyProduct(base, raw, p, { ...ex, matchedUnit: null }, sug);
  if (sup.has(productId)) out.notes.push("Hàng NCC này hay cung cấp");
  return out;
}

/** Kiểm tổng: tổng thành tiền các dòng (qty × giá − chiết khấu) so với số tổng in trên chứng từ. Lệch → cảnh báo (không chặn). */
export function checkTotal(lines: { qty: number | null; unitCost: number | null; discount: number }[], declared: number | null | undefined): { computed: number; declared: number | null; mismatch: boolean; diff: number } {
  const computed = lines.reduce((s, l) => s + (l.qty != null && l.unitCost != null ? Math.round(l.qty * l.unitCost) - l.discount : 0), 0);
  if (declared == null) return { computed, declared: null, mismatch: false, diff: 0 };
  const diff = computed - declared;
  return { computed, declared, mismatch: Math.abs(diff) > Math.max(1000, Math.round(declared * 0.002)), diff };
}

/** Tổng thành tiền theo dữ liệu THÔ của chứng từ (kể cả dòng chưa khớp hàng): dùng thành tiền in trên ảnh nếu có, không thì số lượng × đơn giá − chiết khấu. */
export function rawTotals(raws: RawReceiptRow[]): { qty: number | null; unitCost: number | null; discount: number }[] {
  return raws.map((r) => {
    const q = parseDecimal(r.qty.trim());
    const c = parseVnd(r.cost);
    const d = r.discount.trim() && !r.discount.trim().endsWith("%") ? parseVnd(r.discount) ?? 0 : 0;
    if (q != null && q !== undefined && c != null && c !== undefined) return { qty: q, unitCost: c, discount: d };
    return { qty: 1, unitCost: r.amount ?? null, discount: 0 };
  });
}
