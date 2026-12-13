// P3: thanh toán trên điện thoại thành màn riêng (không phải hộp thoại). Mọi dữ liệu và hành động đến từ `useCheckout` (Checkout.tsx) —
// cùng một bản nghiệp vụ với hộp thoại máy tính: khuyến mãi/voucher/điểm, nhiều phương thức, QR SePay, ghi nợ, duyệt PIN, offline.
import { useState } from "react";
import { Gift, Truck } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { Item } from "@astryxdesign/core/Item";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { money, NUM_LOCALE } from "../../format";
import { reasonText } from "../d4/voucher-text";
import { MoneyField } from "./kit";
import { MScreen } from "./mobile-kit";
import { PinApprovalPanel } from "./PinApproval";
import { QrLine, ROWS, Row, BranchPick, useCheckout, type CheckoutProps } from "./Checkout";

export function MobileCheckout(props: CheckoutProps & { onDelivery: () => void }) {
  const { charges, customer, onClose, noteValue, onNote, onDelivery } = props;
  const k = useCheckout(props);
  const vatSum = (props.vat ?? []).reduce((s, x) => s + x[1], 0);
  const { busy, approval, stockErr, needReason, overrideReason, setOverrideReason, promoErr, voucherIn, setVoucherIn, voucher, setVoucher, redeem, setRedeem, prev, loy, voucherDiscount, voucherApplied, voucherRejected, promoOnly, total, chargesTotal, creditCard, debts, credit, setCredit, branches, addressId, setAddressPick, sepayPos, amt, setAmt, touched, setTouched, qr, setQr, creditAmt, set, paid, cash, need, over, remaining, qrAmt, qrPending, hasLines, cashNeedsShift, valid, quick, pointVal, maxByBalance, submit, localTotal } = k;
  const [on, setOn] = useState<string[]>(() => (props.shiftId === 0 ? ["transfer"] : ["cash"]));
  const methods = [...ROWS.map((r) => ({ m: r.m, label: r.label })), ...(creditCard ? [{ m: "credit", label: "Ghi nợ" }] : [])];
  const nonCash = (list: string[]) => list.filter((m) => m !== "cash" && m !== "credit");

  // Đổi tập phương thức. Chưa chạm tay: phương thức vừa bật nhận toàn bộ số cần thu (tiền mặt về 0). Đã chạm: nhận phần còn thiếu, giữ nguyên các ô khác.
  const toggle = (next: string[]) => {
    const added = next.find((m) => !on.includes(m));
    setOn(next);
    // Ghi nợ tách riêng: chỉ đổi phần nợ (tiền mặt tự co lại khi chưa chạm tay, như hộp thoại máy tính)
    if (added === "credit" || (on.includes("credit") && !next.includes("credit"))) {
      setCredit(added === "credit" && touched ? Math.max(0, total - paid) : 0);
      return;
    }
    const keep: Record<string, number> = touched ? { ...amt } : {};
    for (const m of ROWS.map((r) => r.m)) if (!next.includes(m)) keep[m] = 0;
    if (added) {
      if (!touched) keep.cash = 0;
      keep[added] = Math.max(0, need - ROWS.reduce((t, r) => t + (r.m === added ? 0 : keep[r.m] ?? 0), 0));
    }
    if (!touched && !added && next.includes("cash") && ROWS.every((r) => !(keep[r.m] > 0))) keep.cash = need;
    setTouched(true);
    setAmt(keep);
  };

  const doneLabel = `${approval ? "Thử lại" : total === 0 && hasLines ? "Hoàn tất (chờ giá 0₫)" : creditAmt > 0 ? "Ghi nợ & hoàn tất" : "Hoàn tất"}${total > 0 ? ` · ${money(total)}` : ""}`;
  return (
    <MScreen testId="m-checkout" title="Thanh toán" subtitle={customer ? `${customer.name}${customer.phone ? " · " + customer.phone : ""}` : "Khách lẻ"} onBack={onClose} backLabel="Quay lại giỏ hàng"
      footer={<Button label={doneLabel} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!valid} data-testid="m-checkout-done" onClick={submit} />}>
      {cashNeedsShift ? <Banner status="warning" title="Chưa mở ca bán hàng" description="Thu tiền mặt vào két cần mở ca trước, hoặc đổi sang Chuyển khoản / Ghi nợ." endContent={props.onOpenShift ? <Button label="Mở ca" size="sm" onClick={props.onOpenShift} /> : undefined} /> : null}
      {promoErr ? <Banner status="error" title={promoErr} /> : null}
      {stockErr ? <Banner status="error" title={`${stockErr}. Hãy giảm số lượng hoặc bỏ mặt hàng.`} /> : null}
      {approval ? (
        <VStack gap={3} data-testid="pos-approval">
          <Banner status="warning" title="Cần quản lý duyệt" description={`${approval.message.replace(/[.\s]+$/, "")}. Mã yêu cầu duyệt: #${approval.id ?? "?"}.`} />
          {approval.id ? <PinApprovalPanel approvalId={approval.id} onApproved={() => void submit()} /> : null}
        </VStack>
      ) : null}
      {needReason ? (
        <VStack gap={2}>
          <Banner status="warning" title="Đơn bán dưới giá vốn hoặc giảm giá vượt ngưỡng" description="Bạn có quyền tự duyệt nhưng phải ghi lý do." />
          <TextArea label="Lý do (bắt buộc)" value={overrideReason} onChange={setOverrideReason} rows={2} />
        </VStack>
      ) : null}

      <Card variant="muted" padding={3}>
        <VStack gap={2}>
          {(prev?.discount ?? 0) > 0 || chargesTotal > 0 || vatSum > 0 ? <Row k="Tổng tiền hàng" v={money(localTotal - chargesTotal - vatSum)} /> : null}
          {(props.vat ?? []).map(([bp, v]) => <span key={bp} data-testid="pos-vat-row"><Row k={`Thuế GTGT ${bp / 100}%`} v={`+${money(v)}`} /></span>)}
          {promoOnly.map((d, i) => <span key={i} data-testid="pos-discount"><Row k={d.description} v={`-${money(d.amount)}`} tone="accent" /></span>)}
          {voucherDiscount ? <span data-testid="pos-discount"><Row k={voucherDiscount.description || `Voucher ${voucher}`} v={`-${money(voucherDiscount.amount)}`} tone="accent" /></span> : null}
          {(prev?.pointsAmount ?? 0) > 0 ? <span data-testid="pos-discount"><Row k={`Đổi ${prev!.pointsRedeemed} điểm`} v={`-${money(prev!.pointsAmount)}`} tone="accent" /></span> : null}
          {charges.map((ch) => <span key={ch.key} data-testid="pos-charge-row"><Row k={ch.name} v={`+${money(ch.amount)}`} /></span>)}
          <Divider />
          <HStack hAlign="between" vAlign="center" gap={3}>
            <Text type="label">Khách cần trả</Text>
            <span data-testid="pos-total"><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{money(total)}</Text></span>
          </HStack>
        </VStack>
      </Card>

      <VStack gap={2}>
        <Text type="label">Phương thức</Text>
        <ToggleButtonGroup label="Phương thức thanh toán" type="multiple" value={on} onChange={(v) => toggle(Array.isArray(v) ? v : v ? [v] : [])} size="md">
          {methods.map((m) => <ToggleButton key={m.m} value={m.m} label={m.label} />)}
        </ToggleButtonGroup>
      </VStack>

      {on.filter((m) => m !== "credit").map((m) => {
        const r = ROWS.find((x) => x.m === m)!;
        return (
          <VStack key={m} gap={2}>
            <HStack hAlign="between" vAlign="center" gap={2}>
              <Text weight="medium">{r.label}</Text>
              {m !== "cash" && remaining > 0 ? <Button label="Điền thiếu" size="sm" onClick={() => set(m, (amt[m] ?? 0) + remaining)} /> : null}
            </HStack>
            <MoneyField label={m === "cash" ? "Khách đưa" : `Số tiền (${r.label})`} value={amt[m] ?? 0} onChange={(n) => set(m, n)} size="lg" width="100%" />
            {m === "cash" && quick.length > 0 ? (
              <HStack gap={2} wrap="wrap" vAlign="center">
                <Button label="Vừa đủ" size="sm" onClick={() => set("cash", Math.max(0, need - (paid - cash)))} />
                {quick.filter((v) => v !== Math.max(0, need - (paid - cash))).map((v) => <Button key={v} label={money(v)} size="sm" onClick={() => set("cash", v)} />)}
              </HStack>
            ) : null}
            {m === "qr" && sepayPos && qrAmt > 0 ? (
              <QrLine amount={qrAmt} qr={qr} onChange={setQr}
                onSettled={(rec, short) => { setTouched(true); setAmt((a) => ({ ...a, qr: rec, cash: (a.cash ?? 0) + short })); setQr((q) => (q ? { ...q, status: "paid", amount: rec } : q)); }} />
            ) : null}
          </VStack>
        );
      })}

      {creditCard && on.includes("credit") ? (
        <VStack gap={2} data-testid="pos-credit">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Text weight="medium">Ghi nợ</Text>
            {debts.data.outstanding > 0 ? <Text type="supporting" color="secondary">Đang nợ {money(debts.data.outstanding)}</Text> : null}
          </HStack>
          <MoneyField label="Ghi nợ (₫)" value={credit} onChange={(n) => setCredit(Math.max(0, Math.min(total, n)))} size="lg" width="100%" />
          <HStack gap={2} wrap="wrap">
            <span data-testid="pos-credit-all"><Button label="Nợ toàn bộ" size="sm" onClick={() => setCredit(total)} /></span>
            {paid < need ? <Button label="Nợ phần còn thiếu" size="sm" onClick={() => setCredit(Math.max(0, total - paid))} /> : null}
          </HStack>
          <BranchPick branches={branches} value={addressId} onChange={setAddressPick} />
        </VStack>
      ) : branches.length > 1 ? (
        <BranchPick branches={branches} value={addressId} onChange={setAddressPick} />
      ) : null}

      <Divider />
      <VStack gap={1}>
        {creditAmt > 0 ? <span data-testid="pos-credit-row"><Row k="Ghi nợ" v={money(creditAmt)} /></span> : null}
        <Row k="Đã nhận" v={money(paid)} />
        {remaining > 0 ? <Row k="Còn thiếu" v={money(remaining)} tone="danger" /> : null}
        {over > 0 ? <Row strong k="Tiền thừa trả khách" v={money(over)} tone={valid ? "accent" : "danger"} /> : null}
        {over > 0 && cash < over ? <Banner status="error" title="Chỉ tiền mặt mới được thừa." /> : null}
        {qrPending ? <span data-testid="pos-qr-needed"><Banner status="warning" title="Chờ báo “Đã nhận tiền” của mã QR trước khi hoàn tất." /></span> : null}
      </VStack>

      <Divider />
      <VStack gap={2}>
        <HStack gap={2} vAlign="end">
          <TextInput label="Mã voucher" value={voucherIn} onChange={(v) => setVoucherIn(v.toUpperCase())} placeholder="Nhập mã giảm giá" autoCapitalize="characters" width="100%" onEnter={() => voucherIn.trim() && setVoucher(voucherIn.trim())} />
          {voucher ? <Button label="Bỏ" variant="ghost" onClick={() => { setVoucher(""); setVoucherIn(""); }} /> : <Button label="Áp mã" isDisabled={!voucherIn.trim()} onClick={() => setVoucher(voucherIn.trim())} />}
        </HStack>
        {voucherApplied ? <Text type="supporting" color="accent">Đã áp dụng voucher {voucher}.</Text> : null}
        {voucherRejected ? <Banner status="error" title={`Voucher ${voucher} không áp dụng: ${reasonText(voucherRejected.reason)}.`} /> : null}
        {customer && loy.data?.enabled ? (
          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center"><HStack gap={2} vAlign="center"><Icon icon={Gift} color="accent" /><Text>Điểm của {customer.name}</Text></HStack><span data-testid="pos-points"><Text weight="bold">{(loy.data.points ?? 0).toLocaleString(NUM_LOCALE)} điểm</Text></span></HStack>
            {maxByBalance > 0 ? (
              <HStack gap={2} vAlign="end">
                <TextInput label={`Đổi điểm (1 điểm = ${money(pointVal)})`} inputMode="numeric" value={redeem ? String(redeem) : ""} onChange={(v) => setRedeem(Math.max(0, Math.min(maxByBalance, Math.floor(Number(v.replace(/\D/g, "")) || 0))))} width="100%" />
                <Button label="Tối đa" onClick={() => setRedeem(Math.min(maxByBalance, Math.floor((Math.max(0, localTotal - chargesTotal - (promoOnly.reduce((s, d) => s + d.amount, 0) + (voucherDiscount?.amount ?? 0))) * 0.5) / (pointVal || 1))))} />
              </HStack>
            ) : null}
          </VStack>
        ) : null}
      </VStack>

      <Item label="Giao hàng" description="Mở form người nhận, khung giờ, COD" startContent={<Icon icon={Truck} />} onClick={onDelivery} data-testid="m-checkout-delivery" />
      <TextArea label="Ghi chú đơn (không bắt buộc)" value={noteValue} onChange={onNote} rows={2} />
    </MScreen>
  );
}
