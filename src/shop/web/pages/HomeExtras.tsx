import { useEffect, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Item } from "@astryxdesign/core/Item";
import { Carousel } from "@astryxdesign/core/Carousel";
import { Plus, RotateCcw, ArrowRight } from "lucide-react";
import { api, type Card as ProductData, type Home as HomeData, type OrderView } from "../lib/api";
import { fmtDate, money, num, unitName } from "../lib/format";
import { reorder } from "../lib/reorder";
import { announce, cartActions, useAuth } from "../lib/store";
import { Img, SectionHead, s, useMobile } from "../kit";

function BannerSlide({ b, first, wide = false }: { b: HomeData["banners"][number]; first: boolean; wide?: boolean }) {
  const mobile = useMobile();
  return (
    <ClickableCard label={b.title} href={b.linkUrl ?? undefined} padding={0} xstyle={wide ? s.slideWide : s.slide}>
      <VStack gap={0}>
        {b.imageUrl ? <Img src={b.imageUrl} alt="" ratio={mobile ? 16 / 9 : wide ? 3.5 : 2.6} eager={first} /> : null}
        <HStack gap={3} padding={4} hAlign="between" vAlign="center" wrap="wrap">
          <Heading level={3}>{b.title}</Heading>
          {b.linkUrl && (
            <HStack gap={1} vAlign="center">
              <Text color="accent" weight="semibold">Mua ngay</Text>
              <Icon icon={ArrowRight} size="sm" color="accent" />
            </HStack>
          )}
        </HStack>
      </VStack>
    </ClickableCard>
  );
}

export function BannerCarousel({ banners }: { banners: HomeData["banners"] }) {
  if (banners.length === 1) return <BannerSlide b={banners[0]} first wide />;
  return (
    <Carousel aria-label="Ưu đãi nổi bật" gap={4} hasSnap>
      {banners.map((b, k) => <BannerSlide key={b.id} b={b} first={k === 0} />)}
    </Carousel>
  );
}

/** "Mua lại nhanh": chỉ cho khách đã đăng nhập, lấy từ đơn gần nhất qua API /me/orders có sẵn. */
export function ReorderBlock({ title }: { title?: string }) {
  const { me } = useAuth();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  useEffect(() => {
    if (!me) { setOrder(null); return; }
    let live = true;
    api<OrderView[]>("/me/orders").then((r) => live && setOrder(r.find((o) => o.lines.length > 0) ?? null), () => {});
    return () => { live = false; };
  }, [me]);
  if (!me || !order) return null;
  const add = async (productId: number) => {
    setBusy(productId);
    try {
      const r = await api<{ items: { productId: number; slug: string }[] }>(`/me/orders/${encodeURIComponent(order.code)}/reorder`, { body: {} });
      const slug = r.items.find((x) => x.productId === productId)?.slug;
      const card = slug ? await api<ProductData>(`/products/${encodeURIComponent(slug)}`) : null;
      if (card && card.inStock) cartActions.add(card, order.lines.find((l) => l.productId === productId)?.unit);
      else announce("Sản phẩm này hiện không còn bán hoặc đã hết hàng");
    } catch { announce("Chưa thêm được sản phẩm, vui lòng thử lại"); } finally { setBusy(null); }
  };
  return (
    <VStack gap={4}>
      <SectionHead title={title ?? "Mua lại nhanh"} sub={`Theo đơn gần nhất của bạn, ${fmtDate(order.createdAt)}`} />
      <Card padding={0} xstyle={s.catCard}>
        <VStack gap={0}>
          {order.lines.slice(0, 4).map((l) => (
            <Item
              key={l.productId}
              label={l.name}
              description={`${num(l.orderedQty || l.qty)} ${unitName(l.unit)} · ${money(l.lineTotal)}`}
              endContent={<Button label={`Thêm lại ${l.name}`} isIconOnly size="sm" icon={<Icon icon={Plus} />} isLoading={busy === l.productId} onClick={() => add(l.productId)} />}
            />
          ))}
        </VStack>
      </Card>
      <HStack>
        <Button label="Thêm cả đơn gần nhất vào giỏ" variant="secondary" icon={<Icon icon={RotateCcw} />} onClick={async () => { try { const n = await reorder(order.code); announce(n ? "Đã thêm các mặt hàng vào giỏ" : "Các sản phẩm trong đơn này hiện không còn bán"); } catch { announce("Chưa thêm được vào giỏ, vui lòng thử lại"); } }} />
      </HStack>
    </VStack>
  );
}
