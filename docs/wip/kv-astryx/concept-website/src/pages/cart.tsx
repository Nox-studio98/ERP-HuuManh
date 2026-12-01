import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { TextInput } from "@astryxdesign/core/TextInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Trash2, Truck, Scale, RotateCcw, ShoppingBasket, Ticket, Lock } from "lucide-react";
import { ShopFrame, Page, ProductImage, QtyStepper, MoneyRow, Crumbs, SectionHead, ProductCard, useMobile, s } from "../shop/kit";
import { byId, vnd, est, FREE_SHIP, SHIP_FEE, PRODUCTS } from "../shop/data";

export const CART = [
  { id: "tao-envy", q: 1000 }, { id: "cherry-my", q: 500 }, { id: "xoai-hoa-loc", q: 1000 },
];
export const cartSub = () => CART.reduce((a, l) => a + est(byId(l.id), l.q), 0);

export function FreeShipBar({ sub }: { sub: number }) {
  const left = Math.max(0, FREE_SHIP - sub);
  return (
    <Card variant="green" padding={4}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="start"><Icon icon={Truck} color="success" /><Text weight="semibold">{left > 0 ? `Còn ${vnd(left)} nữa để được miễn phí giao` : "Đơn của bạn được miễn phí giao hàng"}</Text></HStack>
        <ProgressBar label="Tiến độ miễn phí giao hàng" isLabelHidden value={Math.min(100, (sub / FREE_SHIP) * 100)} variant="success" />
        <HStack hAlign="between"><Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{vnd(Math.min(sub, FREE_SHIP))}</Text><Text type="supporting" size="sm" color="secondary" hasTabularNumbers>Miễn phí từ {vnd(FREE_SHIP)}</Text></HStack>
      </VStack>
    </Card>
  );
}

function Line({ id, q }: { id: string; q: number }) {
  const p = byId(id);
  const mobile = useMobile();
  return (
    <HStack gap={4} vAlign="start">
      <VStack width={mobile ? 88 : 112}><ProductImage p={p} ratio={1} /></VStack>
      <VStack gap={2} xstyle={s.grow}>
        <HStack hAlign="between" vAlign="start" gap={3}>
          <VStack gap={0.5}>
            <Heading level={4}>{p.name}</Heading>
            <Text type="supporting" size="sm" color="secondary">{p.origin} · <Text type="inherit" hasTabularNumbers>{vnd(p.price)}</Text> / kg</Text>
          </VStack>
          <Button label={`Xoá ${p.name} khỏi giỏ`} variant="ghost" size="sm" isIconOnly icon={<Icon icon={Trash2} />} tooltip="Xoá khỏi giỏ" />
        </HStack>
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <QtyStepper initial={q} size="sm" />
          <Text weight="bold" type="large" hasTabularNumbers>{vnd(est(p, q))}</Text>
        </HStack>
      </VStack>
    </HStack>
  );
}

export function Summary({ cta = "Tiến hành thanh toán", href = "#thanh-toan", compact = false }: { cta?: string; href?: string; compact?: boolean }) {
  const sub = cartSub();
  const ship = sub >= FREE_SHIP ? 0 : SHIP_FEE;
  return (
    <Card padding={5} elevation="low">
      <VStack gap={4}>
        <Heading level={3}>Tóm tắt đơn hàng</Heading>
        {!compact && (
          <HStack gap={2} vAlign="center">
            <VStack xstyle={s.grow}><TextInput label="Mã giảm giá" isLabelHidden placeholder="Nhập mã giảm giá" startIcon={<Icon icon={Ticket} />} value="" onChange={() => {}} /></VStack>
            <Button label="Áp dụng" variant="secondary" xstyle={s.nowrap} />
          </HStack>
        )}
        <VStack gap={2}>
          <MoneyRow label="Tạm tính" value={vnd(sub)} />
          <MoneyRow label="Phí giao hàng" value={ship === 0 ? "Miễn phí" : vnd(ship)} tone={ship === 0 ? "success" : undefined} />
        </VStack>
        <Divider />
        <MoneyRow label="Tổng cộng" value={vnd(sub + ship)} strong />
        <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế. Thiếu bao nhiêu, hoàn chênh bấy nhiêu.</Text></HStack>
        <Button label={`${cta} · ${vnd(sub + ship)}`} variant="primary" size="lg" width="100%" href={href} icon={<Icon icon={Lock} />} />
        <HStack gap={2} vAlign="center"><Icon icon={RotateCcw} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Đổi trả trong 24 giờ nếu trái không như ý.</Text></HStack>
      </VStack>
    </Card>
  );
}

function Cart() {
  const mobile = useMobile();
  const sub = cartSub();
  return (
    <ShopFrame>
      <Page gap={6}>
        <VStack gap={3}>
          <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Giỏ hàng" }]} />
          <HStack hAlign="between" vAlign="end"><Heading level={1}>Giỏ hàng</Heading><Text color="secondary">{CART.length} mặt hàng</Text></HStack>
        </VStack>
        <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols}>
          <VStack gap={5}>
            <FreeShipBar sub={sub} />
            <VStack gap={0}>
              {CART.map((l, i) => (
                <VStack key={l.id} gap={4} paddingBlock={4}>
                  {i > 0 && <Divider />}
                  <Line id={l.id} q={l.q} />
                </VStack>
              ))}
            </VStack>
            <Link href="#danh-muc" isStandalone>Tiếp tục chọn trái cây</Link>
          </VStack>
          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}><Summary /></VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}

function EmptyCart() {
  const mobile = useMobile();
  return (
    <ShopFrame cart={0}>
      <Page gap={8}>
        <EmptyState
          icon={<Icon icon={ShoppingBasket} xstyle={s.bigIcon} color="secondary" />}
          title="Giỏ hàng của bạn đang trống"
          description="Chọn vài loại trái cây tươi hôm nay, chúng tôi cân và giao tận nơi trong ngày."
          headingLevel={1}
          actions={<Button label="Chọn trái cây" variant="primary" href="#danh-muc" />}
        />
        <VStack gap={4}>
          <SectionHead title="Gợi ý cho bạn" sub="Hàng về sáng nay." href="#danh-muc" />
          <Grid columns={{ minWidth: mobile ? 150 : 220, max: 4 }} gap={mobile ? 3 : 5}>{PRODUCTS.slice(0, 4).map((p) => <ProductCard key={p.id} p={p} />)}</Grid>
        </VStack>
      </Page>
    </ShopFrame>
  );
}
export const pages_cart: Record<string, P> = {
  "gio-hang": { title: "Giỏ hàng", group: "Mua sắm", C: Cart },
  "gio-hang-trong": { title: "Giỏ hàng trống", group: "Trạng thái", C: EmptyCart },
};
