import { useRef } from "react";
import { METHODS, fmtDate, fmtDateTime, money, qtyText, unitLabel } from "../format";
import { vatRateText, vatSummary } from "../../worker/lib/customer-vat";
import { QrImage } from "./QrImage";
import { Button } from "./ui";
import { A4Foot, A4Head, A4Lines, A4Sheet, BankLines, Party, Signatures, TotTable, Words, printPaper, usePrintProfile, type TotRow } from "./print-kit";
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
  return [`Hoá đơn ${o.code ?? ""}`, fmtDateTime(o.createdAt), ...L, ...(o.subtotal != null ? T : []), ...C, `Tổng: ${money(o.total)}`, ...D].join("\n");
}

const num = (n: number) => money(n).replace(/\s?₫$/, "");

/**
 * Hoá đơn bán lẻ / phiếu trả hàng khổ A4 kiểu A (12/12/2026: bỏ giấy nhiệt 80/58mm) — cùng bố cục hoá đơn sỉ:
 * đầu phiếu (Số, Ngày), khách / thu ngân / người bán, bảng hàng kẻ ô, ô thanh toán + bảng tổng, bằng chữ, còn nợ + QR trả nợ, ký tên, chân phiếu.
 * Trên màn hình hiện như tờ A4 thu nhỏ; nút "In hoá đơn" in đúng tờ này.
 */
export function Receipt({ order, names, change }: { order: ReceiptOrder; names?: Record<number, string>; change?: number }) {
  const o = order;
  // tiền thừa: lúc vừa bán có trong phản hồi; in lại thì tính từ tiền khách đưa (tendered) − số ghi nhận
  const ch = change ?? o.change ?? (o.payments ?? []).reduce((s: number, p: any) => s + Math.max(0, (p.tendered ?? p.amount) - p.amount), 0);
  const p = usePrintProfile();
  const ref = useRef<HTMLDivElement>(null);
  const isReturn = o.kind === "return";
  const lines: any[] = o.lines ?? [];
  const hasVat = lines.some((l) => (l.vatAmount ?? 0) > 0 && (l.vatRateBp ?? 0) > 0);
  // một dòng thuế cho cả đơn, ghi thuế suất theo loại khách ("Thuế GTGT 5%" / "Thuế GTGT KKKNT"), 12/12/2026
  const vs = vatSummary(lines);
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
  const customer = o.customer?.name ?? o.customerName ?? "Khách lẻ";
  const totals: TotRow[] = [
    ...(o.subtotal != null ? [{ label: "Tiền hàng", amount: o.subtotal }] : []),
    ...(o.discount ? [{ label: "Giảm giá", amount: o.discount, sign: "-" as const }] : []),
    ...promos.map((d) => ({ label: `trong đó: ${d.description}`, amount: d.amount, sign: "-" as const, sub: true })),
    ...(vs ? [{ label: vs.label, amount: vs.amount, sign: "+" as const, testid: "receipt-vat" }] : []),
    ...(o.charges ?? []).map((c: any) => ({ label: c.name, amount: c.amount, sign: "+" as const, testid: "receipt-charge" })),
    { label: isReturn ? "TỔNG TIỀN TRẢ" : "TỔNG CỘNG", amount: o.total ?? 0, strong: true, testid: "receipt-total" },
  ];
  const pays: TotRow[] = [
    ...(o.payments ?? []).map((x: any) => ({ label: METHODS[x.method] ?? x.method, amount: x.tendered ?? x.amount })),
    ...(ch ? [{ label: "Tiền thừa", amount: ch }] : []),
  ];
  const cr = o.credit;
  return (
    <div className="stack">
      <div className="row">
        <Button className="grow" onClick={() => printPaper(ref.current)}>In hoá đơn</Button>
        <Button className="grow" variant="soft" onClick={share}>Chia sẻ</Button>
      </div>
      <A4Sheet elRef={ref} label="Hoá đơn" testid="receipt">
        <A4Head p={p} title={isReturn ? "PHIẾU TRẢ HÀNG" : "HOÁ ĐƠN BÁN HÀNG"}
          meta={[<>Số: <span data-testid="receipt-code">{o.code}</span></>, `Ngày: ${fmtDateTime(o.completedAt ?? o.createdAt)}`]} />
        <Party items={[
          { label: "Khách hàng", value: customer, bold: true },
          ...(cashier ? [{ label: "Thu ngân", value: cashier }] : []),
          ...(seller ? [{ label: "Người bán", value: seller }] : []),
        ]} />
        <A4Lines rowTestId="receipt-line" vat={hasVat} lines={lines.map((l) => ({
          name: lineName(l, names),
          note: l.note ? `Ghi chú: ${l.note}` : null,
          unit: l.unit ? unitLabel(l.unit) : "",
          qty: qtyText(l.qtyShown ?? l.qtyMilli),
          price: l.priceShown ?? l.unitPrice,
          amount: lineGross(l),
          vat: (l.vatAmount ?? 0) > 0 && (l.vatRateBp ?? 0) > 0 ? vatRateText(l.vatRateBp) : hasVat ? "—" : null,
        }))} />
        {hasVat ? <div className="pk-lnote">Đơn giá chưa gồm thuế GTGT; thuế cộng ở dòng {vs?.label ?? "Thuế GTGT"}.</div> : null}
        <div className="pk-pay">
          {pays.length ? (
            <div className="pk-paybox">
              <div className="pk-boxh">Thanh toán</div>
              <TotTable rows={pays} />
            </div>
          ) : <div />}
          <TotTable rows={totals} />
        </div>
        {vs?.note ? <div className="pk-vatnote" data-testid="receipt-total-note">{vs.note}</div> : null}
        {o.total ? <Words amount={Math.abs(o.total)} label="Số tiền bằng chữ" /> : null}
        {cr && (
          <div className="pk-debt" data-testid="receipt-credit">
            {cr.outstanding > 0 ? (
              <div className="pk-pay">
                {cr.qrPayload ? (
                  <div className="pk-qr" data-testid="receipt-credit-qr">
                    <QrImage value={cr.qrPayload} size={110} label={`Mã QR trả nợ ${money(cr.outstanding)}`} />
                    <div>
                      <b>Quét mã để trả nợ</b>
                      <BankLines p={p} />
                      <div>Nội dung: <b>{cr.payCode}</b></div>
                      <div>Số tiền: {num(cr.outstanding)} đ</div>
                    </div>
                  </div>
                ) : <div />}
                <TotTable rows={[{ label: "CÒN NỢ", amount: cr.outstanding, strong: true }, { label: "Hạn trả", amount: 0, text: fmtDate(cr.dueDate) }]} />
              </div>
            ) : <div className="pk-words">Khoản nợ đã được thanh toán đủ.</div>}
          </div>
        )}
        <Signatures p={p} labels={isReturn ? ["Khách hàng", "Người lập phiếu"] : ["Người mua hàng", "Người bán hàng"]} />
        <A4Foot p={p} />
      </A4Sheet>
    </div>
  );
}
