import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Divider } from "@astryxdesign/core/Divider";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ShoppingBasket, MapPin, Truck, Scale, Leaf, Phone, Check, TriangleAlert, ChevronDown, ShieldCheck } from "lucide-react";
import { api, type ProductDetail } from "../lib/api";
import { money, num, unitName } from "../lib/format";
import { useSite } from "../lib/site";
import { Content } from "../lib/content";
import { navigate, usePageMeta } from "../lib/router";
import { cartActions, stepInUnit, unitPriceOf, useCart, itemFromCard } from "../lib/store";
import { Crumbs, Empty, ErrorBox, Img, Page, ProductCard, SectionHead, s, useAsync, useMobile } from "../kit";
import { Stepper } from "../kit-more";
import { SkProductPage } from "../kit-skeleton";

function Gallery({ images, name }: { images: string[]; name: string }) {
  const [i, setI] = useState(0);
  const list = images.length ? images : [null];
  return (
    <VStack gap={3}>
      <Card padding={0} xstyle={s.catCard}>
        <Img src={list[i]} alt={images.length ? `${name} — ảnh ${i + 1}` : name} ratio={1} eager />
      </Card>
      {list.length > 1 && (
        <Grid columns={4} gap={3}>
          {list.map((src, k) => (
            <div key={k} {...stylex.props(k === i ? s.thumbActive : s.thumbIdle)}>
              <ClickableCard label={`Xem ảnh ${k + 1}`} onClick={() => setI(k)} padding={0}>
                <AspectRatio ratio={1.25}>{src ? <img src={src} alt="" loading="lazy" {...stylex.props(s.fill)} /> : null}</AspectRatio>
              </ClickableCard>
            </div>
          ))}
        </Grid>
      )}
    </VStack>
  );
}

/** Gợi ý khối lượng nhanh theo đơn vị đang chọn: 500 g / 1 kg / 1,5 kg / 2 kg cho hàng cân, còn lại 1 / 2 / 4 bước đặt. */
function quickPicks(unit: string, step: number): number[] {
  const raw = unit === "kg" && step <= 500 ? [500, 1000, 1500, 2000] : [step, step * 2, step * 4];
  return [...new Set(raw.filter((m) => m >= step && m % step === 0))];
}
const pickLabel = (m: number, unit: string) => (unit === "kg" && m < 1000 ? `${m} g` : `${num(m / 1000)} ${unitName(unit)}`);

function SpecAccordion({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details open={defaultOpen} {...stylex.props(s.accordion)}>
      <summary {...stylex.props(s.accordionSummary)}>
        <span>{title}</span>
        <Icon icon={ChevronDown} size="sm" color="secondary" />
      </summary>
      <div {...stylex.props(s.accordionBody)}>{children}</div>
    </details>
  );
}

export function ProductPage({ slug }: { slug: string }) {
  const mobile = useMobile();
  const { data: p, error, loading, reload } = useAsync(() => api<ProductDetail>(`/products/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(p?.name ?? "Sản phẩm", p ? `${p.name}${p.origin ? " — " + p.origin : ""}. ${money(p.price)}/${unitName(p.baseUnit)}. Giao tận nhà tại TP. Hà Nội.` : undefined);
  const cart = useCart();
  const site = useSite();
  const [unit, setUnit] = useState<string>("");
  const [qty, setQty] = useState<number | null>(null);
  useEffect(() => { if (p) { setUnit(p.units[0]?.unit ?? p.baseUnit); setQty(null); } }, [p]);
  if (loading) return <SkProductPage />;
  if (error || !p) {
    const nf = (error as { status?: number })?.status === 404;
    return <Page>{nf ? <Empty title="Không tìm thấy sản phẩm" actions={<Button label="Xem sản phẩm khác" href="/san-pham" />}>Sản phẩm có thể đã ngừng bán.</Empty> : <ErrorBox error={error} onRetry={reload} />}</Page>;
  }
  const base = itemFromCard(p, unit);
  const step = stepInUnit(base);
  const q = qty ?? step;
  const item = { ...base, qtyMilli: q };
  const inCart = cart.find((c) => c.productId === p.id && c.unit === unit);
  const soldOut = !p.inStock;
  const pricePer = unitPriceOf(base);
  const total = Math.round((pricePer * q) / 1000);
  const picks = quickPicks(unit, step);
  const buyNow = () => { if (!inCart) cartActions.add(p, unit, q); navigate("/gio-hang"); };

  return (
    <Page gap={8}>
      <VStack gap={5}>
        <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: "Sản phẩm", href: "/san-pham" }, ...(p.groupName ? [{ label: p.groupName }] : []), { label: p.name }]} />
        <Grid columns={{ minWidth: mobile ? 280 : 340, max: 2, repeat: "fit" }} gap={mobile ? 5 : 8} align="start">
          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}><Gallery images={p.images} name={p.name} /></VStack>
          <Card padding={mobile ? 4 : 6} xstyle={s.catCard}>
            <VStack gap={5}>
              <VStack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  {p.groupName && <Badge label={p.groupName} variant="neutral" />}
                  {p.origin && (
                    <HStack gap={1} vAlign="center">
                      <Icon icon={MapPin} size="sm" color="secondary" />
                      <Text type="supporting" size="sm" color="secondary">{p.origin}</Text>
                    </HStack>
                  )}
                </HStack>
                <Heading level={1} type="display-3">{p.name}</Heading>
              </VStack>

              <div {...stylex.props(s.priceBox)}>
                <VStack gap={2}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                    <HStack gap={1.5} vAlign="end">
                      <Text type="display-3" weight="bold" hasTabularNumbers>{money(pricePer)}</Text>
                      <Text type="large" color="secondary">/ {unitName(unit)}</Text>
                    </HStack>
                    <Badge
                      variant={p.inStock ? "success" : "warning"}
                      label={p.inStock ? (p.availableMilli < 99000 ? `Còn khoảng ${num(p.availableMilli / 1000)} ${unitName(p.baseUnit)}` : "Còn hàng") : "Tạm hết hàng"}
                      icon={<Icon icon={p.inStock ? Check : TriangleAlert} size="xsm" />}
                    />
                  </HStack>
                  {p.sellByWeight && (
                    <HStack gap={2} vAlign="start">
                      <Icon icon={Scale} size="sm" color="accent" />
                      <Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế khi đóng gói. Thiếu thì hoàn phần chênh.</Text>
                    </HStack>
                  )}
                </VStack>
              </div>

              {p.units.length > 1 && (
                <VStack gap={2}>
                  <Text type="label" weight="semibold">Đơn vị mua</Text>
                  <HStack gap={2} wrap="wrap" role="group" aria-label="Đơn vị mua">
                    {p.units.map((u) => <Button key={u.unit} label={unitName(u.unit)} variant={u.unit === unit ? "primary" : "secondary"} aria-pressed={u.unit === unit} onClick={() => { setUnit(u.unit); setQty(null); }} />)}
                  </HStack>
                </VStack>
              )}

              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center">
                  <Text type="label" weight="semibold">Chọn khối lượng / số lượng</Text>
                  <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>Tạm tính: <b>{money(total)}</b></Text>
                </HStack>
                <Grid columns={{ minWidth: 110, max: 4 }} gap={2} role="group" aria-label="Chọn nhanh số lượng">
                  {picks.map((m) => {
                    const sub = Math.round((pricePer * m) / 1000);
                    return (
                      <Button
                        key={m}
                        label={`${pickLabel(m, unit)} — ${money(sub)}`}
                        size="sm"
                        width="100%"
                        variant={m === q ? "primary" : "secondary"}
                        aria-pressed={m === q}
                        onClick={() => setQty(m)}
                      >
                        {pickLabel(m, unit)}
                      </Button>
                    );
                  })}
                </Grid>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <Stepper item={item} onChange={(m) => setQty(Math.max(step, m))} />
                  <VStack gap={0} hAlign="end" align="end">
                    <Text type="supporting" size="sm" color="secondary">Tạm tính</Text>
                    <Text type="large" weight="bold" hasTabularNumbers>{money(total)}</Text>
                  </VStack>
                </HStack>
              </VStack>

              <HStack gap={3} wrap="wrap">
                <Button
                  label={inCart ? `Thêm nữa vào giỏ · ${money(total)}` : `Thêm vào giỏ · ${money(total)}`}
                  variant="primary"
                  size="lg"
                  width={mobile ? "100%" : undefined}
                  xstyle={mobile ? undefined : s.grow}
                  isDisabled={soldOut}
                  icon={<Icon icon={ShoppingBasket} />}
                  onClick={() => cartActions.add(p, unit, q)}
                />
                <Button label="Mua ngay" variant="secondary" size="lg" width={mobile ? "100%" : undefined} isDisabled={soldOut} onClick={buyNow} />
              </HStack>
              {inCart && <Text type="supporting" size="sm" color="accent" weight="medium" role="status">Trong giỏ hiện có: {num(inCart.qtyMilli / 1000)} {unitName(inCart.unit)}</Text>}

              <Divider />

              <Grid columns={{ minWidth: 160, max: 2 }} gap={3}>
                <HStack gap={2} vAlign="start"><Icon icon={Truck} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Giao đúng khung giờ chọn</Text></HStack>
                <HStack gap={2} vAlign="start"><Icon icon={ShieldCheck} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Đổi trả nếu rau không tươi</Text></HStack>
                <HStack gap={2} vAlign="start"><Icon icon={Leaf} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Nhập mới mỗi sáng</Text></HStack>
                {site?.hotline && <HStack gap={2} vAlign="start"><Icon icon={Phone} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Tư vấn: {site.hotline}</Text></HStack>}
              </Grid>

              <VStack gap={2.5}>
                {p.description && (
                  <SpecAccordion title="Mô tả sản phẩm" defaultOpen>
                    <Content source={p.description} />
                  </SpecAccordion>
                )}
                <SpecAccordion title="Thông tin & nguồn gốc" defaultOpen>
                  <MetadataList columns="single" label={{ position: "start", width: 130 }}>
                    {p.groupName && <MetadataListItem label="Nhóm hàng">{p.groupName}</MetadataListItem>}
                    {p.origin && <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>}
                    <MetadataListItem label="Đơn vị bán">{p.units.map((u) => unitName(u.unit)).join(", ") || unitName(p.baseUnit)}</MetadataListItem>
                    <MetadataListItem label="Cách tính giá">{p.sellByWeight ? "Theo cân, chốt theo khối lượng thực tế" : "Theo đơn vị bán"}</MetadataListItem>
                  </MetadataList>
                </SpecAccordion>
                <SpecAccordion title="Bảo quản & giao hàng">
                  <VStack gap={2}>
                    <Text type="supporting" size="sm" color="secondary">• Giữ rau củ trong ngăn mát 4–8°C, tránh đọng nước để tươi lâu hơn.</Text>
                    <Text type="supporting" size="sm" color="secondary">• Đơn hàng cân thực tế sẽ được chụp/thông báo rõ nếu chênh lệch vượt ngưỡng cho phép.</Text>
                    <Text type="supporting" size="sm" color="secondary">• Hỗ trợ đổi trả hoặc hoàn chênh lệch trong ngày nếu sản phẩm không đạt chất lượng.</Text>
                  </VStack>
                </SpecAccordion>
              </VStack>
            </VStack>
          </Card>
        </Grid>
      </VStack>
      {p.related.length > 0 && (
        <VStack gap={4}>
          <SectionHead title="Sản phẩm liên quan" href="/san-pham" />
          <Grid columns={{ minWidth: mobile ? 150 : 230, max: 4 }} gap={mobile ? 3 : 5}>
            {p.related.map((r) => <ProductCard key={r.id} p={r} />)}
          </Grid>
        </VStack>
      )}
    </Page>
  );
}
