import { DEBT_CTE } from "./customer-query";
import { getSettingInt } from "./settings";

/**
 * N10: tiện ích Tổng quan "khách nợ vượt hạn mức / quá hạn / nợ quá số ngày tối đa". Chỉ cảnh báo, KHÔNG chặn giao dịch
 * (chặn do checkCredit / POS lo). Ngưỡng ngày: settings customers.debt_max_days (0 = tắt).
 */
export async function customerDebtAlerts(db: D1Database, today: string) {
  const maxDays = await getSettingInt(db, "customers.debt_max_days", 0);
  const oldestLimit = maxDays > 0 ? new Date(Date.parse(today + "T00:00:00Z") - maxDays * 86400_000).toISOString().slice(0, 10) : null;
  const rows = (
    await db
      .prepare(
        `${DEBT_CTE}
         SELECT cu.id, cu.code, cu.name, cu.type, cu.credit_limit, d.balance, d.overdue_amount, d.overdue_count, d.oldest_due, d.oldest_issue
           FROM customers cu JOIN dbt d ON d.cid = cu.id
          WHERE cu.merged_into IS NULL AND d.balance > 0
            AND (d.overdue_count > 0 OR d.balance > cu.credit_limit OR (?2 IS NOT NULL AND d.oldest_issue IS NOT NULL AND d.oldest_issue < ?2))
          ORDER BY d.overdue_amount DESC, d.balance DESC LIMIT 20`,
      )
      .bind(today, oldestLimit)
      .all<any>()
  ).results;
  const items = rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, type: r.type, balance: r.balance, overdueAmount: r.overdue_amount, creditLimit: r.credit_limit,
    overdueDays: r.oldest_due ? Math.max(0, Math.round((Date.parse(today) - Date.parse(r.oldest_due)) / 86400_000)) : 0,
    reasons: [r.overdue_count > 0 ? "overdue" : null, r.balance > r.credit_limit ? "over_limit" : null, oldestLimit && r.oldest_issue && r.oldest_issue < oldestLimit ? "over_days" : null].filter(Boolean),
  }));
  return { count: items.length, items };
}
