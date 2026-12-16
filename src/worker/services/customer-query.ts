import { z } from "zod";
import { foldLike } from "../lib/fold";
import { AppError } from "../lib/errors";
import { addVnRange, likeOf } from "./http";
import { INVOICE_OUTSTANDING_SQL } from "./debt";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Truy vấn tổng hợp cho danh sách khách (một điểm vào /customers):
 *  - DEBT_CTE: công nợ MỌI khách trong MỘT truy vấn nhóm (thay cho N+1 `customerDebtStatus` từng dòng). Công thức giống hệt
 *    `customerDebtStatus` (test so khớp): balance = outstanding − tiền/điều chỉnh chưa gạch − số dư có (trả hàng / giảm giá hồi tố / dư có đầu kỳ).
 *    Bind ?1 = hôm nay (YYYY-MM-DD giờ VN).
 *  - SPEND/LAST/ORDERS_N: "Tổng bán" thống nhất cho cả hai loại = đơn hoàn tất trừ phiếu trả (có thuế) — chốt KH8 của phiên đối chiếu.
 */
export const DEBT_CTE = `
WITH inv AS (
  SELECT i.customer_id AS cid, i.due_date AS due_date, i.issue_date AS issue_date, ${INVOICE_OUTSTANDING_SQL} AS os
    FROM invoices i WHERE i.status = 'open' AND i.kind IN ('sale','replacement') AND i.customer_id IS NOT NULL
), invg AS (
  SELECT cid,
         SUM(CASE WHEN os > 0 THEN os ELSE 0 END) AS outstanding,
         SUM(CASE WHEN os < 0 THEN -os ELSE 0 END) AS neg_credit,
         SUM(CASE WHEN os > 0 AND due_date < ?1 THEN os ELSE 0 END) AS overdue_amount,
         SUM(CASE WHEN os > 0 AND due_date < ?1 THEN 1 ELSE 0 END) AS overdue_count,
         MIN(CASE WHEN os > 0 THEN issue_date END) AS oldest_issue,
         MIN(CASE WHEN os > 0 AND due_date < ?1 THEN due_date END) AS oldest_due
    FROM inv GROUP BY cid
), adjcr AS (
  SELECT customer_id AS cid, SUM(-total) AS amt
    FROM invoices WHERE status = 'open' AND kind = 'adjustment' AND original_invoice_id IS NULL AND total < 0 AND customer_id IS NOT NULL GROUP BY customer_id
), payin AS (
  SELECT partner_id AS cid, SUM(amount) AS amt FROM debt_payments WHERE partner_type = 'customer' AND direction = 'in' AND status = 'posted' GROUP BY partner_id
), payalloc AS (
  SELECT p.partner_id AS cid, SUM(x.amount) AS amt FROM debt_allocations x JOIN debt_payments p ON p.id = x.payment_id
   WHERE p.partner_type = 'customer' AND p.direction = 'in' AND p.status = 'posted' GROUP BY p.partner_id
), adjall AS (
  SELECT partner_id AS cid, SUM(amount) AS amt FROM debt_adjustments WHERE partner_type = 'customer' AND status = 'posted' AND type <> 'opening_balance' GROUP BY partner_id
), adjalloc AS (
  SELECT d.partner_id AS cid, SUM(x.amount) AS amt FROM debt_allocations x JOIN debt_adjustments d ON d.id = x.adjustment_id
   WHERE d.partner_type = 'customer' AND d.status = 'posted' AND d.type <> 'opening_balance' GROUP BY d.partner_id
), opencr AS (
  SELECT d.partner_id AS cid, SUM(d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0)) AS amt
    FROM debt_adjustments d WHERE d.partner_type = 'customer' AND d.type = 'opening_balance' AND d.status = 'posted' GROUP BY d.partner_id
), usedcr AS (
  SELECT partner_id AS cid, SUM(amount) AS amt FROM debt_adjustments WHERE partner_type = 'customer' AND type = 'return_credit' AND status = 'posted' GROUP BY partner_id
), refunded AS (
  SELECT partner_id AS cid, SUM(amount) AS amt FROM debt_payments WHERE partner_type = 'customer' AND direction = 'out' AND status = 'posted' GROUP BY partner_id
), dbt AS (
  SELECT cu.id AS cid,
         COALESCE(g.outstanding, 0) AS outstanding,
         COALESCE(g.outstanding, 0)
           - (COALESCE(pi.amt, 0) - COALESCE(pa.amt, 0))
           - (COALESCE(aa.amt, 0) - COALESCE(al.amt, 0))
           - MAX(0, COALESCE(g.neg_credit, 0) + COALESCE(ac.amt, 0) + COALESCE(oc.amt, 0) - COALESCE(uc.amt, 0) - COALESCE(rf.amt, 0)) AS balance,
         COALESCE(g.overdue_amount, 0) AS overdue_amount,
         COALESCE(g.overdue_count, 0) AS overdue_count,
         g.oldest_issue AS oldest_issue,
         g.oldest_due AS oldest_due
    FROM customers cu
    LEFT JOIN invg g ON g.cid = cu.id LEFT JOIN adjcr ac ON ac.cid = cu.id LEFT JOIN payin pi ON pi.cid = cu.id LEFT JOIN payalloc pa ON pa.cid = cu.id
    LEFT JOIN adjall aa ON aa.cid = cu.id LEFT JOIN adjalloc al ON al.cid = cu.id LEFT JOIN opencr oc ON oc.cid = cu.id
    LEFT JOIN usedcr uc ON uc.cid = cu.id LEFT JOIN refunded rf ON rf.cid = cu.id
)`;

export const SPEND = `(SELECT COALESCE(SUM(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END), 0) FROM orders o WHERE o.customer_id = cu.id AND o.status = 'completed')`;
export const LAST = `(SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = cu.id AND o.kind = 'sale' AND o.status = 'completed')`;
export const ORDERS_N = `(SELECT COUNT(*) FROM orders o WHERE o.customer_id = cu.id AND o.kind = 'sale' AND o.status = 'completed')`;

export interface DebtRow { cid: number; outstanding: number; balance: number; overdue_amount: number; overdue_count: number; oldest_issue: string | null; oldest_due: string | null }

/** Công nợ của một nhóm khách (hoặc tất cả khi ids rỗng) trong MỘT truy vấn. */
export async function customerDebtBulk(db: D1Database, today: string, ids?: number[]): Promise<Map<number, DebtRow>> {
  const where = ids ? `WHERE cid ${IN_J}` : "";
  const rows = (await db.prepare(`${DEBT_CTE} SELECT * FROM dbt ${where}`).bind(today, ...(ids ? [jarr(ids)] : [])).all<DebtRow>()).results;
  return new Map(rows.map((r) => [r.cid, r]));
}

/** Tháng của ngày sinh (chuỗi YYYY-MM-DD hoặc MM-DD) → 'MM'. */
export const BIRTH_MONTH = `substr(cu.birthday, length(cu.birthday) - 4, 2)`;

/** CTE tổng bán / lần mua gần nhất / số lần mua của mọi khách (nối sau DEBT_CTE bằng dấu phẩy). */
export const SP_CTE = `sp AS (
  SELECT customer_id AS cid,
         SUM(CASE WHEN kind = 'sale' THEN total ELSE -total END) AS spend,
         MAX(CASE WHEN kind = 'sale' THEN created_at END) AS last_at,
         SUM(CASE WHEN kind = 'sale' THEN 1 ELSE 0 END) AS n
    FROM orders WHERE status = 'completed' AND customer_id IS NOT NULL GROUP BY customer_id
)`;

export const listQuery = z.object({
  type: z.enum(["retail", "b2b"]).optional(),
  q: z.string().trim().max(100).optional(),
  groupId: z.coerce.number().int().positive().optional(),
  ownerUserId: z.coerce.number().int().positive().optional(),
  status: z.enum(["active", "inactive", "anonymized", "merged", "all"]).default("all"),
  debt: z.enum(["none", "any", "overdue", "over_limit"]).optional(), // over_limit: bộ lọc cũ, bỏ qua (đã bỏ hạn mức nợ)
  purchased: z.enum(["0", "1"]).optional(),
  lastFrom: z.string().optional(),
  lastTo: z.string().optional(),
  spendMin: z.coerce.number().int().optional(),
  spendMax: z.coerce.number().int().optional(),
  area: z.string().trim().max(60).optional(),
  birthdayMonth: z.coerce.number().int().min(1).max(12).optional(),
  hasPoints: z.enum(["0", "1"]).optional(),
  /** PR 4a thay bộ lọc "Loại khách": có / không có mã số thuế, có / không có chi nhánh đang dùng. */
  hasTaxCode: z.enum(["0", "1"]).optional(),
  hasBranch: z.enum(["0", "1"]).optional(),
  sort: z.enum(["id_desc", "name", "spend_desc", "debt_desc", "last_desc", "code"]).default("id_desc"),
  offset: z.coerce.number().int().min(0).default(0),
  /** ids=1,2,3 (tối đa 100): lấy đúng các khách — ô chọn khách hiển thị khách đã chọn dù không nằm trong kết quả tìm gần nhất. */
  ids: z.string().max(2000).transform((v) => [...new Set(v.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100)).optional(),
});

/** Điều kiện lọc dùng chung cho danh sách + xuất file. `dv` = có debt.view, `pii` = có customers.view_pii. */
export function customerFilter(q: z.infer<typeof listQuery>, dv: boolean, pii: boolean, skipType = false) {
  if ((q.debt || q.sort === "debt_desc") && !dv) throw new AppError(403, "forbidden", "Lọc hoặc sắp xếp theo công nợ cần quyền xem công nợ");
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q.type && !skipType) (where.push("cu.type = ?"), binds.push(q.type));
  if (q.ids) (where.push(q.ids.length ? `cu.id ${IN_J}` : "0"), q.ids.length && binds.push(jarr(q.ids)));
  if (q.groupId) (where.push("cu.customer_group_id = ?"), binds.push(q.groupId));
  if (q.ownerUserId) (where.push("cu.owner_user_id = ?"), binds.push(q.ownerUserId));
  if (q.status === "active") where.push("cu.active = 1 AND cu.merged_into IS NULL");
  else if (q.status === "inactive") where.push("cu.active = 0 AND cu.merged_into IS NULL AND cu.anonymized_at IS NULL");
  else if (q.status === "anonymized") where.push("cu.anonymized_at IS NOT NULL");
  else if (q.status === "merged") where.push("cu.merged_into IS NOT NULL");
  else where.push("cu.merged_into IS NULL");
  if (q.q) {
    const like = likeOf(q.q);
    // SĐT/email chỉ tìm được khi có customers.view_pii (tránh dò danh bạ qua kết quả lọc)
    where.push(pii ? "(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR cu.tax_code LIKE ? ESCAPE '\\' OR cu.phone LIKE ? ESCAPE '\\')" : "(cu.name_fold LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR cu.tax_code LIKE ? ESCAPE '\\')");
    binds.push(foldLike(q.q), like, like);
    if (pii) binds.push(like);
  }
  if (q.debt === "any") where.push("COALESCE(d.balance, 0) > 0");
  if (q.debt === "none") where.push("COALESCE(d.balance, 0) <= 0");
  if (q.debt === "overdue") where.push("COALESCE(d.overdue_count, 0) > 0");
  if (q.purchased === "0") where.push("sp.last_at IS NULL");
  if (q.purchased === "1") where.push("sp.last_at IS NOT NULL");
  addVnRange({ from: q.lastFrom, to: q.lastTo }, "sp.last_at", where, binds);
  if (q.spendMin !== undefined) (where.push("COALESCE(sp.spend, 0) >= ?"), binds.push(q.spendMin));
  if (q.spendMax !== undefined) (where.push("COALESCE(sp.spend, 0) <= ?"), binds.push(q.spendMax));
  if (q.area) (where.push("cu.area = ?"), binds.push(q.area));
  if (q.birthdayMonth) (where.push(`${BIRTH_MONTH} = ?`), binds.push(String(q.birthdayMonth).padStart(2, "0")));
  if (q.hasPoints === "1") where.push("cu.points > 0");
  if (q.hasPoints === "0") where.push("cu.points = 0");
  if (q.hasTaxCode === "1") where.push("COALESCE(TRIM(cu.tax_code), '') <> ''");
  if (q.hasTaxCode === "0") where.push("COALESCE(TRIM(cu.tax_code), '') = ''");
  const BR = "EXISTS (SELECT 1 FROM customer_addresses a WHERE a.customer_id = cu.id AND a.active = 1)";
  if (q.hasBranch === "1") where.push(BR);
  if (q.hasBranch === "0") where.push(`NOT ${BR}`);
  return { where, binds };
}

export const FROM = `FROM customers cu
  LEFT JOIN customer_groups g ON g.id = cu.customer_group_id
  LEFT JOIN users u ON u.id = cu.owner_user_id
  LEFT JOIN dbt d ON d.cid = cu.id
  LEFT JOIN sp ON sp.cid = cu.id`;
export const WITH = `${DEBT_CTE}, ${SP_CTE}`;
export const SORTS: Record<string, string> = {
  id_desc: "cu.id DESC", name: "cu.name COLLATE NOCASE ASC, cu.id DESC", code: "cu.code ASC", spend_desc: "COALESCE(sp.spend, 0) DESC, cu.id DESC",
  debt_desc: "COALESCE(d.balance, 0) DESC, cu.id DESC", last_desc: "sp.last_at DESC, cu.id DESC",
};
