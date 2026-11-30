import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { ShoppingBasket, MapPin, Truck, Scale, Leaf, Phone } from "lucide-react";
import { api, type ProductDetail } from "../lib/api";
import { money, num, unitName } from "../lib/format";
import { useSite } from "../lib/site";
import { Content } from "../lib/content";
import { navigate, usePageMeta } from "../lib/router";
import { cartActions, stepInUnit, unitPriceOf, useCart, itemFromCard } from "../lib/store";
import { Crumbs, Empty, ErrorBox, Img, Loading, Page, ProductCard, SectionHead, Stepper, s, useAsync, useMobile } from "../kit";

function Gallery({ images, name }: { images: string[]; name: string }) {
  const [i, setI] = useState(0);
  const list = images.length ? images : [null];
  return (
    <VStack gap={3}>
      <Img src={list[i]} alt={images.length ? `${name} — ảnh ${i + 1}` : name} ratio={1} eager />
      {list.length > 1 && (
        <Grid columns={4} gap={3}>
          {list.map((src, k) => (
            <SelectableCard key={k} label={`Xem ảnh ${k + 1}`} isSelected={k === i} onChange={() => setI(k)} padding={0} variant="muted">
              <AspectRatio ratio={1.4}>{src ? <img src={src} alt="" loading="lazy" {...stylex.props(s.fill)} /> : null}</AspectRatio>
            </SelectableCard>
          ))}
        </Grid>
      )}
    </VStack>
  );
}

/** Gợi ý khối lượng nhanh theo đơn vị đang chọn: 500 g / 1 kg / 2 kg cho hàng cân, còn lại 1 / 2 / 4 bước đặt. */
function quickPicks(unit: string, step: number): number[] {
  const raw = unit === "kg" && step <= 500 ? [500, 1000, 2000] : [step, step * 2, step * 4];
  return [...new Set(raw.filter((m) => m >= step && m % step === 0))];
}
const pickLabel = (m: number, unit: string) => (unit === "kg" && m < 1000 ? `${m} g` : `${num(m / 1000)} ${unitName(unit)}`);

export function ProductPage({ slug }: { slug: string }) {
  const mobile = useMobile();
  const { data: p, error, loading, reload } = useAsync(() => api<ProductDetail>(`/products/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(p?.name ?? "Sản phẩm", p ? `${p.name}${p.origin ? " — " + p.origin : ""}. ${money(p.price)}/${unitName(p.baseUnit)}. Giao tận nhà tại TP. Hà Nội.` : undefined);
  const cart = useCart();
  const site = useSite();
  const [unit, setUnit] = useState<string>("");
  const [qty, setQty] = useState<number | null>(null);
  useEffect(() => { if (p) { setUnit(p.units[0]?.unit ?? p.baseUnit); setQty(null); } }, [p]);
  if (loading) return <Page><Loading /></Page>;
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
        <Grid columns={{ minWidth: 340, max: 2, repeat: "fit" }} gap={mobile ? 5 : 8}>
          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}><Gallery images={p.images} name={p.name} /></VStack>
          <VStack gap={5}>
            <VStack gap={2}>
              {(p.groupName || p.origin) && <HStack gap={2} vAlign="center"><Icon icon={MapPin} size="sm" color="secondary" /><Text color="secondary">{[p.groupName, p.origin].filter(Boolean).join(" · ")}</Text></HStack>}
              <Heading level={1} type="display-3">{p.name}</Heading>
            </VStack>
            <VStack gap={1}>
              <HStack gap={1} vAlign="end">
                <Text type="display-3" weight="bold" hasTabularNumbers>{money(pricePer)}</Text>
                <Text type="large" color="secondary">/ {unitName(unit)}</Text>
              </HStack>
              {p.inStock
                ? <StatusDot variant="success" label={`Còn hàng${p.availableMilli < 99000 ? ` (còn khoảng ${num(p.availableMilli / 1000)} ${unitName(p.baseUnit)})` : ""}`} />
                : <StatusDot variant="warning" label="Tạm hết hàng" />}
            </VStack>
            <Divider />
            {p.units.length > 1 && (
              <ToggleButtonGroup label="Đơn vị mua" value={unit} onChange={(v) => { if (v) { setUnit(v); setQty(null); } }}>
                {p.units.map((u) => <ToggleButton key={u.unit} value={u.unit} label={unitName(u.unit)}>{unitName(u.unit)}</ToggleButton>)}
              </ToggleButtonGroup>
            )}
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center"><Text type="label" weight="semibold">Số lượng</Text></HStack>
              <ToggleButtonGroup label="Chọn nhanh số lượng" value={String(q)} onChange={(v) => v && setQty(Number(v))}>
                {picks.map((m) => <ToggleButton key={m} value={String(m)} label={pickLabel(m, unit)}>{pickLabel(m, unit)}</ToggleButton>)}
              </ToggleButtonGroup>
              <HStack gap={3} vAlign="center" wrap="wrap">
                <Stepper item={item} onChange={(m) => setQty(Math.max(step, m))} />
                <VStack gap={0}>
                  <Text type="supporting" size="sm" color="secondary">Tạm tính</Text>
                  <Text type="large" weight="bold" hasTabularNumbers>{money(total)}</Text>
                </VStack>
              </HStack>
              {p.sellByWeight && (
                <HStack gap={2} vAlign="start">
                  <Icon icon={Scale} size="sm" color="accent" />
                  <Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế khi đóng gói. Thiếu thì hoàn phần chênh.</Text>
                </HStack>
              )}
            </VStack>
            <HStack gap={3} wrap="wrap">
              <Button label={inCart ? `Thêm nữa vào giỏ · ${money(total)}` : `Thêm vào giỏ · ${money(total)}`} variant="primary" size="lg" isDisabled={soldOut} icon={<Icon icon={ShoppingBasket} />} onClick={() => cartActions.add(p, unit, q)} />
              <Button label="Mua ngay" variant="secondary" size="lg" isDisabled={soldOut} onClick={buyNow} />
            </HStack>
            {inCart && <Text type="supporting" size="sm" color="secondary" role="status">Trong giỏ: {num(inCart.qtyMilli / 1000)} {unitName(inCart.unit)}</Text>}
            <Card variant="muted" padding={4}>
              <VStack gap={3}>
                <HStack gap={3} vAlign="center"><Icon icon={Truck} color="accent" /><Text>Giao theo khung giờ bạn chọn khi thanh toán</Text></HStack>
                <Divider />
                <HStack gap={3} vAlign="center"><Icon icon={Leaf} color="accent" /><Text>Chọn kỹ, đổi trả nếu không hài lòng</Text></HStack>
                {site?.hotline && <><Divider /><HStack gap={3} vAlign="center"><Icon icon={Phone} color="accent" /><Text>Cần tư vấn: {site.hotline}</Text></HStack></>}
              </VStack>
            </Card>
            <CollapsibleGroup type="multiple" defaultValue={["mo-ta", "thong-tin"]}>
              <Divider />
              {p.description && (
                <>
                  <Collapsible value="mo-ta" trigger={<Heading level={4} accessibilityLevel={2}>Mô tả</Heading>}>
                    <Content source={p.description} />
                  </Collapsible>
                  <Divider />
                </>
              )}
              <Collapsible value="thong-tin" trigger={<Heading level={4} accessibilityLevel={2}>Thông tin sản phẩm</Heading>}>
                <MetadataList columns="single" label={{ position: "start", width: 140 }}>
                  {p.groupName && <MetadataListItem label="Nhóm hàng">{p.groupName}</MetadataListItem>}
                  {p.origin && <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>}
                  <MetadataListItem label="Đơn vị bán">{p.units.map((u) => unitName(u.unit)).join(", ") || unitName(p.baseUnit)}</MetadataListItem>
                  <MetadataListItem label="Cách tính giá">{p.sellByWeight ? "Theo cân, chốt theo khối lượng thực tế" : "Theo đơn vị bán"}</MetadataListItem>
                </MetadataList>
              </Collapsible>
              <Divider />
            </CollapsibleGroup>
          </VStack>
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
