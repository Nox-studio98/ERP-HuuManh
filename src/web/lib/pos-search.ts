/**
 * Bộ máy tìm kiếm sản phẩm siêu tốc trong bộ nhớ cho màn Bán hàng (POS).
 * - Hash Map O(1): tra cứu tức thì theo id, mã vạch (chính + đơn vị quy đổi) và SKU.
 * - Prefix Trie O(L): autocomplete tức thì theo tiền tố từ, mã và viết tắt chữ cái đầu ("cc" -> "Cà Chua", "bct" -> "Bắp Cải Tím").
 * - Chuẩn hoá tiếng Việt không dấu dùng chung `foldText` với Backend.
 * - Cache Map O(1) cho các truy vấn lặp lại (ví dụ khi bấm Backspace).
 * - Phân tích cú pháp gõ nhanh số lượng ("ca chua 5", "cc 2.5", "ca rot x3") nhưng KHÔNG tách nhầm tên hàng có số ("Bơ 034").
 */
import { foldText, foldVi } from "../../worker/lib/fold";

export type SearchableUnit = {
  unit: string;
  factorMilli: number;
  barcode?: string | null;
};

export type SearchableProduct = {
  id: number;
  sku: string;
  name: string;
  barcode?: string | null;
  groupId?: number | null;
  units?: SearchableUnit[];
};

export type ExactCodeMatch<T extends SearchableProduct> = {
  product: T;
  unit?: string;
};

export type PosSearchResult<T extends SearchableProduct> = {
  items: T[];
  /** Từ khoá thực tế dùng để lọc và tô đậm (đã tách bỏ phần số lượng gõ nhanh nếu có). */
  query: string;
  /** Số lượng gõ nhanh nếu phát hiện được (vd "ca chua 5" -> 5, "cc 2.5" -> 2.5). */
  qty?: number;
  /** Khớp chính xác O(1) theo mã vạch (chính hoặc đơn vị phụ) hoặc SKU. */
  exact: ExactCodeMatch<T> | null;
};

export type PosSearchOptions = {
  groupIdSet?: Set<number>;
  limit?: number;
};

export type HighlightPart = { text: string; hit: boolean };

interface TrieNode {
  children: Map<string, TrieNode>;
  ids: Set<number>;
}

interface IndexedEntry<T extends SearchableProduct> {
  product: T;
  nameFold: string;
  nameWords: string[];
  skuFold: string;
  initials: string;
  barcodes: string[];
}

const MAX_TOKEN_LEN = 24;
const MAX_CACHE_ENTRIES = 128;

/** Chữ cái đầu của từng từ đã bỏ dấu: "ca chua bi" -> "ccb", "bap cai tim" -> "bct". */
export function initialsOf(foldedName: string): string {
  if (!foldedName) return "";
  let out = "";
  for (const w of foldedName.split(/[^a-z0-9]+/)) {
    if (w) out += w[0];
  }
  return out;
}

function makeNode(): TrieNode {
  return { children: new Map(), ids: new Set() };
}

function matchesWordPrefixesInOrder(words: string[], tokens: string[]): boolean {
  let wi = 0;
  for (const tok of tokens) {
    let found = false;
    while (wi < words.length) {
      if (words[wi++].startsWith(tok)) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

function scoreEntry<T extends SearchableProduct>(
  e: IndexedEntry<T>,
  qFold: string,
  tokens: string[],
  rawLower: string,
): number {
  if (e.nameFold === qFold || e.skuFold === qFold || (rawLower.length > 0 && e.barcodes.includes(rawLower))) return 0;
  if (e.nameFold.startsWith(qFold)) return 1;
  if ((" " + e.nameFold).includes(" " + qFold)) return 2;
  if (e.initials && e.initials === qFold) return 3;
  if (tokens.length > 1 && matchesWordPrefixesInOrder(e.nameWords, tokens)) return 4;
  if (e.initials && qFold.length >= 2 && e.initials.startsWith(qFold)) return 4;
  if (e.nameFold.includes(qFold)) return 5;
  if (tokens.length > 1 && tokens.every((t) => e.nameFold.includes(t))) return 5;
  if (e.skuFold.startsWith(qFold)) return 6;
  return 7;
}

const EXPLICIT_QTY_RE = /^(.+?)\s*[x×*]\s*(\d+(?:[.,]\d{1,3})?)$/i;
const TRAILING_QTY_RE = /^(.+?)\s+(\d+(?:[.,]\d{1,3})?)$/;

function parsePositiveQty(numStr: string, max: number): number | null {
  const n = Number(numStr.replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > max) return null;
  const rounded = Math.round(n * 1000) / 1000;
  return rounded > 0 ? rounded : null;
}

export class PosSearchIndex<T extends SearchableProduct> {
  private readonly entries: IndexedEntry<T>[] = [];
  private readonly byId = new Map<number, IndexedEntry<T>>();
  private readonly bySku = new Map<string, T>();
  private readonly byBarcode = new Map<string, ExactCodeMatch<T>>();
  private readonly root: TrieNode = makeNode();
  private readonly cache = new Map<string, PosSearchResult<T>>();

  constructor(products: readonly T[]) {
    for (const p of products) {
      const nameFold = foldText(p.name);
      const skuFold = foldText(p.sku);
      const nameWords = nameFold ? nameFold.split(/[^a-z0-9]+/).filter(Boolean) : [];
      const skuWords = skuFold ? skuFold.split(/[^a-z0-9]+/).filter(Boolean) : [];
      const initials = initialsOf(nameFold);
      const barcodes: string[] = [];

      const bc = p.barcode?.trim().toLowerCase();
      if (bc) {
        barcodes.push(bc);
        if (!this.byBarcode.has(bc)) this.byBarcode.set(bc, { product: p });
      }
      if (Array.isArray(p.units)) {
        for (const u of p.units) {
          const ubc = u.barcode?.trim().toLowerCase();
          if (ubc) {
            barcodes.push(ubc);
            if (!this.byBarcode.has(ubc)) this.byBarcode.set(ubc, { product: p, unit: u.unit });
          }
        }
      }
      if (skuFold && !this.bySku.has(skuFold)) this.bySku.set(skuFold, p);

      const entry: IndexedEntry<T> = { product: p, nameFold, nameWords, skuFold, initials, barcodes };
      this.entries.push(entry);
      this.byId.set(p.id, entry);

      // Chèn vào Prefix Trie: từng từ tên hàng, từng phần SKU, SKU đầy đủ, viết tắt tên hàng và mã vạch
      const seen = new Set<string>();
      const addTok = (tok: string) => {
        if (!tok || seen.has(tok)) return;
        seen.add(tok);
        this.insertTrie(tok, p.id);
      };
      for (const w of nameWords) addTok(w);
      for (const w of skuWords) addTok(w);
      if (skuFold) addTok(skuFold);
      if (initials.length >= 2) addTok(initials);
      for (const b of barcodes) addTok(b);
    }
  }

  get size(): number {
    return this.entries.length;
  }

  /** Tra cứu chính xác O(1) theo mã vạch (chính hoặc đơn vị phụ) hoặc SKU. */
  lookupExact(raw: string, groupIdSet?: Set<number>): ExactCodeMatch<T> | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const rawLower = trimmed.toLowerCase();
    const byBc = this.byBarcode.get(rawLower);
    if (byBc && this.inGroup(byBc.product, groupIdSet)) return byBc;
    const folded = foldText(trimmed);
    const bySku = folded ? this.bySku.get(folded) : undefined;
    if (bySku && this.inGroup(bySku, groupIdSet)) return { product: bySku };
    return null;
  }

  /** Tìm kiếm tức thì (O(1) Hash Map + O(L) Trie + Cache Map + gõ nhanh số lượng). */
  search(raw: string, opts: PosSearchOptions = {}): PosSearchResult<T> {
    const limit = opts.limit ?? 60;
    const groupIdSet = opts.groupIdSet;
    const trimmed = raw.trim();

    if (!trimmed) {
      const items: T[] = [];
      for (const e of this.entries) {
        if (!this.inGroup(e.product, groupIdSet)) continue;
        items.push(e.product);
        if (items.length >= limit) break;
      }
      return { items, query: "", exact: null };
    }

    const groupKey = groupIdSet ? [...groupIdSet].sort((a, b) => a - b).join(",") : "";
    const cacheKey = `${groupKey}\0${limit}\0${trimmed}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const result = this.computeSearch(trimmed, groupIdSet, limit);
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(cacheKey, result);
    return result;
  }

  private computeSearch(trimmed: string, groupIdSet: Set<number> | undefined, limit: number): PosSearchResult<T> {
    // 1. Khớp chính xác O(1) theo barcode / SKU trước
    const exact = this.lookupExact(trimmed, groupIdSet);
    if (exact) {
      const items = this.findRanked(trimmed, groupIdSet, limit);
      if (!items.some((x) => x.id === exact.product.id)) items.unshift(exact.product);
      else if (items[0]?.id !== exact.product.id) {
        const rest = items.filter((x) => x.id !== exact.product.id);
        rest.unshift(exact.product);
        return { items: rest.slice(0, limit), query: trimmed, exact };
      }
      return { items: items.slice(0, limit), query: trimmed, exact };
    }

    // 2. Tìm trực tiếp theo toàn bộ chuỗi (ưu tiên bảo vệ tên hàng có số/ký hiệu như "Bơ 034", "Bia 333", "Khay X10")
    const directItems = this.findRanked(trimmed, groupIdSet, limit);
    if (directItems.length > 0) {
      return { items: directItems, query: trimmed, exact: null };
    }

    // 3. Cú pháp gõ nhanh số lượng có dấu nhân tường minh: "ca chua x5", "cc *2.5", "bo 034 x 2"
    const mExp = EXPLICIT_QTY_RE.exec(trimmed);
    if (mExp) {
      const qty = parsePositiveQty(mExp[2], 99999);
      const head = mExp[1].trim();
      if (qty != null && head) {
        const headExact = this.lookupExact(head, groupIdSet);
        const headItems = this.findRanked(head, groupIdSet, limit);
        if (headExact || headItems.length > 0) {
          if (headExact && headItems[0]?.id !== headExact.product.id) {
            const merged = [headExact.product, ...headItems.filter((x) => x.id !== headExact.product.id)].slice(0, limit);
            return { items: merged, query: head, qty, exact: headExact };
          }
          return { items: headItems, query: head, qty, exact: headExact };
        }
      }
    }

    // 4. Cú pháp gõ nhanh số lượng dạng khoảng trắng + số ở cuối: "ca chua 5", "cc 2.5", "bo 034 2"
    // Chặn số có 0 đứng đầu như "034", "01" (trừ "0.5", "0,5") để không hiểu nhầm mã số sản phẩm
    const mTrail = TRAILING_QTY_RE.exec(trimmed);
    if (mTrail && !/^0\d/.test(mTrail[2])) {
      const qty = parsePositiveQty(mTrail[2], 9999);
      const head = mTrail[1].trim();
      if (qty != null && head) {
        const headExact = this.lookupExact(head, groupIdSet);
        const headItems = this.findRanked(head, groupIdSet, limit);
        if (headExact || headItems.length > 0) {
          if (headExact && headItems[0]?.id !== headExact.product.id) {
            const merged = [headExact.product, ...headItems.filter((x) => x.id !== headExact.product.id)].slice(0, limit);
            return { items: merged, query: head, qty, exact: headExact };
          }
          return { items: headItems, query: head, qty, exact: headExact };
        }
      }
    }

    return { items: [], query: trimmed, exact: null };
  }

  private findRanked(query: string, groupIdSet: Set<number> | undefined, limit: number): T[] {
    const qFold = foldText(query);
    if (!qFold) return [];
    const rawLower = query.trim().toLowerCase();
    const tokens = qFold.split(/[^a-z0-9]+/).filter(Boolean);
    if (!tokens.length) return [];

    const candidateIds = new Set<number>();

    // Bước A: Prefix Trie O(L) + giao tập Set nhỏ nhất trước
    const sets: Set<number>[] = [];
    let trieAllHit = true;
    for (const tok of tokens) {
      const s = this.lookupPrefix(tok);
      if (!s || s.size === 0) {
        trieAllHit = false;
        break;
      }
      sets.push(s);
    }
    if (trieAllHit && sets.length > 0) {
      sets.sort((a, b) => a.size - b.size);
      const [smallest, ...rest] = sets;
      for (const id of smallest) {
        let ok = true;
        for (const other of rest) {
          if (!other.has(id)) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const e = this.byId.get(id);
        if (e && this.inGroup(e.product, groupIdSet)) candidateIds.add(id);
      }
    }

    // Bước B: Bổ sung khớp giữa từ (vd "cải" trong "Bắpcải" hoặc đoạn giữa SKU/mã vạch) khi tập Trie ít hơn limit
    if (candidateIds.size < limit) {
      for (const e of this.entries) {
        if (candidateIds.has(e.product.id) || !this.inGroup(e.product, groupIdSet)) continue;
        if (this.matchesSubstring(e, qFold, tokens, rawLower)) {
          candidateIds.add(e.product.id);
        }
      }
    }

    if (candidateIds.size === 0) return [];

    // Bước C: Xếp hạng rõ ràng (trùng hẳn -> bắt đầu bằng -> đầu từ -> viết tắt -> chứa -> ngắn hơn -> ABC -> id)
    const scored: { entry: IndexedEntry<T>; score: number }[] = [];
    for (const id of candidateIds) {
      const entry = this.byId.get(id)!;
      scored.push({ entry, score: scoreEntry(entry, qFold, tokens, rawLower) });
    }
    scored.sort(
      (a, b) =>
        a.score - b.score ||
        a.entry.nameFold.length - b.entry.nameFold.length ||
        a.entry.nameFold.localeCompare(b.entry.nameFold, "vi") ||
        a.entry.product.id - b.entry.product.id,
    );
    return scored.slice(0, limit).map((x) => x.entry.product);
  }

  private matchesSubstring(e: IndexedEntry<T>, qFold: string, tokens: string[], rawLower: string): boolean {
    if (e.nameFold.includes(qFold) || e.skuFold.includes(qFold)) return true;
    if (e.barcodes.some((b) => b.includes(rawLower))) return true;
    if (tokens.length === 1 && e.initials && e.initials.startsWith(tokens[0])) return true;
    if (tokens.length > 1) {
      return tokens.every((t) => e.nameFold.includes(t) || e.skuFold.includes(t));
    }
    return false;
  }

  private inGroup(p: T, groupIdSet?: Set<number>): boolean {
    if (!groupIdSet) return true;
    return p.groupId != null && groupIdSet.has(p.groupId);
  }

  private insertTrie(token: string, id: number): void {
    let node = this.root;
    const len = Math.min(token.length, MAX_TOKEN_LEN);
    for (let i = 0; i < len; i++) {
      const ch = token[i];
      let next = node.children.get(ch);
      if (!next) {
        next = makeNode();
        node.children.set(ch, next);
      }
      next.ids.add(id);
      node = next;
    }
  }

  private lookupPrefix(prefix: string): Set<number> | null {
    let node = this.root;
    const len = Math.min(prefix.length, MAX_TOKEN_LEN);
    for (let i = 0; i < len; i++) {
      const next = node.children.get(prefix[i]);
      if (!next) return null;
      node = next;
    }
    return node.ids;
  }
}

/**
 * Tách chuỗi gốc thành các đoạn có/không khớp từ khoá để tô đậm `<mark>`, hỗ trợ tiếng Việt không dấu
 * (gõ "ca ch" tô đậm "Cà Ch" trong "Cà Chua Bi"; gõ "cc" tô đậm chữ đầu "C" và "C").
 */
export function highlightRanges(text: string, query: string): HighlightPart[] {
  if (!text) return [];
  const qFold = foldText(query);
  if (!qFold) return [{ text, hit: false }];

  const chars: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const f = foldVi(text.slice(i, i + step));
    if (f.length === 0) {
      if (ends.length) ends[ends.length - 1] = i + step;
    } else {
      for (let j = 0; j < f.length; j++) {
        chars.push(f[j]);
        starts.push(i);
        ends.push(i + step);
      }
    }
    i += step;
  }

  const folded = chars.join("");
  const marks = new Uint8Array(text.length);
  const markFoldRange = (from: number, len: number) => {
    for (let k = from; k < from + len && k < starts.length; k++) {
      for (let p = starts[k]; p < ends[k]; p++) marks[p] = 1;
    }
  };

  // 1. Ưu tiên khớp cả cụm từ khoá liên tiếp
  const fullIdx = folded.indexOf(qFold);
  if (fullIdx >= 0) {
    markFoldRange(fullIdx, qFold.length);
  } else {
    // 2. Khớp từng token (ưu tiên đầu từ trước rồi mới giữa từ)
    const tokens = qFold.split(/[^a-z0-9]+/).filter(Boolean);
    let anyHit = false;
    for (const tok of tokens) {
      const m = new RegExp(`(?:^|[^a-z0-9])${tok}`).exec(folded);
      const idx = m ? m.index + (m[0].length - tok.length) : folded.indexOf(tok);
      if (idx >= 0) {
        markFoldRange(idx, tok.length);
        anyHit = true;
      }
    }
    // 3. Nếu khớp bằng viết tắt chữ cái đầu (vd "cc" -> "Cà Chua")
    if (!anyHit && tokens.length === 1) {
      const acr = tokens[0];
      const wordStarts: number[] = [];
      for (let i = 0; i < folded.length; i++) {
        const isAlnum = /[a-z0-9]/.test(folded[i]);
        const prevAlnum = i > 0 && /[a-z0-9]/.test(folded[i - 1]);
        if (isAlnum && !prevAlnum) wordStarts.push(i);
      }
      const ini = wordStarts.map((i) => folded[i]).join("");
      if (ini.startsWith(acr)) {
        for (let k = 0; k < acr.length && k < wordStarts.length; k++) {
          markFoldRange(wordStarts[k], 1);
        }
      }
    }
  }

  const out: HighlightPart[] = [];
  for (let i = 0; i < text.length; ) {
    const hit = marks[i] === 1;
    let j = i + 1;
    while (j < text.length && (marks[j] === 1) === hit) j++;
    out.push({ text: text.slice(i, j), hit });
    i = j;
  }
  return out;
}
