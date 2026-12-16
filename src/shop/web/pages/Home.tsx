import { lazy, Suspense } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import {
  ArrowRight, Carrot, Citrus, Leaf, Salad, Sprout, Apple, Truck, Scale, Clock, RotateCcw, Store,
  PackageCheck, Sparkles, CheckCircle2,
} from "lucide-react";
import { api, type Card as ProductData, type Home as HomeData, type HomeBlock } from "../lib/api";
import { fmtDate } from "../lib/format";
import { usePageMeta } from "../lib/router";
import { useSite } from "../lib/site";
import { useAuth } from "../lib/store";
import { Empty, ErrorBox, Img, Page, ProductCard, SectionHead, s, useAsync, useMobile } from "../kit";
import { SkHomePage } from "../kit-skeleton";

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

const I18nLazy = lazy(() => import("../i18n"));
const BannerCarousel = lazy(() => import("./HomeExtras").then((m) => ({ default: m.BannerCarousel })));
const ReorderBlock = lazy(() => import("./HomeExtras").then((m) => ({ default: m.ReorderBlock })));

/** Danh mục đồng bộ xanh-kem (thay 7 màu pastel loang lổ trước đó). */
function Categories({ groups, title }: { groups: Group[]; title?: string }) {
  const mobile = useMobile();
  if (!groups.length) return null;
  return (
    <VStack gap={4}>
      <SectionHead title={title ?? "Chọn theo nhóm hàng"} sub="Phân loại rõ ràng, dễ chọn rau củ tươi mỗi ngày." href="/san-pham" />
      <Grid columns={{ minWidth: mobile ? 148 : 176, max: 6 }} gap={3}>
        {groups.map((g) => (
          <ClickableCard key={g.id} label={g.name} href={`/san-pham?groupId=${g.id}`} padding={3.5} xstyle={s.catCard}>
            <HStack gap={3} vAlign="center">
              <div {...stylex.props(s.catIconBox)}>
                <Icon icon={groupIcon(g.name)} size="sm" color="inherit" />
              </div>
              <Text weight="semibold" maxLines={2}>{g.name}</Text>
            </HStack>
          </ClickableCard>
        ))}
      </Grid>
    </VStack>
  );
}

/** Astryx Side Gallery Hero: 2 cột cân xứng có hình rau củ tươi & thông điệp ngắn gọn, không lặp chữ. */
function SplitHero({ tagline }: { tagline: string }) {
  const mobile = useMobile();
  const lead = tagline && !/rau củ quả tươi/i.test(tagline) ? tagline : "Rau củ quả tươi, chọn kỹ từng ký";
  return (
    <div {...stylex.props(s.heroSplit)}>
      <Grid columns={mobile ? 1 : 2} gap={0} xstyle={mobile ? undefined : s.heroCols}>
        <VStack gap={5} padding={mobile ? 5 : 8} vAlign="center">
          <HStack>
            <span {...stylex.props(s.heroKicker)}>
              <Icon icon={Sparkles} size="xsm" color="inherit" />
              <span>Giao trong ngày tại Hà Nội</span>
            </span>
          </HStack>
          <VStack gap={3}>
            <Heading level={1} type={mobile ? "display-3" : "display-2"} color="inherit" textWrap="balance">
              {lead}
            </Heading>
            <Text type="large" color="inherit" xstyle={s.onAccentSoft} textWrap="pretty">
              Nhập mới từ vườn mỗi sáng sớm, chốt giá theo cân thực tế và giao tận cửa đúng khung giờ bạn chọn.
            </Text>
          </VStack>
          <HStack gap={3} wrap="wrap">
            <Button label="Mua rau củ quả" size="lg" xstyle={s.goldFill} href="/san-pham" endContent={<Icon icon={ArrowRight} color="inherit" />} />
            <Button label="Mua sỉ nhà hàng" size="lg" variant="secondary" xstyle={s.surface} href="/si" />
          </HStack>
          <Grid columns={{ minWidth: 130, max: 3 }} gap={2}>
            {[[Clock, "Về mỗi sáng"], [Scale, "Cân đúng ký"], [Truck, "Chọn giờ giao"]].map(([I, t]: any) => (
              <div key={t} {...stylex.props(s.heroTrustChip)}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={I} size="sm" color="inherit" />
                  <Text type="supporting" size="sm" color="inherit" weight="medium">{t}</Text>
                </HStack>
              </div>
            ))}
          </Grid>
        </VStack>
        <div {...stylex.props(s.heroVisual)}>
          <img src="/hero-produce.svg" alt="Rổ rau củ quả tươi Rau Huy Hùng" {...stylex.props(s.fill)} />
          <div {...stylex.props(s.heroFloatPill)}>
            <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
              <HStack gap={2} vAlign="center">
                <Icon icon={CheckCircle2} size="sm" color="inherit" />
                <Text type="supporting" size="sm" color="inherit" weight="semibold">Kiểm chọn từng mớ trước khi giao</Text>
              </HStack>
              <Badge label="Đổi trả trong ngày" variant="warning" />
            </HStack>
          </div>
        </div>
      </Grid>
    </div>
  );
}

function BannerBlock({ banners, tagline }: { banners: HomeData["banners"]; tagline: string }) {
  return (
    <VStack gap={5}>
      <SplitHero tagline={tagline} />
      {banners.length > 0 && <Suspense fallback={null}><I18nLazy><BannerCarousel banners={banners} /></I18nLazy></Suspense>}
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

const PROMISE_ICONS = [Truck, Scale, Leaf, RotateCcw, PackageCheck];
function Promises({ items }: { items: { title: string; desc: string }[] }) {
  if (!items.length) return null;
  return (
    <Grid columns={{ minWidth: 230, max: 4 }} gap={4}>
      {items.map((x, i) => (
        <Card key={i} padding={4} xstyle={s.catCard}>
          <HStack gap={3} align="start">
            <div {...stylex.props(s.catIconBox)}>
              <Icon icon={PROMISE_ICONS[i % PROMISE_ICONS.length]} size="sm" color="inherit" />
            </div>
            <VStack gap={0.5}>
              <Text weight="semibold">{x.title}</Text>
              <Text type="supporting" size="sm" color="secondary">{x.desc}</Text>
            </VStack>
          </HStack>
        </Card>
      ))}
    </Grid>
  );
}

function Posts({ posts, title }: { posts: HomeData["posts"]; title?: string }) {
  if (!posts.length) return null;
  return (
    <VStack gap={4}>
      <SectionHead title={title ?? "Góc rau củ quả"} sub="Mẹo chọn rau tươi, bảo quản lâu và gợi ý món ngon." />
      <Grid columns={{ minWidth: 260, max: 3 }} gap={5}>
        {posts.map((p) => (
          <ClickableCard key={p.slug} label={p.title} href={`/bai-viet/${encodeURIComponent(p.slug)}`} padding={3}>
            <VStack gap={3}>
              <Img src={p.coverUrl} alt="" ratio={16 / 9} />
              <VStack gap={1}>
                <Heading level={3} maxLines={2}>{p.title}</Heading>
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
  const mobile = useMobile();
  return (
    <div {...stylex.props(s.b2bDarkBand)}>
      <Grid columns={mobile ? 1 : 2} gap={0} xstyle={mobile ? undefined : s.b2bCols} align="center">
        <VStack gap={4} padding={mobile ? 5 : 8}>
          <HStack><Badge variant="warning" label="Kênh sỉ B2B" icon={<Icon icon={Store} size="xsm" />} /></HStack>
          <VStack gap={2}>
            <Heading level={2} type="display-3" color="inherit">Mua sỉ cho nhà hàng, quán ăn, bếp tập thể</Heading>
            <Text color="inherit" xstyle={s.onAccentSoft}>Bảng giá sỉ riêng theo nhóm khách, đặt nhanh hàng chục mặt hàng trong 1 bảng, giao sớm trước giờ mở bếp và xuất hóa đơn rõ ràng.</Text>
          </VStack>
          <HStack gap={3} wrap="wrap">
            <Button label="Xem trang mua sỉ" size="lg" xstyle={s.goldFill} href="/si" endContent={<Icon icon={ArrowRight} color="inherit" />} />
          </HStack>
        </VStack>
        <div {...stylex.props(s.heroVisual)}>
          <img src="/b2b-crate.svg" alt="Khay rau củ sỉ giao nhà hàng Rau Huy Hùng" {...stylex.props(s.fill)} />
        </div>
      </Grid>
    </div>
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
  const { me } = useAuth();
  if (loading) return <SkHomePage />;
  if (error || !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>;
  const blocks = data.blocks ?? legacyBlocks(data);
  const cat = blocks.find((b) => b.key === "categories");
  const groups: Group[] = site?.menu.length ? site.menu.map((m) => ({ id: m.groupId, name: m.label })) : (cat?.data.groups ?? []);
  const hasAnyProducts = blocks.some((b) => (b.key === "featured" || b.key === "deals") && (b.data?.products?.length ?? 0) > 0);
  return (
    <Page gap={10}>
      {blocks.map((b) => {
        switch (b.key) {
          case "banner": return <BannerBlock key={b.key} banners={b.data.banners ?? []} tagline={site?.tagline ?? ""} />;
          case "categories": return <Categories key={b.key} groups={groups} title={b.title} />;
          case "deals": return <Products key={b.key} title={b.title ?? "Giá tốt hôm nay"} products={b.data.products ?? []} more="/san-pham?sort=price_asc" moreLabel={b.data.buttonLabel} />;
          case "featured": return <Products key={b.key} title={b.title ?? "Được yêu thích"} products={b.data.products ?? []} more="/san-pham" sub="Giá theo đơn vị bán, hàng cân chốt theo cân thực tế." />;
          case "reorder": return !me ? null : <Suspense key={b.key} fallback={null}><I18nLazy><ReorderBlock title={b.title} /></I18nLazy></Suspense>;
          case "promises": return <Promises key={b.key} items={b.data.items ?? []} />;
          case "posts": return <Posts key={b.key} posts={b.data.posts ?? []} title={b.title} />;
          default: return null;
        }
      })}
      {!hasAnyProducts && (
        <Card padding={6} xstyle={s.catCard}>
          <Empty
            title="Cửa hàng đang cập nhật thực đơn rau củ hôm nay"
            actions={
              <HStack gap={3} wrap="wrap" hAlign="center">
                <Button label="Xem tất cả sản phẩm" variant="primary" href="/san-pham" />
                <Button label="Đặt sỉ nhà hàng" variant="secondary" href="/si" />
              </HStack>
            }
          >
            Rau củ quả tươi được nhập mới mỗi sáng. Bạn có thể xem danh mục hoặc liên hệ mua sỉ ngay.
          </Empty>
        </Card>
      )}
      <B2bBand />
    </Page>
  );
}
