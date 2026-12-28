/**
 * Mẫu tin nhắn gửi Zalo — HÀM THUẦN (không DOM, không gọi API) nên test được trong workerd.
 * Quy ước: tiền VND nguyên; số lượng của dòng đã quy đổi theo đơn vị dòng (qty) hoặc milli (qtyMilli).
 * TUYỆT ĐỐI không đưa giá vốn / lãi / lương vào tin gửi khách; tin cho NCC chỉ có giá nhập khi `allowCost` và `withPrice`.
 */
import { fmtDay, money as moneyNb, num, qtyText, todayVN, unitLabel } from "../format";
/** Tin nhắn gửi Zalo/SMS dùng dấu cách thường trước ₫ (không dùng NBSP) để dán và tìm kiếm không lỗi. */
const money = (n: number | null | undefined) => moneyNb(n).replace(/\u00a0/g, " ");

export type ShopInfo = { name?: string | null; address?: string | null; hotline?: string | null; bank?: { bankName?: string | null; account: string; accountName?: string | null } | null };

const BRAND = "Rau Huy Hùng";
const qtyU = (qty: number | null | undefined, unit: string) => `${num(qty)} ${unitLabel(unit)}`;
const contact = (shop?: ShopInfo | null) => (shop?.hotline ? ` Liên hệ: ${shop.hotline}` : "");
const clean = (lines: (string | null | false | undefined)[]) => lines.filter((x): x is string => typeof x === "string" && x !== "").join("\n");
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const WEIGHT_NOTE = "Hàng cân theo ký, số tiền chốt theo cân thực tế khi giao.";

/* ------------------------------------------------------------------ 1. Đơn đặt NCC */
export type PoMessageOpts = {
  /** Người dùng có quyền xem giá nhập (prices.view_cost). Không có quyền thì KHÔNG BAO GIỜ có giá trong tin. */
  allowCost: boolean;
  /** Công tắc "Kèm giá nhập". */
  withPrice: boolean;
  shop?: ShopInfo | null;
};

export function poMessage(po: any, o: PoMessageOpts): string {
  const priced = o.allowCost && o.withPrice;
  const lines: any[] = po.lines ?? [];
  const rows = lines.map((l, i) => {
    let s = `${i + 1}. ${l.productName} — ${qtyU(l.orderQty, l.orderUnit)}`;
    if (l.orderUnit !== l.baseUnit && l.qtyMilli != null) s += ` (${qtyText(l.qtyMilli, l.baseUnit)})`;
    if (priced && l.unitCost != null && l.qtyMilli != null) {
      s += ` x ${money(l.unitCost)}/${unitLabel(l.baseUnit)} = ${money(Math.round((l.unitCost * l.qtyMilli) / 1000))}`;
    }
    return s;
  });
  const allPriced = lines.length > 0 && lines.every((l) => l.unitCost != null);
  const where = o.shop?.address ? ` tại ${o.shop.address}` : "";
  const when = po.expectedDate ? fmtDay(po.expectedDate) : "sớm nhất có thể";
  return clean([
    `${BRAND} đặt hàng — ${po.code}`,
    `Giao: ${when}${where}`,
    ...rows,
    priced && allPriced && po.total != null && `Tổng: ${money(po.total)}`,
    po.note && `Ghi chú: ${po.note}`,
    `Anh/chị xác nhận số lượng giúp em ạ.${contact(o.shop)}`,
  ]);
}

/* ------------------------------------------------------------------ 2. Xác nhận đơn sỉ */
export function b2bOrderMessage(d: any, shop?: ShopInfo | null): string {
  const lines: any[] = d.lines ?? [];
  const sum = lines.reduce((s, l) => s + (l.lineTotal ?? 0), 0);
  const vatByLine = !!d.vatByLine; // đơn thuế theo dòng: chênh giữa tổng và tiền hàng là thuế GTGT, không phải phí khác
  const fee = vatByLine ? 0 : (d.total ?? sum) - sum;
  const vatRates = new Map<number, number>();
  for (const l of lines) if ((l.vatRateBp ?? 0) > 0) vatRates.set(l.vatRateBp, (vatRates.get(l.vatRateBp) ?? 0) + (l.vatAmount ?? 0));
  const place = d.address ? ` tại ${d.addressLabel ? `${d.addressLabel} — ` : ""}${d.address}` : d.addressLabel ? ` tại ${d.addressLabel}` : "";
  const byWeight = lines.some((l) => l.sellByWeight);
  const terms = Number(d.paymentTermsDays) || 0;
  return clean([
    `${BRAND} xác nhận đơn ${d.code}${d.customerName ? ` — ${d.customerName}` : ""}`,
    `Giao: ${fmtDay(d.deliveryDate)}${place}`,
    ...lines.map((l, i) => `${i + 1}. ${l.productName} — ${qtyU(l.qty, l.unit)} x ${money(l.unitPrice)}/${unitLabel(l.unit)} = ${money(l.lineTotal)}`),
    vatByLine && `Tổng tiền hàng: ${money(d.subtotal ?? sum)}`,
    ...(vatByLine ? [...vatRates].sort((a, b) => a[0] - b[0]).map(([bp, v]) => `Thuế GTGT ${bp / 100}%: ${money(v)}`) : []),
    fee > 0 && `Phí khác: ${money(fee)}`,
    `Tổng cộng: ${money(d.total)}`,
    byWeight && WEIGHT_NOTE,
    terms > 0 && `Đơn bán công nợ, thanh toán trong ${terms} ngày kể từ ngày giao.`,
    `Cảm ơn ${String(d.customerHonorific ?? "").trim() || "quý khách"} đã đặt hàng ạ.${contact(shop)}`,
  ]);
}

function quoteTaxLines(q: any, lines: any[]): string[] {
  const m = new Map<number, number>();
  for (const l of lines) if ((l.vatRateBp ?? 0) > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + (l.vatAmount ?? 0));
  return [`Tổng tiền hàng: ${money(q.subtotal)}`, ...[...m].sort((a, b) => a[0] - b[0]).map(([bp, v]) => `Thuế GTGT ${bp / 100}%: ${money(v)}`), `Tổng cộng: ${money(q.total ?? q.subtotal)}`];
}

/* ------------------------------------------------------------------ 3. Báo giá */
export function quoteMessage(q: any, shop?: ShopInfo | null): string {
  const lines: any[] = q.lines ?? [];
  const byWeight = lines.some((l) => l.sellByWeight);
  return clean([
    `${BRAND} gửi báo giá ${q.code}${q.customerName ? ` — ${q.customerName}` : ""}`,
    q.validFrom && q.validUntil
      ? `Hiệu lực từ: ${fmtDay(q.validFrom)} · Hiệu lực đến: ${fmtDay(q.validUntil)}`
      : q.validUntil && `Hiệu lực đến: ${fmtDay(q.validUntil)}`,
    ...lines.map((l, i) => `${i + 1}. ${l.productName} — ${money(l.priceShown ?? l.unitPrice)}/${unitLabel(l.unit)}${l.qty != null ? ` (SL ${qtyU(l.qty, l.unit)})` : ""}`),
    // báo giá có thuế theo dòng: nêu tiền hàng, từng mức thuế, tổng (có SL)
    ...(q.vatByLine && lines.some((l) => l.qty != null) ? quoteTaxLines(q, lines) : []),
    q.note && `Điều kiện: ${q.note}`,
    byWeight && WEIGHT_NOTE,
    `Anh/chị xem giúp em và phản hồi để em lên đơn ạ.${contact(shop)}`,
  ]);
}

/* ------------------------------------------------------------------ 4. Nhắc công nợ */
export type DebtDoc = { code: string; issueDate?: string | null; dueDate?: string | null; outstanding: number };
export function debtReminderMessage(o: { customerName: string; docs: DebtDoc[]; shop?: ShopInfo | null; today?: string; soonDays?: number }): string {
  const today = o.today ?? todayVN();
  const soon = o.soonDays ?? 7;
  const docs = o.docs.filter((x) => x.outstanding > 0);
  const total = docs.reduce((s, x) => s + x.outstanding, 0);
  const tag = (x: DebtDoc) => {
    if (!x.dueDate) return "";
    const diff = daysBetween(x.dueDate.slice(0, 10), today);
    return diff > 0 ? `quá hạn ${diff} ngày` : diff === 0 ? "đến hạn hôm nay" : `còn ${-diff} ngày`;
  };
  const rank = (x: DebtDoc) => (x.dueDate && x.dueDate.slice(0, 10) < today ? 0 : 1);
  const shown = docs.filter((x) => !x.dueDate || x.dueDate.slice(0, 10) <= addDays(today, soon)).sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const rest = docs.filter((x) => !shown.includes(x)).reduce((s, x) => s + x.outstanding, 0);
  const bank = o.shop?.bank;
  return clean([
    `${BRAND} xin nhắc công nợ`,
    `Kính gửi ${o.customerName},`,
    `Số dư nợ hiện tại: ${money(total)}`,
    shown.length > 0 && "Các khoản quá hạn / sắp đến hạn:",
    ...shown.map((x) => `- ${x.code}${x.issueDate ? ` (ngày ${fmtDay(x.issueDate)})` : ""}: ${money(x.outstanding)}${x.dueDate ? ` — hạn ${fmtDay(x.dueDate)}, ${tag(x)}` : ""}`),
    rest > 0 && `Các khoản chưa đến hạn: ${money(rest)}`,
    bank && `Chuyển khoản: ${[bank.bankName, bank.account, bank.accountName].filter(Boolean).join(" — ")}`,
    `Anh/chị sắp xếp thanh toán giúp em ạ. Nếu đã chuyển rồi, xin bỏ qua tin này.${contact(o.shop)}`,
  ]);
}

function addDays(ymd: string, n: number) {
  return new Date(Date.parse(ymd) + n * 86400000).toISOString().slice(0, 10);
}
