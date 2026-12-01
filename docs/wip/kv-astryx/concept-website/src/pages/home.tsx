import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Section } from "@astryxdesign/core/Section";
import { Item } from "@astryxdesign/core/Item";
import { Center } from "@astryxdesign/core/Center";
import { ArrowRight, Apple, Citrus, Grape, Leaf, Truck, Clock, Scale, MessageSquareQuote, Store, ClipboardList, PackageCheck, ChefHat } from "lucide-react";
import { useMobile, ShopFrame, Page, ProductCard, ProductImage, PromiseStrip, SectionHead, s } from "../shop/kit";
import { PRODUCTS, byId, vnd } from "../shop/data";

function Hero() {
  const mobile = useMobile();
  const tiles = ["cherry-my", "tao-envy", "cam-my", "xoai-hoa-loc"].slice(0, mobile ? 2 : 4).map(byId);
  return (
    <Card padding={6} xstyle={s.hero}>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={8} align="center">
        <VStack gap={5}>
          <HStack><Badge variant="warning" label="Giao trong ngày tại Hà Nội" icon={<Icon icon={Truck} size="xsm" />} /></HStack>
          <VStack gap={3}>
            <Heading level={1} type="display-2" color="inherit" textWrap="balance">Trái cây tươi, chọn kỹ từng ký</Heading>
            <Text type="large" color="inherit" xstyle={s.onAccentSoft} textWrap="pretty">Nhập mới mỗi sáng, cân đúng theo yêu cầu, giao đúng khung giờ bạn chọn.</Text>
          </VStack>
          <HStack gap={3} wrap="wrap">
            <Button label="Mua trái cây" size="lg" xstyle={s.goldFill} href="#danh-muc" endContent={<Icon icon={ArrowRight} color="inherit" />} />
            <Button label="Mua sỉ cho nhà hàng" size="lg" variant="secondary" xstyle={s.surface} href="#mua-si" />
          </HStack>
          <Grid columns={{ minWidth: 150, max: 3 }} gap={4}>
            {[[Clock, "Hàng về mỗi sáng"], [Scale, "Cân đúng ký"], [Truck, "Chọn khung giờ giao"]].map(([I, t]: any) => (
              <HStack key={t} gap={2} vAlign="center"><Icon icon={I} size="sm" color="inherit" /><Text type="supporting" size="sm" color="inherit">{t}</Text></HStack>
            ))}
          </Grid>
        </VStack>
        <Grid columns={2} gap={3}>
          {tiles.map((p) => (
            <VStack key={p.id} gap={2}>
              <ProductImage p={p} ratio={3 / 2} />
              <VStack gap={0}>
                <Text weight="semibold" color="inherit" maxLines={1}>{p.name}</Text>
                <Text type="supporting" size="sm" color="inherit" xstyle={s.onAccentSoft} hasTabularNumbers>{vnd(p.price)} / kg</Text>
              </VStack>
            </VStack>
          ))}
        </Grid>
      </Grid>
    </Card>
  );
}

const CATS = [
  { n: "Táo & lê", i: Apple, t: "red" as const }, { n: "Cam & quýt", i: Citrus, t: "orange" as const },
  { n: "Nhiệt đới", i: Leaf, t: "green" as const }, { n: "Nho & cherry", i: Grape, t: "purple" as const },
];

function Categories() {
  return (
    <VStack gap={4}>
      <SectionHead title="Chọn theo nhóm" href="#danh-muc" />
      <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
        {CATS.map((c) => (
          <ClickableCard key={c.n} label={c.n} href="#danh-muc" variant={c.t} padding={4}>
            <HStack gap={3} vAlign="center">
              <Icon icon={c.i} color="secondary" xstyle={s.midIcon} />
              <VStack gap={0}>
                <Text weight="semibold">{c.n}</Text>
                <Text type="supporting" size="sm" color="secondary">{PRODUCTS.filter((p) => p.group === c.n).length} loại hôm nay</Text>
              </VStack>
            </HStack>
          </ClickableCard>
        ))}
      </Grid>
    </VStack>
  );
}

function HowItWorks() {
  const steps = [
    { i: Scale, t: "Chọn khối lượng", d: "500 g, 1 kg, 2 kg hay số lẻ tuỳ ý. Giá tạm tính hiện ngay." },
    { i: Clock, t: "Chọn khung giờ giao", d: "Xem các khung giờ còn chỗ cho quận của bạn." },
    { i: PackageCheck, t: "Cân thực tế, đóng gói", d: "Chúng tôi cân lại, chênh thì báo bạn xác nhận." },
    { i: Truck, t: "Giao tận nơi", d: "Theo dõi đơn đến khi trái cây tới tay bạn." },
  ];
  return (
    <VStack gap={4}>
      <SectionHead title="Đặt hàng thế nào" sub="Bốn bước, không có bước nào bạn phải đoán." />
      <Grid columns={{ minWidth: 240, max: 4 }} gap={4}>
        {steps.map((x, k) => (
          <Card key={x.t} padding={5}>
            <VStack gap={3}>
              <HStack gap={3} vAlign="center">
                <Text type="large" weight="bold" color="accent" hasTabularNumbers>0{k + 1}</Text>
                <Icon icon={x.i} color="secondary" />
              </HStack>
              <VStack gap={1}><Text weight="semibold">{x.t}</Text><Text type="supporting" size="sm" color="secondary">{x.d}</Text></VStack>
            </VStack>
          </Card>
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
          <Text color="secondary">Bảng giá sỉ, đặt nhanh theo bảng, công nợ linh hoạt. Hàng cân đúng ký như đơn lẻ.</Text>
        </VStack>
        <HStack gap={3} hAlign="end" wrap="wrap"><Button label="Xem trang mua sỉ" variant="primary" size="lg" href="#mua-si" icon={<Icon icon={Store} />} /></HStack>
      </Grid>
    </Card>
  );
}

function Reviews() {
  return (
    <Card variant="transparent" padding={6} xstyle={s.dashed}>
      <Center>
        <VStack gap={2} hAlign="center" align="center">
          <Icon icon={MessageSquareQuote} color="secondary" xstyle={s.midIcon} />
          <Heading level={3}>Khách hàng nói gì về chúng tôi</Heading>
          <Text type="supporting" size="sm" color="secondary" justify="center" textWrap="balance">Khối giữ chỗ cho đánh giá thật của khách. Chờ dữ liệu thật, chưa hiển thị nội dung nào.</Text>
        </VStack>
      </Center>
    </Card>
  );
}

function Corner() {
  const posts = [
    { t: "Cách chọn táo giòn, ngọt", d: "Nhìn vỏ, ước lượng độ nặng, ngửi cuống.", tone: "red" as const, id: "tao-envy" },
    { t: "Bảo quản cherry được lâu hơn", d: "Để ngăn mát, rửa ngay trước khi ăn.", tone: "pink" as const, id: "cherry-my" },
    { t: "Xoài cát Hoà Lộc chín đúng độ", d: "Dấu hiệu nhận biết trái sẵn sàng để ăn.", tone: "yellow" as const, id: "xoai-hoa-loc" },
  ];
  return (
    <VStack gap={4}>
      <SectionHead title="Góc trái cây" sub="Bài viết mẫu: mẹo chọn, bảo quản và thưởng thức." href="#bai-viet" action="Đọc thêm" />
      <Grid columns={{ minWidth: 260, max: 3 }} gap={5}>
        {posts.map((x) => (
          <ClickableCard key={x.t} label={x.t} href="#bai-viet" padding={3}>
            <VStack gap={3}>
              <ProductImage p={byId(x.id)} ratio={16 / 9} />
              <VStack gap={1}><Heading level={3}>{x.t}</Heading><Text type="supporting" size="sm" color="secondary">{x.d}</Text></VStack>
            </VStack>
          </ClickableCard>
        ))}
      </Grid>
    </VStack>
  );
}

export function HomePage() {
  const mobile = useMobile();
  return (
    <ShopFrame active="">
      <Page gap={10}>
        <Hero />
        <PromiseStrip />
        <VStack gap={4}>
          <SectionHead title="Hàng mới về hôm nay" sub="Nhập sáng 30/11. Giá theo kg, chốt theo cân thực tế." href="#danh-muc" />
          <Grid columns={{ minWidth: mobile ? 150 : 240, max: 4 }} gap={mobile ? 3 : 5}>
            {PRODUCTS.slice(0, 8).map((p) => <ProductCard key={p.id} p={p} />)}
          </Grid>
        </VStack>
        <Categories />
        <HowItWorks />
        <B2bBand />
        <Reviews />
        <Corner />
      </Page>
    </ShopFrame>
  );
}
export const pages_home: Record<string, P> = { "trang-chu": { title: "Trang chủ", group: "Mua sắm", C: HomePage } };
