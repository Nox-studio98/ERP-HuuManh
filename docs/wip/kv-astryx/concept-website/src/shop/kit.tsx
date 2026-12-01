// Bộ khung và thành phần dùng chung cho website Rau Huy Hùng (concept). Chỉ dùng component Astryx.
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { AppShell } from "@astryxdesign/core/AppShell";
import { TopNav, TopNavHeading, TopNavItem } from "@astryxdesign/core/TopNav";
import { SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Layout, LayoutContent, VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { Section } from "@astryxdesign/core/Section";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Token } from "@astryxdesign/core/Token";
import {
  Apple, Cherry, Citrus, Grape, Banana, Search, ShoppingBasket, UserRound, MapPin, Clock, Scale, RotateCcw,
  PackageCheck, Truck, Phone, Mail, Menu, BadgeCheck, Leaf, QrCode, Banknote, Home as HomeIcon, Flame, Store, Newspaper, Info,
} from "lucide-react";
import { s } from "./styles";
import { BRAND, LEGAL, MST, vnd, type Product } from "./data";

export { s };
export const useMobile = () => useMediaQuery("(max-width: 767px)");
export const fruitIcon = (p: Product) => ({ "tao-envy": Apple, "cherry-my": Cherry, "cam-my": Citrus, "xoai-hoa-loc": Banana, "sau-rieng-ri6": Leaf, "mang-cut": Grape, "nho-xanh-uc": Grape, "le-han-quoc": Apple }[p.id] ?? Apple);

/* ---------- Ảnh sản phẩm: khung giữ chỗ đồng nhất, ghi rõ "ảnh minh hoạ" ---------- */
export function ProductImage({ p, ratio = 1 }: { p: Product; ratio?: number }) {
  return (
    <Card variant="muted" padding={0}>
      <AspectRatio ratio={ratio}>
        <Center width="100%" height="100%">
          <VStack gap={2} hAlign="center" align="center">
            <Icon icon={fruitIcon(p)} color={p.tone} xstyle={s.bigIcon} />
            <Text type="supporting" size="2xs" color="secondary">Ảnh minh hoạ</Text>
          </VStack>
        </Center>
      </AspectRatio>
    </Card>
  );
}

/* ---------- Thẻ sản phẩm ---------- */
export function ProductCard({ p, href = "#san-pham" }: { p: Product; href?: string }) {
  const compact = useMobile();
  const arrival = p.arrived === "30/11" ? (compact ? "Về sáng nay" : "Hàng về sáng nay") : (compact ? `Về ${p.arrived}` : `Hàng về ${p.arrived}`);
  const low = p.stock === "low";
  return (
    <ClickableCard label={`${p.name}, ${vnd(p.price)} một ký`} href={href} padding={compact ? 2 : 3}>
      <VStack gap={compact ? 2 : 3}>
        <ProductImage p={p} ratio={compact ? 1 : 5 / 4} />
        <VStack gap={1}>
          <HStack gap={1} vAlign="center">
            <Icon icon={MapPin} size="xsm" color="secondary" />
            <Text type="supporting" size="xsm" color="secondary" maxLines={1}>{p.origin}</Text>
          </HStack>
          <Heading level={3} maxLines={1}>{p.name}</Heading>
          <Text type="supporting" size="sm" color="secondary" maxLines={1}>{p.taste}</Text>
        </VStack>
        <HStack gap={2} vAlign="center" hAlign="between">
          {compact && low ? (
            <HStack gap={1} vAlign="center"><Icon icon={Flame} size="xsm" color="warning" /><Text type="supporting" size="xsm" weight="semibold">Sắp hết</Text></HStack>
          ) : (
            <HStack gap={1} vAlign="center">
              <Icon icon={Clock} size="xsm" color="success" />
              <Text type="supporting" size="xsm" color="secondary">{arrival}</Text>
            </HStack>
          )}
          {!compact && low && <HStack gap={1} vAlign="center"><Icon icon={Flame} size="xsm" color="warning" /><Text type="supporting" size="xsm" weight="semibold">Sắp hết</Text></HStack>}
        </HStack>
        {compact ? (
          <VStack gap={2}>
            <HStack gap={1} vAlign="end"><Text weight="bold" hasTabularNumbers>{vnd(p.price)}</Text><Text type="supporting" size="xsm" color="secondary">/ kg</Text></HStack>
            <Button label={`Thêm 1 kg ${p.name} vào giỏ`} variant="primary" size="sm" width="100%" icon={<Icon icon={ShoppingBasket} />}>Thêm 1 kg</Button>
          </VStack>
        ) : (
          <HStack hAlign="between" vAlign="center" gap={2}>
            <HStack gap={1} vAlign="end">
              <Text type="large" weight="bold" hasTabularNumbers>{vnd(p.price)}</Text>
              <Text type="supporting" size="sm" color="secondary">/ kg</Text>
            </HStack>
            <Button label={`Thêm 1 kg ${p.name} vào giỏ`} isIconOnly variant="primary" size="sm" icon={<Icon icon={ShoppingBasket} />} tooltip="Thêm 1 kg vào giỏ" />
          </HStack>
        )}
      </VStack>
    </ClickableCard>
  );
}

/* ---------- Dải cam kết ---------- */
export const PROMISES = [
  { icon: Scale, title: "Cân đúng ký", text: "Thiếu bao nhiêu, hoàn chênh bấy nhiêu." },
  { icon: RotateCcw, title: "Đổi trả trong 24 giờ", text: "Trái không như ý, chúng tôi đổi hoặc hoàn tiền." },
  { icon: PackageCheck, title: "Đóng gói cẩn thận", text: "Lót xốp, chia túi theo từng loại trái." },
  { icon: Truck, title: "Giao đúng khung giờ", text: "Bạn chọn giờ nhận, chúng tôi giao đúng giờ." },
];
export function PromiseStrip({ compact = false }: { compact?: boolean }) {
  return (
    <Grid columns={{ minWidth: compact ? 270 : 240, max: 4 }} gap={5}>
      {PROMISES.map((x) => (
        <HStack key={x.title} gap={3} align="start">
          <Card variant="green" padding={2}><Icon icon={x.icon} color="success" /></Card>
          <VStack gap={0.5}>
            <Text weight="semibold">{x.title}</Text>
            <Text type="supporting" size="sm" color="secondary">{x.text}</Text>
          </VStack>
        </HStack>
      ))}
    </Grid>
  );
}

export function SectionHead({ title, sub, href, action = "Xem tất cả" }: { title: string; sub?: string; href?: string; action?: string }) {
  return (
    <HStack hAlign="between" vAlign="end" gap={4}>
      <VStack gap={1}>
        <Heading level={2}>{title}</Heading>
        {sub && <Text color="secondary">{sub}</Text>}
      </VStack>
      {href && <Link href={href} isStandalone xstyle={s.nowrap}>{action}</Link>}
    </HStack>
  );
}

/* ---------- Khung trang: thanh thông báo, thanh điều hướng, chân trang ---------- */
export type NavKey = "trai-cay" | "mua-si" | "goc" | "gioi-thieu" | "";
const NAV: { key: NavKey; label: string; href: string; icon: any }[] = [
  { key: "trai-cay", label: "Trái cây", href: "#danh-muc", icon: Apple },
  { key: "mua-si", label: "Mua sỉ", href: "#mua-si", icon: Store },
  { key: "goc", label: "Góc trái cây", href: "#bai-viet", icon: Newspaper },
  { key: "gioi-thieu", label: "Giới thiệu", href: "#chinh-sach", icon: Info },
];

function Logo({ size = 40 }: { size?: number }) {
  return <img src="./logo.webp" width={size} height={size} alt="" />;
}

export function ShopFrame({ children, active = "", cart = 3, bare = false }: { children: ReactNode; active?: NavKey; cart?: number; bare?: boolean }) {
  const mobile = useMobile();
  return (
    <AppShell
      height="auto"
      variant="section"
      contentPadding={0}
      banner={
        <Section variant="transparent" padding={0} paddingBlock={2} paddingInline={4} xstyle={s.band}>
          <HStack hAlign="center" vAlign="center" gap={2} wrap="wrap">
            <Icon icon={Truck} size="sm" color="inherit" />
            <Text type="supporting" size="sm" color="inherit" textWrap="balance">{mobile ? "Giao trong ngày tại Hà Nội · Đổi trả 24 giờ" : "Giao trong ngày tại Hà Nội · Cân đúng ký, thiếu hoàn chênh · Đổi trả trong 24 giờ"}</Text>
          </HStack>
        </Section>
      }
      topNav={
        <TopNav
          label="Điều hướng chính"
          xstyle={s.navInset}
          heading={<TopNavHeading logo={<Logo />} heading={BRAND} headingHref="#trang-chu" />}
          startContent={NAV.map((n) => <TopNavItem key={n.key} label={n.label} href={n.href} isSelected={n.key === active} />)}
          endContent={mobile ? (
            <HStack gap={1} vAlign="center">
              <Button label="Tìm kiếm" variant="ghost" isIconOnly icon={<Icon icon={Search} />} href="#danh-muc" />
              <Button label={`Giỏ hàng, ${cart} mặt hàng`} variant="primary" href="#gio-hang" icon={<Icon icon={ShoppingBasket} />}>{cart > 0 ? String(cart) : undefined}</Button>
            </HStack>
          ) : (
            <HStack gap={2} vAlign="center">
              {!bare && !mobile && <TextInput type="search" label="Tìm trái cây" isLabelHidden placeholder="Tìm trái cây…" startIcon={<Icon icon={Search} />} value="" onChange={() => {}} width={240} />}
              <Button label="Tài khoản" variant="ghost" isIconOnly icon={<Icon icon={UserRound} />} href="#tai-khoan" tooltip="Tài khoản" />
              <Button label={`Giỏ hàng, ${cart} mặt hàng`} variant="primary" href="#gio-hang" icon={<Icon icon={ShoppingBasket} />} endContent={cart > 0 ? <Badge label={String(cart)} variant="warning" /> : undefined}>Giỏ hàng</Button>
            </HStack>
          )}
        />
      }
    >
      <VStack gap={0}>
        {children}
        {!bare && <ShopFooter />}
      </VStack>
    </AppShell>
  );
}

/** Nội dung trang: cột 1200, đệm đều. */
export function Page({ children, width = 1200, gap = 8 }: { children: ReactNode; width?: number; gap?: 6 | 8 | 10 }) {
  return (
    <Layout height="auto" contentWidth={width} content={<LayoutContent role="main" padding={5} isScrollable={false}><VStack gap={gap} paddingBlockEnd={8}>{children}</VStack></LayoutContent>} />
  );
}

export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <Breadcrumbs variant="supporting">
      {items.map((i, k) => <BreadcrumbItem key={k} href={i.href}>{i.label}</BreadcrumbItem>)}
    </Breadcrumbs>
  );
}

export function ShopFooter() {
  const col = (title: string, links: [string, string][]) => (
    <VStack gap={2}>
      <Text type="label" weight="semibold">{title}</Text>
      {links.map(([l, h]) => <Link key={l} href={h} color="secondary" isStandalone>{l}</Link>)}
    </VStack>
  );
  return (
    <Section variant="muted" padding={0} xstyle={s.footer}>
      <Layout height="auto" contentWidth={1200} content={
        <VStack gap={6} paddingBlock={8} paddingInline={5}>
          <Grid columns={{ minWidth: 200, max: 4 }} gap={6}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center"><Logo size={48} /><Heading level={4}>{BRAND}</Heading></HStack>
              <Text type="supporting" size="sm" color="secondary">Trái cây tươi nhập mới mỗi ngày, cân đúng ký, giao tận nơi tại Hà Nội.</Text>
              <HStack gap={2} wrap="wrap">
                <Token label="COD" icon={<Icon icon={Banknote} size="xsm" />} />
                <Token label="VietQR" icon={<Icon icon={QrCode} size="xsm" />} />
              </HStack>
            </VStack>
            {col("Mua sắm", [["Tất cả trái cây", "#danh-muc"], ["Giỏ hàng", "#gio-hang"], ["Tra cứu đơn hàng", "#theo-doi-don"], ["Mua sỉ cho nhà hàng", "#mua-si"]])}
            {col("Chính sách", [["Chính sách đổi trả", "#chinh-sach"], ["Chính sách giao hàng", "#chinh-sach"], ["Chính sách bảo mật", "#chinh-sach"], ["Điều khoản sử dụng", "#chinh-sach"]])}
            <VStack gap={2}>
              <Text type="label" weight="semibold">Liên hệ</Text>
              <HStack gap={2} vAlign="center"><Icon icon={Phone} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">[SỐ ĐIỆN THOẠI]</Text></HStack>
              <HStack gap={2} vAlign="center"><Icon icon={Mail} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">[EMAIL LIÊN HỆ]</Text></HStack>
              <HStack gap={2} vAlign="start"><Icon icon={MapPin} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">[ĐỊA CHỈ CỬA HÀNG]</Text></HStack>
            </VStack>
          </Grid>
          <Divider />
          <VStack gap={1}>
            <Text type="supporting" size="sm" color="secondary">{LEGAL} · Mã số thuế {MST} · Giấy chứng nhận đăng ký hộ kinh doanh [SỐ GCN] do [CƠ QUAN CẤP] cấp ngày [NGÀY CẤP].</Text>
            <Text type="supporting" size="sm" color="secondary">© 2026 {BRAND}. Giá và số liệu trên bản concept này là dữ liệu mẫu.</Text>
          </VStack>
        </VStack>
      } />
    </Section>
  );
}
export const icons = { Apple, HomeIcon, BadgeCheck, Menu, Truck, Clock, MapPin };

/* ---------- Bộ chỉnh số lượng theo kg (bước 0,5 kg) ---------- */
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { kg } from "./data";
export function QtyStepper({ initial = 1000, min = 500, step = 500, size = "md" }: { initial?: number; min?: number; step?: number; size?: "sm" | "md" }) {
  const [q, setQ] = useState(initial);
  return (
    <HStack gap={1} vAlign="center">
      <Button label="Giảm khối lượng" variant="secondary" size={size} isIconOnly icon={<Icon icon={Minus} />} isDisabled={q <= min} onClick={() => setQ((v) => Math.max(min, v - step))} />
      <Text weight="semibold" hasTabularNumbers justify="center" xstyle={s.qty}>{kg(q)}</Text>
      <Button label="Tăng khối lượng" variant="secondary" size={size} isIconOnly icon={<Icon icon={Plus} />} onClick={() => setQ((v) => v + step)} />
    </HStack>
  );
}

/** Một dòng "nhãn … số tiền" căn thẳng cột số. */
export function MoneyRow({ label, value, strong = false, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: "success" }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3}>
      <Text type={strong ? "large" : "body"} weight={strong ? "semibold" : "normal"} color={strong ? "primary" : "secondary"}>{label}</Text>
      <Text type={strong ? "large" : "body"} weight={strong ? "bold" : "medium"} hasTabularNumbers color={tone === "success" ? "accent" : "primary"}>{value}</Text>
    </HStack>
  );
}
