import { vnDate } from "../src/worker/lib/time";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { AI_MODEL, AiQuotaError, buildGrid, isQuotaError, isRetryable, num, parseTileJson, readTile, type TileRead } from "../src/worker/services/bulk-image";
import { useAiMock } from "../src/worker/services/bulk-image-mock";
import { parseSheet } from "../src/worker/services/sheet-parse";
import {
  applyTemplate, branchCols, computeMask, dataRows, defaultHeaderRows, detectGeom, detectLines, fitTileEncoding, gridToTsv, MAX_TILE_CHARS, tilesSizeError, lumaOf, maskUsable, planTiles, tileScale, toFractions,
  type Px,
} from "../src/web/screens/b2b/bulk/image-grid";

const db = () => testEnv.DB;

// ---------------------------------------------------------------- ảnh bảng giả lập (không có ảnh thật của khách trong repo)
/** Vẽ bảng kiểu Excel: vạch xám 1px, ô có số tô xanh, "chữ" là các điểm đen rải trong ô. `green[i][j]` = ô (dòng dữ liệu i, chi nhánh j) có số. */
function synth(o: { xs: number[]; ys: number[]; headerRows: number; leftCols: number; green: boolean[][]; line?: number; under?: boolean }): Px {
  const W = o.xs[o.xs.length - 1] + 1, H = o.ys[o.ys.length - 1] + 1;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x: number, y: number, r: number, g: number, b: number) => { const p = (y * W + x) * 4; data[p] = r; data[p + 1] = g; data[p + 2] = b; };
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < o.green.length; i++) for (let j = 0; j < o.green[i].length; j++) {
    if (!o.green[i][j]) continue;
    const x0 = o.xs[o.leftCols + j], x1 = o.xs[o.leftCols + j + 1], y0 = o.ys[o.headerRows + i], y1 = o.ys[o.headerRows + i + 1];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, 198, 239, 206);
    // chữ số: vài điểm tối giữa ô
    for (let k = 0; k < 14; k++) put(x0 + 4 + Math.floor(rnd() * (x1 - x0 - 8)), y0 + 2 + Math.floor(rnd() * Math.max(1, y1 - y0 - 4)), 20, 20, 20);
  }
  const c = o.line ?? 205;
  // under = đường kẻ nằm DƯỚI ô tô màu (Excel che đường kẻ bằng màu nền): chỉ vẽ vạch ở điểm đang trắng
  const isWhite = (x: number, y: number) => data[(y * W + x) * 4] === 255 && data[(y * W + x) * 4 + 1] === 255;
  const line = (x: number, y: number) => { if (!o.under || isWhite(x, y)) put(x, y, c, c, c); };
  for (const x of o.xs) for (let y = 0; y < H; y++) line(Math.min(x, W - 1), y);
  for (const y of o.ys) for (let x = 0; x < W; x++) line(x, Math.min(y, H - 1));
  return { data, width: W, height: H };
}
const XS = [0, 120, 150, 190, 235, 280, 325, 370];             // 3 cột trái + 4 chi nhánh
const YS = [0, 40, 52, 64, 76, 88, 100, 112, 124, 136, 148];   // tiêu đề cao 40 + 9 dòng dữ liệu
const GREEN = [
  [true, false, true, true], [true, true, true, true], [false, false, false, true], [true, false, false, false], [false, true, true, false],
  [true, true, false, false], [false, false, true, false], [true, true, true, true], [false, true, false, true],
];

describe("dò lưới trên ảnh giả lập", () => {
  const img = synth({ xs: XS, ys: YS, headerRows: 1, leftCols: 3, green: GREEN });

  it("dò đúng vạch dọc và vạch ngang", () => {
    const lum = lumaOf(img);
    const vx = detectLines(img, lum, "x");
    const hy = detectLines(img, lum, "y");
    for (const x of XS.slice(1, -1)) expect(vx.some((v) => Math.abs(v - x) <= 1), `vạch x=${x} trong ${vx}`).toBe(true);
    for (const y of YS.slice(1, -1)) expect(hy.some((v) => Math.abs(v - y) <= 1), `vạch y=${y} trong ${hy}`).toBe(true);
    // không dò ra vạch giả (chữ số, mép ô xanh)
    expect(vx.filter((v) => !XS.some((x) => Math.abs(v - x) <= 1) && v > 3 && v < img.width - 3)).toEqual([]);
  });

  it("detectGeom: 7 cột, dòng tiêu đề cao hơn hẳn → headerRows = 1, 9 dòng dữ liệu, 4 cột chi nhánh", () => {
    const g = detectGeom(img);
    expect(g.leftCols).toBe(3);
    expect(g.headerRows).toBe(1);
    expect(branchCols(g)).toHaveLength(4);
    expect(dataRows(g)).toHaveLength(9);
  });

  it("mặt nạ ô tô màu khớp ô đã vẽ", () => {
    const g = detectGeom(img);
    const { mask, share } = computeMask(img, g);
    expect(mask).toEqual(GREEN);
    expect(share).toBeGreaterThan(0.4);
    expect(maskUsable(share, mask.length)).toBe(true);
  });

  it("vạch rất mờ (xám nhạt) trên bảng không tô màu vẫn dò đủ", () => {
    const soft = synth({ xs: XS, ys: YS, headerRows: 1, leftCols: 3, green: GREEN.map((r) => r.map(() => false)), line: 228 });
    const g = detectGeom(soft);
    expect(branchCols(g)).toHaveLength(4);
    expect(dataRows(g)).toHaveLength(9);
  });

  it("Excel che đường kẻ dưới ô tô màu: vẫn dò đủ cột/dòng nhờ mép ô tô màu", () => {
    const hidden = synth({ xs: XS, ys: YS, headerRows: 1, leftCols: 3, green: GREEN, under: true });
    const g = detectGeom(hidden);
    expect(branchCols(g)).toHaveLength(4);
    expect(dataRows(g)).toHaveLength(9);
    expect(computeMask(hidden, g).mask).toEqual(GREEN);
  });

  it("ảnh không có đường kẻ ngang → không có dòng dữ liệu (mặt nạ tắt) nhưng vẫn có cột", () => {
    const px = synth({ xs: XS, ys: [0, 136], headerRows: 0, leftCols: 3, green: [] });
    const g = detectGeom(px);
    expect(g.ys).toEqual([]);
    expect(dataRows(g)).toEqual([]);
    expect(branchCols(g).length).toBe(4);
  });

  it("maskUsable: toàn xanh / toàn trắng thì không tin", () => {
    expect(maskUsable(1, 20)).toBe(false);
    expect(maskUsable(0, 20)).toBe(false);
    expect(maskUsable(0.5, 2)).toBe(false);
  });

  it("defaultHeaderRows / planTiles / tileScale / template", () => {
    expect(defaultHeaderRows([0, 72, 82, 92, 102, 112])).toBe(1);
    expect(defaultHeaderRows([0, 30, 60, 70, 80, 90, 100])).toBe(2);
    const g = detectGeom(img);
    const tiles = planTiles(g, 3);
    expect(tiles.map((t) => t.cols)).toEqual([[0, 1, 2], [3]]);
    expect(tiles[0].left).toEqual({ x0: 0, x1: 190, y0: 0, y1: g.height });
    expect(tileScale(g, tiles[0])).toBeGreaterThanOrEqual(1);
    // mẫu đã lưu bám vào vạch dò được gần nhất
    const f = toFractions(XS, 371);
    expect(applyTemplate(f, 371, [0, 121, 150, 188, 400], 5)).toEqual([0, 121, 150, 188, 235, 280, 325, 370]);
  });
});

// ---------------------------------------------------------------- hậu xử lý
const tile = (cols: number[], rows: [string, number | null, (number | null)[]][], branches?: string[]): { cols: number[]; read: TileRead } => ({
  cols, read: { branches: branches ?? cols.map((j) => `CN${j + 1}`), rows: rows.map(([name, total, qty]) => ({ name, unit: "kg", total, qty })) },
});

describe("buildGrid (hậu xử lý)", () => {
  it("dòng khớp TỔNG: toàn bộ ô 'ok', ô trắng trống", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 6, [1, null, 5]]])], mask: [[true, false, true]], rowCount: 1 });
    expect(g.rows[0].cells).toEqual([1, null, 5]);
    expect(g.rows[0].states).toEqual(["ok", "empty", "ok"]);
    expect(g.rows[0].review).toBe(false);
    expect(g.stats).toMatchObject({ ok: 2, review: 0, reviewRows: 0 });
  });

  it("ô trắng mà model đọc ra số → bỏ (lệch cột)", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 3, [1, 9, 2]]])], mask: [[true, false, true]], rowCount: 1 });
    expect(g.rows[0].cells).toEqual([1, null, 2]);
    expect(g.rows[0].machine).toEqual([1, 9, 2]);
    expect(g.rows[0].states[1]).toBe("empty");
    expect(g.stats.droppedWhite).toBe(1);
    expect(g.rows[0].review).toBe(false);
  });

  it("ô tô màu mà model để trống, dòng chỉ thiếu 1 ô → điền SẴN theo TỔNG nhưng ô đó vẫn 'cần xem' (không tự nhận)", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 10, [2, null, 3]]])], mask: [[true, true, true]], rowCount: 1 });
    const r = g.rows[0];
    expect(r.cells).toEqual([2, 5, 3]);
    expect(r.machine).toEqual([2, null, 3]);          // máy không đọc được ô giữa
    expect(r.states).toEqual(["ok", "review", "ok"]);   // ô điền theo TỔNG bị đánh dấu cần xem
    expect(r.suggest).toEqual([null, 5, null]);
    expect(r.review).toBe(true);
    expect(g.stats).toMatchObject({ ok: 2, review: 1, reviewRows: 1 });
  });

  it("dòng KHÔNG khớp TỔNG không bao giờ được đánh 'ok' (mọi ô có số đều cần xem), dù chênh nhỏ", () => {
    for (const total of [18, 6.5, 5.9]) {
      const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", total, [2, 1.5, 2.5]]])], mask: [[true, true, true]], rowCount: 1 });
      expect(g.rows[0].review).toBe(true);
      expect(g.rows[0].states).not.toContain("ok");
    }
  });

  it("bù TỔNG ra số không dương → không nhận, ô 'cần xem'", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 4, [2, null, 3]]])], mask: [[true, true, true]], rowCount: 1 });
    expect(g.rows[0].cells[1]).toBeNull();
    expect(g.rows[0].states[1]).toBe("review");
    expect(g.rows[0].review).toBe(true);
  });

  it("2 ô chưa chắc → 'cần xem', không đoán, không gợi ý", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 10, [2, null, null]]])], mask: [[true, true, true]], rowCount: 1 });
    expect(g.rows[0].states).toEqual(["review", "review", "review"]);
    expect(g.rows[0].suggest).toEqual([null, null, null]);
  });

  it("dòng đủ ô nhưng lệch TỔNG → mọi ô có số 'cần xem' kèm gợi ý TỔNG − các ô còn lại; KHÔNG tự nhận", () => {
    const g = buildGrid({ branchCount: 3, tiles: [tile([0, 1, 2], [["Cà", 18, [2, 1.5, 2.5]]])], mask: [[true, true, true]], rowCount: 1 });
    const r = g.rows[0];
    expect(r.review).toBe(true);
    expect(r.states).toEqual(["review", "review", "review"]);
    expect(r.cells).toEqual([2, 1.5, 2.5]);          // giữ số máy đọc để nhân viên đối chiếu
    expect(r.suggest).toEqual([14, 13.5, 14.5]);      // TỔNG 18 − (các ô còn lại)
    expect(g.stats.reviewRows).toBe(1);
  });

  it("không có cột TỔNG nhưng có mặt nạ khớp → ok; không có cả hai → cần xem", () => {
    const a = buildGrid({ branchCount: 2, tiles: [tile([0, 1], [["Cà", null, [1, 2]]])], mask: [[true, true]], rowCount: 1 });
    expect(a.rows[0].states).toEqual(["ok", "ok"]);
    const b = buildGrid({ branchCount: 2, tiles: [tile([0, 1], [["Cà", null, [1, 2]]])], mask: null, rowCount: 1 });
    expect(b.rows[0].states).toEqual(["review", "review"]);
  });

  it("nhiều dải: ghép theo cột, tên chi nhánh lấy từ AI, TỔNG lấy ở dải đầu", () => {
    const g = buildGrid({
      branchCount: 4,
      tiles: [tile([0, 1], [["A", 6, [1, 2]], ["B", 3, [3, null]]], ["Xã Đàn", "Láng Hạ"]), tile([2, 3], [["A", 6, [3, null]], ["B", 3, [null, null]]], ["Kim Mã", "Linh Đàm"])],
      mask: [[true, true, true, false], [true, false, false, false]], rowCount: 2,
    });
    expect(g.branches).toEqual(["Xã Đàn", "Láng Hạ", "Kim Mã", "Linh Đàm"]);
    expect(g.rows.map((r) => r.cells)).toEqual([[1, 2, 3, null], [3, null, null, null]]);
    expect(g.rows.every((r) => !r.review)).toBe(true);
  });

  it("dải đọc thiếu dòng → căn theo tên; không căn được → cần xem", () => {
    const g = buildGrid({
      branchCount: 2,
      tiles: [tile([0], [["Cà", 5, [2]], ["Bí", 4, [4]], ["Mướp", 1, [1]]]), tile([1], [["Bí", 4, [null]], ["Cà", 5, [3]]])],
      mask: [[true, true], [true, false], [true, false]], rowCount: 3,
    });
    expect(g.rows[0].cells).toEqual([2, 3]);
    expect(g.rows[1].cells).toEqual([4, null]);
    // "Mướp" không có ở dải 2 và ô (Mướp, CN2) là trắng → vẫn trống, không cần xem
    expect(g.rows[2].cells).toEqual([1, null]);
    expect(g.warnings.join(" ")).toMatch(/căn theo tên hàng/);
  });

  it("dải lỗi + có mặt nạ → ô có màu trong dải đó 'cần xem'; không mặt nạ → mọi ô trong dải cần xem", () => {
    const ok = tile([0], [["Cà", 2, [2]]]);
    const bad = { cols: [1], read: null };
    const a = buildGrid({ branchCount: 2, tiles: [ok, bad], mask: [[true, true]], rowCount: 1 });
    expect(a.rows[0].states).toEqual(["review", "review"]);
    expect(a.warnings.join(" ")).toMatch(/không đọc được/);
    const b = buildGrid({ branchCount: 2, tiles: [ok, bad], mask: null, rowCount: 1 });
    expect(b.rows[0].states[1]).toBe("review");
  });

  it("số dòng model đọc ≠ số dòng dò được → bỏ mặt nạ và cảnh báo", () => {
    const g = buildGrid({ branchCount: 1, tiles: [tile([0], [["A", 1, [1]], ["B", 2, [2]]])], mask: [[true], [true], [true]], rowCount: 3 });
    expect(g.stats.maskUsed).toBe(false);
    expect(g.warnings.join(" ")).toMatch(/mặt nạ/);
    expect(g.rows).toHaveLength(2);
  });

  it("num / parseTileJson: định dạng số kiểu Excel, JSON bọc ```", () => {
    expect([num("1."), num("1,5"), num("0"), num(""), num("abc"), num(2.5), num("-1"), num(null)]).toEqual([1, 1.5, null, null, null, 2.5, null, null]);
    const t = parseTileJson('```json\n{"branches":["A"],"rows":[{"name":" Cà ","unit":"kg","total":"4,5","qty":["1.",null,2]}]}\n```')!;
    expect(t.rows[0]).toEqual({ name: "Cà", unit: "kg", total: 4.5, qty: [1, null, 2] });
    expect(parseTileJson("không có json")).toBeNull();
    expect(parseTileJson('{"rows":"x"}')).toBeNull();
  });
});

// ---------------------------------------------------------------- bảng dán (TSV) ↔ parse-sheet
describe("gridToTsv → parseSheet", () => {
  const grid = buildGrid({
    branchCount: 3,
    tiles: [tile([0, 1, 2], [["Bắp cải", 6, [1, null, 5]], ["", null, [null, null, null]], ["Cà chua", 18, [2, 1.5, 2.5]], ["Nấm", 3, [null, 3, null]]], ["Xã Đàn", "Láng Hạ", "Kim Mã"])],
    mask: [[true, false, true], [false, false, false], [true, true, true], [false, true, false]], rowCount: 4,
  });
  it("số dòng và chỉ số cột khớp parse-sheet; ô cần xem tra được theo (dòng, cột)", () => {
    const { tsv, cells, lineRow } = gridToTsv(grid);
    const p = parseSheet(tsv);
    expect(p.columns.map((c) => c.header)).toEqual(["Xã Đàn", "Láng Hạ", "Kim Mã"]);
    expect(p.rows.map((r) => [r.line, r.name, r.cells])).toEqual([[2, "Bắp cải", [1, null, 5]], [3, "Cà chua", [2, 1.5, 2.5]], [4, "Nấm", [null, 3, null]]]);
    expect(p.rows[1].totalMismatch).toBe(true);
    expect(lineRow[3]).toBe(2);
    const col = (j: number) => p.columns[j].index;
    expect(cells[`3:${col(1)}`]).toMatchObject({ state: "review", machine: 1.5, suggest: 13.5 });
    expect(cells[`2:${col(0)}`].state).toBe("ok");
    expect(cells[`2:${col(1)}`]).toBeUndefined(); // ô trống không có trạng thái
  });
});

// ---------------------------------------------------------------- gọi AI: thử lại, hết hạn mức
describe("readTile (thử lại / hết hạn mức)", () => {
  const ok = { response: JSON.stringify({ branches: ["A"], rows: [{ name: "Cà", unit: "kg", total: 1, qty: [1] }] }), usage: { neurons: 42 } };
  const noSleep = { delays: [1, 1], sleep: async () => {} };
  it("lỗi 429 hai lần rồi thành công", async () => {
    let n = 0;
    const ai = { run: async () => { if (++n <= 2) throw Object.assign(new Error("3040: Capacity temporarily exceeded"), { status: 429 }); return ok; } };
    const r = await readTile(ai, { image: "data:image/png;base64,AA", branchCount: 1 }, noSleep);
    expect(n).toBe(3);
    expect(r.neurons).toBe(42);
    expect(r.read.rows[0].name).toBe("Cà");
  });
  it("429 mãi → ném lỗi sau 3 lần gọi", async () => {
    let n = 0;
    const ai = { run: async () => { n++; throw new Error("429 Too Many Requests"); } };
    await expect(readTile(ai, { image: "data:image/png;base64,AA", branchCount: 1 }, noSleep)).rejects.toThrow();
    expect(n).toBe(3);
  });
  it("hết hạn mức ngày → AiQuotaError, không thử lại", async () => {
    let n = 0;
    const ai = { run: async () => { n++; throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); } };
    await expect(readTile(ai, { image: "data:image/png;base64,AA", branchCount: 1 }, noSleep)).rejects.toBeInstanceOf(AiQuotaError);
    expect(n).toBe(1);
  });
  it("JSON hỏng thử lại; lỗi khác (400) không thử lại; gọi đúng model và tham số", async () => {
    let n = 0, seen: any;
    const ai = { run: async (m: string, input: any) => { seen = { m, input }; return ++n === 1 ? { response: "xin lỗi" } : ok; } };
    await readTile(ai, { image: "data:image/png;base64,AA", branchCount: 1 }, { ...noSleep, rowCount: 5 });
    expect(n).toBe(2);
    expect(seen.m).toBe(AI_MODEL);
    expect(seen.input).toMatchObject({ temperature: 0, reasoning_effort: "none" });
    expect(seen.input.messages[0].content[0].text).toMatch(/đúng 5 dòng/);
    let k = 0;
    await expect(readTile({ run: async () => { k++; throw new Error("400 bad request"); } }, { image: "data:image/png;base64,AA", branchCount: 1 }, noSleep)).rejects.toThrow();
    expect(k).toBe(1);
    expect(isRetryable({ status: 408 })).toBe(true);
    expect(isQuotaError(new Error("daily free allocation"))).toBe(true);
  });
  it("chấp nhận dạng trả lời choices[0].message.content", async () => {
    const ai = { run: async () => ({ choices: [{ message: { content: ok.response } }] }) };
    expect((await readTile(ai, { image: "data:image/png;base64,AA", branchCount: 1 }, noSleep)).read.rows).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- route
const PNG = "data:image/png;base64,iVBORw0KGgo=";
let custId = 0;
let fakeAi: { run: (m: string, i: any) => Promise<any>; calls: number };

/** Phản hồi giả: model "đọc" đúng 3 dòng cho dải có `cols` cột (qty cố định). */
const aiOk = (rows: { name: string; total: number; qty: (number | null)[] }[], branches = ["Xã Đàn", "Láng Hạ"]) => async () => ({
  response: JSON.stringify({ branches, rows: rows.map((r) => ({ name: r.name, unit: "kg", total: r.total, qty: r.qty })) }), usage: { neurons: 30 },
});
const body = (over: Record<string, unknown> = {}) => ({
  customerId: custId, branchCount: 2, rowCount: 2, mask: ["11", "10"], tiles: [{ image: PNG, cols: [0, 1] }], ...over,
});
const setAi = (run: (m: string, i: any) => Promise<any>) => { fakeAi = { run: async (m, i) => { fakeAi.calls++; return run(m, i); }, calls: 0 }; (testEnv as any).AI = fakeAi; };
const setLimit = (n: number) => db().prepare(`INSERT INTO settings(key, value) VALUES ('bulk.image_daily_limit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(n)).run();

beforeAll(async () => {
  await seedBase();
  const r = await api("owner", "POST", "/api/v1/customers", {
    name: "Chuỗi Ảnh", type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000009", isReceiver: true }],
    addresses: [{ label: "Xã Đàn", address: "1 Phố", isDefault: true }, { label: "Láng Hạ", address: "2 Phố" }],
  });
  custId = r.body.id;
});
beforeEach(async () => {
  await db().prepare(`DELETE FROM bulk_image_reads`).run();
  await setLimit(10);
  setAi(aiOk([{ name: "Cà", total: 3, qty: [1, 2] }, { name: "Bí", total: 4, qty: [4, null] }]));
});

describe("POST /bulk-import/read-image", () => {
  it("đọc ảnh: trả lưới đã hậu xử lý, audit chỉ metadata, KHÔNG ghi R2", async () => {
    const before = (await testEnv.FILES.list()).objects.length;
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(r.status).toBe(200);
    expect(r.body.branches).toEqual(["Xã Đàn", "Láng Hạ"]);
    expect(r.body.rows.map((x: any) => x.cells)).toEqual([[1, 2], [4, null]]);
    expect(r.body.rows.every((x: any) => !x.review)).toBe(true);
    expect(r.body.usedToday).toBe(1);
    expect(r.body.dailyLimit).toBe(10);
    expect(r.body.neurons).toBe(30);
    expect((await testEnv.FILES.list()).objects.length).toBe(before);
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action='bulk.image_read' ORDER BY id DESC LIMIT 1`).first<any>();
    const j = JSON.parse(a.after_json);
    expect(j).toMatchObject({ tiles: 1, cells: 3, reviewRows: 0 });
    expect(JSON.stringify(j)).not.toMatch(/data:image/);
    const row = await db().prepare(`SELECT status, cells FROM bulk_image_reads`).first<any>();
    expect(row).toMatchObject({ status: "done", cells: 3 });
  });

  it("dòng lệch TỔNG → review, có gợi ý", async () => {
    setAi(aiOk([{ name: "Cà", total: 10, qty: [1, 2] }, { name: "Bí", total: 4, qty: [4, null] }]));
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(r.body.rows[0].review).toBe(true);
    expect(r.body.rows[0].suggest).toEqual([8, 9]);
    expect(r.body.stats.reviewRows).toBe(1);
  });

  it("quyền: thu ngân 403; chưa đăng nhập 401; không có AI → 503 ai_not_configured và không tốn hạn mức", async () => {
    expect((await api("cashier", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(403);
    expect(fakeAi.calls).toBe(0);
    (testEnv as any).AI = undefined;
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("ai_not_configured");
    expect(r.body.error.message).toMatch(/Dán từ Excel/);
    expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads`).first<any>()).n).toBe(0);
    const st = await api("owner", "GET", "/api/v1/bulk-import/image-status");
    expect(st.body).toMatchObject({ aiConfigured: false, usedToday: 0, dailyLimit: 10 });
  });

  it("kiểm tra đầu vào (zod): ảnh không phải data URL, cột vượt số chi nhánh, mặt nạ sai kích thước, khách không tồn tại", async () => {
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ tiles: [{ image: "http://x/y.png", cols: [0] }] }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ tiles: [{ image: PNG, cols: [0, 5] }] }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ mask: ["1"] }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ mask: ["110", "100"] }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ customerId: 99999 }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ tiles: [] }))).status).toBe(422);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ tiles: [{ image: "data:image/png;base64," + "A".repeat(2_600_000), cols: [0] }] }))).status).toBe(422);
    expect(fakeAi.calls).toBe(0);
  });

  it("giới hạn ảnh/ngày: vượt → 429 tiếng Việt; lần lỗi không tính; đổi tham số có hiệu lực", async () => {
    await setLimit(2);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(200);
    // lần lỗi (AI hỏng) không tốn hạn mức
    setAi(async () => { throw new Error("400 bad request"); });
    const bad = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(bad.status).toBe(502);
    expect(bad.body.error.code).toBe("ai_failed");
    setAi(aiOk([{ name: "Cà", total: 3, qty: [1, 2] }, { name: "Bí", total: 4, qty: [4, null] }]));
    expect((await api("manager", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(200);
    const over = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe("image_daily_limit");
    expect(over.body.error.message).toMatch(/đủ 2 ảnh/);
    expect(fakeAi.calls).toBe(1);
    await setLimit(3);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(200);
  });

  it("A11-04: lỗi bất ngờ sau khi giữ chỗ → dòng 'started' chuyển 'failed', hạn mức được trả lại", async () => {
    await setLimit(1);
    // trigger làm batch hoàn tất (status → 'done') ném lỗi: mô phỏng yêu cầu chết giữa chừng
    await db().prepare(`CREATE TRIGGER a11_04_boom BEFORE UPDATE ON bulk_image_reads WHEN NEW.status = 'done' BEGIN SELECT RAISE(ABORT, 'boom'); END`).run();
    try {
      const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
      expect(r.status).toBe(500);
    } finally {
      await db().prepare(`DROP TRIGGER a11_04_boom`).run();
    }
    expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE status = 'started'`).first<any>()).n).toBe(0);
    expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE status = 'failed'`).first<any>()).n).toBe(1);
    // hạn mức 1 ảnh/ngày vẫn còn chỗ cho lần sau
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(200);
  });

  it("A11-04: dòng 'started' cũ hơn 5 phút (Worker bị cắt) không còn giữ chỗ hạn mức; dòng mới vẫn giữ", async () => {
    await setLimit(2);
    const day = vnDate();
    await db().batch([
      db().prepare(`INSERT INTO bulk_image_reads(day, customer_id, tiles, status, created_at) VALUES (?, ?, 1, 'started', strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))`).bind(day, custId),
      db().prepare(`INSERT INTO bulk_image_reads(day, customer_id, tiles, status) VALUES (?, ?, 1, 'started')`).bind(day, custId),
    ]);
    const st = await api("owner", "GET", "/api/v1/bulk-import/image-status");
    expect(st.body.usedToday).toBe(1);
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(200); // còn 1 chỗ
    expect((await api("owner", "POST", "/api/v1/bulk-import/read-image", body())).status).toBe(429);
  });

  it("Workers AI hết hạn mức ngày → 429 ai_quota_exhausted, lần đó không tính vào hạn mức", async () => {
    setAi(async () => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan"); });
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("ai_quota_exhausted");
    expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE status <> 'failed'`).first<any>()).n).toBe(0);
  });

  it("AI trả 429 lúc đầu rồi đọc được → thử lại thành công", async () => {
    let n = 0;
    setAi(async (m, i) => { if (++n === 1) throw Object.assign(new Error("3040: Capacity temporarily exceeded"), { status: 429 }); return aiOk([{ name: "Cà", total: 3, qty: [1, 2] }, { name: "Bí", total: 4, qty: [4, null] }])(); });
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
    expect(r.status).toBe(200);
    expect(n).toBe(2);
  }, 30000);

  it("nhiều dải chạy song song, mỗi dải gọi AI một lần; một dải lỗi mà có mặt nạ → ô có màu của dải đó 'cần xem'", async () => {
    let k = 0;
    setAi(async () => {
      k++;
      if (k === 2) throw new Error("400 bad");
      return { response: JSON.stringify({ branches: ["A", "B"], rows: [{ name: "Cà", unit: "kg", total: 2, qty: [1, 1] }, { name: "Bí", unit: "kg", total: 1, qty: [1, null] }] }) };
    });
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ branchCount: 4, mask: ["1111", "1000"], tiles: [{ image: PNG, cols: [0, 1] }, { image: PNG, cols: [2, 3] }] }));
    expect(r.status).toBe(200);
    expect(r.body.rows[0].states.slice(2)).toEqual(["review", "review"]);
    expect(r.body.rows[0].cells.slice(0, 2)).toEqual([1, 1]);
    // không có mặt nạ mà dải lỗi → từ chối thay vì đưa kết quả thiếu
    k = 0;
    const r2 = await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ branchCount: 4, mask: null, rowCount: null, tiles: [{ image: PNG, cols: [0, 1] }, { image: PNG, cols: [2, 3] }] }));
    expect(r2.status).toBe(502);
  });
});

describe("AI giả cho E2E (AI_MOCK)", () => {
  it("chỉ bật khi APP_ENV = dev VÀ AI_MOCK = 1", () => {
    expect(useAiMock({ APP_ENV: "dev", AI_MOCK: "1" })).toBe(true);
    for (const e of ["production", "staging", "demo"]) expect(useAiMock({ APP_ENV: e, AI_MOCK: "1" })).toBe(false);
    expect(useAiMock({ APP_ENV: "dev" })).toBe(false);
    expect(useAiMock({ APP_ENV: "dev", AI_MOCK: "0" })).toBe(false);
  });

  it("route: dev + AI_MOCK dùng AI giả; production bỏ qua AI_MOCK (không có AI thật → 503, không đọc được)", async () => {
    const env = testEnv as any;
    const keep = { ai: env.AI, mock: env.AI_MOCK, app: env.APP_ENV };
    try {
      env.AI = undefined; env.AI_MOCK = "1";
      const ok = await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ branchCount: 3, rowCount: 5, mask: ["111", "101", "111", "111", "111"], tiles: [{ image: PNG, cols: [0, 1, 2] }] }));
      expect(ok.status).toBe(200);
      expect(ok.body.rows.map((r: any) => r.name)).toEqual(["Cà chua", "Dưa leo", "Bí xanh", "Khoai tây", "Hành lá"]);
      const by = Object.fromEntries(ok.body.rows.map((r: any) => [r.name, r]));
      expect(by["Cà chua"].review).toBe(false);
      expect(by["Bí xanh"].review).toBe(true);                    // 3+3+1 ≠ 8
      expect(by["Khoai tây"].states[1]).toBe("review");            // điền sẵn theo TỔNG nhưng cần xác nhận
      expect(by["Khoai tây"].cells[1]).toBe(2);
      env.APP_ENV = "production";
      const st = await api("owner", "GET", "/api/v1/bulk-import/image-status");
      expect(st.body.aiConfigured).toBe(false);
      const prod = await api("owner", "POST", "/api/v1/bulk-import/read-image", body());
      expect(prod.status).toBe(503);
      expect(prod.body.error.code).toBe("ai_not_configured");
    } finally { env.AI = keep.ai; env.AI_MOCK = keep.mock; env.APP_ENV = keep.app; }
  });
});

describe("read-image: hạn mức khi gửi song song + kích thước body", () => {
  it("5 yêu cầu song song với hạn mức 2 → đúng 2 thành công, còn lại 429; số dòng giữ chỗ không vượt hạn mức", async () => {
    await setLimit(2);
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => api("owner", "POST", "/api/v1/bulk-import/read-image", body())));
    expect(rs.filter((r) => r.status === 200).length).toBeLessThanOrEqual(2);
    expect(rs.every((r) => r.status === 200 || r.status === 429)).toBe(true);
    expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE status <> 'failed'`).first<any>()).n).toBeLessThanOrEqual(2);
    expect(fakeAi.calls).toBeLessThanOrEqual(2);
  });

  it("dải ảnh ~1,6 MB không bị chặn bởi giới hạn body 1 MB mặc định", async () => {
    const big = "data:image/png;base64," + "A".repeat(1_600_000);
    const r = await api("owner", "POST", "/api/v1/bulk-import/read-image", body({ tiles: [{ image: big, cols: [0, 1] }] }));
    expect(r.status).toBe(200);
  });
});

describe("mẫu vạch cột theo khách", () => {
  it("lưu / đọc / ghi đè / xoá, có audit; kiểm tra vạch tăng dần; thu ngân không ghi được", async () => {
    expect((await api("owner", "GET", `/api/v1/bulk-import/image-template?customerId=${custId}`)).body.template).toBeNull();
    const put = { customerId: custId, leftCols: 3, headerRows: 1, colLines: [0, 0.3, 0.4, 0.5, 0.6, 1], refWidth: 817 };
    expect((await api("owner", "PUT", "/api/v1/bulk-import/image-template", put)).status).toBe(200);
    const g = await api("owner", "GET", `/api/v1/bulk-import/image-template?customerId=${custId}`);
    expect(g.body.template).toMatchObject({ leftCols: 3, headerRows: 1, colLines: [0, 0.3, 0.4, 0.5, 0.6, 1], refWidth: 817 });
    expect((await api("owner", "PUT", "/api/v1/bulk-import/image-template", { ...put, colLines: [0, 0.5, 0.4] })).status).toBe(422);
    expect((await api("cashier", "PUT", "/api/v1/bulk-import/image-template", put)).status).toBe(403);
    await api("manager", "PUT", "/api/v1/bulk-import/image-template", { ...put, headerRows: 2 });
    expect((await api("owner", "GET", `/api/v1/bulk-import/image-template?customerId=${custId}`)).body.template.headerRows).toBe(2);
    expect((await api("owner", "DELETE", `/api/v1/bulk-import/image-template?customerId=${custId}`)).status).toBe(200);
    expect((await api("owner", "GET", `/api/v1/bulk-import/image-template?customerId=${custId}`)).body.template).toBeNull();
    const acts = (await db().prepare(`SELECT action FROM audit_log WHERE action LIKE 'bulk.image_template%'`).all<any>()).results.map((x) => x.action);
    expect(acts).toEqual(expect.arrayContaining(["bulk.image_template_save", "bulk.image_template_delete"]));
  });
});

describe("A11-11: chọn kích thước dải ảnh gửi lên", () => {
  const sized = (n: number) => "x".repeat(n);
  it("PNG vừa thì giữ PNG", () => {
    const calls: string[] = [];
    const out = fitTileEncoding((kind, k, q) => { calls.push(`${kind}:${k}:${q}`); return sized(1000); });
    expect(out).toHaveLength(1000);
    expect(calls).toEqual(["png:1:undefined"]);
  });
  it("PNG quá lớn → JPEG giảm dần chất lượng rồi mới thu nhỏ", () => {
    const calls: string[] = [];
    const out = fitTileEncoding((kind, k, q) => {
      calls.push(`${kind}:${k}:${q}`);
      if (kind === "png") return sized(MAX_TILE_CHARS + 1);
      return sized(q! <= 0.7 && k === 1 ? 100 : MAX_TILE_CHARS + 1);
    });
    expect(out).toHaveLength(100);
    expect(calls).toEqual(["png:1:undefined", "jpeg:1:0.92", "jpeg:1:0.8", "jpeg:1:0.7"]);
  });
  it("JPEG chất lượng thấp nhất vẫn quá → thu nhỏ tỉ lệ cho tới khi vừa", () => {
    const out = fitTileEncoding((kind, k) => sized(kind === "png" ? MAX_TILE_CHARS * 4 : Math.round(MAX_TILE_CHARS * 2 * k * k)));
    expect(out).not.toBeNull();
    expect(out!.length).toBeLessThanOrEqual(MAX_TILE_CHARS);
  });
  it("không cách nào vừa → null và báo lỗi tiếng Việt; tổng quá 12 MB cũng báo lỗi", () => {
    expect(fitTileEncoding(() => sized(MAX_TILE_CHARS + 1))).toBeNull();
    expect(tilesSizeError(["a", null])).toContain("quá lớn");
    expect(tilesSizeError([sized(2_400_000), sized(2_400_000), sized(2_400_000), sized(2_400_000), sized(2_400_000), sized(2_400_000)])).toContain("tối đa 12 MB");
    expect(tilesSizeError([sized(2_400_000), sized(10)])).toBeNull();
  });
});
