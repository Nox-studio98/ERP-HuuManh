/**
 * Cập nhật giá đơn hàng cũ theo Bảng giá khách hàng (nhóm / giá riêng).
 *  - POST /api/v1/orders/reprice-by-pricelist/preview : tính trước thay đổi (không ghi DB)
 *  - POST /api/v1/orders/reprice-by-pricelist         : thực thi nguyên tử trong 1 db.batch()
 *  - GET  /api/v1/orders/price-adjusted-ids           : tập orderId đã từng điều chỉnh giá (badge danh sách)
 *  - GET  /api/v1/orders/:id/price-adjustments        : lịch sử điều chỉnh giá của 1 đơn
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { lineAmount } from "../lib/money";
import { listAppliesAt } from "../lib/price-schedule";
import { IN_J, jarr } from "../lib/sql-in";
import { vnDate, vnPeriod } from "../lib/time";
import { vatAmountOf } from "../services/b2b-orders";
import { customerDebtStatus } from "../services/debt";
import { assertStmt } from "../services/guard";
import { addVnRange, parseBody } from "../services/http";
import { assertPeriodOpen } from "../services/period";
import { creditAdjustmentStmt, creditInvoiceStmt, creditSettings, creditTermsDays } from "../services/pos-credit";

export const orderRepriceRoutes = new Hono<AppBindings>();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ORDERS = 100;

const previewBaseSchema = z.object({
  orderIds: z.array(z.number().int().positive()).min(1).max(MAX_ORDERS).optional(),
  customerId: z.number().int().positive().optional(),
  from: z.string().regex(DATE_RE, "Ngày dạng YYYY-MM-DD").optional(),
  to: z.string().regex(DATE_RE, "Ngày dạng YYYY-MM-DD").optional(),
  addressId: z.number().int().positive().optional(),
  mode: z.enum(["customer_auto", "price_list"]).default("customer_auto"),
  priceListId: z.number().int().positive().optional(),
  includeBaseFallback: z.boolean().default(false),
  includePendingZero: z.boolean().default(true),
  skipManualOverrides: z.boolean().default(false),
  excludeProductIds: z.array(z.number().int().positive()).max(500).default([]),
  excludeOrderIds: z.array(z.number().int().positive()).max(200).default([]),
});

function checkScope<T extends z.infer<typeof previewBaseSchema>>(b: T) {
  if (!b.orderIds?.length && !b.customerId) {
    throw new AppError(422, "missing_scope", "Cần chọn danh sách đơn hàng hoặc một khách hàng");
  }
  if (b.mode === "price_list" && !b.priceListId) {
    throw new AppError(422, "missing_price_list", "Vui lòng chọn một bảng giá cụ thể");
  }
  if (b.from && b.to && b.from > b.to) {
    throw new AppError(422, "invalid_date_range", "Ngày bắt đầu không được lớn hơn ngày kết thúc");
  }
  return b;
}

const previewSchema = previewBaseSchema;
const applySchema = previewBaseSchema.extend({
  reason: z.string().trim().min(3, "Lý do tối thiểu 3 ký tự").max(500),
  expectedDeltaTotal: z.number().int().optional(),
});

type RepriceResolved = {
  unitPrice: number;
  priceListId: number;
  priceListName: string;
  kind: string;
};

/**
 * Tra giá hiệu lực cho tập mặt hàng theo 1 khách hàng (hoặc 1 bảng giá chọn tay).
 * - mode='price_list': chỉ lấy giá trong bảng giá đó; món không có trong bảng thì KHÔNG trả về (giữ nguyên giá cũ).
 * - mode='customer_auto': ưu tiên Bảng giá riêng của khách (kind='customer') → Bảng giá nhóm khách (kind='group').
 *   Chỉ fallback sang Giá chung (kind='base') khi includeBaseFallback=true.
 */
async function resolveRepriceMap(
  db: D1Database,
  opts: {
    productIds: number[];
    customerId: number | null;
    customerGroupId: number | null;
    mode: "customer_auto" | "price_list";
    priceListId?: number;
    includeBaseFallback: boolean;
    at: string;
  },
): Promise<Map<number, RepriceResolved>> {
  const out = new Map<number, RepriceResolved>();
  const ids = [...new Set(opts.productIds)];
  if (!ids.length) return out;
  type Row = {
    product_id: number;
    unit_price: number;
    price_list_id: number;
    kind: string;
    name: string;
    valid_from: string | null;
    valid_to: string | null;
    schedule_json: string | null;
  };

  if (opts.mode === "price_list" && opts.priceListId) {
    const { results } = await db
      .prepare(
        `SELECT * FROM (
           SELECT p.product_id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                  ROW_NUMBER() OVER (PARTITION BY p.product_id ORDER BY p.effective_from DESC, p.id DESC) AS rn
             FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
            WHERE p.product_id ${IN_J} AND p.price_list_id = ? AND p.status = 'active' AND pl.active = 1
              AND p.effective_from <= ? AND (p.effective_to IS NULL OR p.effective_to > ?)
         ) WHERE rn = 1`,
      )
      .bind(jarr(ids), opts.priceListId, opts.at, opts.at)
      .all<Row>();
    for (const r of results) {
      if (listAppliesAt(r, opts.at)) {
        out.set(r.product_id, { unitPrice: r.unit_price, priceListId: r.price_list_id, priceListName: r.name, kind: r.kind });
      }
    }
    return out;
  }

  const conds: string[] = [];
  const binds: unknown[] = [jarr(ids)];
  if (opts.customerId) {
    conds.push(`(pl.kind = 'customer' AND pl.customer_id = ?)`);
    binds.push(opts.customerId);
  }
  if (opts.customerGroupId) {
    conds.push(`(pl.kind = 'group' AND pl.customer_group_id = ?)`);
    binds.push(opts.customerGroupId);
  }
  if (opts.includeBaseFallback) {
    conds.push(`(pl.kind = 'base' AND pl.customer_id IS NULL AND pl.customer_group_id IS NULL)`);
  }
  if (!conds.length) return out;
  binds.push(opts.at, opts.at);

  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT p.product_id, p.unit_price, p.price_list_id, pl.kind, pl.name, pl.valid_from, pl.valid_to, pl.schedule_json,
                ROW_NUMBER() OVER (
                  PARTITION BY p.product_id
                  ORDER BY CASE pl.kind WHEN 'customer' THEN 3 WHEN 'group' THEN 2 ELSE 1 END DESC,
                           pl.priority DESC, p.effective_from DESC, p.id DESC
                ) AS rn
           FROM prices p JOIN price_lists pl ON pl.id = p.price_list_id
          WHERE p.product_id ${IN_J} AND p.status = 'active' AND pl.active = 1
            AND (${conds.join(" OR ")})
            AND p.effective_from <= ? AND (p.effective_to IS NULL OR p.effective_to > ?)
       ) WHERE rn <= 40 ORDER BY product_id, rn`,
    )
    .bind(...binds)
    .all<Row>();

  for (const r of results) {
    if (!out.has(r.product_id) && listAppliesAt(r, opts.at)) {
      out.set(r.product_id, { unitPrice: r.unit_price, priceListId: r.price_list_id, priceListName: r.name, kind: r.kind });
    }
  }
  return out;
}

interface PlanLine {
  orderLineId: number;
  productId: number;
  productName: string;
  sku: string | null;
  unit: string;
  baseUnit: string;
  qtyMilli: number;
  oldUnitPrice: number;
  newUnitPrice: number;
  oldPriceListId: number | null;
  newPriceListId: number | null;
  priceListName: string | null;
  priceListKind: string | null;
  oldDiscount: number;
  newDiscount: number;
  oldLineTotal: number;
  newLineTotal: number;
  oldNet: number;
  newNet: number;
  oldVatAmount: number;
  newVatAmount: number;
  vatRateBp: number;
  costAmount: number;
  belowCost: boolean;
  isManualOverride: boolean;
  wasPendingZero: boolean;
  changed: boolean;
}

interface PlanOrder {
  orderId: number;
  code: string;
  channel: string;
  createdAt: string;
  completedAt: string | null;
  period: string;
  customerId: number | null;
  customerName: string | null;
  customerGroupId: number | null;
  customerGroupName: string | null;
  customerTermsDays: number | null;
  customerTaxCode: string | null;
  customerBillingAddress: string | null;
  customerEmail: string | null;
  addressId: number | null;
  addressLabel: string | null;
  addressText: string | null;
  oldSubtotal: number;
  newSubtotal: number;
  oldDiscount: number;
  newDiscount: number;
  oldTotal: number;
  newTotal: number;
  deltaSub: number;
  deltaVat: number;
  deltaTotal: number;
  paymentKind: "credit" | "paid";
  invoice: {
    id: number;
    code: string;
    total: number;
    subtotal: number;
    vatAmount: number;
    paidAtSale: number;
    dueDate: string;
    vatByLine: number;
    hasLines: boolean;
  } | null;
  selected: boolean;
  changedLinesCount: number;
  hasBelowCost: boolean;
  hasManualOverride: boolean;
  lines: PlanLine[];
}

interface SkippedOrder {
  orderId: number;
  code: string;
  createdAt: string;
  customerName: string | null;
  total: number;
  reasonCode: string;
  reason: string;
}

async function buildRepricePlan(db: D1Database, input: z.infer<typeof previewBaseSchema>) {
  const b = checkScope(input);
  const at = new Date().toISOString();
  const excludeProducts = new Set(b.excludeProductIds);
  const excludeOrders = new Set(b.excludeOrderIds);

  let targetPriceList: { id: number; name: string; kind: string; active: number } | null = null;
  if (b.mode === "price_list" && b.priceListId) {
    targetPriceList = await db
      .prepare(`SELECT id, name, kind, active FROM price_lists WHERE id = ?`)
      .bind(b.priceListId)
      .first<{ id: number; name: string; kind: string; active: number }>();
    if (!targetPriceList || !targetPriceList.active) {
      throw new AppError(422, "price_list_not_found", "Bảng giá được chọn không tồn tại hoặc đã ngừng áp dụng");
    }
  }

  let orderRows: any[] = [];
  if (b.orderIds?.length) {
    const uniqIds = [...new Set(b.orderIds)];
    orderRows = (
      await db
        .prepare(
          `SELECT o.*, cu.name AS customer_name, cu.customer_group_id, cu.payment_terms_days,
                  cu.tax_code AS customer_tax_code, cu.billing_address AS customer_billing_address, cu.email AS customer_email,
                  cg.name AS customer_group_name, ad.label AS address_label, ad.address AS address_text
             FROM orders o
             LEFT JOIN customers cu ON cu.id = o.customer_id
             LEFT JOIN customer_groups cg ON cg.id = cu.customer_group_id
             LEFT JOIN customer_addresses ad ON ad.id = o.address_id
            WHERE o.id ${IN_J}
            ORDER BY o.created_at DESC, o.id DESC`,
        )
        .bind(jarr(uniqIds))
        .all<any>()
    ).results;
  } else if (b.customerId) {
    const where = ["o.customer_id = ?", "o.kind = 'sale'", "o.status = 'completed'"];
    const binds: unknown[] = [b.customerId];
    addVnRange({ from: b.from, to: b.to }, "COALESCE(o.completed_at, o.created_at)", where, binds);
    if (b.addressId) {
      where.push("o.address_id = ?");
      binds.push(b.addressId);
    }
    orderRows = (
      await db
        .prepare(
          `SELECT o.*, cu.name AS customer_name, cu.customer_group_id, cu.payment_terms_days,
                  cu.tax_code AS customer_tax_code, cu.billing_address AS customer_billing_address, cu.email AS customer_email,
                  cg.name AS customer_group_name, ad.label AS address_label, ad.address AS address_text
             FROM orders o
             LEFT JOIN customers cu ON cu.id = o.customer_id
             LEFT JOIN customer_groups cg ON cg.id = cu.customer_group_id
             LEFT JOIN customer_addresses ad ON ad.id = o.address_id
            WHERE ${where.join(" AND ")}
            ORDER BY o.created_at DESC, o.id DESC
            LIMIT ?`,
        )
        .bind(...binds, MAX_ORDERS)
        .all<any>()
    ).results;
  }

  if (!orderRows.length) {
    return {
      mode: b.mode,
      targetPriceList: targetPriceList ? { id: targetPriceList.id, name: targetPriceList.name, kind: targetPriceList.kind } : null,
      productsSummary: [],
      customersSummary: [],
      eligibleOrders: [] as PlanOrder[],
      skippedOrders: [] as SkippedOrder[],
      totals: {
        ordersCount: 0,
        selectedOrdersCount: 0,
        skippedOrdersCount: 0,
        oldTotal: 0,
        newTotal: 0,
        deltaTotal: 0,
        creditCreated: 0,
        extraReceivable: 0,
      },
      expectedDeltaTotal: 0,
    };
  }

  const allOrderIds = orderRows.map((o) => o.id as number);
  const [lockedRows, invRows, retRows, b2bRetRows, discRows, lineRows, overrideRows] = await Promise.all([
    db.prepare(`SELECT period FROM periods WHERE locked_at IS NOT NULL`).all<{ period: string }>(),
    db
      .prepare(
        `SELECT i.id, i.order_id, i.code, i.subtotal, i.vat_amount, i.total, COALESCE(i.paid_at_sale, 0) AS paid_at_sale,
                i.due_date, i.einvoice_status, i.vat_by_line,
                EXISTS (SELECT 1 FROM invoice_lines il WHERE il.invoice_id = i.id) AS has_lines
           FROM invoices i
          WHERE i.order_id ${IN_J} AND i.kind = 'sale' AND i.status = 'open'
          ORDER BY i.id ASC`,
      )
      .bind(jarr(allOrderIds))
      .all<any>(),
    db
      .prepare(`SELECT DISTINCT original_order_id AS oid FROM orders WHERE original_order_id ${IN_J} AND kind = 'return' AND status = 'completed'`)
      .bind(jarr(allOrderIds))
      .all<{ oid: number }>(),
    db
      .prepare(
        `SELECT DISTINCT i.order_id AS oid
           FROM invoices i JOIN invoice_lines il ON il.invoice_id = i.id
          WHERE i.order_id ${IN_J} AND i.kind = 'adjustment' AND i.status = 'open' AND il.qty_milli < 0`,
      )
      .bind(jarr(allOrderIds))
      .all<{ oid: number }>(),
    db.prepare(`SELECT DISTINCT order_id AS oid FROM order_discounts WHERE order_id ${IN_J}`).bind(jarr(allOrderIds)).all<{ oid: number }>(),
    db
      .prepare(
        `SELECT ol.*, p.name AS product_name, p.sku, p.base_unit
           FROM order_lines ol JOIN products p ON p.id = ol.product_id
          WHERE ol.order_id ${IN_J}
          ORDER BY ol.order_id, ol.id`,
      )
      .bind(jarr(allOrderIds))
      .all<any>(),
    db
      .prepare(
        `SELECT entity_id AS oid, after_json
           FROM audit_log
          WHERE entity = 'order' AND action = 'order.price_override' AND entity_id ${IN_J}`,
      )
      .bind(jarr(allOrderIds.map(String)))
      .all<{ oid: string; after_json: string | null }>(),
  ]);

  const lockedPeriods = new Set(lockedRows.results.map((r) => r.period));
  const invByOrder = new Map<number, any>();
  for (const r of invRows.results) {
    if (!invByOrder.has(r.order_id)) invByOrder.set(r.order_id, r);
  }
  const returnedOrders = new Set([...retRows.results.map((r) => r.oid), ...b2bRetRows.results.map((r) => r.oid)]);
  const discountedOrders = new Set(discRows.results.map((r) => r.oid));
  const linesByOrder = new Map<number, any[]>();
  for (const l of lineRows.results) {
    const arr = linesByOrder.get(l.order_id);
    if (arr) arr.push(l);
    else linesByOrder.set(l.order_id, [l]);
  }
  const manualOverrideKeys = new Set<string>();
  for (const r of overrideRows.results) {
    if (!r.after_json) continue;
    try {
      const parsed = JSON.parse(r.after_json);
      if (Array.isArray(parsed?.lines)) {
        for (const x of parsed.lines) {
          if (x?.productId != null && x?.newPrice != null) {
            manualOverrideKeys.add(`${r.oid}:${x.productId}:${x.newPrice}`);
          }
        }
      }
    } catch { /* bỏ qua JSON không hợp lệ */ }
  }

  const skippedOrders: SkippedOrder[] = [];
  const candidateOrders: { o: any; period: string; inv: any | null; lines: any[] }[] = [];

  for (const o of orderRows) {
    const skip = (reasonCode: string, reason: string) =>
      skippedOrders.push({ orderId: o.id, code: o.code, createdAt: o.created_at, customerName: o.customer_name ?? null, total: o.total, reasonCode, reason });
    if (o.kind !== "sale" || o.status !== "completed") {
      skip("not_completed", "Đơn chưa hoàn tất, đã huỷ hoặc là phiếu trả hàng");
      continue;
    }
    if (b.mode === "customer_auto" && !o.customer_id) {
      skip("no_customer", "Đơn khách lẻ không gắn hồ sơ khách hàng");
      continue;
    }
    const period = vnPeriod(new Date(o.completed_at ?? o.created_at));
    if (lockedPeriods.has(period)) {
      skip("period_locked", `Kỳ kế toán ${period} đã khoá sổ`);
      continue;
    }
    const inv = invByOrder.get(o.id) ?? null;
    if (inv && (inv.einvoice_status === "issued" || inv.einvoice_status === "queued")) {
      skip("einvoice_locked", "Hoá đơn đã phát hành hoặc đang chờ phát hành HĐĐT");
      continue;
    }
    if (returnedOrders.has(o.id)) {
      skip("has_return", "Đơn đã có phiếu trả hàng liên kết");
      continue;
    }
    if (discountedOrders.has(o.id)) {
      skip("has_discount", "Đơn có áp dụng khuyến mãi, voucher hoặc đổi điểm");
      continue;
    }
    const lines = linesByOrder.get(o.id) ?? [];
    if (!lines.length) {
      skip("empty_order", "Đơn không có dòng hàng");
      continue;
    }
    candidateOrders.push({ o, period, inv, lines });
  }

  const priceMapByKey = new Map<string, Map<number, RepriceResolved>>();
  if (b.mode === "price_list" && b.priceListId) {
    const allPids = [...new Set(candidateOrders.flatMap((x) => x.lines.map((l) => l.product_id as number)))];
    const m = await resolveRepriceMap(db, {
      productIds: allPids,
      customerId: null,
      customerGroupId: null,
      mode: "price_list",
      priceListId: b.priceListId,
      includeBaseFallback: false,
      at,
    });
    priceMapByKey.set("pl", m);
  } else {
    const byCust = new Map<string, { customerId: number | null; customerGroupId: number | null; pids: Set<number> }>();
    for (const c of candidateOrders) {
      const k = `${c.o.customer_id ?? 0}:${c.o.customer_group_id ?? 0}`;
      let g = byCust.get(k);
      if (!g) {
        g = { customerId: c.o.customer_id ?? null, customerGroupId: c.o.customer_group_id ?? null, pids: new Set() };
        byCust.set(k, g);
      }
      for (const l of c.lines) g.pids.add(l.product_id);
    }
    for (const [k, g] of byCust) {
      const m = await resolveRepriceMap(db, {
        productIds: [...g.pids],
        customerId: g.customerId,
        customerGroupId: g.customerGroupId,
        mode: "customer_auto",
        includeBaseFallback: b.includeBaseFallback,
        at,
      });
      priceMapByKey.set(k, m);
    }
  }

  type ProdAgg = {
    productId: number;
    productName: string;
    sku: string | null;
    baseUnit: string;
    oldPrices: Set<number>;
    newPrices: Set<number>;
    priceListNames: Set<string>;
    orderIds: Set<number>;
    totalQtyMilli: number;
    potentialDelta: number;
    hasManualOverride: boolean;
    hasPendingZero: boolean;
    hasBelowCost: boolean;
    excluded: boolean;
  };
  const prodAggMap = new Map<number, ProdAgg>();
  const eligibleOrders: PlanOrder[] = [];

  for (const { o, period, inv, lines } of candidateOrders) {
    const key = b.mode === "price_list" ? "pl" : `${o.customer_id ?? 0}:${o.customer_group_id ?? 0}`;
    const pmap = priceMapByKey.get(key) ?? new Map<number, RepriceResolved>();
    const isB2b = o.channel === "b2b";

    let anyPotentialChange = false;
    let changedLinesCount = 0;
    let dNetSum = 0;
    let dVatSum = 0;
    let dDiscountSum = 0;
    let dGrossSum = 0;
    let hasBelowCost = false;
    let hasManualOverride = false;
    const planLines: PlanLine[] = [];

    for (const ol of lines) {
      const oldUnitPrice = ol.unit_price as number;
      const oldVat = (ol.vat_amount as number) ?? 0;
      const oldLineTotal = ol.line_total as number;
      const oldNet = isB2b ? oldLineTotal : oldLineTotal - oldVat;
      const oldDiscount = (ol.discount as number) ?? 0;
      const vatBp = (ol.vat_rate_bp as number) ?? 0;
      const isManual = oldUnitPrice > 0 && (ol.price_list_id == null || manualOverrideKeys.has(`${o.id}:${ol.product_id}:${oldUnitPrice}`));
      const wasPending = oldUnitPrice === 0;

      let resolved = pmap.get(ol.product_id) ?? null;
      if (wasPending && !b.includePendingZero) resolved = null;
      if (isManual && b.skipManualOverrides) resolved = null;

      const candidateNewPrice = resolved ? resolved.unitPrice : oldUnitPrice;
      const wouldChange = resolved != null && candidateNewPrice !== oldUnitPrice;

      if (wouldChange) {
        anyPotentialChange = true;
        const candGross = lineAmount(candidateNewPrice, ol.qty_milli);
        const candDisc = Math.min(oldDiscount, candGross);
        const candNet = candGross - candDisc;
        const candVat = vatAmountOf(candNet, vatBp);
        const candDelta = candNet - oldNet + (candVat - oldVat);
        let agg = prodAggMap.get(ol.product_id);
        if (!agg) {
          agg = {
            productId: ol.product_id,
            productName: ol.product_name,
            sku: ol.sku ?? null,
            baseUnit: ol.base_unit,
            oldPrices: new Set(),
            newPrices: new Set(),
            priceListNames: new Set(),
            orderIds: new Set(),
            totalQtyMilli: 0,
            potentialDelta: 0,
            hasManualOverride: false,
            hasPendingZero: false,
            hasBelowCost: false,
            excluded: excludeProducts.has(ol.product_id),
          };
          prodAggMap.set(ol.product_id, agg);
        }
        agg.oldPrices.add(oldUnitPrice);
        agg.newPrices.add(candidateNewPrice);
        if (resolved?.priceListName) agg.priceListNames.add(resolved.priceListName);
        agg.orderIds.add(o.id);
        agg.totalQtyMilli += ol.qty_milli;
        agg.potentialDelta += candDelta;
        if (isManual) agg.hasManualOverride = true;
        if (wasPending) agg.hasPendingZero = true;
        if ((ol.cost_amount ?? 0) > 0 && candNet < ol.cost_amount) agg.hasBelowCost = true;
      }

      const applyLine = wouldChange && !excludeProducts.has(ol.product_id);
      const newUnitPrice = applyLine ? candidateNewPrice : oldUnitPrice;
      const newGross = applyLine ? lineAmount(newUnitPrice, ol.qty_milli) : oldNet + oldDiscount;
      const newDiscount = applyLine ? Math.min(oldDiscount, newGross) : oldDiscount;
      const newNet = applyLine ? newGross - newDiscount : oldNet;
      const newVat = applyLine ? vatAmountOf(newNet, vatBp) : oldVat;
      const newStoredLineTotal = applyLine ? (isB2b ? newNet : newNet + newVat) : oldLineTotal;
      const belowCost = applyLine && (ol.cost_amount ?? 0) > 0 && newNet < ol.cost_amount;

      if (applyLine) {
        changedLinesCount++;
        dNetSum += newNet - oldNet;
        dVatSum += newVat - oldVat;
        dDiscountSum += newDiscount - oldDiscount;
        dGrossSum += newGross - (oldNet + oldDiscount);
        if (belowCost) hasBelowCost = true;
        if (isManual) hasManualOverride = true;
      }

      planLines.push({
        orderLineId: ol.id,
        productId: ol.product_id,
        productName: ol.product_name,
        sku: ol.sku ?? null,
        unit: ol.unit,
        baseUnit: ol.base_unit,
        qtyMilli: ol.qty_milli,
        oldUnitPrice,
        newUnitPrice,
        oldPriceListId: ol.price_list_id ?? null,
        newPriceListId: applyLine ? resolved!.priceListId : (ol.price_list_id ?? null),
        priceListName: applyLine ? resolved!.priceListName : null,
        priceListKind: applyLine ? resolved!.kind : null,
        oldDiscount,
        newDiscount,
        oldLineTotal,
        newLineTotal: newStoredLineTotal,
        oldNet,
        newNet,
        oldVatAmount: oldVat,
        newVatAmount: newVat,
        vatRateBp: vatBp,
        costAmount: ol.cost_amount ?? 0,
        belowCost,
        isManualOverride: isManual,
        wasPendingZero: wasPending,
        changed: applyLine,
      });
    }

    if (!anyPotentialChange) {
      skippedOrders.push({
        orderId: o.id,
        code: o.code,
        createdAt: o.created_at,
        customerName: o.customer_name ?? null,
        total: o.total,
        reasonCode: "no_price_change",
        reason: "Không có mặt hàng nào đổi giá so với bảng giá",
      });
      continue;
    }

    const dSub = isB2b ? dNetSum : dGrossSum;
    const dTotal = dNetSum + dVatSum;
    const newSubtotal = o.subtotal + dSub;
    const newDiscount = Math.max(0, o.discount + dDiscountSum);
    const newTotal = o.total + dTotal;
    const selected = !excludeOrders.has(o.id) && changedLinesCount > 0;

    eligibleOrders.push({
      orderId: o.id,
      code: o.code,
      channel: o.channel,
      createdAt: o.created_at,
      completedAt: o.completed_at ?? null,
      period,
      customerId: o.customer_id ?? null,
      customerName: o.customer_name ?? null,
      customerGroupId: o.customer_group_id ?? null,
      customerGroupName: o.customer_group_name ?? null,
      customerTermsDays: o.payment_terms_days ?? null,
      customerTaxCode: o.customer_tax_code ?? null,
      customerBillingAddress: o.customer_billing_address ?? null,
      customerEmail: o.customer_email ?? null,
      addressId: o.address_id ?? null,
      addressLabel: o.address_label ?? null,
      addressText: o.address_text ?? null,
      oldSubtotal: o.subtotal,
      newSubtotal,
      oldDiscount: o.discount,
      newDiscount,
      oldTotal: o.total,
      newTotal,
      deltaSub: dSub,
      deltaVat: dVatSum,
      deltaTotal: dTotal,
      paymentKind: inv ? "credit" : "paid",
      invoice: inv
        ? {
            id: inv.id,
            code: inv.code,
            total: inv.total,
            subtotal: inv.subtotal,
            vatAmount: inv.vat_amount ?? 0,
            paidAtSale: inv.paid_at_sale ?? 0,
            dueDate: inv.due_date,
            vatByLine: inv.vat_by_line ?? 0,
            hasLines: !!inv.has_lines,
          }
        : null,
      selected,
      changedLinesCount,
      hasBelowCost,
      hasManualOverride,
      lines: planLines,
    });
  }

  const selectedOrders = eligibleOrders.filter((o) => o.selected);
  const custIds = [...new Set(selectedOrders.map((o) => o.customerId).filter((x): x is number => x != null))];
  const debtMap = new Map<number, Awaited<ReturnType<typeof customerDebtStatus>>>();
  for (const cid of custIds) {
    debtMap.set(cid, await customerDebtStatus(db, cid));
  }

  type CustSum = {
    customerId: number | null;
    customerName: string;
    customerGroupName: string | null;
    ordersCount: number;
    oldTotal: number;
    newTotal: number;
    deltaTotal: number;
    debtBefore: number | null;
    debtAfter: number | null;
    creditCreated: number;
    extraReceivable: number;
  };
  const custSumMap = new Map<string, CustSum>();
  let totalOld = 0;
  let totalNew = 0;
  let totalDelta = 0;
  let totalCreditCreated = 0;
  let totalExtraReceivable = 0;

  for (const o of selectedOrders) {
    totalOld += o.oldTotal;
    totalNew += o.newTotal;
    totalDelta += o.deltaTotal;

    const k = String(o.customerId ?? 0);
    let cs = custSumMap.get(k);
    if (!cs) {
      const ds = o.customerId != null ? debtMap.get(o.customerId) : null;
      cs = {
        customerId: o.customerId,
        customerName: o.customerName ?? "Khách lẻ",
        customerGroupName: o.customerGroupName,
        ordersCount: 0,
        oldTotal: 0,
        newTotal: 0,
        deltaTotal: 0,
        debtBefore: ds ? ds.balance : null,
        debtAfter: ds ? ds.balance : null,
        creditCreated: 0,
        extraReceivable: 0,
      };
      custSumMap.set(k, cs);
    }
    cs.ordersCount++;
    cs.oldTotal += o.oldTotal;
    cs.newTotal += o.newTotal;
    cs.deltaTotal += o.deltaTotal;

    if (o.customerId != null) {
      if (o.paymentKind === "paid") {
        if (o.deltaTotal < 0) cs.creditCreated += -o.deltaTotal;
        else if (o.deltaTotal > 0) cs.extraReceivable += o.deltaTotal;
      } else if (o.invoice && o.invoice.total + o.deltaTotal < o.invoice.paidAtSale) {
        cs.creditCreated += o.invoice.paidAtSale - (o.invoice.total + o.deltaTotal);
      }
    }
  }

  for (const cs of custSumMap.values()) {
    if (cs.debtBefore != null) {
      cs.debtAfter = cs.debtBefore + cs.deltaTotal;
      const prevCredit = Math.max(0, -cs.debtBefore);
      const nextCredit = Math.max(0, -cs.debtAfter);
      const netCreditGain = Math.max(0, nextCredit - prevCredit);
      if (netCreditGain > cs.creditCreated) cs.creditCreated = netCreditGain;
    }
    totalCreditCreated += cs.creditCreated;
    totalExtraReceivable += cs.extraReceivable;
  }

  const productsSummary = [...prodAggMap.values()]
    .map((p) => ({
      productId: p.productId,
      productName: p.productName,
      sku: p.sku,
      baseUnit: p.baseUnit,
      oldPrices: [...p.oldPrices].sort((a, b) => a - b),
      newPrices: [...p.newPrices].sort((a, b) => a - b),
      priceListNames: [...p.priceListNames],
      ordersCount: p.orderIds.size,
      totalQtyMilli: p.totalQtyMilli,
      potentialDelta: p.potentialDelta,
      hasManualOverride: p.hasManualOverride,
      hasPendingZero: p.hasPendingZero,
      hasBelowCost: p.hasBelowCost,
      excluded: p.excluded,
    }))
    .sort((a, b) => Math.abs(b.potentialDelta) - Math.abs(a.potentialDelta));

  return {
    mode: b.mode,
    targetPriceList: targetPriceList ? { id: targetPriceList.id, name: targetPriceList.name, kind: targetPriceList.kind } : null,
    productsSummary,
    customersSummary: [...custSumMap.values()],
    eligibleOrders,
    skippedOrders,
    totals: {
      ordersCount: eligibleOrders.length,
      selectedOrdersCount: selectedOrders.length,
      skippedOrdersCount: skippedOrders.length,
      oldTotal: totalOld,
      newTotal: totalNew,
      deltaTotal: totalDelta,
      creditCreated: totalCreditCreated,
      extraReceivable: totalExtraReceivable,
    },
    expectedDeltaTotal: totalDelta,
  };
}

// ===================== 1. Xem trước thay đổi =====================

orderRepriceRoutes.post("/orders/reprice-by-pricelist/preview", requirePerm("sales.price_edit", "orders.edit", "debt.write"), async (c) => {
  const body = await parseBody(c, previewSchema);
  const plan = await buildRepricePlan(c.env.DB, body);
  return c.json(plan);
});

// ===================== 2. Thực thi cập nhật giá =====================

orderRepriceRoutes.post("/orders/reprice-by-pricelist", requirePerm("sales.price_edit", "orders.edit", "debt.write"), async (c) => {
  const body = await parseBody(c, applySchema);
  const db = c.env.DB;
  const user = c.get("user");

  const now = new Date();
  await assertPeriodOpen(db, now, "cập nhật giá đơn hàng theo bảng giá");
  const curPeriod = vnPeriod(now);
  const plan = await buildRepricePlan(db, body);

  const selected = plan.eligibleOrders.filter((o) => o.selected);
  if (!selected.length) {
    throw new AppError(422, "no_changes", "Không có đơn hàng nào có thay đổi giá để cập nhật");
  }
  if (body.expectedDeltaTotal !== undefined && body.expectedDeltaTotal !== plan.totals.deltaTotal) {
    throw conflict(
      "price_preview_stale",
      "Bảng giá hoặc trạng thái đơn hàng vừa thay đổi so với bản xem trước — vui lòng xem lại trước khi xác nhận",
      { expected: body.expectedDeltaTotal, actual: plan.totals.deltaTotal },
    );
  }

  const creditCfg = await creditSettings(db);
  const today = vnDate();

  const ordersByCust = new Map<string, PlanOrder[]>();
  for (const o of selected) {
    const k = String(o.customerId ?? 0);
    const arr = ordersByCust.get(k);
    if (arr) arr.push(o);
    else ordersByCust.set(k, [o]);
  }

  const dcgCodeByCust = new Map<string, string>();
  for (const k of ordersByCust.keys()) {
    dcgCodeByCust.set(k, await nextCode(db, "DCG"));
  }
  const extraInvCodeByOrder = new Map<number, string>();
  for (const o of selected) {
    const needsExtraInv =
      (o.paymentKind === "paid" && o.customerId != null && o.deltaTotal !== 0) ||
      (o.paymentKind === "credit" && o.invoice != null && o.invoice.total + o.deltaTotal < o.invoice.paidAtSale);
    if (needsExtraInv) {
      extraInvCodeByOrder.set(o.orderId, await nextCode(db, "HDB"));
    }
  }

  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "reprice.period_open", `SELECT NOT EXISTS (SELECT 1 FROM periods WHERE period = ? AND locked_at IS NOT NULL)`, [curPeriod]),
  ];

  const custSumByKey = new Map(plan.customersSummary.map((cs) => [String(cs.customerId ?? 0), cs]));
  for (const [k, list] of ordersByCust) {
    const dcgCode = dcgCodeByCust.get(k)!;
    const cs = custSumByKey.get(k);
    const first = list[0];
    const oldSum = list.reduce((s, x) => s + x.oldTotal, 0);
    const newSum = list.reduce((s, x) => s + x.newTotal, 0);
    const deltaSum = list.reduce((s, x) => s + x.deltaTotal, 0);
    stmts.push(
      db
        .prepare(
          `INSERT INTO order_price_adjustments(code, customer_id, mode, target_price_list_id, date_from, date_to, orders_count, old_total, new_total, delta_total, credit_created, extra_receivable, reason, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          dcgCode,
          first.customerId,
          body.mode,
          body.mode === "price_list" ? body.priceListId ?? null : null,
          body.from ?? null,
          body.to ?? null,
          list.length,
          oldSum,
          newSum,
          deltaSum,
          cs?.creditCreated ?? 0,
          cs?.extraReceivable ?? 0,
          body.reason,
          user.id,
        ),
    );
  }

  for (const o of selected) {
    const dcgCode = dcgCodeByCust.get(String(o.customerId ?? 0))!;
    stmts.push(
      assertStmt(
        db,
        `reprice.order.${o.orderId}`,
        `SELECT o.status = 'completed' AND o.kind = 'sale' AND o.total = ?
            AND NOT EXISTS (SELECT 1 FROM orders r WHERE r.original_order_id = o.id AND r.kind = 'return' AND r.status = 'completed')
            AND NOT EXISTS (SELECT 1 FROM periods p WHERE p.period = ? AND p.locked_at IS NOT NULL)
           FROM orders o WHERE o.id = ?`,
        [o.oldTotal, o.period, o.orderId],
      ),
    );

    const changedLines = o.lines.filter((l) => l.changed);
    for (const l of changedLines) {
      stmts.push(
        assertStmt(db, `reprice.line.${l.orderLineId}`, `SELECT unit_price = ? AND line_total = ? FROM order_lines WHERE id = ?`, [l.oldUnitPrice, l.oldLineTotal, l.orderLineId]),
        db
          .prepare(`UPDATE order_lines SET unit_price = ?, price_list_id = ?, discount = ?, line_total = ?, vat_amount = ? WHERE id = ?`)
          .bind(l.newUnitPrice, l.newPriceListId, l.newDiscount, l.newLineTotal, l.newVatAmount, l.orderLineId),
        db
          .prepare(
            `INSERT INTO order_price_adjustment_items(adjustment_id, order_id, order_line_id, product_id, qty_milli, old_unit_price, new_unit_price, old_price_list_id, new_price_list_id, price_list_name, old_line_total, new_line_total, old_vat_amount, new_vat_amount)
             VALUES ((SELECT id FROM order_price_adjustments WHERE code = ?),?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .bind(
            dcgCode,
            o.orderId,
            l.orderLineId,
            l.productId,
            l.qtyMilli,
            l.oldUnitPrice,
            l.newUnitPrice,
            l.oldPriceListId,
            l.newPriceListId,
            l.priceListName,
            l.oldLineTotal,
            l.newLineTotal,
            l.oldVatAmount,
            l.newVatAmount,
          ),
      );
    }

    stmts.push(
      db.prepare(`UPDATE orders SET subtotal = ?, discount = ?, total = ? WHERE id = ?`).bind(o.newSubtotal, o.newDiscount, o.newTotal, o.orderId),
    );

    if (o.invoice) {
      const inv = o.invoice;
      stmts.push(
        assertStmt(
          db,
          `reprice.inv.${inv.id}`,
          `SELECT status = 'open' AND total = ? AND einvoice_status NOT IN ('issued','queued') FROM invoices WHERE id = ?`,
          [inv.total, inv.id],
        ),
      );
      if (inv.total + o.deltaTotal >= inv.paidAtSale) {
        const newInvTotal = inv.total + o.deltaTotal;
        const newInvVat = inv.vatByLine || inv.vatAmount > 0 ? Math.max(0, inv.vatAmount + o.deltaVat) : 0;
        const newInvSub = newInvTotal - newInvVat;
        stmts.push(
          db.prepare(`UPDATE invoices SET subtotal = ?, vat_amount = ?, total = ? WHERE id = ? AND einvoice_status NOT IN ('issued','queued')`).bind(newInvSub, newInvVat, newInvTotal, inv.id),
        );
        if (inv.hasLines) {
          for (const l of changedLines) {
            stmts.push(
              db
                .prepare(`UPDATE invoice_lines SET unit_price = ?, amount = ?, vat_amount = ? WHERE invoice_id = ? AND order_line_id = ?`)
                .bind(l.newUnitPrice, l.newNet, l.newVatAmount, inv.id, l.orderLineId),
            );
          }
        }
        stmts.push(
          db
            .prepare(
              `UPDATE payments SET amount = MAX(0, amount + ?)
                WHERE id = (SELECT id FROM payments WHERE order_id = ? AND method = 'credit' AND status = 'confirmed' ORDER BY id DESC LIMIT 1)`,
            )
            .bind(o.deltaTotal, o.orderId),
        );
      } else {
        const excessCredit = inv.paidAtSale - (inv.total + o.deltaTotal);
        const adjCode = extraInvCodeByOrder.get(o.orderId)!;
        stmts.push(
          db.prepare(`UPDATE invoices SET subtotal = ?, vat_amount = 0, total = ? WHERE id = ? AND einvoice_status NOT IN ('issued','queued')`).bind(inv.paidAtSale, inv.paidAtSale, inv.id),
          db.prepare(`UPDATE payments SET amount = 0 WHERE order_id = ? AND method = 'credit' AND status = 'confirmed'`).bind(o.orderId),
          creditAdjustmentStmt(db, {
            code: adjCode,
            original: { id: inv.id, due_date: inv.dueDate },
            orderId: o.orderId,
            customerId: o.customerId!,
            customerName: o.customerName,
            amount: excessCredit,
            userId: user.id,
            note: `Điều chỉnh giảm giá đơn ${o.code} (${dcgCode}): ${body.reason}`,
          }),
        );
      }
    } else if (o.customerId != null && o.deltaTotal !== 0) {
      stmts.push(
        assertStmt(db, `reprice.no_inv.${o.orderId}`, `SELECT NOT EXISTS (SELECT 1 FROM invoices WHERE order_id = ? AND kind = 'sale' AND status = 'open')`, [o.orderId]),
      );
      const extraCode = extraInvCodeByOrder.get(o.orderId)!;
      if (o.deltaTotal < 0) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO invoices(code, kind, original_invoice_id, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, einvoice_status, buyer_name, note, created_by, address_id)
               VALUES (?, 'adjustment', NULL, ?, ?, ?, ?, ?, 0, ?, ?, 'not_required', ?, ?, ?, ?)`,
            )
            .bind(
              extraCode,
              o.customerId,
              o.orderId,
              today,
              today,
              o.deltaTotal - o.deltaVat,
              o.deltaVat,
              o.deltaTotal,
              o.customerName,
              `Điều chỉnh giảm giá đơn ${o.code} (${dcgCode}): ${body.reason}`,
              user.id,
              o.addressId,
            ),
        );
      } else {
        const terms = creditTermsDays(o.customerTermsDays, creditCfg.defaultTermsDays);
        stmts.push(
          creditInvoiceStmt(db, {
            code: extraCode,
            orderId: o.orderId,
            customerId: o.customerId,
            customerName: o.customerName,
            amount: o.deltaTotal,
            termsDays: terms,
            userId: user.id,
            soldDate: today,
            addressId: o.addressId,
            buyerTaxCode: o.customerTaxCode,
            buyerAddress: o.customerBillingAddress ?? o.addressText,
            buyerEmail: o.customerEmail,
            note: `Điều chỉnh tăng giá đơn ${o.code} (${dcgCode}): ${body.reason}`,
          }),
        );
      }
    }

    stmts.push(
      auditStmt(c, {
        action: "order.reprice_by_pricelist",
        entity: "order",
        entityId: o.orderId,
        before: { code: o.code, subtotal: o.oldSubtotal, discount: o.oldDiscount, total: o.oldTotal },
        after: {
          code: o.code,
          adjustmentCode: dcgCode,
          subtotal: o.newSubtotal,
          discount: o.newDiscount,
          total: o.newTotal,
          deltaTotal: o.deltaTotal,
          lines: changedLines.map((l) => ({
            orderLineId: l.orderLineId,
            productId: l.productId,
            oldUnitPrice: l.oldUnitPrice,
            newUnitPrice: l.newUnitPrice,
            priceListName: l.priceListName,
          })),
        },
        reason: body.reason,
      }),
    );
  }

  try {
    await db.batch(stmts);
  } catch (e) {
    if (/state_changed/.test(String((e as Error)?.message ?? ""))) {
      throw conflict("state_changed", "Trạng thái đơn hàng hoặc kỳ kế toán vừa thay đổi, vui lòng tải lại và thử lại");
    }
    throw e;
  }

  const adjustments = [];
  for (const [k, list] of ordersByCust) {
    const first = list[0];
    const debt = first.customerId != null ? await customerDebtStatus(db, first.customerId) : null;
    const cs = custSumByKey.get(k);
    adjustments.push({
      code: dcgCodeByCust.get(k)!,
      customerId: first.customerId,
      customerName: first.customerName ?? "Khách lẻ",
      ordersCount: list.length,
      oldTotal: list.reduce((s, x) => s + x.oldTotal, 0),
      newTotal: list.reduce((s, x) => s + x.newTotal, 0),
      deltaTotal: list.reduce((s, x) => s + x.deltaTotal, 0),
      creditCreated: cs?.creditCreated ?? 0,
      extraReceivable: cs?.extraReceivable ?? 0,
      debtAfter: debt ? debt.balance : null,
      creditAfter: debt ? debt.credit : null,
    });
  }

  return c.json(
    {
      adjustments,
      updatedOrderIds: selected.map((o) => o.orderId),
      totals: plan.totals,
    },
    201,
  );
});

// ===================== 3. Tập đơn đã từng chỉnh giá (cho badge danh sách) =====================

orderRepriceRoutes.get("/orders/price-adjusted-ids", requirePerm("orders.view"), async (c) => {
  const raw = c.req.query("ids") ?? "";
  const ids = [...new Set(raw.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  if (!ids.length) return c.json({ ids: [] });
  const { results } = await c.env.DB
    .prepare(`SELECT DISTINCT order_id FROM order_price_adjustment_items WHERE order_id ${IN_J}`)
    .bind(jarr(ids))
    .all<{ order_id: number }>();
  return c.json({ ids: results.map((r) => r.order_id) });
});

// ===================== 4. Lịch sử điều chỉnh giá của 1 đơn =====================

orderRepriceRoutes.get("/orders/:id/price-adjustments", requirePerm("orders.view"), async (c) => {
  const oid = Number(c.req.param("id"));
  if (!Number.isInteger(oid) || oid <= 0) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  const rows = (
    await c.env.DB
      .prepare(
        `SELECT opai.*, opa.code AS adjustment_code, opa.mode, opa.reason, opa.created_at,
                u.full_name AS created_by_name, p.name AS product_name, p.sku, p.base_unit
           FROM order_price_adjustment_items opai
           JOIN order_price_adjustments opa ON opa.id = opai.adjustment_id
           LEFT JOIN users u ON u.id = opa.created_by
           LEFT JOIN products p ON p.id = opai.product_id
          WHERE opai.order_id = ?
          ORDER BY opa.created_at DESC, opai.id ASC`,
      )
      .bind(oid)
      .all<any>()
  ).results;

  const grouped = new Map<string, any>();
  for (const r of rows) {
    let g = grouped.get(r.adjustment_code);
    if (!g) {
      g = {
        code: r.adjustment_code,
        mode: r.mode,
        reason: r.reason,
        createdAt: r.created_at,
        createdByName: r.created_by_name ?? null,
        items: [],
      };
      grouped.set(r.adjustment_code, g);
    }
    g.items.push({
      id: r.id,
      orderLineId: r.order_line_id,
      productId: r.product_id,
      productName: r.product_name,
      sku: r.sku ?? null,
      baseUnit: r.base_unit,
      qtyMilli: r.qty_milli,
      oldUnitPrice: r.old_unit_price,
      newUnitPrice: r.new_unit_price,
      priceListName: r.price_list_name ?? null,
      oldLineTotal: r.old_line_total,
      newLineTotal: r.new_line_total,
      oldVatAmount: r.old_vat_amount,
      newVatAmount: r.new_vat_amount,
    });
  }

  return c.json({ items: [...grouped.values()] });
});
