/**
 * Đọc bảng nhiều chi nhánh khách dán từ Excel / Google Sheets (TSV). Thuần, không đụng DB — xem docs/ZALO-ORDER.md mục 9.
 * Hàng = nguyên vật liệu, cột = chi nhánh, ô = số lượng; ô trống = không đặt. Cột TỔNG khách ghi chỉ để đối chiếu.
 */

export const SHEET_MAX_ROWS = 200;
export const SHEET_MAX_COLS = 40;
const EPS = 0.0005;

/** Bỏ dấu + chữ thường + chỉ giữ a-z0-9 (so tên cột / nhãn địa chỉ). */
export function normName(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** `30.` → 30, `0,5` / `0.5` → 0.5, `1.` → 1. Ô trống / không phải số → null (ok=false nếu có chữ lạ). Quy ước: dấu `.` hay `,` đơn lẻ luôn là dấu thập phân. */
export function parseQty(raw: string): { value: number | null; bad: boolean } {
  let t = raw.replace(/ /g, " ").trim();
  if (!t) return { value: null, bad: false };
  t = t.replace(/\s+/g, "");
  const neg = t.startsWith("-");
  if (neg) t = t.slice(1);
  // 1.234,5 (chấm nghìn + phẩy thập phân) hoặc 1,234.5
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(",", ".");
  if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t)) return { value: null, bad: true };
  const n = Number(t);
  if (!Number.isFinite(n)) return { value: null, bad: true };
  return { value: (neg ? -1 : 1) * Math.round(n * 1000) / 1000, bad: false };
}

export interface SheetColumn {
  /** vị trí cột trong bảng (0-based, tính cả cột Tên/ĐVT/TỔNG) */
  index: number;
  header: string;
  norm: string;
  /** trùng tên với cột đứng trước (cùng norm) → cột này phải xử lý (bỏ hoặc đổi tên) */
  duplicateOf: number | null;
}

export interface SheetRow {
  /** số dòng trong văn bản dán (1 = dòng tiêu đề) */
  line: number;
  name: string;
  unit: string | null;
  /** TỔNG do khách ghi (null nếu không có cột TỔNG hoặc ô trống) */
  declaredTotal: number | null;
  /** số lượng theo `columns` (cùng thứ tự); null = ô trống */
  cells: (number | null)[];
  /** tổng các ô chi nhánh */
  sum: number;
  /** TỔNG khách ghi ≠ tổng các cột */
  totalMismatch: boolean;
}

export interface SheetWarning {
  kind: "total_mismatch" | "bad_cell" | "negative_cell" | "header_guess" | "empty_column" | "duplicate_column" | "skipped_row" | "no_name";
  message: string;
  line?: number;
  column?: number;
}

export interface SheetParse {
  hasHeader: boolean;
  nameCol: number;
  unitCol: number | null;
  totalCol: number | null;
  columns: SheetColumn[];
  /** tiêu đề của các cột trống cả cột đã bỏ */
  droppedEmptyColumns: string[];
  rows: SheetRow[];
  warnings: SheetWarning[];
}

export class SheetError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

function splitLine(line: string): string[] {
  // Excel/Sheets bọc ô có xuống dòng/dấu nháy trong "..."; ô thường không có nháy.
  return line.split("\t").map((c) => {
    const t = c.trim();
    return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/""/g, '"').trim() : t;
  });
}

function splitRows(tsv: string): string[][] {
  const out: string[][] = [];
  // gộp ô có xuống dòng trong nháy
  const raw = tsv.replace(/\r\n?/g, "\n").split("\n");
  let buf: string | null = null;
  for (const ln of raw) {
    const cur: string = buf == null ? ln : buf + " " + ln;
    const quotes = (cur.match(/"/g) ?? []).length;
    if (quotes % 2 === 1) { buf = cur; continue; }
    buf = null;
    out.push(splitLine(cur));
  }
  if (buf != null) out.push(splitLine(buf));
  return out;
}

const isNameHeader = (n: string) => /^(ten|tennvl|tenhang|tenmathang|tensanpham|tenhanghoa|nvl|mathang|sanpham|hanghoa|nguyenvatlieu|tennguyenvatlieu|noidung)/.test(n);
const isUnitHeader = (n: string) => /^(dvt|donvi|donvitinh|dv$|unit)/.test(n);
const isTotalHeader = (n: string) => /^(tong|total|cong$|tongcong)/.test(n);

/** Đọc TSV. Ném SheetError khi bảng rỗng / quá lớn / không có cột chi nhánh. */
export function parseSheet(tsv: string): SheetParse {
  let grid = splitRows(tsv).filter((r) => r.some((c) => c !== ""));
  if (!grid.length) throw new SheetError("sheet_empty", "Chưa có dữ liệu bảng");
  const warnings: SheetWarning[] = [];

  // dòng tiêu đề: dòng đầu (trong 5 dòng đầu) có ô khớp Tên/ĐVT/TỔNG; nếu không, dòng đầu tiên
  let hIdx = grid.slice(0, 5).findIndex((r) => r.some((c) => { const n = normName(c); return n && (isNameHeader(n) || isUnitHeader(n) || isTotalHeader(n)); }));
  const recognized = hIdx >= 0;
  if (hIdx < 0) hIdx = 0;
  const header = grid[hIdx];
  const body = grid.slice(hIdx + 1);
  const width = Math.max(header.length, ...body.map((r) => r.length));
  if (body.length > SHEET_MAX_ROWS) throw new SheetError("sheet_too_large", `Bảng quá lớn: tối đa ${SHEET_MAX_ROWS} hàng`);

  const norms = Array.from({ length: width }, (_, i) => normName(header[i] ?? ""));
  let nameCol = norms.findIndex((n) => n && isNameHeader(n));
  let unitCol: number | null = norms.findIndex((n, i) => i !== nameCol && n && isUnitHeader(n));
  let totalCol: number | null = norms.findIndex((n, i) => i !== nameCol && i !== unitCol && n && isTotalHeader(n));
  if (unitCol < 0) unitCol = null;
  if (totalCol < 0) totalCol = null;
  if (nameCol < 0) {
    nameCol = 0;
    if (norms[0] || recognized)
      warnings.push({ kind: "header_guess", message: "Không nhận ra cột Tên hàng ở tiêu đề — coi cột đầu tiên là tên hàng, hãy kiểm tra lại." });
    else warnings.push({ kind: "header_guess", message: "Không nhận ra dòng tiêu đề (Tên / ĐVT / TỔNG) — coi dòng đầu là tiêu đề, cột đầu là tên hàng." });
    if (unitCol === nameCol) unitCol = null;
    if (totalCol === nameCol) totalCol = null;
  }
  // tiêu đề lạ: cột thứ hai toàn chữ ngắn (kg, gói…) → ĐVT
  if (unitCol == null && !recognized && width > 1) {
    const vals = body.map((r) => r[1] ?? "").filter(Boolean);
    if (vals.length && vals.every((v) => parseQty(v).value == null && v.length <= 12)) unitCol = 1;
  }

  const special = new Set<number>([nameCol, ...(unitCol != null ? [unitCol] : []), ...(totalCol != null ? [totalCol] : [])]);
  const branchIdx: number[] = [];
  for (let i = 0; i < width; i++) if (!special.has(i)) branchIdx.push(i);

  // dòng dữ liệu: bỏ dòng "Tổng cộng" cuối bảng
  type Raw = { line: number; r: string[] };
  const dataRows: Raw[] = [];
  body.forEach((r, k) => {
    const line = hIdx + 2 + k;
    const nm = (r[nameCol] ?? "").trim();
    if (nm && /^(tong|tongcong|cong|total)$/.test(normName(nm))) {
      warnings.push({ kind: "skipped_row", line, message: `Bỏ dòng tổng cộng ở cuối bảng (dòng ${line})` });
      return;
    }
    dataRows.push({ line, r });
  });

  // cột trống cả cột → bỏ
  if (branchIdx.length > SHEET_MAX_COLS) throw new SheetError("sheet_too_large", `Bảng quá lớn: tối đa ${SHEET_MAX_COLS} cột chi nhánh`);
  const kept: number[] = [];
  const dropped: string[] = [];
  for (const i of branchIdx) {
    const has = dataRows.some(({ r }) => (r[i] ?? "").trim() !== "");
    const h = (header[i] ?? "").trim();
    if (!has) {
      if (h) { dropped.push(h); warnings.push({ kind: "empty_column", column: i, message: `Cột “${h}” trống cả cột — đã bỏ qua` }); }
      continue;
    }
    kept.push(i);
  }
  if (!kept.length) throw new SheetError("sheet_no_branch", "Không tìm thấy cột chi nhánh nào có số lượng");

  const seen = new Map<string, number>();
  const columns: SheetColumn[] = kept.map((i) => {
    const h = (header[i] ?? "").trim() || `Cột ${i + 1}`;
    const norm = normName(header[i] ?? "") || `cot${i + 1}`;
    const dup = seen.get(norm);
    if (dup == null) seen.set(norm, i);
    else warnings.push({ kind: "duplicate_column", column: i, message: `Cột “${h}” trùng tên với một cột trước đó — hãy bỏ hoặc đổi tên` });
    return { index: i, header: h, norm, duplicateOf: dup ?? null };
  });

  const rows: SheetRow[] = [];
  for (const { line, r } of dataRows) {
    const name = (r[nameCol] ?? "").trim();
    const cells = columns.map((col) => {
      const raw = r[col.index] ?? "";
      const p = parseQty(raw);
      if (p.bad) { warnings.push({ kind: "bad_cell", line, column: col.index, message: `Dòng ${line}, cột “${col.header}”: “${raw}” không phải số — coi như để trống` }); return null; }
      if (p.value != null && p.value < 0) { warnings.push({ kind: "negative_cell", line, column: col.index, message: `Dòng ${line}, cột “${col.header}”: số âm — bỏ qua` }); return null; }
      return p.value != null && p.value > 0 ? p.value : null; // 0 = không đặt
    });
    const sum = Math.round(cells.reduce<number>((s, v) => s + (v ?? 0), 0) * 1000) / 1000;
    if (!name) {
      if (sum > 0) warnings.push({ kind: "no_name", line, message: `Dòng ${line} có số lượng nhưng không có tên hàng — bỏ qua` });
      continue;
    }
    let declared: number | null = null;
    if (totalCol != null) { const p = parseQty(r[totalCol] ?? ""); declared = p.value; }
    const mismatch = declared != null && Math.abs(declared - sum) > EPS;
    if (mismatch) warnings.push({ kind: "total_mismatch", line, message: `${name}: TỔNG khách ghi ${declared} ≠ cộng các cột ${sum}` });
    const unit = unitCol != null ? ((r[unitCol] ?? "").trim() || null) : null;
    rows.push({ line, name, unit, declaredTotal: declared, cells, sum, totalMismatch: mismatch });
  }
  if (!rows.length) throw new SheetError("sheet_empty", "Chưa có dòng hàng nào có tên");
  return { hasHeader: recognized, nameCol, unitCol, totalCol, columns, droppedEmptyColumns: dropped, rows, warnings };
}

// ---------------------------------------------------------------- ghép cột ↔ địa chỉ giao

export interface AddressLite { id: number; label: string }
export type MapStatus =
  | "saved"      // bảng nhớ của khách (customer_column_map) → địa chỉ
  | "skipped"    // bảng nhớ: khách đã chọn "Bỏ cột"
  | "exact"      // tên cột = nhãn địa chỉ (sau khi bỏ dấu)
  | "guess"      // tên cột nằm trong / chứa duy nhất một nhãn địa chỉ
  | "unmapped";  // cột mới: cần chọn địa chỉ / Thêm chi nhánh / Bỏ cột

export interface ColumnMatch {
  index: number;
  header: string;
  norm: string;
  status: MapStatus;
  addressId: number | null;
  addressLabel: string | null;
  /** gợi ý cho cột chưa ghép: các địa chỉ chưa có cột nào dùng */
  candidates: AddressLite[];
}

/**
 * Ghép cột theo TÊN (không theo vị trí): bảng nhớ → nhãn trùng khít → chứa duy nhất → chưa ghép.
 * Hai cột không cùng được ghép vào một địa chỉ: cột sau (và cột trùng tên) thành `unmapped`.
 */
export function mapColumns(
  columns: SheetColumn[],
  addresses: AddressLite[],
  saved: { columnNorm: string; addressId: number | null }[],
): ColumnMatch[] {
  const byId = new Map(addresses.map((a) => [a.id, a]));
  const savedMap = new Map(saved.map((s) => [s.columnNorm, s.addressId]));
  const labelNorm = addresses.map((a) => ({ a, n: normName(a.label) }));
  const used = new Set<number>();
  const out: ColumnMatch[] = columns.map((col) => ({ index: col.index, header: col.header, norm: col.norm, status: "unmapped" as MapStatus, addressId: null, addressLabel: null, candidates: [] }));
  const take = (m: ColumnMatch, status: MapStatus, a: AddressLite) => { m.status = status; m.addressId = a.id; m.addressLabel = a.label; used.add(a.id); };

  // 1. bảng nhớ + trùng khít (cột trùng tên bỏ qua: chỉ cột đầu tiên được ghép)
  out.forEach((m, i) => {
    if (columns[i].duplicateOf != null) return;
    if (savedMap.has(m.norm)) {
      const aid = savedMap.get(m.norm)!;
      if (aid == null) { m.status = "skipped"; return; }
      const a = byId.get(aid);
      if (a && !used.has(aid)) { take(m, "saved", a); return; }
    }
    const ex = labelNorm.find((x) => x.n && x.n === m.norm && !used.has(x.a.id));
    if (ex) take(m, "exact", ex.a);
  });
  // 2. chứa duy nhất (so khớp một phần, tối thiểu 4 ký tự)
  out.forEach((m, i) => {
    if (m.status !== "unmapped" || columns[i].duplicateOf != null || m.norm.length < 4) return;
    const hits = labelNorm.filter((x) => x.n && !used.has(x.a.id) && (x.n.includes(m.norm) || (x.n.length >= 4 && m.norm.includes(x.n))));
    if (hits.length === 1) take(m, "guess", hits[0].a);
  });
  const free = addresses.filter((a) => !used.has(a.id));
  for (const m of out) if (m.status === "unmapped") m.candidates = free;
  return out;
}
