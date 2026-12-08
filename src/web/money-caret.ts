/** Định dạng lại chuỗi ô nhập tiền khi đang gõ và giữ vị trí con trỏ (không phụ thuộc React). */
export type ReformatOpts = { allowNegative?: boolean; maxDigits?: number };
const withCommas = (d: string) => d.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * raw = chuỗi người dùng vừa gõ (có thể lẫn chữ, dấu phẩy cũ); caret = vị trí con trỏ trong raw.
 * Trả về chuỗi đã chia nhóm bằng dấu phẩy và vị trí con trỏ mới (sau đúng số chữ số đã đứng trước con trỏ).
 */
export function reformat(raw: string, caret: number, opts: ReformatOpts = {}): { text: string; caret: number; digits: string; negative: boolean } {
  const maxDigits = opts.maxDigits ?? 12;
  const c = Math.max(0, Math.min(caret, raw.length));
  const negative = !!opts.allowNegative && /^\s*-/.test(raw);
  let before = (raw.slice(0, c).match(/\d/g) ?? []).length;
  let digits = (raw.match(/\d/g) ?? []).join("");
  if (digits.length > maxDigits) digits = digits.slice(0, maxDigits);
  before = Math.min(before, digits.length);
  const stripped = digits.length - digits.replace(/^0+/, "").length;
  digits = digits.replace(/^0+/, "");
  before = Math.max(0, before - stripped);
  const sign = negative ? "-" : "";
  const body = withCommas(digits);
  let pos = 0;
  if (before > 0) {
    let seen = 0;
    for (pos = 0; pos < body.length; pos++) {
      if (body[pos] !== ",") { seen++; if (seen === before) { pos++; break; } }
    }
  }
  return { text: sign + body, caret: sign.length + pos, digits, negative };
}

/** Số → chữ cho ô tiền: null/undefined/0 → "" (trừ khi `keepZero`). */
export function moneyText(n: number | null | undefined, keepZero = false): string {
  if (n == null || Number.isNaN(n)) return "";
  if (!n && !keepZero) return "";
  const neg = n < 0 ? "-" : "";
  return neg + withCommas(String(Math.abs(Math.round(n))));
}
