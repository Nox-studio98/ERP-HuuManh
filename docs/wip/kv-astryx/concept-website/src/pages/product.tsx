import { useState } from "react";
import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Minus, Plus, ShoppingBasket, MapPin, Truck, Scale, RotateCcw, PackageCheck, Clock } from "lucide-react";
import { ShopFrame, Page, fruitIcon, ProductImage, ProductCard, Crumbs, SectionHead, useMobile, s } from "../shop/kit";
import { byId, PRODUCTS, vnd, kg, est } from "../shop/data";

const PICKS = [500, 1000, 2000, 3000];

function Gallery({ id }: { id: string }) {
  const p = byId(id);
  const [sel, setSel] = useState(0);
  return (
    <VStack gap={3}>
      <ProductImage p={p} ratio={1} />
      <Grid columns={4} gap={3}>
        {[0, 1, 2, 3].map((i) => (
          <SelectableCard key={i} label={`Ảnh ${i + 1}`} isSelected={sel === i} onChange={() => setSel(i)} padding={0} variant="muted">
            <AspectRatio ratio={1.4}><Center width="100%" height="100%"><Icon icon={fruitIcon(p)} size="md" color={p.tone} /></Center></AspectRatio>
          </SelectableCard>
        ))}
      </Grid>
    </VStack>
  );
}

function Buy({ id }: { id: string }) {
  const p = byId(id);
  const [q, setQ] = useState(1000);
  const mobile = useMobile();
  return (
    <VStack gap={5}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="center"><Icon icon={MapPin} size="sm" color="secondary" /><Text color="secondary">{p.group} · {p.origin}</Text></HStack>
        <Heading level={1} type="display-3">{p.name}</Heading>
        <Text type="large" color="secondary">{p.taste}.</Text>
      </VStack>
      <VStack gap={1}>
        <HStack gap={1} vAlign="end">
          <Text type="display-3" weight="bold" hasTabularNumbers>{vnd(p.price)}</Text>
          <Text type="large" color="secondary">/ kg</Text>
        </HStack>
        <HStack gap={2} vAlign="center">
          <StatusDot variant="success" label="Còn hàng" />
          <Text type="supporting" size="sm" color="secondary">Còn hàng · Hàng về sáng nay, 30/11</Text>
        </HStack>
      </VStack>
      <Divider />
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center"><Text type="label" weight="semibold">Khối lượng</Text><Text type="supporting" size="sm" color="secondary">Chọn nhanh hoặc điều chỉnh từng 0,5 kg</Text></HStack>
        <ToggleButtonGroup label="Chọn nhanh khối lượng" value={String(q)} onChange={(v) => v && setQ(Number(v))}>
          {PICKS.map((m) => <ToggleButton key={m} value={String(m)} label={kg(m)}>{kg(m)}</ToggleButton>)}
        </ToggleButtonGroup>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <HStack gap={1} vAlign="center">
            <Button label="Giảm khối lượng" variant="secondary" isIconOnly icon={<Icon icon={Minus} />} isDisabled={q <= 500} onClick={() => setQ(Math.max(500, q - 500))} />
            <Text type="large" weight="semibold" hasTabularNumbers justify="center" xstyle={s.qtyWide}>{kg(q)}</Text>
            <Button label="Tăng khối lượng" variant="secondary" isIconOnly icon={<Icon icon={Plus} />} onClick={() => setQ(q + 500)} />
          </HStack>
          <VStack gap={0}>
            <Text type="supporting" size="sm" color="secondary">Tạm tính cho {kg(q)}</Text>
            <Text type="large" weight="bold" hasTabularNumbers>{vnd(est(p, q))}</Text>
          </VStack>
        </HStack>
        <HStack gap={2} vAlign="start">
          <Icon icon={Scale} size="sm" color="accent" />
          <Text type="supporting" size="sm" color="secondary">Giá tạm tính. Chúng tôi cân thực tế khi đóng gói và chốt theo cân. Thiếu thì hoàn phần chênh.</Text>
        </HStack>
      </VStack>
      <VStack gap={3}>
        <HStack gap={3} wrap="wrap">
          <Button label={`Thêm vào giỏ · ${vnd(est(p, q))}`} variant="primary" size="lg" icon={<Icon icon={ShoppingBasket} />} href="#gio-hang" />
          <Button label="Mua ngay" variant="secondary" size="lg" href="#thanh-toan" />
        </HStack>
      </VStack>
      <Card variant="muted" padding={4}>
        <VStack gap={3}>
          <HStack gap={3} vAlign="center"><Icon icon={Truck} color="accent" /><VStack gap={0}><Text weight="semibold">Giao trong ngày tại Hà Nội</Text><Text type="supporting" size="sm" color="secondary">Chọn ngày và khung giờ khi thanh toán. Khung gần nhất hôm nay: 14:00 – 16:00.</Text></VStack></HStack>
          <Divider />
          <HStack gap={3} vAlign="center"><Icon icon={RotateCcw} color="accent" /><VStack gap={0}><Text weight="semibold">Đổi trả trong 24 giờ</Text><Text type="supporting" size="sm" color="secondary">Trái không như ý, báo chúng tôi trong 24 giờ để được đổi hoặc hoàn tiền.</Text></VStack></HStack>
          <Divider />
          <HStack gap={3} vAlign="center"><Icon icon={PackageCheck} color="accent" /><VStack gap={0}><Text weight="semibold">Đóng gói cẩn thận</Text><Text type="supporting" size="sm" color="secondary">Lót xốp, chia túi riêng từng loại để trái giữ nguyên dáng.</Text></VStack></HStack>
        </VStack>
      </Card>
      <CollapsibleGroup type="multiple" defaultValue={["mo-ta", "thong-tin"]}>
        <Divider />
        <Collapsible value="mo-ta" trigger={<Heading level={4} accessibilityLevel={2}>Mô tả</Heading>}>
          <Text color="secondary">{p.name} {p.origin === "Việt Nam" ? "trồng trong nước" : `nhập từ ${p.origin}`}, vị {p.taste.toLowerCase()}. Chọn trái theo lô trong ngày, kiểm tra từng trái trước khi cân. Nội dung mô tả mẫu, sẽ thay bằng nội dung thật từ ERP.</Text>
        </Collapsible>
        <Divider />
        <Collapsible value="thong-tin" trigger={<Heading level={4} accessibilityLevel={2}>Thông tin sản phẩm</Heading>}>
          <MetadataList columns="single" label={{ position: "start", width: 140 }}>
            <MetadataListItem label="Nhóm hàng">{p.group}</MetadataListItem>
            <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>
            <MetadataListItem label="Ngày hàng về">{p.arrived}/2026</MetadataListItem>
            <MetadataListItem label="Đơn vị bán">Kilogram (kg)</MetadataListItem>
            <MetadataListItem label="Cách tính giá">Theo cân, chốt theo khối lượng thực tế</MetadataListItem>
          </MetadataList>
        </Collapsible>
        <Divider />
        <Collapsible value="bao-quan" defaultIsOpen={false} trigger={<Heading level={4} accessibilityLevel={2}>Bảo quản</Heading>}>
          <Text color="secondary">Để nơi thoáng mát hoặc ngăn mát tuỳ độ chín. Rửa ngay trước khi ăn. Nội dung mẫu.</Text>
        </Collapsible>
        <Divider />
      </CollapsibleGroup>
    </VStack>
  );
}

function Product({ id = "tao-envy" }: { id?: string }) {
  const p = byId(id);
  const mobile = useMobile();
  return (
    <ShopFrame active="trai-cay">
      <Page gap={8}>
        <VStack gap={5}>
          <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Trái cây", href: "#danh-muc" }, { label: p.group }, { label: p.name }]} />
          <Grid columns={{ minWidth: 340, max: 2, repeat: "fit" }} gap={mobile ? 5 : 8}>
            <VStack gap={0} xstyle={mobile ? undefined : s.sticky}><Gallery id={id} /></VStack>
            <Buy id={id} />
          </Grid>
        </VStack>
        <VStack gap={4}>
          <SectionHead title="Có thể bạn cũng thích" href="#danh-muc" />
          <Grid columns={{ minWidth: mobile ? 150 : 230, max: 4 }} gap={mobile ? 3 : 5}>
            {PRODUCTS.filter((x) => x.id !== id).slice(0, 4).map((x) => <ProductCard key={x.id} p={x} />)}
          </Grid>
        </VStack>
      </Page>
    </ShopFrame>
  );
}
export const pages_product: Record<string, P> = { "san-pham": { title: "Chi tiết sản phẩm", group: "Mua sắm", C: () => <Product /> } };
