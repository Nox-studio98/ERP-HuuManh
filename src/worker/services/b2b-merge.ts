import { AppError, conflict } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { assertStmt } from "./guard";
import { orderTotals, vatAmountOf, storeIdOf, type Ctx } from "./b2b-orders";

/** Trạng thái đơn còn gộp được (chưa soạn/giao). */
export const MERGEABLE = ["draft", "new", "confirmed"] as const;
const MAX_MERGE = 20;

interface SrcLine { id: number; order_id: number; product_id: number; unit: string; qty_milli: number; unit_price: number; price_list_id: number | null; line_total: number; vat_rate_bp: number; vat_amount: number; discount: number; note: string | null }
export interface MergedLine { productId: number; unit: string; qtyMilli: number; unitPrice: number; priceListId: number | null; lineTotal: number; vatRateBp: number; vatAmount: number; discount: number; note: string | null; sourceLineIds: number[] }

/** Dòng cùng hàng + đơn vị + giá + thuế + ghi chú thì cộng số lượng; khác giá (hoặc khác thuế/ghi chú) giữ dòng riêng. */
export function mergeLines(lines: SrcLine[]): MergedLine[] {
  const out = new Map<string, MergedLine>();
  for (const l of lines) {
    const key = [l.product_id, l.unit, l.unit_price, l.vat_rate_bp, (l.note ?? "").trim()].join("|");
    const cur = out.get(key);
    if (cur) {
      cur.qtyMilli += l.qty_milli;
      cur.lineTotal += l.line_total;
      cur.discount += l.discount ?? 0;
      cur.sourceLineIds.push(l.id);
    } else out.set(key, { productId: l.product_id, unit: l.unit, qtyMilli: l.qty_milli, unitPrice: l.unit_price, priceListId: l.price_list_id, lineTotal: l.line_total, vatRateBp: l.vat_rate_bp, vatAmount: 0, discount: l.discount ?? 0, note: l.note?.trim() || null, sourceLineIds: [l.id] });
  }
  const merged = [...out.values()];
  for (const m of merged) m.vatAmount = vatAmountOf(m.lineTotal, m.vatRateBp);
  return merged;
}

/**
 * Gộp nhiều đơn sỉ cùng khách mẹ + cùng chi nhánh giao + cùng ngày giao + cùng trạng thái (chưa soạn) thành một đơn mới.
 * Một `db.batch`: tạo đơn gộp + dòng, CHUYỂN giữ tồn (reservations.order_id/order_line_id, tồn khả dụng không đổi), đơn nguồn → cancelled
 * có liên kết `merged_into_order_id`, audit. `assertStmt` đầu batch: đơn nguồn còn đúng trạng thái/khách/chi nhánh/ngày và giữ tồn không đổi.
 */
export async function mergeOrders(c: Ctx, orderIds: number[], note?: string) {
  const db = c.env.DB;
  const user = c.get("user");
  const ids = [...new Set(orderIds)];
  if (ids.length < 2) throw new AppError(422, "merge_min_two", "Chọn ít nhất 2 đơn để gộp");
  if (ids.length > MAX_MERGE) throw new AppError(422, "merge_too_many", `Chỉ gộp tối đa ${MAX_MERGE} đơn một lần`);
  const ph = ids.map(() => "?").join(",");
  const orders = (await db.prepare(`SELECT * FROM orders WHERE id IN (${ph}) AND channel = 'b2b' AND kind = 'sale' ORDER BY id`).bind(...ids).all<any>()).results;
  if (orders.length !== ids.length) throw new AppError(404, "order_not_found", "Có đơn không tồn tại hoặc không phải đơn sỉ");
  const first = orders[0];
  for (const o of orders) {
    if (!(MERGEABLE as readonly string[]).includes(o.status)) throw conflict("merge_status_invalid", `Đơn ${o.code} đang ${o.status}, chỉ gộp đơn nháp/mới/đã xác nhận`, { orderId: o.id, status: o.status });
    if (o.status !== first.status) throw conflict("merge_status_mismatch", "Chỉ gộp các đơn cùng trạng thái (cùng nháp, cùng mới hoặc cùng đã xác nhận)", { orderId: o.id });
    if (o.customer_id !== first.customer_id) throw conflict("merge_customer_mismatch", "Chỉ gộp đơn của cùng một khách", { orderId: o.id });
    if (o.address_id !== first.address_id) throw conflict("merge_address_mismatch", "Chỉ gộp đơn cùng chi nhánh giao", { orderId: o.id });
    if (o.delivery_date !== first.delivery_date) throw conflict("merge_date_mismatch", "Chỉ gộp đơn cùng ngày giao", { orderId: o.id });
  }
  const short = await db.prepare(`SELECT COUNT(*) n FROM so_shortages WHERE order_id IN (${ph}) AND status = 'open'`).bind(...ids).first<{ n: number }>();
  if (short?.n) throw conflict("merge_has_shortage", "Có đơn đang chờ hàng về (thiếu tồn), không gộp được. Xử lý phần thiếu trước");
  const lines = (await db.prepare(`SELECT * FROM order_lines WHERE order_id IN (${ph}) ORDER BY order_id, id`).bind(...ids).all<SrcLine>()).results;
  const merged = mergeLines(lines);
  const { subtotal, total } = orderTotals(merged);
  const discount = merged.reduce((s, m) => s + m.discount, 0);
  const resv = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(qty_milli),0) q FROM reservations WHERE order_id IN (${ph}) AND status = 'active'`).bind(...ids).first<{ n: number; q: number }>();

  const code = await nextCode(db, "DS");
  const storeId = await storeIdOf(c);
  const windows = orders.map((o) => o.delivery_window as string | null).filter(Boolean) as string[];
  const notes = [...new Set(orders.map((o) => (o.note as string | null)?.trim()).filter(Boolean))] as string[];
  const reasons = [...new Set(orders.map((o) => (o.discount_reason as string | null)?.trim()).filter(Boolean))] as string[];
  const noteOut = [`Gộp từ ${orders.map((o) => o.code).join(", ")}`, ...(note ? [note] : []), ...notes].join(" | ").slice(0, 500);
  const override = orders.map((o) => o.credit_override_approval_id).find((x) => x != null) ?? null;
  const status = first.status as string;
  const nid = `(SELECT id FROM orders WHERE code = ?)`;

  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "b2b.merge",
      `SELECT (SELECT COUNT(*) FROM orders WHERE id IN (${ph}) AND status = ? AND customer_id = ? AND address_id = ? AND delivery_date = ?) = ?
          AND (SELECT COUNT(*) FROM reservations WHERE order_id IN (${ph}) AND status = 'active') = ?
          AND (SELECT COALESCE(SUM(qty_milli),0) FROM reservations WHERE order_id IN (${ph}) AND status = 'active') = ?
          AND NOT EXISTS (SELECT 1 FROM so_shortages WHERE order_id IN (${ph}) AND status = 'open')`,
      [...ids, status, first.customer_id, first.address_id, first.delivery_date, ids.length, ...ids, resv!.n, ...ids, resv!.q, ...ids]),
    db.prepare(
      `INSERT INTO orders(code, client_uuid, channel, kind, store_id, customer_id, status, subtotal, discount, total, note, created_by, address_id, delivery_date, credit_override_approval_id, vat_by_line, delivery_window, receiver_name, receiver_phone, discount_reason, source_code)
       VALUES (?,?,'b2b','sale',?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,'si')`,
    ).bind(code, `merge-${crypto.randomUUID()}`, storeId, first.customer_id, status, subtotal, discount, total, noteOut, user.id, first.address_id, first.delivery_date, override,
      windows.sort()[0] ?? null, orders.find((o) => o.receiver_name)?.receiver_name ?? null, orders.find((o) => o.receiver_phone)?.receiver_phone ?? null, reasons.join("; ").slice(0, 200) || null),
  ];
  for (const m of merged)
    stmts.push(db.prepare(
      `INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, price_list_id, line_total, vat_rate_bp, vat_amount, discount, note) VALUES (${nid}, ?,?,?,?,?,?,?,?,?,?)`,
    ).bind(code, m.productId, m.unit, m.qtyMilli, m.unitPrice, m.priceListId, m.lineTotal, m.vatRateBp, m.vatAmount, m.discount, m.note));
  // Giữ tồn chuyển nguyên sang đơn gộp (lots.qty_reserved_milli không đổi)
  if (resv!.n)
    for (const m of merged)
      for (const sl of m.sourceLineIds)
        stmts.push(db.prepare(
          `UPDATE reservations SET order_id = ${nid},
                  order_line_id = (SELECT id FROM order_lines WHERE order_id = ${nid} AND product_id = ? AND unit = ? AND unit_price = ? AND vat_rate_bp = ? AND COALESCE(note,'') = ? ORDER BY id LIMIT 1)
            WHERE order_line_id = ? AND status = 'active'`,
        ).bind(code, code, m.productId, m.unit, m.unitPrice, m.vatRateBp, m.note ?? "", sl));
  stmts.push(
    db.prepare(`UPDATE orders SET status='cancelled', voided_by = ?, void_reason = ?, merged_into_order_id = ${nid} WHERE id IN (${ph}) AND status = ?`).bind(user.id, `Gộp vào ${code}`, code, ...ids, status),
    db.prepare(`UPDATE approvals SET status='rejected', decision_note='Đơn đã gộp' WHERE type='order.credit_override' AND ref_type='order' AND status='pending' AND ref_id IN (${ph})`).bind(...ids.map(String)),
    auditStmt(c, { action: "b2b_order.merge", entity: "b2b_order", entityId: code, before: { sources: orders.map((o) => ({ code: o.code, status: o.status, total: o.total })) }, after: { status, subtotal, total, lines: merged.length, reservations: resv!.n } }),
  );
  await db.batch(stmts); // assertStmt sai → rollback, trình xử lý lỗi chung trả 409 state_changed
  const row = await db.prepare(`SELECT id FROM orders WHERE code = ?`).bind(code).first<{ id: number }>();
  return { orderId: row!.id, code };
}
