/**
 * Đọc tin nhắn chat (Zalo…) của khách sỉ thành các dòng hàng. Service THUẦN: không đụng CSDL, không ghi gì.
 * Quy tắc: docs/ZALO-ORDER.md mục 3.1–3.3.
 *
 * Đầu ra mỗi dòng: tên hàng (đã bỏ số lượng/đơn vị), số lượng theo đúng đơn vị khách viết, đơn vị chuẩn (`ChatUnit`),
 * ghi chú trong ngoặc. Việc quy đổi sang đơn vị của sản phẩm làm ở bulk-lines.ts (cần product_units).
 */

/** Đơn vị khách có thể viết, đã chuẩn hoá. */
export type ChatUnit =
  | "kg" | "lang" | "g"
  | "qua" | "bia" | "mo" | "bo" | "hop" | "thung" | "khay" | "tui" | "chuc" | "goi" | "vi" | "chai" | "lon" | "cai";

export const WEIGHT_UNITS: ChatUnit[] = ["kg", "lang", "g"];
/** Hệ số quy về kg. */
export const WEIGHT_TO_KG: Record<string, number> = { kg: 1, lang: 0.1, g: 0.001 };

/** Tên hiển thị tiếng Việt của đơn vị chuẩn. */
export const UNIT_TEXT: Record<ChatUnit, string> = {
  kg: "kg", lang: "lạng", g: "g", qua: "quả", bia: "bìa", mo: "mớ", bo: "bó", hop: "hộp", thung: "thùng", khay: "khay",
  tui: "túi", chuc: "chục", goi: "gói", vi: "vỉ", chai: "chai", lon: "lon", cai: "cái",
};

/** Cách viết (đã bỏ dấu, chữ thường) → đơn vị chuẩn. */
const UNIT_WORDS: Record<string, ChatUnit> = {
  kg: "kg", kgs: "kg", ky: "kg", ki: "kg", can: "kg", kilo: "kg", kilogram: "kg",
  lang: "lang",
  g: "g", gr: "g", gam: "g", gram: "g",
  qua: "qua", trai: "qua",
  bia: "bia", mo: "mo", bo: "bo", hop: "hop", thung: "thung", khay: "khay", tui: "tui", chuc: "chuc",
  goi: "goi", vi: "vi", chai: "chai", lon: "lon", cai: "cai",
};

/** Tên đơn vị (bất kỳ cách viết) → đơn vị chuẩn; null nếu không nhận ra. Dùng cho đơn vị trong product_units ("trai", "bo"…). */
export function chatUnitOf(word: string): ChatUnit | null {
  const f = foldAligned(word.trim());
  return (UNIT_WORDS as Record<string, ChatUnit | undefined>)[f] ?? null;
}

export interface ChatLine {
  /** Dòng gốc (đã bỏ ký tự đầu dòng). */
  raw: string;
  /** Tên hàng khách viết. */
  name: string;
  /** Số lượng theo đơn vị khách viết; null nếu không đọc được. */
  qty: number | null;
  /** Đơn vị chuẩn; null = khách không ghi (dùng đơn vị chính của sản phẩm). */
  unit: ChatUnit | null;
  /** Ghi chú trong ngoặc. */
  note: string | null;
  /** parsed = đọc được tên + số lượng; unparsed = sai mẫu, nhân viên sửa tay. */
  status: "parsed" | "unparsed";
}

export interface ChatParseResult {
  lines: ChatLine[];
  /** Câu chào/dặn dò, nối bằng "; " — đưa vào ghi chú đơn. */
  orderNote: string;
}

/** Bỏ dấu từng ký tự (độ dài chuỗi giữ nguyên để cắt theo vị trí). */
function foldChar(c: string): string {
  if (c === "đ") return "d";
  if (c === "Đ") return "D";
  const d = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return d.length === 1 ? d : c;
}
const foldAligned = (s: string) => Array.from(s.normalize("NFC")).map(foldChar).join("").toLowerCase();

const KEYCAP_RE = /[0-9#*]\uFE0F?\u20E3/g;
const EMOJI_RE = /[\p{Extended_Pictographic}️‍⃣]/gu;
const BULLET_RE = /^[\s\-–—•*·+>▪●○■□◆◇→➤]+/;
const NUMBERING_RE = /^\(?\d{1,2}\s*[.)]\s+/;

const NOTE_RE =
  /\b(chao|cam on|lam on|xin|giup|giao|ship|ngay mai|sang mai|hom nay|toi nay|nhe|vui long|gui|dat hang|order)\b|\bnha\s*$|\b(anh|chi|em|co|chu|a|c|e)\s+oi\b|^(a|c|e)\s+oi\b/;

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT_ALT = Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).join("|");
const UNIT = String.raw`(?:(${UNIT_ALT})(?![a-z0-9]))?`;
// SL đơn vị tên:  "2kg tao", "3 lang bac ha", "1 ruoi kg tao", "2 chuc trung"
const LEAD_RE = new RegExp(String.raw`^(?:${NUM}(\s*ruoi)?|nua)\s*${UNIT}\s*(ruoi)?\s*(?:cua\s+|x\s+)?(.+)$`);
// Tên [sep] SL [đơn vị]:  "bun : 1,5kg", "trung - 40 qua", "chanh x 2kg", "tao 1 ruoi", "tao nua ky"
const TRAIL_RE = new RegExp(String.raw`^(.+?)\s*(?:[:=\-–—]|\sx\s|\s×\s|\s)\s*(?:${NUM}(\s*ruoi)?|nua)\s*${UNIT}\s*(ruoi)?$`);

function toNumber(s: string): number {
  return parseFloat(s.replace(",", "."));
}

function qtyFrom(numStr: string | undefined, ruoiBefore: string | undefined, ruoiAfter: string | undefined, unit: ChatUnit | null): number | null {
  let n: number;
  if (numStr == null) n = 0.5; // "nửa"
  else {
    // "1.000g" (dấu chấm ngăn nghìn) → 1000
    const s = unit === "g" && /^\d{1,3}(\.\d{3})+$/.test(numStr) ? numStr.replace(/\./g, "") : numStr;
    n = toNumber(s);
  }
  if (!Number.isFinite(n)) return null;
  if (ruoiBefore || ruoiAfter) n += 0.5;
  return n > 0 ? Math.round(n * 1000) / 1000 : null;
}

/** Tách tin nhắn thành các dòng hàng + ghi chú đơn. */
export function parseChat(text: string): ChatParseResult {
  const lines: ChatLine[] = [];
  const notes: string[] = [];
  const rows = text.replace(/\r/g, "").split(/\n|;/);
  for (const row of rows) {
    let s = row.replace(KEYCAP_RE, " ").replace(EMOJI_RE, " ").trim();
    s = s.replace(BULLET_RE, "").replace(NUMBERING_RE, "").replace(BULLET_RE, "").trim();
    if (!s) continue;
    // ghi chú trong ngoặc → ghi chú dòng
    const notesIn: string[] = [];
    s = s.replace(/[([{]([^)\]}]*)[)\]}]/g, (_, t: string) => { if (t.trim()) notesIn.push(t.trim()); return " "; }).replace(/\s+/g, " ").trim();
    s = s.replace(/[,.!?…\s]+$/u, "").trim();
    if (!s) { if (notesIn.length) notes.push(notesIn.join(" ")); continue; }
    const f = foldAligned(s);
    const hasQtyWord = /\d|\bnua\b|\bruoi\b/.test(f);
    const parsed = parseItem(s, f);
    // câu chào / dặn: có từ khoá đặc trưng và không phải dòng "tên + số + đơn vị" rõ ràng
    if (NOTE_RE.test(f) && !(parsed && parsed.unit != null && parsed.qty != null)) { notes.push(s); continue; }
    if (!hasQtyWord && f.split(" ").length >= 6) { notes.push(s); continue; }
    if (parsed) lines.push({ raw: s, ...parsed, note: notesIn.length ? notesIn.join("; ") : null, status: "parsed" });
    else lines.push({ raw: s, name: s, qty: null, unit: null, note: notesIn.length ? notesIn.join("; ") : null, status: "unparsed" });
  }
  return { lines, orderNote: notes.join("; ") };
}

function parseItem(s: string, f: string): { name: string; qty: number | null; unit: ChatUnit | null } | null {
  // Ưu tiên dạng "Tên : SL đơn vị" khi có dấu phân cách rõ ràng; rồi "SL đơn vị Tên".
  const first = /^\d|^nua\b|^ruoi\b/.test(f);
  if (first) {
    const m = LEAD_RE.exec(f);
    if (m) {
      const unit = m[3] ? UNIT_WORDS[m[3]] : null;
      const rest = m[5].trim();
      // "2 ruột cam" → tên không được bắt đầu bằng chữ số
      if (rest && !/^\d/.test(rest)) {
        const start = f.length - m[5].length; // m[5] là phần cuối chuỗi → cắt theo vị trí gốc
        const name = s.slice(start).trim();
        const q = qtyFrom(m[1], m[2], m[4], unit);
        if (q != null && name) return { name, qty: q, unit };
      }
    }
  }
  const m = TRAIL_RE.exec(f);
  if (m) {
    const unit = m[4] ? UNIT_WORDS[m[4]] : null;
    const name = s.slice(0, m[1].length).trim();
    const q = qtyFrom(m[2], m[3], m[5], unit);
    if (q != null && name && !/^\d+$/.test(name)) return { name, qty: q, unit };
  }
  return null;
}
