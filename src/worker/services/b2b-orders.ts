import type { Context } from "hono";
import type { AppBindings } from "../env";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { lineAmount } from "../lib/money";
import { getSettingInt } from "./settings";
import { vnDate } from "../lib/time";
import { can } from "../lib/rbac";
import { INVOICE_OUTSTANDING_SQL, checkCredit, customerDebtStatus, openB2bExposure } from "./debt";
import { assertStmt } from "./guard";
import { planReservations, releaseOrderStmts, reserveStmts } from "./reservations";
import { allowShortConfirm, closeOrderShortagesStmt, planPartialReservations, shortageUpsertStmts, shortageView } from "./shortages";
import { costMaps } from "./price-data";
import { b2bPricesFor, noPriceError, type CostSuggestion, type ResolvedPrice } from "./pricing";
import { rememberAliasStmts, unmatchedStmts, type AliasToRemember } from "./name-aliases";
import { NUM_LOCALE } from "../lib/num";

import { IN_J, jarr } from "../lib/sql-in";
export type Ctx = Context<AppBindings>;

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isCheckFail = (e: unknown) => /CHECK constraint failed/i.test(String((e as Error)?.message ?? ""));

export interface LineIn {
  productId: number;
  unit: string;
  qty: number;
  unitPrice?: number;
  /** Thuế suất GTGT của dòng (bp): 0/500/800/1000; -1 = không chịu thuế (KCT). Bỏ trống = theo mặt hàng, rồi theo tham số mặc định. */
  vatRateBp?: number | null;
  /** Chiết khấu dòng (bp trên tiền hàng của dòng, 0–10000). Thuế tính sau chiết khấu. */
  discountBp?: number;
  /** Ghi chú theo dòng ("chín vừa"), in lên phiếu soạn. */
  note?: string | null;
}

export interface PricedLine {
  productId: number;
  unit: string;
  qtyMilli: number;
  unitPrice: number;
  lineTotal: number;
  priceListId: number | null;
  /** -1 = KCT. Tiền thuế của dòng = round(lineTotal × bp / 10000), KCT/0% = 0. */
  vatRateBp: number;
  vatAmount: number;
  /** Chiết khấu (VND) đã trừ khỏi lineTotal; lineTotal = tiền hàng − discount. */
  discount: number;
  note: string | null;
  /** Giá sửa tay (khác bảng giá / giá gợi ý): giá cũ (null = chưa có), có dưới vốn / biên lãi tối thiểu không — để ghi nhật ký. */
  override?: { oldPrice: number | null; belowMargin: boolean };
}

/** Một dòng nhật ký cho mọi giá sửa tay của đơn (giá cũ → giá mới, mặt hàng; người sửa ghi ở audit_log.user_id). */
export function priceOverrideAudit(c: Ctx, orderCode: string, items: PricedLine[]): D1PreparedStatement[] {
  const ls = items.filter((i) => i.override).map((i) => ({ productId: i.productId, unit: i.unit, oldPrice: i.override!.oldPrice, newPrice: i.unitPrice, belowMargin: i.override!.belowMargin }));
  return ls.length ? [auditStmt(c, { action: "b2b_order.price_override", entity: "b2b_order", entityId: orderCode, after: { lines: ls } })] : [];
}

/** Thuế suất hợp lệ của dòng đơn sỉ (bp). -1 = Không chịu thuế (KCT). */
/** Thuế suất GTGT theo dòng (bp): -2 = Không kê khai thuế (KKKNT, tiền thuế 0, không vào báo cáo thuế như một thuế suất), -1 = Không chịu thuế (KCT). */
export const VAT_RATES_BP = [-2, -1, 0, 500, 800, 1000] as const;
/** Tiền thuế của một dòng, làm tròn nửa ra xa số 0 (hoá đơn điều chỉnh âm trừ đúng số thuế đã tính lúc bán). */
export const vatAmountOf = (lineTotal: number, bp: number) => (bp > 0 ? Math.sign(lineTotal) * Math.round((Math.abs(lineTotal) * bp) / 10000) : 0);
/** Tiền thuế NẰM TRONG giá đã gồm thuế (bán lẻ): tổng × bp / (10000 + bp). */
export const vatIncludedOf = (grossTotal: number, bp: number) => (bp > 0 ? Math.sign(grossTotal) * Math.round((Math.abs(grossTotal) * bp) / (10000 + bp)) : 0);

/** Tổng đơn: tiền hàng, thuế (cộng theo dòng đã làm tròn) và tổng thanh toán. */
export function orderTotals(items: { lineTotal: number; vatAmount: number }[]) {
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const vat = items.reduce((s, i) => s + i.vatAmount, 0);
  return { subtotal, vat, total: subtotal + vat };
}

/** Tập id mặt hàng loại Dịch vụ (products.kind='service') trong danh sách: không lô, không giữ tồn, không xuất kho, không cần soạn. */
export async function serviceIdSet(db: D1Database, productIds: number[]): Promise<Set<number>> {
  const ids = [...new Set(productIds)];
  if (!ids.length) return new Set();
  const { results } = await db.prepare(`SELECT id FROM products WHERE kind = 'service' AND id ${IN_J}`).bind(jarr(ids)).all<{ id: number }>();
  return new Set(results.map((r) => r.id));
}

export async function storeIdOf(c: Ctx) {
  const u = c.get("user");
  if (u.storeId) return u.storeId;
  const s = await c.env.DB.prepare(`SELECT id FROM stores WHERE active=1 ORDER BY id LIMIT 1`).first<{ id: number }>();
  return s?.id ?? 1;
}

/** Quy đổi + định giá các dòng đơn sỉ. Có báo giá → giá lấy từ báo giá (dòng ngoài báo giá bị 422). */
export async function priceLines(
  c: Ctx,
  customer: { id: number; customer_group_id: number | null },
  lines: LineIn[],
  quoteLines?: { product_id: number; unit_price: number }[],
  forceListId?: number | null,
  /** Sửa đơn: giá đang lưu của dòng cũ (mặt hàng → giá/đơn vị chính). Gửi lại đúng giá đó không tính là sửa giá mới. */
  keepPrices?: Map<number, number>,
): Promise<PricedLine[]> {
  const db = c.env.DB;
  const role = c.get("user").role;
  const canEdit = can(role, "sales.price_edit");
  const canApprove = can(role, "b2b.approve");
  // Đổi tay bảng giá cho đơn: chỉ chủ (prices.setup)
  if (forceListId && !can(role, "prices.setup")) throw forbidden("price_list_override_forbidden", "Đổi bảng giá của đơn cần quyền chủ cửa hàng");
  const out: PricedLine[] = [];
  const defaultVat = await getSettingInt(db, "product.default_vat_bp", 500);
  // Một lượt cho cả đơn (không truy vấn theo từng dòng): mặt hàng, đơn vị quy đổi, giá bảng (resolvePricesFor) — cùng kết quả với cách cũ.
  const ids = [...new Set(lines.map((l) => l.productId))];
  const { results: prods } = await db
    .prepare(`SELECT id, active, vat_rate_bp, base_unit FROM products WHERE id ${IN_J}`)
    .bind(jarr(ids))
    .all<{ id: number; active: number; vat_rate_bp: number | null; base_unit: string }>();
  const pmap = new Map(prods.map((p) => [p.id, p]));
  const { results: units } = await db
    .prepare(`SELECT product_id, unit, factor_milli FROM product_units WHERE product_id ${IN_J}`)
    .bind(jarr(ids))
    .all<{ product_id: number; unit: string; factor_milli: number }>();
  const umap = new Map(units.map((u) => [`${u.product_id}|${u.unit}`, u.factor_milli]));
  // giá sỉ: bảng giá của khách / nhóm / kênh sỉ → giá gợi ý (lần trước → giá nhập × % lãi) → Giá chung (b2bPricesFor).
  // Gửi đúng giá gợi ý (hoặc không gửi giá) = không phải sửa giá tay.
  const { prices, sugs, general } = quoteLines
    ? { prices: new Map<number, ResolvedPrice>(), sugs: new Map<number, CostSuggestion>(), general: new Map<number, number>() }
    : await b2bPricesFor(db, { productIds: ids, customerGroupId: customer.customer_group_id, customerId: customer.id, priceListId: forceListId });
  // Sửa giá tay (khác bảng giá / khác giá gợi ý): cần sales.price_edit; thấp hơn giá vốn hoặc dưới biên lãi tối thiểu cần thêm b2b.approve
  const isManual = (l: LineIn) => {
    // giá 0 = "chờ giá" (góp ý khách 9/12/2026): chưa biết giá, in phiếu cho sếp ghi tay rồi sửa đơn — không tính là sửa giá,
    // không chặn biên lãi; Tổng quan nhắc "Đơn sỉ chưa có giá" tới khi sửa xong
    if (quoteLines || l.unitPrice == null || l.unitPrice === 0) return false;
    if (keepPrices?.get(l.productId) === l.unitPrice) return false;
    const r = prices.get(l.productId);
    return r ? l.unitPrice !== r.unitPrice : sugs.get(l.productId)?.suggested !== l.unitPrice;
  };
  const manualIds = [...new Set(lines.filter(isManual).map((l) => l.productId))];
  const costs = manualIds.length ? await costMaps(db, manualIds) : null;
  const minMarginBp = manualIds.length ? await getSettingInt(db, "prices.min_margin_bp", 800) : 0;
  for (const l of lines) {
    const p = pmap.get(l.productId);
    if (!p || !p.active) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại hoặc đã ngừng bán", { productId: l.productId });
    // như unitFactor(): đơn vị quy đổi trước, rồi đơn vị chính = 1000
    const factor = umap.get(`${l.productId}|${l.unit}`) ?? (p.base_unit === l.unit ? 1000 : null);
    if (factor == null) throw new AppError(422, "unknown_unit", `Đơn vị "${l.unit}" không có trong danh mục của mặt hàng`);
    const qtyMilli = Math.round(l.qty * factor);
    if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng phải lớn hơn 0");
    let unitPrice: number;
    let priceListId: number | null = null;
    let override: PricedLine["override"];
    if (quoteLines) {
      const ql = quoteLines.find((x) => x.product_id === l.productId);
      if (!ql) throw new AppError(422, "line_not_in_quote", "Mặt hàng không nằm trong báo giá", { productId: l.productId });
      unitPrice = ql.unit_price;
    } else {
      const r = prices.get(l.productId) ?? null;
      const sg = sugs.get(l.productId)?.suggested ?? null;
      const auto = r?.unitPrice ?? sg; // giá máy tự chọn: bảng giá, hoặc giá gợi ý
      // Không gửi giá: máy tự lấy khi hàng có bảng giá (kể cả Giá chung đã được giá gợi ý thay); hàng chưa có giá nào thì máy khách
      // phải gửi giá (đúng giá gợi ý, giá nhập tay của người có sales.price_edit, hoặc 0 = "chờ giá") — như trước
      if (l.unitPrice == null && !r && !general.has(l.productId)) throw noPriceError(l.productId);
      priceListId = r?.priceListId ?? null;
      // không gửi giá → giá máy chọn; giá 0 chỉ là "chờ giá" khi máy không có giá nào (máy khách gửi 0 vì không xem được giá)
      unitPrice = l.unitPrice == null || (l.unitPrice === 0 && auto != null) ? auto! : l.unitPrice;
      if (isManual(l)) {
        if (!canEdit) {
          if (auto == null) throw noPriceError(l.productId);
          throw new AppError(403, "price_override_forbidden", "Sửa giá bán cần quyền Sửa giá bán (chủ cửa hàng hoặc quản lý)", { productId: l.productId });
        }
        const cost = costs!.avg.get(l.productId) ?? costs!.last.get(l.productId) ?? null;
        // dưới vốn luôn chặn; dưới vốn + biên lãi tối thiểu chặn khi tham số > 0 (như Cài đặt → Biên lãi tối thiểu khi đổi giá)
        const floor = cost == null ? null : Math.ceil((cost * (10000 + minMarginBp)) / 10000);
        const below = cost != null && (unitPrice < cost || (minMarginBp > 0 && unitPrice < floor!));
        if (below && !canApprove) {
          const showCost = can(role, "prices.view_cost");
          throw new AppError(
            403,
            "price_below_margin",
            showCost
              ? `Giá ${unitPrice.toLocaleString(NUM_LOCALE)} thấp hơn ${unitPrice < cost! ? "giá vốn" : "giá vốn + biên lãi tối thiểu"} (tối thiểu ${floor!.toLocaleString(NUM_LOCALE)}) — cần người có quyền duyệt đơn sỉ`
              : "Giá nhập tay thấp hơn mức tối thiểu cho phép — cần người có quyền duyệt đơn sỉ",
            { productId: l.productId, ...(showCost ? { cost, minPrice: floor } : {}) },
          );
        }
        override = { oldPrice: r?.unitPrice ?? sugs.get(l.productId)?.suggested ?? null, belowMargin: below };
      }
    }
    const vatRateBp = l.vatRateBp === undefined ? (p.vat_rate_bp ?? defaultVat) : l.vatRateBp === null ? -1 : l.vatRateBp;
    if (!(VAT_RATES_BP as readonly number[]).includes(vatRateBp)) throw new AppError(422, "invalid_vat_rate", "Thuế suất GTGT không hợp lệ (0%, 5%, 8%, 10%, KCT hoặc Không kê khai)", { productId: l.productId });
    const gross = lineAmount(unitPrice, qtyMilli);
    if (l.discountBp != null && (!Number.isInteger(l.discountBp) || l.discountBp < 0 || l.discountBp > 10000)) throw new AppError(422, "invalid_discount", "Chiết khấu không hợp lệ (0–100%)");
    const discount = l.discountBp ? Math.round((gross * l.discountBp) / 10000) : 0;
    const lineTotal = gross - discount;
    out.push({ productId: l.productId, unit: l.unit, qtyMilli, unitPrice, lineTotal, priceListId, vatRateBp, vatAmount: vatAmountOf(lineTotal, vatRateBp), discount, note: l.note?.trim() || null, ...(override ? { override } : {}) });
  }
  return out;
}

export function orderLineInsert(db: D1Database, orderCode: string, l: PricedLine) {
  return db
    .prepare(
      `INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, price_list_id, line_total, vat_rate_bp, vat_amount, discount, note)
       VALUES ((SELECT id FROM orders WHERE code = ?), ?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(orderCode, l.productId, l.unit, l.qtyMilli, l.unitPrice, l.priceListId, l.lineTotal, l.vatRateBp, l.vatAmount, l.discount ?? 0, l.note ?? null);
}

/**
 * Chiết khấu cả đơn (VND): chia theo tỷ lệ tiền hàng vào từng dòng (dòng cuối nhận phần dư), thuế tính lại sau chiết khấu.
 * Trả danh sách dòng mới; đơn sỉ luôn lưu chiết khấu theo dòng để hoá đơn/trả hàng dùng chung một cách tính.
 */
export function spreadOrderDiscount(items: PricedLine[], amount: number): PricedLine[] {
  if (amount <= 0) return items;
  const base = items.reduce((s, i) => s + i.lineTotal, 0);
  if (amount > base) throw new AppError(422, "invalid_discount", "Chiết khấu vượt tiền hàng");
  let left = amount;
  return items.map((it, idx) => {
    const share = idx === items.length - 1 ? left : Math.min(left, Math.round((amount * it.lineTotal) / base));
    left -= share;
    const lineTotal = it.lineTotal - share;
    return { ...it, discount: it.discount + share, lineTotal, vatAmount: vatAmountOf(lineTotal, it.vatRateBp) };
  });
}

/** Chiết khấu phải có lý do; vượt b2b.max_discount_bp (trên tiền hàng chưa chiết khấu) cần b2b.approve. */
export async function assertDiscountAllowed(c: Ctx, items: PricedLine[], reason?: string | null) {
  const disc = items.reduce((s, i) => s + i.discount, 0);
  if (disc <= 0) return;
  if (!reason?.trim()) throw new AppError(422, "discount_reason_required", "Chiết khấu cần ghi lý do");
  const gross = items.reduce((s, i) => s + i.lineTotal + i.discount, 0);
  const max = await getSettingInt(c.env.DB, "b2b.max_discount_bp", 500);
  if (gross > 0 && (disc * 10000) / gross > max && !can(c.get("user").role, "b2b.approve"))
    throw forbidden("discount_needs_approval", `Chiết khấu vượt ${max / 100}% cần quyền duyệt đơn sỉ`);
}

/** Khung giờ giao hợp lệ theo Cài đặt (b2b.delivery_windows); trống = không chọn. */
export async function assertDeliveryWindow(db: D1Database, w: string | null | undefined) {
  if (!w) return;
  const raw = (await db.prepare(`SELECT value FROM settings WHERE key = 'b2b.delivery_windows'`).first<{ value: string }>())?.value ?? "";
  const ok = raw.split(",").map((x) => x.trim()).filter(Boolean);
  if (ok.length && !ok.includes(w)) throw new AppError(422, "invalid_delivery_window", "Khung giờ giao không nằm trong danh sách cho phép", { allowed: ok });
}

export interface OrderInsertInput {
  /** total = tổng thanh toán (tiền hàng + thuế); subtotal = tiền hàng (mặc định = total). */
  code: string; clientUuid: string; storeId: number; customerId: number; total: number; subtotal?: number; note?: string | null; userId: number;
  quoteId?: number | null; addressId: number; deliveryDate: string; recurringTemplateId?: number | null; importBatchId?: string | null; items: PricedLine[];
  /** 'draft' = nháp: chưa giữ hàng, chưa tính hạn mức. Mặc định 'new'. */
  status?: "new" | "draft"; deliveryWindow?: string | null; receiverName?: string | null; receiverPhone?: string | null; discountReason?: string | null;
}

/** Câu lệnh tạo một đơn sỉ ở trạng thái `new` (đơn + dòng). Dùng chung cho đơn lẻ và lô nhiều chi nhánh (bulk-batch.ts). */
export function orderInsertStmts(db: D1Database, o: OrderInsertInput): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `INSERT INTO orders(code, client_uuid, channel, kind, store_id, customer_id, status, subtotal, discount, total, note, created_by,
                            quote_id, address_id, delivery_date, recurring_template_id, credit_override_approval_id, import_batch_id, vat_by_line,
                            delivery_window, receiver_name, receiver_phone, discount_reason, source_code)
         VALUES (?,?,'b2b','sale',?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,'si')`,
      )
      .bind(o.code, o.clientUuid, o.storeId, o.customerId, o.status ?? "new", o.subtotal ?? o.total, o.items.reduce((s, i) => s + (i.discount ?? 0), 0), o.total, o.note ?? null, o.userId, o.quoteId ?? null, o.addressId, o.deliveryDate, o.recurringTemplateId ?? null, null, o.importBatchId ?? null,
        o.deliveryWindow ?? null, o.receiverName ?? null, o.receiverPhone ?? null, o.discountReason ?? null),
    ...o.items.map((i) => orderLineInsert(db, o.code, i)),
  ];
}

/** Câu lệnh huỷ một đơn sỉ (nhả giữ tồn, đóng phần thiếu PO, huỷ phiếu giao chưa đi, đóng duyệt hạn mức) — dùng chung cho huỷ đơn lẻ và huỷ cả lô. */
export async function cancelOrderStmts(c: Ctx, o: { id: number; code: string; status: string }, reason: string): Promise<D1PreparedStatement[]> {
  const db = c.env.DB;
  return [
    // Chốt chặn (audit #7): huỷ đồng thời / huỷ song song với giao hàng — đơn phải còn đúng trạng thái đã đọc
    assertStmt(db, "b2b.cancel", `SELECT status = ? FROM orders WHERE id = ?`, [o.status, o.id]),
    ...(await releaseOrderStmts(db, o.id)),
    closeOrderShortagesStmt(db, o.id), // PO: phần thiếu của đơn đóng lại (PO đã đặt vẫn giữ, hàng về thành tồn bán lẻ)
    db.prepare(`UPDATE deliveries SET status='cancelled' WHERE order_id=? AND status IN ('picking','ready')`).bind(o.id),
    db.prepare(`UPDATE orders SET status='cancelled', voided_by=?, void_reason=? WHERE id=? AND status = ?`).bind(c.get("user").id, reason, o.id, o.status),
    db.prepare(`UPDATE approvals SET status='rejected', decision_note='Đơn bị huỷ' WHERE type='order.credit_override' AND ref_type='order' AND ref_id=? AND status='pending'`).bind(String(o.id)),
    auditStmt(c, { action: "b2b_order.cancel", entity: "b2b_order", entityId: o.code, before: { status: o.status }, after: { status: "cancelled" }, reason }),
  ];
}

export async function loadCustomerForOrder(db: D1Database, customerId: number, addressId: number) {
  const cu = await db
    .prepare(`SELECT id, type, active, customer_group_id FROM customers WHERE id = ? AND merged_into IS NULL`)
    .bind(customerId)
    .first<{ id: number; type: string; active: number; customer_group_id: number | null }>();
  // PR 4b: mọi khách đang hoạt động (chưa gộp) đều lập được đơn sỉ — không còn xét loại lẻ/sỉ
  if (!cu || !cu.active) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng đang hoạt động");
  const ad = await db.prepare(`SELECT id FROM customer_addresses WHERE id = ? AND customer_id = ? AND active = 1`).bind(addressId, customerId).first();
  if (!ad) throw new AppError(422, "address_not_found", "Địa chỉ giao không thuộc khách hàng");
  return cu;
}

export interface CreateOrderInput {
  customerId: number;
  /** Chủ chọn tay bảng giá cho cả đơn (bỏ trống = tự chọn theo nhóm khách, khung giờ) */
  priceListId?: number;
  quoteId?: number;
  addressId: number;
  deliveryDate: string;
  note?: string;
  lines: LineIn[];
  clientUuid: string;
  creditOverrideApprovalId?: number;
  recurringTemplateId?: number;
  /** Nhập hàng loạt: tên khách gọi → sản phẩm nhân viên đã chọn, lưu thành tên riêng của khách (cùng batch tạo đơn). */
  aliasesToRemember?: AliasToRemember[];
  /** Nhập hàng loạt: tên hệ thống chưa nhận ra ngay từ đầu, gom vào "Tên chưa nhận ra". */
  unmatchedNames?: string[];
  /** Lưu nháp: chưa giữ hàng, chưa kiểm hạn mức. */
  draft?: boolean;
  deliveryWindow?: string;
  receiverName?: string;
  receiverPhone?: string;
  /** Chiết khấu cả đơn (VND) — chia vào các dòng. Kèm discountReason. */
  orderDiscount?: number;
  discountReason?: string;
}

/** Tạo đơn sỉ ở trạng thái `new` (chưa giữ tồn). Idempotent theo clientUuid. */
export async function createB2bOrder(c: Ctx, input: CreateOrderInput) {
  const db = c.env.DB;
  const user = c.get("user");
  const existing = await db.prepare(`SELECT id FROM orders WHERE client_uuid = ?`).bind(input.clientUuid).first<{ id: number }>();
  if (existing) return { orderId: existing.id, replay: true, warnings: [] as { productId: number; marginBp: number }[] };

  if (!DATE_RE.test(input.deliveryDate) || input.deliveryDate < vnDate())
    throw new AppError(422, "invalid_delivery_date", "Ngày giao không hợp lệ (phải từ hôm nay trở đi, dạng YYYY-MM-DD)");
  const customer = await loadCustomerForOrder(db, input.customerId, input.addressId);

  let quoteLines: { product_id: number; unit_price: number }[] | undefined;
  if (input.quoteId) {
    const q = await db.prepare(`SELECT * FROM quotes WHERE id = ?`).bind(input.quoteId).first<any>();
    if (!q) throw notFound("quote_not_found", "Không tìm thấy báo giá");
    if (q.customer_id !== input.customerId) throw new AppError(422, "quote_customer_mismatch", "Báo giá không thuộc khách hàng này");
    if (q.status === "expired" || (["draft", "sent"].includes(q.status) && q.valid_until < vnDate())) {
      if (q.status === "sent") await db.prepare(`UPDATE quotes SET status='expired' WHERE id = ? AND status='sent'`).bind(q.id).run();
      throw conflict("quote_expired", "Báo giá đã hết hiệu lực", { quoteId: q.id, validUntil: q.valid_until });
    }
    if (!["draft", "sent"].includes(q.status)) throw conflict("quote_not_valid", `Báo giá đang ở trạng thái ${q.status}`, { status: q.status });
    quoteLines = (await db.prepare(`SELECT product_id, unit_price FROM quote_lines WHERE quote_id = ?`).bind(q.id).all<any>()).results;
  }
  if (input.creditOverrideApprovalId) await assertOverrideUsable(db, input.creditOverrideApprovalId, input.customerId);

  await assertDeliveryWindow(db, input.deliveryWindow);
  const items = spreadOrderDiscount(await priceLines(c, customer, input.lines, quoteLines, input.priceListId), input.orderDiscount ?? 0);
  await assertDiscountAllowed(c, items, input.discountReason);
  const { subtotal, total } = orderTotals(items);

  const warnings: { productId: number; marginBp: number }[] = [];
  if (input.quoteId) {
    const { avg } = await costMaps(db, items.map((i) => i.productId));
    for (const it of items) {
      const cost = avg.get(it.productId) ?? null;
      if (cost != null && it.unitPrice < cost) warnings.push({ productId: it.productId, marginBp: Math.round(((it.unitPrice - cost) * 10000) / Math.max(it.unitPrice, 1)) });
    }
  }

  const code = await nextCode(db, "DS");
  const storeId = await storeIdOf(c);
  const stmts: D1PreparedStatement[] = orderInsertStmts(db, {
    code, clientUuid: input.clientUuid, storeId, customerId: input.customerId, total, subtotal, note: input.note, userId: user.id,
    quoteId: input.quoteId, addressId: input.addressId, deliveryDate: input.deliveryDate, recurringTemplateId: input.recurringTemplateId, items,
    status: input.draft ? "draft" : "new", deliveryWindow: input.deliveryWindow, receiverName: input.receiverName, receiverPhone: input.receiverPhone, discountReason: input.discountReason,
  });
  if (input.quoteId) stmts.push(db.prepare(`UPDATE quotes SET status='accepted' WHERE id = ? AND status IN ('draft','sent')`).bind(input.quoteId));
  stmts.push(...priceOverrideAudit(c, code, items));
  stmts.push(auditStmt(c, { action: "b2b_order.create", entity: "b2b_order", entityId: code, after: { customerId: input.customerId, subtotal, total, lines: items.length, priceListId: input.priceListId ?? null, quoteId: input.quoteId ?? null, draft: !!input.draft, discount: items.reduce((s, i) => s + i.discount, 0) } }));
  // Nhập hàng loạt: nhớ tên riêng theo khách + gom tên chưa nhận ra, cùng batch (cùng commit / cùng rollback) và có audit
  const remember = (input.aliasesToRemember ?? []).filter((a) => items.some((i) => i.productId === a.productId));
  if (remember.length) {
    const nowIso = new Date().toISOString();
    stmts.push(...rememberAliasStmts(db, input.customerId, user.id, remember, nowIso));
    stmts.push(auditStmt(c, { action: "customer_alias.remember", entity: "customer", entityId: input.customerId, after: { order: code, aliases: remember.map((a) => ({ alias: a.alias, productId: a.productId, unit: a.unit ?? null })) } }));
  }
  if (input.unmatchedNames?.length) stmts.push(...unmatchedStmts(db, input.customerId, input.unmatchedNames, new Date().toISOString()));
  try {
    await db.batch(stmts);
  } catch (e) {
    const again = await db.prepare(`SELECT id FROM orders WHERE client_uuid = ?`).bind(input.clientUuid).first<{ id: number }>();
    if (again) return { orderId: again.id, replay: true, warnings };
    throw e;
  }
  const row = await db.prepare(`SELECT id FROM orders WHERE code = ?`).bind(code).first<{ id: number }>();
  return { orderId: row!.id, replay: false, warnings };
}

/** Approval credit_override dùng được: đã duyệt, đúng khách. */
async function assertOverrideUsable(db: D1Database, approvalId: number, customerId: number) {
  const a = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(approvalId).first<any>();
  let payload: any = {};
  try { payload = JSON.parse(a?.payload_json ?? "{}"); } catch { /* bỏ qua */ }
  if (!a || a.type !== "order.credit_override" || a.status !== "approved" || payload.customerId !== customerId)
    throw conflict("approval_invalid", "Mã duyệt vượt hạn mức không hợp lệ", { approvalId });
}

async function findOverride(db: D1Database, order: { id: number; customer_id: number; total: number; import_batch_id?: string | null }, explicitId?: number | null) {
  const a = explicitId
    ? await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(explicitId).first<any>()
    : await db
        .prepare(`SELECT * FROM approvals WHERE type='order.credit_override' AND ref_type='order' AND ref_id = ? AND status='approved' ORDER BY id DESC LIMIT 1`)
        .bind(String(order.id))
        .first<any>();
  if (!a) {
    if (explicitId) throw conflict("approval_invalid", "Mã duyệt vượt hạn mức không hợp lệ", { approvalId: explicitId });
    return null;
  }
  let payload: any = {};
  try { payload = JSON.parse(a.payload_json ?? "{}"); } catch { /* bỏ qua */ }
  const ok =
    a.type === "order.credit_override" && a.status === "approved" && payload.customerId === order.customer_id &&
    // duyệt của cả lô nhiều chi nhánh (bulk-batch.ts): ref_type 'import_batch', payload.batchId = mã lô của đơn
    (a.ref_id == null || a.ref_id === String(order.id) || (!!order.import_batch_id && a.ref_type === "import_batch" && payload.batchId === order.import_batch_id)) &&
    (payload.total ?? 0) >= order.total;
  if (!ok) {
    if (explicitId) throw conflict("approval_invalid", "Mã duyệt vượt hạn mức không hợp lệ hoặc không đủ cho giá trị đơn", { approvalId: explicitId });
    return null;
  }
  return a.id as number;
}

/**
 * EC-23: kiểm hạn mức TRƯỚC khi giữ tồn. Không đạt (và chưa có duyệt của chủ) → tạo approval + 409 credit_blocked.
 * Đạt → giữ tồn FEFO + status confirmed trong một batch. Thiếu tồn → 409 insufficient_stock (đơn vẫn new).
 */
export async function confirmOrderFlow(c: Ctx, orderId: number, overrideApprovalId?: number | null) {
  const db = c.env.DB;
  const user = c.get("user");
  const o = await db.prepare(`SELECT * FROM orders WHERE id = ? AND channel = 'b2b' AND kind = 'sale'`).bind(orderId).first<any>();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn sỉ");
  if (o.status !== "new" && o.status !== "delivery_failed" && o.status !== "draft") throw conflict("invalid_status", `Đơn đang ở trạng thái ${o.status}`, { status: o.status });
  if (o.status === "draft" && (!o.delivery_date || o.delivery_date < vnDate())) throw new AppError(422, "invalid_delivery_date", "Ngày giao của đơn nháp đã qua, hãy đổi ngày giao trước khi giữ hàng");

  // Hạn mức nợ so theo orders.total = tổng thanh toán (đã gồm thuế GTGT theo dòng với đơn mới; đơn cũ không có thuế theo dòng nên không đổi), xem checkCredit
  const chk = await checkCredit(db, o.customer_id, o.total, orderId);
  let override: number | null = null;
  if (!chk.ok) {
    override = await findOverride(db, o, overrideApprovalId);
    if (!override) {
      const pending = await db
        .prepare(`SELECT id FROM approvals WHERE type='order.credit_override' AND ref_type='order' AND ref_id = ? AND status='pending' LIMIT 1`)
        .bind(String(orderId))
        .first<{ id: number }>();
      let approvalId = pending?.id;
      if (!approvalId) {
        const res = await db.batch([
          db
            .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('order.credit_override','order',?,?,?,?)`)
            .bind(String(orderId), JSON.stringify({ customerId: o.customer_id, total: o.total, reasons: chk.reasons, orderCode: o.code }), chk.reasons.join(","), user.id),
          auditStmt(c, { action: "approval.request", entity: "b2b_order", entityId: o.code, after: { type: "order.credit_override", reasons: chk.reasons } }),
        ]);
        approvalId = res[0].meta.last_row_id as number;
      }
      throw conflict("credit_blocked", "Khách vượt hạn mức hoặc có nợ quá hạn, cần chủ cửa hàng duyệt", {
        approvalId, reasons: chk.reasons, status: chk.status, orderId, orderAmount: o.total,
      });
    }
  }

  const lines = (await db.prepare(`SELECT id, product_id, qty_milli FROM order_lines WHERE order_id = ? ORDER BY id`).bind(orderId).all<any>()).results;
  // Dịch vụ không có lô: không giữ tồn, không tính thiếu hàng (chỉ dòng hàng thường vào FEFO)
  const services = await serviceIdSet(db, lines.map((l) => l.product_id));
  const toReserve = lines.filter((l) => !services.has(l.product_id)).map((l) => ({ orderLineId: l.id, productId: l.product_id, qtyMilli: l.qty_milli }));
  // PO tự động (docs/PO-NCC.md 4.1): thiếu hàng không bị từ chối nữa — giữ phần có tồn, ghi phần thiếu; tắt po.allow_short_confirm = 409 như cũ.
  // Hạn mức nợ ở trên vẫn tính trên TOÀN BỘ giá trị đơn.
  const allowShort = await allowShortConfirm(db);
  // Chốt chặn đồng thời (audit #7/#9): trạng thái đơn còn như đã đọc; và khi KHÔNG có duyệt vượt hạn mức, tổng các đơn đã
  // cam kết (confirmed/preparing/shipping) của khách chưa đổi so với lúc kiểm hạn mức — hai đơn cùng confirm song song không
  // thể cùng lọt hạn mức (đơn thứ hai nhận 409 state_changed, thử lại sẽ tính lại). Đơn 'new' không đổi bất biến này nên không gây xung đột.
  const committed = override ? null : await openB2bExposure(db, o.customer_id, orderId, ["confirmed", "preparing", "shipping"]);
  for (let attempt = 0; ; attempt++) {
    let plans: Awaited<ReturnType<typeof planReservations>>;
    let short: Awaited<ReturnType<typeof planPartialReservations>>["short"] = [];
    if (allowShort) ({ plans, short } = await planPartialReservations(db, toReserve, o.store_id));
    else plans = await planReservations(db, toReserve, o.store_id);
    try {
      await db.batch([
        assertStmt(db, "b2b.confirm", `SELECT status = ? FROM orders WHERE id = ?`, [o.status, orderId]),
        ...(committed == null
          ? []
          : [
              assertStmt(
                db,
                "b2b.credit",
                `SELECT COALESCE(SUM(o.total), 0) = ? FROM orders o
                  WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status IN ('confirmed','preparing','shipping') AND o.id <> ?
                    AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open')`,
                [committed, o.customer_id, orderId],
              ),
            ]),
        ...reserveStmts(db, orderId, plans),
        // K-B2B1: xác nhận lại (vd. sau giao thất bại) khi đã đủ tồn → đóng mọi phần thiếu cũ của đơn; upsert ngay sau đây mở lại đúng dòng còn thiếu
        db.prepare(`UPDATE so_shortages SET status = 'filled', closed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE order_id = ? AND status = 'open'`).bind(orderId),
        ...shortageUpsertStmts(db, orderId, o.delivery_date ?? null, short),
        db.prepare(`UPDATE orders SET status='confirmed', credit_override_approval_id = COALESCE(?, credit_override_approval_id) WHERE id = ? AND status IN ('draft','new','delivery_failed')`).bind(override, orderId),
        auditStmt(c, {
          action: "b2b_order.confirm", entity: "b2b_order", entityId: o.code, before: { status: o.status },
          after: { status: "confirmed", creditOverrideApprovalId: override, ...(short.length ? { shortages: short.map((x) => ({ productId: x.productId, missingMilli: x.missingMilli })) } : {}) },
        }),
      ]);
      break;
    } catch (e) {
      if (isCheckFail(e)) {
        // tồn vừa đổi giữa lúc đọc và ghi (EC-02): với phần thiếu cho phép thì tính lại một lần (đơn kia giữ trước, đơn này nhận phần còn lại)
        if (allowShort && attempt === 0) continue;
        throw conflict("insufficient_stock", "Không đủ tồn khả dụng (tồn vừa thay đổi), vui lòng thử lại");
      }
      throw e;
    }
  }
}

const FACTOR_SQL = `COALESCE((SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = ol.product_id AND pu.unit = ol.unit), 1000)`;

export async function loadOrderDetail(db: D1Database, id: number) {
  const o = await db
    .prepare(
      `SELECT o.*, cu.name AS customer_name, cu.honorific AS customer_honorific, a.label AS address_label, a.address AS address_text, a.print_title AS address_print_title, a.print_note AS address_print_note, cu.payment_terms_days AS terms_days
         FROM orders o LEFT JOIN customers cu ON cu.id = o.customer_id LEFT JOIN customer_addresses a ON a.id = o.address_id
        WHERE o.id = ? AND o.channel = 'b2b' AND o.kind = 'sale'`,
    )
    .bind(id)
    .first<any>();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn sỉ");
  const lines = (
    await db
      .prepare(
        `SELECT ol.*, p.name AS product_name, p.sell_by_weight AS by_weight, (p.kind = 'service') AS is_service, ${FACTOR_SQL} AS factor,
                COALESCE((SELECT SUM(r.qty_milli) FROM reservations r WHERE r.order_line_id = ol.id AND r.status = 'active'), 0) AS reserved_milli,
                COALESCE((SELECT SUM(dl.delivered_milli) FROM delivery_lines dl WHERE dl.order_line_id = ol.id), 0) AS delivered_milli
           FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id = ? ORDER BY ol.id`,
      )
      .bind(id)
      .all<any>()
  ).results;
  const deliveries = (await db.prepare(`SELECT id, code, status, shipper, receiver_name, delivered_at, created_at FROM deliveries WHERE order_id = ? ORDER BY id`).bind(id).all<any>()).results;
  const invoices = (
    await db.prepare(`SELECT i.id, i.code, i.kind, i.issue_date, i.due_date, i.total, i.einvoice_status, i.einvoice_no, ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i WHERE i.order_id = ? ORDER BY i.id`).bind(id).all<any>()
  ).results;
  // Thông tin xuất hoá đơn: nếu đã có hoá đơn bán hàng thì lấy đúng snapshot người mua lúc xuất;
  // chưa xuất thì lấy từ hồ sơ khách (địa chỉ xuất hoá đơn, rồi tới địa chỉ giao như khi tạo hoá đơn).
  const saleInv = await db.prepare(`SELECT buyer_name, buyer_tax_code, buyer_address, buyer_email FROM invoices WHERE order_id = ? AND kind = 'sale' ORDER BY id LIMIT 1`).bind(id).first<any>();
  const cust = await db.prepare(`SELECT name, tax_code, email, billing_address FROM customers WHERE id = ?`).bind(o.customer_id).first<any>();
  const invoiceInfo = saleInv
    ? { source: "invoice" as const, name: saleInv.buyer_name ?? null, address: saleInv.buyer_address ?? null, taxCode: saleInv.buyer_tax_code ?? null, email: saleInv.buyer_email ?? null }
    : { source: "customer" as const, name: cust?.name ?? null, address: cust?.billing_address ?? o.address_text ?? null, taxCode: cust?.tax_code ?? null, email: cust?.email ?? null };
  const credit = await customerDebtStatus(db, o.customer_id);
  const shorts = await shortageView(db, id);
  const shortOf = (lineId: number) => shorts.find((x) => x.orderLineId === lineId && x.status === "open");
  const awaiting = shorts.filter((x) => x.status === "open" && x.qtyMilli > 0);
  return {
    id: o.id, code: o.code, customerId: o.customer_id, customerName: o.customer_name, customerHonorific: o.customer_honorific ?? null, status: o.status,
    deliveryDate: o.delivery_date, subtotal: o.subtotal, total: o.total, vatAmount: o.total - o.subtotal, vatByLine: !!o.vat_by_line, note: o.note,
    addressId: o.address_id, addressLabel: o.address_label, address: o.address_text, addressPrintTitle: o.address_print_title ?? null, addressPrintNote: o.address_print_note ?? null, quoteId: o.quote_id, paymentTermsDays: o.terms_days ?? 0,
    creditOverrideApprovalId: o.credit_override_approval_id, recurringTemplateId: o.recurring_template_id,
    deliveryWindow: o.delivery_window ?? null, receiverName: o.receiver_name ?? null, receiverPhone: o.receiver_phone ?? null,
    discount: o.discount ?? 0, discountReason: o.discount_reason ?? null, isDraft: o.status === "draft",
    createdAt: o.created_at, completedAt: o.completed_at,
    mergedInto: o.merged_into_order_id ? await db.prepare(`SELECT id, code FROM orders WHERE id = ?`).bind(o.merged_into_order_id).first<{ id: number; code: string }>() : null,
    mergedFrom: (await db.prepare(`SELECT id, code FROM orders WHERE merged_into_order_id = ? ORDER BY id`).bind(id).all<{ id: number; code: string }>()).results,
    invoiceId: invoices.find((i) => i.kind === "sale")?.id ?? null,
    lines: lines.map((l) => ({
      id: l.id, productId: l.product_id, productName: l.product_name, unit: l.unit, qty: l.qty_milli / l.factor, qtyMilli: l.qty_milli,
      unitPrice: l.unit_price, lineTotal: l.line_total, discount: l.discount ?? 0, note: l.note ?? null, vatRateBp: l.vat_rate_bp, vatAmount: l.vat_amount, sellByWeight: !!l.by_weight && !l.is_service, isService: !!l.is_service, reservedMilli: l.reserved_milli, deliveredMilli: l.delivered_milli,
      shortMilli: shortOf(l.id)?.qtyMilli ?? 0, poCode: shortOf(l.id)?.poCode ?? null, poStatus: shortOf(l.id)?.poStatus ?? null, poExpectedDate: shortOf(l.id)?.poExpectedDate ?? null,
    })),
    awaitingStock: awaiting.length > 0,
    shortMilli: awaiting.reduce((s, x) => s + x.qtyMilli, 0),
    deliveries: deliveries.map((d) => ({ id: d.id, code: d.code, status: d.status, shipper: d.shipper, receiverName: d.receiver_name, deliveredAt: d.delivered_at, createdAt: d.created_at })),
    invoices: invoices.map((i) => ({ id: i.id, code: i.code, kind: i.kind, issueDate: i.issue_date, dueDate: i.due_date, total: i.total, outstanding: i.kind === "sale" ? i.os : undefined, einvoiceStatus: i.einvoice_status, einvoiceNo: i.einvoice_no })),
    credit,
    /** Thông tin xuất hoá đơn (đọc từ hoá đơn đã xuất, hoặc từ hồ sơ khách nếu chưa xuất) */
    invoiceInfo,
    /** Bảng giá đã áp cho các dòng (chỉ đọc) */
    priceLists: (await db.prepare(`SELECT DISTINCT pl.id, pl.name FROM order_lines ol JOIN price_lists pl ON pl.id = ol.price_list_id WHERE ol.order_id = ? ORDER BY pl.priority DESC, pl.id`).bind(id).all<{ id: number; name: string }>()).results,
  };
}
