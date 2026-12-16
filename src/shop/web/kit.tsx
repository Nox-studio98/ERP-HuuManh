// Bộ khung và thành phần dùng chung của website Rau Huy Hùng. Dùng Astryx + StyleX tokens.
import * as stylex from "@stylexjs/stylex";
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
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
import { EmptyState } from "@astryxdesign/core/EmptyState";
import {
  Search, ShoppingBasket, UserRound, MapPin, Truck, Phone, Mail, Leaf, QrCode, Banknote, Clock, TriangleAlert,
  Home as HomeIcon, Store, Grid2X2, Plus, Minus, ShieldCheck,
} from "lucide-react";
import { ApiError, errMsg, type Card as ProductData } from "./lib/api";
import { money, num, unitName } from "./lib/format";
import { RouterLink, useLocation } from "./lib/router";
import { brandName, useSite } from "./lib/site";
import { cartActions, stepInUnit, useAuth, useCart, useDistrict } from "./lib/store";
import { s } from "./styles";

export { s };
const MQ = "(max-width: 767px)";
const mqSub = (f: () => void) => { const m = window.matchMedia(MQ); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
export const useMobile = () => useSyncExternalStore(mqSub, () => window.matchMedia(MQ).matches, () => false);
export const isNetErr = (e: unknown) => e instanceof ApiError && e.status === 0;

/* ---------- tải dữ liệu ---------- */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true;
    setState((x) => ({ ...x, loading: true, error: null }));
    fn().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (error) => live && setState({ data: null, error, loading: false }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload };
}

/** `fill`: giữ chiều cao ~70% màn hình để chân trang không nhảy lên khi nội dung tải xong (CLS). */
export function Loading({ label = "Đang tải…", fill = false }: { label?: string; fill?: boolean }) {
  return (
    <HStack gap={3} hAlign="center" vAlign={fill ? "start" : "center"} paddingBlock={8} role="status" xstyle={fill ? s.loadingFill : undefined}>
      <Icon icon={Leaf} color="success" />
      <Text color="secondary">{label}</Text>
    </HStack>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState
      icon={<Icon icon={TriangleAlert} color="error" />}
      title="Chưa tải được dữ liệu"
      description={errMsg(error)}
      actions={onRetry ? <Button label="Thử lại" onClick={onRetry} /> : undefined}
    />
  );
}

export function Empty({ title, children, actions }: { title: string; children?: string; actions?: ReactNode }) {
  return <EmptyState icon={<Icon icon={Leaf} color="secondary" />} title={title} description={children} actions={actions} />;
}

/* ---------- ảnh sản phẩm ---------- */
export function Img({ src, alt, ratio = 1, eager }: { src: string | null | undefined; alt: string; ratio?: number; eager?: boolean }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <Card variant="muted" padding={0}>
      <AspectRatio ratio={ratio}>
        {!src || bad ? (
          <Center width="100%" height="100%"><Icon icon={Leaf} color="success" xstyle={s.bigIcon} label={alt || undefined} /></Center>
        ) : (
          <img src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setBad(true)} {...stylex.props(s.fill)} />
        )}
      </AspectRatio>
    </Card>
  );
}

/* ---------- thẻ sản phẩm (Astryx Product Gallery) ---------- */
export function ProductCard({ p, eager }: { p: ProductData; eager?: boolean }) {
  const compact = useMobile();
  const cart = useCart();
  const soldOut = !p.inStock;
  const defUnit = p.units[0]?.unit ?? p.baseUnit;
  const unit = unitName(p.baseUnit);
  const inCart = cart.find((c) => c.productId === p.id && c.unit === defUnit);
  const step = inCart ? stepInUnit(inCart) : p.stepMilli;
  const addLabel = soldOut ? `${p.name} tạm hết hàng` : `Thêm ${p.name} vào giỏ`;
  return (
    <ClickableCard
      label={`${p.name}, ${money(p.price)} một ${unit}`}
      href={`/san-pham/${encodeURIComponent(p.slug)}`}
      padding={compact ? 2 : 3}
      xstyle={s.cardFullHeight}
      data-testid="product-card"
    >
      <VStack gap={compact ? 2 : 3} xstyle={s.cardBodyGrow}>
        <VStack gap={compact ? 2 : 3}>
          <div {...stylex.props(s.imgFrame)}>
            <Img src={p.imageUrl} alt="" ratio={compact ? 1 : 5 / 4} eager={eager} />
            {(soldOut || p.sellByWeight) && (
              <div {...stylex.props(s.imgBadgeTop)}>
                {soldOut ? <Badge label="Tạm hết" variant="warning" /> : <Badge label="Cân theo ký" variant="neutral" />}
              </div>
            )}
          </div>
          <VStack gap={1}>
            {p.origin && (
              <HStack gap={1} vAlign="center">
                <Icon icon={MapPin} size="xsm" color="secondary" />
                <Text type="supporting" size="xsm" color="secondary" maxLines={1}>{p.origin}</Text>
              </HStack>
            )}
            <Heading level={3} maxLines={2} data-testid="product-name">{p.name}</Heading>
          </VStack>
        </VStack>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0}>
            <HStack gap={1} vAlign="end" wrap="wrap">
              <Text type={compact ? "body" : "large"} weight="bold" hasTabularNumbers data-testid="price">{money(p.price)}</Text>
              <Text type="supporting" size="sm" color="secondary">/ {unit}</Text>
            </HStack>
          </VStack>
          {inCart && !soldOut ? (
            <div {...stylex.props(s.qtyInlinePill)}>
              <Button
                label={`Giảm ${p.name}`}
                isIconOnly
                variant="ghost"
                size="sm"
                icon={<Icon icon={Minus} size="xsm" />}
                onClick={() => cartActions.setQty(inCart.productId, inCart.unit, inCart.qtyMilli - step)}
              />
              <Text type="supporting" size="sm" weight="bold" hasTabularNumbers>{num(inCart.qtyMilli / 1000)}</Text>
              <Button
                label={addLabel}
                isIconOnly
                variant="primary"
                size="sm"
                icon={<Icon icon={Plus} size="xsm" />}
                onClick={() => cartActions.setQty(inCart.productId, inCart.unit, inCart.qtyMilli + step)}
              />
            </div>
          ) : (
            <Button
              label={addLabel}
              isIconOnly
              variant="primary"
              size="sm"
              isDisabled={soldOut}
              icon={<Icon icon={ShoppingBasket} />}
              tooltip={soldOut ? undefined : "Thêm vào giỏ"}
              onClick={() => cartActions.add(p)}
            />
          )}
        </HStack>
      </VStack>
    </ClickableCard>
  );
}

/** Một dòng "nhãn … số tiền" căn thẳng cột số (giữ đúng 2 thẻ con liền kề cho E2E). */
export function MoneyRow({ label, value, strong = false, tone, testId, valueTestId }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: "success"; testId?: string; valueTestId?: string }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3} data-testid={testId}>
      <Text type={strong ? "large" : "body"} weight={strong ? "semibold" : "normal"} color={strong ? "primary" : "secondary"}>{label}</Text>
      <Text type={strong ? "large" : "body"} weight={strong ? "bold" : "medium"} hasTabularNumbers color={tone === "success" ? "accent" : "primary"} data-testid={valueTestId}>{value}</Text>
    </HStack>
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

export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <HStack gap={2} vAlign="center" wrap="wrap" role="navigation" aria-label="Đường dẫn">
      {items.map((i, k) => (
        <HStack key={k} gap={2} vAlign="center">
          {k > 0 && <Text type="supporting" size="sm" color="secondary" aria-hidden="true">/</Text>}
          {i.href ? <Link href={i.href} color="secondary" isStandalone>{i.label}</Link> : <Text type="supporting" size="sm" weight="semibold" aria-current="page">{i.label}</Text>}
        </HStack>
      ))}
    </HStack>
  );
}

/** Nội dung trang: cột giữa tối đa `width`, đệm đều. */
export function Page({ children, width = 1200, gap = 8 }: { children: ReactNode; width?: number; gap?: 4 | 5 | 6 | 8 | 10 }) {
  const mobile = useMobile();
  return (
    <Center>
      <VStack
        gap={gap}
        width="100%"
        maxWidth={width}
        padding={mobile ? 4 : 5}
        paddingBlockEnd={8}
        role="main"
        xstyle={mobile ? s.pageFillMobile : s.pageFill}
      >
        {children}
      </VStack>
    </Center>
  );
}

/* ---------- khung trang (Astryx Shell Top Nav + Mobile Bottom Nav) ---------- */
const I18nLazy = lazy(() => import("./i18n"));
const Extras = lazy(() => import("./shell-extras"));

function ShopFooter({ padBottom = false }: { padBottom?: boolean }) {
  const site = useSite();
  const brand = brandName(site);
  const col = (title: string, links: [string, string][]) => (
    <VStack gap={2}>
      <Text type="label" weight="semibold">{title}</Text>
      {links.map(([l, h]) => <Link key={h + l} href={h} color="secondary" isStandalone>{l}</Link>)}
    </VStack>
  );
  const legal = site ? [site.legalName, site.taxCode && `MST ${site.taxCode}`].filter(Boolean).join(" · ") : "";
  const social = [site?.facebookUrl && { href: site.facebookUrl, label: "Facebook" }, site?.zaloOaUrl && { href: site.zaloOaUrl, label: "Zalo OA" }].filter(Boolean) as { href: string; label: string }[];
  const tel = site?.hotline ? site.hotline.replace(/[^\d+]/g, "") : "";
  const hasContact = !!(site?.hotline || site?.zalo || site?.email || site?.address || site?.hours || social.length);
  return (
    <Section variant="muted" padding={0} xstyle={[s.footer, padBottom && s.footerMobile]}>
      <Center>
        <VStack gap={6} paddingBlock={8} paddingInline={5} width="100%" maxWidth={1200} role="contentinfo">
          <Grid columns={{ minWidth: 200, max: 4 }} gap={6}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center"><img src="/logo-256.webp" width={44} height={44} alt="" /><Heading level={3}>{brand}</Heading></HStack>
              <Text type="supporting" size="sm" color="secondary">{site?.tagline ? `${site.tagline}. ` : ""}Rau củ quả tươi mỗi sáng, cân đúng ký, giao tận nơi tại TP. Hà Nội.</Text>
              <HStack gap={2} wrap="wrap">
                <Badge label="COD" variant="neutral" icon={<Icon icon={Banknote} size="xsm" />} />
                <Badge label="VietQR" variant="neutral" icon={<Icon icon={QrCode} size="xsm" />} />
                <Badge label="Đổi trả tươi mới" variant="success" icon={<Icon icon={ShieldCheck} size="xsm" />} />
              </HStack>
            </VStack>
            {col("Mua sắm", [["Tất cả sản phẩm", "/san-pham"], ["Giỏ hàng", "/gio-hang"], ["Theo dõi đơn", "/tai-khoan/don-hang"], ["Khách sỉ, nhà hàng", "/si"], ["Nhà cung cấp", "/ncc"]])}
            {(site?.footerPages?.length ?? 0) > 0 && col("Chính sách", site!.footerPages.map((p) => [p.title, `/trang/${p.slug}`] as [string, string]))}
            <VStack gap={2}>
              <Text type="label" weight="semibold">{hasContact ? "Liên hệ" : "Giao hàng & hỗ trợ"}</Text>
              {hasContact ? (
                <>
                  {site?.hotline && <HStack gap={2} vAlign="center"><Icon icon={Phone} size="sm" color="secondary" /><Link href={`tel:${tel}`} color="secondary" isStandalone>{site.hotline}</Link></HStack>}
                  {site?.zalo && <HStack gap={2} vAlign="center"><Icon icon={Phone} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Zalo {site.zalo}</Text></HStack>}
                  {site?.email && <HStack gap={2} vAlign="center"><Icon icon={Mail} size="sm" color="secondary" /><Link href={`mailto:${site.email}`} color="secondary" isStandalone>{site.email}</Link></HStack>}
                  {site?.address && <HStack gap={2} vAlign="start"><Icon icon={MapPin} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">{site.address}</Text></HStack>}
                  {site?.hours && <HStack gap={2} vAlign="start"><Icon icon={Clock} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Mở cửa {site.hours}</Text></HStack>}
                  {social.map((x) => <Link key={x.href} href={x.href} target="_blank" rel="noopener noreferrer nofollow" color="secondary" isStandalone>{x.label}</Link>)}
                </>
              ) : (
                <>
                  <HStack gap={2} vAlign="start"><Icon icon={MapPin} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Giao tận nơi các quận nội thành TP. Hà Nội</Text></HStack>
                  <HStack gap={2} vAlign="start"><Icon icon={Clock} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Nhận đơn mỗi ngày theo khung giờ chọn</Text></HStack>
                  <Link href="/si" color="secondary" isStandalone>Liên hệ báo giá sỉ nhà hàng</Link>
                </>
              )}
            </VStack>
          </Grid>
          <Divider />
          <VStack gap={1}>
            <Text type="supporting" size="sm" color="secondary">© {new Date().getFullYear()} {brand}{legal ? ` · ${legal}` : ""}</Text>
            {site?.legalLine && <Text type="supporting" size="sm" color="secondary">{site.legalLine}</Text>}
          </VStack>
        </VStack>
      </Center>
    </Section>
  );
}

const NAV = [
  { label: "Rau củ quả", href: "/san-pham", match: (p: string) => p.startsWith("/san-pham") },
  { label: "Mua sỉ", href: "/si", match: (p: string) => p === "/si" },
  { label: "Giới thiệu", href: "/trang/gioi-thieu", match: (p: string) => p === "/trang/gioi-thieu" },
];

function MobileBottomNav({ path, acctHref, count }: { path: string; acctHref: string; count: number }) {
  const tabs = [
    { label: "Trang chủ", href: "/", icon: HomeIcon, active: path === "/" },
    { label: "Sản phẩm", href: "/san-pham", icon: Grid2X2, active: path.startsWith("/san-pham") },
    { label: "Mua sỉ", href: "/si", icon: Store, active: path === "/si" },
    { label: "Tài khoản", href: acctHref, icon: UserRound, active: path.startsWith("/tai-khoan") || path === "/dang-nhap" || path === "/dang-ky" },
  ];
  return (
    <nav aria-label="Điều hướng nhanh" className="tabbar" {...stylex.props(s.mobileTabBar)}>
      <div {...stylex.props(s.mobileTabGrid)}>
        {tabs.map((t) => (
          <RouterLink
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            {...stylex.props(s.mobileTabItem, t.active && s.mobileTabActive)}
          >
            <Icon icon={t.icon} size="sm" color={t.active ? "accent" : "secondary"} />
            <span>{t.label}</span>
          </RouterLink>
        ))}
      </div>
      {count > 0 && <span aria-hidden="true" style={{ display: "none" }} />}
    </nav>
  );
}

export function ShopFrame({ children }: { children: ReactNode }) {
  const mobile = useMobile();
  const site = useSite();
  const { me } = useAuth();
  const cart = useCart();
  const district = useDistrict();
  const loc = useLocation();
  const path = loc.split("?")[0].replace(/\/+$/, "") || "/";
  const [pick, setPick] = useState(false);
  const [pickLoaded, setPickLoaded] = useState(false);
  const openDistrict = () => { setPickLoaded(true); setPick(true); };
  const brand = brandName(site);
  const count = cart.length;
  const acctHref = me ? "/tai-khoan" : "/dang-nhap";
  const acctLabel = me ? "Tài khoản của tôi" : "Đăng nhập";
  const deliverLabel = `Giao đến ${district || "chưa chọn khu vực"}, bấm để đổi`;
  // Ẩn thanh điều hướng đáy ở màn thanh toán / theo dõi đơn để tập trung đặt hàng, tránh chạm nhầm hoặc che nút.
  const showBottomNav = mobile && path !== "/thanh-toan" && !path.startsWith("/track/");
  useEffect(() => {
    document.documentElement.style.scrollPaddingBottom = showBottomNav ? "80px" : "";
    return () => { document.documentElement.style.scrollPaddingBottom = ""; };
  }, [showBottomNav]);
  return (
    <VStack gap={0}>
      <Section variant="transparent" padding={0} paddingBlock={2} paddingInline={4} xstyle={s.band}>
        <HStack hAlign="center" vAlign="center" gap={2} wrap="wrap">
          <Icon icon={Truck} size="sm" color="inherit" />
          <Text type="supporting" size="sm" color="inherit" textWrap="balance">
            {mobile ? "Giao trong ngày tại Hà Nội · Cân đúng ký" : `Giao trong ngày tại Hà Nội · Cân đúng ký, thiếu hoàn chênh${site?.hours ? ` · Mở cửa ${site.hours}` : ""}`}
          </Text>
        </HStack>
      </Section>
      <Section variant="transparent" padding={0} xstyle={s.header} role="banner">
        <Center>
          <HStack gap={mobile ? 2 : 3} vAlign="center" hAlign="between" width="100%" maxWidth={1200} paddingBlock={2} paddingInline={mobile ? 4 : 5}>
            <HStack gap={4} vAlign="center">
              <Link href="/" aria-label={`${brand} — trang chủ`} isStandalone>
                <HStack gap={2} vAlign="center">
                  <img src="/logo-256.webp" width={mobile ? 34 : 40} height={mobile ? 34 : 40} alt="" />
                  <Heading level={2} xstyle={s.nowrap}>{brand}</Heading>
                </HStack>
              </Link>
              {!mobile && (
                <HStack gap={1} role="navigation" aria-label="Điều hướng chính">
                  {NAV.map((n) => <Button key={n.href} label={n.label} variant={n.match(path) ? "secondary" : "ghost"} href={n.href} aria-current={n.match(path) ? "page" : undefined} />)}
                </HStack>
              )}
            </HStack>
            {mobile ? (
              <HStack gap={1} vAlign="center">
                <Button label={deliverLabel} variant="ghost" isIconOnly icon={<Icon icon={MapPin} color={district ? "accent" : undefined} />} onClick={openDistrict} />
                <Button label="Tìm kiếm" variant="ghost" isIconOnly icon={<Icon icon={Search} />} href="/san-pham?tim=1" />
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" isIconOnly={count === 0} icon={<Icon icon={ShoppingBasket} />}>{count > 0 ? String(count) : undefined}</Button>
              </HStack>
            ) : (
              <HStack gap={2} vAlign="center">
                <Button label="Tìm rau, củ, quả" variant="secondary" icon={<Icon icon={Search} />} href="/san-pham?tim=1">Tìm rau, củ, quả…</Button>
                <Button label={deliverLabel} variant="ghost" icon={<Icon icon={MapPin} color={district ? "accent" : undefined} />} onClick={openDistrict}>{district || "Chọn khu vực"}</Button>
                <Button label={acctLabel} variant="ghost" icon={<Icon icon={UserRound} />} href={acctHref}>{me ? me.fullName.split(" ").slice(-1)[0] : "Đăng nhập"}</Button>
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" icon={<Icon icon={ShoppingBasket} />} endContent={count > 0 ? <Badge label={String(count)} variant="warning" /> : undefined}>Giỏ hàng</Button>
              </HStack>
            )}
          </HStack>
        </Center>
      </Section>
      {children}
      <ShopFooter padBottom={showBottomNav} />
      {showBottomNav && <MobileBottomNav path={path} acctHref={acctHref} count={count} />}
      {pickLoaded && <Suspense fallback={null}><I18nLazy><Extras open={pick} onClose={() => setPick(false)} /></I18nLazy></Suspense>}
    </VStack>
  );
}
