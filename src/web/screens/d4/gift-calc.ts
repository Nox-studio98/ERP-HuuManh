/** Tính nhanh phía trình duyệt khi người dùng kéo biên / đổi số lượng. Máy chủ luôn tính lại khi áp giá (services/gift.ts). */
export type PriceCfg = { mode: "margin" | "markup" | "manual"; marginBp: number; markupMilli: number; roundTo: number; manualPrice: number };

export const ceilTo = (v: number, step: number) => (step > 1 ? Math.ceil(v / step) * step : Math.ceil(v));

export function suggest(cost: number, c: PriceCfg) {
  if (cost <= 0 && c.mode !== "manual") return null;
  let raw: number, price: number;
  if (c.mode === "manual") raw = price = c.manualPrice;
  else {
    raw = c.mode === "margin" ? Math.ceil((cost * 10000) / (10000 - Math.min(c.marginBp, 9500))) : Math.ceil((cost * c.markupMilli) / 1000);
    price = ceilTo(raw, c.roundTo);
  }
  if (price <= 0) return null;
  return { raw, price, profit: price - cost, realMarginBp: Math.round(((price - cost) * 10000) / price), markupMilli: cost > 0 ? Math.round((price * 1000) / cost) : null };
}

export const pct = (bp: number | null | undefined, digits = 1) => (bp == null ? "—" : `${(bp / 100).toLocaleString("vi-VN", { maximumFractionDigits: digits })}%`);
export const times = (milli: number | null | undefined) => (milli == null ? "—" : `×${(milli / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const num0 = (n: number | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("vi-VN").format(Math.round(n)));
