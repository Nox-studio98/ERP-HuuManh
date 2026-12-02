import { vnDate } from "../lib/time";
import { allocateFefoPartial } from "./stock";
import { unitFactor } from "./http";

export const addDaysYmd = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
/** 1 = Thứ 2 … 7 = Chủ nhật (khớp recurring_orders.weekdays). */
export const isoWeekday = (d: string) => new Date(d + "T00:00:00Z").getUTCDay() || 7;

export interface PreviewLine { productId: number; productName: string | null; unit: string; qty: number; needMilli: number; availableMilli: number; shortMilli: number }
export interface PreviewRun {
  recurringId: number; customerId: number; customerName: string; addressId: number | null; addressLabel: string | null;
  date: string; weekday: number; skipped: boolean; skipReason: string | null;
  /** Đã có đơn cho ngày này (do cron hoặc tạo tay) — không tính vào dự báo tồn vì tồn đã được giữ. */
  generated: boolean; orderId: number | null; orderCode: string | null;
  lines: PreviewLine[]; shortCount: number;
}

/**
 * Xem trước các đơn lặp sẽ sinh trong `days` ngày kể từ ngày mai (giờ VN) và dự báo thiếu hàng theo TỒN KHẢ DỤNG hiện tại
 * (tồn − đã giữ, bỏ lô hết hạn trước ngày giao). Không tính hàng sắp về. Chạy theo ngày rồi theo mã mẫu (đúng thứ tự cron sinh đơn);
 * mỗi đơn dự kiến trừ vào phần còn lại của mặt hàng, nên đơn sau thấy thiếu khi đơn trước đã "ăn" hết.
 */
export async function previewRecurring(db: D1Database, days: number, opts: { recurringId?: number; from?: string } = {}): Promise<{ from: string; to: string; days: number; runs: PreviewRun[]; shortTotal: number }> {
  const from = opts.from ?? addDaysYmd(vnDate(), 1);
  const to = addDaysYmd(from, days - 1);
  const store = (await db.prepare(`SELECT id FROM stores WHERE active=1 ORDER BY id LIMIT 1`).first<{ id: number }>())?.id ?? 1;
  const tpls = (await db.prepare(
    `SELECT r.*, cu.name AS customer_name, a.label AS address_label FROM recurring_orders r JOIN customers cu ON cu.id = r.customer_id
       LEFT JOIN customer_addresses a ON a.id = COALESCE(r.address_id, (SELECT id FROM customer_addresses WHERE customer_id = r.customer_id AND active = 1 ORDER BY is_default DESC, id LIMIT 1))
      WHERE r.active = 1 ${opts.recurringId ? "AND r.id = ?" : ""} ORDER BY r.id`,
  ).bind(...(opts.recurringId ? [opts.recurringId] : [])).all<any>()).results;
  const skips = (await db.prepare(`SELECT recurring_id, skip_date, reason FROM recurring_order_skips WHERE skip_date >= ? AND skip_date <= ?`).bind(from, to).all<any>()).results;
  const skipOf = new Map(skips.map((s) => [`${s.recurring_id}|${s.skip_date}`, s.reason as string | null]));
  const made = (await db.prepare(`SELECT id, code, recurring_template_id t, delivery_date d FROM orders WHERE recurring_template_id IS NOT NULL AND delivery_date >= ? AND delivery_date <= ? AND status <> 'cancelled'`).bind(from, to).all<any>()).results;
  const madeOf = new Map(made.map((m) => [`${m.t}|${m.d}`, m]));
  const names = new Map<number, string>();
  const factors = new Map<string, number>();
  const consumed = new Map<number, number>(); // productId → đã dự kiến dùng
  const availCache = new Map<string, number>();
  const availAt = async (pid: number, date: string) => {
    const k = `${pid}|${date}`;
    if (!availCache.has(k)) availCache.set(k, (await allocateFefoPartial(db, pid, 1e12, store, { at: `${date}T23:59:59.000Z` })).alloc.reduce((s, a) => s + a.qtyMilli, 0));
    return availCache.get(k)!;
  };
  const runs: PreviewRun[] = [];
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) {
    const wd = isoWeekday(d);
    for (const t of tpls) {
      if (!String(t.weekdays).split(",").map((x) => Number(x.trim())).includes(wd)) continue;
      const key = `${t.id}|${d}`;
      const skipped = skipOf.has(key);
      const exist = madeOf.get(key);
      const lines: PreviewLine[] = [];
      for (const l of JSON.parse(t.lines_json) as { productId: number; unit: string; qty: number }[]) {
        if (!names.has(l.productId)) names.set(l.productId, (await db.prepare(`SELECT name FROM products WHERE id = ?`).bind(l.productId).first<{ name: string }>())?.name ?? "");
        const fk = `${l.productId}|${l.unit}`;
        if (!factors.has(fk)) factors.set(fk, await unitFactor(db, l.productId, l.unit));
        const need = Math.round(l.qty * factors.get(fk)!);
        let avail = 0, short = 0;
        if (!skipped && !exist) {
          const left = Math.max(0, (await availAt(l.productId, d)) - (consumed.get(l.productId) ?? 0));
          avail = left;
          short = Math.max(0, need - left);
          consumed.set(l.productId, (consumed.get(l.productId) ?? 0) + Math.min(need, left));
        }
        lines.push({ productId: l.productId, productName: names.get(l.productId) || null, unit: l.unit, qty: l.qty, needMilli: need, availableMilli: avail, shortMilli: short });
      }
      runs.push({
        recurringId: t.id, customerId: t.customer_id, customerName: t.customer_name, addressId: t.address_id, addressLabel: t.address_label ?? null,
        date: d, weekday: wd, skipped, skipReason: skipOf.get(key) ?? null, generated: !!exist, orderId: exist?.id ?? null, orderCode: exist?.code ?? null,
        lines, shortCount: lines.filter((x) => x.shortMilli > 0).length,
      });
    }
  }
  return { from, to, days, runs, shortTotal: runs.reduce((s, r) => s + r.shortCount, 0) };
}
