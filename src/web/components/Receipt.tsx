import { useRef } from "react";
import { fmtDate, fmtDateTime, fmtDay, money, qtyText, unitLabel } from "../format";
import { vatRateText, vatSummary } from "../../worker/lib/customer-vat";
import { Button } from "./ui";
import { A4Foot, A4Head, A4Lines, A4Sheet, DocInfoBar, Party, Signatures, TotTable, Words, printPaper, usePrintProfile, type TotRow } from "./print-kit";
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

/**
 * Hoá đơn bán hàng / phiếu trả hàng khổ A4 kiểu A (mẫu mới theo feedback khách hàng):
 *   1. Thông tin cửa hàng
 *   2. Tiêu đề + Mã phiếu ngay dưới tiêu đề
 *   3. Khung Thông tin khách hàng
 *   4. Thanh Thông tin phiếu (Mã phiếu · Ngày giao · Tổng số mặt hàng · Tổng số lượng)
 *   5. Bảng hàng hoá kẻ ô + dòng TỔNG CỘNG + bảng tổng tiền + bằng chữ + chữ ký + chân phiếu (ẩn thời gian in).
 */
export function Receipt({ order, names }: { order: ReceiptOrder; names?: Record<number, string>; change?: number }) {
  const o = order;
  const p = usePrintProfile();
  const ref = useRef<HTMLDivElement>(null);
  const isReturn = o.kind === "return";
  const lines: any[] = o.lines ?? [];
  const hasVat = lines.some((l) => (l.vatAmount ?? 0) > 0 && (l.vatRateBp ?? 0) > 0);
  // một dòng thuế cho cả đơn, ghi thuế suất theo loại khách ("Thuế GTGT 5%" / "Thuế GTGT KKKNT")
  const vs = vatSummary(lines);
  const promos: { description: string; amount: number }[] = Array.isArray(o.discounts) ? o.discounts : [];
  const share = async () => {
    const text = receiptText(o, names);
    try {
      if (navigator.share) await navigator.share({ title: `Hoá đơn ${o.code}`, text });
      else { await navigator.clipboard.writeText(text); toast("Đã sao chép nội dung hoá đơn", "ok"); }
    } catch { /* người dùng huỷ */ }
  };

  const customer = o.customer?.name ?? o.customerName ?? o.receiverName ?? "Khách lẻ";
  const phone = o.customer?.phone ?? o.customerPhone ?? o.receiverPhone ?? null;
  const branch = o.address?.label ?? null;
  const address = o.address?.address ?? o.shipAddress ?? o.customer?.billingAddress ?? null;
  const deliveryDate = o.deliveryDate
    ? `${fmtDay(o.deliveryDate)}${o.deliveryWindow ? ` · ${o.deliveryWindow}` : ""}`
    : fmtDate(o.completedAt ?? o.createdAt);

  const qtyTotalMilli = lines.reduce((sum: number, l: any) => sum + Number(l.qtyShown ?? l.qtyMilli ?? 0), 0);
  const qtyTotalText = lines.length ? qtyText(qtyTotalMilli) : "—";
  const grossSum = lines.reduce((sum: number, l: any) => sum + lineGross(l), 0);

  const partyItems = [
    { label: "Khách hàng", value: customer, bold: true, wide: !phone && !branch },
    ...(phone ? [{ label: "Điện thoại", value: phone }] : []),
    ...(branch ? [{ label: "Chi nhánh", value: branch }] : []),
    ...(address ? [{ label: "Địa chỉ", value: address, wide: true }] : []),
    ...(o.note ? [{ label: "Ghi chú", value: o.note, wide: true }] : []),
  ];

  const totals: TotRow[] = [
    ...(o.subtotal != null ? [{ label: "Cộng tiền hàng", amount: o.subtotal }] : []),
    ...(o.discount ? [{ label: "Giảm giá", amount: o.discount, sign: "-" as const }] : []),
    ...promos.map((d) => ({ label: `trong đó: ${d.description}`, amount: d.amount, sign: "-" as const, sub: true })),
    ...(vs ? [{ label: vs.label, amount: vs.amount, sign: "+" as const, testid: "receipt-vat" }] : []),
    ...(o.charges ?? []).map((c: any) => ({ label: c.name, amount: c.amount, sign: "+" as const, testid: "receipt-charge" })),
    { label: isReturn ? "TỔNG TIỀN TRẢ" : "TỔNG CỘNG", amount: o.total ?? 0, strong: true, testid: "receipt-total" },
  ];

  return (
    <div className="stack">
      <div className="row">
        <Button className="grow" onClick={() => printPaper(ref.current)}>In hoá đơn</Button>
        <Button className="grow" variant="soft" onClick={share}>Chia sẻ</Button>
      </div>
      <A4Sheet elRef={ref} label="Hoá đơn" testid="receipt">
        <A4Head p={p} title={isReturn ? "PHIẾU TRẢ HÀNG" : "HOÁ ĐƠN BÁN HÀNG"} code={o.code} codeTestId="receipt-code" />
        <Party boxed heading="Thông tin khách hàng" items={partyItems} />
        <DocInfoBar items={[
          { label: "Mã phiếu", value: o.code ?? "—" },
          { label: "Ngày giao", value: deliveryDate },
          { label: "Tổng số mặt hàng", value: String(lines.length), center: true },
          { label: "Tổng số lượng", value: qtyTotalText, center: true },
        ]} />
        <A4Lines
          rowTestId="receipt-line"
          vat={hasVat}
          showNoteCol
          lines={lines.map((l) => ({
            name: lineName(l, names),
            note: l.note ?? null,
            unit: l.unit ? unitLabel(l.unit) : "",
            qty: qtyText(l.qtyShown ?? l.qtyMilli),
            price: l.priceShown ?? l.unitPrice,
            amount: lineGross(l),
            vat: (l.vatAmount ?? 0) > 0 && (l.vatRateBp ?? 0) > 0 ? vatRateText(l.vatRateBp) : hasVat ? "—" : null,
          }))}
          totalRow={{
            label: lines.length ? `TỔNG CỘNG (${lines.length} mặt hàng)` : "TỔNG CỘNG",
            qty: qtyTotalText,
            amount: o.subtotal ?? grossSum,
          }}
        />
        <div className="pk-pay">
          <div />
          <TotTable rows={totals} />
        </div>
        {vs?.note ? <div className="pk-vatnote" data-testid="receipt-total-note">{vs.note}</div> : null}
        {o.total ? <Words amount={Math.abs(o.total)} label="Số tiền bằng chữ" /> : null}
        <Signatures p={p} labels={isReturn ? ["Người lập phiếu", "Khách hàng"] : ["Người bán hàng", "Người mua hàng"]} />
        <A4Foot p={p} />
      </A4Sheet>
    </div>
  );
}
