import { vnDate } from "../lib/time";

/** Một phát sinh trên sao kê công nợ. debit = làm tăng số dư nợ (hoá đơn bán / mua, hoàn tiền dư); credit = làm giảm (thu/chi, điều chỉnh, hoá đơn điều chỉnh giảm). */
export interface StatementEv { date: string; ord: number; id: number; docType: string; docCode: string; debit: number; credit: number }

/** Mọi phát sinh của một đối tác (đã sắp theo ngày VN → loại chứng từ → id); dùng chung cho sao kê và bảng kê tháng. */
export async function statementEvents(db: D1Database, pt: "customer" | "supplier", pid: number): Promise<StatementEv[]> {
  const ev: StatementEv[] = [];
  if (pt === "customer") {
    const inv = (await db.prepare(`SELECT id, code, kind, issue_date, total, COALESCE(is_opening, 0) AS is_opening FROM invoices WHERE customer_id = ? AND status='open'`).bind(pid).all<any>()).results;
    for (const r of inv) ev.push({ date: r.issue_date, ord: 0, id: r.id, docType: r.is_opening ? "opening_balance_receivable" : r.kind === "adjustment" ? "invoice_adjustment" : "invoice", docCode: r.code, debit: Math.max(r.total, 0), credit: Math.max(-r.total, 0) });
  } else {
    const bills = (await db.prepare(`SELECT id, code, issue_date, total FROM supplier_bills WHERE supplier_id = ? AND status='open'`).bind(pid).all<any>()).results;
    for (const r of bills) ev.push({ date: r.issue_date, ord: 0, id: r.id, docType: "bill", docCode: r.code, debit: r.total, credit: 0 });
  }
  const pays = (await db.prepare(`SELECT id, code, paid_at, amount, direction FROM debt_payments WHERE partner_type=? AND partner_id=? AND status='posted'`).bind(pt, pid).all<any>()).results;
  // Hoàn tiền dư có cho khách (direction='out', partner customer) làm số dư tăng lại → ghi bên phát sinh tăng
  for (const r of pays) ev.push({ date: vnDate(new Date(r.paid_at)), ord: 1, id: r.id, docType: r.direction === "out" && pt === "customer" ? "customer_refund" : "payment", docCode: r.code, debit: r.direction === "out" && pt === "customer" ? r.amount : 0, credit: r.direction === "out" && pt === "customer" ? 0 : r.amount });
  const adjs = (await db.prepare(`SELECT id, code, type, COALESCE(posted_at, created_at) AS created_at, amount FROM debt_adjustments WHERE partner_type=? AND partner_id=? AND status='posted'`).bind(pt, pid).all<any>()).results;
  // 'return_credit' của KHÁCH chỉ chuyển số dư có sang hoá đơn khác (tổng nợ không đổi) → hiển thị nhưng không phát sinh; của NCC (trả hàng) là bút toán giảm nợ phải trả
  for (const r of adjs) ev.push({ date: vnDate(new Date(r.created_at)), ord: 2, id: r.id, docType: r.type, docCode: r.code, debit: 0, credit: r.type === "return_credit" && pt === "customer" ? 0 : r.amount });
  ev.sort((a, b) => a.date.localeCompare(b.date) || a.ord - b.ord || a.id - b.id);
  return ev;
}
