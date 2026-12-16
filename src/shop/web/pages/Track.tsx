import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { Stepper as OrderSteps, Step } from "@astryxdesign/core/Stepper";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Item } from "@astryxdesign/core/Item";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Spinner } from "@astryxdesign/core/Spinner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { QrCode as QrIcon, Clock, Bell, Scale, ChevronLeft, ShieldCheck } from "lucide-react";
import { api, ApiError, errMsg, type OrderView, type Transfer } from "../lib/api";
import { fmtDate, fmtDateTime, money, num, unitName } from "../lib/format";
import { QrCode } from "../lib/qr";
import { useQuery, usePageMeta } from "../lib/router";
import { announce, ss, useAuth } from "../lib/store";
import { Crumbs, ErrorBox, Img, MoneyRow, Page, s, useMobile } from "../kit";
import { CopyButton, Notice } from "../kit-more";
import { SkOrder } from "../kit-skeleton";

const FINAL = ["completed", "cancelled", "returned"];
const STATUS_BADGE: Record<string, "success" | "warning" | "error" | "info"> = { completed: "success", cancelled: "error", returned: "error", delivery_failed: "error", awaiting_payment: "warning", shipping: "info" };

function useCountdown(iso: string | null | undefined) {
  const [left, setLeft] = useState<number | null>(iso ? Date.parse(iso) - Date.now() : null);
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setLeft(Date.parse(iso) - Date.now()), 1000);
    setLeft(Date.parse(iso) - Date.now());
    return () => clearInterval(t);
  }, [iso]);
  return left;
}

function CopyRow({ label, value, copy, strong = false, what, testId }: { label: string; value: string; copy?: string; strong?: boolean; what: string; testId?: string }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3}>
      <VStack gap={0}>
        <Text type="supporting" size="sm" color="secondary">{label}</Text>
        <Text type={strong ? "large" : "body"} weight={strong ? "bold" : "semibold"} hasTabularNumbers data-testid={testId}>{value}</Text>
      </VStack>
      <CopyButton text={copy ?? value} what={what} label="Chép" />
    </HStack>
  );
}

export function TransferPanel({ t, code }: { t: Transfer; code: string }) {
  const mobile = useMobile();
  const left = useCountdown(t.expiresAt);
  const expired = left != null && left <= 0;
  const mm = left != null && left > 0 ? `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` : null;
  const bank = t.bankName ?? `Ngân hàng (mã ${t.bankBin})`;
  return (
    <Card padding={mobile ? 4 : 6} elevation="low" xstyle={s.catCard} data-testid="transfer">
      <VStack gap={5}>
        <OrderSteps activeStep={1} label="Các bước">
          <Step step={0} label="Đặt hàng" />
          <Step step={1} label="Chuyển khoản" />
          <Step step={2} label="Cửa hàng xác nhận" />
          <Step step={3} label="Giao hàng" />
        </OrderSteps>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <Heading level={2}>Chuyển khoản để hoàn tất đơn</Heading>
          {!expired && <Badge variant="warning" label={mm ? `Giữ đơn trong ${mm}` : "Chờ thanh toán"} icon={<Icon icon={Clock} size="xsm" />} />}
        </HStack>
        {expired ? <Notice kind="err">Yêu cầu chuyển khoản đã hết hạn. Nếu đơn bị huỷ, vui lòng đặt lại; nếu bạn đã chuyển, cửa hàng sẽ đối soát và liên hệ.</Notice> : (
          <Text color="secondary">Quét mã bằng ứng dụng ngân hàng hoặc sao chép thông tin chuyển khoản bên dưới. Đơn được xác nhận tự động ngay khi tiền về.</Text>
        )}
        <Grid columns={{ minWidth: mobile ? 260 : 300, max: 2 }} gap={mobile ? 5 : 6} align="start">
          <Card padding={5} variant="muted">
            <VStack gap={3} hAlign="center" align="center">
              <HStack gap={2} vAlign="center"><Icon icon={QrIcon} color="accent" /><Text weight="semibold">VietQR · napas 24/7</Text></HStack>
              <Card padding={3} xstyle={s.surface}>
                <QrCode value={t.qrPayload} size={220} label={`Mã VietQR thanh toán đơn ${code}, ${money(t.amount)}`} />
              </Card>
              <Text type="supporting" size="sm" color="secondary" justify="center" textWrap="balance">Mở ứng dụng ngân hàng, chọn quét mã và kiểm tra lại số tiền trước khi xác nhận.</Text>
            </VStack>
          </Card>
          <Card padding={5} xstyle={s.catCard}>
            <VStack gap={3}>
              <Heading level={3}>Thông tin chuyển khoản</Heading>
              <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Ngân hàng</Text><Text weight="semibold">{bank}</Text></VStack>
              <Divider />
              <CopyRow label="Số tài khoản" value={t.accountNo} what="số tài khoản" testId="acc-no" />
              <Divider />
              <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Chủ tài khoản</Text><Text weight="semibold">{t.accountName}</Text></VStack>
              <Divider />
              <CopyRow label="Số tiền" value={money(t.amount)} copy={String(t.amount)} strong what="số tiền" />
              <Divider />
              <CopyRow label="Nội dung" value={t.content} strong what="nội dung chuyển khoản" testId="tr-content" />
            </VStack>
          </Card>
        </Grid>
        {!expired && (
          <Card variant="green" padding={4}>
            <HStack gap={3} vAlign="center" role="status">
              <Spinner size="md" label="Đang chờ tiền về" />
              <VStack gap={0}>
                <Text weight="semibold">Đang tự động kiểm tra giao dịch</Text>
                <Text type="supporting" size="sm" color="secondary">Trang tự cập nhật sau vài giây khi cửa hàng nhận được tiền.</Text>
              </VStack>
            </HStack>
          </Card>
        )}
        <Notice kind="warn" title="Giữ nguyên nội dung và chuyển đúng số tiền">Giữ nguyên nội dung chuyển khoản {t.content} và chuyển đúng số tiền: đơn được xác nhận tự động trong vài giây. Chuyển sai số tiền thì cửa hàng phải đối soát thủ công.</Notice>
      </VStack>
    </Card>
  );
}

function PushOptIn() {
  const { me } = useAuth();
  const [state, setState] = useState<"hide" | "ask" | "busy" | "done" | "denied" | "error">("hide");
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    if (!me || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (Notification.permission === "denied") return;
    let live = true;
    api<{ publicKey: string | null }>("/push/vapid-public-key").then(async (r) => {
      if (!live || !r.publicKey) return;
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!live) return;
        setKey(r.publicKey);
        setState(sub ? "done" : "ask");
      } catch { /* bỏ qua */ }
    }, () => {});
    return () => { live = false; };
  }, [me]);
  if (state === "hide") return null;
  const enable = async () => {
    setState("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState("denied"); return; }
      const reg = await navigator.serviceWorker.ready;
      const pad = "=".repeat((4 - (key!.length % 4)) % 4);
      const raw = atob((key! + pad).replace(/-/g, "+").replace(/_/g, "/"));
      const appKey = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
      const j = sub.toJSON();
      await api("/me/push-subscriptions", { body: { endpoint: j.endpoint, keys: { p256dh: j.keys?.p256dh, auth: j.keys?.auth } } });
      setState("done");
      announce("Đã bật thông báo đơn hàng");
    } catch { setState("error"); }
  };
  const msg = state === "done" ? "Đã bật thông báo trên thiết bị này." : state === "denied" ? "Bạn đã chặn thông báo. Hãy bật lại trong cài đặt trình duyệt." : state === "error" ? "Không bật được thông báo, vui lòng thử lại." : "Biết ngay khi đơn được xác nhận, đang giao hoặc cần bạn chốt cân nặng.";
  return (
    <Card variant="muted" padding={4}>
      <HStack gap={3} vAlign="start"><Icon icon={Bell} color="accent" /><VStack gap={2}><Text weight="semibold">Nhận thông báo khi đơn đổi trạng thái</Text><Text type="supporting" size="sm" color="secondary">{msg}</Text>
        {(state === "ask" || state === "busy" || state === "error") && <HStack><Button label="Bật thông báo" size="sm" variant="secondary" isLoading={state === "busy"} onClick={enable} /></HStack>}
      </VStack></HStack>
    </Card>
  );
}

function WeightDecision({ o, token, phone4, onDone }: { o: OrderView; token: string; phone4: string; onDone: (v: OrderView) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const decide = async (accept: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const v = await api<OrderView>(`/orders/track/${encodeURIComponent(token)}/weight-decision`, { body: { accept, phone4 } });
      setConfirmReject(false);
      onDone(v);
      announce(accept ? "Đã xác nhận giá theo cân thực tế" : "Đã huỷ đơn hàng");
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Card padding={5} xstyle={s.catCard} data-testid="weight-decision">
      <VStack gap={3}>
        <Notice kind="warn" title="Cần bạn xác nhận khối lượng thực tế">
          {`Sau khi cân, khối lượng thực tế chênh lệch so với đơn đặt. Tổng tiền mới là ${money(o.total)} (ban đầu dự kiến ${money(o.estimatedTotal)}).`}
        </Notice>
        <VStack gap={1.5}>
          {o.lines.filter((l) => Math.abs(l.qty - l.orderedQty) > 0.0005).map((l) => (
            <HStack key={l.productId} hAlign="between" gap={3}><Text weight="medium">{l.name}</Text><Text hasTabularNumbers>{num(l.orderedQty)} → <b>{num(l.qty)} {unitName(l.unit)}</b></Text></HStack>
          ))}
        </VStack>
        {err && <Notice kind="err">{err}</Notice>}
        <HStack gap={2} wrap="wrap">
          <Button label="Đồng ý, giao hàng" variant="primary" isDisabled={busy} onClick={() => decide(true)} />
          <Button label="Không đồng ý, huỷ đơn" variant="secondary" isDisabled={busy} onClick={() => setConfirmReject(true)} />
        </HStack>
        <Dialog isOpen={confirmReject} onOpenChange={setConfirmReject} width={440}>
          <VStack gap={4}>
            <Heading level={2}>Huỷ đơn hàng?</Heading>
            <Text>Đơn <b>{o.code}</b> sẽ bị huỷ và hàng được nhả lại. Thao tác này không thể hoàn tác.</Text>
            <HStack gap={2} hAlign="end"><Button label="Quay lại" variant="ghost" onClick={() => setConfirmReject(false)} /><Button label={`Huỷ đơn ${o.code}`} variant="destructive" isLoading={busy} onClick={() => decide(false)} /></HStack>
          </VStack>
        </Dialog>
      </VStack>
    </Card>
  );
}

const PAYMENT: Record<string, string> = { cod: "Thanh toán khi nhận hàng", transfer: "Chuyển khoản", credit: "Công nợ" };

export function OrderPanel({ o, token, phone4, onChange, placed, me: meMode, onCancel }: { o: OrderView; token?: string; phone4?: string; onChange: (v: OrderView) => void; placed?: boolean; me?: boolean; onCancel?: () => void }) {
  const mobile = useMobile();
  const showTransfer = !!o.transfer && o.status === "awaiting_payment";
  const events = o.events;
  return (
    <VStack gap={6}>
      {placed && (
        <Notice kind="ok" title="Đặt hàng thành công!">
          {`Cảm ơn bạn. Mã đơn của bạn là ${o.code}. ${o.paymentMethod === "transfer" ? "Vui lòng chuyển khoản bên dưới để cửa hàng xử lý đơn." : "Cửa hàng sẽ xác nhận và giao đúng khung giờ bạn chọn."}`}
        </Notice>
      )}
      <Card padding={mobile ? 4 : 5} xstyle={s.catCard}>
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Heading level={1}>Đơn <span data-testid="order-code">{o.code}</span></Heading>
              <Badge variant={STATUS_BADGE[o.status] ?? "info"} label={o.statusLabel} data-testid="order-status" />
            </HStack>
            <Text type="large" weight="bold" hasTabularNumbers>{money(o.total)}</Text>
          </HStack>
          <Text color="secondary">Đặt lúc {fmtDateTime(o.createdAt)}{o.slotDate ? ` · Giao ${o.slotLabel ? o.slotLabel + ", " : ""}${fmtDate(o.slotDate)}` : ""}</Text>
          {placed && token && !meMode && (
            <Text type="supporting" size="sm" color="secondary">Lưu lại đường dẫn này để theo dõi đơn: <b>{location.origin}/track/{token}</b> (cần 4 số cuối điện thoại người nhận).</Text>
          )}
        </VStack>
      </Card>

      {o.weightAdjustStatus === "pending_customer" && token && phone4 && <WeightDecision o={o} token={token} phone4={phone4} onDone={onChange} />}
      {o.weightAdjustStatus === "pending_customer" && !(token && phone4) && <Notice kind="warn">Cửa hàng cần bạn xác nhận khối lượng thực tế. Vui lòng mở đơn bằng liên kết tra cứu trong email hoặc tin nhắn để xác nhận.</Notice>}
      {o.weightAdjustStatus === "accepted" && <Notice kind="ok">Bạn đã đồng ý giá theo khối lượng thực tế.</Notice>}
      {o.weightAdjustStatus === "auto_accepted" && <Notice kind="info">Khối lượng thực tế chênh lệch nhỏ, tổng tiền đã được chốt theo cân.</Notice>}
      {o.diffKind === "collect" && <Notice kind="info" title={`Thu thêm ${money(o.diffAmount ?? 0)} khi nhận hàng`}>Bạn đã chuyển khoản theo giá tạm tính, sau khi cân tổng tiền cao hơn. Phần chênh lệch được thu khi giao hàng.</Notice>}
      {o.diffKind === "refund" && <Notice kind="info" title={`Hoàn lại ${money(-(o.diffAmount ?? 0))}`}>Sau khi cân tổng tiền thấp hơn số bạn đã chuyển. Cửa hàng sẽ hoàn phần chênh lệch cho bạn.</Notice>}
      {!!o.returnedTotal && <Notice kind="ok">Cửa hàng đã ghi nhận trả hàng {money(o.returnedTotal)} cho đơn này.</Notice>}

      {showTransfer && <TransferPanel t={o.transfer!} code={o.code} />}
      {!showTransfer && o.paymentMethod === "transfer" && o.paymentStatus === "paid" && o.status !== "cancelled" && <Notice kind="ok"><span data-testid="paid-notice">Cửa hàng đã nhận được tiền chuyển khoản của bạn. Cảm ơn bạn!</span></Notice>}
      {placed && <PushOptIn />}

      <Grid columns={{ minWidth: mobile ? 280 : 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
        <VStack gap={5}>
          {events.length > 0 && (
            <Card padding={5} xstyle={s.catCard}>
              <VStack gap={4} data-testid="timeline">
                <Heading level={3}>Tiến trình đơn hàng</Heading>
                <OrderSteps activeStep={Math.max(0, events.length - 1)} orientation="vertical" label="Tiến trình đơn hàng">
                  {events.map((e, i) => <Step key={i} step={i} label={e.statusLabel} description={[e.note, fmtDateTime(e.at)].filter(Boolean).join(" · ")} />)}
                </OrderSteps>
              </VStack>
            </Card>
          )}
          <Card padding={5} xstyle={s.catCard}>
            <VStack gap={3}>
              <Heading level={3}>Sản phẩm ({o.lines.length})</Heading>
              <VStack gap={0}>
                {o.lines.map((l, i) => (
                  <Item key={i} label={l.name}
                    description={`${num(l.qty)} ${unitName(l.unit)}${Math.abs(l.qty - l.orderedQty) > 0.0005 ? ` (đặt ${num(l.orderedQty)})` : ""} × ${money(l.unitPrice)}${l.preorderMilli > 0 ? ` · Đặt trước ${num(l.preorderMilli / 1000)}` : ""}`}
                    startContent={<VStack width={56}><Img src={l.imageUrl} alt="" ratio={1} /></VStack>}
                    endContent={<Text weight="semibold" hasTabularNumbers>{money(l.lineTotal)}</Text>} />
                ))}
              </VStack>
              {o.estimated && <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế.</Text></HStack>}
            </VStack>
          </Card>
        </VStack>
        <VStack gap={5} xstyle={mobile ? undefined : s.sticky}>
          <Card padding={5} elevation="low" xstyle={s.catCard}>
            <VStack gap={4}>
              <Heading level={3}>Giao hàng</Heading>
              <MetadataList columns="single" label={{ position: "top" }}>
                <MetadataListItem label="Người nhận">{o.receiverName} · {o.receiverPhoneMasked}</MetadataListItem>
                <MetadataListItem label="Địa chỉ">{o.shipAddress}</MetadataListItem>
                <MetadataListItem label="Thời gian giao">{o.slotDate ? `${fmtDate(o.slotDate)}${o.slotLabel ? ", " + o.slotLabel : ""}` : "—"}</MetadataListItem>
                <MetadataListItem label="Thanh toán">{PAYMENT[o.paymentMethod ?? ""] ?? o.paymentMethod ?? "—"} · {o.paymentStatus === "paid" ? "Đã thanh toán" : o.paymentStatus === "refunded" ? "Đã hoàn tiền" : "Chưa thanh toán"}</MetadataListItem>
              </MetadataList>
              <Divider />
              <VStack gap={2}>
                <MoneyRow label={o.vatByLine ? "Tổng tiền hàng" : "Tạm tính"} value={money(o.subtotal)} />
                {o.vatByLine && (o.vatBreakdown ?? []).map((v) => <MoneyRow key={v.rateBp} testId="vat-row" label={`Thuế GTGT ${v.rateBp / 100}%`} value={money(v.vat)} />)}
                {o.discount - (o.pointsAmount ?? 0) > 0 && <MoneyRow label="Giảm giá" value={`-${money(o.discount - (o.pointsAmount ?? 0))}`} tone="success" />}
                {(o.pointsRedeemed ?? 0) > 0 && <MoneyRow testId="points-row" label={`Dùng ${num(o.pointsRedeemed!)} điểm`} value={`-${money(o.pointsAmount ?? 0)}`} tone="success" />}
                <MoneyRow label="Phí giao hàng" value={o.shippingFee ? money(o.shippingFee) : "Miễn phí"} />
                <Divider />
                <MoneyRow label={o.vatByLine ? "Tổng thanh toán" : o.estimated ? "Tổng tạm tính" : "Tổng cộng"} value={money(o.total)} strong />
              </VStack>
              {(o.pointsEarned ?? 0) > 0 && <Text type="supporting" size="sm" weight="semibold" color="accent" data-testid="points-earned">Bạn đã được cộng {num(o.pointsEarned!)} điểm thành viên từ đơn này.</Text>}
              {(o.pointsEarnable ?? 0) > 0 && <Text type="supporting" size="sm" color="secondary" data-testid="points-earnable">Hoàn tất đơn này bạn sẽ nhận khoảng {num(o.pointsEarnable!)} điểm thành viên.</Text>}
            </VStack>
          </Card>
          {meMode && o.canCancel && onCancel && <HStack><Button label="Huỷ đơn hàng" variant="secondary" onClick={onCancel} /></HStack>}
          {!meMode && o.canCancel && <Text type="supporting" size="sm" color="secondary">Cần đổi hoặc huỷ đơn? <Link href="/dang-nhap">Đăng nhập</Link> để huỷ đơn của bạn, hoặc liên hệ cửa hàng.</Text>}
        </VStack>
      </Grid>
    </VStack>
  );
}

export function TrackPage({ token }: { token: string }) {
  usePageMeta("Theo dõi đơn hàng");
  const qs = useQuery();
  const placed = qs.get("placed") === "1";
  const [phone4, setPhone4] = useState<string>(ss.get(`hm_track_${token}`) ?? "");
  const [input, setInput] = useState("");
  const [o, setO] = useState<OrderView | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: ApiError | null }>({ loading: !!phone4, error: null });

  const load = useCallback(async (p4: string, silent = false) => {
    if (!silent) setState({ loading: true, error: null });
    try {
      const v = await api<OrderView>(`/orders/track/${encodeURIComponent(token)}?phone4=${p4}`);
      setO(v);
      setState({ loading: false, error: null });
    } catch (e) {
      if (!silent) { setO(null); setState({ loading: false, error: e as ApiError }); }
    }
  }, [token]);
  useEffect(() => { if (phone4) void load(phone4); }, [phone4, load]);
  useEffect(() => {
    if (!o || !phone4 || FINAL.includes(o.status)) return;
    const t = setInterval(() => { if (!document.hidden) void load(phone4, true); }, o.status === "awaiting_payment" && o.transfer ? 4000 : 20000);
    return () => clearInterval(t);
  }, [o, phone4, load]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!/^\d{4}$/.test(input)) { setState({ loading: false, error: new ApiError(0, "x", "Vui lòng nhập đúng 4 chữ số") }); return; }
    ss.set(`hm_track_${token}`, input);
    setPhone4(input);
  };

  if (state.loading) return <Page width={760}><SkOrder /></Page>;
  if (!o)
    return (
      <Page width={520} gap={5}>
        <form onSubmit={submit} noValidate>
          <Card padding={6} elevation="low" xstyle={s.catCard}>
            <VStack gap={4}>
              <HStack gap={3} vAlign="center">
                <div {...stylex.props(s.catIconBox)}><Icon icon={ShieldCheck} size="sm" color="inherit" /></div>
                <VStack gap={0}>
                  <Heading level={1}>Theo dõi đơn hàng</Heading>
                  <Text type="supporting" size="sm" color="secondary">Xác minh nhanh để bảo vệ thông tin đơn</Text>
                </VStack>
              </HStack>
              <Text>Để bảo mật, vui lòng nhập <b>4 số cuối</b> điện thoại người nhận.</Text>
              <TextInput label="4 số cuối điện thoại" inputMode="numeric" autoComplete="off" value={input} onChange={(v) => setInput(v.replace(/\D/g, "").slice(0, 4))} onEnter={() => submit()}
                status={state.error ? { type: "error", message: state.error.status === 404 ? "Không tìm thấy đơn hàng. Hãy kiểm tra lại 4 số cuối hoặc đường dẫn." : state.error.message } : undefined} />
              <Button type="submit" label="Xem đơn hàng" variant="primary" size="lg" width="100%" />
              <Text type="supporting" size="sm" color="secondary" justify="center"><Link href="/dang-nhap">Đăng nhập</Link> để xem tất cả đơn hàng của bạn.</Text>
            </VStack>
          </Card>
        </form>
      </Page>
    );
  return (
    <Page width={1100} gap={6}>
      <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: placed ? "Đặt hàng thành công" : "Theo dõi đơn" }]} />
      <OrderPanel o={o} token={token} phone4={phone4} onChange={setO} placed={placed} />
      {placed && <HStack><Button label="Tiếp tục mua sắm" variant="secondary" href="/san-pham" /></HStack>}
    </Page>
  );
}

export function useMyOrder(code: string) {
  const [o, setO] = useState<OrderView | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: unknown }>({ loading: true, error: null });
  useEffect(() => {
    let live = true;
    setState({ loading: true, error: null });
    api<OrderView>(`/me/orders/${encodeURIComponent(code)}`).then((v) => live && (setO(v), setState({ loading: false, error: null })), (e) => live && setState({ loading: false, error: e }));
    return () => { live = false; };
  }, [code]);
  return { o, setO, ...state };
}

export function MyOrderPage({ code }: { code: string }) {
  usePageMeta(`Đơn ${code}`);
  const { o, setO, loading, error } = useMyOrder(code);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (loading) return <SkOrder />;
  if (error || !o) return <ErrorBox error={error} />;
  const cancel = async () => {
    setBusy(true);
    setErr(null);
    try { setO(await api<OrderView>(`/me/orders/${encodeURIComponent(code)}/cancel`, { body: {} })); setAsk(false); announce("Đã huỷ đơn hàng"); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  let tk: ReactNode = null;
  if (o.trackingToken && o.weightAdjustStatus === "pending_customer") tk = <HStack><Button label="Xác nhận khối lượng thực tế" variant="primary" href={`/track/${o.trackingToken}`} /></HStack>;
  return (
    <VStack gap={5}>
      <HStack><Button label="Tất cả đơn hàng" variant="ghost" size="sm" icon={<Icon icon={ChevronLeft} />} href="/tai-khoan/don-hang" /></HStack>
      <OrderPanel o={o} onChange={setO} me onCancel={() => setAsk(true)} />
      {tk}
      {err && !ask && <Notice kind="err">{err}</Notice>}
      <Dialog isOpen={ask} onOpenChange={setAsk} width={440}>
        <VStack gap={4}>
          <Heading level={2}>Huỷ đơn hàng?</Heading>
          <Text>Bạn muốn huỷ đơn <b>{o.code}</b>? Nếu đã thanh toán, cửa hàng sẽ liên hệ hoàn tiền.</Text>
          {err && <Notice kind="err">{err}</Notice>}
          <HStack gap={2} hAlign="end"><Button label="Giữ đơn" variant="ghost" onClick={() => setAsk(false)} /><Button label={`Huỷ đơn ${o.code}`} variant="destructive" isLoading={busy} onClick={cancel} /></HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
