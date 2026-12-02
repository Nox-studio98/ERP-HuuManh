import { notFound, AppError } from "../lib/errors";
import { statementEvents } from "./debt-statement";
import { isPeriodLocked } from "./period";
import type { XlsxSheet } from "./xlsx";

export const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const lastDay = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const DOC_LABEL: Record<string, string> = {
  invoice: "Hoá đơn bán", invoice_adjustment: "Hoá đơn điều chỉnh (trả hàng)", payment: "Thu tiền", customer_refund: "Hoàn tiền dư",
  write_off: "Xoá nợ", discount: "Chiết khấu thanh toán", return_credit: "Trừ số dư có", correction: "Điều chỉnh sổ",
};
export const docLabel = (t: string) => DOC_LABEL[t] ?? t;

export interface BranchKey { addressId: number | null; code: string | null; label: string }
export interface MonthlyBranchRow extends BranchKey { opening: number; debit: number; credit: number; closing: number }
export interface MonthlyStatement {
  customer: { id: number; code: string; name: string; taxCode: string | null; billingAddress: string | null; honorific: string | null };
  period: string; from: string; to: string; periodLocked: boolean; byBranch: boolean;
  opening: number; closing: number;
  totals: { invoiced: number; adjusted: number; paid: number; refunded: number };
  invoices: { date: string; code: string; branch: string | null; dueDate: string | null; amount: number }[];
  adjustments: { date: string; code: string; docType: string; label: string; branch: string | null; amount: number }[];
  payments: { date: string; code: string; docType: string; label: string; branch: string | null; amount: number }[];
  branches: MonthlyBranchRow[];
}

/**
 * Bảng kê cuối tháng cho khách mẹ: hoá đơn, trả hàng/điều chỉnh, thanh toán trong tháng (giờ VN) + số dư đầu/cuối kỳ.
 * Cùng nguồn phát sinh với sao kê công nợ (statementEvents) nên số dư khớp sổ. `byBranch`: tách theo chi nhánh giao;
 * phát sinh không gắn được chi nhánh (hoàn tiền dư, thu chưa gạch) nằm ở dòng "Chưa phân bổ chi nhánh". Tổng các chi nhánh = tổng công ty mẹ.
 */
export async function monthlyStatement(db: D1Database, customerId: number, period: string, byBranch: boolean): Promise<MonthlyStatement> {
  if (!PERIOD_RE.test(period)) throw new AppError(422, "invalid_period", "Kỳ phải dạng YYYY-MM");
  const cu = await db.prepare(`SELECT id, code, name, tax_code, billing_address, honorific FROM customers WHERE id = ? AND type = 'b2b'`).bind(customerId).first<any>();
  if (!cu) throw notFound("customer_not_found", "Không tìm thấy khách sỉ");
  const from = `${period}-01`, to = lastDay(period);
  const ev = await statementEvents(db, "customer", customerId);

  const invs = (await db.prepare(`SELECT i.id, i.due_date, COALESCE(i.address_id, o.address_id) AS aid FROM invoices i LEFT JOIN orders o ON o.id = i.order_id WHERE i.customer_id = ?`).bind(customerId).all<any>()).results;
  const invMeta = new Map(invs.map((r) => [r.id as number, r]));
  const addrs = (await db.prepare(`SELECT id, code, label FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id`).bind(customerId).all<any>()).results;
  const addr = new Map<number, BranchKey>(addrs.map((a) => [a.id, { addressId: a.id, code: a.code ?? null, label: a.label }]));
  const none: BranchKey = { addressId: null, code: null, label: "Chưa phân bổ chi nhánh" };
  const keyOf = (aid: number | null | undefined) => (aid != null && addr.get(aid)) || none;
  const branchText = (aid: number | null | undefined) => (aid != null && addr.get(aid) ? `${addr.get(aid)!.code ? addr.get(aid)!.code + " — " : ""}${addr.get(aid)!.label}` : null);

  // phân bổ phiếu thu / điều chỉnh về chi nhánh của hoá đơn được gạch
  const allocBy = async (col: "payment_id" | "adjustment_id") =>
    (await db.prepare(`SELECT x.${col} AS rid, COALESCE(i.address_id, o.address_id) AS aid, SUM(x.amount) AS amt FROM debt_allocations x JOIN invoices i ON i.id = x.invoice_id LEFT JOIN orders o ON o.id = i.order_id WHERE i.customer_id = ? AND x.${col} IS NOT NULL GROUP BY x.${col}, aid`).bind(customerId).all<any>()).results;
  const payAlloc = new Map<number, { aid: number | null; amt: number }[]>();
  for (const r of await allocBy("payment_id")) payAlloc.set(r.rid, [...(payAlloc.get(r.rid) ?? []), { aid: r.aid ?? null, amt: r.amt }]);
  const adjAlloc = new Map<number, { aid: number | null; amt: number }[]>();
  for (const r of await allocBy("adjustment_id")) adjAlloc.set(r.rid, [...(adjAlloc.get(r.rid) ?? []), { aid: r.aid ?? null, amt: r.amt }]);

  /** Chia một phát sinh (số có dấu: + tăng nợ, − giảm nợ) về các chi nhánh. */
  const split = (e: { docType: string; id: number; debit: number; credit: number }): { aid: number | null; v: number }[] => {
    const signed = e.debit - e.credit;
    if (e.docType === "invoice" || e.docType === "invoice_adjustment") return [{ aid: invMeta.get(e.id)?.aid ?? null, v: signed }];
    const al = e.docType === "payment" ? payAlloc.get(e.id) : e.docType === "customer_refund" ? undefined : adjAlloc.get(e.id);
    if (!al?.length) return [{ aid: null, v: signed }];
    const sign = signed < 0 ? -1 : 1;
    const used = al.reduce((s, x) => s + x.amt, 0);
    const parts = al.map((x) => ({ aid: x.aid, v: sign * x.amt }));
    const rest = Math.abs(signed) - used;
    if (rest > 0) parts.push({ aid: null, v: sign * rest });
    return parts;
  };

  let opening = 0;
  const totals = { invoiced: 0, adjusted: 0, paid: 0, refunded: 0 };
  const out: MonthlyStatement = { customer: { id: cu.id, code: cu.code, name: cu.name, taxCode: cu.tax_code ?? null, billingAddress: cu.billing_address ?? null, honorific: cu.honorific ?? null }, period, from, to, periodLocked: await isPeriodLocked(db, `${to}T12:00:00Z`).catch(() => false), byBranch, opening: 0, closing: 0, totals, invoices: [], adjustments: [], payments: [], branches: [] };
  const rows = new Map<number | null, MonthlyBranchRow>();
  const row = (aid: number | null) => {
    const k = keyOf(aid);
    if (!rows.has(k.addressId)) rows.set(k.addressId, { ...k, opening: 0, debit: 0, credit: 0, closing: 0 });
    return rows.get(k.addressId)!;
  };
  for (const e of ev) {
    if (e.date > to) continue;
    const parts = split(e);
    if (e.date < from) {
      opening += e.debit - e.credit;
      for (const p of parts) row(p.aid).opening += p.v;
      continue;
    }
    for (const p of parts) { const r = row(p.aid); if (p.v >= 0) r.debit += p.v; else r.credit += -p.v; }
    const br = parts.length === 1 ? branchText(parts[0].aid) : parts.map((p) => branchText(p.aid)).filter(Boolean).join(", ") || null;
    if (e.docType === "invoice") { totals.invoiced += e.debit; out.invoices.push({ date: e.date, code: e.docCode, branch: br, dueDate: invMeta.get(e.id)?.due_date ?? null, amount: e.debit }); }
    else if (e.docType === "payment") { totals.paid += e.credit; out.payments.push({ date: e.date, code: e.docCode, docType: e.docType, label: docLabel(e.docType), branch: br, amount: e.credit }); }
    else if (e.docType === "customer_refund") { totals.refunded += e.debit; out.payments.push({ date: e.date, code: e.docCode, docType: e.docType, label: docLabel(e.docType), branch: br, amount: -e.debit }); }
    else { const amt = e.credit - e.debit; totals.adjusted += amt; out.adjustments.push({ date: e.date, code: e.docCode, docType: e.docType, label: docLabel(e.docType), branch: br, amount: amt }); }
  }
  out.opening = opening;
  out.closing = opening + totals.invoiced + totals.refunded - totals.adjusted - totals.paid;
  if (byBranch) {
    out.branches = [...rows.values()].map((r) => ({ ...r, closing: r.opening + r.debit - r.credit })).filter((r) => r.opening || r.debit || r.credit || r.closing)
      .sort((a, b) => (a.addressId == null ? 1 : 0) - (b.addressId == null ? 1 : 0) || String(a.code ?? a.label).localeCompare(String(b.code ?? b.label)));
  }
  return out;
}

/** Các sheet xlsx của bảng kê tháng (Tổng hợp, Hoá đơn, Trả hàng - điều chỉnh, Thanh toán, Theo chi nhánh). */
export function monthlyStatementSheets(s: MonthlyStatement): XlsxSheet[] {
  const sheets: XlsxSheet[] = [
    { name: "Tổng hợp", columns: [{ header: "Chỉ tiêu", width: 40 }, { header: "Số tiền", type: "money", width: 18 }], rows: [
      ["Số dư đầu kỳ", s.opening], ["Cộng: hoá đơn bán trong tháng", s.totals.invoiced], ["Cộng: hoàn tiền dư cho khách", s.totals.refunded],
      ["Trừ: trả hàng / điều chỉnh", s.totals.adjusted], ["Trừ: khách thanh toán", s.totals.paid], ["Số dư cuối kỳ (còn phải thu)", s.closing],
    ] },
    { name: "Hoá đơn", columns: [{ header: "Ngày", type: "date" }, { header: "Số hoá đơn", width: 20 }, { header: "Chi nhánh", width: 30 }, { header: "Hạn thanh toán", type: "date" }, { header: "Giá trị", type: "money" }],
      rows: s.invoices.map((i) => [i.date, i.code, i.branch ?? "", i.dueDate ?? "", i.amount]), totalCols: [4] },
    { name: "Trả hàng - điều chỉnh", columns: [{ header: "Ngày", type: "date" }, { header: "Chứng từ", width: 20 }, { header: "Loại", width: 30 }, { header: "Chi nhánh", width: 30 }, { header: "Giá trị giảm nợ", type: "money" }],
      rows: s.adjustments.map((a) => [a.date, a.code, a.label, a.branch ?? "", a.amount]), totalCols: [4] },
    { name: "Thanh toán", columns: [{ header: "Ngày", type: "date" }, { header: "Phiếu", width: 20 }, { header: "Loại", width: 22 }, { header: "Chi nhánh được gạch", width: 30 }, { header: "Số tiền", type: "money" }],
      rows: s.payments.map((p) => [p.date, p.code, p.label, p.branch ?? "", p.amount]), totalCols: [4] },
  ];
  if (s.byBranch)
    sheets.push({ name: "Theo chi nhánh", columns: [{ header: "Mã", width: 18 }, { header: "Chi nhánh", width: 30 }, { header: "Đầu kỳ", type: "money" }, { header: "Phát sinh tăng", type: "money" }, { header: "Phát sinh giảm", type: "money" }, { header: "Cuối kỳ", type: "money" }],
      rows: s.branches.map((b) => [b.code ?? "", b.label, b.opening, b.debit, b.credit, b.closing]), totalCols: [2, 3, 4, 5] });
  return sheets;
}
