/**
 * Bán hàng gộp 1 luồng (13/12/2026):
 *  - POST /pos/orders/batch       : chốt nhiều chi nhánh trong 1 thao tác (tối đa 60 đơn / 2000 dòng), hoàn tất ngay 1 bước.
 *  - POST /orders/:id/set-prices  : điền giá cho dòng chờ giá (0đ) của cả đơn POS 1 luồng và đơn B2B cũ.
 *  - POST /orders/:id/issue-invoice: lập/nâng cấp hoá đơn thuế + xếp hàng phát hành HĐĐT MISA theo yêu cầu (không tạo nợ ảo với đơn đã thu).
 *  - POST /orders/print           : in hàng loạt hoá đơn A4 gọn (PR #118) cho 1..100 đơn trong 1 file PDF.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode, PREFIX } from "../lib/codes";
import { lineAmount } from "../lib/money";
import { vnDate } from "../lib/time";
import { IN_J, jarr } from "../lib/sql-in";
import { parseBody } from "../services/http";
import { allocateForSale, allocationCost, isService, moveStatements, type LotAllocation } from "../services/stock";
import { noPriceError, unifiedPricesFor } from "../services/pricing";
import { getSettingInt } from "../services/settings";
import { vatAmountOf } from "../services/b2b-orders";
import { posVatLockBp } from "../services/customer-vat";
import { assertStmt } from "../services/guard";
import { assertPeriodOpen } from "../services/period";
import { chargeInputSchema, chargeStmts, MAX_CHARGES, resolveCharges } from "../services/order-charges";
import { creditInvoiceStmt, creditPositiveAdjustmentStmt, creditSettings, creditTermsDays } from "../services/pos-credit";
import { enqueueJobByInvoiceCode, invoiceStmts } from "../services/b2b-invoice";
import { kickJobs } from "../services/outbox";
import { costMaps } from "../services/price-data";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { renderOrdersPdf } from "../services/pdf";
import { rememberAliasStmts, unmatchedStmts } from "../services/name-aliases";
import { normName } from "../services/sheet-parse";
import { BATCH_MAX_LINES, BATCH_MAX_ORDERS } from "../services/bulk-batch";
import { assertSeller, fundFor, getOrderFull, isCheckFail, MAX_QTY, MAX_VND, openShiftOf, splitAlloc, storeIdOf, unitFactor } from "./pos";

export const posUnifiedRoutes = new Hono<AppBindings>();

const vatRateSchema = z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(500), z.literal(800), z.literal(1000)]);

const batchLineSchema = z.object({
  productId: z.number().int().positive(),
  unit: z.string().min(1).max(20),
  qty: z.number().positive().max(MAX_QTY),
  unitPriceOverride: z.number().int().min(0).max(MAX_VND).optional(),
  unitPricePerUnit: z.number().int().min(0).max(MAX_VND).optional(),
  discount: z.number().int().min(0).max(MAX_VND).optional(),
  discountReason: z.string().trim().max(200).optional(),
  note: z.string().trim().max(200).optional(),
  tareMilli: z.number().int().min(0).max(100_000).optional(),
  vatRateBp: vatRateSchema.optional(),
  pendingPrice: z.boolean().optional(),
});

const batchCheckoutSchema = z.object({
  clientUuid: z.string().min(8).max(64),
  customerId: z.number().int().positive(),
  priceListId: z.number().int().positive().optional(),
  paymentMode: z.enum(["credit", "transfer", "cash"]).default("credit"),
  ref: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
  sellerId: z.number().int().positive().optional(),
  overrideReason: z.string().trim().min(3).max(300).optional(),
  orders: z
    .array(
      z.object({
        addressId: z.number().int().positive(),
        note: z.string().trim().max(500).optional(),
        discount: z.number().int().min(0).max(MAX_VND).optional(),
        charges: z.array(chargeInputSchema).max(MAX_CHARGES).optional(),
        lines: z.array(batchLineSchema).min(1).max(200),
      }),
    )
    .min(1)
    .max(BATCH_MAX_ORDERS),
  // Hỗ trợ nhập hàng loạt từ bảng / ảnh / Zalo chảy thẳng sang luồng 1 bước
  columnsToRemember: z.array(z.object({ columnNorm: z.string().min(1).max(80), columnLabel: z.string().max(80).optional(), addressId: z.number().int().positive().nullable() })).max(60).optional(),
  aliasesToRemember: z.array(z.object({ alias: z.string().trim().min(1).max(100), productId: z.number().int().positive(), unit: z.string().max(20).nullish() })).max(200).optional(),
  unmatchedNames: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
});

// ===================== Chốt nhiều chi nhánh 1 bước =====================

posUnifiedRoutes.post("/pos/orders/batch", requirePerm("pos.sell"), async (c) => {
  const body = await parseBody(c, batchCheckoutSchema);
  const db = c.env.DB;
  const user = c.get("user");

  const addrIds = body.orders.map((o) => o.addressId);
  if (new Set(addrIds).size !== addrIds.length) throw new AppError(422, "duplicate_address", "Mỗi chi nhánh chỉ được một đơn trong cùng lượt chốt");
  const totalLines = body.orders.reduce((s, o) => s + o.lines.length, 0);
  if (totalLines > BATCH_MAX_LINES) throw new AppError(422, "batch_too_large", `Lô quá lớn: tối đa ${BATCH_MAX_ORDERS} chi nhánh và ${BATCH_MAX_LINES} dòng hàng`);

  // Idempotent theo clientUuid (mỗi đơn con mang clientUuid:addressId)
  const childUuids = addrIds.map((aid) => `${body.clientUuid}:${aid}`);
  const existingRows = (
    await db
      .prepare(
        `SELECT o.id, o.code, o.address_id, o.status, o.total,
                (SELECT i.code FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open' ORDER BY i.id LIMIT 1) AS invoice_code
           FROM orders o WHERE o.client_uuid ${IN_J} ORDER BY o.id`,
      )
      .bind(jarr(childUuids))
      .all<any>()
  ).results;
  if (existingRows.length === addrIds.length && existingRows.every((r) => r.status === "completed")) {
    return c.json({
      replay: true,
      paymentMode: body.paymentMode,
      total: existingRows.reduce((s, r) => s + r.total, 0),
      orders: existingRows.map((r) => ({ id: r.id, code: r.code, addressId: r.address_id, total: r.total, invoiceCode: r.invoice_code ?? null })),
    });
  }
  if (existingRows.some((r) => r.status === "draft")) {
    throw conflict("order_in_progress", "Lô đơn đang được xử lý, vui lòng thử lại sau giây lát");
  }

  // Ca bán hàng: chỉ bắt buộc khi thu TIỀN MẶT vào két
  const shift = await openShiftOf(db, user.id);
  if (body.paymentMode === "cash" && !shift) throw conflict("no_open_shift", "Chưa mở ca bán hàng (thu tiền mặt cần mở ca)");
  const storeId = shift ? (shift.store_id as number) : await storeIdOf(c);

  const creditCfg = await creditSettings(db);
  if (body.paymentMode === "credit") {
    if (!creditCfg.enabled) throw conflict("credit_disabled", "Chưa bật bán nợ tại quầy (Cài đặt → Công nợ)");
    await assertPeriodOpen(db, new Date(), "bán nợ nhiều chi nhánh");
  }

  const customer = await db
    .prepare(`SELECT id, customer_group_id, type, name, phone, tax_code, email, billing_address, payment_terms_days FROM customers WHERE id = ? AND active = 1 AND merged_into IS NULL`)
    .bind(body.customerId)
    .first<any>();
  if (!customer) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng");

  const addrRows = (
    await db
      .prepare(`SELECT id, label, address FROM customer_addresses WHERE customer_id = ? AND active = 1 AND id ${IN_J}`)
      .bind(customer.id, jarr(addrIds))
      .all<{ id: number; label: string; address: string | null }>()
  ).results;
  const addrMap = new Map(addrRows.map((a) => [a.id, a]));
  for (const aid of addrIds) {
    if (!addrMap.has(aid)) throw new AppError(422, "address_invalid", "Chi nhánh không thuộc khách đã chọn", { addressId: aid });
  }

  if (body.sellerId && body.sellerId !== user.id) await assertSeller(db, body.sellerId);
  const sellerId = body.sellerId && body.sellerId !== user.id ? body.sellerId : null;
  const tareOn = (await getSettingInt(db, "pos.tare_enabled", 0)) === 1;
  if (!tareOn && body.orders.some((o) => o.lines.some((l) => (l.tareMilli ?? 0) > 0))) {
    throw new AppError(422, "tare_disabled", "Chưa bật trừ bì khi cân (Cài đặt → Bán hàng & giá)");
  }

  const allProductIds = [...new Set(body.orders.flatMap((o) => o.lines.map((l) => l.productId)))];
  const pricedBatch = await unifiedPricesFor(db, {
    productIds: allProductIds,
    customerGroupId: customer.customer_group_id,
    customerId: customer.id,
    priceListId: body.priceListId,
  });
  const vatLock = await posVatLockBp(db, customer.id);

  type BuiltLine = {
    productId: number; unit: string; qtyMilli: number; unitPrice: number; listPrice: number; priceListId: number | null;
    gross: number; lineDiscount: number; discount: number; lineTotal: number; listGross: number;
    note: string | null; discountReason: string | null; tareMilli: number; vatRateBp: number; vatAmount: number; isPending: boolean;
  };
  type BuiltOrder = {
    addressId: number; addressText: string | null; note: string | null;
    lines: BuiltLine[]; subtotal: number; totalDiscount: number; vatTotal: number;
    charges: Awaited<ReturnType<typeof resolveCharges>>; chargesTotal: number; total: number;
    priceOverrides: { productId: number; unit: string; oldPrice: number; newPrice: number; priceListId: number | null }[];
  };

  const built: BuiltOrder[] = [];
  for (const o of body.orders) {
    const items: BuiltLine[] = [];
    const priceOverrides: BuiltOrder["priceOverrides"] = [];
    for (const l of o.lines) {
      const { factor } = await unitFactor(db, l.productId, l.unit);
      const qtyMilli = Math.round(l.qty * factor);
      if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng không hợp lệ", { addressId: o.addressId, productId: l.productId });
      const effOverride = l.unitPricePerUnit != null ? (factor === 1000 ? l.unitPricePerUnit : Math.round((l.unitPricePerUnit * 1000) / factor)) : l.unitPriceOverride;
      const r = pricedBatch.prices.get(l.productId) ?? null;
      const sg = pricedBatch.sugs.get(l.productId)?.suggested ?? null;
      const gen = pricedBatch.general.get(l.productId) ?? null;
      const auto = r?.unitPrice ?? sg;
      let unitPrice: number;
      let listUnit: number;
      let priceListId: number | null = r?.priceListId ?? null;
      let isPending = false;
      if (auto == null) {
        if (effOverride === 0) {
          isPending = true;
          unitPrice = 0;
          listUnit = 0;
          priceListId = null;
        } else if (effOverride != null) {
          if (!can(user.role, "sales.price_edit")) throw new AppError(403, "price_edit_forbidden", "Bạn không có quyền sửa giá bán — chỉ chủ cửa hàng hoặc quản lý được sửa giá", { addressId: o.addressId, productId: l.productId });
          unitPrice = effOverride;
          listUnit = effOverride;
          priceListId = null;
          priceOverrides.push({ productId: l.productId, unit: l.unit, oldPrice: 0, newPrice: effOverride, priceListId: null });
        } else {
          throw noPriceError(l.productId);
        }
      } else {
        if (l.pendingPrice && effOverride === 0) {
          if (!can(user.role, "sales.price_edit")) throw new AppError(403, "price_edit_forbidden", "Bạn không có quyền sửa giá bán — chỉ chủ cửa hàng hoặc quản lý được sửa giá", { addressId: o.addressId, productId: l.productId });
          isPending = true;
          unitPrice = 0;
          listUnit = 0;
          priceListId = null;
        } else if (effOverride != null && effOverride !== auto) {
          if (gen != null && effOverride === gen) {
            unitPrice = gen;
            listUnit = gen;
            priceListId = null;
          } else {
            if (!can(user.role, "sales.price_edit")) throw new AppError(403, "price_edit_forbidden", "Bạn không có quyền sửa giá bán — chỉ chủ cửa hàng hoặc quản lý được sửa giá", { addressId: o.addressId, productId: l.productId });
            priceOverrides.push({ productId: l.productId, unit: l.unit, oldPrice: auto, newPrice: effOverride, priceListId });
            unitPrice = effOverride;
            listUnit = auto;
          }
        } else {
          unitPrice = auto;
          listUnit = auto;
        }
      }
      const gross = l.unitPricePerUnit != null ? Math.round(l.unitPricePerUnit * l.qty) : lineAmount(unitPrice, qtyMilli);
      const lineDiscount = Math.min(l.discount ?? 0, gross);
      const tareMilli = l.tareMilli && (await isService(db, l.productId)) ? 0 : l.tareMilli ?? 0;
      const vatRateBp = vatLock ?? l.vatRateBp ?? 0;
      items.push({
        productId: l.productId, unit: l.unit, qtyMilli, unitPrice, listPrice: listUnit, priceListId,
        gross, lineDiscount, discount: lineDiscount, lineTotal: gross - lineDiscount, listGross: lineAmount(listUnit, qtyMilli),
        note: l.note || null, discountReason: lineDiscount > 0 ? l.discountReason || null : null, tareMilli,
        vatRateBp, vatAmount: 0, isPending,
      });
    }
    const baseSum = items.reduce((s, i) => s + i.gross - i.lineDiscount, 0);
    const orderDiscount = o.discount ?? 0;
    if (orderDiscount > baseSum) throw new AppError(422, "discount_too_large", "Giảm giá lớn hơn giá trị đơn", { addressId: o.addressId });
    let given = 0;
    items.forEach((it, idx) => {
      const share = idx === items.length - 1 ? orderDiscount - given : baseSum > 0 ? Math.floor((orderDiscount * (it.gross - it.lineDiscount)) / baseSum) : 0;
      given += share;
      it.discount = it.lineDiscount + share;
      it.lineTotal = it.gross - it.discount;
      it.vatAmount = vatAmountOf(it.lineTotal, it.vatRateBp);
    });
    const subtotal = items.reduce((s, i) => s + i.gross, 0);
    const totalDiscount = items.reduce((s, i) => s + i.discount, 0);
    const vatTotal = items.reduce((s, i) => s + i.vatAmount, 0);
    const charges = await resolveCharges(db, user.role, o.charges);
    const chargesTotal = charges.reduce((s, ch) => s + ch.amount, 0);
    const total = subtotal - totalDiscount + vatTotal + chargesTotal;
    built.push({
      addressId: o.addressId,
      addressText: addrMap.get(o.addressId)?.address ?? null,
      note: o.note || body.note || null,
      lines: items,
      subtotal,
      totalDiscount,
      vatTotal,
      charges,
      chargesTotal,
      total,
      priceOverrides,
    });
  }

  const payFundId = body.paymentMode === "credit" ? null : await fundFor(db, storeId, body.paymentMode, shift);
  const discountBp = await getSettingInt(db, "approval.discount_pct_bp", 1000);

  // Phân bổ tồn FEFO gộp theo sản phẩm cho toàn bộ lô, rồi tách về từng dòng của từng chi nhánh
  const planBatch = async () => {
    const flatLines: { oi: number; li: number; line: BuiltLine }[] = [];
    built.forEach((o, oi) => o.lines.forEach((line, li) => flatLines.push({ oi, li, line })));
    const byProduct = new Map<number, number[]>();
    flatLines.forEach((x, idx) => byProduct.set(x.line.productId, [...(byProduct.get(x.line.productId) ?? []), idx]));
    const lineAllocs: LotAllocation[][] = new Array(flatLines.length);
    for (const [pid, idxs] of byProduct) {
      const alloc = await allocateForSale(db, pid, idxs.reduce((s, i) => s + flatLines[i].line.qtyMilli, 0), storeId);
      splitAlloc(alloc, idxs.map((i) => flatLines[i].line.qtyMilli)).forEach((a, k) => (lineAllocs[idxs[k]] = a));
    }
    const costs = lineAllocs.map((a) => allocationCost(a));
    const reasons = new Set<string>();
    for (const o of built) {
      const listSum = o.lines.reduce((s, i) => s + (i.isPending ? 0 : i.listGross), 0);
      const discVal = o.lines.reduce((s, i) => s + (i.isPending ? 0 : Math.max(0, i.listGross - i.lineTotal)), 0);
      if (listSum > 0 && (discVal * 10000) / listSum > discountBp) reasons.add("discount");
    }
    flatLines.forEach((x, idx) => {
      if (!x.line.isPending && x.line.lineTotal < costs[idx]) reasons.add("below_cost");
    });
    const reasonList = [...reasons];
    if (reasonList.length) {
      if (!can(user.role, "approvals.decide")) {
        throw conflict("approval_required", "Có đơn trong lô giảm giá vượt ngưỡng hoặc dưới giá vốn — cần quản lý thực hiện", { reasons: reasonList });
      }
      if (!body.overrideReason) {
        throw new AppError(422, "override_reason_required", "Bán dưới giá vốn hoặc giảm giá vượt ngưỡng cần nhập lý do", { reasons: reasonList });
      }
    }
    // Gom phân bổ về từng đơn để commit
    const perOrder = built.map(() => ({ lineAllocs: [] as LotAllocation[][], lineCosts: [] as number[], productAllocs: new Map<number, LotAllocation[]>() }));
    flatLines.forEach((x, idx) => {
      const po = perOrder[x.oi];
      po.lineAllocs[x.li] = lineAllocs[idx];
      po.lineCosts[x.li] = costs[idx];
      const cur = po.productAllocs.get(x.line.productId) ?? [];
      po.productAllocs.set(x.line.productId, [...cur, ...lineAllocs[idx]]);
    });
    return { perOrder, overrideReasons: reasonList };
  };

  let planned = await planBatch();

  // Cấp mã đơn & mã hoá đơn ghi nợ trước
  const orderCodes: string[] = [];
  const invCodes: (string | null)[] = [];
  for (const o of built) {
    orderCodes.push(await nextCode(db, PREFIX.order));
    invCodes.push(body.paymentMode === "credit" && o.total > 0 ? await nextCode(db, "HDB") : null);
  }

  // Tạo N đơn nháp trong 1 batch (lấy id số nguyên để tái dùng moveStatements / creditInvoiceStmt / chargeStmts)
  const draftIds: number[] = [];
  try {
    const draftRes = await db.batch(
      built.map((o, i) =>
        db
          .prepare(
            `INSERT INTO orders(code, client_uuid, channel, kind, store_id, shift_id, customer_id, address_id, status, note, created_by, seller_id, source_code)
             VALUES (?,?,'pos','sale',?,?,?,?,'draft',?,?,?,'quay') RETURNING id`,
          )
          .bind(orderCodes[i], childUuids[i], storeId, shift?.id ?? null, customer.id, o.addressId, o.note, user.id, sellerId),
      ),
    );
    for (const r of draftRes) draftIds.push((r.results[0] as { id: number }).id);
  } catch (e) {
    const again = (
      await db
        .prepare(
          `SELECT o.id, o.code, o.address_id, o.status, o.total,
                  (SELECT i.code FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open' ORDER BY i.id LIMIT 1) AS invoice_code
             FROM orders o WHERE o.client_uuid ${IN_J} ORDER BY o.id`,
        )
        .bind(jarr(childUuids))
        .all<any>()
    ).results;
    if (again.length === addrIds.length && again.every((r) => r.status === "completed")) {
      return c.json({
        replay: true,
        paymentMode: body.paymentMode,
        total: again.reduce((s, r) => s + r.total, 0),
        orders: again.map((r) => ({ id: r.id, code: r.code, addressId: r.address_id, total: r.total, invoiceCode: r.invoice_code ?? null })),
      });
    }
    throw e;
  }

  const cancelDrafts = () => db.prepare(`UPDATE orders SET status='cancelled' WHERE id ${IN_J} AND status='draft'`).bind(jarr(draftIds)).run();

  const commit = async () => {
    const stmts: D1PreparedStatement[] = [];
    if (shift) stmts.push(assertStmt(db, "pos.batch.shift_open", `SELECT status = 'open' FROM shifts WHERE id = ?`, [shift.id]));
    const terms = creditTermsDays(customer.payment_terms_days, creditCfg.defaultTermsDays);

    for (let oi = 0; oi < built.length; oi++) {
      const o = built[oi];
      const orderId = draftIds[oi];
      const code = orderCodes[oi];
      const po = planned.perOrder[oi];
      const invCode = invCodes[oi];
      stmts.push(db.prepare(`DELETE FROM order_lines WHERE order_id = ?`).bind(orderId));
      for (let li = 0; li < o.lines.length; li++) {
        const it = o.lines[li];
        stmts.push(
          db
            .prepare(
              `INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, price_list_id, discount, line_total, cost_amount, note, discount_reason, tare_milli, vat_rate_bp, vat_amount)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            )
            .bind(orderId, it.productId, it.unit, it.qtyMilli, it.unitPrice, it.priceListId, it.discount, it.lineTotal + it.vatAmount, po.lineCosts[li], it.note, it.discountReason, it.tareMilli, it.vatRateBp, it.vatAmount),
        );
        for (const a of po.lineAllocs[li]) {
          stmts.push(
            db
              .prepare(`INSERT INTO order_line_lots(order_line_id, lot_id, qty_milli, unit_cost) VALUES ((SELECT MAX(id) FROM order_lines WHERE order_id = ?), ?, ?, ?)`)
              .bind(orderId, a.lotId, a.qtyMilli, a.unitCost),
          );
        }
      }
      for (const [pid, alloc] of po.productAllocs) {
        stmts.push(...moveStatements(db, pid, alloc, -1, "sale", "order", orderId, user.id));
      }
      stmts.push(...chargeStmts(db, orderId, o.charges));
      const creditAmount = body.paymentMode === "credit" ? o.total : 0;
      if (body.paymentMode === "credit") {
        if (o.total > 0 && invCode) {
          stmts.push(
            db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, status) VALUES (?, 'credit', ?, NULL, 'confirmed')`).bind(orderId, o.total),
            creditInvoiceStmt(db, {
              code: invCode, orderId, customerId: customer.id, customerName: customer.name, amount: o.total, addressId: o.addressId,
              buyerTaxCode: customer.tax_code ?? null, buyerAddress: customer.billing_address ?? o.addressText ?? null, buyerEmail: customer.email ?? null,
              termsDays: terms, userId: user.id,
            }),
          );
        }
      } else if (o.total > 0) {
        stmts.push(
          db
            .prepare(`INSERT INTO payments(order_id, method, amount, fund_id, ref, status, tendered) VALUES (?,?,?,?,?,'confirmed',?)`)
            .bind(orderId, body.paymentMode, o.total, payFundId!, body.ref ?? null, body.paymentMode === "cash" ? o.total : null),
        );
      }
      const costTotal = po.lineCosts.reduce((s, x) => s + x, 0);
      stmts.push(
        db
          .prepare(`UPDATE orders SET status='completed', subtotal=?, discount=?, total=?, cost_total=?, paid_total=?, charges_total=?, completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='draft'`)
          .bind(o.subtotal, o.totalDiscount, o.total, costTotal, o.total - creditAmount, o.chargesTotal, orderId),
      );
      if (o.priceOverrides.length) {
        stmts.push(auditStmt(c, { action: "order.price_override", entity: "order", entityId: orderId, after: { code, lines: o.priceOverrides } }));
      }
      if (planned.overrideReasons.length) {
        stmts.push(auditStmt(c, { action: "order.self_approve", entity: "order", entityId: orderId, after: { reasons: planned.overrideReasons, total: o.total }, reason: body.overrideReason }));
      }
      stmts.push(
        auditStmt(c, {
          action: "order.checkout",
          entity: "order",
          entityId: orderId,
          after: { code, total: o.total, discount: o.totalDiscount, lines: o.lines.length, batch: true, paymentMode: body.paymentMode, addressId: o.addressId, ...(invCode ? { credit: { amount: o.total, customerId: customer.id, invoice: invCode } } : {}) },
        }),
      );
    }

    // Nhớ ghép cột / tên riêng theo khách nếu gọi từ luồng nhập hàng loạt
    for (const r of body.columnsToRemember ?? []) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO customer_column_map(customer_id, column_norm, address_id, column_label, updated_by) VALUES (?,?,?,?,?)
             ON CONFLICT(customer_id, column_norm) DO UPDATE SET address_id = excluded.address_id, column_label = excluded.column_label, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
          )
          .bind(customer.id, normName(r.columnNorm) || r.columnNorm, r.addressId, r.columnLabel ?? null, user.id),
      );
    }
    const usedProducts = new Set(allProductIds);
    const aliases = (body.aliasesToRemember ?? []).filter((a) => usedProducts.has(a.productId));
    if (aliases.length) {
      stmts.push(...rememberAliasStmts(db, customer.id, user.id, aliases, new Date().toISOString()));
      stmts.push(auditStmt(c, { action: "customer_alias.remember", entity: "customer", entityId: customer.id, after: { batchOrders: orderCodes, aliases: aliases.map((a) => ({ alias: a.alias, productId: a.productId, unit: a.unit ?? null })) } }));
    }
    if (body.unmatchedNames?.length) {
      stmts.push(...unmatchedStmts(db, customer.id, body.unmatchedNames, new Date().toISOString()));
    }

    await db.batch(stmts);
  };

  try {
    try {
      await commit();
    } catch (e) {
      if (!isCheckFail(e)) throw e;
      planned = await planBatch(); // tồn vừa đổi: phân bổ lại 1 lần
      await commit();
    }
  } catch (e) {
    await cancelDrafts();
    if (shift && /state_changed/.test(String((e as Error)?.message)) && !(await db.prepare(`SELECT 1 AS x FROM shifts WHERE id = ? AND status = 'open'`).bind(shift.id).first())) {
      throw conflict("shift_closed", "Ca bán hàng vừa được chốt — mở ca mới để bán");
    }
    if (isCheckFail(e)) throw conflict("insufficient_stock", "Không đủ tồn khả dụng (tồn vừa thay đổi), vui lòng thử lại");
    throw e;
  }

  return c.json(
    {
      replay: false,
      paymentMode: body.paymentMode,
      total: built.reduce((s, o) => s + o.total, 0),
      orders: built.map((o, i) => ({
        id: draftIds[i],
        code: orderCodes[i],
        addressId: o.addressId,
        total: o.total,
        invoiceCode: invCodes[i],
      })),
    },
    201,
  );
});

// ===================== Điền giá cho dòng chờ giá (0đ) =====================

posUnifiedRoutes.post("/orders/:id/set-prices", async (c) => {
  const role = c.get("user").role;
  if (!can(role, "sales.price_edit")) {
    throw forbidden("price_override_forbidden", "Điền giá cho đơn chờ giá cần quyền Sửa giá bán (chủ cửa hàng hoặc quản lý)");
  }
  const db = c.env.DB;
  const user = c.get("user");
  const oid = Number(c.req.param("id"));
  if (!Number.isInteger(oid) || oid <= 0) throw notFound("order_not_found", "Không tìm thấy đơn hàng");

  const b = await parseBody(
    c,
    z.object({
      lines: z
        .array(
          z
            .object({
              orderLineId: z.number().int().positive(),
              unitPrice: z.number().int().positive().max(MAX_VND).optional(), // VND / đơn vị chính
              unitPricePerUnit: z.number().int().positive().max(MAX_VND).optional(), // VND / đơn vị bán của dòng (ol.unit)
            })
            .refine((x) => x.unitPrice != null || x.unitPricePerUnit != null, { message: "Cần nhập đơn giá" }),
        )
        .min(1)
        .max(200),
    }),
  );
  if (new Set(b.lines.map((l) => l.orderLineId)).size !== b.lines.length) {
    throw new AppError(422, "duplicate_line", "Một dòng chỉ điền giá một lần");
  }

  const o = await db.prepare(`SELECT * FROM orders WHERE id = ? AND kind = 'sale'`).bind(oid).first<any>();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  if (o.status === "cancelled") throw conflict("order_not_editable", "Đơn đã huỷ", { status: o.status });
  const done = o.status === "completed";
  if (done) {
    await assertPeriodOpen(db, new Date(), "điền giá đơn hàng");
    if (o.completed_at) await assertPeriodOpen(db, o.completed_at, "giá của đơn đã hoàn tất");
  }

  const isB2b = o.channel === "b2b";
  const { results: rows } = await db
    .prepare(
      `SELECT ol.*, p.name AS product_name, p.base_unit,
              COALESCE(CASE WHEN ol.unit = p.base_unit THEN 1000 ELSE (SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = ol.product_id AND pu.unit = ol.unit) END, 1000) AS factor_milli,
              COALESCE((SELECT SUM(dl.delivered_milli) FROM delivery_lines dl WHERE dl.order_line_id = ol.id), 0) AS delivered,
              COALESCE((SELECT -SUM(il.qty_milli) FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id
                         WHERE il.order_line_id = ol.id AND i.kind = 'adjustment' AND i.status = 'open' AND il.qty_milli < 0), 0) AS b2b_returned,
              COALESCE((SELECT SUM(rl.qty_milli) FROM order_lines rl JOIN orders ro ON ro.id = rl.order_id
                         WHERE rl.original_line_id = ol.id AND ro.kind = 'return' AND ro.status = 'completed'), 0) AS pos_returned
         FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id = ? AND ol.id ${IN_J}`,
    )
    .bind(oid, jarr(b.lines.map((l) => l.orderLineId)))
    .all<any>();
  const byId = new Map(rows.map((r) => [r.id as number, r]));
  for (const x of b.lines) {
    const l = byId.get(x.orderLineId);
    if (!l) throw new AppError(422, "line_not_in_order", "Dòng không thuộc đơn", { orderLineId: x.orderLineId });
    if (l.unit_price !== 0) throw conflict("line_has_price", `Dòng ${l.product_name} đã có giá`, { orderLineId: l.id });
  }

  const costs = await costMaps(db, [...new Set(rows.map((r) => r.product_id as number))]);
  const minMarginBp = await getSettingInt(db, "prices.min_margin_bp", 800);
  const canApprove = can(role, "approvals.decide") || can(role, "b2b.approve");

  const stmts: D1PreparedStatement[] = [assertStmt(db, "order.set_price.status", `SELECT status = ? FROM orders WHERE id = ?`, [o.status, oid])];
  const invLines: { orderLineId: number; productId: number; description: string; unit: string; qtyMilli: number; unitPrice: number; amount: number; vatRateBp: number; vatAmount: number }[] = [];
  let dSub = 0;
  let dVat = 0;
  const changes: { orderLineId: number; productId: number; unitPrice: number; qtyMilli: number; amount: number; vatAmount: number }[] = [];

  for (const x of b.lines) {
    const l = byId.get(x.orderLineId)!;
    const factor = Number(l.factor_milli) || 1000;
    const baseUnitPrice = x.unitPricePerUnit != null ? (factor === 1000 ? x.unitPricePerUnit : Math.round((x.unitPricePerUnit * 1000) / factor)) : x.unitPrice!;
    const cost = costs.avg.get(l.product_id) ?? costs.last.get(l.product_id) ?? null;
    const floor = cost == null ? null : Math.ceil((cost * (10000 + minMarginBp)) / 10000);
    if (cost != null && (baseUnitPrice < cost || (minMarginBp > 0 && baseUnitPrice < floor!)) && !canApprove) {
      const showCost = can(role, "prices.view_cost");
      throw new AppError(
        403,
        "price_below_margin",
        showCost ? `Giá ${l.product_name} thấp hơn giá vốn + biên lãi tối thiểu (tối thiểu ${floor})` : "Giá nhập tay thấp hơn mức tối thiểu cho phép — cần quyền duyệt",
        { orderLineId: l.id, ...(showCost ? { cost, minPrice: floor } : {}) },
      );
    }
    const qty = isB2b ? (done ? Math.max(0, l.delivered - l.b2b_returned) : l.qty_milli) : Math.max(0, l.qty_milli - l.pos_returned);
    const amount = x.unitPricePerUnit != null ? Math.round((x.unitPricePerUnit * qty) / factor) : lineAmount(baseUnitPrice, qty);
    const vat = vatAmountOf(amount, l.vat_rate_bp ?? 0);
    const storedLineTotal = isB2b ? amount : amount + vat;
    dSub += amount - (isB2b ? l.line_total : l.line_total - (l.vat_amount ?? 0));
    dVat += vat - (l.vat_amount ?? 0);
    stmts.push(
      assertStmt(db, "order.set_price.line", `SELECT unit_price = 0 FROM order_lines WHERE id = ?`, [l.id]),
      db.prepare(`UPDATE order_lines SET unit_price = ?, line_total = ?, vat_amount = ? WHERE id = ?`).bind(baseUnitPrice, storedLineTotal, vat, l.id),
    );
    if (done && amount > 0) {
      invLines.push({
        orderLineId: l.id, productId: l.product_id, description: `Bổ sung giá: ${l.product_name}`,
        unit: l.base_unit, qtyMilli: qty, unitPrice: baseUnitPrice, amount, vatRateBp: l.vat_rate_bp ?? 0, vatAmount: vat,
      });
    }
    changes.push({ orderLineId: l.id, productId: l.product_id, unitPrice: baseUnitPrice, qtyMilli: qty, amount, vatAmount: vat });
  }

  const dTotal = dSub + dVat;
  stmts.push(db.prepare(`UPDATE orders SET subtotal = subtotal + ?, total = total + ? WHERE id = ?`).bind(dSub, dTotal, oid));

  let invCode: string | null = null;
  let needKick = false;
  if (done && dTotal > 0) {
    const orig = await db
      .prepare(`SELECT id, code, due_date, customer_id, einvoice_status FROM invoices WHERE order_id = ? AND kind = 'sale' AND status = 'open' ORDER BY id LIMIT 1`)
      .bind(oid)
      .first<{ id: number; code: string; due_date: string; customer_id: number | null; einvoice_status: string }>();

    if (isB2b) {
      if (!orig) throw conflict("not_invoiced", "Đơn đã giao nhưng không tìm thấy hoá đơn gốc");
      if (invLines.length) {
        const inv = await invoiceStmts(c, { kind: "adjustment", customerId: o.customer_id, orderId: oid, originalInvoiceId: orig.id, dueDate: orig.due_date, lines: invLines, note: `Bổ sung giá cho đơn ${o.code} (phiếu chờ giá)` });
        stmts.push(...inv.stmts);
        invCode = inv.code;
        needKick = true;
      }
    } else if (o.customer_id) {
      const cu = await db.prepare(`SELECT id, name, tax_code, email, billing_address, payment_terms_days FROM customers WHERE id = ?`).bind(o.customer_id).first<any>();
      if (orig) {
        if (orig.einvoice_status === "issued" && invLines.length) {
          const inv = await invoiceStmts(c, { kind: "adjustment", customerId: o.customer_id, orderId: oid, originalInvoiceId: orig.id, dueDate: orig.due_date, lines: invLines, note: `Bổ sung giá cho đơn ${o.code}` });
          stmts.push(...inv.stmts);
          invCode = inv.code;
          needKick = true;
        } else {
          invCode = await nextCode(db, "HDB");
          stmts.push(
            creditPositiveAdjustmentStmt(db, {
              code: invCode, original: { id: orig.id, due_date: orig.due_date }, orderId: oid,
              customerId: o.customer_id, customerName: cu?.name ?? null, subtotal: dSub, vatAmount: dVat, total: dTotal,
              userId: user.id, note: `Bổ sung giá cho đơn ${o.code}`,
            }),
          );
        }
        stmts.push(db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, status) VALUES (?, 'credit', ?, NULL, 'confirmed')`).bind(oid, dTotal));
      } else {
        // Đơn 0đ ban đầu chưa có hoá đơn ghi nợ → lập hoá đơn ghi nợ mới cho phần giá vừa điền
        const creditCfg = await creditSettings(db);
        const terms = creditTermsDays(cu?.payment_terms_days, creditCfg.defaultTermsDays);
        const addr = o.address_id ? await db.prepare(`SELECT address FROM customer_addresses WHERE id = ?`).bind(o.address_id).first<{ address: string | null }>() : null;
        invCode = await nextCode(db, "HDB");
        stmts.push(
          db.prepare(`INSERT INTO payments(order_id, method, amount, fund_id, status) VALUES (?, 'credit', ?, NULL, 'confirmed')`).bind(oid, dTotal),
          creditInvoiceStmt(db, {
            code: invCode, orderId: oid, customerId: o.customer_id, customerName: cu?.name ?? null, amount: dTotal, addressId: o.address_id ?? null,
            buyerTaxCode: cu?.tax_code ?? null, buyerAddress: cu?.billing_address ?? addr?.address ?? null, buyerEmail: cu?.email ?? null,
            termsDays: terms, userId: user.id, note: `Bổ sung giá cho đơn ${o.code}`,
          }),
        );
      }
    }
  }

  stmts.push(
    auditStmt(c, {
      action: "order.set_prices",
      entity: "order",
      entityId: oid,
      before: { status: o.status, subtotal: o.subtotal, total: o.total },
      after: { code: o.code, lines: changes, invoice: invCode },
    }),
  );
  await db.batch(stmts);
  if (needKick && invCode) {
    const inv = await db.prepare(`SELECT id FROM invoices WHERE code = ?`).bind(invCode).first<{ id: number }>();
    try { if (inv) await kickJobs(c.env, "invoice", inv.id); } catch { /* cron sẽ quét lại */ }
  }
  return c.json({ ...(await getOrderFull(c, oid)), priceAdjustment: invCode ? { code: invCode } : null });
});

// ===================== Xuất HĐĐT theo yêu cầu cho mọi đơn đã hoàn tất =====================

posUnifiedRoutes.post("/orders/:id/issue-invoice", requirePerm("invoices.issue"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const oid = Number(c.req.param("id"));
  if (!Number.isInteger(oid) || oid <= 0) throw notFound("order_not_found", "Không tìm thấy đơn hàng");

  const o = await db.prepare(`SELECT * FROM orders WHERE id = ? AND kind = 'sale'`).bind(oid).first<any>();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  if (o.status !== "completed") throw conflict("order_not_completed", "Chỉ xuất HĐĐT cho đơn bán đã hoàn tất");

  const oLines = (
    await db
      .prepare(`SELECT ol.*, p.name AS product_name, p.base_unit FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id = ? ORDER BY ol.id`)
      .bind(oid)
      .all<any>()
  ).results;
  if (!oLines.length) throw new AppError(422, "empty_order", "Đơn hàng không có dòng hàng");
  if (oLines.some((l) => l.unit_price === 0)) {
    throw new AppError(422, "has_pending_price", "Đơn còn dòng chờ giá (0đ) — điền giá trước khi xuất HĐĐT");
  }
  const oCharges = (await db.prepare(`SELECT name, amount FROM order_charges WHERE order_id = ? ORDER BY id`).bind(oid).all<{ name: string; amount: number }>()).results;

  const cu = o.customer_id
    ? await db.prepare(`SELECT id, name, tax_code, email, billing_address, payment_terms_days FROM customers WHERE id = ?`).bind(o.customer_id).first<any>()
    : null;
  const addr = o.address_id
    ? await db.prepare(`SELECT address, print_title, print_note FROM customer_addresses WHERE id = ?`).bind(o.address_id).first<{ address: string | null; print_title: string | null; print_note: string | null }>()
    : null;

  const existing = await db
    .prepare(`SELECT * FROM invoices WHERE order_id = ? AND kind = 'sale' AND status = 'open' ORDER BY id LIMIT 1`)
    .bind(oid)
    .first<any>();

  if (existing && existing.einvoice_status === "issued") {
    throw conflict("already_issued", "Hoá đơn của đơn này đã được phát hành điện tử");
  }

  const isB2b = o.channel === "b2b";
  const builtInvLines = [
    ...oLines.map((l) => {
      const vatAmt = l.vat_amount ?? 0;
      const amt = isB2b ? l.line_total : l.line_total - vatAmt;
      return {
        orderLineId: l.id as number | null,
        productId: l.product_id as number | null,
        description: l.product_name as string,
        unit: l.base_unit as string,
        qtyMilli: l.qty_milli as number,
        unitPrice: l.unit_price as number,
        amount: amt,
        vatRateBp: l.vat_rate_bp ?? 0,
        vatAmount: vatAmt,
      };
    }),
    ...oCharges.map((ch) => ({
      orderLineId: null as number | null,
      productId: null as number | null,
      description: ch.name,
      unit: "lần",
      qtyMilli: 1000,
      unitPrice: ch.amount,
      amount: ch.amount,
      vatRateBp: 0,
      vatAmount: 0,
    })),
  ];

  const subtotal = builtInvLines.reduce((s, l) => s + l.amount, 0);
  const vatAmount = builtInvLines.reduce((s, l) => s + l.vatAmount, 0);
  const total = subtotal + vatAmount;
  const allRates = [...new Set(builtInvLines.map((l) => l.vatRateBp))];
  const vatBp = allRates.length === 1 ? allRates[0] : 0;

  let invId: number;
  let invCode: string;

  if (existing) {
    invId = existing.id;
    invCode = existing.code;
    const hasLines = (await db.prepare(`SELECT COUNT(*) n FROM invoice_lines WHERE invoice_id = ?`).bind(invId).first<{ n: number }>())!.n > 0;
    const pendingJob = await db
      .prepare(`SELECT id FROM integration_jobs WHERE ref_type='invoice' AND ref_id=? AND type='einvoice.issue' AND status IN ('queued','running')`)
      .bind(invId)
      .first();
    const stmts: D1PreparedStatement[] = [
      assertStmt(db, "order.issue_invoice.existing", `SELECT status = 'open' AND einvoice_status <> 'issued' FROM invoices WHERE id = ?`, [invId]),
    ];
    if (!hasLines) {
      // Nâng cấp hoá đơn ghi nợ POS lên hoá đơn thuế đầy đủ dòng, giữ nguyên số công nợ: total - paid_at_sale = existing.total
      const paidAtSale = Math.max(0, total - existing.total);
      stmts.push(
        db
          .prepare(
            `UPDATE invoices
                SET subtotal = ?, vat_rate_bp = ?, vat_amount = ?, total = ?, paid_at_sale = ?, vat_by_line = 1,
                    buyer_name = COALESCE(?, buyer_name), buyer_tax_code = COALESCE(?, buyer_tax_code),
                    buyer_address = COALESCE(?, buyer_address), buyer_email = COALESCE(?, buyer_email),
                    print_title = COALESCE(?, print_title), print_note = COALESCE(?, print_note),
                    einvoice_status = 'queued', einvoice_error = NULL
              WHERE id = ? AND einvoice_status <> 'issued'`,
          )
          .bind(
            subtotal, vatBp, vatAmount, total, paidAtSale,
            cu?.name ?? existing.buyer_name ?? null, cu?.tax_code ?? null, cu?.billing_address ?? addr?.address ?? null, cu?.email ?? null,
            addr?.print_title ?? null, addr?.print_note ?? null, invId,
          ),
        ...builtInvLines.map((l) =>
          db
            .prepare(`INSERT INTO invoice_lines(invoice_id, order_line_id, product_id, description, unit, qty_milli, unit_price, amount, vat_rate_bp, vat_amount) VALUES (?,?,?,?,?,?,?,?,?,?)`)
            .bind(invId, l.orderLineId, l.productId, l.description, l.unit, l.qtyMilli, l.unitPrice, l.amount, l.vatRateBp, l.vatAmount),
        ),
      );
    } else {
      stmts.push(db.prepare(`UPDATE invoices SET einvoice_status = 'queued', einvoice_error = NULL WHERE id = ? AND einvoice_status <> 'issued'`).bind(invId));
    }
    if (!pendingJob) stmts.push(enqueueJobByInvoiceCode(db, "einvoice.issue", invCode));
    stmts.push(auditStmt(c, { action: "invoice.einvoice_request", entity: "invoice", entityId: invCode, after: { orderId: oid, einvoiceStatus: "queued", upgraded: !hasLines } }));
    await db.batch(stmts);
  } else {
    // Đơn đã thanh toán ngay (không có hoá đơn nợ): tạo hoá đơn thuế với paid_at_sale = total → công nợ = 0
    await assertPeriodOpen(db, new Date(), "xuất hoá đơn điện tử");
    invCode = await nextCode(db, "HDB");
    const issueDate = vnDate();
    const buyerName = cu?.name ?? o.receiver_name ?? "Khách lẻ";
    const buyerAddr = cu?.billing_address ?? addr?.address ?? o.ship_address ?? null;
    await db.batch([
      assertStmt(db, "order.issue_invoice.none", `SELECT NOT EXISTS (SELECT 1 FROM invoices WHERE order_id = ? AND kind = 'sale' AND status = 'open')`, [oid]),
      db
        .prepare(
          `INSERT INTO invoices(code, kind, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, paid_at_sale,
                                einvoice_status, buyer_name, buyer_tax_code, buyer_address, buyer_email, note, created_by, vat_by_line, address_id, print_title, print_note)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,'queued',?,?,?,?,?,?,1,?,?,?)`,
        )
        .bind(
          invCode, "sale", o.customer_id ?? null, oid, issueDate, issueDate, subtotal, vatBp, vatAmount, total, total,
          buyerName, cu?.tax_code ?? null, buyerAddr, cu?.email ?? null, `Xuất HĐĐT cho đơn ${o.code}`, user.id,
          o.address_id ?? null, addr?.print_title ?? null, addr?.print_note ?? null,
        ),
      ...builtInvLines.map((l) =>
        db
          .prepare(
            `INSERT INTO invoice_lines(invoice_id, order_line_id, product_id, description, unit, qty_milli, unit_price, amount, vat_rate_bp, vat_amount)
             VALUES ((SELECT id FROM invoices WHERE code = ?), ?,?,?,?,?,?,?,?,?)`,
          )
          .bind(invCode, l.orderLineId, l.productId, l.description, l.unit, l.qtyMilli, l.unitPrice, l.amount, l.vatRateBp, l.vatAmount),
      ),
      enqueueJobByInvoiceCode(db, "einvoice.issue", invCode),
      auditStmt(c, { action: "invoice.create", entity: "invoice", entityId: invCode, after: { orderId: oid, total, paidAtSale: total, einvoiceStatus: "queued" } }),
    ]);
    invId = (await db.prepare(`SELECT id FROM invoices WHERE code = ?`).bind(invCode).first<{ id: number }>())!.id;
  }

  try { await kickJobs(c.env, "invoice", invId); } catch { /* cron sẽ quét lại */ }

  const out = await db
    .prepare(`SELECT id, code, subtotal, vat_amount, total, paid_at_sale, einvoice_status, einvoice_no, ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i WHERE i.id = ?`)
    .bind(invId)
    .first<any>();
  return c.json(
    {
      id: out.id,
      code: out.code,
      subtotal: out.subtotal,
      vatAmount: out.vat_amount,
      total: out.total,
      paidAtSale: out.paid_at_sale,
      outstanding: Math.max(0, out.os),
      einvoiceStatus: out.einvoice_status,
      einvoiceNo: out.einvoice_no,
    },
    202,
  );
});

// ===================== In hàng loạt hoá đơn A4 (mẫu gọn PR #118) =====================

posUnifiedRoutes.post("/orders/print", requirePerm("orders.view"), async (c) => {
  const b = await parseBody(c, z.object({ orderIds: z.array(z.number().int().positive()).min(1).max(100) }));
  const r = await renderOrdersPdf(c.env, b.orderIds);
  return new Response(r.bytes as unknown as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="hoa-don-${vnDate()}.pdf"`,
      "x-print-count": String(r.count),
      "x-print-skipped": String(r.skipped),
      "cache-control": "no-store",
    },
  });
});
