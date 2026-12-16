import { vnDate } from "../lib/time";

/**
 * Mô hình công nợ (nguồn sự thật cho M4/M5/báo cáo):
 *  - Hoá đơn bán `invoices` kind='sale'|'replacement' là khoản phải thu. Hoá đơn kind='adjustment' (tổng âm hoặc dương)
 *    trỏ original_invoice_id và cộng vào khoản gốc — không phải dòng nợ riêng.
 *  - Hoá đơn kind='adjustment' không trỏ original_invoice_id (original_invoice_id IS NULL, total < 0):
 *    dư có phát sinh khi giảm giá hồi tố cho đơn đã thanh toán ngay (tiền mặt/CK) mà không sửa ca cũ.
 *  - Còn nợ của 1 hoá đơn = total + Σ total các hoá đơn điều chỉnh của nó − Σ debt_allocations.amount
 *    (chỉ allocations của payment/adjustment còn status 'posted' — phiếu đã đảo không còn tác dụng).
 *  - Số dư khách = Σ còn nợ DƯƠNG các hoá đơn open − tiền đã trả chưa gạch (EC-24) − số dư có (hoá đơn còn nợ ÂM, điều chỉnh giảm độc lập, dư có đầu kỳ).
 *    Âm = "Khách dư có": cấn vào hoá đơn mở khác (debt_adjustments 'return_credit') hoặc hoàn tiền (debt_payments direction='out' cho khách).
 *  - Phải trả NCC: tương tự với supplier_bills (không có hoá đơn điều chỉnh; điều chỉnh bằng debt_adjustments).
 * Tất cả là SQL thuần để dùng được trong báo cáo.
 */

/** Biểu thức SQL: số còn nợ của hoá đơn alias `i`. */
export const INVOICE_OUTSTANDING_SQL = `(i.total - COALESCE(i.paid_at_sale, 0)
  + COALESCE((SELECT SUM(a.total) FROM invoices a WHERE a.original_invoice_id = i.id AND a.kind = 'adjustment' AND a.status = 'open'), 0)
  - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x
               LEFT JOIN debt_payments xp ON xp.id = x.payment_id
               LEFT JOIN debt_adjustments xd ON xd.id = x.adjustment_id
              WHERE x.invoice_id = i.id AND (xp.status = 'posted' OR xd.status = 'posted')), 0))`;

/** Biểu thức SQL: số còn phải trả của hoá đơn mua alias `b`. */
export const BILL_OUTSTANDING_SQL = `(b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x
               LEFT JOIN debt_payments xp ON xp.id = x.payment_id
               LEFT JOIN debt_adjustments xd ON xd.id = x.adjustment_id
              WHERE x.bill_id = b.id AND (xp.status = 'posted' OR xd.status = 'posted')), 0))`;

/**
 * Số dư có khả dụng của khách (A-01, EC-25 + số dư có đầu kỳ + giảm giá hồi tố đơn đã thanh toán):
 *  = Σ max(0, −còn nợ) các hoá đơn mở (trả hàng / giảm giá sau thanh toán)
 *  + Σ (−total) các hoá đơn adjustment độc lập (original_invoice_id IS NULL, total < 0)
 *  + Σ số dư có đầu kỳ chưa gạch (`debt_adjustments` type = 'opening_balance', status = 'posted')
 *  − Σ cấn vào hoá đơn khác (`debt_adjustments` type = 'return_credit')
 *  − Σ đã hoàn tiền (`debt_payments` direction = 'out' cho khách).
 * Trả về điều kiện SQL + binds để dùng trong assertStmt (chặn dùng/hoàn quá số dư có khi đồng thời).
 */
export function customerCreditSql(customerId: number) {
  const sql = `MAX(0,
    COALESCE((SELECT SUM(-os) FROM (SELECT ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement')) WHERE os < 0), 0)
    + COALESCE((SELECT SUM(-a.total) FROM invoices a WHERE a.customer_id = ? AND a.status = 'open' AND a.kind = 'adjustment' AND a.original_invoice_id IS NULL AND a.total < 0), 0)
    + COALESCE((SELECT SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0))
                  FROM debt_adjustments d WHERE d.partner_type = 'customer' AND d.partner_id = ? AND d.type = 'opening_balance' AND d.status = 'posted'), 0)
    - COALESCE((SELECT SUM(d.amount) FROM debt_adjustments d WHERE d.partner_type = 'customer' AND d.partner_id = ? AND d.type = 'return_credit' AND d.status = 'posted'), 0)
    - COALESCE((SELECT SUM(p.amount) FROM debt_payments p WHERE p.partner_type = 'customer' AND p.partner_id = ? AND p.direction = 'out' AND p.status = 'posted'), 0))`;
  return { sql, binds: [customerId, customerId, customerId, customerId, customerId] };
}

export async function customerInvoiceCredit(db: D1Database, customerId: number): Promise<number> {
  const q = customerCreditSql(customerId);
  const r = await db.prepare(`SELECT ${q.sql} AS c`).bind(...q.binds).first<{ c: number }>();
  return r?.c ?? 0;
}

export interface PartnerDebtStatus {
  balance: number;          // còn nợ ròng (đã trừ tiền trả trước chưa gạch và số dư có do trả hàng); âm = khách đang có số dư có
  outstanding: number;      // Σ còn nợ các hoá đơn (chỉ phần dương)
  unapplied: number;        // tiền đã thu/chi + điều chỉnh chưa gạch vào hoá đơn
  invoiceCredit: number;    // số dư có từ hoá đơn do trả hàng / điều chỉnh giá sau thanh toán (chưa cấn / chưa hoàn)
  credit: number;           // "Khách dư có" = max(0, −balance)
  overdueAmount: number;
  overdueCount: number;
  oldestOverdueDays: number;
}

export async function customerDebtStatus(db: D1Database, customerId: number, today = vnDate()): Promise<PartnerDebtStatus> {
  const r = await db
    .prepare(
      `WITH inv AS (
         SELECT i.id, i.due_date, ${INVOICE_OUTSTANDING_SQL} AS os
           FROM invoices i
          WHERE i.customer_id = ?1 AND i.status = 'open' AND i.kind IN ('sale','replacement')
       )
       SELECT
         COALESCE((SELECT SUM(os) FROM inv WHERE os > 0), 0) AS outstanding,
         COALESCE((SELECT SUM(-os) FROM inv WHERE os < 0), 0) AS neg_credit,
         COALESCE((SELECT SUM(-a.total) FROM invoices a WHERE a.customer_id = ?1 AND a.status = 'open' AND a.kind = 'adjustment' AND a.original_invoice_id IS NULL AND a.total < 0), 0) AS standalone_adj_credit,
         COALESCE((SELECT SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0))
                     FROM debt_adjustments d WHERE d.partner_type='customer' AND d.partner_id=?1 AND d.type='opening_balance' AND d.status='posted'), 0) AS opening_credit,
         COALESCE((SELECT SUM(d.amount) FROM debt_adjustments d WHERE d.partner_type='customer' AND d.partner_id=?1 AND d.type='return_credit' AND d.status='posted'), 0) AS used_credit,
         COALESCE((SELECT SUM(p.amount) FROM debt_payments p WHERE p.partner_type='customer' AND p.partner_id=?1 AND p.direction='out' AND p.status='posted'), 0) AS refunded,
         COALESCE((SELECT SUM(os) FROM inv WHERE os > 0 AND due_date < ?2), 0) AS overdue_amount,
         (SELECT COUNT(*) FROM inv WHERE os > 0 AND due_date < ?2) AS overdue_count,
         COALESCE((SELECT MIN(due_date) FROM inv WHERE os > 0 AND due_date < ?2), NULL) AS oldest_due,
         COALESCE((SELECT SUM(p.amount) - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x JOIN debt_payments p2 ON p2.id = x.payment_id
                                                     WHERE p2.partner_type='customer' AND p2.partner_id=?1 AND p2.direction='in' AND p2.status='posted'), 0)
                     FROM debt_payments p WHERE p.partner_type='customer' AND p.partner_id=?1 AND p.direction='in' AND p.status='posted'), 0) AS unapplied_pay,
         COALESCE((SELECT SUM(d.amount) - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x JOIN debt_adjustments d2 ON d2.id = x.adjustment_id
                                                     WHERE d2.partner_type='customer' AND d2.partner_id=?1 AND d2.status='posted' AND d2.type <> 'opening_balance'), 0)
                     FROM debt_adjustments d WHERE d.partner_type='customer' AND d.partner_id=?1 AND d.status='posted' AND d.type <> 'opening_balance'), 0) AS unapplied_adj`,
    )
    .bind(customerId, today)
    .first<{ outstanding: number; neg_credit: number; standalone_adj_credit: number; opening_credit: number; used_credit: number; refunded: number; overdue_amount: number; overdue_count: number; oldest_due: string | null; unapplied_pay: number; unapplied_adj: number }>();
  const outstanding = r?.outstanding ?? 0;
  const unapplied = (r?.unapplied_pay ?? 0) + (r?.unapplied_adj ?? 0);
  const invoiceCredit = Math.max(0, (r?.neg_credit ?? 0) + (r?.standalone_adj_credit ?? 0) + (r?.opening_credit ?? 0) - (r?.used_credit ?? 0) - (r?.refunded ?? 0));
  const balance = outstanding - unapplied - invoiceCredit;
  const oldestOverdueDays = r?.oldest_due ? Math.round((Date.parse(today) - Date.parse(r.oldest_due)) / 86400_000) : 0;
  return {
    balance,
    outstanding,
    unapplied,
    invoiceCredit,
    credit: Math.max(0, -balance),
    overdueAmount: r?.overdue_amount ?? 0,
    overdueCount: r?.overdue_count ?? 0,
    oldestOverdueDays,
  };
}

/** Trạng thái đơn sỉ đã cam kết hàng/giá nhưng CHƯA lập hoá đơn → chưa nằm trong công nợ (hiện để tham khảo, không chặn). */
export const OPEN_B2B_STATUSES = ["new", "confirmed", "preparing", "shipping"] as const;

/**
 * Tổng giá trị các đơn sỉ đang mở (chưa có hoá đơn bán) của khách, trừ đơn `excludeOrderId` (đơn đang kiểm tra).
 * Đơn 'new' chỉ tính nếu tạo TRƯỚC đơn đang xét (id nhỏ hơn) — nếu không hai đơn 'new' sẽ chặn lẫn nhau.
 */
export async function openB2bExposure(db: D1Database, customerId: number, excludeOrderId = 0, statuses: readonly string[] = OPEN_B2B_STATUSES) {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(o.total), 0) AS s FROM orders o
        WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status IN (${statuses.map(() => "?").join(",")}) AND o.id <> ?
          AND (o.status <> 'new' OR ? = 0 OR o.id < ?)
          AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.kind = 'sale' AND i.status = 'open')`,
    )
    .bind(customerId, ...statuses, excludeOrderId, excludeOrderId, excludeOrderId)
    .first<{ s: number }>();
  return r?.s ?? 0;
}

export async function supplierDebtStatus(db: D1Database, supplierId: number, today = vnDate()) {
  const r = await db
    .prepare(
      `WITH b AS (SELECT b.id, b.due_date, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.supplier_id = ?1 AND b.status = 'open')
       SELECT COALESCE((SELECT SUM(os) FROM b WHERE os > 0), 0) AS outstanding,
              COALESCE((SELECT SUM(os) FROM b WHERE os > 0 AND due_date < ?2), 0) AS overdue_amount,
              (SELECT COUNT(*) FROM b WHERE os > 0 AND due_date < ?2) AS overdue_count,
              COALESCE((SELECT SUM(p.amount) FROM debt_payments p WHERE p.partner_type='supplier' AND p.partner_id=?1 AND p.direction='out' AND p.status='posted'), 0)
              - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id
                           WHERE p.partner_type='supplier' AND p.partner_id=?1 AND p.status='posted'), 0)
              -- dư có NCC từ trả hàng sau khi đã thanh toán (chế độ "trừ nợ lần sau"): phần phiếu điều chỉnh chưa gạch vào hoá đơn
              + COALESCE((SELECT SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0))
                            FROM debt_adjustments d WHERE d.partner_type = 'supplier' AND d.partner_id = ?1 AND d.type = 'return_credit' AND d.status = 'posted'), 0) AS unapplied`,
    )
    .bind(supplierId, today)
    .first<{ outstanding: number; overdue_amount: number; overdue_count: number; unapplied: number }>();
  return {
    outstanding: r?.outstanding ?? 0,
    unapplied: r?.unapplied ?? 0,
    balance: (r?.outstanding ?? 0) - (r?.unapplied ?? 0),
    overdueAmount: r?.overdue_amount ?? 0,
    overdueCount: r?.overdue_count ?? 0,
  };
}

export interface SupplierDebtRow { outstanding: number; unapplied: number; balance: number; overdueAmount: number; overdueCount: number; dueBy: number }

/**
 * Công nợ nhiều NCC trong MỘT câu lệnh (thay vòng lặp gọi `supplierDebtStatus` từng NCC — N+1).
 * Cùng công thức với `supplierDebtStatus`, gộp theo NCC bằng GROUP BY; danh sách id bind qua `json_each` (không chạm giới hạn 100 tham số).
 * `dueBy`: tổng còn phải trả (phần dương) của hoá đơn có hạn ≤ `dueBy` (cột "Đến hạn trong tuần"); bỏ trống = 0.
 */
export async function supplierDebtStatusMany(db: D1Database, supplierIds: number[], today = vnDate(), dueBy?: string): Promise<Map<number, SupplierDebtRow>> {
  const out = new Map<number, SupplierDebtRow>();
  if (!supplierIds.length) return out;
  const { results } = await db
    .prepare(
      `WITH ids AS (SELECT DISTINCT value AS sid FROM json_each(?1)),
       bl AS (SELECT b.supplier_id AS sid, b.due_date, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.supplier_id IN (SELECT sid FROM ids) AND b.status = 'open'),
       bs AS (SELECT sid, SUM(os) AS outstanding, SUM(CASE WHEN due_date < ?2 THEN os ELSE 0 END) AS overdue_amount,
                     SUM(CASE WHEN due_date < ?2 THEN 1 ELSE 0 END) AS overdue_count, SUM(CASE WHEN due_date <= ?3 THEN os ELSE 0 END) AS due_by
                FROM bl WHERE os > 0 GROUP BY sid),
       pay AS (SELECT p.partner_id AS sid, SUM(p.amount) AS amt FROM debt_payments p
                WHERE p.partner_type = 'supplier' AND p.partner_id IN (SELECT sid FROM ids) AND p.direction = 'out' AND p.status = 'posted' GROUP BY p.partner_id),
       alloc AS (SELECT p.partner_id AS sid, SUM(x.amount) AS amt FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id
                  WHERE p.partner_type = 'supplier' AND p.partner_id IN (SELECT sid FROM ids) AND p.status = 'posted' GROUP BY p.partner_id),
       adj AS (SELECT d.partner_id AS sid, SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0)) AS amt
                 FROM debt_adjustments d WHERE d.partner_type = 'supplier' AND d.partner_id IN (SELECT sid FROM ids) AND d.type = 'return_credit' AND d.status = 'posted' GROUP BY d.partner_id)
       SELECT ids.sid, COALESCE(bs.outstanding, 0) AS outstanding, COALESCE(bs.overdue_amount, 0) AS overdue_amount, COALESCE(bs.overdue_count, 0) AS overdue_count,
              COALESCE(bs.due_by, 0) AS due_by, COALESCE(pay.amt, 0) - COALESCE(alloc.amt, 0) + COALESCE(adj.amt, 0) AS unapplied
         FROM ids LEFT JOIN bs ON bs.sid = ids.sid LEFT JOIN pay ON pay.sid = ids.sid LEFT JOIN alloc ON alloc.sid = ids.sid LEFT JOIN adj ON adj.sid = ids.sid`,
    )
    .bind(JSON.stringify(supplierIds), today, dueBy ?? "")
    .all<{ sid: number; outstanding: number; overdue_amount: number; overdue_count: number; due_by: number; unapplied: number }>();
  for (const r of results) {
    out.set(r.sid, {
      outstanding: r.outstanding, unapplied: r.unapplied, balance: r.outstanding - r.unapplied,
      overdueAmount: r.overdue_amount, overdueCount: r.overdue_count, dueBy: dueBy ? r.due_by : 0,
    });
  }
  return out;
}

/** Cộng N ngày cho chuỗi YYYY-MM-DD. */
export const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
