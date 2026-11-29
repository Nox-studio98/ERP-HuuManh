import {useState, type ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Icon} from '@astryxdesign/core/Icon';
import {Button} from '@astryxdesign/core/Button';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Grid} from '@astryxdesign/core/Grid';
import {Stack, VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Divider} from '@astryxdesign/core/Divider';
import {Card} from '@astryxdesign/core/Card';
import {Table} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {AspectRatio} from '@astryxdesign/core/AspectRatio';
import {Breadcrumbs, BreadcrumbItem} from '@astryxdesign/core/Breadcrumbs';
import {List, ListItem} from '@astryxdesign/core/List';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {
  HomeIcon, Squares2X2Icon, ShoppingCartIcon, UserIcon, MagnifyingGlassIcon, ChevronLeftIcon,
  PhoneIcon, TruckIcon, MapPinIcon, EnvelopeIcon,
} from '@heroicons/react/24/outline';
import {FruitArt, LogoMark, type FruitKind} from './art';
import {CART, GROUPS, type Product, priceLabel} from './data';
import {go, href, usePath} from './router';

const s = stylex.create({
  bar: {
    position: 'fixed', insetInline: 0, bottom: 0, zIndex: 20,
    backgroundColor: 'var(--color-background-surface)',
    borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--color-border)',
    paddingBottom: 'env(safe-area-inset-bottom)',
    display: {default: 'none', '@media (max-width: 767px)': 'flex'},
  },
  tab: {flex: 1, minHeight: 56, display: 'flex', flexDirection: 'column', gap: 2, textDecoration: 'none', justifyContent: 'center', alignItems: 'center', position: 'relative'},
  rel: {position: 'relative'},
  badge: {position: 'absolute', top: -10, insetInlineStart: 20, transform: 'scale(0.8)'},
  tabOn: {color: 'var(--color-text-accent)'},
  footPad: {paddingBottom: {default: 0, '@media (max-width: 767px)': 72}},
  max: {width: '100%', maxWidth: 1200, marginInline: 'auto', boxSizing: 'border-box'},
  dim: {opacity: 0.5},
  grow: {flex: 1, minWidth: 0},
  onlyDesktop: {display: {default: 'block', '@media (max-width: 767px)': 'none'}},
  onlyMobile: {display: {default: 'none', '@media (max-width: 767px)': 'block'}},
  buyBar: {position: 'fixed', insetInline: 0, bottom: 'calc(56px + env(safe-area-inset-bottom))', zIndex: 19, backgroundColor: 'var(--color-background-surface)', borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--color-border)', paddingBlock: 'var(--spacing-2)', paddingInline: 'var(--spacing-4)', display: {default: 'none', '@media (max-width: 767px)': 'flex'}},
  buySpace: {height: 72, display: {default: 'none', '@media (max-width: 767px)': 'block'}},
  art: {width: '100%', height: '100%', display: 'block'},
  scroll: {overflowX: 'auto', width: '100%'},
  two: {display: 'grid', alignItems: 'start', gridTemplateColumns: {default: 'minmax(0, 1fr) 360px', '@media (max-width: 899px)': 'minmax(0, 1fr)'}},
  sticky: {position: {default: 'sticky', '@media (max-width: 899px)': 'static'}, top: 120},
  dash: {display: 'grid', alignItems: 'start', gridTemplateColumns: {default: '220px minmax(0, 1fr)', '@media (max-width: 899px)': 'minmax(0, 1fr)'}},
  head: {position: {default: 'sticky', '@media (max-width: 767px)': 'static'}, top: 0, zIndex: 30, backgroundColor: 'var(--color-background-surface)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--color-border)'},
  util: {backgroundColor: 'var(--color-background-body)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--color-border)', display: {default: 'block', '@media (max-width: 767px)': 'none'}},
  mainRow: {minHeight: 56},
  searchBox: {flex: 1, maxWidth: 560, minWidth: 0},
  mobileSearch: {display: {default: 'none', '@media (max-width: 767px)': 'block'}, paddingBottom: 'var(--spacing-3)'},
  catRow: {display: {default: 'block', '@media (max-width: 767px)': 'none'}},
  h1: {fontSize: {default: '2rem', '@media (max-width: 767px)': '1.5rem'}, lineHeight: 1.25, fontWeight: 600, letterSpacing: '-0.01em'},
  h2: {fontSize: {default: '1.375rem', '@media (max-width: 767px)': '1.1875rem'}, lineHeight: 1.3, fontWeight: 600},
  nameBox: {minHeight: '3em'},
  pos: {position: 'relative'},
  tag: {position: 'absolute', top: 8, insetInlineStart: 8},
  catArt: {width: 32, flexShrink: 0},
  navLink: {whiteSpace: 'nowrap'},
  blockLink: {display: 'block', width: '100%'},
});

export const grow = s.grow;
export const onlyDesktop = s.onlyDesktop;
export const onlyMobile = s.onlyMobile;

/** Tiêu đề trang: 32px (24px trên di động), weight 600. */
export function H1({children}: {children: ReactNode}) {
  return <Heading level={1} xstyle={s.h1}>{children}</Heading>;
}
/** Tiêu đề mục: 22px, weight 600. */
export function H2({children}: {children: ReactNode}) {
  return <Heading level={2} xstyle={s.h2}>{children}</Heading>;
}

/** Khung nội dung rộng tối đa 1200, lề hai bên theo token. */
export function Container({children, gap = 6, narrow}: {children: ReactNode; gap?: 3 | 4 | 5 | 6 | 8 | 10; narrow?: number}) {
  return (
    <VStack paddingInline={4} paddingBlock={5} gap={gap} xstyle={s.max} style={narrow ? {maxWidth: narrow} : undefined}>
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

function Brand({size = 36}: {size?: number}) {
  return (
    <Link href={href('/trang-chu')} color="primary" aria-label="Rau Huy Hùng, trang chủ">
      <HStack gap={2} align="center">
        <LogoMark size={size} />
        <VStack gap={0}>
          <Text type="large" weight="semibold" color="primary">Rau Huy Hùng</Text>
          <Stack xstyle={s.onlyDesktop}><Text type="supporting" color="secondary">TRÁI CÂY TƯƠI</Text></Stack>
        </VStack>
      </HStack>
    </Link>
  );
}

function SearchBox({id}: {id: string}) {
  const [q, setQ] = useState('');
  return (
    <TextInput label="Tìm sản phẩm" isLabelHidden value={q} onChange={setQ} placeholder="Tìm táo, cam, sầu riêng…" type="search" startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onEnter={() => go(`/san-pham${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)} htmlName={id} width="100%" />
  );
}

function Header() {
  const path = usePath();
  const cats: [string, string][] = [['Tất cả', '/san-pham'], ...GROUPS.map(g => [g, `/san-pham?nhom=${encodeURIComponent(g)}`] as [string, string]), ['Giỏ quà', '/gio-qua'], ['Mua sỉ', '/si']];
  return (
    <Stack as="header" xstyle={s.head}>
      <Stack xstyle={s.util}>
        <HStack paddingInline={4} paddingBlock={1.5} justify="between" align="center" xstyle={s.max}>
          <HStack gap={4} align="center">
            <HStack gap={1.5} align="center"><Icon icon={PhoneIcon} size="xsm" color="secondary" /><Text type="supporting" color="secondary">Hotline 0912.345.678</Text></HStack>
            <HStack gap={1.5} align="center"><Icon icon={TruckIcon} size="xsm" color="secondary" /><Text type="supporting" color="secondary">Đặt trước 16:00, giao trong ngày</Text></HStack>
          </HStack>
          <HStack gap={1.5} align="center"><Icon icon={MapPinIcon} size="xsm" color="secondary" /><Text type="supporting" color="secondary">Khu vực giao: Hà Nội</Text></HStack>
        </HStack>
      </Stack>
      <VStack paddingInline={4} xstyle={s.max}>
        <HStack gap={4} align="center" xstyle={s.mainRow}>
          <Brand size={34} />
          <HStack xstyle={[s.searchBox, s.onlyDesktop]} justify="center"><SearchBox id="q-desktop" /></HStack>
          <HStack gap={2} align="center" justify="end" xstyle={s.grow}>
            <Stack xstyle={s.onlyDesktop}><Button label="Tài khoản" variant="ghost" href={href('/dang-nhap')} icon={<Icon icon={UserIcon} size="sm" />} /></Stack>
            <Stack xstyle={s.onlyDesktop}><Button label="Giỏ hàng" variant="secondary" href={href('/gio-hang')} icon={<Icon icon={ShoppingCartIcon} size="sm" />} endContent={<Badge variant="success" label={CART.length} />} /></Stack>
            <Stack xstyle={s.onlyMobile}><HStack gap={1} align="center"><IconButton label="Giỏ hàng" variant="ghost" href={href('/gio-hang')} icon={<Icon icon={ShoppingCartIcon} size="sm" />} /><Badge variant="success" label={CART.length} /></HStack></Stack>
          </HStack>
        </HStack>
        <Stack xstyle={s.mobileSearch}><SearchBox id="q-mobile" /></Stack>
        <Stack xstyle={s.catRow}>
          <HStack gap={1} paddingBlockEnd={1} xstyle={s.scroll}>
            {cats.map(([t, to]) => {
              const on = to === '/san-pham' ? path === '/san-pham' : to.startsWith('/san-pham') ? false : path.startsWith(to);
              return <Button key={t} label={t} variant="ghost" size="sm" href={href(to)} xstyle={on ? s.tabOn : s.navLink} />;
            })}
          </HStack>
        </Stack>
      </VStack>
    </Stack>
  );
}

function Footer() {
  return (
    <VStack as="footer" gap={5} paddingBlock={8} paddingInline={4} xstyle={s.footPad}>
      <Divider />
      <Grid columns={{minWidth: 220, max: 4}} gap={6} xstyle={s.max}>
        <VStack gap={2}>
          <Brand size={32} />
          <HStack gap={2} align="start"><Icon icon={MapPinIcon} size="sm" color="secondary" /><Text type="supporting" color="secondary">68 Triệu Việt Vương, Hai Bà Trưng, Hà Nội</Text></HStack>
          <HStack gap={2} align="center"><Icon icon={PhoneIcon} size="sm" color="secondary" /><Text type="supporting" color="secondary">0912.345.678 (07:00 – 21:00)</Text></HStack>
          <HStack gap={2} align="center"><Icon icon={EnvelopeIcon} size="sm" color="secondary" /><Text type="supporting" color="secondary">cskh@rauhuyhung.example</Text></HStack>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Chính sách</Text>
          <Link href={href('/bai-viet/giao-hang')}>Giao hàng</Link>
          <Link href={href('/bai-viet/doi-tra')}>Đổi trả</Link>
          <Link href={href('/bai-viet/bao-mat')}>Bảo mật dữ liệu cá nhân</Link>
          <Link href={href('/bai-viet/giao-hang')}>Thanh toán</Link>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Hỗ trợ</Text>
          <Link href={href('/lien-he')}>Liên hệ</Link>
          <Link href={href('/si')}>Khách hàng sỉ</Link>
          <Link href={href('/ncc/dang-nhap')}>Nhà cung cấp</Link>
          <Link href={href('/gio-qua')}>Giỏ quà doanh nghiệp</Link>
        </VStack>
        <VStack gap={2}>
          <Text type="label" weight="semibold">Phương thức thanh toán</Text>
          <HStack gap={2} wrap="wrap"><Badge variant="neutral" label="COD" /><Badge variant="neutral" label="VietQR" /><Badge variant="neutral" label="Chuyển khoản" /></HStack>
          <Text type="supporting" color="secondary">Thanh toán khi nhận hàng áp dụng cho đơn đến 2.000.000đ.</Text>
        </VStack>
      </Grid>
      <Divider />
      <VStack gap={1} xstyle={s.max}>
        <Text type="supporting" color="secondary">Hộ kinh doanh Rau Huy Hùng · MST 0000000000 (giữ chỗ) · Địa chỉ đăng ký kinh doanh: 68 Triệu Việt Vương, Hà Nội</Text>
        <Text type="supporting" color="secondary">© 2026 Rau Huy Hùng. Bản mẫu giao diện, chưa dùng cho production.</Text>
      </VStack>
    </VStack>
  );
}

export function Shop({children}: {children: ReactNode}) {
  return (
    <VStack minHeight="100dvh">
      <Header />
      <VStack xstyle={s.grow}>{children}</VStack>
      <Footer />
      <TabBar />
    </VStack>
  );
}

/** Đầu trang: đường dẫn (di động: nút quay lại) + tiêu đề + mô tả. */
export function PageHead({title, sub, crumbs, end}: {title: string; sub?: string; crumbs?: [string, string?][]; end?: ReactNode}) {
  return (
    <VStack gap={2}>
      {crumbs && (
        <>
          <Stack xstyle={s.onlyDesktop}>
            <Breadcrumbs variant="supporting">
              {crumbs.map(([t, to], i) => <BreadcrumbItem key={t} href={to ? href(to) : undefined} isCurrent={i === crumbs.length - 1}>{t}</BreadcrumbItem>)}
            </Breadcrumbs>
          </Stack>
          {crumbs.length > 1 && (
            <Stack xstyle={s.onlyMobile}>
              <Button label={crumbs[crumbs.length - 2][0]} variant="ghost" size="sm" href={href(crumbs[crumbs.length - 2][1] ?? '/trang-chu')} icon={<Icon icon={ChevronLeftIcon} size="sm" />} />
            </Stack>
          )}
        </>
      )}
      {title && <HStack gap={4} align="center" justify="between">
        <VStack gap={1} xstyle={s.grow}>
          <H1>{title}</H1>
          {sub && <Text type="body" color="secondary">{sub}</Text>}
        </VStack>
        {end}
      </HStack>}
    </VStack>
  );
}

export function SectionHead({title, sub, to, cta = 'Xem tất cả'}: {title: string; sub?: string; to?: string; cta?: string}) {
  return (
    <HStack gap={4} align="end" justify="between">
      <VStack gap={0.5}>
        <H2>{title}</H2>
        {sub && <Text type="supporting" color="secondary">{sub}</Text>}
      </VStack>
      {to && <Button label={cta} variant="ghost" size="sm" href={href(to)} />}
    </HStack>
  );
}

/** Ảnh minh hoạ trái cây (SVG phẳng) trong khung tỉ lệ; bản thật dùng ảnh chụp nền trắng 1200×1200. */
export function Art({kind, ratio = 1}: {kind: FruitKind; ratio?: number}) {
  return <AspectRatio ratio={ratio}><FruitArt kind={kind} className={stylex.props(s.art).className} /></AspectRatio>;
}

/** Ô danh mục nhỏ: ảnh vuông 32px + tên. */
export function CatChip({kind, label, to}: {kind: FruitKind; label: string; to: string}) {
  return <Button label={label} variant="secondary" href={href(to)} width="100%" icon={<Stack xstyle={s.catArt}><Art kind={kind} /></Stack>} />;
}

export function ProductCard({p}: {p: Product}) {
  const out = p.stock === 'het';
  const tag = out ? <Badge variant="neutral" label="Hết hàng" /> : p.stock === 'sap-het' ? <Badge variant="orange" label="Sắp hết" /> : p.badge ? <Badge variant="green" label={p.badge} /> : null;
  return (
    <Card padding={0}>
      <VStack gap={0}>
        <Link href={href(`/san-pham/${p.slug}`)} color="primary" aria-label={p.name} {...stylex.props(s.blockLink)}>
          <Stack xstyle={s.pos}>
            <Stack xstyle={out ? s.dim : undefined}><Art kind={p.kind} /></Stack>
            {tag && <Stack xstyle={s.tag}>{tag}</Stack>}
          </Stack>
        </Link>
        <VStack gap={1} padding={3}>
          <Link href={href(`/san-pham/${p.slug}`)} color="primary" {...stylex.props(s.blockLink)}><Text type="label" weight="medium" maxLines={2} xstyle={s.nameBox} display="block">{p.name}</Text></Link>
          <Text type="supporting" color="secondary">{p.origin}</Text>
          <Text type="body" weight="semibold" color="accent" hasTabularNumbers>{priceLabel(p)}</Text>
          <Text type="supporting" color="secondary" maxLines={1}>{p.byWeight ? 'Cân theo ký' : 'Đóng hộp 125 g'}</Text>
          <Button label={out ? 'Hết hàng' : 'Thêm'} variant="secondary" width="100%" isDisabled={out} />
        </VStack>
      </VStack>
    </Card>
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

/** Hai cột: nội dung chính + cột tóm tắt 360px (xếp chồng dưới 900px). */
export function TwoCol({main, side, gap = 6}: {main: ReactNode; side: ReactNode; gap?: 4 | 5 | 6 | 8}) {
  return (
    <Stack gap={gap} xstyle={s.two}>
      <VStack gap={4}>{main}</VStack>
      <VStack xstyle={s.sticky} gap={4}>{side}</VStack>
    </Stack>
  );
}

/** Bố cục bảng điều khiển: menu trái trên desktop, tab ngang trên di động. */
export function Dash({items, active, children}: {items: {key: string; label: string; to: string}[]; active: string; children: ReactNode}) {
  return (
    <Stack gap={5} xstyle={s.dash}>
      <Stack xstyle={s.onlyDesktop}>
        <Card padding={1}>
          <List density="compact">
            {items.map(i => <ListItem key={i.key} label={i.label} href={href(i.to)} isSelected={i.key === active} />)}
          </List>
        </Card>
      </Stack>
      <Stack xstyle={s.onlyMobile}>
        <TabList aria-label="Mục" value={active} onChange={v => go(items.find(i => i.key === v)?.to ?? '/')} hasDivider isFullBleed>
          {items.map(i => <Tab key={i.key} value={i.key} label={i.label} />)}
        </TabList>
      </Stack>
      <VStack gap={5}>{children}</VStack>
    </Stack>
  );
}

/** Hàng chỉ số nhỏ trên nền trắng. */
export function Metrics({items}: {items: {label: string; value: string; note?: string}[]}) {
  return (
    <Card padding={3}>
      <Grid columns={{minWidth: 96, max: 4}} gap={3}>
        {items.map(m => (
          <VStack key={m.label} gap={0.5}>
            <Text type="supporting" color="secondary">{m.label}</Text>
            <Text type="large" weight="semibold" hasTabularNumbers>{m.value}</Text>
            {m.note && <Text type="supporting" color="secondary">{m.note}</Text>}
          </VStack>
        ))}
      </Grid>
    </Card>
  );
}

/**
 * Bảng dữ liệu: desktop là Table; di động là danh sách thẻ (cột đầu là tiêu đề,
 * các cột còn lại là cặp nhãn/giá trị), không cuộn ngang.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DataTable({columns, data, idKey, ...props}: any) {
  const narrow = useMediaQuery('(max-width: 767px)');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cell = (c: any, r: any) => (c.renderCell ? c.renderCell(r) : <Text textWrap="nowrap" hasTabularNumbers>{r[c.key]}</Text>);
  if (!narrow) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cols = columns.map((c: any) => (c.renderCell ? c : {...c, renderCell: (r: any) => <Text textWrap="nowrap">{r[c.key]}</Text>}));
    return <Stack xstyle={s.scroll}><Table columns={cols} data={data} idKey={idKey} {...props} /></Stack>;
  }
  const [first, ...rest] = columns;
  return (
    <VStack gap={0}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {data.map((r: any, idx: number) => (
        <VStack key={typeof idKey === 'function' ? idKey(r) : r[idKey]} gap={2} paddingBlock={3}>
          {idx > 0 && <Divider />}
          <Text type="label" weight="semibold">{cell(first, r)}</Text>
          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
          {rest.map((c: any) => (
            <HStack key={c.key} justify="between" align="center" gap={3}>
              <Text type="supporting" color="secondary">{c.header}</Text>
              {cell(c, r)}
            </HStack>
          ))}
        </VStack>
      ))}
    </VStack>
  );
}

/** Thông báo trạng thái gọn: Banner + hàng nút hành động nằm ngoài, không tạo khối trắng thừa. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function Notice({children, ...banner}: any) {
  return (
    <VStack gap={2}>
      <Banner {...banner} />
      {children && <HStack gap={2} wrap="wrap">{children}</HStack>}
    </VStack>
  );
}
