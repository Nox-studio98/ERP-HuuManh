/**
 * Bộ khớp tên hàng (nhập đơn hàng loạt): từ tên khách gọi → sản phẩm.
 * Dùng chung cho tin nhắn chat, bảng Excel nhiều chi nhánh và (sau này) ảnh bảng.
 *
 * Thứ tự (docs/ZALO-ORDER.md 3.4):
 *   1. tên riêng theo khách (customer_product_aliases)
 *   2. tên gọi chung (product_aliases — "từ điển")
 *   3. quy tắc tự hiểu: bỏ dấu + hoa thường, bỏ từ chung ở đầu, đảo thứ tự từ (bật/tắt được)
 *   4. so gần đúng: chứa từ, tiền tố, sai chính tả nhẹ (Levenshtein ≤ 2, tên ≥ 4 ký tự) — KHÔNG BAO GIỜ tự `ok`
 * Chỉ xét sản phẩm đang hoạt động và chưa bị gộp mã (merged_into IS NULL).
 */

export type MatchStatus = "ok" | "guess" | "choose" | "missing";
export type MatchVia = "customer_alias" | "alias" | "rule" | "fuzzy";

export interface MatchCandidate {
  productId: number;
  name: string;
  /** Độ giống 0–100. */
  score: number;
}

export interface NameMatch {
  input: string;
  status: MatchStatus;
  productId?: number;
  productName?: string;
  via?: MatchVia;
  candidates: MatchCandidate[];
  /** Lý do khớp bằng tiếng Việt (hiện ở "Thử nhận dạng"). */
  reason?: string;
  /** Đơn vị khách hay dùng với tên riêng này (nếu có). */
  unit?: string | null;
}

export interface MatchRules {
  /** Không phân biệt dấu, hoa/thường. */
  accent: boolean;
  /** Đảo thứ tự từ. */
  reorder: boolean;
  /** Bỏ từ chung ở đầu (rau, quả, trái, củ). */
  generic: boolean;
  /** Sai chính tả nhẹ. */
  typo: boolean;
}

export const DEFAULT_RULES: MatchRules = { accent: true, reorder: true, generic: true, typo: true };

export async function loadRules(db: D1Database): Promise<MatchRules> {
  const { results } = await db.prepare(`SELECT key, value FROM settings WHERE key LIKE 'bulk.rule_%'`).all<{ key: string; value: string }>();
  const m = new Map(results.map((r) => [r.key, r.value]));
  const on = (k: string) => (m.has(k) ? m.get(k) !== "0" : true);
  return { accent: on("bulk.rule_accent"), reorder: on("bulk.rule_reorder"), generic: on("bulk.rule_generic"), typo: on("bulk.rule_typo") };
}

// ---------------------------------------------------------------- chuẩn hoá chuỗi

/** Bỏ dấu tiếng Việt, đ → d, chữ thường. */
export const foldVi = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();

/** Dạng chuẩn hoá để lưu/tra: bỏ dấu, chữ thường, ký tự lạ → khoảng trắng, gộp khoảng trắng. */
export const normName = (s: string) => foldVi(s).replace(/[^a-z0-9]+/g, " ").trim();

/** Khi KHÔNG bỏ dấu: chỉ hạ chữ thường, giữ dấu. */
const rawNorm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const GENERIC_WORDS = ["rau", "qua", "trai", "cu"];
const GENERIC_RAW = ["rau", "quả", "trái", "củ"];

const keyOf = (s: string, r: MatchRules) => (r.accent ? normName(s) : rawNorm(s));
const tokens = (k: string) => (k ? k.split(" ") : []);

function stripGeneric(k: string, r: MatchRules) {
  const t = tokens(k);
  const set = r.accent ? GENERIC_WORDS : GENERIC_RAW;
  while (t.length > 1 && set.includes(t[0])) t.shift();
  return t.join(" ");
}
const sortKey = (k: string) => tokens(k).sort().join(" ");

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// ---------------------------------------------------------------- nạp danh mục

interface Product { id: number; name: string }
interface Alias { productId: number; alias: string }
interface CustAlias { productId: number; alias: string; unit: string | null }

async function loadCatalog(db: D1Database, customerId: number | null) {
  const products = (await db.prepare(`SELECT id, name FROM products WHERE active = 1 AND merged_into IS NULL`).all<Product>()).results;
  const aliases = (
    await db
      .prepare(`SELECT a.product_id AS productId, a.alias FROM product_aliases a JOIN products p ON p.id = a.product_id WHERE p.active = 1 AND p.merged_into IS NULL`)
      .all<Alias>()
  ).results;
  const custAliases = customerId
    ? (
        await db
          .prepare(
            `SELECT a.product_id AS productId, a.alias, a.unit FROM customer_product_aliases a JOIN products p ON p.id = a.product_id
              WHERE a.customer_id = ? AND p.active = 1 AND p.merged_into IS NULL`,
          )
          .bind(customerId)
          .all<CustAlias>()
      ).results
    : [];
  return { products, aliases, custAliases };
}

// ---------------------------------------------------------------- điểm gần đúng

/** Độ giống 0–100 giữa tên khách gọi (a) và một tên ứng viên (b), đều đã là key. `typoOnly` = điểm đến từ sai chính tả. */
function fuzzyScore(a: string, b: string, r: MatchRules): { score: number; typo: boolean } {
  if (!a || !b) return { score: 0, typo: false };
  const ta = tokens(a), tb = tokens(b);
  let best = 0;
  let typo = false;
  const setB = new Set(tb), setA = new Set(ta);
  if (ta.every((t) => setB.has(t))) best = Math.max(best, 60 + Math.round((35 * ta.length) / tb.length));
  else if (tb.every((t) => setA.has(t)) && tb.length >= 1) best = Math.max(best, 45 + Math.round((25 * tb.length) / ta.length));
  if (a.length >= 3 && b.startsWith(a)) best = Math.max(best, 55 + Math.round((30 * a.length) / b.length));
  if (r.typo && a.length >= 4 && b.length >= 4) {
    const cands = [levenshtein(a, b), r.reorder ? levenshtein(sortKey(a), sortKey(b)) : 99];
    const d = Math.min(...cands);
    if (d <= 2) {
      const s = 90 - 15 * d;
      if (s > best) { best = s; typo = true; }
    }
  }
  return { score: best, typo };
}

// ---------------------------------------------------------------- khớp

export async function matchNames(db: D1Database, customerId: number | null, names: string[], rulesOverride?: MatchRules): Promise<NameMatch[]> {
  const rules = rulesOverride ?? (await loadRules(db));
  const cat = await loadCatalog(db, customerId);
  const nameOf = new Map(cat.products.map((p) => [p.id, p.name]));
  return names.map((input) => matchOne(input, cat, nameOf, rules));
}

function cand(productId: number, nameOf: Map<number, string>, score: number): MatchCandidate {
  return { productId, name: nameOf.get(productId) ?? String(productId), score };
}

function matchOne(
  input: string,
  cat: { products: Product[]; aliases: Alias[]; custAliases: CustAlias[] },
  nameOf: Map<number, string>,
  rules: MatchRules,
): NameMatch {
  const k = keyOf(input, rules);
  const out = (m: Omit<NameMatch, "input" | "candidates"> & { candidates?: MatchCandidate[] }): NameMatch => ({ input, candidates: [], ...m });
  if (!k) return out({ status: "missing", reason: "Tên trống" });

  // 1. tên riêng theo khách
  const ca = cat.custAliases.filter((a) => keyOf(a.alias, rules) === k);
  if (ca.length) {
    const pid = ca[0].productId;
    return out({
      status: "ok", via: "customer_alias", productId: pid, productName: nameOf.get(pid), unit: ca[0].unit,
      candidates: [cand(pid, nameOf, 100)], reason: `Tên riêng của khách: “${ca[0].alias}”`,
    });
  }

  // 2. tên gọi chung (từ điển)
  const al = cat.aliases.filter((a) => keyOf(a.alias, rules) === k);
  if (al.length) {
    const ids = [...new Set(al.map((a) => a.productId))];
    if (ids.length === 1)
      return out({ status: "ok", via: "alias", productId: ids[0], productName: nameOf.get(ids[0]), candidates: [cand(ids[0], nameOf, 100)], reason: `Khớp tên gọi “${al[0].alias}” trong từ điển` });
    return out({ status: "choose", via: "alias", candidates: ids.slice(0, 3).map((id) => cand(id, nameOf, 100)), reason: `Tên “${input}” có trong từ điển của ${ids.length} sản phẩm` });
  }

  // 3. quy tắc tự hiểu — so với tên sản phẩm và tên gọi chung
  const texts: { productId: number; text: string; isName: boolean }[] = [
    ...cat.products.map((p) => ({ productId: p.id, text: p.name, isName: true })),
    ...cat.aliases.map((a) => ({ productId: a.productId, text: a.alias, isName: false })),
  ];
  const kStrip = rules.generic ? stripGeneric(k, rules) : k;
  const kSort = rules.reorder ? sortKey(kStrip) : kStrip;
  const tiers: { label: (t: string) => string; test: (tk: string) => boolean; on: boolean; nameOnly: boolean }[] = [
    { label: () => "Trùng tên sản phẩm", test: (tk) => tk === k, on: true, nameOnly: true },
    { label: (t) => `Bỏ từ chung ở đầu: “${input}” = “${t}”`, test: (tk) => stripGeneric(tk, rules) === kStrip, on: rules.generic, nameOnly: false },
    { label: (t) => `Đảo thứ tự từ → “${input}” = “${t}”`, test: (tk) => sortKey(tk) === sortKey(k) || sortKey(rules.generic ? stripGeneric(tk, rules) : tk) === kSort, on: rules.reorder, nameOnly: false },
  ];
  // Cũng cho phép tên khách khớp sau khi bỏ từ chung/đảo ở phía ứng viên (vd "rau muống" ↔ "muống"): test dùng stripGeneric ở cả hai phía.
  for (const t of tiers) {
    if (!t.on) continue;
    const hit = texts.filter((x) => (!t.nameOnly || x.isName) && t.test(keyOf(x.text, rules)));
    if (!hit.length) continue;
    const ids = [...new Set(hit.map((x) => x.productId))];
    const first = hit[0];
    const reason = t.label(first.text);
    if (ids.length === 1) return out({ status: "ok", via: "rule", productId: ids[0], productName: nameOf.get(ids[0]), candidates: [cand(ids[0], nameOf, 100)], reason });
    return out({ status: "choose", via: "rule", candidates: ids.slice(0, 3).map((id) => cand(id, nameOf, 95)), reason: `${reason} — nhiều sản phẩm trùng` });
  }

  // 4. so gần đúng — không bao giờ tự "ok"
  const best = new Map<number, { score: number; typo: boolean; text: string }>();
  for (const x of texts) {
    const tk = rules.generic ? stripGeneric(keyOf(x.text, rules), rules) : keyOf(x.text, rules);
    const fs = fuzzyScore(kStrip, tk, rules);
    if (fs.score < 50) continue;
    const cur = best.get(x.productId);
    if (!cur || fs.score > cur.score) best.set(x.productId, { ...fs, text: x.text });
  }
  const ranked = [...best.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.score - a.score || (nameOf.get(a.id) ?? "").localeCompare(nameOf.get(b.id) ?? "", "vi"));
  if (!ranked.length) return out({ status: "missing", reason: "Không thấy sản phẩm nào gần giống" });
  const top = ranked[0];
  const second = ranked[1];
  const candidates = ranked.slice(0, 3).map((r) => cand(r.id, nameOf, r.score));
  const clear = top.score >= 70 && (!second || top.score - second.score >= 15);
  if (clear)
    return out({
      status: "guess", via: "fuzzy", productId: top.id, productName: nameOf.get(top.id), candidates,
      reason: top.typo ? `Đoán: sai chính tả nhẹ so với “${top.text}” — nhân viên xem lại` : `Đoán: gần giống “${top.text}” (${top.score}%) — nhân viên xem lại`,
    });
  return out({ status: "choose", via: "fuzzy", candidates, reason: `Có ${ranked.length} sản phẩm gần giống — chọn một` });
}
