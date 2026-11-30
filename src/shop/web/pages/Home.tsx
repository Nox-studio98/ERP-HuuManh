import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Item } from "@astryxdesign/core/Item";
import { Carousel } from "@astryxdesign/core/Carousel";
import { ArrowRight, Carrot, Citrus, Leaf, Salad, Sprout, Apple, Truck, Scale, Clock, RotateCcw, Store, Plus, PackageCheck } from "lucide-react";
import { api, type Card as ProductData, type Home as HomeData, type HomeBlock, type OrderView } from "../lib/api";
import { fmtDate, money, num, unitName } from "../lib/format";
import { usePageMeta } from "../lib/router";
import { reorder } from "../lib/reorder";
import { useSite } from "../lib/site";
import { announce, cartActions, useAuth } from "../lib/store";
import { ErrorBox, Img, Loading, Page, ProductCard, SectionHead, s, useAsync, useMobile } from "../kit";

type Group = { id: number; name: string };

/** Biểu tượng theo tên nhóm hàng (nhóm thật lấy từ ERP, không ghi cứng danh mục). */
function groupIcon(name: string) {
  const n = name.toLowerCase();
  if (/củ|khoai|cà rốt/.test(n)) return Carrot;
  if (/gia vị|hành|húng|mầm/.test(n)) return Sprout;
  if (/quả|bí|cà|ớt|dưa|đậu/.test(n)) return Salad;
  if (/nấm/.test(n)) return Leaf;
  if (/trái cây|cam|táo|nho/.test(n)) return n.includes("cam") ? Citrus : Apple;
  return Leaf;
}
const TONES = ["green", "orange", "teal", "yellow", "purple", "red", "pink"] as const;

function Categories({ groups, title }: { groups: Group[]; title?: string }) {
  if (!groups.length) return null;
  return (
    <VStack gap={4}>
      <SectionHead title={title ?? "Chọn theo nhóm"} href="/san-pham" />
      <Grid columns={{ minWidth: 160, max: 6 }} gap={3}>
        {groups.map((g, i) => (
          <ClickableCard key={g.id} label={g.name} href={`/san-pham?groupId=${g.id}`} variant={TONES[i % TONES.length]} padding={4}>
            <HStack gap={3} vAlign="center">
              <Icon icon={groupIcon(g.name)} color="secondary" xstyle={s.midIcon} />
              <Text weight="semibold">{g.name}</Text>
            </HStack>
          </ClickableCard>
        ))}
      </Grid>
    </VStack>
  );
}

function DefaultHero({ tagline }: { tagline: string }) {
  return (
    <Card padding={6} xstyle={s.hero}>
      <VStack gap={5}>
        <HStack><Badge variant="warning" label="Giao trong ngày tại Hà Nội" icon={<Icon icon={Truck} size="xsm" />} /></HStack>
        <VStack gap={3}>
          <Heading level={1} type="display-2" color="inherit" textWrap="balance">{tagline || "Rau củ quả tươi"}, chọn kỹ từng ký</Heading>
          <Text type="large" color="inherit" xstyle={s.onAccentSoft} textWrap="pretty">Rau về mỗi sáng, cân đúng theo yêu cầu, giao đúng khung giờ bạn chọn.</Text>
        </VStack>
        <HStack gap={3} wrap="wrap">
          <Button label="Mua rau củ quả" size="lg" xstyle={s.goldFill} href="/san-pham" endContent={<Icon icon={ArrowRight} color="inherit" />} />
          <Button label="Mua sỉ cho nhà hàng" size="lg" variant="secondary" xstyle={s.surface} href="/si" />
        </HStack>
        <Grid columns={{ minWidth: 150, max: 3 }} gap={4}>
          {[[Clock, "Rau về mỗi sáng"], [Scale, "Cân đúng ký"], [Truck, "Chọn khung giờ giao"]].map(([I, t]: any) => (
            <HStack key={t} gap={2} vAlign="center"><Icon icon={I} size="sm" color="inherit" /><Text type="supporting" size="sm" color="inherit">{t}</Text></HStack>
          ))}
        </Grid>
      </VStack>
    </Card>
  );
}

function BannerSlide({ b, first }: { b: HomeData["banners"][number]; first: boolean }) {
  const mobile = useMobile();
  return (
    <ClickableCard label={b.title} href={b.linkUrl ?? undefined} padding={0} xstyle={s.slide}>
      <VStack gap={0}>
        {b.imageUrl ? <Img src={b.imageUrl} alt="" ratio={mobile ? 16 / 9 : 3} eager={first} /> : null}
        <VStack gap={2} padding={5}><Heading level={2}>{b.title}</Heading>{b.linkUrl && <Text color="accent" weight="semibold">Mua ngay</Text>}</VStack>
      </VStack>
    </ClickableCard>
  );
}

function BannerBlock({ banners, tagline }: { banners: HomeData["banners"]; tagline: string }) {
  return (
    <VStack gap={4}>
      <DefaultHero tagline={tagline} />
      {banners.length > 0 && (
        <Carousel aria-label="Ưu đãi nổi bật" gap={4} hasSnap>
          {banners.map((b, k) => <BannerSlide key={b.id} b={b} first={k === 0} />)}
        </Carousel>
      )}
    </VStack>
  );
}

function Products({ title, products, more, moreLabel, sub }: { title: string; products: ProductData[]; more: string; moreLabel?: string; sub?: string }) {
  const mobile = useMobile();
  if (!products.length) return null;
  return (
    <VStack gap={4}>
      <SectionHead title={title} sub={sub} href={more} action={moreLabel || "Xem tất cả"} />
      <Grid columns={{ minWidth: mobile ? 150 : 240, max: 4 }} gap={mobile ? 3 : 5}>
        {products.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}
      </Grid>
    </VStack>
  );
}

/** "Mua lại nhanh": chỉ cho khách đã đăng nhập, lấy từ đơn gần nhất qua API /me/orders có sẵn. */
function ReorderBlock({ title }: { title?: string }) {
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
      <Card padding={0}>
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

const PROMISE_ICONS = [Truck, Scale, Leaf, RotateCcw, PackageCheck];
function Promises({ items }: { items: { title: string; desc: string }[] }) {
  if (!items.length) return null;
  return (
    <Grid columns={{ minWidth: 240, max: 4 }} gap={5}>
      {items.map((x, i) => (
        <HStack key={i} gap={3} align="start">
          <Card variant="green" padding={2}><Icon icon={PROMISE_ICONS[i % PROMISE_ICONS.length]} color="success" /></Card>
          <VStack gap={0.5}>
            <Text weight="semibold">{x.title}</Text>
            <Text type="supporting" size="sm" color="secondary">{x.desc}</Text>
          </VStack>
        </HStack>
      ))}
    </Grid>
  );
}

function Posts({ posts, title }: { posts: HomeData["posts"]; title?: string }) {
  if (!posts.length) return null;
  return (
    <VStack gap={4}>
      <SectionHead title={title ?? "Góc rau củ quả"} sub="Mẹo chọn, bảo quản và chế biến." />
      <Grid columns={{ minWidth: 260, max: 3 }} gap={5}>
        {posts.map((p) => (
          <ClickableCard key={p.slug} label={p.title} href={`/bai-viet/${encodeURIComponent(p.slug)}`} padding={3}>
            <VStack gap={3}>
              <Img src={p.coverUrl} alt="" ratio={16 / 9} />
              <VStack gap={1}>
                <Heading level={3}>{p.title}</Heading>
                {p.excerpt && <Text type="supporting" size="sm" color="secondary" maxLines={3}>{p.excerpt}</Text>}
                {p.publishedAt && <Text type="supporting" size="xsm" color="secondary">{fmtDate(p.publishedAt)}</Text>}
              </VStack>
            </VStack>
          </ClickableCard>
        ))}
      </Grid>
    </VStack>
  );
}

function B2bBand() {
  return (
    <Card variant="green" padding={6}>
      <Grid columns={{ minWidth: 320, max: 2 }} gap={6} align="center">
        <VStack gap={2}>
          <Heading level={2}>Mua sỉ cho nhà hàng, quán, cửa hàng</Heading>
          <Text color="secondary">Bảng giá sỉ, đặt nhanh theo bảng, công nợ cho khách được duyệt.</Text>
        </VStack>
        <HStack gap={3} hAlign="end" wrap="wrap"><Button label="Xem trang mua sỉ" variant="primary" size="lg" href="/si" icon={<Icon icon={Store} />} /></HStack>
      </Grid>
    </Card>
  );
}

/** Khối cũ (API chưa có `blocks`): giữ thứ tự mặc định. */
const legacyBlocks = (d: HomeData): HomeBlock[] => [
  { key: "banner", data: { banners: d.banners } },
  { key: "categories", data: { groups: d.groups } },
  { key: "featured", data: { products: d.featured } },
  { key: "posts", data: { posts: d.posts } },
];

export function Home() {
  usePageMeta("Rau củ quả tươi giao tận nhà", "Rau củ quả tươi về mỗi sáng, cân đúng ký, giao đúng khung giờ tại TP. Hà Nội.");
  const { data, error, loading, reload } = useAsync(() => api<HomeData>("/home"), []);
  const site = useSite();
  if (loading) return <Page><Loading /></Page>;
  if (error || !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>;
  const blocks = data.blocks ?? legacyBlocks(data);
  const cat = blocks.find((b) => b.key === "categories");
  const groups: Group[] = site?.menu.length ? site.menu.map((m) => ({ id: m.groupId, name: m.label })) : (cat?.data.groups ?? []);
  return (
    <Page gap={10}>
      {blocks.map((b) => {
        switch (b.key) {
          case "banner": return <BannerBlock key={b.key} banners={b.data.banners ?? []} tagline={site?.tagline ?? ""} />;
          case "categories": return <Categories key={b.key} groups={groups} title={b.title} />;
          case "deals": return <Products key={b.key} title={b.title ?? "Giá tốt hôm nay"} products={b.data.products ?? []} more="/san-pham?sort=price_asc" moreLabel={b.data.buttonLabel} />;
          case "featured": return <Products key={b.key} title={b.title ?? "Được yêu thích"} products={b.data.products ?? []} more="/san-pham" sub="Giá theo đơn vị bán, hàng cân chốt theo cân thực tế." />;
          case "reorder": return <ReorderBlock key={b.key} title={b.title} />;
          case "promises": return <Promises key={b.key} items={b.data.items ?? []} />;
          case "posts": return <Posts key={b.key} posts={b.data.posts ?? []} title={b.title} />;
          default: return null;
        }
      })}
      <B2bBand />
      {blocks.every((b) => b.key !== "featured" && b.key !== "deals") && <Text color="secondary">Sản phẩm đang được cập nhật.</Text>}
    </Page>
  );
}
