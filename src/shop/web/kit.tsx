// Bộ khung và thành phần dùng chung của website Rau Huy Hùng. Chỉ dùng component Astryx (nguồn: concept ax-shop).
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
import { Search, ShoppingBasket, UserRound, MapPin, Truck, Phone, Mail, Leaf, QrCode, Banknote, Plus, Minus, Check, Copy, TriangleAlert, Clock, Info, CircleCheck } from "lucide-react";
import { ApiError, errMsg, type Card as ProductData } from "./lib/api";
import { money, num, unitName } from "./lib/format";
import { navigate, useLocation, useQuery } from "./lib/router";
import { brandName, useSite } from "./lib/site";
import { cartActions, prefs, stepInUnit, useAuth, useCart, useDistrict, type CartItem } from "./lib/store";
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

export function Loading({ label = "Đang tải…" }: { label?: string }) {
  return (
    <HStack gap={3} hAlign="center" vAlign="center" paddingBlock={8} role="status">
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

/** Thông báo trong trang: info / warn / err / ok (nhẹ, không dùng Banner của Astryx để giữ bundle nhỏ). */
export function Notice({ kind = "info", title, children }: { kind?: "info" | "warn" | "err" | "ok"; title?: ReactNode; children?: ReactNode }) {
  const v = ({ info: "blue", warn: "yellow", err: "red", ok: "green" } as const)[kind];
  const ic = ({ info: Info, warn: TriangleAlert, err: TriangleAlert, ok: CircleCheck } as const)[kind];
  return (
    <Card variant={v} padding={4} role={kind === "err" ? "alert" : "status"}>
      <HStack gap={3} vAlign="start">
        <Icon icon={ic} />
        <VStack gap={0.5}>
          {title && <Text weight="semibold">{title}</Text>}
          {children && <Text>{children}</Text>}
        </VStack>
      </HStack>
    </Card>
  );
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

/* ---------- thẻ sản phẩm ---------- */
export function ProductCard({ p, eager }: { p: ProductData; eager?: boolean }) {
  const compact = useMobile();
  const soldOut = !p.inStock;
  const unit = unitName(p.baseUnit);
  const addLabel = soldOut ? `${p.name} tạm hết hàng` : `Thêm ${p.name} vào giỏ`;
  return (
    <ClickableCard label={`${p.name}, ${money(p.price)} một ${unit}`} href={`/san-pham/${encodeURIComponent(p.slug)}`} padding={compact ? 2 : 3} data-testid="product-card">
      <VStack gap={compact ? 2 : 3}>
        <Img src={p.imageUrl} alt="" ratio={compact ? 1 : 5 / 4} eager={eager} />
        <VStack gap={1}>
          {p.origin && (
            <HStack gap={1} vAlign="center">
              <Icon icon={MapPin} size="xsm" color="secondary" />
              <Text type="supporting" size="xsm" color="secondary" maxLines={1}>{p.origin}</Text>
            </HStack>
          )}
          <Heading level={3} maxLines={2} data-testid="product-name">{p.name}</Heading>
        </VStack>
        <HStack gap={1} wrap="wrap">
          {soldOut && <Badge label="Tạm hết" variant="warning" />}
          {p.sellByWeight && !soldOut && <Badge label="Cân theo ký" variant="neutral" />}
        </HStack>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={1} vAlign="end" wrap="wrap">
            <Text type={compact ? "body" : "large"} weight="bold" hasTabularNumbers data-testid="price">{money(p.price)}</Text>
            <Text type="supporting" size="sm" color="secondary">/ {unit}</Text>
          </HStack>
          <Button label={addLabel} isIconOnly variant="primary" size="sm" isDisabled={soldOut} icon={<Icon icon={ShoppingBasket} />} tooltip={soldOut ? undefined : "Thêm vào giỏ"} onClick={() => cartActions.add(p)} />
        </HStack>
      </VStack>
    </ClickableCard>
  );
}

/* ---------- số lượng ---------- */
export function Stepper({ item, onChange, allowRemove, size = "md" }: { allowRemove?: boolean; size?: "sm" | "md"; item: Pick<CartItem, "name" | "unit" | "qtyMilli" | "factorMilli" | "stepMilli">; onChange: (qtyMilli: number) => void }) {
  const step = stepInUnit(item);
  const u = unitName(item.unit);
  return (
    <HStack gap={1} vAlign="center" role="group" aria-label={`Số lượng ${item.name}`}>
      <Button label={allowRemove && item.qtyMilli - step <= 0 ? `Bỏ ${item.name} khỏi giỏ` : `Giảm ${num(step / 1000)} ${u}`} variant="secondary" size={size} isIconOnly icon={<Icon icon={Minus} />} onClick={() => onChange(item.qtyMilli - step)} />
      <Text weight="semibold" hasTabularNumbers justify="center" xstyle={s.qty}>{num(item.qtyMilli / 1000)} {u}</Text>
      <Button label={`Tăng ${num(step / 1000)} ${u}`} variant="secondary" size={size} isIconOnly icon={<Icon icon={Plus} />} onClick={() => onChange(item.qtyMilli + step)} />
    </HStack>
  );
}

/** Một dòng "nhãn … số tiền" căn thẳng cột số. */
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

export function CopyButton({ text, what, label }: { text: string; what: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      label={`Sao chép ${what}`}
      variant="secondary"
      size="sm"
      icon={<Icon icon={done ? Check : Copy} />}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); } catch {
          const t = document.createElement("textarea");
          t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
          document.body.appendChild(t); t.select();
          try { document.execCommand("copy"); } catch { /* bỏ qua */ }
          t.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }}
    >{done ? "Đã chép" : label ?? "Chép"}</Button>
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
  return (
    <Center>
      <VStack gap={gap} width="100%" maxWidth={width} padding={5} paddingBlockEnd={8} role="main">{children}</VStack>
    </Center>
  );
}

/* ---------- khung trang ---------- */
const I18nLazy = lazy(() => import("./i18n"));
const Extras = lazy(() => import("./shell-extras"));

function ShopFooter() {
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
  return (
    <Section variant="muted" padding={0} xstyle={s.footer}>
      <Center>
        <VStack gap={6} paddingBlock={8} paddingInline={5} width="100%" maxWidth={1200} role="contentinfo">
          <Grid columns={{ minWidth: 200, max: 4 }} gap={6}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center"><img src="/logo-256.webp" width={48} height={48} alt="" /><Heading level={3}>{brand}</Heading></HStack>
              {site?.tagline && <Text type="supporting" size="sm" color="secondary">{site.tagline}. Cân đúng ký, giao tận nơi.</Text>}
              <HStack gap={2} wrap="wrap">
                <Badge label="COD" variant="neutral" icon={<Icon icon={Banknote} size="xsm" />} />
                <Badge label="VietQR" variant="neutral" icon={<Icon icon={QrCode} size="xsm" />} />
              </HStack>
            </VStack>
            {col("Mua sắm", [["Tất cả sản phẩm", "/san-pham"], ["Giỏ hàng", "/gio-hang"], ["Theo dõi đơn", "/tai-khoan/don-hang"], ["Khách sỉ, nhà hàng", "/si"], ["Nhà cung cấp", "/ncc"]])}
            {(site?.footerPages?.length ?? 0) > 0 && col("Chính sách", site!.footerPages.map((p) => [p.title, `/trang/${p.slug}`] as [string, string]))}
            <VStack gap={2}>
              <Text type="label" weight="semibold">Liên hệ</Text>
              {site?.hotline && <HStack gap={2} vAlign="center"><Icon icon={Phone} size="sm" color="secondary" /><Link href={`tel:${tel}`} color="secondary" isStandalone>{site.hotline}</Link></HStack>}
              {site?.zalo && <HStack gap={2} vAlign="center"><Icon icon={Phone} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Zalo {site.zalo}</Text></HStack>}
              {site?.email && <HStack gap={2} vAlign="center"><Icon icon={Mail} size="sm" color="secondary" /><Link href={`mailto:${site.email}`} color="secondary" isStandalone>{site.email}</Link></HStack>}
              {site?.address && <HStack gap={2} vAlign="start"><Icon icon={MapPin} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">{site.address}</Text></HStack>}
              {site?.hours && <HStack gap={2} vAlign="start"><Icon icon={Clock} size="sm" color="secondary" /><Text type="supporting" size="sm" color="secondary">Mở cửa {site.hours}</Text></HStack>}
              {social.map((x) => <Link key={x.href} href={x.href} target="_blank" rel="noopener noreferrer nofollow" color="secondary" isStandalone>{x.label}</Link>)}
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

export function ShopFrame({ children }: { children: ReactNode }) {
  const mobile = useMobile();
  const site = useSite();
  const { me } = useAuth();
  const cart = useCart();
  const district = useDistrict();
  const loc = useLocation();
  const path = loc.split("?")[0].replace(/\/+$/, "") || "/";
  const [pick, setPick] = useState(false);
  const brand = brandName(site);
  const count = cart.length;
  const acctHref = me ? "/tai-khoan" : "/dang-nhap";
  const acctLabel = me ? "Tài khoản của tôi" : "Đăng nhập";
  const deliverLabel = `Giao đến ${district || "chưa chọn khu vực"}, bấm để đổi`;
  return (
    <VStack gap={0}>
      <Section variant="transparent" padding={0} paddingBlock={2} paddingInline={4} xstyle={s.band}>
        <HStack hAlign="center" vAlign="center" gap={2} wrap="wrap">
          <Icon icon={Truck} size="sm" color="inherit" />
          <Text type="supporting" size="sm" color="inherit" textWrap="balance">
            {mobile ? "Giao trong ngày tại Hà Nội" : `Giao trong ngày tại Hà Nội · Cân đúng ký, thiếu hoàn chênh${site?.hours ? ` · Mở cửa ${site.hours}` : ""}`}
          </Text>
        </HStack>
      </Section>
      <Section variant="transparent" padding={0} xstyle={s.header} role="banner">
        <Center>
          <HStack gap={3} vAlign="center" hAlign="between" width="100%" maxWidth={1200} paddingBlock={2} paddingInline={5}>
            <HStack gap={4} vAlign="center">
              <Link href="/" aria-label={`${brand} — trang chủ`} isStandalone>
                <HStack gap={2} vAlign="center"><img src="/logo-256.webp" width={40} height={40} alt="" />{!mobile && <Heading level={2} xstyle={s.nowrap}>{brand}</Heading>}</HStack>
              </Link>
              {!mobile && (
                <HStack gap={1} role="navigation" aria-label="Điều hướng chính">
                  {NAV.map((n) => <Button key={n.href} label={n.label} variant={n.match(path) ? "secondary" : "ghost"} href={n.href} aria-current={n.match(path) ? "page" : undefined} />)}
                </HStack>
              )}
            </HStack>
            {mobile ? (
              <HStack gap={1} vAlign="center">
                <Button label={deliverLabel} variant="ghost" isIconOnly icon={<Icon icon={MapPin} />} onClick={() => setPick(true)} />
                <Button label="Tìm kiếm" variant="ghost" isIconOnly icon={<Icon icon={Search} />} href="/san-pham?tim=1" />
                <Button label={acctLabel} variant="ghost" isIconOnly icon={<Icon icon={UserRound} />} href={acctHref} />
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" isIconOnly={count === 0} icon={<Icon icon={ShoppingBasket} />}>{count > 0 ? String(count) : undefined}</Button>
              </HStack>
            ) : (
              <HStack gap={2} vAlign="center">
                <Button label="Tìm rau, củ, quả" variant="secondary" icon={<Icon icon={Search} />} href="/san-pham?tim=1">Tìm rau, củ, quả…</Button>
                <Button label={deliverLabel} variant="ghost" icon={<Icon icon={MapPin} />} onClick={() => setPick(true)}>{district || "Chọn khu vực"}</Button>
                <Button label={acctLabel} variant="ghost" icon={<Icon icon={UserRound} />} href={acctHref}>{me ? me.fullName.split(" ").slice(-1)[0] : "Đăng nhập"}</Button>
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" icon={<Icon icon={ShoppingBasket} />} endContent={count > 0 ? <Badge label={String(count)} variant="warning" /> : undefined}>Giỏ hàng</Button>
              </HStack>
            )}
          </HStack>
        </Center>
      </Section>
      {children}
      <ShopFooter />
      {pick && <Suspense fallback={null}><I18nLazy><Extras open={pick} onClose={() => setPick(false)} /></I18nLazy></Suspense>}
    </VStack>
  );
}
