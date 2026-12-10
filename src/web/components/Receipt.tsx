import { CHANNELS, METHODS, fmtDate, fmtDateTime, money, qtyText } from "../format";
import { QrImage } from "./QrImage";
import { Button, useAsync } from "./ui";
import { get } from "../api";
import { toast } from "./toast";

export type ReceiptOrder = any;
export const lineName = (l: any, names?: Record<number, string>) => l.productName ?? l.name ?? names?.[l.productId] ?? `Sản phẩm #${l.productId}`;

/** Tiền hàng của dòng TRƯỚC thuế và trước giảm giá (đơn giá × số lượng): line_total đã gồm thuế cộng thêm và đã trừ giảm giá. */
const lineGross = (l: any) => (l.lineTotal ?? 0) - (l.vatAmount ?? 0) + (l.discount ?? 0);
/** Thuế GTGT theo thuế suất [bp, ₫] — chỉ dòng có thuế cộng thêm (vatAmount > 0). */
export function vatByRate(o: ReceiptOrder): [number, number][] {
  const m = new Map<number, number>();
  for (const l of o.lines ?? []) if ((l.vatAmount ?? 0) > 0 && (l.vatRateBp ?? 0) > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + l.vatAmount);
  return [...m].sort((a, b) => a[0] - b[0]);
}

export function receiptText(o: ReceiptOrder, names?: Record<number, string>) {
  const L = (o.lines ?? []).map((l: any) => `${lineName(l, names)} ${qtyText(l.qtyShown ?? l.qtyMilli, l.unit)} x ${money(l.priceShown ?? l.unitPrice)} = ${money(lineGross(l))}`);
  const T = [`Tiền hàng: ${money(o.subtotal)}`, ...(o.discount ? [`Giảm giá: -${money(o.discount)}`] : []), ...vatByRate(o).map(([bp, v]) => `Thuế GTGT ${bp / 100}%: ${money(v)}`)];
  const C = (o.charges ?? []).map((c: any) => `${c.name}: ${money(c.amount)}`);
  const D = o.credit && o.credit.outstanding > 0 ? [`Còn nợ: ${money(o.credit.outstanding)} (hạn ${fmtDate(o.credit.dueDate)})`] : [];
  return [`Rau Huy Hùng — Hoá đơn ${o.code ?? ""}`, fmtDateTime(o.createdAt), ...L, ...(o.subtotal != null ? T : []), ...C, `Tổng: ${money(o.total)}`, ...D].join("\n");
}

type ShopHead = { name?: string; address?: string | null; hotline?: string | null } | null;
let shopCache: Promise<ShopHead> | null = null;
/** Đầu phiếu: tên / địa chỉ / hotline cửa hàng (GET /shop-info, tải một lần mỗi phiên). Lỗi → dùng tên mặc định. */
const shopHead = () => (shopCache ??= get("/shop-info", undefined, { silent: true }).catch(() => { shopCache = null; return null; }) as Promise<ShopHead>);

const num = (n: number) => money(n).replace(/\s?₫$/, "");

export function Receipt({ order, names, change }: { order: ReceiptOrder; names?: Record<number, string>; change?: number }) {
  const o = order;
  // tiền thừa: lúc vừa bán có trong phản hồi; in lại thì tính từ tiền khách đưa (tendered) − số ghi nhận
  const ch = change ?? o.change ?? (o.payments ?? []).reduce((s: number, p: any) => s + Math.max(0, (p.tendered ?? p.amount) - p.amount), 0);
  const shop = useAsync(shopHead, []).data;
  const vat = vatByRate(o);
  const promos: { description: string; amount: number }[] = Array.isArray(o.discounts) ? o.discounts : [];
  const share = async () => {
    const text = receiptText(o, names);
    try {
      if (navigator.share) await navigator.share({ title: `Hoá đơn ${o.code}`, text });
      else { await navigator.clipboard.writeText(text); toast("Đã sao chép nội dung hoá đơn", "ok"); }
    } catch { /* người dùng huỷ */ }
  };
  const cashier = o.cashierName ?? null;
  const seller = o.sellerName && o.sellerName !== cashier ? o.sellerName : null;
  return (
    <div className="stack">
      <div className="receipt print-area" aria-label="Hoá đơn" data-testid="receipt">
        <div className="rc-shop">{(shop?.name || "Rau Huy Hùng").toUpperCase()}</div>
        {shop?.address ? <div className="rc-c">{shop.address}</div> : null}
        {shop?.hotline ? <div className="rc-c">Hotline: {shop.hotline}</div> : null}
        <div className="rc-title">{o.kind === "return" ? "PHIẾU TRẢ HÀNG" : "HOÁ ĐƠN BÁN HÀNG"}</div>
        <hr />
        <div className="l"><span>Số</span><span><b>{o.code}</b></span></div>
        <div className="l"><span>Ngày</span><span>{fmtDateTime(o.completedAt ?? o.createdAt)}</span></div>
        {o.customer?.name || o.customerName ? <div className="l"><span>Khách hàng</span><span>{o.customer?.name ?? o.customerName}</span></div> : <div className="l"><span>Khách hàng</span><span>Khách lẻ</span></div>}
        {cashier ? <div className="l"><span>Thu ngân</span><span>{cashier}</span></div> : null}
        {seller ? <div className="l"><span>Người bán</span><span>{seller}</span></div> : null}
        <div className="rc-grid rc-head"><span>Mặt hàng</span><span className="r">SL</span><span className="r">Đ.giá</span><span className="r">T.tiền</span></div>
        {(o.lines ?? []).map((l: any, i: number) => (
          <div key={l.id ?? i} className="rc-item" data-testid="receipt-line">
            <div className="rc-name">{i + 1}. {lineName(l, names)}{(l.vatAmount ?? 0) > 0 ? <span className="rc-tag"> · VAT {l.vatRateBp / 100}%</span> : null}</div>
            <div className="rc-grid"><span /><span className="r">{qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}</span><span className="r">{num(l.priceShown ?? l.unitPrice)}</span><span className="r">{num(lineGross(l))}</span></div>
            {l.note ? <div className="rc-note">↳ {l.note}</div> : null}
          </div>
        ))}
        <hr />
        {o.subtotal != null ? <div className="l"><span>Tiền hàng</span><span>{money(o.subtotal)}</span></div> : null}
        {o.discount ? <div className="l"><span>Giảm giá</span><span>-{money(o.discount)}</span></div> : null}
        {promos.map((d, i) => <div key={i} className="l rc-sub"><span>trong đó: {d.description}</span><span>-{money(d.amount)}</span></div>)}
        {vat.map(([bp, v]) => <div key={`v${bp}`} className="l" data-testid="receipt-vat"><span>Thuế GTGT {bp / 100}%</span><span>+{money(v)}</span></div>)}
        {(o.charges ?? []).map((c: any, i: number) => <div key={`ch${i}`} className="l" data-testid="receipt-charge"><span>{c.name}</span><span>+{money(c.amount)}</span></div>)}
        <div className="l rc-total"><span>TỔNG CỘNG</span><span>{money(o.total)}</span></div>
        {(o.payments ?? []).map((p: any, i: number) => <div className="l" key={i}><span>{METHODS[p.method] ?? p.method}</span><span>{money(p.tendered ?? p.amount)}</span></div>)}
        {ch ? <div className="l"><span>Tiền thừa</span><span>{money(ch)}</span></div> : null}
        {o.credit && (
          <div data-testid="receipt-credit">
            <hr />
            {o.credit.outstanding > 0 ? (
              <>
                <div className="l rc-total"><span>CÒN NỢ</span><span>{money(o.credit.outstanding)}</span></div>
                <div className="l"><span>Hạn trả</span><span>{fmtDate(o.credit.dueDate)}</span></div>
                {o.credit.qrPayload && (
                  <div style={{ textAlign: "center", marginTop: 6 }} data-testid="receipt-credit-qr">
                    <QrImage value={o.credit.qrPayload} size={150} label={`Mã QR trả nợ ${money(o.credit.outstanding)}`} />
                    <div>Quét mã để trả nợ</div>
                    <div style={{ fontWeight: 700 }}>{o.credit.payCode}</div>
                  </div>
                )}
              </>
            ) : <div style={{ textAlign: "center" }}>Khoản nợ đã được thanh toán đủ</div>}
          </div>
        )}
        <hr />
        <div className="rc-c">Cảm ơn quý khách, hẹn gặp lại!</div>
        {vat.length ? <div className="rc-c rc-sub">Giá trên chưa gồm thuế GTGT; thuế cộng ở dòng Thuế GTGT.</div> : null}
      </div>
      <div className="row">
        <Button className="grow" onClick={() => window.print()}>In hoá đơn</Button>
        <Button className="grow" variant="soft" onClick={share}>Chia sẻ</Button>
      </div>
    </div>
  );
}
