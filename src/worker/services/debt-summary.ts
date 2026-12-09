import { DEBT_CTE } from "./customer-query";
import { foldLike } from "../lib/fold";
import { INVOICE_OUTSTANDING_SQL } from "./debt";
import { likeOf } from "./http";
import type { XlsxSheet } from "./xlsx";

/**
 * Tổng hợp công nợ phải thu theo CÔNG TY (khách mẹ — một MST / một mã công ty) hoặc theo CƠ SỞ (chi nhánh = customer_addresses).
 * Quyết định của chủ: một công ty thường chỉ có một MST → "theo MST" = cấp khách mẹ; hạn mức nợ vẫn tính chung cho công ty
 * (không đổi quy tắc checkCredit).
 *
 * Cùng nguồn số liệu với /debts/receivables và by-branch:
 *  - Cấp công ty: DEBT_CTE (còn nợ hoá đơn, số dư ròng sau khi trừ tiền trả trước chưa gạch / dư có, quá hạn).
 *  - Cấp cơ sở: còn nợ DƯƠNG từng hoá đơn, chi nhánh = COALESCE(invoices.address_id, orders.address_id) (như debtByBranch);
 *    hoá đơn không có chi nhánh (hoặc chi nhánh không thuộc khách) → dòng "Chưa gán cơ sở" của công ty đó.
 *  - Bất biến: Σ outstanding các dòng cơ sở của một công ty (kể cả dòng chưa gán) = outstanding của dòng công ty.
 *    Tiền trả trước chưa gạch nợ / dư có chỉ trừ ở cấp công ty (chưa gắn được với cơ sở nào).
 */

export const UNASSIGNED_LABEL = "Chưa gán cơ sở";

export interface SummaryQuery { group: "company" | "branch"; q?: string; overdueOnly?: boolean }

const daysSince = (today: string, d: string | null) => (d ? Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 86400_000)) : 0);

/** Điều kiện tìm: tên / mã / MST công ty, hoặc mã / tên cơ sở. Bind: like ×5. */
const Q_COMPANY = `(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR REPLACE(COALESCE(cu.tax_code,''),' ','') LIKE ? ESCAPE '\\'
  OR EXISTS (SELECT 1 FROM customer_addresses qa WHERE qa.customer_id = cu.id AND (qa.code LIKE ? ESCAPE '\\' OR qa.label LIKE ? ESCAPE '\\')))`;
const Q_BRANCH = `(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR REPLACE(COALESCE(cu.tax_code,''),' ','') LIKE ? ESCAPE '\\'
  OR COALESCE(a.code,'') LIKE ? ESCAPE '\\' OR COALESCE(a.label,'') LIKE ? ESCAPE '\\')`;
const likes = (q: string) => {
  const l = likeOf(q);
  const t = likeOf(q.replace(/\s/g, ""));
  return [foldLike(q), l, t, l, l];
};

/** MST trùng với một khách KHÁC đang hoạt động (chưa gộp). */
const DUP_SQL = `CASE WHEN TRIM(COALESCE(cu.tax_code,'')) = '' THEN NULL ELSE
  (SELECT c2.id FROM customers c2 WHERE c2.id <> cu.id AND c2.active = 1 AND c2.merged_into IS NULL AND TRIM(c2.tax_code) = TRIM(cu.tax_code) ORDER BY c2.id LIMIT 1) END`;

export async function companySummary(db: D1Database, today: string, q: SummaryQuery) {
  const where = ["cu.merged_into IS NULL", "(d.outstanding > 0 OR d.balance <> 0)"];
  const binds: unknown[] = [today];
  if (q.q) (where.push(Q_COMPANY), binds.push(...likes(q.q)));
  if (q.overdueOnly) where.push("d.overdue_amount > 0");
  const rows = (
    await db
      .prepare(
        `${DEBT_CTE}, brn AS (SELECT customer_id AS cid, COUNT(*) AS n FROM customer_addresses WHERE active = 1 GROUP BY customer_id),
         base AS (
           SELECT cu.id, cu.code, cu.name, cu.tax_code, cu.type, cu.credit_limit, d.outstanding, d.balance, d.overdue_amount, d.overdue_count, d.oldest_due,
                  COALESCE(brn.n, 0) AS branch_count, ${DUP_SQL} AS dup_id
             FROM customers cu JOIN dbt d ON d.cid = cu.id LEFT JOIN brn ON brn.cid = cu.id
            WHERE ${where.join(" AND ")}
         )
         SELECT base.*, c2.code AS dup_code, c2.name AS dup_name FROM base LEFT JOIN customers c2 ON c2.id = base.dup_id
          ORDER BY base.balance DESC, base.id`,
      )
      .bind(...binds)
      .all<any>()
  ).results;
  const items = rows.map((r) => ({
    customerId: r.id, customerCode: r.code, customerName: r.name, taxCode: r.tax_code ?? null, type: r.type,
    outstanding: r.outstanding, balance: r.balance, credit: Math.max(0, -r.balance),
    overdueAmount: r.overdue_amount, overdueCount: r.overdue_count, oldestDue: r.oldest_due ?? null, oldestOverdueDays: daysSince(today, r.oldest_due),
    creditLimit: r.credit_limit ?? 0,
    usedPct: r.credit_limit > 0 ? Math.round((Math.max(0, r.balance) / r.credit_limit) * 100) : null,
    overLimit: r.balance > 0 && r.balance > (r.credit_limit ?? 0),
    branchCount: r.branch_count,
    dupTaxCode: r.dup_id != null,
    dupWith: r.dup_id != null ? { id: r.dup_id, code: r.dup_code, name: r.dup_name } : null,
  }));
  const totals = items.reduce(
    (t, x) => ({ outstanding: t.outstanding + x.outstanding, balance: t.balance + x.balance, overdueAmount: t.overdueAmount + x.overdueAmount, overLimit: t.overLimit + (x.overLimit ? 1 : 0) }),
    { outstanding: 0, balance: 0, overdueAmount: 0, overLimit: 0 },
  );
  return { group: "company" as const, today, items, totals: { ...totals, count: items.length } };
}

export async function branchSummary(db: D1Database, today: string, q: SummaryQuery) {
  const where = ["cu.merged_into IS NULL"];
  const binds: unknown[] = [today];
  if (q.q) (where.push(Q_BRANCH), binds.push(...likes(q.q)));
  if (q.overdueOnly) where.push("bg.overdue > 0");
  const rows = (
    await db
      .prepare(
        `WITH bi AS (
           SELECT i.customer_id AS cid, COALESCE(i.address_id, o.address_id) AS aid, i.due_date AS due, ${INVOICE_OUTSTANDING_SQL} AS os
             FROM invoices i LEFT JOIN orders o ON o.id = i.order_id
            WHERE i.status = 'open' AND i.kind IN ('sale','replacement') AND i.customer_id IS NOT NULL
         ), bg AS (
           SELECT bi.cid, ba.id AS aid, SUM(bi.os) AS outstanding, SUM(CASE WHEN bi.due < ?1 THEN bi.os ELSE 0 END) AS overdue,
                  COUNT(*) AS invoices, MIN(CASE WHEN bi.due < ?1 THEN bi.due END) AS oldest_due
             FROM bi LEFT JOIN customer_addresses ba ON ba.id = bi.aid AND ba.customer_id = bi.cid
            WHERE bi.os > 0 GROUP BY bi.cid, ba.id
         )
         SELECT bg.*, cu.code, cu.name, cu.tax_code, a.code AS bcode, a.label AS blabel
           FROM bg JOIN customers cu ON cu.id = bg.cid LEFT JOIN customer_addresses a ON a.id = bg.aid
          WHERE ${where.join(" AND ")}
          ORDER BY cu.name COLLATE NOCASE, cu.id, (bg.aid IS NULL), a.code, a.id`,
      )
      .bind(...binds)
      .all<any>()
  ).results;
  const items = rows.map((r) => ({
    key: `${r.cid}-${r.aid ?? "x"}`,
    customerId: r.cid, customerCode: r.code, customerName: r.name, taxCode: r.tax_code ?? null,
    addressId: r.aid ?? null, branchCode: r.bcode ?? null, branchLabel: r.aid == null ? UNASSIGNED_LABEL : r.blabel,
    outstanding: r.outstanding, overdue: r.overdue, invoices: r.invoices, oldestDue: r.oldest_due ?? null, oldestOverdueDays: daysSince(today, r.oldest_due),
  }));
  const totals = items.reduce((t, x) => ({ outstanding: t.outstanding + x.outstanding, overdueAmount: t.overdueAmount + x.overdue }), { outstanding: 0, overdueAmount: 0 });
  return { group: "branch" as const, today, items, totals: { ...totals, count: items.length, companies: new Set(items.map((x) => x.customerId)).size } };
}

export function summarySheet(s: Awaited<ReturnType<typeof companySummary>> | Awaited<ReturnType<typeof branchSummary>>): XlsxSheet {
  if (s.group === "company") {
    return {
      name: "Công nợ theo công ty",
      columns: [
        { header: "Mã khách", width: 14 }, { header: "Tên công ty", width: 34 }, { header: "MST", width: 16 }, { header: "Số cơ sở", type: "int", width: 10 },
        { header: "Còn nợ hoá đơn", type: "money", width: 16 }, { header: "Số dư phải thu", type: "money", width: 16 }, { header: "Quá hạn", type: "money", width: 16 },
        { header: "Hạn quá hạn cũ nhất", type: "date", width: 14 }, { header: "Hạn mức", type: "money", width: 16 }, { header: "% hạn mức", type: "int", width: 10 },
        { header: "Ghi chú", width: 30 },
      ],
      rows: s.items.map((x) => [
        x.customerCode, x.customerName, x.taxCode ?? "", x.branchCount, x.outstanding, x.balance, x.overdueAmount, x.oldestDue, x.creditLimit, x.usedPct,
        [x.overLimit ? "Vượt hạn mức" : "", x.dupWith ? `Trùng MST với ${x.dupWith.code}` : ""].filter(Boolean).join("; "),
      ]),
      totalCols: [4, 5, 6],
    };
  }
  return {
    name: "Công nợ theo cơ sở",
    columns: [
      { header: "Mã công ty", width: 14 }, { header: "Tên công ty", width: 30 }, { header: "MST", width: 16 }, { header: "Mã cơ sở", width: 16 }, { header: "Tên cơ sở", width: 28 },
      { header: "Số hoá đơn", type: "int", width: 10 }, { header: "Còn nợ", type: "money", width: 16 }, { header: "Quá hạn", type: "money", width: 16 }, { header: "Hạn quá hạn cũ nhất", type: "date", width: 14 },
    ],
    rows: s.items.map((x) => [x.customerCode, x.customerName, x.taxCode ?? "", x.branchCode ?? "", x.branchLabel, x.invoices, x.outstanding, x.overdue, x.oldestDue]),
    totalCols: [6, 7],
  };
}

/** Thẻ "Công nợ phải thu" ở Tổng quan: tổng phải thu, quá hạn, số khách vượt hạn mức, 5 khách nợ nhiều nhất. Hai truy vấn. */
export async function receivableCard(db: D1Database, today: string) {
  const t = await db
    .prepare(
      `${DEBT_CTE} SELECT COALESCE(SUM(CASE WHEN d.balance > 0 THEN d.balance ELSE 0 END), 0) AS balance,
              COALESCE(SUM(d.overdue_amount), 0) AS overdue,
              COALESCE(SUM(CASE WHEN d.balance > 0 THEN 1 ELSE 0 END), 0) AS debtors,
              COALESCE(SUM(CASE WHEN d.overdue_amount > 0 THEN 1 ELSE 0 END), 0) AS overdue_customers,
              COALESCE(SUM(CASE WHEN d.balance > 0 AND d.balance > cu.credit_limit THEN 1 ELSE 0 END), 0) AS over_limit
         FROM customers cu JOIN dbt d ON d.cid = cu.id WHERE cu.merged_into IS NULL`,
    )
    .bind(today)
    .first<{ balance: number; overdue: number; debtors: number; overdue_customers: number; over_limit: number }>();
  const top = (
    await db
      .prepare(
        `${DEBT_CTE} SELECT cu.id, cu.code, cu.name, cu.tax_code, cu.credit_limit, d.balance, d.overdue_amount
           FROM customers cu JOIN dbt d ON d.cid = cu.id WHERE cu.merged_into IS NULL AND d.balance > 0 ORDER BY d.balance DESC, cu.id LIMIT 5`,
      )
      .bind(today)
      .all<any>()
  ).results;
  return {
    total: t?.balance ?? 0, overdue: t?.overdue ?? 0, debtors: t?.debtors ?? 0, overdueCustomers: t?.overdue_customers ?? 0, overLimit: t?.over_limit ?? 0,
    top: top.map((r) => ({ id: r.id, code: r.code, name: r.name, taxCode: r.tax_code ?? null, balance: r.balance, overdueAmount: r.overdue_amount, creditLimit: r.credit_limit ?? 0 })),
  };
}
