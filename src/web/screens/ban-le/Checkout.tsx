// M5/M6: hộp thoại thanh toán nhiều phương thức (Astryx) — bảng phương thức cố định, gợi ý mệnh giá, tiền thừa,
// khuyến mãi tự động / voucher / đổi điểm (xem trước ở máy chủ), ghi nợ, VietQR chờ tự xác nhận. Nghiệp vụ giữ nguyên bản CheckoutSheet cũ.
import { useEffect, useRef, useState } from "react";
import { Banknote, CreditCard, Gift, Landmark, QrCode, Wallet } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Spinner as AxSpinner } from "@astryxdesign/core/Spinner";
import { ApiError, get, post } from "../../api";
import { useAsync } from "../../components/ui";
import { QrImage } from "../../components/QrImage";
import { toast } from "../../components/toast";
import { money, NUM_LOCALE } from "../../format";
import { useCan } from "../../store";
import { enqueue } from "../../offline";
import { reasonText } from "../d4/voucher-text";
import { Dlg, MoneyField } from "./kit";
import type { PromoEligible, PromoHint } from "./PromoPanel";
import { PinApprovalPanel } from "./PinApproval";
import { QrManualDialog, QrPartialPanel } from "./QrExtras";

export type Cust = { id: number; name: string; phone?: string | null; code?: string | null; groupName?: string | null; points?: number | null };
/** POS-KV B2: khoản thu khác (phí đóng gói...) — cộng vào tổng đơn, không bị giảm giá / voucher / điểm. */
export type Charge = { key: string; chargeTypeId?: number; name: string; amount: number };
export type QrState = { id: number; code: string; payload: string; amount: number; status: "pending" | "partial" | "paid" | "expired" | "cancelled" | "used"; expiresAt: string; receivedAmount?: number };
export type Preview = { discounts: { promotionId: number; voucherId: number | null; amount: number; description: string }[]; discount: number; pointsRedeemed: number; pointsAmount: number; rejected: { code: string; reason: string }[]; eligible?: PromoEligible[]; hints?: PromoHint[] };

export type Branch = { id: number; code?: string | null; label: string; address?: string; isDefault?: boolean };

/** Khách chưa có hạn mức nợ: báo rõ + nút mở hồ sơ khách (tab mới, giữ nguyên giỏ) nếu có quyền chỉnh khách. */
export function NoLimitNotice({ customerId, plain }: { customerId: number; plain?: boolean }) {
  const can = useCan();
  const open = () => window.open(`/khach-hang/${customerId}`, "_blank", "noopener");
  const canEdit = can("b2b.write");
  if (plain)
    return (
      <div className="pk-hint" data-testid="pos-credit-nolimit" style={{ color: "var(--danger, #b42318)" }}>
        Khách chưa có hạn mức nợ — đặt hạn mức{canEdit ? " " : " (nhờ quản lý)."}
        {canEdit ? <button type="button" className="pk-mini" onClick={open}>Mở hồ sơ khách</button> : null}
      </div>
    );
  return (
    <span data-testid="pos-credit-nolimit">
      <Banner status="error" title="Khách chưa có hạn mức nợ — đặt hạn mức" description={canEdit ? "Mở hồ sơ khách để đặt hạn mức nợ, rồi quay lại thanh toán." : "Nhờ quản lý đặt hạn mức nợ ở hồ sơ khách."} />
      {canEdit ? <Button label="Mở hồ sơ khách" size="sm" onClick={open} /> : null}
    </span>
  );
}

/** Chọn chi nhánh giao / ghi nợ của khách nhiều chi nhánh. */
export function BranchPick({ branches, value, onChange, plain, placeholder }: { branches: Branch[]; value: number | null; onChange: (id: number) => void; plain?: boolean; /** có thì thêm lựa chọn trống đầu danh sách (chưa chọn); onChange nhận 0 khi chọn lại ô trống */ placeholder?: string }) {
  if (branches.length < 2) return null;
  return (
    <label className={plain ? "pk-line" : undefined} data-testid="pos-branch" style={plain ? undefined : { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <span>{plain ? "Chi nhánh" : <Text type="label">Chi nhánh</Text>}</span>
      <select aria-label="Chi nhánh giao / ghi nợ" value={value ?? ""} onChange={(e) => onChange(Number(e.target.value))} style={{ minWidth: 0, maxWidth: "100%", flex: 1 }}>
        {placeholder ? <option value="">{placeholder}</option> : null}
        {branches.map((b) => <option key={b.id} value={b.id}>{b.code ? `${b.code} · ` : ""}{b.label}</option>)}
      </select>
    </label>
  );
}

export const ROWS: { m: string; label: string; icon: typeof Banknote }[] = [
  { m: "cash", label: "Tiền mặt", icon: Banknote },
  { m: "qr", label: "QR", icon: QrCode },
  { m: "transfer", label: "Chuyển khoản", icon: Landmark },
  { m: "card", label: "Thẻ", icon: CreditCard },
  { m: "ewallet", label: "Ví điện tử", icon: Wallet },
];

export function Row({ k, v, strong, tone, testid }: { k: string; v: string; strong?: boolean; tone?: "accent" | "danger"; testid?: string }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3}>
      <Text color="secondary">{k}</Text>
      <span data-testid={testid}><Text type={strong ? "large" : "body"} weight={strong ? "bold" : "medium"} color={tone === "accent" ? "accent" : "primary"} hasTabularNumbers>{v}</Text></span>
    </HStack>
  );
}

/** QR tại quầy (SePay): tạo mã theo đơn, hỏi backend ~3 giây/lần (không gọi SePay), báo đã nhận tiền. */
export function QrLine({ amount, qr, onChange, onSettled }: { amount: number; qr?: QrState; onChange: (q: QrState | undefined) => void; onSettled: (received: number, shortfall: number) => void }) {
  const [busy, setBusy] = useState(false), [manual, setManual] = useState(false);
  const stale = !!qr && qr.amount !== amount;
  const cur = useRef(qr); cur.current = qr;
  useEffect(() => {
    if (!qr || (qr.status !== "pending" && qr.status !== "partial")) return;
    let live = true;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await get(`/pos/qr-requests/${qr.id}`, undefined, { silent: true });
        if (live && cur.current?.id === qr.id && (r.status !== cur.current.status || r.receivedAmount !== cur.current.receivedAmount)) { onChange({ ...cur.current, status: r.status, receivedAmount: r.receivedAmount }); if (r.status === "paid") toast(`Đã nhận ${money(r.amount)} qua QR`, "ok"); }
      } catch { /* mất mạng: thử lại lần sau */ }
    };
    const t = setInterval(tick, 3000);
    return () => { live = false; clearInterval(t); };
  }, [qr?.id, qr?.status]); // eslint-disable-line
  const create = async () => {
    setBusy(true);
    try {
      const r = await post("/pos/qr-requests", { amount });
      onChange({ id: r.id, code: r.code, payload: r.qrPayload, amount: r.amount, status: "pending", expiresAt: r.expiresAt });
    } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  if (!qr || stale || qr.status === "expired" || qr.status === "cancelled")
    return (
      <VStack gap={2} data-testid="pos-qr-start">
        {stale ? <Text type="supporting" color="secondary">Số tiền đã đổi — cần tạo lại mã QR.</Text> : null}
        {qr && !stale ? <Banner status="error" title="Mã QR đã hết hạn." /> : null}
        <Button label={qr ? "Tạo mã QR mới" : "Hiện mã VietQR"} isLoading={busy} isDisabled={amount <= 0} onClick={create} width="100%" />
      </VStack>
    );
  if (qr.status === "paid" || qr.status === "used")
    return (
      <span data-testid="pos-qr-paid" role="status">
        <Banner status="success" title={`Đã nhận ${money(qr.amount)}`} description={`Mã ${qr.code} · bấm “Hoàn tất” để lập đơn`} />
      </span>
    );
  if (qr.status === "partial")
    return <QrPartialPanel id={qr.id} amount={qr.amount} received={qr.receivedAmount ?? 0} onSettled={onSettled} onCancelled={() => onChange(undefined)} />;
  return (
    <VStack gap={2} align="center" data-testid="pos-qr-wait">
      <QrImage value={qr.payload} size={200} label={`Mã VietQR ${money(qr.amount)}`} />
      <span data-testid="pos-qr-code"><Text weight="bold" hasTabularNumbers>{qr.code}</Text></span>
      <HStack gap={2} vAlign="center"><AxSpinner size="sm" /><Text type="supporting" color="secondary">Khách quét mã, giữ nguyên nội dung · đang chờ tiền về…</Text></HStack>
      <HStack gap={2} wrap="wrap" hAlign="center">
        <Button label="Huỷ mã" size="sm" variant="ghost" onClick={() => { void post(`/pos/qr-requests/${qr.id}/cancel`, {}, { silent: true }).catch(() => {}); onChange(undefined); }} />
        <Button label="SePay chậm? Xác nhận thủ công" size="sm" variant="ghost" onClick={() => setManual(true)} />
      </HStack>
      <QrManualDialog qrId={qr.id} amount={qr.amount} isOpen={manual} setOpen={setManual} onConfirmed={() => onChange({ ...qr, status: "paid" })} />
    </VStack>
  );
}

export type CheckoutProps = { onPromoInvalid?: () => void; total: number; /** thuế GTGT cộng thêm theo thuế suất [bp, ₫] — đã nằm trong total */ vat?: [number, number][]; charges: Charge[]; payloadBase: () => any; customer: Cust | null; onClose: () => void; onDone: (o: any, change: number) => void; onQueued: () => void; noteValue: string; onNote: (s: string) => void };

/** Dữ liệu + hành động của thanh toán, dùng chung cho hộp thoại máy tính (CheckoutDialog) và màn điện thoại P3 (MobileCheckout): không nhân đôi nghiệp vụ. */
export function useCheckout({ total: localTotal, charges, payloadBase, customer, onDone, onQueued, noteValue, onPromoInvalid }: CheckoutProps) {
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState<{ id: number; message: string } | null>(null);
  const [stockErr, setStockErr] = useState("");
  const [needReason, setNeedReason] = useState(false); // A-29: người tự duyệt phải ghi lý do
  const [overrideReason, setOverrideReason] = useState("");
  // Đợt 4: khuyến mãi tự động, voucher, đổi điểm — engine tính ở máy chủ (xem trước), đơn thật tính lại trong cùng giao dịch
  const [voucherIn, setVoucherIn] = useState("");
  const [voucher, setVoucher] = useState("");
  const [redeem, setRedeem] = useState(0);
  const [prev, setPrev] = useState<Preview | null>(null);
  const [promoErr, setPromoErr] = useState("");
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const loy = useAsync(() => (customer ? get(`/customers/${customer.id}/loyalty`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customer?.id]);
  const lbody = payloadBase();
  const lkey = JSON.stringify([lbody.lines, customer?.id, voucher, redeem, lbody.promotionId ?? 0]);
  useEffect(() => {
    let live = true;
    if (!lbody.lines.length) { setPrev(null); setPromoErr(""); return; } // giỏ trống: không có gì để xem trước
    (async () => {
      try {
        const r: Preview = await post("/promotions/preview", { channel: "pos", lines: lbody.lines.map((l: any) => ({ productId: l.productId, unit: l.unit, qty: l.qty })), ...(customer ? { customerId: customer.id } : {}), ...(voucher ? { voucherCode: voucher } : {}), ...(redeem > 0 ? { redeemPoints: redeem } : {}), ...(lbody.promotionId ? { promotionId: lbody.promotionId } : {}) }, { silent: true });
        if (live) { setPrev(r); setPromoErr(""); setServerTotal(null); }
      } catch (e) {
        if (!live) return;
        setPrev(null);
        if (e instanceof ApiError && e.code === "redeem_too_high") { setPromoErr(`Chỉ đổi tối đa ${e.details?.maxPoints ?? 0} điểm cho đơn này.`); setRedeem(Math.max(0, e.details?.maxPoints ?? 0)); }
        else if (e instanceof ApiError && e.code === "points_insufficient") { setPromoErr("Khách không đủ điểm để đổi."); setRedeem(0); }
        else if (e instanceof ApiError && e.code !== "network") setPromoErr(e.message);
      }
    })();
    return () => { live = false; };
  }, [lkey]); // eslint-disable-line
  const voucherDiscount = prev?.discounts.find((d) => d.voucherId != null);
  const voucherApplied = !!voucher && !!voucherDiscount;
  const voucherRejected = voucher && prev && !voucherApplied ? prev.rejected.find((r) => r.reason !== "not_best_promotion") ?? prev.rejected[0] : undefined;
  const promoOnly = (prev?.discounts ?? []).filter((d) => d.voucherId == null);
  const total = serverTotal ?? Math.max(0, localTotal - (prev?.discount ?? 0));
  const chargesTotal = charges.reduce((s, c) => s + c.amount, 0);
  // B1: bán nợ khách lẻ — chỉ khi bật ở cài đặt, có khách lẻ (SĐT), có mạng (không kiểm được hạn mức khi offline)
  const cc = useAsync(() => get("/pos/credit-config", undefined, { silent: true }).catch(() => null), []);
  const online = navigator.onLine;
  const debts = useAsync(() => (cc.data?.enabled && customer && online ? get(`/pos/customers/${customer.id}/debts`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customer?.id, !!cc.data?.enabled, online]);
  const creditCard = !!(cc.data?.enabled && customer && online && debts.data);
  const [credit, setCredit] = useState(0);
  const avail = debts.data?.available ?? 0;
  // Chi nhánh giao / ghi nợ: khách có từ 2 chi nhánh thì chọn (mặc định chi nhánh mặc định); lưu vào đơn + hoá đơn ghi nợ
  const branches: Branch[] = debts.data?.customer?.id === customer?.id ? (debts.data?.branches ?? []) : []; // bỏ dữ liệu cũ của khách trước khi tải xong khách mới
  const [addressPick, setAddressPick] = useState<number | null>(null);
  const addressId = branches.length > 1 ? (branches.some((b) => b.id === addressPick) ? addressPick : (branches.find((b) => b.isDefault) ?? branches[0]).id) : null;

  const sepay = useAsync(() => get("/pos/sepay-config", undefined, { silent: true }).catch(() => null), []);
  const sepayPos = !!(sepay.data?.enabled && sepay.data?.flow?.pos) && navigator.onLine;
  // Bảng phương thức cố định: mỗi phương thức một ô số tiền. Chưa chạm tay thì tiền mặt tự lấy đủ tổng.
  const [amt, setAmt] = useState<Record<string, number>>({ cash: total });
  const [touched, setTouched] = useState(false);
  const [qr, setQr] = useState<QrState | undefined>();
  const creditAmt = creditCard ? Math.min(credit, total) : 0;
  useEffect(() => { if (!touched) setAmt({ cash: Math.max(0, total - creditAmt) }); }, [total, creditAmt, touched]);
  const set = (m: string, n: number) => { setTouched(true); setAmt((a) => ({ ...a, [m]: Math.max(0, n) })); };
  const paid = ROWS.reduce((s, r) => s + (amt[r.m] ?? 0), 0);
  const cash = amt.cash ?? 0;
  const need = total - creditAmt; // phần phải thu ngay
  const over = paid - need, remaining = need - paid;
  const change = over > 0 ? over : 0;
  const qrAmt = amt.qr ?? 0;
  const qrPending = sepayPos && qrAmt > 0 && !(qr && qr.status === "paid" && qr.amount === qrAmt);
  const limit = debts.data?.customer?.creditLimit ?? 0;
  const creditOk = creditAmt === 0 || (limit > 0 && over === 0 && !!customer); // vượt hạn mức → máy chủ trả approval_required, quản lý duyệt
  const valid = paid >= need && (over === 0 || cash >= over) && !qrPending && creditOk;
  const quickBase = Math.max(0, need - (paid - cash)); // tiền mặt cần thu để đủ, sau khi trừ các phương thức khác
  const quick = Array.from(new Set([quickBase, ...[50000, 100000, 200000, 500000].map((s) => Math.ceil(quickBase / s) * s)])).filter((v) => v > 0 && v >= quickBase).slice(0, 4);
  const pointVal = loy.data?.pointValueVnd ?? 0;
  const maxByBalance = loy.data?.points ?? 0;

  const submit = async () => {
    setBusy(true); setStockErr(""); setPromoErr("");
    const soldAt = new Date().toISOString(); // A-09: thời điểm bán gốc (dùng khi đơn phải xếp hàng offline)
    const payments = ROWS.filter((r) => (amt[r.m] ?? 0) > 0).map((r) => ({ method: r.m, amount: amt[r.m], ...(sepayPos && r.m === "qr" && qr ? { qrRequestId: qr.id } : {}) }));
    const payload = { ...payloadBase(), ...(overrideReason.trim().length >= 3 ? { overrideReason: overrideReason.trim() } : {}), ...(voucherApplied ? { voucherCode: voucher } : {}), ...(redeem > 0 ? { redeemPoints: redeem } : {}), ...(approval ? { approvalId: approval.id } : {}), ...(noteValue ? { note: noteValue } : {}), payments, ...(creditAmt > 0 ? { credit: { amount: creditAmt } } : {}), ...(creditCard && addressId ? { addressId } : {}) };
    try {
      const order = await post("/pos/orders", payload, { silent: true });
      toast("Thanh toán thành công", "ok");
      onDone(order, order.change ?? change);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "network" && creditAmt > 0) toast("Mất mạng — đơn ghi nợ không lưu offline được (không kiểm được hạn mức). Thu đủ tiền hoặc thử lại khi có mạng.", "error");
        else if (e.code === "network") { const { promotionId: _p, ...rest } = payload; await enqueue({ ...rest, soldAt }); onQueued(); } // offline: bỏ lựa chọn KM tay, máy chủ tự lấy KM tốt nhất khi đồng bộ
        else if (e.code === "credit_limit_exceeded") { setPromoErr(e.message + (e.details?.available != null ? ` Còn được nợ ${money(e.details.available)}.` : "")); debts.reload(); }
        else if (e.code === "credit_disabled" || e.code === "credit_needs_customer" || e.code === "credit_mismatch") { setPromoErr(e.message); cc.reload(); }
        else if (e.code === "override_reason_required") { setNeedReason(true); toast("Cần nhập lý do trước khi tự duyệt đơn này", "error"); }
        else if (e.code === "approval_required") setApproval({ id: e.details?.approvalId, message: e.message });
        else if (e.code === "insufficient_stock") setStockErr(`${e.message}${e.details?.productName ? " — " + e.details.productName : ""}`);
        else if (e.code === "promotion_not_eligible") { setPromoErr("Khuyến mãi đã chọn không còn áp dụng được — đã chuyển về khuyến mãi tự động."); onPromoInvalid?.(); }
        else if (e.code === "voucher_exhausted") { setPromoErr("Voucher đã hết lượt sử dụng — đã bỏ voucher khỏi đơn."); setVoucher(""); setVoucherIn(""); }
        else if (e.code === "voucher_invalid") { setPromoErr(`Voucher không áp dụng được: ${reasonText(e.details?.reason ?? "")}.`); setVoucher(""); }
        else if (e.code === "points_insufficient") { setPromoErr("Khách không đủ điểm để đổi — đã bỏ phần đổi điểm."); setRedeem(0); loy.reload(); }
        else if (e.code === "redeem_too_high") { setPromoErr(`Số điểm đổi vượt mức cho phép (tối đa ${e.details?.maxPoints ?? 0} điểm).`); setRedeem(Math.max(0, e.details?.maxPoints ?? 0)); }
        else if (e.code === "payment_mismatch" && e.details?.total != null) { setServerTotal(e.details.total); setPromoErr(`Tổng tiền thực tế là ${money(e.details.total)} — đã cập nhật, kiểm tra lại thanh toán.`); setTouched(false); setAmt({ cash: e.details.total }); }
        else toast(e.message, "error");
      }
    } finally { setBusy(false); }
  };

  return { busy, approval, setApproval, stockErr, needReason, overrideReason, setOverrideReason, promoErr, voucherIn, setVoucherIn, voucher, setVoucher, redeem, setRedeem, prev, loy, lbody, voucherDiscount, voucherApplied, voucherRejected, promoOnly, total, chargesTotal, cc, debts, creditCard, credit, setCredit, avail, branches, addressId, setAddressPick, sepay, sepayPos, amt, setAmt, touched, setTouched, qr, setQr, creditAmt, set, paid, cash, need, over, remaining, change, qrAmt, qrPending, limit, creditOk, valid, quick, pointVal, maxByBalance, submit, localTotal };
}

export function CheckoutDialog(props: CheckoutProps) {
  const { charges, customer, onClose, noteValue, onNote } = props;
  const { busy, approval, stockErr, needReason, overrideReason, setOverrideReason, promoErr, voucherIn, setVoucherIn, voucher, setVoucher, redeem, setRedeem, prev, loy, voucherDiscount, voucherApplied, voucherRejected, promoOnly, total, chargesTotal, cc, debts, creditCard, credit, setCredit, avail, branches, addressId, setAddressPick, sepay, sepayPos, amt, setAmt, touched, setTouched, qr, setQr, creditAmt, set, paid, cash, need, over, remaining, change, qrAmt, qrPending, limit, creditOk, valid, quick, pointVal, maxByBalance, submit, localTotal } = useCheckout(props);
  const vatSum = (props.vat ?? []).reduce((s, x) => s + x[1], 0);
  const doneLabel = `${approval ? "Thử lại" : creditAmt > 0 ? "Ghi nợ & hoàn tất" : "Hoàn tất"} · ${money(total)}`;
  return (
    <Dlg isOpen setOpen={(v) => { if (!v) onClose(); }} title="Thanh toán" subtitle={customer ? `${customer.name}${customer.phone ? " · " + customer.phone : ""}` : "Khách lẻ"} width={940}
      footer={<><Button label="Quay lại" onClick={onClose} /><Button label={doneLabel} variant="primary" size="lg" isLoading={busy} isDisabled={!valid} onClick={submit} /></>}>
      {promoErr ? <Banner status="error" title={promoErr} /> : null}
      {stockErr ? <Banner status="error" title={`${stockErr}. Hãy giảm số lượng hoặc bỏ mặt hàng.`} /> : null}
      {approval ? (
        <VStack gap={3} data-testid="pos-approval">
          <Banner status="warning" title="Cần quản lý duyệt" description={`${approval.message.replace(/[.\s]+$/, "")}. Mã yêu cầu duyệt: #${approval.id ?? "?"}. Báo quản lý duyệt trong mục “Duyệt”, sau đó bấm “Thử lại”.`} />
          {approval.id ? <PinApprovalPanel approvalId={approval.id} onApproved={() => void submit()} /> : null}
        </VStack>
      ) : null}
      {needReason ? (
        <VStack gap={2}>
          <Banner status="warning" title="Đơn bán dưới giá vốn hoặc giảm giá vượt ngưỡng" description="Bạn có quyền tự duyệt nhưng phải ghi lý do (lưu vào nhật ký)." />
          <TextArea label="Lý do (bắt buộc)" value={overrideReason} onChange={setOverrideReason} rows={2} />
        </VStack>
      ) : null}
      <Grid columns={{ minWidth: 360, max: 2 }} gap={5}>
        <VStack gap={3}>
          <Text type="label">Hình thức thanh toán</Text>
          {ROWS.map((r) => (
            <VStack key={r.m} gap={2}>
              <HStack hAlign="between" vAlign="center" gap={2}>
                <HStack gap={2} vAlign="center"><Icon icon={r.icon} color="secondary" /><Text weight="medium" textWrap="nowrap">{r.label}</Text></HStack>
                {r.m !== "cash" && remaining > 0 ? <Button label="Điền thiếu" size="sm" tooltip={`Điền phần còn thiếu vào ${r.label}`} onClick={() => set(r.m, (amt[r.m] ?? 0) + remaining)} /> : null}
              </HStack>
              <MoneyField label={`Số tiền (${r.label})`} isLabelHidden value={amt[r.m] ?? 0} onChange={(n) => set(r.m, n)} width="100%" />
              {r.m === "cash" && cash >= 0 && quick.length > 0 ? (
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <Text type="supporting" color="secondary">Khách đưa:</Text>
                  {quick.map((v) => <Button key={v} label={money(v)} size="sm" onClick={() => set("cash", v)} />)}
                  {cash > 0 ? <Button label="Xoá" size="sm" variant="ghost" onClick={() => set("cash", 0)} /> : null}
                </HStack>
              ) : null}
              {r.m === "qr" && sepayPos && qrAmt > 0 ? (
                <QrLine amount={qrAmt} qr={qr} onChange={setQr}
                  onSettled={(rec, short) => { setTouched(true); setAmt((a) => ({ ...a, qr: rec, cash: (a.cash ?? 0) + short })); setQr((q) => (q ? { ...q, status: "paid", amount: rec } : q)); }} />
              ) : null}
            </VStack>
          ))}
          {creditCard ? (
            <VStack gap={2} data-testid="pos-credit">
              <Divider />
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <Text type="label">Ghi nợ</Text>
                <Text type="supporting" color="secondary">Hạn mức {debts.data.customer.creditLimit > 0 ? money(debts.data.customer.creditLimit) : "chưa đặt"} · còn được nợ {money(avail)}</Text>
              </HStack>
              <MoneyField label="Ghi nợ (₫)" value={credit} onChange={(n) => setCredit(Math.max(0, Math.min(total, n)))} />
              <HStack gap={2} wrap="wrap">
                <span data-testid="pos-credit-all"><Button label="Nợ toàn bộ" size="sm" onClick={() => setCredit(total)} /></span>
                {paid < need ? <Button label="Nợ phần còn thiếu" size="sm" onClick={() => setCredit(Math.max(0, total - paid))} /> : null}
                {credit > 0 ? <Button label="Bỏ ghi nợ" size="sm" variant="ghost" onClick={() => setCredit(0)} /> : null}
              </HStack>
              {debts.data.outstanding > 0 ? <Text type="supporting" color="secondary">Khách đang nợ {money(debts.data.outstanding)}.</Text> : null}
              {limit <= 0 && customer ? <NoLimitNotice customerId={customer.id} /> : null}
              <BranchPick branches={branches} value={addressId} onChange={setAddressPick} />
              {credit > avail && limit > 0 ? <Banner status="warning" title={`Vượt hạn mức nợ (còn được nợ ${money(avail)}) — cần quản lý duyệt.`} /> : null}
              {credit > (cc.data?.approvalVnd ?? Infinity) && !cc.data?.canOverride ? <Text type="supporting" color="secondary">Ghi nợ trên {money(cc.data.approvalVnd)} cần quản lý duyệt.</Text> : null}
            </VStack>
          ) : null}
        </VStack>

        <VStack gap={3}>
          <Text type="label">Tổng kết</Text>
          {(prev?.discount ?? 0) > 0 || chargesTotal > 0 || vatSum > 0 ? <Row k="Tiền hàng" v={money(localTotal - chargesTotal - vatSum)} /> : null}
          {(props.vat ?? []).map(([bp, v]) => <span key={bp} data-testid="pos-vat-row"><Row k={`Thuế GTGT ${bp / 100}%`} v={`+${money(v)}`} /></span>)}
          {promoOnly.map((d, i) => <span key={i} data-testid="pos-discount"><Row k={d.description} v={`-${money(d.amount)}`} tone="accent" /></span>)}
          {voucherDiscount ? <span data-testid="pos-discount"><Row k={voucherDiscount.description || `Voucher ${voucher}`} v={`-${money(voucherDiscount.amount)}`} tone="accent" /></span> : null}
          {(prev?.pointsAmount ?? 0) > 0 ? <span data-testid="pos-discount"><Row k={`Đổi ${prev!.pointsRedeemed} điểm`} v={`-${money(prev!.pointsAmount)}`} tone="accent" /></span> : null}
          {charges.map((ch) => <span key={ch.key} data-testid="pos-charge-row"><Row k={ch.name} v={`+${money(ch.amount)}`} /></span>)}
          <Divider />
          <Row strong k="Cần thanh toán" v={money(total)} tone="accent" testid="pos-total" />
          {creditAmt > 0 ? <span data-testid="pos-credit-row"><Row k="Ghi nợ" v={money(creditAmt)} /></span> : null}
          <Row k="Đã nhận" v={money(paid)} />
          {remaining > 0 ? <Row k="Còn thiếu" v={money(remaining)} tone="danger" /> : null}
          {over > 0 ? <Row strong k="Tiền thừa trả khách" v={money(over)} tone={valid ? "accent" : "danger"} /> : null}
          {over > 0 && cash < over ? <Banner status="error" title="Chỉ tiền mặt mới được thừa." /> : null}
          {qrPending ? <span data-testid="pos-qr-needed"><Banner status="warning" title="Chờ báo “Đã nhận tiền” của mã QR trước khi hoàn tất." /></span> : null}

          <Divider />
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
          {customer && loy.data && !loy.data.enabled ? <Text type="supporting" color="secondary">Chương trình tích điểm đang tắt.</Text> : null}
          {!customer ? <Text type="supporting" color="secondary">Gắn khách hàng ở giỏ hàng để tích / đổi điểm.</Text> : null}
          <TextArea label="Ghi chú đơn (không bắt buộc)" value={noteValue} onChange={onNote} rows={2} />
        </VStack>
      </Grid>
    </Dlg>
  );
}
