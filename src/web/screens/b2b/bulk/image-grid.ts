/**
 * Nhập đơn hàng loạt › Ảnh bảng: phần xử lý ảnh THUẦN (không đụng DOM, chạy được trong test).
 * Ảnh vào dạng RGBA như `ImageData` (data, width, height). Quy trình (docs/ZALO-ORDER.md mục 9.8):
 *   dò đường kẻ lưới → toạ độ cột/dòng (người dùng chỉnh vạch cột) → mặt nạ ô tô màu → kế hoạch cắt dải → bảng TSV từ kết quả AI.
 */

export interface Px { data: ArrayLike<number>; width: number; height: number }

/** Khung bảng trên ảnh. `xs`/`ys` = toạ độ các vạch (px, tăng dần), gồm cả mép ngoài. */
export interface Geom {
  width: number;
  height: number;
  xs: number[];
  ys: number[];
  /** số cột bên trái chi nhánh: Tên hàng, ĐVT, TỔNG */
  leftCols: number;
  /** số dòng tiêu đề trên cùng (bỏ khỏi dòng dữ liệu) */
  headerRows: number;
}

export interface Rect { x0: number; x1: number; y0: number; y1: number }

const D = 8; // vạch tối hơn hai bên ít nhất ngần này (thang 0–255)
const LINE_SCORE = 0.5; // tỉ lệ điểm ảnh dọc theo vạch thoả điều kiện (vạch tối HOẶC mép giữa ô tô màu và ô trắng)
const EDGE_LUM = 170; // hai bên mép phải sáng (loại nét chữ)
const EDGE_DIFF = 24; // tổng chênh lệch RGB hai bên mép

export function lumaOf(img: Px): Uint8Array {
  const { width: W, height: H, data } = img;
  const out = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) out[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
  return out;
}

/** Tâm các cụm vị trí liên tiếp có điểm ≥ ngưỡng. */
function clusters(score: Float32Array, thr: number): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < score.length) {
    if (score[i] < thr) { i++; continue; }
    let j = i;
    while (j + 1 < score.length && score[j + 1] >= thr) j++;
    if (j - i <= 8) out.push(Math.round((i + j) / 2));
    i = j + 1;
  }
  return out;
}

/**
 * Dò các vạch dọc (axis "x") hoặc ngang (axis "y"). Một vị trí là vạch khi, dọc suốt chiều dài ảnh, đa số điểm ảnh là
 * (a) nét mảnh tối hơn hai bên (đường kẻ lưới) hoặc (b) mép giữa ô tô màu và ô trắng (Excel che đường kẻ dưới ô tô màu).
 */
export function detectLines(img: Px, lum: Uint8Array, axis: "x" | "y"): number[] {
  const { width: W, height: H, data } = img;
  const n = axis === "x" ? W : H; // số vị trí xét
  const m = axis === "x" ? H : W; // chiều dài dọc theo vạch
  const score = new Float32Array(n);
  const idx = (k: number, q: number) => (axis === "x" ? q * W + k : k * W + q);
  for (let p = 2; p < n - 2; p++) {
    let c = 0;
    for (let q = 0; q < m; q++) {
      const v = lum[idx(p, q)], l = lum[idx(p - 2, q)], r = lum[idx(p + 2, q)];
      if (v <= l - D && v <= r - D) { c++; continue; }
      const a = lum[idx(p - 1, q)], b = lum[idx(p + 1, q)];
      if (a > EDGE_LUM && b > EDGE_LUM) {
        const ia = idx(p - 1, q) * 4, ib = idx(p + 1, q) * 4;
        if (Math.abs(data[ia] - data[ib]) + Math.abs(data[ia + 1] - data[ib + 1]) + Math.abs(data[ia + 2] - data[ib + 2]) >= EDGE_DIFF) c++;
      }
    }
    score[p] = c / m;
  }
  return clusters(score, LINE_SCORE);
}

/** Gộp các vạch cách nhau < `minGap` px, thêm mép ảnh nếu chưa có vạch gần mép. */
export function withEdges(lines: number[], size: number, minGap = 4, edge = 8): number[] {
  const out: number[] = [];
  for (const l of [...lines].sort((a, b) => a - b)) if (!out.length || l - out[out.length - 1] >= minGap) out.push(l);
  if (!out.length || out[0] > edge) out.unshift(0);
  if (size - out[out.length - 1] > edge) out.push(size);
  return out;
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const diffs = (a: number[]) => a.slice(1).map((v, i) => v - a[i]);

/** Số dòng tiêu đề mặc định: các dòng trên cùng cao hơn hẳn dòng dữ liệu (tối đa 3, tối thiểu 1). */
export function defaultHeaderRows(ys: number[]): number {
  const h = diffs(ys);
  if (h.length < 3) return Math.min(1, h.length);
  const med = median(h);
  let k = 0;
  while (k < h.length - 1 && k < 3 && h[k] > 1.7 * med) k++;
  return Math.max(1, k);
}

/** Dò khung bảng trên một ảnh. `hRows` rỗng (không dò được vạch ngang) → không có dòng dữ liệu (mặt nạ tắt, vẫn đọc bằng AI). */
export function detectGeom(img: Px, leftCols = 3): Geom {
  const lum = lumaOf(img);
  const xs = withEdges(detectLines(img, lum, "x"), img.width);
  const hl = detectLines(img, lum, "y");
  const ys = hl.length >= 3 ? withEdges(hl, img.height) : [];
  return { width: img.width, height: img.height, xs, ys, leftCols: Math.min(leftCols, Math.max(1, xs.length - 2)), headerRows: ys.length ? defaultHeaderRows(ys) : 0 };
}

/** Các cột chi nhánh (sau `leftCols` cột đầu). */
export function branchCols(g: Geom): Rect[] {
  const out: Rect[] = [];
  for (let i = g.leftCols; i + 1 < g.xs.length; i++) out.push({ x0: g.xs[i], x1: g.xs[i + 1], y0: 0, y1: g.height });
  return out;
}

/** Các dòng dữ liệu: dải giữa hai vạch ngang liên tiếp sau dòng tiêu đề; bỏ dải quá thấp (mép ảnh bị cắt) ở cuối. */
export function dataRows(g: Geom): Rect[] {
  const out: Rect[] = [];
  for (let i = g.headerRows; i + 1 < g.ys.length; i++) out.push({ x0: g.xs[0] ?? 0, x1: g.xs[g.xs.length - 1] ?? g.width, y0: g.ys[i], y1: g.ys[i + 1] });
  if (out.length > 3) {
    const med = median(out.map((r) => r.y1 - r.y0));
    while (out.length && out[out.length - 1].y1 - out[out.length - 1].y0 < 0.55 * med) out.pop();
  }
  return out;
}

/** Vùng bên trái (Tên hàng + ĐVT + TỔNG). */
export const leftRect = (g: Geom): Rect => ({ x0: g.xs[0] ?? 0, x1: g.xs[g.leftCols] ?? g.width, y0: 0, y1: g.height });

// ---------------------------------------------------------------- mặt nạ ô tô màu

/** Ô "tô màu": nền sáng có sắc (xanh lá, vàng…), không phải trắng/xám. Chữ đen và đường kẻ xám không tính. */
export function isTinted(r: number, g: number, b: number): boolean {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx - mn >= 14 && (r * 299 + g * 587 + b * 114) / 1000 > 150;
}

/** `mask[i][j]` = ô (dòng dữ liệu i, chi nhánh j) có tô màu. `share` = tỉ lệ ô tô màu (dùng để quyết định có tin mặt nạ không). */
export function computeMask(img: Px, g: Geom): { mask: boolean[][]; share: number } {
  const rows = dataRows(g), cols = branchCols(g);
  const { width: W, data } = img;
  let hit = 0, all = 0;
  const mask = rows.map((r) => {
    const cy = Math.round((r.y0 + r.y1) / 2);
    const ya = Math.max(r.y0 + 1, cy - 2), yb = Math.min(r.y1 - 1, cy + 2);
    return cols.map((c) => {
      const xa = c.x0 + Math.max(3, Math.round((c.x1 - c.x0) * 0.12)), xb = c.x1 - Math.max(3, Math.round((c.x1 - c.x0) * 0.12));
      let n = 0, t = 0;
      for (let y = ya; y <= yb; y++) for (let x = xa; x < xb; x++) { const p = (y * W + x) * 4; n++; if (isTinted(data[p], data[p + 1], data[p + 2])) t++; }
      const v = n > 0 && t / n > 0.3;
      all++; if (v) hit++;
      return v;
    });
  });
  return { mask, share: all ? hit / all : 0 };
}

/** Chỉ tin mặt nạ khi một phần (không phải tất cả / không ô nào) ô được tô màu. */
export const maskUsable = (share: number, rowCount: number) => rowCount >= 3 && share > 0.02 && share < 0.97;

// ---------------------------------------------------------------- kế hoạch cắt dải

export interface TilePlan { cols: number[]; left: Rect; strip: Rect }

/** Mỗi dải = vùng trái (Tên/ĐVT/TỔNG) + `per` cột chi nhánh liên tiếp (PoC: 3). */
export function planTiles(g: Geom, per = 3): TilePlan[] {
  const cols = branchCols(g);
  const left = leftRect(g);
  const out: TilePlan[] = [];
  for (let i = 0; i < cols.length; i += per) {
    const grp = cols.slice(i, i + per);
    out.push({ cols: grp.map((_, k) => i + k), left, strip: { x0: grp[0].x0, x1: grp[grp.length - 1].x1, y0: 0, y1: g.height } });
  }
  return out;
}

/** Hệ số phóng: PoC phóng 3× với cột chi nhánh rộng ~44px; chuẩn hoá theo bề rộng cột thực tế, giới hạn kích thước ảnh gửi đi. */
export function tileScale(g: Geom, plan: TilePlan): number {
  const cols = branchCols(g);
  const w = median(cols.map((c) => c.x1 - c.x0)) || 44;
  let f = Math.min(6, Math.max(1, (3 * 44) / w));
  const outW = (plan.left.x1 - plan.left.x0) + (plan.strip.x1 - plan.strip.x0);
  f = Math.min(f, 2600 / Math.max(outW, 1), 3600 / Math.max(g.height, 1));
  return Math.max(0.5, f);
}

// ---------------------------------------------------------------- giới hạn kích thước gửi lên (A11-11)

/** Khớp `MAX_TILE_BYTES` / `MAX_TOTAL_BYTES` ở src/worker/routes/bulk-image.ts (đếm theo độ dài chuỗi data URL). */
export const MAX_TILE_CHARS = 2_500_000;
export const MAX_TOTAL_CHARS = 12_000_000;
const JPEG_QUALITIES = [0.92, 0.8, 0.7, 0.6];
const FIT_SCALES = [1, 0.85, 0.7, 0.55, 0.4];

/**
 * Chọn cách mã hoá một dải cho vừa `max` ký tự: PNG (chữ rõ) → JPEG chất lượng 0.92→0.8→0.7→0.6 → thu nhỏ rồi thử lại JPEG.
 * `encode(kind, scale, quality)` vẽ dải ở tỉ lệ `scale` (1 = kích thước gốc) và trả data URL. Trả null nếu thu nhỏ hết mức vẫn quá.
 */
export function fitTileEncoding(encode: (kind: "png" | "jpeg", scale: number, quality?: number) => string, max = MAX_TILE_CHARS): string | null {
  const png = encode("png", 1);
  if (png.length <= max) return png;
  for (const scale of FIT_SCALES) {
    for (const q of JPEG_QUALITIES) {
      const out = encode("jpeg", scale, q);
      if (out.length <= max) return out;
    }
  }
  return null;
}

/** Thông báo lỗi tiếng Việt nếu các dải đã mã hoá vượt giới hạn máy chủ; null nếu ổn. */
export function tilesSizeError(tiles: (string | null)[], maxTile = MAX_TILE_CHARS, maxTotal = MAX_TOTAL_CHARS): string | null {
  if (tiles.some((t) => t === null)) return "Một dải ảnh vẫn quá lớn dù đã giảm chất lượng và thu nhỏ. Hãy cắt gọn vùng bảng (bỏ phần thừa) hoặc chụp lại với độ phân giải thấp hơn.";
  const total = tiles.reduce((s, t) => s + (t as string).length, 0);
  if (tiles.some((t) => (t as string).length > maxTile) || total > maxTotal) return `Ảnh quá lớn để gửi (${(total / 1_000_000).toFixed(1)} MB, tối đa ${maxTotal / 1_000_000} MB). Hãy cắt gọn vùng bảng hoặc chia thành nhiều ảnh nhỏ.`;
  return null;
}

// ---------------------------------------------------------------- vạch ↔ mẫu bảng

/** Áp mẫu đã lưu (tỉ lệ theo chiều rộng ảnh) lên ảnh mới; mỗi vạch bám vào vạch dò được gần nhất trong `snap` px. */
export function applyTemplate(colLines: number[], width: number, detected: number[], snap = 5): number[] {
  return colLines.map((f) => {
    const x = Math.round(f * width);
    let best = x, bd = snap + 1;
    for (const d of detected) { const dd = Math.abs(d - x); if (dd < bd) { bd = dd; best = d; } }
    return best;
  });
}
export const toFractions = (xs: number[], width: number) => xs.map((x) => Math.round((x / width) * 10000) / 10000);

// ---------------------------------------------------------------- kết quả AI → bảng dán (TSV)

export type CellState = "ok" | "review" | "empty";
export interface AiRow { name: string; unit: string; total: number | null; cells: (number | null)[]; states: CellState[]; machine: (number | null)[]; suggest: (number | null)[]; review: boolean }
export interface AiGrid { branches: string[]; rows: AiRow[] }
/** `prefilled` = máy điền sẵn số theo cột TỔNG (không phải số đọc từ ảnh): luôn phải được người duyệt xác nhận. */
export interface CellMeta { state: CellState; prefilled: boolean; machine: number | null; suggest: number | null; rowIndex: number; branch: number }

const clean = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();
/** Số → chuỗi kiểu Excel với dấu `.` thập phân (parse-sheet đọc được). */
const fmt = (v: number | null) => (v == null ? "" : String(Math.round(v * 1000) / 1000));

/**
 * Dựng bảng TSV đúng dạng nhân viên dán từ Excel (tiêu đề: Tên hàng, ĐVT, TỔNG, rồi các chi nhánh) + bảng tra trạng thái ô.
 * Số dòng trong văn bản (`line`) bắt đầu từ 2 (dòng 1 = tiêu đề); dòng hoàn toàn trống bị bỏ để số dòng khớp parse-sheet.
 * Khoá ô: `${line}:${chỉ số cột trong bảng}` (cột chi nhánh j ở vị trí 3 + j).
 */
export function gridToTsv(grid: AiGrid): { tsv: string; cells: Record<string, CellMeta>; lineRow: Record<number, number> } {
  const head = ["Tên hàng", "ĐVT", "TỔNG", ...grid.branches.map((b, j) => clean(b) || `Chi nhánh ${j + 1}`)];
  const lines = [head.join("\t")];
  const cells: Record<string, CellMeta> = {};
  const lineRow: Record<number, number> = {};
  grid.rows.forEach((r, i) => {
    const empty = !clean(r.name) && r.total == null && r.cells.every((v) => v == null) && !r.states.includes("review");
    if (empty) return;
    const line = lines.length + 1;
    lineRow[line] = i;
    lines.push([clean(r.name), clean(r.unit), fmt(r.total), ...r.cells.map(fmt)].join("\t"));
    r.states.forEach((s, j) => { if (s !== "empty") cells[`${line}:${3 + j}`] = { state: s, prefilled: s === "review" && r.cells[j] != null && r.machine[j] == null, machine: r.machine[j] ?? null, suggest: r.suggest[j] ?? null, rowIndex: i, branch: j }; });
  });
  return { tsv: lines.join("\n"), cells, lineRow };
}

// ---------------------------------------------------------------- phiên đọc ảnh (ImageMode → SheetMode)

/** Cái SheetMode cần biết về ảnh đã đọc để tô màu ô, cho duyệt ô "cần xem" và hiện lại mảnh ảnh đúng ô. */
export interface ImageSession {
  /** bảng đã đọc, dạng dán từ Excel (đi qua đúng parse-sheet) */
  tsv: string;
  /** trạng thái ô theo khoá `${line}:${chỉ số cột}` */
  cells: Record<string, CellMeta>;
  /** số dòng trong TSV → chỉ số dòng dữ liệu trên ảnh */
  lineRow: Record<number, number>;
  /** địa chỉ ảnh gốc (xem lại ở màn duyệt) */
  src: string;
  /** thời gian đọc (giây) */
  seconds: number;
  /** số ảnh đã đọc hôm nay / hạn mức */
  usedToday: number;
  dailyLimit: number;
  warnings: string[];
  /** vẽ mảnh ảnh vào canvas: `cell` = ô (có viền cam, kèm ô lân cận); `left` = phần Tên hàng / ĐVT / TỔNG của dòng đó */
  draw: (canvas: HTMLCanvasElement, kind: "cell" | "left", rowIndex: number, branch: number, maxWidth: number) => void;
  /** đọc ảnh khác */
  onRetake: () => void;
}
