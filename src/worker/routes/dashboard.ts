import { Hono } from "hono";
import type { AppBindings } from "../env";
import { can } from "../lib/rbac";
import { vnDate, vnDayRangeUtc } from "../lib/time";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { netTotalSql } from "../lib/revenue-sql";
import { getSettingInt } from "../services/settings";
import { customerDebtAlerts } from "../services/customer-alerts";
import { receivableCard } from "../services/debt-summary";

/**
 * GET /dashboard — tổng hợp "Tổng quan" trong MỘT lần gọi. Mỗi phần chỉ có mặt khi vai trò có quyền tương ứng
 * (không có quyền → khoá không xuất hiện trong JSON), tuyệt đối không trả giá vốn/lãi gộp/lương cho vai trò không được xem.
 * Hỗ trợ tuỳ chọn `?range=today|7d|month` (mặc định `today` để giữ tương thích hoàn toàn).
 */
export const dashboardRoutes = new Hono<AppBindings>();

type DashRange = "today" | "7d" | "month";
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);

function parseRange(raw: string | undefined): DashRange {
  return raw === "7d" || raw === "month" ? raw : "today";
}

function periodBounds(today: string, range: DashRange) {
  if (range === "7d") {
    return { from: addDays(today, -6), to: today, prevFrom: addDays(today, -13), prevTo: addDays(today, -7) };
  }
  if (range === "month") {
    const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), dayNum = Number(today.slice(8, 10));
    const from = `${today.slice(0, 8)}01`;
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const pmStr = String(pm).padStart(2, "0");
    const lastDayPrev = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const prevToDay = String(Math.min(dayNum, lastDayPrev)).padStart(2, "0");
    return { from, to: today, prevFrom: `${py}-${pmStr}-01`, prevTo: `${py}-${pmStr}-${prevToDay}` };
  }
  const yest = addDays(today, -1);
  return { from: today, to: today, prevFrom: yest, prevTo: yest };
}

async function salesForRange(db: D1Database, fromDay: string, toDay: string, withCost: boolean) {
  const fromUtc = vnDayRangeUtc(fromDay).from;
  const toUtc = vnDayRangeUtc(toDay).to;
  const W = `o.status='completed' AND o.completed_at >= ? AND o.completed_at < ?`;
  const byChannel = (
    await db
      .prepare(
        `SELECT o.channel, SUM(CASE WHEN o.kind='sale' THEN 1 ELSE 0 END) AS orders,
                SUM(CASE WHEN o.kind='sale' THEN ${netTotalSql()} ELSE -${netTotalSql()} END) AS revenue
           FROM orders o WHERE ${W} GROUP BY o.channel`,
      )
      .bind(fromUtc, toUtc)
      .all<{ channel: string; orders: number; revenue: number }>()
  ).results;
  const t = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN o.kind='sale' THEN 1 ELSE 0 END),0) AS orders,
              COALESCE(SUM(CASE WHEN o.kind='sale' THEN ${netTotalSql()} ELSE -${netTotalSql()} END),0) AS revenue,
              COALESCE(SUM(CASE WHEN o.kind='return' THEN ${netTotalSql()} ELSE 0 END),0) AS returns
         FROM orders o WHERE ${W}`,
    )
    .bind(fromUtc, toUtc)
    .first<{ orders: number; revenue: number; returns: number }>();
  let grossProfit: number | undefined;
  if (withCost) {
    const cg = await db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN o.kind='sale' THEN ol.cost_amount ELSE -ol.cost_amount END),0) AS cogs
           FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE ${W}`,
      )
      .bind(fromUtc, toUtc)
      .first<{ cogs: number }>();
    grossProfit = t!.revenue - cg!.cogs;
  }
  return { day: toDay, from: fromDay, to: toDay, orders: t!.orders, revenue: t!.revenue, returns: t!.returns, byChannel, ...(withCost ? { grossProfit } : {}) };
}

dashboardRoutes.get("/dashboard", async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const today = vnDate();
  const range = parseRange(c.req.query("range"));
  const period = periodBounds(today, range);
  const out: Record<string, unknown> = { today, range, period, generatedAt: new Date().toISOString() };

  if (can(role, "orders.view")) {
    const withCost = can(role, "prices.view_cost") && can(role, "reports.view");
    const [cur, prev] = await Promise.all([
      salesForRange(db, period.from, period.to, withCost),
      salesForRange(db, period.prevFrom, period.prevTo, withCost),
    ]);
    out.sales = { today: cur, yesterday: prev, current: cur, previous: prev, canSeeCost: withCost };

    const from14 = addDays(today, -13);
    const from7 = addDays(today, -6);
    const { results } = await db
      .prepare(
        `SELECT substr(datetime(substr(o.completed_at,1,19), '+7 hours'),1,10) AS day,
                SUM(CASE WHEN o.kind='sale' THEN ${netTotalSql()} ELSE -${netTotalSql()} END) AS revenue, SUM(CASE WHEN o.kind='sale' THEN 1 ELSE 0 END) AS orders
           FROM orders o WHERE o.status='completed' AND o.completed_at >= ? AND o.completed_at < ? GROUP BY day`,
      )
      .bind(vnDayRangeUtc(from14).from, vnDayRangeUtc(today).to)
      .all<{ day: string; revenue: number; orders: number }>();
    const m = new Map(results.map((r) => [r.day, r]));
    out.series7d = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(from7, i);
      return { day: d, revenue: m.get(d)?.revenue ?? 0, orders: m.get(d)?.orders ?? 0 };
    });
    out.seriesPrev7d = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(from14, i);
      return { day: d, revenue: m.get(d)?.revenue ?? 0, orders: m.get(d)?.orders ?? 0 };
    });
  }

  const todo: Record<string, unknown> = {};
  if (can(role, "approvals.decide")) {
    todo.approvalsPending = (await db.prepare(`SELECT COUNT(*) AS n FROM approvals WHERE status='pending'`).first<{ n: number }>())!.n;
  }
  if (can(role, "orders.online.manage")) {
    todo.onlinePending = (await db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE channel='online' AND kind='sale' AND status='new'`).first<{ n: number }>())!.n;
  }
  if (can(role, "b2b.view")) {
    const r = await db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN delivery_date = ?1 THEN 1 ELSE 0 END),0) AS due_today, COALESCE(SUM(CASE WHEN delivery_date < ?1 THEN 1 ELSE 0 END),0) AS late
           FROM orders WHERE channel='b2b' AND kind='sale' AND status IN ('confirmed','preparing') AND delivery_date IS NOT NULL AND delivery_date <= ?1`,
      )
      .bind(today)
      .first<{ due_today: number; late: number }>();
    todo.b2bDeliveries = { dueToday: r!.due_today, late: r!.late };
    // góp ý khách 9/12 & 13/12/2026: đơn còn dòng giá 0 (chưa biết giá lúc lên đơn, cả POS 1 luồng & B2B cũ) — nhắc tới khi điền giá xong
    const np = await db
      .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN o.status IN ('draft','new','confirmed','completed') THEN 1 ELSE 0 END),0) AS editable FROM orders o
                 WHERE o.channel IN ('pos','b2b') AND o.kind='sale' AND o.status <> 'cancelled' AND EXISTS (SELECT 1 FROM order_lines nl WHERE nl.order_id = o.id AND nl.unit_price = 0)`)
      .first<{ n: number; editable: number }>();
    todo.b2bNoPrice = { orders: np!.n, editable: np!.editable };
  }
  if (can(role, "inventory.view")) {
    const nowIso = new Date().toISOString();
    const soon = new Date(Date.now() + 2 * 86400_000).toISOString();
    const low = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM (SELECT p.id, p.min_stock_milli AS mn,
            COALESCE((SELECT SUM(l.qty_on_hand_milli) FROM lots l WHERE l.product_id = p.id AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at > ?1)), 0) AS onhand
           FROM products p WHERE p.active = 1 AND p.min_stock_milli > 0 AND p.merged_into IS NULL) WHERE onhand < mn`,
      )
      .bind(nowIso)
      .first<{ n: number }>();
    const exp = await db
      .prepare(`SELECT COUNT(*) AS n FROM lots WHERE qty_on_hand_milli > 0 AND status='active' AND expires_at IS NOT NULL AND expires_at > ?1 AND expires_at <= ?2`)
      .bind(nowIso, soon)
      .first<{ n: number }>();
    todo.stock = { lowStock: low!.n, expiringSoon: exp!.n };
  }
  if (can(role, "debt.view")) {
    const r = await db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(os),0) AS amount FROM (
           SELECT ${INVOICE_OUTSTANDING_SQL} AS os, i.due_date AS due FROM invoices i WHERE i.kind <> 'adjustment' AND i.status = 'open'
         ) WHERE os > 0 AND due < ?`,
      )
      .bind(today)
      .first<{ n: number; amount: number }>();
    todo.overdueDebt = { invoices: r!.n, amount: r!.amount };
    // N10: khách nợ vượt hạn mức / quá hạn / quá số ngày nợ tối đa — chỉ cảnh báo, không chặn
    if ((await getSettingInt(db, "customers.debt_alert_enabled", 1)) === 1) todo.customerDebtAlerts = await customerDebtAlerts(db, today);
    // Thẻ "Công nợ phải thu": chỉ có mặt khi có debt.view
    out.receivables = await receivableCard(db, today);
  }
  if (can(role, "hr.schedule")) {
    const a = await db.prepare(`SELECT COUNT(*) AS n FROM attendance_corrections WHERE status='pending'`).first<{ n: number }>();
    const b = await db.prepare(`SELECT COUNT(*) AS n FROM attendance_punches WHERE status='pending' OR review_flag = 1`).first<{ n: number }>();
    todo.attendanceReview = { corrections: a!.n, punches: b!.n };
  }
  out.todo = todo;
  return c.json(out);
});
