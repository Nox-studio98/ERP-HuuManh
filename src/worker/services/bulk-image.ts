/**
 * Nhập đơn hàng loạt › nguồn "Ảnh bảng": đọc ảnh bảng đặt hàng nhiều chi nhánh bằng Cloudflare Workers AI.
 * Thiết kế + kết quả PoC: docs/ZALO-ORDER.md mục 9.8 (mã tham chiếu: tools/ocr-poc/pipeline.py, fix2.py).
 *
 * Trình duyệt dò đường kẻ lưới, cắt ảnh thành các "dải" (mỗi dải = cột Tên/ĐVT/TỔNG + vài cột chi nhánh, phóng 3×) và tính
 * "mặt nạ ô có màu" (ô có số được khách tô màu). Server gọi model đọc từng dải rồi HẬU XỬ LÝ (buildGrid, hàm thuần):
 *   1. ô trắng mà model đọc ra số → bỏ (lệch cột); ô tô màu mà model để trống → "chưa chắc";
 *   2. dòng chỉ còn đúng 1 ô chưa chắc → điền SẴN số theo cột TỔNG (TỔNG − các ô còn lại) nhưng ô đó vẫn là "cần xem":
 *      người duyệt phải xác nhận / sửa, nút tạo đơn khoá tới lúc đó (máy không tự nhận số);
 *   3. dòng không khớp TỔNG → "cần xem" (nhân viên sửa ở màn duyệt) — KHÔNG tự nhận, KHÔNG tự sửa.
 * Không lưu ảnh ở đâu cả (không R2, không D1).
 */
import { normName } from "./sheet-parse";

export const AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const MAX_TILES = 12;
export const EPS = 0.0005;

/** ok = đọc chắc (dòng khớp TỔNG); review = cần người duyệt xem (kể cả ô máy điền sẵn theo cột TỔNG); empty = ô trống (không đặt). */
export type CellState = "ok" | "review" | "empty";

export interface TileRead {
  branches: string[];
  rows: { name: string; unit: string; total: number | null; qty: (number | null)[] }[];
}

export interface GridRow {
  name: string;
  unit: string;
  /** TỔNG khách ghi (đọc từ ảnh) */
  total: number | null;
  /** giá trị sau hậu xử lý theo từng chi nhánh (null = trống hoặc chưa chắc) */
  cells: (number | null)[];
  states: CellState[];
  /** số model đọc thô (trước khi bỏ ô trắng / bù TỔNG) — để nhân viên đối chiếu */
  machine: (number | null)[];
  /** gợi ý từ cột TỔNG cho ô cần xem (TỔNG − các ô còn lại), null nếu không suy ra được */
  suggest: (number | null)[];
  /** dòng cần nhân viên xem (còn ô chưa chắc hoặc không khớp TỔNG) */
  review: boolean;
}

export interface GridResult {
  branches: string[];
  rows: GridRow[];
  stats: { rows: number; cells: number; ok: number; review: number; reviewRows: number; droppedWhite: number; maskUsed: boolean };
  warnings: string[];
}

export interface TileInput {
  /** chỉ số chi nhánh (0-based, theo thứ tự cột trong ảnh) mà dải này chứa */
  cols: number[];
  /** kết quả model đọc dải này; null = dải lỗi (không đọc được) */
  read: TileRead | null;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** `1,5` / `"1."` / `1.` → số; ô trống / không phải số / ≤ 0 / quá lớn → null. */
export function num(x: unknown): number | null {
  if (x == null || x === "") return null;
  let n: number;
  if (typeof x === "number") n = x;
  else {
    const t = String(x).replace(/ /g, " ").trim().replace(/\s+/g, "");
    if (!t || !/^\d*[.,]?\d*$/.test(t) || !/\d/.test(t)) return null;
    n = Number(t.replace(",", "."));
  }
  if (!Number.isFinite(n) || n <= 0 || n >= 1_000_000) return null;
  return r3(n);
}

/** Tách JSON từ câu trả lời của model (có thể bọc ```json … ``` hoặc kèm chữ thừa). Không đọc được → null. */
export function parseTileJson(text: string): TileRead | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o: any;
  try { o = JSON.parse(m[0]); } catch { return null; }
  if (!o || !Array.isArray(o.rows)) return null;
  const rows = o.rows.map((r: any) => ({
    name: typeof r?.name === "string" ? r.name.trim() : r?.name != null ? String(r.name).trim() : "",
    unit: typeof r?.unit === "string" ? r.unit.trim() : r?.unit != null ? String(r.unit).trim() : "",
    total: num(r?.total),
    qty: Array.isArray(r?.qty) ? r.qty.map(num) : [],
  }));
  const branches = Array.isArray(o.branches) ? o.branches.map((b: unknown) => (b == null ? "" : String(b).trim())) : [];
  return { branches, rows };
}

/**
 * Hậu xử lý (hàm thuần). `mask[i][j]` = ô (dòng i, chi nhánh j) có tô màu / có số; bỏ trống = không dùng mặt nạ.
 * `rowCount` = số dòng dữ liệu trình duyệt dò được trên ảnh (để đối chiếu với số dòng model đọc).
 */
export function buildGrid(o: { branchCount: number; tiles: TileInput[]; mask?: boolean[][] | null; rowCount?: number | null }): GridResult {
  const warnings: string[] = [];
  const N = o.branchCount;
  const ok = o.tiles.filter((t) => t.read);
  if (!ok.length) return { branches: Array.from({ length: N }, (_, j) => `Chi nhánh ${j + 1}`), rows: [], stats: { rows: 0, cells: 0, ok: 0, review: 0, reviewRows: 0, droppedWhite: 0, maskUsed: false }, warnings: ["Không đọc được dải ảnh nào"] };

  // dòng chuẩn: dải đầu tiên có đúng số dòng đã dò; không có thì dải nhiều dòng nhất
  const want = o.rowCount ?? null;
  let canon = want != null ? ok.find((t) => t.read!.rows.length === want) : undefined;
  if (!canon) canon = ok.reduce((a, b) => (b.read!.rows.length > a.read!.rows.length ? b : a));
  const R = canon.read!.rows.length;
  let mask = o.mask ?? null;
  if (mask && (mask.length !== R || (want != null && want !== R))) {
    warnings.push(`Số dòng model đọc (${R}) khác số dòng dò được trên ảnh (${mask.length}) — bỏ qua mặt nạ màu, hãy kiểm tra kỹ`);
    mask = null;
  }
  if (mask && mask.some((m) => m.length < N)) mask = null;

  const canonNames = canon.read!.rows.map((r) => normName(r.name));
  // giá trị thô theo dòng × chi nhánh; failed[j] = chi nhánh thuộc dải lỗi
  const raw: (number | null)[][] = Array.from({ length: R }, () => Array<number | null>(N).fill(null));
  const failed = Array<boolean>(N).fill(false);
  const totals: (number | null)[] = Array(R).fill(null);
  const branchNames = Array.from({ length: N }, (_, j) => `Chi nhánh ${j + 1}`);
  for (const t of o.tiles) {
    if (!t.read) { t.cols.forEach((j) => { if (j < N) failed[j] = true; }); warnings.push(`Một dải ảnh (cột ${t.cols.map((j) => j + 1).join(", ")}) không đọc được — các ô trong dải để “cần xem”`); continue; }
    // căn dòng của dải với dòng chuẩn: theo thứ tự nếu cùng số dòng, không thì theo tên
    let map: (number | null)[];
    if (t.read.rows.length === R) map = t.read.rows.map((_, i) => i);
    else {
      const used = new Set<number>();
      const names = t.read.rows.map((r) => normName(r.name));
      map = canonNames.map((n) => { const k = n ? names.findIndex((x, idx) => x === n && !used.has(idx)) : -1; if (k >= 0) used.add(k); return k >= 0 ? k : null; });
      if (map.filter((x) => x != null).length < Math.ceil(R / 2)) { t.cols.forEach((j) => { if (j < N) failed[j] = true; }); warnings.push(`Một dải ảnh (cột ${t.cols.map((j) => j + 1).join(", ")}) có số dòng không khớp (${t.read.rows.length}/${R}) — các ô trong dải để “cần xem”`); continue; }
      warnings.push(`Một dải ảnh đọc ${t.read.rows.length} dòng thay vì ${R} — đã căn theo tên hàng`);
    }
    canonNames.forEach((_, i) => {
      const src = map[i] == null ? null : t.read!.rows[map[i]!];
      if (!src) { t.cols.forEach((j) => { if (j < N && !failed[j]) raw[i][j] = null; }); return; }
      if (totals[i] == null && src.total != null) totals[i] = src.total;
      t.cols.forEach((j, k) => { if (j < N) raw[i][j] = src.qty[k] ?? null; });
    });
    t.cols.forEach((j, k) => { if (j < N && t.read!.branches[k]) branchNames[j] = t.read!.branches[k]; });
  }
  // dòng thiếu ở dải này (không tìm thấy theo tên) coi như chưa đọc được
  const missingRow: boolean[][] = Array.from({ length: R }, () => Array(N).fill(false));
  for (const t of o.tiles) {
    if (!t.read || t.read.rows.length === R) continue;
    const names = new Set(t.read.rows.map((r) => normName(r.name)));
    canonNames.forEach((n, i) => { if (!n || !names.has(n)) t.cols.forEach((j) => { if (j < N) missingRow[i][j] = true; }); });
  }

  const rows: GridRow[] = [];
  const st = { rows: 0, cells: 0, ok: 0, review: 0, reviewRows: 0, droppedWhite: 0, maskUsed: !!mask };
  canon.read!.rows.forEach((cr, i) => {
    const m = mask ? mask[i] : null;
    const machine = raw[i].slice();
    const q = raw[i].slice();
    const total = totals[i] ?? cr.total;
    const uncertain: number[] = [];
    for (let j = 0; j < N; j++) {
      const unknown = failed[j] || missingRow[i][j];
      if (m) {
        if (!m[j] && q[j] != null && !unknown) { q[j] = null; st.droppedWhite++; } // ô trắng mà đọc ra số → lệch cột, bỏ
        if (m[j] && (q[j] == null || unknown)) { q[j] = null; uncertain.push(j); }  // ô có màu mà không đọc được → chưa chắc
      } else if (unknown) {
        // không có mặt nạ mà dải lỗi: không biết ô nào có số → cả dòng cần xem (xử lý bên dưới bằng `blind`)
        q[j] = null;
      }
    }
    const blind = !m && (failed.some(Boolean) || missingRow[i].some(Boolean));
    const filledByTotal = new Set<number>();
    if (uncertain.length === 1 && total != null) {
      const v = r3(total - q.reduce<number>((s, x, k) => (k === uncertain[0] ? s : s + (x ?? 0)), 0));
      if (v > 0) { q[uncertain[0]] = v; filledByTotal.add(uncertain[0]); uncertain.length = 0; }
    }
    const sum = r3(q.reduce<number>((s, x) => s + (x ?? 0), 0));
    const verified = total != null ? Math.abs(sum - total) < EPS : !!m;
    const good = !blind && uncertain.length === 0 && verified;
    const states: CellState[] = q.map((v, j) => {
      if (uncertain.includes(j)) return "review";
      if (v == null) return blind && (failed[j] || missingRow[i][j]) ? "review" : "empty";
      if (filledByTotal.has(j)) return "review"; // điền sẵn theo TỔNG nhưng luôn cần người xác nhận
      return good ? "ok" : "review";
    });
    const suggest: (number | null)[] = q.map((v, j) => {
      if (filledByTotal.has(j)) return v;
      if (states[j] !== "review" || total == null || uncertain.length > 1) return null;
      const s = r3(total - (sum - (v ?? 0)));
      return s > 0 ? s : null;
    });
    const review = states.includes("review");
    st.rows++;
    if (review) st.reviewRows++;
    states.forEach((s) => { if (s === "ok") st.ok++; else if (s === "review") st.review++; if (s !== "empty") st.cells++; });
    rows.push({ name: cr.name, unit: cr.unit, total, cells: q, states, machine, suggest, review });
  });
  return { branches: branchNames, rows, stats: st, warnings };
}

// ---------------------------------------------------------------- gọi Workers AI

export function tilePrompt(branchCount: number, rowCount: number | null): string {
  return `Ảnh là một phần bảng đặt hàng rau củ. Cột: TÊN NVL, ĐVT GỌI HÀNG, TỔNG SL, sau đó là ${branchCount} cột chi nhánh (chỉ những cột nhìn thấy đầy đủ trong ảnh).
${rowCount ? `Bảng có đúng ${rowCount} dòng hàng (không tính dòng tiêu đề). ` : ""}Đọc CHÍNH XÁC từng ô, đúng hàng đúng cột (ô nền màu là có số, ô trắng là trống). Trả về DUY NHẤT JSON, đủ mọi dòng theo thứ tự trong ảnh:
{"branches":["tên chi nhánh theo thứ tự cột"],"rows":[{"name":"...","unit":"...","total":số,"qty":[số hoặc null cho từng chi nhánh]}]}
"1,5" -> 1.5 ; "1." hoặc "1," -> 1 ; ô trống -> null.`;
}

/** Binding Workers AI rút gọn (kiểu `Ai` của workers-types quá chặt với model chưa có trong danh sách). */
export interface AiRunner { run(model: string, input: unknown): Promise<unknown> }

export class AiQuotaError extends Error {}
export class AiFailedError extends Error {}

const QUOTA_RE = /4006|daily free allocation|used up your daily|neurons? (?:quota|limit)/i;
const RETRY_RE = /(?:^|\D)(?:429|408|3040|3036|3007)(?:\D|$)|capacity|time(?:d)?[ -]?out|temporarily|too many requests|overloaded/i;
export const isQuotaError = (e: unknown) => QUOTA_RE.test(String((e as Error)?.message ?? e)) ;
export const isRetryable = (e: unknown) => {
  const s = (e as { status?: number })?.status;
  return s === 429 || s === 408 || RETRY_RE.test(String((e as Error)?.message ?? e));
};
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Gọi model đọc MỘT ảnh với prompt tuỳ ý. Thử lại khi 429/408 (lùi dần); hết hạn mức ngày → AiQuotaError; hỏng JSON cũng thử lại. Dùng chung cho bảng đặt hàng và hoá đơn nhập. */
export async function runVision<T>(
  ai: AiRunner,
  req: { prompt: string; image: string; parse: (text: string) => T | null; maxTokens?: number },
  o: { delays?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ read: T; neurons: number }> {
  const delays = o.delays ?? [1500, 4000];
  const sleep = o.sleep ?? sleepMs;
  const body = {
    messages: [{ role: "user", content: [{ type: "text", text: req.prompt }, { type: "image_url", image_url: { url: req.image } }] }],
    max_tokens: req.maxTokens ?? 6000,
    temperature: 0,
    reasoning_effort: "none", // bật suy luận thì model dùng hết token mà không trả lời
    chat_template_kwargs: { enable_thinking: false },
  };
  let last: unknown;
  for (let k = 0; k <= delays.length; k++) {
    try {
      const res = (await ai.run(AI_MODEL, body)) as any;
      const txt: string = res?.response ?? res?.choices?.[0]?.message?.content ?? "";
      const read = req.parse(typeof txt === "string" ? txt : JSON.stringify(txt));
      if (!read) throw new AiFailedError("Model không trả về JSON hợp lệ");
      return { read, neurons: Number(res?.usage?.neurons ?? 0) || 0 };
    } catch (e) {
      if (isQuotaError(e)) throw new AiQuotaError(String((e as Error)?.message ?? e));
      last = e;
      if (k < delays.length && (isRetryable(e) || e instanceof AiFailedError)) { await sleep(delays[k]); continue; }
      break;
    }
  }
  throw last instanceof Error ? last : new AiFailedError(String(last));
}

/** Đọc một dải ảnh bảng đặt hàng. */
export function readTile(
  ai: AiRunner,
  tile: { image: string; branchCount: number },
  o: { rowCount?: number | null; delays?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ read: TileRead; neurons: number }> {
  return runVision(ai, { prompt: tilePrompt(tile.branchCount, o.rowCount ?? null), image: tile.image, parse: parseTileJson }, o);
}
