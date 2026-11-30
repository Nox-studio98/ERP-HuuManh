// Bộ khung và thành phần dùng chung của website Rau Huy Hùng. Chỉ dùng component Astryx (nguồn: concept ax-shop).
import * as stylex from "@stylexjs/stylex";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { TopNav, TopNavHeading, TopNavItem } from "@astryxdesign/core/TopNav";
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
import { Selector } from "@astryxdesign/core/Selector";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Spinner } from "@astryxdesign/core/Spinner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Token } from "@astryxdesign/core/Token";
import { Search, ShoppingBasket, UserRound, MapPin, Truck, Phone, Mail, Leaf, QrCode, Banknote, Plus, Minus, Check, Copy, TriangleAlert, Clock } from "lucide-react";
import { ApiError, errMsg, type Card as ProductData } from "./lib/api";
import { money, num, unitName } from "./lib/format";
import { useDistricts } from "./lib/geo";
import { navigate, useLocation, useQuery } from "./lib/router";
import { brandName, useSite } from "./lib/site";
import { cartActions, prefs, stepInUnit, useAuth, useCart, useDistrict, type CartItem } from "./lib/store";
import { s } from "./styles";

export { s };
export const useMobile = () => useMediaQuery("(max-width: 767px)");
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
    <HStack gap={3} hAlign="center" vAlign="center" paddingBlock={8}>
      <Spinner label={label} />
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

/** Thông báo trong trang: info / warn / err / ok. */
export function Notice({ kind = "info", title, children }: { kind?: "info" | "warn" | "err" | "ok"; title?: ReactNode; children?: ReactNode }) {
  const status = ({ info: "info", warn: "warning", err: "error", ok: "success" } as const)[kind];
  return <Banner status={status} title={title ?? children} description={title ? children : undefined} collapsible={false} />;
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
    <ClickableCard label={`${p.name}, ${money(p.price)} một ${unit}`} href={`/san-pham/${encodeURIComponent(p.slug)}`} padding={compact ? 2 : 3}>
      <VStack gap={compact ? 2 : 3}>
        <Img src={p.imageUrl} alt="" ratio={compact ? 1 : 5 / 4} eager={eager} />
        <VStack gap={1}>
          {p.origin && (
            <HStack gap={1} vAlign="center">
              <Icon icon={MapPin} size="xsm" color="secondary" />
              <Text type="supporting" size="xsm" color="secondary" maxLines={1}>{p.origin}</Text>
            </HStack>
          )}
          <Heading level={3} maxLines={2}>{p.name}</Heading>
        </VStack>
        <HStack gap={1} wrap="wrap">
          {soldOut && <Badge label="Tạm hết" variant="warning" />}
          {p.sellByWeight && !soldOut && <Token label="Cân theo ký" />}
        </HStack>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={1} vAlign="end" wrap="wrap">
            <Text type={compact ? "body" : "large"} weight="bold" hasTabularNumbers>{money(p.price)}</Text>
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
      label={done ? "Đã chép" : label ?? `Sao chép ${what}`}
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
    />
  );
}

export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <Breadcrumbs variant="supporting">
      {items.map((i, k) => <BreadcrumbItem key={k} href={i.href}>{i.label}</BreadcrumbItem>)}
    </Breadcrumbs>
  );
}

/** Nội dung trang: cột 1200, đệm đều. */
export function Page({ children, width = 1200, gap = 8 }: { children: ReactNode; width?: number; gap?: 4 | 5 | 6 | 8 | 10 }) {
  return (
    <Layout height="auto" contentWidth={width} content={<LayoutContent role="main" padding={5} isScrollable={false}><VStack gap={gap} paddingBlockEnd={8}>{children}</VStack></LayoutContent>} />
  );
}

/* ---------- khung trang ---------- */
function DeliveryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const district = useDistrict();
  const list = useDistricts();
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <VStack gap={4}>
        <Heading level={2}>Giao đến khu vực nào?</Heading>
        <Text color="secondary">Chọn quận/huyện để xem phí giao hàng và khung giờ phù hợp.</Text>
        <Selector label="Quận/huyện" placeholder="Chọn quận/huyện…" value={district || undefined} onChange={(v) => prefs.setDistrict(v ?? "")} options={list.map((d) => ({ value: d, label: d }))} />
        <HStack hAlign="end"><Button label="Xong" variant="primary" onClick={onClose} /></HStack>
      </VStack>
    </Dialog>
  );
}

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
      <Layout height="auto" contentWidth={1200} content={
        <VStack gap={6} paddingBlock={8} paddingInline={5} role="contentinfo">
          <Grid columns={{ minWidth: 200, max: 4 }} gap={6}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center"><img src="/logo-256.webp" width={48} height={48} alt="" /><Heading level={4}>{brand}</Heading></HStack>
              {site?.tagline && <Text type="supporting" size="sm" color="secondary">{site.tagline}. Cân đúng ký, giao tận nơi.</Text>}
              <HStack gap={2} wrap="wrap">
                <Token label="COD" icon={<Icon icon={Banknote} size="xsm" />} />
                <Token label="VietQR" icon={<Icon icon={QrCode} size="xsm" />} />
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
      } />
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
  const q = useQuery();
  const loc = useLocation();
  const path = loc.split("?")[0].replace(/\/+$/, "") || "/";
  const [term, setTerm] = useState(q.get("q") ?? "");
  const [pick, setPick] = useState(false);
  useEffect(() => { if (!path.startsWith("/san-pham")) setTerm(""); }, [path]);
  const brand = brandName(site);
  const count = cart.length;
  const go = () => navigate(`/san-pham${term.trim() ? `?q=${encodeURIComponent(term.trim())}` : ""}`);
  const acctHref = me ? "/tai-khoan" : "/dang-nhap";
  const acctLabel = me ? "Tài khoản của tôi" : "Đăng nhập";
  return (
    <>
      <AppShell
        height="auto"
        variant="section"
        contentPadding={0}
        banner={
          <Section variant="transparent" padding={0} paddingBlock={2} paddingInline={4} xstyle={s.band}>
            <HStack hAlign="center" vAlign="center" gap={2} wrap="wrap">
              <Icon icon={Truck} size="sm" color="inherit" />
              <Text type="supporting" size="sm" color="inherit" textWrap="balance">
                {mobile ? "Giao trong ngày tại Hà Nội" : `Giao trong ngày tại Hà Nội · Cân đúng ký, thiếu hoàn chênh${site?.hours ? ` · Mở cửa ${site.hours}` : ""}`}
              </Text>
            </HStack>
          </Section>
        }
        topNav={
          <TopNav
            label="Điều hướng chính"
            xstyle={s.navInset}
            heading={<TopNavHeading logo={<img src="/logo-256.webp" width={40} height={40} alt="" />} heading={brand} headingHref="/" />}
            startContent={mobile ? undefined : NAV.map((n) => <TopNavItem key={n.href} label={n.label} href={n.href} isSelected={n.match(path)} />)}
            endContent={mobile ? (
              <HStack gap={1} vAlign="center">
                <Button label="Tìm kiếm" variant="ghost" isIconOnly icon={<Icon icon={Search} />} href="/san-pham" />
                <Button label={acctLabel} variant="ghost" isIconOnly icon={<Icon icon={UserRound} />} href={acctHref} />
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" isIconOnly={count === 0} icon={<Icon icon={ShoppingBasket} />}>{count > 0 ? String(count) : undefined}</Button>
              </HStack>
            ) : (
              <HStack gap={2} vAlign="center">
                <TextInput type="search" label="Tìm rau, củ, quả" isLabelHidden placeholder="Tìm rau, củ, quả…" startIcon={<Icon icon={Search} />} value={term} onChange={setTerm} onEnter={go} enterKeyHint="search" width={200} />
                <Button label={`Giao đến ${district || "chưa chọn khu vực"}, bấm để đổi`} variant="ghost" icon={<Icon icon={MapPin} />} onClick={() => setPick(true)}>{district || "Chọn khu vực"}</Button>
                <Button label={acctLabel} variant="ghost" icon={<Icon icon={UserRound} />} href={acctHref}>{me ? me.fullName.split(" ").slice(-1)[0] : "Đăng nhập"}</Button>
                <Button label={`Giỏ hàng, ${count} mặt hàng`} variant="primary" href="/gio-hang" icon={<Icon icon={ShoppingBasket} />} endContent={count > 0 ? <Badge label={String(count)} variant="warning" /> : undefined}>Giỏ hàng</Button>
              </HStack>
            )}
          />
        }
      >
        <VStack gap={0}>
          {children}
          <ShopFooter />
        </VStack>
      </AppShell>
      <DeliveryDialog open={pick} onClose={() => setPick(false)} />
    </>
  );
}

/* ---------- bảng: Table ở máy tính, danh sách thẻ ở điện thoại ---------- */
import { Table } from "@astryxdesign/core/Table";
import { DateInput } from "@astryxdesign/core/DateInput";
export interface Col<T> { key: string; header: string; align?: "start" | "end"; width?: number; renderCell: (r: T) => ReactNode }
export function ResponsiveTable<T extends { [k: string]: any }>({ data, idKey, columns, mobileRow, testId }: { data: T[]; idKey: string; columns: Col<T>[]; mobileRow: (r: T) => ReactNode; testId?: string }) {
  const mobile = useMobile();
  if (mobile) {
    return (
      <VStack gap={3} data-testid={testId}>
        {data.map((r) => <Card key={String(r[idKey])} padding={4}>{mobileRow(r)}</Card>)}
      </VStack>
    );
  }
  return (
    <Card padding={0} data-testid={testId}>
      <Table data={data as any} idKey={idKey} density="balanced" columns={columns as any} />
    </Card>
  );
}

/** Ô chọn ngày (YYYY-MM-DD). */
export function DateField({ label, value, onChange, min, max, isHiddenLabel }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; isHiddenLabel?: boolean }) {
  return <DateInput label={label} isLabelHidden={isHiddenLabel} value={(value || undefined) as any} min={min as any} max={max as any} onChange={(v) => onChange(v ?? "")} />;
}
