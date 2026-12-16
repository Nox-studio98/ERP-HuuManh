import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { Slider } from "@astryxdesign/core/Slider";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Item } from "@astryxdesign/core/Item";
import { Scale, Lock, CheckCircle2, ChevronRight, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { api, ApiError, type Address, type OrderView } from "../lib/api";
import { PROVINCE, useDistricts } from "../lib/geo";
import { dayMonth, money, num, todayVN, unitName, uuid, weekdayOf } from "../lib/format";
import { cartSubtotalEst, useDelivery, useQuote } from "../lib/quote";
import { navigate, usePageMeta } from "../lib/router";
import { announce, cartActions, prefs, ss, unitPriceOf, useAuth, useCart } from "../lib/store";
import { useTurnstile } from "../lib/turnstile";
import { brandName, useSite } from "../lib/site";
import { Crumbs, Empty, Img, MoneyRow, Page, s, useMobile } from "../kit";
import { Notice } from "../kit-more";
import { DiscountRows, VoucherBox, useVoucher, voucherReason, voucherStore } from "../lib/voucher";
import { SkFormPage, SkList } from "../kit-skeleton";

const PAY = [
  { v: "cod", t: "Thanh toán khi nhận hàng (COD)", d: "Trả tiền mặt cho nhân viên giao hàng." },
  { v: "transfer", t: "Chuyển khoản ngân hàng (VietQR)", d: "Quét mã QR sau khi đặt hàng; đơn được giữ trong thời gian ngắn." },
];

interface PriceChange { productId: number; oldPrice: number; newPrice: number }

function Step({ n, title, sub, children }: { n: number; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <Card padding={5} xstyle={s.catCard}>
      <VStack gap={4}>
        <HStack gap={3} vAlign="center">
          <span {...stylex.props(s.stepCircle)} aria-hidden="true">{n}</span>
          <VStack gap={0}>
            <Heading level={2}>{title}</Heading>
            {sub && <Text type="supporting" size="sm" color="secondary">{sub}</Text>}
          </VStack>
        </HStack>
        {children}
      </VStack>
    </Card>
  );
}

export function CheckoutPage() {
  usePageMeta("Thanh toán");
  const mobile = useMobile();
  const cart = useCart();
  const { me, ready, refresh } = useAuth();
  const ts = useTurnstile();
  const site = useSite();
  const brand = brandName(site);
  const privacy = site?.footerPages.find((x) => /bảo mật/i.test(x.title));
  const districts = useDistricts();

  const [addrs, setAddrs] = useState<Address[]>([]);
  const [addrId, setAddrId] = useState<number | "new">("new");
  const [f, setF] = useState({ receiverName: "", receiverPhone: "", addressLine: "", ward: "", district: prefs.getDistrict(), province: PROVINCE, email: "", note: "" });
  const [slotKey, setSlotKey] = useState<{ date: string; id: number } | null>(null);
  const [date, setDate] = useState("");
  const [pay, setPay] = useState("cod");
  const [showItems, setShowItems] = useState(true);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [priceChange, setPriceChange] = useState<PriceChange[] | null>(null);
  const [stockProblem, setStockProblem] = useState<{ productId: number; availableMilli: number } | null>(null);
  const [slotTick, setSlotTick] = useState(0);
  const uid = useRef<string | null>(null);
  const submitRef = useRef<() => void>(() => {});
  const prefilled = useRef(false);

  // địa chỉ đã lưu
  useEffect(() => {
    if (!me) return;
    api<{ items: Address[] }>("/me/addresses").then((r) => {
      setAddrs(r.items);
      const d = r.items.find((a) => a.isDefault) ?? r.items[0];
      if (d) setAddrId(d.id);
    }, () => {});
  }, [me]);
  useEffect(() => {
    if (me && !prefilled.current) {
      prefilled.current = true;
      setF((x) => ({ ...x, receiverName: x.receiverName || me.fullName, receiverPhone: x.receiverPhone || me.phone || "", email: me.email }));
    }
  }, [me]);

  const saved = addrId === "new" ? null : addrs.find((a) => a.id === addrId) ?? null;
  const district = saved ? saved.district : f.district;
  const dl = useDelivery(district, slotTick);
  const dates = useMemo(() => [...new Set(dl.slots.map((x) => x.date))].sort(), [dl.slots]);
  useEffect(() => {
    if (!dates.length) return;
    if (!date || !dates.includes(date)) {
      const firstOk = dates.find((d) => dl.slots.some((x) => x.date === d && x.available)) ?? dates[0];
      setDate(firstOk);
    }
  }, [dates, dl.slots, date]);
  const daySlots = dl.slots.filter((x) => x.date === date);
  useEffect(() => {
    if (slotKey && dl.slots.length && !dl.slots.some((x) => x.date === slotKey.date && x.id === slotKey.id && x.available)) setSlotKey(null);
  }, [dl.slots, slotKey]);

  const vc = useVoucher();
  const [redeem, setRedeem] = useState(0);
  const canRedeem = !!me && me.kind === "retail" && me.points != null;
  const { quote, loading: ql, error: qerr } = useQuote(cart, { district: saved ? undefined : district, addressId: saved?.id ?? null, slotDate: slotKey?.date, slotId: slotKey?.id, voucherCode: vc.code || undefined, redeemPoints: canRedeem && redeem > 0 ? redeem : undefined });
  const pointsMax = quote?.pointsMax ?? me?.points ?? 0;
  const redeemEff = canRedeem ? Math.min(redeem, pointsMax) : 0;
  useEffect(() => { if (redeem > pointsMax && quote?.pointsMax != null) setRedeem(pointsMax); }, [redeem, pointsMax, quote?.pointsMax]);
  useEffect(() => { if (redeem > 0 && qerr && (qerr.code === "redeem_too_high" || qerr.code === "points_insufficient")) setRedeem(0); }, [qerr, redeem]);
  const subtotal = quote?.subtotal ?? cartSubtotalEst(cart);
  const hasWeight = cart.some((c) => c.sellByWeight);

  if (!ready) return <SkFormPage label="Đang tải trang thanh toán" />;
  if (!cart.length)
    return <Page><Empty title="Giỏ hàng đang trống" actions={<Button label="Xem sản phẩm" variant="primary" href="/san-pham" />} /></Page>;

  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrs((x) => { if (!x[k]) return x; const { [k]: _drop, ...rest } = x; return rest; });
    if (k === "district") prefs.setDistrict(v);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!saved) {
      if (!f.receiverName.trim()) e.receiverName = "Vui lòng nhập họ tên người nhận";
      if (!/^(\+?84|0)[\d\s.\-()]{8,12}$/.test(f.receiverPhone.trim())) e.receiverPhone = "Số điện thoại chưa hợp lệ";
      if (!f.addressLine.trim()) e.addressLine = "Vui lòng nhập số nhà, tên đường";
      if (!f.district) e.district = "Vui lòng chọn quận/huyện";
      if (!me && f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Email chưa hợp lệ";
    }
    if (!slotKey) e.slot = "Vui lòng chọn ngày và khung giờ giao";
    return e;
  };

  const submit = async (ev?: FormEvent) => {
    ev?.preventDefault();
    const e = validate();
    setErrs(e);
    setFormErr(null);
    if (Object.keys(e).length) {
      announce("Vui lòng kiểm tra lại thông tin đặt hàng");
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid=true], #slot-e")?.scrollIntoView({ block: "center", behavior: "smooth" }), 30);
      return;
    }
    if (!me && ts.required && !ts.token) { setFormErr("Vui lòng hoàn tất ô xác minh chống robot."); return; }
    setBusy(true);
    uid.current ??= uuid();
    const body = {
      clientUuid: uid.current,
      items: cart.map((c) => ({ productId: c.productId, unit: c.unit, qty: c.qtyMilli / 1000, expectedUnitPrice: c.unitPrice })),
      address: saved
        ? { addressId: saved.id }
        : { receiverName: f.receiverName.trim(), receiverPhone: f.receiverPhone.trim(), addressLine: f.addressLine.trim(), ward: f.ward.trim() || undefined, district: f.district, province: f.province.trim() || PROVINCE },
      slotDate: slotKey!.date, slotId: slotKey!.id, paymentMethod: pay, note: f.note.trim() || undefined,
      email: !me && f.email.trim() ? f.email.trim() : undefined,
      voucherCode: vc.code && quote?.voucher?.applied ? vc.code : undefined,
      redeemPoints: redeemEff > 0 ? redeemEff : undefined,
    };
    try {
      const o = await api<OrderView>("/checkout", { body, turnstile: me ? null : ts.token });
      const phone = (saved?.receiverPhone ?? f.receiverPhone).replace(/\D/g, "");
      if (o.trackingToken) ss.set(`hm_track_${o.trackingToken}`, phone.slice(-4));
      cartActions.clear();
      voucherStore.set("");
      uid.current = null;
      if (me) void refresh();
      navigate(`/track/${o.trackingToken}?placed=1`);
    } catch (err) {
      const a = err as ApiError;
      if (a.network || a.status >= 500) {
        setFormErr(a.message + " Đơn chưa bị mất — bạn có thể bấm đặt hàng lại.");
      } else {
        uid.current = null;
        if (a.code === "price_changed") setPriceChange(a.details?.lines ?? []);
        else if (a.code === "insufficient_stock") setStockProblem(a.details?.productId ? { productId: a.details.productId, availableMilli: a.details.availableMilli ?? 0 } : null);
        else if (a.code === "voucher_exhausted") { vc.set(""); setFormErr("Mã giảm giá vừa hết lượt sử dụng — đã bỏ mã khỏi đơn, bạn kiểm tra lại tổng tiền rồi đặt lại nhé."); }
        else if (a.code === "points_insufficient" || a.code === "redeem_too_high") { setRedeem(0); setFormErr("Số điểm dùng không còn hợp lệ — đã bỏ phần dùng điểm, bạn kiểm tra lại tổng tiền rồi đặt lại nhé."); void refresh(); }
        else if (a.code === "voucher_invalid") { vc.set(""); setFormErr(`Mã giảm giá không áp dụng được: ${voucherReason(a.details?.reason)}. Đã bỏ mã khỏi đơn.`); }
        else if (a.code === "slot_full" || a.code === "slot_cutoff") { setSlotKey(null); setSlotTick((t) => t + 1); setFormErr(a.message); }
        else setFormErr(a.message);
        if (!me) ts.reset();
      }
      announce(a.message);
    } finally {
      setBusy(false);
    }
  };

  submitRef.current = () => void submit();
  const confirmPrices = () => {
    for (const p of priceChange ?? []) cartActions.setPrice(p.productId, p.newPrice);
    setPriceChange(null);
    setTimeout(() => submitRef.current(), 80);
  };
  const stockItem = stockProblem ? cart.find((c) => c.productId === stockProblem.productId) : null;
  const fixStock = () => {
    if (!stockItem || !stockProblem) return;
    const availUnit = (stockProblem.availableMilli * 1000) / stockItem.factorMilli;
    const step = Math.max(1, (stockItem.stepMilli * 1000) / stockItem.factorMilli);
    const q = Math.floor(availUnit / step) * step;
    if (q > 0) cartActions.setQty(stockItem.productId, stockItem.unit, q);
    else cartActions.remove(stockItem.productId, stockItem.unit);
    setStockProblem(null);
  };
  const total = quote?.total ?? subtotal;
  const err = (k: string) => (errs[k] ? { type: "error" as const, message: errs[k] } : undefined);

  return (
    <Page gap={6}>
      <VStack gap={3}>
        <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: "Giỏ hàng", href: "/gio-hang" }, { label: "Thanh toán" }]} />
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <Heading level={1}>Thanh toán</Heading>
          <div {...stylex.props(s.checkoutStepBar)}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <HStack gap={1} vAlign="center"><Icon icon={CheckCircle2} size="sm" color="success" /><Text type="supporting" size="sm" color="accent" weight="semibold">Giỏ hàng</Text></HStack>
              <Icon icon={ChevronRight} size="xsm" color="secondary" />
              <Text type="supporting" size="sm" weight="bold">Thanh toán</Text>
              <Icon icon={ChevronRight} size="xsm" color="secondary" />
              <Text type="supporting" size="sm" color="secondary">Hoàn tất</Text>
            </HStack>
          </div>
        </HStack>
        {!me && (
          <Card variant="muted" padding={3.5}>
            <Text type="supporting" size="sm" color="secondary">
              Bạn đang đặt hàng không cần tài khoản. <Link href="/dang-nhap?next=/thanh-toan">Đăng nhập</Link> để dùng sổ địa chỉ đã lưu, tích điểm và theo dõi đơn nhanh hơn.
            </Text>
          </Card>
        )}
      </VStack>
      <form onSubmit={submit} noValidate>
        <Grid columns={{ minWidth: mobile ? 280 : 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
          <VStack gap={5}>
            <Step n={1} title="Địa chỉ giao hàng" sub="Cửa hàng liên hệ số điện thoại này trước khi giao.">
              {addrs.length > 0 && (
                <RadioList label="Địa chỉ đã lưu" isLabelHidden value={String(addrId)} onChange={(v) => setAddrId(v === "new" ? "new" : Number(v))}>
                  {addrs.map((a) => (
                    <RadioListItem key={a.id} value={String(a.id)} label={`${a.receiverName} · ${a.receiverPhone}${a.isDefault ? " (Mặc định)" : ""}`} description={[a.addressLine, a.ward, a.district, a.province].filter(Boolean).join(", ")} />
                  ))}
                  <RadioListItem value="new" label="Giao đến địa chỉ khác" />
                </RadioList>
              )}
              {!saved && (
                <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
                  <TextInput label="Họ tên người nhận" autoComplete="name" value={f.receiverName} onChange={set("receiverName")} status={err("receiverName")} />
                  <TextInput label="Số điện thoại" type="tel" inputMode="tel" autoComplete="tel" value={f.receiverPhone} onChange={set("receiverPhone")} status={err("receiverPhone")} />
                  <TextInput label="Số nhà, tên đường" autoComplete="street-address" value={f.addressLine} onChange={set("addressLine")} status={err("addressLine")} />
                  <TextInput label="Phường/xã (không bắt buộc)" value={f.ward} onChange={set("ward")} />
                  <Selector label="Quận/huyện" placeholder="Chọn quận/huyện…" value={f.district || undefined} onChange={(v) => set("district")(v ?? "")} options={districts.map((d) => ({ value: d, label: d }))} status={err("district")} />
                  <TextInput label="Tỉnh/thành phố" value={f.province} onChange={set("province")} />
                  {!me && <TextInput label="Email nhận thông báo (không bắt buộc)" type="email" autoComplete="email" description="Chúng tôi gửi xác nhận và cập nhật đơn qua email này." value={f.email} onChange={set("email")} status={err("email")} />}
                </Grid>
              )}
              {district && !dl.loading && !dl.zone && <Notice kind="err">Chưa hỗ trợ giao hàng tới {district}. Vui lòng chọn khu vực khác.</Notice>}
            </Step>

            <Step n={2} title="Ngày và giờ giao" sub="Chọn khung giờ thuận tiện để nhận rau tươi tại nhà.">
              {!district ? <Text color="secondary">Chọn quận/huyện ở Bước 1 để xem các khung giờ giao.</Text> : dl.loading && !dl.slots.length ? <SkList rows={2} label="Đang tải khung giờ giao" /> : (
                <VStack gap={4}>
                  <ToggleButtonGroup label="Chọn ngày giao" value={date} onChange={(v) => v && setDate(v)}>
                    {dates.map((d) => {
                      const ok = dl.slots.some((x) => x.date === d && x.available);
                      const t = `${d === todayVN() ? "Hôm nay" : weekdayOf(d)} ${dayMonth(d)}`;
                      return <ToggleButton key={d} value={d} label={`${weekdayOf(d)} ${dayMonth(d)}${ok ? "" : ", hết khung giờ"}`} isDisabled={!ok}>{t}</ToggleButton>;
                    })}
                  </ToggleButtonGroup>
                  <RadioList label="Chọn khung giờ" value={slotKey && slotKey.date === date ? String(slotKey.id) : ""} onChange={(v) => { setSlotKey({ date, id: Number(v) }); setErrs((x) => { const { slot: _s, ...rest } = x; return rest; }); }}>
                    {daySlots.map((x) => (
                      <RadioListItem key={x.id} value={String(x.id)} label={x.label} isDisabled={!x.available} description={x.available ? undefined : x.reason === "full" ? "Hết chỗ" : "Đã quá giờ chốt"} />
                    ))}
                  </RadioList>
                </VStack>
              )}
              {errs.slot && <Text type="supporting" size="sm" xstyle={s.errorText} id="slot-e" role="alert">{errs.slot}</Text>}
            </Step>

            <Step n={3} title="Thanh toán" sub="Chọn tiền mặt khi nhận hàng hoặc chuyển khoản VietQR tự động.">
              <RadioList label="Hình thức thanh toán" isLabelHidden value={pay} onChange={setPay}>
                {PAY.map((o) => <RadioListItem key={o.v} value={o.v} label={o.t} description={o.d} />)}
              </RadioList>
              <TextArea label="Ghi chú cho cửa hàng (không bắt buộc)" rows={2} maxLength={500} value={f.note} onChange={set("note")} placeholder="Ví dụ: chọn rau non, gọi trước khi giao…" />
            </Step>
          </VStack>

          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}>
            <Card padding={5} elevation="low" xstyle={s.catCard}>
              <VStack gap={4} role="complementary" aria-label="Đơn hàng của bạn">
                <HStack hAlign="between" vAlign="center">
                  <Heading level={3}>Đơn hàng của bạn ({cart.length})</Heading>
                  <Button
                    label={showItems ? "Thu gọn danh sách món" : "Xem danh sách món"}
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={showItems ? ChevronUp : ChevronDown} size="sm" />}
                    onClick={() => setShowItems((v) => !v)}
                  >
                    {showItems ? "Thu gọn" : "Chi tiết"}
                  </Button>
                </HStack>
                {showItems && (
                  <VStack gap={0}>
                    {cart.map((c) => {
                      const l = quote?.lines.find((x) => x.productId === c.productId);
                      return (
                        <Item key={`${c.productId}-${c.unit}`} label={c.name} description={`${num(c.qtyMilli / 1000)} ${unitName(c.unit)} × ${money(unitPriceOf(c))}`}
                          startContent={<VStack width={48}><Img src={c.imageUrl} alt="" ratio={1} /></VStack>}
                          endContent={<Text weight="semibold" hasTabularNumbers>{money(l?.lineTotal ?? Math.round((unitPriceOf(c) * c.qtyMilli) / 1000))}</Text>} />
                      );
                    })}
                  </VStack>
                )}
                <Divider />
                <VoucherBox code={vc.code} onChange={vc.set} quote={quote} loading={ql} idSuffix="-co" />
                {canRedeem && (me!.points ?? 0) > 0 && (
                  <VStack gap={2} data-testid="points-box">
                    <Text type="label" weight="semibold">Dùng điểm thành viên</Text>
                    <Text type="supporting" size="sm" color="secondary">Bạn có {num(me!.points ?? 0)} điểm{me!.pointValueVnd ? ` (1 điểm = ${money(me!.pointValueVnd)})` : ""}. Tối đa dùng được {num(pointsMax)} điểm cho đơn này.</Text>
                    <HStack gap={2} vAlign="center">
                      <NumberInput label="Số điểm dùng" isLabelHidden value={redeemEff} min={0} max={Math.max(0, pointsMax)} step={1} onChange={(v) => setRedeem(Math.max(0, Math.min(pointsMax, Math.floor(v || 0))))} width={120} />
                      <Button label="Tối đa" variant="ghost" size="sm" isDisabled={pointsMax <= 0} onClick={() => setRedeem(pointsMax)} />
                    </HStack>
                    <Slider label="Chọn số điểm dùng" isLabelHidden value={redeemEff} min={0} max={Math.max(pointsMax, 1)} step={1} valueDisplay="none" isDisabled={pointsMax <= 0} onChange={(v: any) => setRedeem(Number(v))} />
                  </VStack>
                )}
                <VStack gap={2} aria-live="polite">
                  <MoneyRow label="Tạm tính" value={money(subtotal)} />
                  <DiscountRows quote={quote} />
                  {(quote?.pointsRedeemed ?? 0) > 0 && <MoneyRow testId="points-row" label={`Dùng ${num(quote!.pointsRedeemed!)} điểm`} value={`-${money(quote!.pointsAmount ?? 0)}`} tone="success" />}
                  <MoneyRow label={`Phí giao hàng${quote?.zone ? ` (${quote.zone.name})` : ""}`} valueTestId="ship-fee" tone={quote?.zone && quote.shippingFee === 0 ? "success" : undefined}
                    value={!district ? "—" : quote?.zone ? (quote.shippingFee === 0 ? "Miễn phí" : money(quote.shippingFee)) : ql ? "…" : "—"} />
                </VStack>
                <Divider />
                <MoneyRow label="Tổng cộng" value={money(total)} strong valueTestId="grand-total" />
                {hasWeight && <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế.</Text></HStack>}
                {quote?.issues.map((i, k) => <Text key={k} type="supporting" size="sm" color="secondary" xstyle={i.code === "insufficient" || i.code === "out_of_stock" ? undefined : s.errorText}>{i.message}</Text>)}
                {!me && ts.node}
                {formErr && <Notice kind="err">{formErr}</Notice>}
                <Text type="supporting" size="sm" color="secondary">Bằng việc đặt hàng, bạn đồng ý để {brand} liên hệ giao hàng theo thông tin trên{privacy && <> và <Link href={`/trang/${privacy.slug}`}>{privacy.title.toLowerCase()}</Link></>}.</Text>
                <Button type="submit" label={busy ? "Đang đặt hàng…" : `Đặt hàng · ${money(total)}`} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!me && !ts.ready} icon={<Icon icon={Lock} />} />
                <HStack gap={2} vAlign="center" hAlign="center">
                  <Icon icon={ShieldCheck} size="sm" color="success" />
                  <Text type="supporting" size="xsm" color="secondary">Thông tin giao hàng được bảo mật theo NĐ 13</Text>
                </HStack>
              </VStack>
            </Card>
          </VStack>
        </Grid>
      </form>

      <Dialog isOpen={!!priceChange} onOpenChange={(o) => !o && setPriceChange(null)} width={460} purpose="required">
        <VStack gap={4}>
          <Heading level={2}>Giá đã thay đổi</Heading>
          <Text>Giá một số sản phẩm vừa được cập nhật. Vui lòng xác nhận trước khi đặt hàng:</Text>
          <VStack gap={2}>
            {priceChange?.map((p) => {
              const c = cart.find((x) => x.productId === p.productId);
              const conv = (v: number) => (c ? Math.round((v * c.factorMilli) / 1000) : v);
              return (
                <HStack key={p.productId} hAlign="between" gap={3}>
                  <Text weight="semibold">{c?.name ?? `Sản phẩm #${p.productId}`}</Text>
                  <Text hasTabularNumbers><del>{money(conv(p.oldPrice))}</del> → <b>{money(conv(p.newPrice))}</b>/{unitName(c?.unit ?? "")}</Text>
                </HStack>
              );
            })}
          </VStack>
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Xem lại giỏ hàng" variant="ghost" onClick={() => { setPriceChange(null); navigate("/gio-hang"); }} />
            <Button label="Đồng ý giá mới và đặt hàng" variant="primary" onClick={confirmPrices} />
          </HStack>
        </VStack>
      </Dialog>
      <Dialog isOpen={!!stockProblem} onOpenChange={(o) => !o && setStockProblem(null)} width={460}>
        <VStack gap={4}>
          <Heading level={2}>Không đủ hàng</Heading>
          <Text>
            <b>{stockItem?.name ?? "Một sản phẩm"}</b>{" "}
            {stockProblem && stockProblem.availableMilli > 0 ? <>hiện chỉ còn khoảng <b>{num(stockProblem.availableMilli / 1000)} {unitName(stockItem?.baseUnit ?? "")}</b></> : "hiện đã hết hàng"}, không đủ số lượng bạn chọn.
          </Text>
          <HStack gap={2} hAlign="end">
            <Button label="Để sau" variant="ghost" onClick={() => setStockProblem(null)} />
            <Button label={stockProblem && stockProblem.availableMilli > 0 ? "Giảm theo số còn lại" : "Bỏ khỏi giỏ"} variant="primary" onClick={fixStock} />
          </HStack>
        </VStack>
      </Dialog>
    </Page>
  );
}
