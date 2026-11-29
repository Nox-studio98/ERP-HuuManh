import type {ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import {AppShell} from '@astryxdesign/core/AppShell';
import {TopNav, TopNavHeading, TopNavItem} from '@astryxdesign/core/TopNav';
import {Icon} from '@astryxdesign/core/Icon';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Button} from '@astryxdesign/core/Button';
import {Badge} from '@astryxdesign/core/Badge';
import {Grid} from '@astryxdesign/core/Grid';
import {Stack, VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Divider} from '@astryxdesign/core/Divider';
import {Card} from '@astryxdesign/core/Card';
import {Table} from '@astryxdesign/core/Table';
import {AspectRatio} from '@astryxdesign/core/AspectRatio';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Breadcrumbs, BreadcrumbItem} from '@astryxdesign/core/Breadcrumbs';
import {
  HomeIcon, Squares2X2Icon, ShoppingCartIcon, UserIcon, MagnifyingGlassIcon, ChevronLeftIcon,
} from '@heroicons/react/24/outline';
import {FruitArt, LogoMark, type FruitKind} from './art';
import {CART, type Product, priceLabel} from './data';
import {href, usePath} from './router';

const s = stylex.create({
  bar: {
    position: 'fixed', insetInline: 0, bottom: 0, zIndex: 20,
    backgroundColor: 'var(--color-background-surface)',
    borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--color-border-subtle)',
    paddingBottom: 'env(safe-area-inset-bottom)',
    display: {default: 'none', '@media (max-width: 767px)': 'flex'},
  },
  tab: {flex: 1, minHeight: 56, display: 'flex', flexDirection: 'column', gap: 2, textDecoration: 'none', justifyContent: 'center', alignItems: 'center', position: 'relative'},
  rel: {position: 'relative'},
  badge: {position: 'absolute', top: -10, insetInlineStart: 20, transform: 'scale(0.8)'},
  desktopOnly: {display: {default: 'flex', '@media (max-width: 767px)': 'none'}},
  tabOn: {color: 'var(--color-text-accent)'},
  footPad: {paddingBottom: {default: 0, '@media (max-width: 767px)': 88}},
  max: {width: '100%', maxWidth: 1200, marginInline: 'auto', boxSizing: 'border-box'},

  dim: {opacity: 0.5},
  grow: {flex: 1, minWidth: 0},
  onlyDesktop: {display: {default: 'block', '@media (max-width: 767px)': 'none'}},
  onlyMobile: {display: {default: 'none', '@media (max-width: 767px)': 'block'}},
  buyBar: {position: 'fixed', insetInline: 0, bottom: 'calc(56px + env(safe-area-inset-bottom))', zIndex: 19, backgroundColor: 'var(--color-background-surface)', borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--color-border-subtle)', paddingBlock: 'var(--spacing-2)', paddingInline: 'var(--spacing-4)', display: {default: 'none', '@media (max-width: 767px)': 'flex'}},
  buySpace: {height: 80, display: {default: 'none', '@media (max-width: 767px)': 'block'}},
  scroll: {overflowX: 'auto', width: '100%'},
  minw: {minWidth: 560},
  two: {display: 'grid', alignItems: 'start', gridTemplateColumns: {default: 'minmax(0, 1fr) 380px', '@media (max-width: 899px)': 'minmax(0, 1fr)'}},
  sticky: {position: {default: 'sticky', '@media (max-width: 899px)': 'static'}, top: 88},
  art: {width: '100%', height: '100%', display: 'block'},
});

/** Khung nội dung có chiều rộng tối đa 1200 và lề hai bên theo token. */
export function Container({children, gap = 8, narrow}: {children: ReactNode; gap?: 4 | 5 | 6 | 8 | 10; narrow?: number}) {
  return (
    <VStack paddingInline={4} paddingBlock={6} gap={gap} xstyle={s.max} style={narrow ? {maxWidth: narrow} : undefined}>
      {children}
    </VStack>
  );
}

const TABS = [
  {to: '/trang-chu', label: 'Trang chủ', icon: HomeIcon, on: (p: string) => p === '/trang-chu'},
  {to: '/san-pham', label: 'Sản phẩm', icon: Squares2X2Icon, on: (p: string) => p.startsWith('/san-pham')},
  {to: '/gio-hang', label: 'Giỏ hàng', icon: ShoppingCartIcon, on: (p: string) => p === '/gio-hang' || p.startsWith('/thanh-toan') || p.startsWith('/dat-hang'), badge: CART.length},
  {to: '/tai-khoan', label: 'Tài khoản', icon: UserIcon, on: (p: string) => p.startsWith('/tai-khoan') || p.startsWith('/dang-')},
];

function TabBar() {
  const path = usePath();
  return (
    <Stack as="nav" direction="horizontal" aria-label="Điều hướng nhanh" xstyle={s.bar}>
      {TABS.map(t => {
        const on = t.on(path);
        return (
          <Link key={t.to} href={href(t.to)} color="inherit" aria-current={on ? 'page' : undefined} {...stylex.props(s.tab, on && s.tabOn)}>
            <Stack xstyle={s.rel}>
              <Icon icon={t.icon} size="md" color="inherit" />
              {t.badge ? <Stack xstyle={s.badge}><Badge variant="success" label={t.badge} /></Stack> : null}
            </Stack>
            <Text type="supporting" weight={on ? 'semibold' : 'normal'} color="inherit">{t.label}</Text>
          </Link>
        );
      })}
    </Stack>
  );
}

function Footer() {
  return (
    <VStack as="footer" gap={6} paddingBlock={8} paddingInline={4} xstyle={s.footPad}>
      <Divider />
      <Grid columns={{minWidth: 200, max: 4}} gap={6} xstyle={s.max}>
        <VStack gap={2}>
          <Heading level={3}>Rau Huy Hùng</Heading>
          <Text type="supporting" color="secondary">Trái cây tươi chọn lọc, giao trong ngày tại 12 quận nội thành Hà Nội.</Text>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Cửa hàng</Text>
          <Link href={href('/san-pham')}>Sản phẩm</Link>
          <Link href={href('/gio-qua')}>Giỏ quà</Link>
          <Link href={href('/si')}>Mua sỉ</Link>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Hỗ trợ</Text>
          <Link href={href('/bai-viet/giao-hang')}>Chính sách giao hàng</Link>
          <Link href={href('/bai-viet/doi-tra')}>Chính sách đổi trả</Link>
          <Link href={href('/bai-viet/bao-mat')}>Bảo mật dữ liệu cá nhân</Link>
          <Link href={href('/lien-he')}>Liên hệ</Link>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Liên hệ</Text>
          <Text type="supporting" color="secondary">Hotline 0912 345 678</Text>
          <Text type="supporting" color="secondary">Mở cửa 07:00 – 21:00 hằng ngày</Text>
        </VStack>
      </Grid>
      <Text type="supporting" color="secondary" justify="center">© 2026 Rau Huy Hùng · Concept giao diện Astryx — chưa dùng cho production</Text>
    </VStack>
  );
}

export function Shop({children}: {children: ReactNode}) {
  const path = usePath();
  return (
    <AppShell
      variant="wash"
      topNav={
        <TopNav
          label="Điều hướng chính"
          heading={<TopNavHeading heading="Rau Huy Hùng" subheading="TRÁI CÂY TƯƠI" logo={<LogoMark size={36} />} headingHref={href('/trang-chu')} />}
          centerContent={
            <>
              <TopNavItem label="Sản phẩm" href={href('/san-pham')} isSelected={path.startsWith('/san-pham')} />
              <TopNavItem label="Giỏ quà" href={href('/gio-qua')} isSelected={path.startsWith('/gio-qua')} />
              <TopNavItem label="Mua sỉ" href={href('/si')} isSelected={path.startsWith('/si')} />
              <TopNavItem label="Liên hệ" href={href('/lien-he')} isSelected={path === '/lien-he'} />
            </>
          }
          endContent={
            <>
              <IconButton label="Tìm trái cây" tooltip="Tìm trái cây" variant="ghost" href={href('/san-pham')} icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} />
              <Stack xstyle={s.desktopOnly}><Button label="Đăng nhập" variant="ghost" href={href('/dang-nhap')} /></Stack>
              <Stack xstyle={s.desktopOnly}><Button label="Giỏ hàng" variant="primary" href={href('/gio-hang')} icon={<Icon icon={ShoppingCartIcon} size="lg" />} endContent={<Badge label={CART.length} />} /></Stack>
            </>
          }
        />
      }>
      {children}
      <Footer />
      <TabBar />
    </AppShell>
  );
}

/** Đầu trang: đường dẫn + tiêu đề + mô tả. */
export function PageHead({title, sub, crumbs, end}: {title: string; sub?: string; crumbs?: [string, string?][]; end?: ReactNode}) {
  return (
    <VStack gap={3}>
      {crumbs && (
        <>
          <Stack xstyle={s.onlyDesktop}>
            <Breadcrumbs variant="supporting">
              {crumbs.map(([t, to], i) => <BreadcrumbItem key={t} href={to ? href(to) : undefined} isCurrent={i === crumbs.length - 1}>{t}</BreadcrumbItem>)}
            </Breadcrumbs>
          </Stack>
          {crumbs.length > 1 && (
            <Stack xstyle={s.onlyMobile}>
              <Button label={crumbs[crumbs.length - 2][0]} variant="ghost" size="sm" href={href(crumbs[crumbs.length - 2][1] ?? '/trang-chu')} icon={<Icon icon={ChevronLeftIcon} size="sm" />}/>
            </Stack>
          )}
        </>
      )}
      <HStack gap={4} align="center" justify="between">
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          {sub && <Text type="body" color="secondary">{sub}</Text>}
        </VStack>
        {end}
      </HStack>
    </VStack>
  );
}

export function SectionHead({title, sub, to, cta = 'Xem tất cả'}: {title: string; sub?: string; to?: string; cta?: string}) {
  return (
    <HStack gap={4} align="end" justify="between">
      <VStack gap={1}>
        <Heading level={2}>{title}</Heading>
        {sub && <Text type="body" color="secondary">{sub}</Text>}
      </VStack>
      {to && <Button label={cta} variant="ghost" href={href(to)} />}
    </HStack>
  );
}

/** Ảnh minh hoạ trái cây (SVG của website hiện tại) trong khung tỉ lệ. */
export function Art({kind, ratio = 4 / 3}: {kind: FruitKind; ratio?: number}) {
  return <AspectRatio ratio={ratio}><FruitArt kind={kind} className={stylex.props(s.art).className} /></AspectRatio>;
}

export function ProductCard({p}: {p: Product}) {
  const out = p.stock === 'het';
  return (
    <ClickableCard label={`${p.name}, ${priceLabel(p)}`} href={href(`/san-pham/${p.slug}`)} padding={0}>
      <VStack gap={0}>
        <Stack xstyle={out ? s.dim : undefined}><Art kind={p.kind} /></Stack>
        <VStack gap={1.5} padding={3}>
          <HStack gap={1.5} wrap="wrap">
            {p.badge && <Badge variant="success" label={p.badge} />}
            {p.stock === 'sap-het' && <Badge variant="warning" label="Sắp hết" />}
            {out && <Badge variant="neutral" label="Hết hàng" />}
          </HStack>
          <Text type="label" weight="semibold" maxLines={2}>{p.name}</Text>
          <Text type="supporting" color="secondary">{p.origin}</Text>
          <HStack gap={1} align="center">
            <Text type="large" weight="bold" color="accent">{priceLabel(p)}</Text>
          </HStack>
          {p.byWeight && <Text type="supporting" color="secondary">Cân theo ký · giá cuối theo cân thực tế</Text>}
        </VStack>
      </VStack>
    </ClickableCard>
  );
}

export const grow = s.grow;

/** Hai cột: nội dung chính + cột tóm tắt 380px (xếp chồng dưới 900px). */
export function TwoCol({main, side, gap = 6}: {main: ReactNode; side: ReactNode; gap?: 4 | 5 | 6 | 8}) {
  return (
    <Stack gap={gap} xstyle={s.two}>
      <VStack gap={4}>{main}</VStack>
      <VStack xstyle={s.sticky} gap={4}>{side}</VStack>
    </Stack>
  );
}

/** Bảng dữ liệu: trên màn hẹp cuộn ngang trong khung thay vì bẻ chữ số. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DataTable({minWidth = 560, columns, ...props}: any) {
  // Ô không tự định nghĩa renderCell thì không ngắt dòng (ngày, mã, số tiền).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cols = columns.map((c: any) => (c.renderCell ? c : {...c, renderCell: (r: any) => <Text textWrap="nowrap">{r[c.key]}</Text>}));
  return (
    <Stack xstyle={s.scroll}>
      <Stack xstyle={s.minw} style={{minWidth}}><Table columns={cols} {...props} /></Stack>
    </Stack>
  );
}

/** Thanh hành động dính trên di động, nằm ngay trên thanh điều hướng đáy. */
export function StickyBuy({children}: {children: ReactNode}) {
  return (
    <>
      <Stack xstyle={s.buySpace} />
      <HStack xstyle={s.buyBar} gap={3} align="center" justify="between">{children}</HStack>
    </>
  );
}
