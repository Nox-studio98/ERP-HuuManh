import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { api, type Card as ProductData, type Home } from "../lib/api";
import { money } from "../lib/format";
import { navigate, useQuery, usePageMeta } from "../lib/router";
import { useSite } from "../lib/site";
import { s, Crumbs, Empty, ErrorBox, Page, ProductCard, useAsync, useMobile } from "../kit";
import { Notice } from "../kit-more";
import { Field } from "../kit-field";
import { SkProductGrid } from "../kit-skeleton";

const FilterSheet = lazy(() => import("./FilterSheet"));

const SORTS = [
  { value: "popular", label: "Nổi bật" },
  { value: "new", label: "Mới về" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
];
const PRICES = [
  { t: "Dưới 100.000đ", min: 0, max: 100000 },
  { t: "100.000đ – 150.000đ", min: 100000, max: 150000 },
  { t: "150.000đ – 200.000đ", min: 150000, max: 200000 },
  { t: "Trên 200.000đ", min: 200000, max: Infinity },
];

type Pf = { origins: string[]; price: number | null; pmin: string; pmax: string };
const NO_PF: Pf = { origins: [], price: null, pmin: "", pmax: "" };

function applyPf(items: ProductData[], f: Pf, inStock: boolean) {
  const lo = f.price != null ? PRICES[f.price].min : f.pmin ? Number(f.pmin.replace(/\D/g, "")) : 0;
  const hi = f.price != null ? PRICES[f.price].max : f.pmax ? Number(f.pmax.replace(/\D/g, "")) : Infinity;
  return items.filter((p) => (!inStock || p.inStock) && (!f.origins.length || f.origins.includes(p.origin ?? "Khác")) && p.price >= lo && p.price < (hi || Infinity));
}

export function Catalog() {
  const mobile = useMobile();
  const qs = useQuery();
  const q = qs.get("q") ?? "";
  const groupId = qs.get("groupId") ?? "";
  const sort = qs.get("sort") ?? "popular";
  const [inStock, setInStock] = useState(false);
  const [pf, setPf] = useState<Pf>(NO_PF);
  const [sheet, setSheet] = useState(false);
  const groups = useAsync(() => api<Home>("/home").then((h) => h.groups), []);
  const site = useSite();
  const chipGroups = site?.menu.length ? site.menu.map((m) => ({ id: m.groupId, name: m.label })) : groups.data ?? [];
  const gName = chipGroups.find((g) => String(g.id) === groupId)?.name ?? groups.data?.find((g) => String(g.id) === groupId)?.name;
  usePageMeta(q ? `Tìm “${q}”` : gName ?? "Tất cả rau củ quả", q ? `Kết quả tìm kiếm “${q}” tại cửa hàng` : `Mua ${gName ?? "rau củ quả"} tươi, giao tận nhà tại TP. Hà Nội.`);

  const [items, setItems] = useState<ProductData[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: unknown; more: boolean }>({ loading: true, error: null, more: false });
  const url = (cursor?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (groupId) p.set("groupId", groupId);
    if (sort !== "popular") p.set("sort", sort);
    if (cursor) p.set("cursor", cursor);
    return "/products" + (p.size ? "?" + p : "");
  };
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ loading: true, error: null, more: false });
    api<{ items: ProductData[]; nextCursor: string | null }>(url()).then(
      (r) => { if (live) { setItems(r.items); setNext(r.nextCursor); setState({ loading: false, error: null, more: false }); } },
      (e) => live && setState({ loading: false, error: e, more: false }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, groupId, sort, tick]);
  useEffect(() => { setPf(NO_PF); }, [q, groupId]);
  const more = async () => {
    if (!next) return;
    setState((x) => ({ ...x, more: true }));
    try {
      const r = await api<{ items: ProductData[]; nextCursor: string | null }>(url(next));
      setItems((a) => [...a, ...r.items]);
      setNext(r.nextCursor);
      setState((x) => ({ ...x, more: false }));
    } catch (e) { setState((x) => ({ ...x, more: false, error: e })); }
  };
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(location.search);
    if (v) p.set(k, v); else p.delete(k);
    navigate(`/san-pham${p.size ? "?" + p : ""}`, true);
  };
  const origins = useMemo(() => [...new Set(items.map((p) => p.origin ?? "Khác"))].sort((a, b) => a.localeCompare(b, "vi")), [items]);
  const shown = applyPf(items, pf, inStock);
  const hasPrice = pf.price != null || !!pf.pmin || !!pf.pmax;
  const nFilters = (groupId ? 1 : 0) + pf.origins.length + (hasPrice ? 1 : 0) + (inStock ? 1 : 0);
  const clearAll = () => { setPf(NO_PF); setInStock(false); if (groupId) set("groupId", ""); };
  const title = q ? `Kết quả cho “${q}”` : gName ?? "Rau củ quả tươi";
  const [term, setTerm] = useState(q);
  useEffect(() => setTerm(q), [q]);

  const chip = (label: string, on: boolean, onClick: () => void, extra?: string) => (
    <Button key={label} label={extra ? `${label} (${extra})` : label} size="sm" variant={on ? "primary" : "secondary"} aria-pressed={on} onClick={onClick} />
  );
  const filters = (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center">
        <Text weight="semibold">Bộ lọc tìm kiếm</Text>
        {nFilters > 0 && <Button label="Xoá hết" variant="ghost" size="sm" onClick={clearAll} />}
      </HStack>
      <Divider />
      <VStack gap={2} role="group" aria-label="Nhóm hàng">
        <Text type="label" weight="semibold">Nhóm hàng</Text>
        <HStack gap={2} wrap="wrap">
          {chip("Tất cả", !groupId, () => set("groupId", ""))}
          {chipGroups.map((g) => chip(g.name, String(g.id) === groupId, () => set("groupId", String(g.id))))}
        </HStack>
      </VStack>
      {origins.length > 1 && (
        <>
          <Divider />
          <VStack gap={2} role="group" aria-label="Xuất xứ">
            <Text type="label" weight="semibold">Xuất xứ</Text>
            <HStack gap={2} wrap="wrap">
              {origins.map((o) => chip(o, pf.origins.includes(o), () => setPf((f) => ({ ...f, origins: f.origins.includes(o) ? f.origins.filter((x) => x !== o) : [...f.origins, o] })), String(items.filter((p) => (p.origin ?? "Khác") === o).length)))}
            </HStack>
          </VStack>
        </>
      )}
      <Divider />
      <VStack gap={2} role="group" aria-label="Giá mỗi đơn vị">
        <Text type="label" weight="semibold">Giá mỗi đơn vị</Text>
        <Grid columns={2} gap={2}>
          {PRICES.map((r, i) => (
            <Button
              key={r.t}
              label={r.t}
              size="sm"
              width="100%"
              variant={pf.price === i ? "primary" : "secondary"}
              aria-pressed={pf.price === i}
              onClick={() => setPf((f) => ({ ...f, price: f.price === i ? null : i, pmin: "", pmax: "" }))}
            />
          ))}
        </Grid>
        <HStack gap={2} vAlign="center">
          <Field label="Giá thấp nhất" placeholder="Từ" inputMode="numeric" value={pf.pmin} onChange={(v) => setPf((f) => ({ ...f, pmin: v.replace(/\D/g, ""), price: null }))} />
          <Text color="secondary">–</Text>
          <Field label="Giá cao nhất" placeholder="Đến" inputMode="numeric" value={pf.pmax} onChange={(v) => setPf((f) => ({ ...f, pmax: v.replace(/\D/g, ""), price: null }))} />
        </HStack>
      </VStack>
      <Divider />
      {chip("Chỉ hiện còn hàng", inStock, () => setInStock(!inStock))}
    </VStack>
  );

  const toolbar = (
    <Card padding={mobile ? 3 : 4} xstyle={s.filterPanel}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <Field label="Tìm trong cửa hàng" type="search" placeholder="Tìm rau, củ, quả…" startIcon={<Icon icon={Search} />} value={term} onChange={setTerm} onEnter={() => set("q", term.trim())} autoFocus={!!qs.get("tim")} width={mobile ? "100%" : 320} enterKeyHint="search" />
          <HStack gap={2} vAlign="center" wrap="wrap">
            {mobile && <Button label={`Bộ lọc${nFilters ? ` (${nFilters})` : ""}`} variant="secondary" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} />}
            <HStack gap={1} wrap="wrap" role="group" aria-label="Sắp xếp">
              {SORTS.map((o) => <Button key={o.value} label={o.label} size="sm" variant={sort === o.value ? "primary" : "ghost"} aria-pressed={sort === o.value} onClick={() => set("sort", o.value === "popular" ? "" : o.value)} />)}
            </HStack>
          </HStack>
        </HStack>
        {chipGroups.length > 0 && (
          <div {...stylex.props(s.chipScroll)} role="group" aria-label="Chọn nhanh nhóm hàng">
            <Button label="Tất cả" size="sm" variant={!groupId ? "primary" : "secondary"} xstyle={s.nowrap} aria-pressed={!groupId} onClick={() => set("groupId", "")} />
            {chipGroups.map((g) => (
              <Button key={g.id} label={g.name} size="sm" variant={String(g.id) === groupId ? "primary" : "secondary"} xstyle={s.nowrap} aria-pressed={String(g.id) === groupId} onClick={() => set("groupId", String(g.id))} />
            ))}
          </div>
        )}
        {nFilters > 0 && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" size="sm" color="secondary">Đang lọc:</Text>
            {groupId && gName && <Button label={`Bỏ lọc nhóm ${gName}`} size="sm" variant="secondary" icon={<Icon icon={X} />} onClick={() => set("groupId", "")}>{gName}</Button>}
            {pf.origins.map((o) => <Button key={o} label={`Bỏ lọc ${o}`} size="sm" variant="secondary" icon={<Icon icon={X} />} onClick={() => setPf((f) => ({ ...f, origins: f.origins.filter((x) => x !== o) }))}>{o}</Button>)}
            {hasPrice && <Button label="Bỏ lọc giá" size="sm" variant="secondary" icon={<Icon icon={X} />} onClick={() => setPf((f) => ({ ...f, price: null, pmin: "", pmax: "" }))}>{`Giá: ${pf.price != null ? PRICES[pf.price].t : `${pf.pmin ? money(Number(pf.pmin)) : "…"} – ${pf.pmax ? money(Number(pf.pmax)) : "…"}`}`}</Button>}
            {inStock && <Button label="Bỏ lọc còn hàng" size="sm" variant="secondary" icon={<Icon icon={X} />} onClick={() => setInStock(false)}>Còn hàng</Button>}
            <Button label="Xoá bộ lọc" variant="ghost" size="sm" onClick={clearAll} />
          </HStack>
        )}
      </VStack>
    </Card>
  );

  const grid = (
    <VStack gap={5}>
      {toolbar}
      {state.loading ? <SkProductGrid count={6} columns={{ minWidth: mobile ? 150 : 230, max: 3 }} /> : state.error && !items.length ? <ErrorBox error={state.error} onRetry={() => setTick((t) => t + 1)} /> : shown.length === 0 ? (
        <Card padding={6} xstyle={s.filterPanel}>
          <Empty title={q ? `Không tìm thấy “${q}”` : "Chưa có sản phẩm phù hợp"} actions={<Button label="Xem tất cả" variant="primary" href="/san-pham" onClick={clearAll} />}>Thử từ khoá khác, bỏ bớt bộ lọc hoặc xem tất cả sản phẩm.</Empty>
        </Card>
      ) : (
        <>
          <Grid columns={{ minWidth: mobile ? 150 : 230, max: 3 }} gap={mobile ? 3 : 5}>
            {shown.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} />)}
          </Grid>
          {!!state.error && <Notice kind="err">Chưa tải thêm được, vui lòng thử lại.</Notice>}
          {next && <HStack hAlign="center"><Button label="Xem thêm sản phẩm" variant="secondary" isLoading={state.more} onClick={more} /></HStack>}
        </>
      )}
    </VStack>
  );

  return (
    <Page gap={6}>
      <VStack gap={3}>
        <Crumbs items={[{ label: "Trang chủ", href: "/" }, ...(gName || q ? [{ label: "Sản phẩm", href: "/san-pham" }, { label: q ? `Tìm “${q}”` : gName! }] : [{ label: "Sản phẩm" }])]} />
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          <Text color="secondary" role="status">{state.loading ? "Đang tải…" : `${shown.length} sản phẩm${next ? "+" : ""} · giá theo đơn vị bán, hàng cân chốt theo cân thực tế`}</Text>
        </VStack>
      </VStack>
      {mobile ? grid : (
        <Grid columns={2} gap={6} xstyle={s.filterCols} align="start">
          <VStack gap={0} xstyle={s.sticky} aria-label="Bộ lọc" role="complementary">
            <Card padding={5} xstyle={s.filterPanel}>{filters}</Card>
          </VStack>
          {grid}
        </Grid>
      )}
      {sheet && <Suspense fallback={null}><FilterSheet onClose={() => setSheet(false)} onClear={clearAll} count={shown.length}>{filters}</FilterSheet></Suspense>}
    </Page>
  );
}
