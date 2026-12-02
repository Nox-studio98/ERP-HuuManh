import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { vnDate } from "../lib/time";
import { addDays } from "./debt";
import { getSettingInt } from "./settings";
import { vatAmountOf, type Ctx } from "./b2b-orders";

export interface InvoiceLineIn {
  orderLineId: number;
  productId: number;
  description: string;
  unit: string; // đơn vị chính (qtyMilli tính theo đơn vị này)
  qtyMilli: number; // âm với hoá đơn điều chỉnh giảm
  unitPrice: number;
  amount: number; // âm với hoá đơn điều chỉnh giảm
  /** Chỉ dùng khi đơn tính thuế theo dòng; tự lấy từ dòng đơn (invoiceStmts) nếu bỏ trống. -1 = KCT. */
  vatRateBp?: number;
  vatAmount?: number;
}

/** Job outbox theo mã hoá đơn (hoá đơn chưa có id khi dựng batch). Cùng bảng/định dạng với outbox.enqueueJobStmt. */
export function enqueueJobByInvoiceCode(db: D1Database, type: "einvoice.issue" | "einvoice.adjust", invoiceCode: string) {
  return db
    .prepare(`INSERT INTO integration_jobs(type, ref_type, ref_id, payload_json) SELECT ?, 'invoice', id, '{}' FROM invoices WHERE code = ?`)
    .bind(type, invoiceCode);
}

/**
 * Dựng statements tạo hoá đơn bán / điều chỉnh (kèm dòng, job HĐĐT, audit). Gộp vào batch của nghiệp vụ gọi.
 * Hoá đơn gốc: due_date = issue_date + payment_terms_days của khách. Điều chỉnh: kế thừa hạn của hoá đơn gốc.
 */
export async function invoiceStmts(
  c: Ctx,
  p: {
    kind: "sale" | "adjustment";
    customerId: number;
    orderId: number;
    deliveryId?: number | null;
    originalInvoiceId?: number | null;
    dueDate?: string;
    lines: InvoiceLineIn[];
    note?: string;
  },
) {
  const db = c.env.DB;
  const user = c.get("user");
  const cu = await db.prepare(`SELECT name, tax_code, email, billing_address, payment_terms_days FROM customers WHERE id = ?`).bind(p.customerId).first<any>();
  const addr = !cu?.billing_address
    ? await db.prepare(`SELECT a.address FROM orders o JOIN customer_addresses a ON a.id = o.address_id WHERE o.id = ?`).bind(p.orderId).first<{ address: string }>()
    : null;
  // Đơn tính thuế theo dòng (vat_by_line = 1): thuế từng dòng hoá đơn theo thuế suất của dòng đơn; tiền thuế gom theo mức.
  // Đơn cũ (vat_by_line = 0): giữ nguyên cách cũ — một thuế suất ở cấp hoá đơn (setting invoice.vat_rate_bp).
  const byLine = ((await db.prepare(`SELECT vat_by_line FROM orders WHERE id = ?`).bind(p.orderId).first<{ vat_by_line: number }>())?.vat_by_line ?? 0) === 1;
  const rateOfLine = new Map<number, number>();
  if (byLine) for (const r of (await db.prepare(`SELECT id, vat_rate_bp FROM order_lines WHERE order_id = ?`).bind(p.orderId).all<{ id: number; vat_rate_bp: number }>()).results) rateOfLine.set(r.id, r.vat_rate_bp);
  const lines = p.lines.map((l) => {
    if (!byLine) return { ...l, vatRateBp: 0, vatAmount: 0 };
    const bp = l.vatRateBp ?? rateOfLine.get(l.orderLineId) ?? 0;
    return { ...l, vatRateBp: bp, vatAmount: l.vatAmount ?? vatAmountOf(l.amount, bp) }; // điều chỉnh giảm: amount âm → thuế âm
  });
  // thuế suất cấp hoá đơn: đơn cũ = setting; đơn theo dòng (A11-06) = mức chung của MỌI dòng (-1 nếu tất cả KCT, 0 nếu tất cả 0%);
  // lẫn nhiều mức (kể cả 5% + KCT/0%) thì ghi 0 = "nhiều mức", chi tiết nằm ở dòng (MISA lấy tên mức theo dòng, xem einvoice/misa.ts)
  const allRates = [...new Set(lines.map((l) => l.vatRateBp))];
  const vatBp = byLine ? (allRates.length === 1 ? allRates[0] : 0) : await getSettingInt(db, "invoice.vat_rate_bp", 0);
  const auto = (await getSettingInt(db, "einvoice.auto_issue_b2b", 1)) === 1;
  const issueDate = vnDate();
  const dueDate = p.dueDate ?? addDays(issueDate, cu?.payment_terms_days ?? 0);
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vat = byLine ? lines.reduce((s, l) => s + l.vatAmount, 0) : Math.round((subtotal * vatBp) / 10000);
  const total = subtotal + vat;
  const code = await nextCode(db, "HDB");
  const jobType = p.kind === "adjustment" ? "einvoice.adjust" : "einvoice.issue";
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO invoices(code, kind, original_invoice_id, customer_id, order_id, delivery_id, issue_date, due_date, subtotal, vat_rate_bp, vat_amount, total,
                              einvoice_status, buyer_name, buyer_tax_code, buyer_address, buyer_email, note, created_by, vat_by_line, address_id, print_title, print_note)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, (SELECT address_id FROM orders WHERE id = ?),
                 (SELECT a.print_title FROM orders o JOIN customer_addresses a ON a.id = o.address_id WHERE o.id = ?), (SELECT a.print_note FROM orders o JOIN customer_addresses a ON a.id = o.address_id WHERE o.id = ?))`,
      )
      .bind(
        code, p.kind, p.originalInvoiceId ?? null, p.customerId, p.orderId, p.deliveryId ?? null, issueDate, dueDate, subtotal, vatBp, vat, total,
        auto ? "queued" : "none", cu?.name ?? null, cu?.tax_code ?? null, cu?.billing_address ?? addr?.address ?? null, cu?.email ?? null, p.note ?? null, user.id, byLine ? 1 : 0, p.orderId, p.orderId, p.orderId,
      ),
    ...lines.map((l) =>
      db
        .prepare(
          `INSERT INTO invoice_lines(invoice_id, order_line_id, product_id, description, unit, qty_milli, unit_price, amount, vat_rate_bp, vat_amount)
           VALUES ((SELECT id FROM invoices WHERE code = ?), ?,?,?,?,?,?,?,?,?)`,
        )
        .bind(code, l.orderLineId, l.productId, l.description, l.unit, l.qtyMilli, l.unitPrice, l.amount, l.vatRateBp, l.vatAmount),
    ),
  ];
  if (auto) stmts.push(enqueueJobByInvoiceCode(db, jobType, code));
  stmts.push(auditStmt(c, { action: p.kind === "adjustment" ? "invoice.adjustment" : "invoice.create", entity: "invoice", entityId: code, after: { total, orderId: p.orderId, dueDate } }));
  return { code, stmts, subtotal, vat, total, dueDate, issueDate };
}
