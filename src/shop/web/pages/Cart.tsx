import { useEffect, useMemo, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector } from "@astryxdesign/core/Selector";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Trash2, Truck, Scale, ShoppingBasket, Lock, ShieldCheck, ArrowLeft } from "lucide-react";
import { money, unitName } from "../lib/format";
import { useDistricts } from "../lib/geo";
import { navigate, usePageMeta } from "../lib/router";
import { announce, cartActions, estLine, prefs, ss, unitPriceOf, useCart, useDistrict } from "../lib/store";
import { cartSubtotalEst, useDelivery, useQuote } from "../lib/quote";
import { DiscountRows, VoucherBox, useVoucher } from "../lib/voucher";
import { Crumbs, Img, MoneyRow, Page, s, useMobile } from "../kit";
import { Notice, Stepper } from "../kit-more";

export function DistrictSelect({ value, onChange, label = "Giao đến quận/huyện" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const list = useDistricts();
  return <Selector label={label} placeholder="Chọn quận/huyện…" value={value || undefined} onChange={(v) => onChange(v ?? "")} options={list.map((d) => ({ value: d, label: d }))} />;
}

export function CartPage() {
  usePageMeta("Giỏ hàng");
  const mobile = useMobile();
  const cart = useCart();
  const [reNote] = useState(() => { const n = ss.get("hm_reorder_note"); if (n) ss.del("hm_reorder_note"); return n; });
  const district = useDistrict();
  const dl = useDelivery(district);
  const vc = useVoucher();
  const { quote, loading, error } = useQuote(cart, { district, voucherCode: vc.code || undefined });
  const byId = useMemo(() => new Map(quote?.lines.map((l) => [l.productId, l])), [quote]);
  const changed = useMemo(() => cart.filter((c) => { const l = byId.get(c.productId); return l && l.unitPrice !== c.unitPrice; }), [cart, byId]);

  // Đồng bộ giá mới từ server vào giỏ (khách được báo rõ bên dưới)
  const [priceNote, setPriceNote] = useState<string[]>([]);
  useEffect(() => {
    if (!changed.length) return;
    setPriceNote(changed.map((c) => `${c.name}: ${money(unitPriceOf(c))} → ${money(Math.round(((byId.get(c.productId)!.unitPrice) * c.factorMilli) / 1000))}`));
    announce("Giá một số sản phẩm đã được cập nhật");
    for (const c of changed) cartActions.setPrice(c.productId, byId.get(c.productId)!.unitPrice);
  }, [changed, byId]);

  if (!cart.length)
    return (
      <Page gap={8}>
        <Card padding={mobile ? 5 : 8} xstyle={s.catCard}>
          <EmptyState
            icon={<Icon icon={ShoppingBasket} xstyle={s.bigIcon} color="secondary" />}
            title="Giỏ hàng đang trống"
            description="Chọn vài loại rau củ quả tươi cho hôm nay nhé, cửa hàng cân và giao tận nơi."
            headingLevel={1}
            actions={<Button label="Xem sản phẩm" variant="primary" size="lg" href="/san-pham" />}
          />
        </Card>
      </Page>
    );

  const subtotal = quote?.subtotal ?? cartSubtotalEst(cart);
  const hasWeight = cart.some((c) => c.sellByWeight);
  const issueFor = (id: number) => quote?.issues.filter((i) => i.productId === id) ?? [];
  const cartIssues = quote?.issues.filter((i) => i.productId === null) ?? [];
  const blocked = !!quote?.issues.some((i) => i.code === "unpublished");
  const freeOver = dl.zone?.freeOver ?? null;
  const freeLeft = freeOver != null ? Math.max(0, freeOver - subtotal) : null;
  const total = quote?.total ?? subtotal;

  return (
    <Page gap={6}>
      <VStack gap={3}>
        <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: "Giỏ hàng" }]} />
        <HStack hAlign="between" vAlign="end" wrap="wrap" gap={2}>
          <Heading level={1}>Giỏ hàng</Heading>
          <Badge label={`${cart.length} mặt hàng`} variant="neutral" />
        </HStack>
      </VStack>
      {reNote && <Notice kind="warn">{reNote}</Notice>}
      <Grid columns={{ minWidth: mobile ? 280 : 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
        <VStack gap={5}>
          {freeOver != null && quote?.zone && (
            <Card variant="green" padding={4} data-testid="free-ship">
              <VStack gap={2}>
                <HStack gap={2} vAlign="start">
                  <Icon icon={Truck} color="success" />
                  <Text weight="semibold">
                    {freeLeft && freeLeft > 0 ? `Mua thêm ${money(freeLeft)} để được miễn phí giao hàng` : "Đơn của bạn được miễn phí giao hàng"}
                  </Text>
                </HStack>
                <ProgressBar label="Tiến độ miễn phí giao hàng" isLabelHidden value={Math.min(100, (subtotal / Math.max(1, freeOver)) * 100)} variant="success" />
                <HStack hAlign="between">
                  <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{money(Math.min(subtotal, freeOver))}</Text>
                  <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>Miễn phí từ {money(freeOver)}</Text>
                </HStack>
              </VStack>
            </Card>
          )}
          <Card padding={mobile ? 3 : 5} xstyle={s.catCard}>
            <VStack gap={0} role="list" aria-label="Sản phẩm trong giỏ">
              {cart.map((it, i) => {
                const l = byId.get(it.productId);
                const issues = issueFor(it.productId);
                const lineTotal = l?.lineTotal ?? estLine(it);
                return (
                  <VStack key={`${it.productId}-${it.unit}`} gap={4} paddingBlock={4} role="listitem">
                    {i > 0 && <Divider />}
                    <HStack gap={mobile ? 3 : 4} vAlign="start">
                      <VStack width={mobile ? 80 : 104} xstyle={s.noShrink}>
                        <Link href={`/san-pham/${encodeURIComponent(it.slug)}`} aria-label={it.name}>
                          <Img src={it.imageUrl} alt="" ratio={1} />
                        </Link>
                      </VStack>
                      <VStack gap={2} xstyle={s.grow}>
                        <HStack hAlign="between" vAlign="start" gap={2}>
                          <VStack gap={0.5}>
                            <Heading level={4}><Link href={`/san-pham/${encodeURIComponent(it.slug)}`}>{it.name}</Link></Heading>
                            <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{money(unitPriceOf(it))} / {unitName(it.unit)}</Text>
                            {it.sellByWeight && <Text type="supporting" size="xsm" color="secondary">Giá tạm tính, chốt theo cân thực tế</Text>}
                          </VStack>
                          <Button label={`Bỏ ${it.name} khỏi giỏ`} variant="ghost" size="sm" isIconOnly icon={<Icon icon={Trash2} />} tooltip="Bỏ khỏi giỏ" onClick={() => cartActions.remove(it.productId, it.unit)} />
                        </HStack>
                        {issues.map((x) => <Text key={x.code} type="supporting" size="sm" xstyle={s.errorText}>{x.message}</Text>)}
                        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                          <Stepper allowRemove size="sm" item={it} onChange={(m) => cartActions.setQty(it.productId, it.unit, m)} />
                          <Text weight="bold" type="large" hasTabularNumbers aria-label={`Thành tiền ${money(lineTotal)}`}>{money(lineTotal)}{it.sellByWeight ? " (tạm tính)" : ""}</Text>
                        </HStack>
                      </VStack>
                    </HStack>
                  </VStack>
                );
              })}
            </VStack>
          </Card>
          <HStack>
            <Button label="Tiếp tục chọn sản phẩm" variant="ghost" icon={<Icon icon={ArrowLeft} size="sm" />} href="/san-pham" />
          </HStack>
        </VStack>

        <VStack gap={0} xstyle={mobile ? undefined : s.sticky}>
          <Card padding={5} elevation="low" xstyle={s.catCard}>
            <VStack gap={4} role="complementary" aria-label="Tóm tắt đơn hàng">
              <Heading level={3}>Tóm tắt đơn hàng</Heading>
              {priceNote.length > 0 && <Notice kind="warn" title="Giá đã được cập nhật">{priceNote.join("; ")}</Notice>}
              <DistrictSelect value={district} onChange={(v) => prefs.setDistrict(v)} />
              <VoucherBox code={vc.code} onChange={vc.set} quote={quote} loading={loading} />
              <VStack gap={2} aria-live="polite">
                <MoneyRow label="Tạm tính" value={money(subtotal)} />
                <DiscountRows quote={quote} />
                <MoneyRow
                  label={`Phí giao hàng${quote?.zone ? ` (${quote.zone.name})` : ""}`}
                  valueTestId="ship-fee"
                  tone={quote?.zone && quote.shippingFee === 0 ? "success" : undefined}
                  value={!district ? "Chọn khu vực" : quote?.zone ? (quote.shippingFee === 0 ? "Miễn phí" : money(quote.shippingFee)) : loading ? "…" : "Chưa hỗ trợ"}
                />
              </VStack>
              <Divider />
              <MoneyRow label="Tổng cộng" value={money(total)} strong valueTestId="grand-total" />
              {hasWeight && (
                <HStack gap={2} vAlign="start">
                  <Icon icon={Scale} size="sm" color="accent" />
                  <Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế. Cửa hàng sẽ báo nếu chênh lệch lớn.</Text>
                </HStack>
              )}
              {district && quote && !quote.zone && !loading && <Notice kind="err">Chưa hỗ trợ giao hàng tới {district}.</Notice>}
              {dl.zone && dl.zone.minOrder > 0 && <Text type="supporting" size="sm" color="secondary">Đơn tối thiểu {money(dl.zone.minOrder)} cho khu vực này.</Text>}
              {cartIssues.map((x) => <Notice key={x.code} kind="err">{x.message}</Notice>)}
              {error && <Notice kind="err">{error.message}</Notice>}
              <Button label={`Tiến hành đặt hàng · ${money(total)}`} variant="primary" size="lg" width="100%" isDisabled={blocked || !!error} icon={<Icon icon={Lock} />} onClick={() => navigate("/thanh-toan")} />
              <HStack gap={2} vAlign="center" hAlign="center">
                <Icon icon={ShieldCheck} size="sm" color="success" />
                <Text type="supporting" size="xsm" color="secondary">COD hoặc VietQR · Đổi trả nếu không hài lòng</Text>
              </HStack>
            </VStack>
          </Card>
        </VStack>
      </Grid>
    </Page>
  );
}
