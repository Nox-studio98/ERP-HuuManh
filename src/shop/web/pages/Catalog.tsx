import { useEffect, useMemo, useState } from "react";
import { VStack, HStack, Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Switch } from "@astryxdesign/core/Switch";
import { Token } from "@astryxdesign/core/Token";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Divider } from "@astryxdesign/core/Divider";
import { SlidersHorizontal } from "lucide-react";
import { api, type Card, type Home } from "../lib/api";
import { money } from "../lib/format";
import { navigate, useQuery, usePageMeta } from "../lib/router";
import { useSite } from "../lib/site";
import { Crumbs, Empty, ErrorBox, Loading, Notice, Page, ProductCard, useAsync, useMobile } from "../kit";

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

function applyPf(items: Card[], f: Pf, inStock: boolean) {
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

  const [items, setItems] = useState<Card[]>([]);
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
    api<{ items: Card[]; nextCursor: string | null }>(url()).then(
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
      const r = await api<{ items: Card[]; nextCursor: string | null }>(url(next));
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

  const filters = (
    <VStack gap={5}>
      <RadioList label="Nhóm hàng" value={groupId || "all"} onChange={(v) => set("groupId", v === "all" ? "" : v)}>
        <RadioListItem value="all" label="Tất cả" />
        {chipGroups.map((g) => <RadioListItem key={g.id} value={String(g.id)} label={g.name} />)}
      </RadioList>
      {origins.length > 1 && (
        <>
          <Divider />
          <CheckboxList label="Xuất xứ" value={pf.origins} onChange={(v) => setPf((f) => ({ ...f, origins: v }))}>
            {origins.map((o) => <CheckboxListItem key={o} value={o} label={o} endContent={<Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{items.filter((p) => (p.origin ?? "Khác") === o).length}</Text>} />)}
          </CheckboxList>
        </>
      )}
      <Divider />
      <RadioList label="Giá mỗi đơn vị" value={pf.price != null ? String(pf.price) : "none"} onChange={(v) => setPf((f) => ({ ...f, price: v === "none" ? null : Number(v), pmin: "", pmax: "" }))}>
        <RadioListItem value="none" label="Mọi mức giá" />
        {PRICES.map((r, i) => <RadioListItem key={r.t} value={String(i)} label={r.t} />)}
      </RadioList>
      <HStack gap={2} vAlign="center">
        <TextInput label="Giá thấp nhất" isLabelHidden placeholder="Từ" inputMode="numeric" value={pf.pmin} onChange={(v) => setPf((f) => ({ ...f, pmin: v.replace(/\D/g, ""), price: null }))} />
        <Text color="secondary">–</Text>
        <TextInput label="Giá cao nhất" isLabelHidden placeholder="Đến" inputMode="numeric" value={pf.pmax} onChange={(v) => setPf((f) => ({ ...f, pmax: v.replace(/\D/g, ""), price: null }))} />
      </HStack>
      <Divider />
      <Switch label="Chỉ hiện còn hàng" value={inStock} onChange={setInStock} />
    </VStack>
  );

  const toolbar = (
    <VStack gap={3}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <TextInput label="Tìm trong cửa hàng" isLabelHidden type="search" placeholder="Tìm rau, củ, quả…" value={term} onChange={setTerm} onEnter={() => set("q", term.trim())} hasClear width={mobile ? "100%" : 360} enterKeyHint="search" />
        {mobile && <Button label={`Bộ lọc${nFilters ? ` (${nFilters})` : ""}`} icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} />}
        <Selector label="Sắp xếp" isLabelHidden variant="secondary" value={sort} onChange={(v) => set("sort", !v || v === "popular" ? "" : v)} options={SORTS} />
      </HStack>
      {nFilters > 0 && (
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text type="supporting" size="sm" color="secondary">Đang lọc:</Text>
          {groupId && gName && <Token label={`Nhóm: ${gName}`} onRemove={() => set("groupId", "")} />}
          {pf.origins.map((o) => <Token key={o} label={o} onRemove={() => setPf((f) => ({ ...f, origins: f.origins.filter((x) => x !== o) }))} />)}
          {hasPrice && <Token label={`Giá: ${pf.price != null ? PRICES[pf.price].t : `${pf.pmin ? money(Number(pf.pmin)) : "…"} – ${pf.pmax ? money(Number(pf.pmax)) : "…"}`}`} onRemove={() => setPf((f) => ({ ...f, price: null, pmin: "", pmax: "" }))} />}
          {inStock && <Token label="Còn hàng" onRemove={() => setInStock(false)} />}
          <Button label="Xoá bộ lọc" variant="ghost" size="sm" onClick={clearAll} />
        </HStack>
      )}
    </VStack>
  );

  const grid = (
    <VStack gap={5}>
      {toolbar}
      {state.loading ? <Loading /> : state.error && !items.length ? <ErrorBox error={state.error} onRetry={() => setTick((t) => t + 1)} /> : shown.length === 0 ? (
        <Empty title={q ? `Không tìm thấy “${q}”` : "Chưa có sản phẩm phù hợp"} actions={<Button label="Xem tất cả" href="/san-pham" onClick={clearAll} />}>Thử từ khoá khác, bỏ bớt bộ lọc hoặc xem tất cả sản phẩm.</Empty>
      ) : (
        <>
          <Grid columns={{ minWidth: mobile ? 150 : 230, max: 3 }} gap={mobile ? 3 : 5}>
            {shown.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} />)}
          </Grid>
          {!!state.error && <Notice kind="err">Chưa tải thêm được, vui lòng thử lại.</Notice>}
          {next && <HStack hAlign="center"><Button label="Xem thêm" variant="secondary" isLoading={state.more} onClick={more} /></HStack>}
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
        <Layout height="auto" start={<LayoutPanel width={260} aria-label="Bộ lọc">{filters}</LayoutPanel>} content={<LayoutContent isScrollable={false}>{grid}</LayoutContent>} />
      )}
      <BottomSheet isOpen={sheet} onOpenChange={setSheet} label="Bộ lọc">
        <VStack gap={5}>
          <Heading level={3}>Bộ lọc</Heading>
          {filters}
          <HStack gap={3}>
            <Button label="Xoá lọc" variant="secondary" size="lg" onClick={clearAll} />
            <Button label={`Xem ${shown.length} sản phẩm`} variant="primary" size="lg" onClick={() => setSheet(false)} />
          </HStack>
        </VStack>
      </BottomSheet>
    </Page>
  );
}
