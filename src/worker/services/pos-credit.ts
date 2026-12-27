/**
 * POS-KV đợt B1 — bán nợ tại quầy (PR 4b: cho MỌI khách đang hoạt động, không còn chỉ khách lẻ). Dùng lại mô hình công nợ có sẵn (docs/API-dot2.md "Mô hình công nợ"):
 *  - phần ghi nợ của đơn POS = 1 hoá đơn phải thu `invoices(kind='sale', order_id, customer_id)` + 1 dòng `payments(method='credit', fund_id NULL)`;
 *  - trả hàng / huỷ đơn → hoá đơn `adjustment` âm trỏ `original_invoice_id` (hoá đơn đã phát hành không sửa/xoá);
 *  - thu nợ / SePay `HDS` / tuổi nợ / sao kê dùng nguyên route công nợ.
 * File này chỉ dựng câu lệnh cho batch của route POS và đọc thông tin; không ghi riêng lẻ.
 */
import { buildVietQr } from "../../shop/worker/lib/vietqr";
import { vnDate } from "../lib/time";
import { addDays, INVOICE_OUTSTANDING_SQL, OPEN_B2B_STATUSES } from "./debt";
import { ensurePayCode, sepayConfig } from "./sepay";
import { getSettingInt } from "./settings";

export async function creditSettings(db: D1Database) {
  return {
    enabled: (await getSettingInt(db, "pos.retail_credit_enabled", 1)) === 1,
    defaultTermsDays: await getSettingInt(db, "pos.retail_credit_default_terms_days", 7),
  };
}

/** Kỳ hạn nợ bán tại quầy: kỳ hạn riêng của khách nếu > 0, không thì mặc định chung. */
export const creditTermsDays = (customerTerms: number | null | undefined, defaultDays: number) => (customerTerms && customerTerms > 0 ? customerTerms : defaultDays);

/** Tổng còn nợ dương của các hoá đơn bán đang mở của khách. */
export const OPEN_DEBT_SQL = `COALESCE((SELECT SUM(os) FROM (SELECT ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement')) WHERE os > 0), 0)`;

export async function openDebtOf(db: D1Database, customerId: number): Promise<number> {
  const r = await db.prepare(`SELECT ${OPEN_DEBT_SQL} AS d`).bind(customerId).first<{ d: number }>();
  return r?.d ?? 0;
}

/** Dư nợ của khách (công ty mẹ, mọi chi nhánh) để hiện ở quầy: nợ hoá đơn mở + đơn sỉ đang mở chưa lập hoá đơn (cùng điều kiện `openB2bExposure`). Hai bind: (customerId, customerId). */
const OPEN_B2B_ORDERS_SQL = `COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale'
     AND o.status IN (${OPEN_B2B_STATUSES.map((x) => `'${x}'`).join(",")})
     AND NOT EXISTS (SELECT 1 FROM invoices ii WHERE ii.order_id = o.id AND ii.kind = 'sale' AND ii.status = 'open')), 0)`;
export const CREDIT_EXPOSURE_SQL = `(${OPEN_DEBT_SQL} + ${OPEN_B2B_ORDERS_SQL})`;

/** Dư nợ hiện tại của khách (tham khảo khi bán nợ tại quầy): nợ hoá đơn đang mở + đơn sỉ đang mở chưa lập hoá đơn. */
export async function creditExposureOf(db: D1Database, customerId: number): Promise<number> {
  const r = await db.prepare(`SELECT ${CREDIT_EXPOSURE_SQL} AS d`).bind(customerId, customerId).first<{ d: number }>();
  return r?.d ?? 0;
}

/** INSERT hoá đơn ghi nợ của đơn POS (đơn nhận id sau khi tạo nháp nên truyền orderId). Mã hoá đơn do bên gọi cấp bằng nextCode(db, "HDB"). */
export function creditInvoiceStmt(
  db: D1Database,
  p: {
    code: string;
    orderId: number;
    customerId: number;
    customerName: string | null;
    amount: number;
    termsDays: number;
    userId: number;
    soldDate?: string;
    note?: string;
    addressId?: number | null;
    buyerTaxCode?: string | null;
    buyerAddress?: string | null;
    buyerEmail?: string | null;
    vatRateBp?: number;
    vatAmount?: number;
  },
) {
  const issue = p.soldDate ?? vnDate();
  const vatAmt = p.vatAmount && p.vatAmount > 0 ? Math.min(p.vatAmount, p.amount) : 0;
  const sub = p.amount - vatAmt;
  const vatBp = vatAmt > 0 ? (p.vatRateBp ?? 0) : 0;
  return db
    .prepare(
      `INSERT INTO invoices(code, kind, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, einvoice_status, buyer_name, buyer_tax_code, buyer_address, buyer_email, note, created_by, address_id)
       VALUES (?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, 'not_required', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      p.code,
      p.customerId,
      p.orderId,
      issue,
      addDays(issue, p.termsDays),
      sub,
      vatBp,
      vatAmt,
      p.amount,
      p.customerName,
      p.buyerTaxCode ?? null,
      p.buyerAddress ?? null,
      p.buyerEmail ?? null,
      p.note ?? "Bán nợ tại quầy",
      p.userId,
      p.addressId ?? null,
    );
}

/** Hoá đơn điều chỉnh GIẢM nợ (total âm) trỏ hoá đơn gốc — trả hàng/huỷ đơn có ghi nợ. Kế thừa hạn của hoá đơn gốc. */
export function creditAdjustmentStmt(db: D1Database, p: { code: string; original: { id: number; due_date: string }; orderId: number; customerId: number; customerName: string | null; amount: number; userId: number; note: string }) {
  return db
    .prepare(
      `INSERT INTO invoices(code, kind, original_invoice_id, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, einvoice_status, buyer_name, note, created_by)
       VALUES (?, 'adjustment', ?, ?, ?, ?, ?, ?, 0, 0, ?, 'not_required', ?, ?, ?)`,
    )
    .bind(p.code, p.original.id, p.customerId, p.orderId, vnDate(), p.original.due_date, -p.amount, -p.amount, p.customerName, p.note, p.userId);
}

/** Hoá đơn điều chỉnh TĂNG nợ (total dương) trỏ hoá đơn gốc — điền giá cho dòng chờ giá (0đ) của đơn bán 1 luồng. */
export function creditPositiveAdjustmentStmt(
  db: D1Database,
  p: { code: string; original: { id: number; due_date: string }; orderId: number; customerId: number; customerName: string | null; subtotal: number; vatAmount: number; total: number; userId: number; note: string },
) {
  return db
    .prepare(
      `INSERT INTO invoices(code, kind, original_invoice_id, customer_id, order_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total, einvoice_status, buyer_name, note, created_by)
       VALUES (?, 'adjustment', ?, ?, ?, ?, ?, ?, 0, ?, ?, 'not_required', ?, ?, ?)`,
    )
    .bind(p.code, p.original.id, p.customerId, p.orderId, vnDate(), p.original.due_date, p.subtotal, p.vatAmount, p.total, p.customerName, p.note, p.userId);
}

/** Hoá đơn ghi nợ (kind='sale') của một đơn POS, kèm còn nợ hiện tại; null nếu đơn không ghi nợ. */
export async function creditInvoiceOf(db: D1Database, orderId: number) {
  return db
    .prepare(
      `SELECT i.id, i.code, i.customer_id, i.total, COALESCE(i.paid_at_sale, 0) AS paid_at_sale, i.issue_date, i.due_date, i.status, i.einvoice_status, ${INVOICE_OUTSTANDING_SQL} AS os
         FROM invoices i WHERE i.order_id = ? AND i.kind = 'sale' AND i.status = 'open' ORDER BY i.id LIMIT 1`,
    )
    .bind(orderId)
    .first<{ id: number; code: string; customer_id: number; total: number; paid_at_sale: number; issue_date: string; due_date: string; status: string; einvoice_status: string; os: number }>();
}

/**
 * Thông tin ghi nợ để in phiếu: số ghi nợ, còn nợ, hạn, mã thanh toán `HDS…` và chuỗi VietQR (số tiền = còn nợ).
 * Mã QR chỉ có khi đã bật SePay (luồng thu nợ tự gạch) và có tài khoản nhận tiền.
 */
export async function creditReceiptInfo(db: D1Database, orderId: number) {
  const inv = await creditInvoiceOf(db, orderId);
  if (!inv || inv.total - inv.paid_at_sale <= 0) return null;
  const cfg = await sepayConfig(db);
  const outstanding = Math.max(0, inv.os);
  let payCode: string | null = null;
  let qrPayload: string | null = null;
  if (outstanding > 0 && cfg.enabled && cfg.flow.b2b && cfg.bank.account) {
    payCode = await ensurePayCode(db, "b2b", inv.id);
    qrPayload = buildVietQr({ bankBin: cfg.bank.bin, accountNo: cfg.bank.account, amount: outstanding, content: payCode });
  }
  return { invoiceId: inv.id, invoiceCode: inv.code, amount: inv.total - inv.paid_at_sale, outstanding, issueDate: inv.issue_date, dueDate: inv.due_date, payCode, qrPayload };
}
