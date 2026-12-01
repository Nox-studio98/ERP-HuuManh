/**
 * Bộ định dạng ICU rút gọn thay `intl-messageformat` (~12 kB gzip) trong bản build website.
 * Hỗ trợ đủ cho nhãn của Astryx: {x}, {x, number}, {x, plural, one{..} other{..}} (có `#`), {x, select, ..}.
 * Kiểu khác ({x, date}…) in giá trị thô. Chỉ nhận giá trị chuỗi/số.
 */
type Vals = Record<string, unknown>;

function splitArg(src: string, i: number): [string, number] {
  // src[i] === "{"; trả về nội dung trong cặp ngoặc tương ứng và vị trí sau "}".
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return [src.slice(i + 1, j), j + 1];
  }
  return [src.slice(i + 1), src.length];
}

function format(src: string, v: Vals, locale: string, hash?: string): string {
  let out = "";
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === "'" && src[i + 1] === "{") { // thoát bằng dấu nháy đơn
      const e = src.indexOf("'", i + 2); const end = e < 0 ? src.length : e;
      out += src.slice(i + 1, end); i = end + 1;
    } else if (c === "{") {
      const [body, next] = splitArg(src, i);
      out += arg(body, v, locale); i = next;
    } else if (c === "#" && hash !== undefined) { out += hash; i++; }
    else { out += c; i++; }
  }
  return out;
}

function arg(body: string, v: Vals, locale: string): string {
  const a = body.indexOf(",");
  const name = (a < 0 ? body : body.slice(0, a)).trim();
  const val = v[name];
  if (a < 0) return val == null ? "" : String(val);
  const rest = body.slice(a + 1);
  const b = rest.indexOf(",");
  const type = (b < 0 ? rest : rest.slice(0, b)).trim();
  const opts = b < 0 ? "" : rest.slice(b + 1);
  if (type === "number") return typeof val === "number" ? new Intl.NumberFormat(locale).format(val) : String(val ?? "");
  if (type !== "plural" && type !== "select" && type !== "selectordinal") return String(val ?? "");
  const cases: Record<string, string> = {};
  for (let i = 0; i < opts.length; ) {
    while (i < opts.length && /[\s]/.test(opts[i])) i++;
    const k0 = i;
    while (i < opts.length && !/[\s{]/.test(opts[i])) i++;
    const key = opts.slice(k0, i);
    while (i < opts.length && /\s/.test(opts[i])) i++;
    if (!key || opts[i] !== "{") break;
    const [inner, next] = splitArg(opts, i);
    cases[key] = inner; i = next;
  }
  if (type === "select") return format(cases[String(val)] ?? cases.other ?? "", v, locale);
  const n = Number(val);
  let cat = "other";
  try { cat = new Intl.PluralRules(locale, type === "selectordinal" ? { type: "ordinal" } : undefined).select(n); } catch { /* giữ other */ }
  const chosen = cases[`=${n}`] ?? cases[cat] ?? cases.other ?? "";
  return format(chosen, v, locale, new Intl.NumberFormat(locale).format(n));
}

export default class MiniMessageFormat {
  constructor(private msg: string, private locale: string = "vi") {}
  format(values?: Vals): string { return format(this.msg, values ?? {}, this.locale); }
}
