import type { Ctx } from "./b2b-orders";
import { assertDeliveryWindow, assertDiscountAllowed, cancelOrderStmts, confirmOrderFlow, DATE_RE, spreadOrderDiscount, loadCustomerForOrder, orderInsertStmts, orderTotals, priceLines, priceOverrideAudit, storeIdOf, type LineIn, type PricedLine } from "./b2b-orders";
import { AppError, conflict, notFound } from "../lib/errors";
import { can } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { vnDate } from "../lib/time";
import { checkCredit, customerDebtStatus, OPEN_B2B_STATUSES } from "./debt";
import { assertStmt } from "./guard";
import { normName } from "./sheet-parse";
import { b2bPricesFor } from "./pricing";
import { rememberAliasStmts, unmatchedStmts, type AliasToRemember } from "./name-aliases";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Lô nhiều đơn sỉ (mỗi chi nhánh một đơn) — docs/ZALO-ORDER.md mục 9.
 *
 * Tính nguyên tử: toàn bộ lô (import_batches + N đơn + dòng đơn + ghi nhớ ghép cột + duyệt hạn mức nếu cần + audit) nằm trong MỘT
 * `db.batch`. D1 không giới hạn số câu lệnh của một batch (chỉ giới hạn kích thước/thời gian), nên ta chặn ở tầng API:
 * tối đa BATCH_MAX_ORDERS đơn và BATCH_MAX_LINES dòng hàng cả lô (40 chi nhánh × 200 hàng của bảng đầu vào → 8000 ô, nhưng chỉ
 * ô ≠ 0 mới thành dòng đơn; quá giới hạn → 422 `batch_too_large`, không bao giờ tách lô thành nhiều batch để giữ nguyên tử).
 * Giữ hàng (FEFO, phần thiếu → PO tự động) chạy SAU khi lô đã tạo, từng đơn bằng `confirmOrderFlow` như đơn sỉ thường.
 */
export const BATCH_MAX_ORDERS = 60;
export const BATCH_MAX_LINES = 2000;

export interface BatchOrderIn {
  addressId: number;
  lines: { productId: number; unit: string; qty: number; vatRateBp?: number | null; discountBp?: number; note?: string | null;
    /** Chỉ dùng khi hàng CHƯA có giá bán sỉ (giá gợi ý từ giá nhập, hoặc giá người có quyền duyệt nhập tay) — xem keepPriceOnlyIfNoList. */
    unitPrice?: number }[];
  /** Màn tạo đơn sỉ (Lưu tất cả): từng đơn có khung giờ, ghi chú, chiết khấu cả đơn + lý do như đơn lẻ. */
  deliveryWindow?: string; note?: string; orderDiscount?: number; discountReason?: string;
}
export interface BatchInput {
  customerId: number;
  deliveryDate: string;
  source: "sheet" | "image" | "chat";
  clientUuid: string;
  orders: BatchOrderIn[];
  columnsToRemember?: { columnNorm: string; columnLabel?: string; addressId: number | null }[];
  /** xác nhận tạo lô mới dù cùng khách + ngày giao đã có lô */
  allowDuplicate?: boolean;
  /** tên khách gọi → sản phẩm nhân viên đã chọn: nhớ thành tên riêng của khách (cùng batch tạo lô). */
  aliasesToRemember?: AliasToRemember[];
  /** tên hệ thống chưa nhận ra ngay từ đầu: gom vào "Tên chưa nhận ra". */
  unmatchedNames?: string[];
  /** N15: chi nhánh đã có đơn mở cùng ngày giao — 'new' (mặc định) vẫn tạo đơn mới, 'skip' bỏ chi nhánh đó. Cộng thêm vào đơn cũ: dùng PUT /b2b/orders/:id. */
  branchDuplicate?: "new" | "skip";
}

/** Đơn mở (chưa giao xong) của khách mẹ theo chi nhánh + ngày giao (N11/N15). */
export async function branchDuplicates(db: D1Database, customerId: number, deliveryDate: string, addressIds: number[]) {
  if (!addressIds.length) return [] as { addressId: number; orderId: number; orderCode: string; status: string; total: number }[];
  const { results } = await db
    .prepare(
      `SELECT o.address_id, o.id, o.code, o.status, o.total FROM orders o
        WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.delivery_date = ? AND o.status IN ('draft','new','confirmed','preparing')
          AND o.address_id ${IN_J} ORDER BY o.id`,
    )
    .bind(customerId, deliveryDate, jarr(addressIds))
    .all<any>();
  return results.map((r) => ({ addressId: r.address_id as number, orderId: r.id as number, orderCode: r.code as string, status: r.status as string, total: r.total as number }));
}

/** Cộng dồn các dòng giống hệt nhau (cùng sản phẩm, đơn vị, thuế, chiết khấu, ghi chú) trong một đơn. */
function mergeLines(lines: BatchOrderIn["lines"]): LineIn[] {
  const m = new Map<string, LineIn>();
  for (const l of lines) {
    const k = `${l.productId}|${l.unit}|${l.vatRateBp ?? "d"}|${l.discountBp ?? 0}|${l.note?.trim() ?? ""}|${l.unitPrice ?? ""}`;
    const cur = m.get(k);
    if (cur) cur.qty = Math.round((cur.qty + l.qty) * 1000) / 1000;
    else m.set(k, { productId: l.productId, unit: l.unit, qty: l.qty, ...(l.vatRateBp !== undefined ? { vatRateBp: l.vatRateBp } : {}), ...(l.discountBp ? { discountBp: l.discountBp } : {}), ...(l.note?.trim() ? { note: l.note.trim() } : {}), ...(l.unitPrice != null ? { unitPrice: l.unitPrice } : {}) });
  }
  return [...m.values()];
}

/**
 * Người không có quyền sửa giá bán: giá client gửi bị BỎ khi hàng đã có giá bán sỉ cho khách này, chỉ giữ khi hàng chưa có giá
 * (no_price) — khi đó priceLines áp cùng luật như đơn lẻ: đúng giá gợi ý từ giá nhập. Người có sales.price_edit: giữ giá sửa tay
 * (priceLines kiểm giá vốn / biên lãi tối thiểu, dưới mức cần b2b.approve).
 */
async function keepPriceOnlyIfNoList(db: D1Database, customer: { id: number; customer_group_id: number | null }, lines: LineIn[], canEditPrice: boolean): Promise<LineIn[]> {
  const withPrice = lines.filter((l) => l.unitPrice != null).map((l) => l.productId);
  // người có quyền sửa giá bán (sales.price_edit): giữ giá sửa tay, priceLines kiểm quyền + giá vốn / biên lãi như đơn lẻ
  if (!withPrice.length || canEditPrice) return lines;
  // hàng có bảng giá (kể cả Giá chung đã được giá gợi ý thay) → bỏ giá máy khách gửi, priceLines tự lấy
  const { prices, general } = await b2bPricesFor(db, { productIds: withPrice, customerGroupId: customer.customer_group_id, customerId: customer.id });
  return lines.map((l) => {
    if (l.unitPrice == null || !(prices.has(l.productId) || general.has(l.productId))) return l;
    const { unitPrice: _bo, ...rest } = l;
    return rest;
  });
}

const OPEN_STATUS_SQL = OPEN_B2B_STATUSES.map((s) => `'${s}'`).join(",");
/** Cùng cách tính với openB2bExposure (excludeOrderId = 0): dùng làm chốt chặn đồng thời trong batch tạo lô. */
const EXPOSURE_SQL = `SELECT COALESCE(SUM(o.total), 0) FROM orders o
  WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status IN (${OPEN_STATUS_SQL})
    AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open')`;

export async function batchesOfDay(db: D1Database, customerId: number, deliveryDate: string) {
  return (
    await db
      .prepare(`SELECT id, order_count, total, status, source, created_at FROM import_batches WHERE customer_id = ? AND delivery_date = ? AND status <> 'cancelled' ORDER BY created_at DESC`)
      .bind(customerId, deliveryDate)
      .all<any>()
  ).results;
}

export interface BatchResult {
  batchId: string;
  replay: boolean;
  creditBlocked: boolean;
  approvalId: number | null;
  total: number;
  orders: { id: number; code: string; addressId: number; status: string; total: number; error?: string }[];
  /** N15: chi nhánh đã có đơn mở cùng ngày giao (kể cả khi vẫn tạo) và chi nhánh bị bỏ qua. */
  duplicates?: { addressId: number; orderId: number; orderCode: string; status: string; total: number }[];
  skipped?: number[];
}

export async function createBatch(c: Ctx, input: BatchInput): Promise<BatchResult> {
  const db = c.env.DB;
  const user = c.get("user");

  const dup = await db.prepare(`SELECT id FROM import_batches WHERE client_uuid = ?`).bind(input.clientUuid).first<{ id: string }>();
  if (dup) return { ...(await batchSummary(db, dup.id)), replay: true };

  if (!DATE_RE.test(input.deliveryDate) || input.deliveryDate < vnDate())
    throw new AppError(422, "invalid_delivery_date", "Ngày giao không hợp lệ (phải từ hôm nay trở đi, dạng YYYY-MM-DD)");
  let orders = input.orders.filter((o) => o.lines.length > 0);
  if (!orders.length) throw new AppError(422, "empty_batch", "Chưa có chi nhánh nào có hàng để tạo đơn");
  const duplicates = await branchDuplicates(db, input.customerId, input.deliveryDate, orders.map((o) => o.addressId));
  const skipped = input.branchDuplicate === "skip" ? [...new Set(duplicates.map((d) => d.addressId))] : [];
  if (skipped.length) {
    orders = orders.filter((o) => !skipped.includes(o.addressId));
    if (!orders.length) throw new AppError(422, "all_duplicates", "Mọi chi nhánh đã có đơn cùng ngày giao, không còn gì để tạo", { duplicates });
  }
  const addrIds = orders.map((o) => o.addressId);
  if (new Set(addrIds).size !== addrIds.length) throw new AppError(422, "duplicate_address", "Mỗi chi nhánh chỉ được một đơn trong lô");
  const lineCount = orders.reduce((s, o) => s + o.lines.length, 0);
  if (orders.length > BATCH_MAX_ORDERS || lineCount > BATCH_MAX_LINES)
    throw new AppError(422, "batch_too_large", `Lô quá lớn: tối đa ${BATCH_MAX_ORDERS} đơn và ${BATCH_MAX_LINES} dòng hàng`);

  const customer = await loadCustomerForOrder(db, input.customerId, addrIds[0]);
  for (const a of addrIds.slice(1)) await loadCustomerForOrder(db, input.customerId, a);

  if (!input.allowDuplicate) {
    const same = await batchesOfDay(db, input.customerId, input.deliveryDate);
    if (same.length)
      throw conflict("duplicate_batch", "Khách này đã có lô đơn cho ngày giao này", {
        batches: same.map((b) => ({ id: b.id, orderCount: b.order_count, total: b.total, status: b.status, source: b.source, createdAt: b.created_at })),
      });
  }

  // giá + quy đổi tính ở server như đơn sỉ thường (priceLines); giá client chỉ nhận theo luật sửa giá (keepPriceOnlyIfNoList)
  // Một đơn lỗi (giá, chiết khấu, khung giờ…) làm hỏng cả lô, nhưng lỗi nói rõ chi nhánh nào để màn tạo đơn nhảy đúng tab.
  const priced: { addressId: number; items: PricedLine[]; total: number; subtotal: number; note?: string; deliveryWindow?: string; discountReason?: string }[] = [];
  for (const o of orders) {
    try {
      await assertDeliveryWindow(db, o.deliveryWindow);
      const items = spreadOrderDiscount(await priceLines(c, customer, await keepPriceOnlyIfNoList(db, customer, mergeLines(o.lines), can(user.role, "sales.price_edit"))), o.orderDiscount ?? 0);
      await assertDiscountAllowed(c, items, o.discountReason);
      const t = orderTotals(items);
      priced.push({ addressId: o.addressId, items, total: t.total, subtotal: t.subtotal, note: o.note, deliveryWindow: o.deliveryWindow, discountReason: o.discountReason });
    } catch (e) {
      if (e instanceof AppError) throw new AppError(e.status, e.code, e.message, { ...((e.details as object) ?? {}), addressId: o.addressId });
      throw e;
    }
  }
  const batchTotal = priced.reduce((s, p) => s + p.total, 0);

  // Hạn mức công nợ (EC-23) kiểm trên TỔNG cả lô: dư nợ + đơn đang mở + cả lô
  const chk = await checkCredit(db, input.customerId, batchTotal);
  const exposure = chk.openOrders;

  const batchId = await nextCode(db, "LO");
  const storeId = await storeIdOf(c);
  const coded = [] as { code: string; clientUuid: string; addressId: number; total: number; subtotal: number; items: PricedLine[]; note?: string; deliveryWindow?: string; discountReason?: string }[];
  for (const p of priced) coded.push({ code: await nextCode(db, "DS"), clientUuid: `${input.clientUuid}:${p.addressId}`, ...p });

  const stmts: D1PreparedStatement[] = [];
  if (chk.ok) {
    // đồng thời: tổng đơn đang mở của khách không đổi từ lúc kiểm → hai lô cùng lọt hạn mức không thể xảy ra
    stmts.push(assertStmt(db, "bulk.credit", `SELECT (${EXPOSURE_SQL}) = ?`, [input.customerId, exposure]));
  } else {
    stmts.push(
      db
        .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('order.credit_override','import_batch',?,?,?,?)`)
        .bind(batchId, JSON.stringify({ customerId: input.customerId, total: batchTotal, batchId, orderCount: coded.length, reasons: chk.reasons }), chk.reasons.join(","), user.id),
    );
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO import_batches(id, customer_id, delivery_date, source, client_uuid, order_count, total, status, approval_id, created_by)
         VALUES (?,?,?,?,?,?,?,?, ${chk.ok ? "NULL" : "(SELECT MAX(id) FROM approvals WHERE type='order.credit_override' AND ref_type='import_batch' AND ref_id = ?)"}, ?)`,
      )
      .bind(batchId, input.customerId, input.deliveryDate, input.source, input.clientUuid, coded.length, batchTotal, chk.ok ? "created" : "pending_approval", ...(chk.ok ? [] : [batchId]), user.id),
  );
  for (const o of coded)
    stmts.push(
      ...orderInsertStmts(db, {
        code: o.code, clientUuid: o.clientUuid, storeId, customerId: input.customerId, total: o.total, subtotal: o.subtotal, userId: user.id,
        addressId: o.addressId, deliveryDate: input.deliveryDate, importBatchId: batchId, items: o.items,
        note: o.note, deliveryWindow: o.deliveryWindow, discountReason: o.discountReason,
      }),
      ...priceOverrideAudit(c, o.code, o.items),
    );
  const remember = input.columnsToRemember ?? [];
  for (const r of remember) {
    if (r.addressId != null && !addrIds.includes(r.addressId)) await loadCustomerForOrder(db, input.customerId, r.addressId);
    stmts.push(
      db
        .prepare(
          `INSERT INTO customer_column_map(customer_id, column_norm, address_id, column_label, updated_by) VALUES (?,?,?,?,?)
           ON CONFLICT(customer_id, column_norm) DO UPDATE SET address_id = excluded.address_id, column_label = excluded.column_label, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        )
        .bind(input.customerId, normName(r.columnNorm) || r.columnNorm, r.addressId, r.columnLabel ?? null, user.id),
    );
  }
  // Nhập hàng loạt: nhớ tên riêng theo khách + gom tên chưa nhận ra — cùng batch (cùng commit / cùng rollback), có audit
  const usedProducts = new Set(priced.flatMap((p) => p.items.map((i) => i.productId)));
  const aliases = (input.aliasesToRemember ?? []).filter((a) => usedProducts.has(a.productId));
  if (aliases.length) {
    stmts.push(...rememberAliasStmts(db, input.customerId, user.id, aliases, new Date().toISOString()));
    stmts.push(auditStmt(c, { action: "customer_alias.remember", entity: "customer", entityId: input.customerId, after: { batch: batchId, aliases: aliases.map((a) => ({ alias: a.alias, productId: a.productId, unit: a.unit ?? null })) } }));
  }
  if (input.unmatchedNames?.length) stmts.push(...unmatchedStmts(db, input.customerId, input.unmatchedNames, new Date().toISOString()));
  stmts.push(
    auditStmt(c, {
      action: "bulk_batch.create", entity: "import_batch", entityId: batchId,
      after: { customerId: input.customerId, deliveryDate: input.deliveryDate, source: input.source, orders: coded.map((o) => o.code), total: batchTotal, creditBlocked: !chk.ok, reasons: chk.reasons },
    }),
  );
  try {
    await db.batch(stmts);
  } catch (e) {
    // hai yêu cầu cùng clientUuid chạy song song: batch của yêu cầu sau rollback (UNIQUE) → trả lô đã có
    const again = await db.prepare(`SELECT id FROM import_batches WHERE client_uuid = ?`).bind(input.clientUuid).first<{ id: string }>();
    if (again) return { ...(await batchSummary(db, again.id)), replay: true };
    throw e;
  }

  if (chk.ok) await confirmBatchOrders(c, batchId, null);
  return { ...(await batchSummary(db, batchId)), replay: false, duplicates, skipped };
}

/** Giữ hàng (FEFO / PO tự động) cho các đơn `new` của lô; lỗi từng đơn không làm hỏng lô (đơn đó ở lại `new`). */
export async function confirmBatchOrders(c: Ctx, batchId: string, approvalId: number | null) {
  const db = c.env.DB;
  const rows = (await db.prepare(`SELECT id FROM orders WHERE import_batch_id = ? AND status = 'new' ORDER BY id`).bind(batchId).all<{ id: number }>()).results;
  for (const r of rows) {
    try {
      await confirmOrderFlow(c, r.id, approvalId);
    } catch (e) {
      if (!(e instanceof AppError)) throw e; // lỗi nghiệp vụ (hết tồn khi tắt PO tự động, hạn mức…) → để đơn ở `new`, báo trong kết quả
    }
  }
}

async function batchSummary(db: D1Database, batchId: string): Promise<Omit<BatchResult, "replay">> {
  const b = await db.prepare(`SELECT * FROM import_batches WHERE id = ?`).bind(batchId).first<any>();
  if (!b) throw notFound("batch_not_found", "Không tìm thấy lô");
  const os = (await db.prepare(`SELECT id, code, address_id, status, total FROM orders WHERE import_batch_id = ? ORDER BY id`).bind(batchId).all<any>()).results;
  return {
    batchId, creditBlocked: b.status === "pending_approval", approvalId: b.approval_id ?? null, total: b.total,
    orders: os.map((o) => ({ id: o.id, code: o.code, addressId: o.address_id, status: o.status, total: o.total })),
  };
}

export async function loadBatch(db: D1Database, batchId: string) {
  const b = await db
    .prepare(
      `SELECT b.*, cu.name AS customer_name, u.full_name AS created_by_name, ap.status AS approval_status
         FROM import_batches b LEFT JOIN customers cu ON cu.id = b.customer_id LEFT JOIN users u ON u.id = b.created_by LEFT JOIN approvals ap ON ap.id = b.approval_id
        WHERE b.id = ?`,
    )
    .bind(batchId)
    .first<any>();
  if (!b) throw notFound("batch_not_found", "Không tìm thấy lô");
  const orders = (
    await db
      .prepare(
        `SELECT o.id, o.code, o.status, o.total, o.address_id, a.label AS address_label,
                (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id) AS line_count
           FROM orders o LEFT JOIN customer_addresses a ON a.id = o.address_id WHERE o.import_batch_id = ? ORDER BY o.id`,
      )
      .bind(batchId)
      .all<any>()
  ).results;
  const live = orders.filter((o) => o.status !== "cancelled");
  return {
    id: b.id, customerId: b.customer_id, customerName: b.customer_name, deliveryDate: b.delivery_date, source: b.source, status: b.status,
    orderCount: b.order_count, total: b.total, liveTotal: live.reduce((s, o) => s + o.total, 0), approvalId: b.approval_id, approvalStatus: b.approval_status ?? null,
    createdAt: b.created_at, createdByName: b.created_by_name,
    orders: orders.map((o) => ({ id: o.id, code: o.code, status: o.status, total: o.total, addressId: o.address_id, addressLabel: o.address_label, lineCount: o.line_count })),
  };
}

/** Các trạng thái đơn còn huỷ được khi chưa giao. */
const CANCELLABLE = ["new", "confirmed", "preparing"];

export async function cancelBatch(c: Ctx, batchId: string, reason: string) {
  const db = c.env.DB;
  const b = await db.prepare(`SELECT * FROM import_batches WHERE id = ?`).bind(batchId).first<any>();
  if (!b) throw notFound("batch_not_found", "Không tìm thấy lô");
  if (b.status === "cancelled") throw conflict("batch_cancelled", "Lô đã huỷ");
  const orders = (await db.prepare(`SELECT id, code, status FROM orders WHERE import_batch_id = ? ORDER BY id`).bind(batchId).all<any>()).results;
  const blocked = orders.filter((o) => o.status !== "cancelled" && !CANCELLABLE.includes(o.status));
  if (blocked.length)
    throw conflict("batch_has_delivered", "Lô đã có đơn giao hoặc đang giao, không huỷ cả lô được — huỷ từng đơn chưa giao ở màn Đơn sỉ", {
      orders: blocked.map((o) => ({ id: o.id, code: o.code, status: o.status })),
    });
  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "bulk.cancel", `SELECT status <> 'cancelled' FROM import_batches WHERE id = ?`, [batchId]),
  ];
  for (const o of orders.filter((x) => x.status !== "cancelled")) stmts.push(...(await cancelOrderStmts(c, o, reason)));
  stmts.push(
    db.prepare(`UPDATE import_batches SET status='cancelled' WHERE id = ?`).bind(batchId),
    db.prepare(`UPDATE approvals SET status='rejected', decision_note='Lô bị huỷ' WHERE type='order.credit_override' AND ref_type='import_batch' AND ref_id = ? AND status='pending'`).bind(batchId),
    auditStmt(c, { action: "bulk_batch.cancel", entity: "import_batch", entityId: batchId, before: { status: b.status }, after: { status: "cancelled", orders: orders.length }, reason }),
  );
  await db.batch(stmts);
  return loadBatch(db, batchId);
}

/** Chủ đã duyệt vượt hạn mức cho cả lô → giữ hàng toàn bộ đơn `new` của lô. */
export async function confirmBatch(c: Ctx, batchId: string) {
  const db = c.env.DB;
  const b = await db.prepare(`SELECT * FROM import_batches WHERE id = ?`).bind(batchId).first<any>();
  if (!b) throw notFound("batch_not_found", "Không tìm thấy lô");
  if (b.status === "cancelled") throw conflict("batch_cancelled", "Lô đã huỷ");
  if (b.status === "pending_approval") {
    const ap = b.approval_id ? await db.prepare(`SELECT status FROM approvals WHERE id = ?`).bind(b.approval_id).first<{ status: string }>() : null;
    if (ap?.status !== "approved") throw conflict("approval_pending", ap?.status === "rejected" ? "Chủ cửa hàng đã từ chối duyệt hạn mức cho lô này" : "Lô đang chờ chủ cửa hàng duyệt vượt hạn mức", { approvalId: b.approval_id, status: ap?.status ?? null });
  }
  await confirmBatchOrders(c, batchId, b.approval_id ?? null);
  const left = await db.prepare(`SELECT COUNT(*) n FROM orders WHERE import_batch_id = ? AND status = 'new'`).bind(batchId).first<{ n: number }>();
  if (b.status === "pending_approval" && !left?.n)
    await db.batch([db.prepare(`UPDATE import_batches SET status='created' WHERE id = ? AND status='pending_approval'`).bind(batchId), auditStmt(c, { action: "bulk_batch.confirm", entity: "import_batch", entityId: batchId })]);
  return loadBatch(db, batchId);
}

export async function creditPreview(db: D1Database, customerId: number) {
  const s = await customerDebtStatus(db, customerId);
  const chk = await checkCredit(db, customerId, 0);
  return { balance: s.balance, openOrders: chk.openOrders, creditLimit: s.creditLimit, overdueCount: s.overdueCount, available: s.creditLimit - s.balance - chk.openOrders };
}
