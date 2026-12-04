/**
 * Dòng hàng nhập hàng loạt: ghép sản phẩm + quy đổi đơn vị + đơn giá theo bảng giá của khách.
 * CHỈ ĐỌC. Việc tạo đơn đi qua POST /b2b/orders (đúng luồng đơn sỉ hiện có), giá được tính lại ở server khi tạo.
 */
import { AppError } from "../lib/errors";
import { lineAmount } from "../lib/money";
import { resolvePrice } from "./pricing";
import { chatUnitOf, parseChat, UNIT_TEXT, WEIGHT_TO_KG, type ChatLine, type ChatUnit } from "./chat-parse";
import { matchNames, type MatchCandidate, type MatchStatus, type MatchVia } from "./name-match";

import { IN_J, jarr } from "../lib/sql-in";
export interface BulkCustomer { id: number; customer_group_id: number | null }

export async function loadBulkCustomer(db: D1Database, customerId: number): Promise<BulkCustomer> {
  const cu = await db.prepare(`SELECT id, type, active, customer_group_id FROM customers WHERE id = ? AND merged_into IS NULL`).bind(customerId).first<any>();
  if (!cu || !cu.active) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng đang hoạt động");
  return { id: cu.id, customer_group_id: cu.customer_group_id };
}

export interface ProductInfo { id: number; name: string; baseUnit: string; units: { unit: string; factorMilli: number }[] }

export async function loadProducts(db: D1Database, ids: number[]): Promise<Map<number, ProductInfo>> {
  const m = new Map<number, ProductInfo>();
  if (!ids.length) return m;
  for (const p of (await db.prepare(`SELECT id, name, base_unit FROM products WHERE id ${IN_J}`).bind(jarr(ids)).all<any>()).results)
    m.set(p.id, { id: p.id, name: p.name, baseUnit: p.base_unit, units: [] });
  for (const u of (await db.prepare(`SELECT product_id, unit, factor_milli FROM product_units WHERE product_id ${IN_J}`).bind(jarr(ids)).all<any>()).results)
    m.get(u.product_id)?.units.push({ unit: u.unit, factorMilli: u.factor_milli });
  return m;
}

export type Converted =
  | { ok: true; unit: string; qty: number }
  | { ok: false; unitText: string; hint: string };

/** Quy đổi (số lượng, đơn vị khách viết) sang đơn vị có trong product_units của sản phẩm. */
export function convertQty(qty: number, unit: ChatUnit | null, p: ProductInfo, prefUnit?: string | null): Converted {
  const names = [...new Set([p.baseUnit, ...p.units.map((u) => u.unit)])];
  const find = (cu: ChatUnit) => names.find((n) => chatUnitOf(n) === cu);
  if (!unit) {
    const u = prefUnit && names.includes(prefUnit) ? prefUnit : p.baseUnit;
    return { ok: true, unit: u, qty };
  }
  const miss = (cu: ChatUnit, extra = ""): Converted => ({
    ok: false, unitText: UNIT_TEXT[cu],
    hint: `Thêm đơn vị “${UNIT_TEXT[cu]}” cho ${p.name}${extra}`,
  });
  if (unit in WEIGHT_TO_KG) {
    const kg = find("kg");
    if (!kg) return miss("kg", " (sản phẩm này không bán theo kg)");
    return { ok: true, unit: kg, qty: Math.round(qty * WEIGHT_TO_KG[unit] * 1000) / 1000 };
  }
  if (unit === "chuc") {
    const direct = find("chuc");
    if (direct) return { ok: true, unit: direct, qty };
    const each = find("qua") ?? find("cai");
    if (each) return { ok: true, unit: each, qty: qty * 10 };
    return miss("qua", " (1 chục = 10 quả)");
  }
  const direct = find(unit) ?? (unit === "qua" ? find("cai") : unit === "cai" ? find("qua") : undefined);
  if (direct) return { ok: true, unit: direct, qty };
  return miss(unit, ` (nhập 1 ${UNIT_TEXT[unit]} = ? ${p.baseUnit === "kg" ? "kg" : p.baseUnit})`);
}

export interface BulkLine {
  raw: string;
  name: string;
  /** Số lượng và đơn vị khách viết. */
  qtyInput: number | null;
  unitInput: ChatUnit | null;
  unitInputText: string | null;
  note: string | null;
  status: MatchStatus | "unparsed";
  via?: MatchVia;
  reason?: string;
  productId?: number;
  productName?: string;
  candidates: MatchCandidate[];
  /** Đơn vị và số lượng đã quy đổi theo sản phẩm (gửi thẳng vào POST /b2b/orders). */
  unit?: string;
  qty?: number;
  qtyMilli?: number;
  baseUnit?: string;
  unitPrice?: number;
  lineTotal?: number;
  /** Việc còn lại trên dòng dù đã chọn được sản phẩm. */
  issue?: "unit" | "no_price";
  issueText?: string;
}

/** Gắn sản phẩm đã chọn vào dòng: quy đổi đơn vị + đơn giá. */
export async function fillProduct(
  db: D1Database, customer: BulkCustomer | null, line: BulkLine, p: ProductInfo, prefUnit?: string | null,
): Promise<BulkLine> {
  const out: BulkLine = { ...line, productId: p.id, productName: p.name, baseUnit: p.baseUnit };
  delete out.issue; delete out.issueText;
  if (line.qtyInput == null) return out;
  const conv = convertQty(line.qtyInput, line.unitInput, p, prefUnit);
  if (!conv.ok) { out.issue = "unit"; out.issueText = conv.hint; return out; }
  const factor = conv.unit === p.baseUnit ? 1000 : p.units.find((u) => u.unit === conv.unit)?.factorMilli ?? 1000;
  out.unit = conv.unit;
  out.qty = conv.qty;
  out.qtyMilli = Math.round(conv.qty * factor);
  if (customer) {
    try {
      const r = await resolvePrice(db, p.id, { channel: "b2b", customerGroupId: customer.customer_group_id, customerId: customer.id });
      out.unitPrice = r.unitPrice;
      out.lineTotal = lineAmount(r.unitPrice, out.qtyMilli);
    } catch (e) {
      if (e instanceof AppError && e.code === "no_price") { out.issue = "no_price"; out.issueText = "Chưa có giá sỉ cho mặt hàng này"; }
      else throw e;
    }
  }
  return out;
}

const baseLine = (l: ChatLine): BulkLine => ({
  raw: l.raw, name: l.name, qtyInput: l.qty, unitInput: l.unit, unitInputText: l.unit ? UNIT_TEXT[l.unit] : null,
  note: l.note, status: l.status === "parsed" ? "missing" : "unparsed", candidates: [],
});

/** Đọc tin nhắn → các dòng đã khớp, quy đổi, định giá. Chỉ đọc. */
export async function parseChatLines(db: D1Database, customer: BulkCustomer | null, text: string): Promise<{ lines: BulkLine[]; orderNote: string }> {
  const parsed = parseChat(text);
  const toMatch = parsed.lines.filter((l) => l.status === "parsed");
  const matches = await matchNames(db, customer?.id ?? null, toMatch.map((l) => l.name));
  const products = await loadProducts(db, [...new Set(matches.flatMap((m) => (m.productId ? [m.productId] : [])))]);
  const out: BulkLine[] = [];
  let mi = 0;
  for (const l of parsed.lines) {
    const base = baseLine(l);
    if (l.status !== "parsed") { out.push(base); continue; }
    const m = matches[mi++];
    const line: BulkLine = { ...base, status: m.status, via: m.via, reason: m.reason, candidates: m.candidates };
    if (m.productId && products.has(m.productId)) out.push(await fillProduct(db, customer, line, products.get(m.productId)!, m.unit));
    else out.push(line);
  }
  return { lines: out, orderNote: parsed.orderNote };
}

/** Dòng nhân viên vừa chọn/tạo sản phẩm: quy đổi + giá lại cho sản phẩm đó. */
export async function resolveChosen(
  db: D1Database, customer: BulkCustomer, productId: number, qty: number | null, unit: ChatUnit | null,
): Promise<BulkLine | null> {
  const p = (await loadProducts(db, [productId])).get(productId);
  if (!p) return null;
  const active = await db.prepare(`SELECT 1 AS x FROM products WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(productId).first();
  if (!active) return null;
  const line: BulkLine = {
    raw: "", name: "", qtyInput: qty, unitInput: unit, unitInputText: unit ? UNIT_TEXT[unit] : null, note: null, status: "ok", candidates: [],
  };
  return fillProduct(db, customer, line, p);
}
