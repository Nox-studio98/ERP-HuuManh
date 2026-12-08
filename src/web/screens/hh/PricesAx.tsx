// Màn Giá: Thiết lập giá theo KiotViet (PriceSetup), Rà soát giá (so sánh, giá ≤ vốn), Lịch sử giá.
import { useEffect, useState } from "react";
import { Layout, LayoutHeader, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Search, Download, Pencil } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { downloadCsv } from "../../csv";
import { LineChart } from "../../components/charts";
import { fmtDateTime, unitLabel } from "../../format";
import { useCan } from "../../store";
import { Dot, Modal, Num, pctBp, useNarrow, vnd, type Group, type Product } from "./kit";
import { groupOptions } from "./ProductForm";
import PriceSetup from "./PriceSetup";
import { MoneyBox } from "../../components/money-box";

type PL = { id: number; name: string; active: boolean };

function useLists() {
  const [l, setL] = useState<PL[] | null>(null);
  useEffect(() => { get("/price-lists", undefined, { silent: true }).then((r) => setL(items<PL>(r))).catch(() => setL([])); }, []);
  return { lists: l };
}

export default function PricesAx() {
  const can = useCan();
  const [tab, setTab] = useState("setup");
  const { lists } = useLists();
  const [pend, setPend] = useState(0);
  useEffect(() => { if (can("approvals.decide")) get("/approvals", { status: "pending" }, { silent: true }).then((r) => setPend(items<any>(r).filter((a) => /price/i.test(a.type ?? "")).length)).catch(() => {}); }, []); // eslint-disable-line
  return (
    <Layout height="fill" padding={0} header={
      <LayoutHeader hasDivider padding={0}>
        <VStack gap={3} padding={4} paddingBlockEnd={0}>
          <VStack gap={0.5}><Heading level={1}>Thiết lập giá</Heading><Text type="supporting">Nhiều bảng giá theo thời gian, khách hàng và công thức; sửa giá trực tiếp, nhập xuất Excel</Text></VStack>
          {pend > 0 ? <Banner status="info" title={`${pend} thay đổi giá đang chờ duyệt`} description="Vào mục Duyệt để xử lý." container="section" collapsible={false} /> : null}
          <TabList value={tab} onChange={setTab}><Tab value="setup" label="Thiết lập giá" /><Tab value="compare" label="Rà soát giá" /><Tab value="history" label="Lịch sử" /></TabList>
        </VStack>
      </LayoutHeader>}>
      <LayoutContent padding={0}>
        <VStack gap={4} padding={4}>
          {tab === "setup" ? <PriceSetup /> : null}
          {tab === "compare" ? <Compare lists={lists} canCost={can("prices.view_cost")} canWrite={can("prices.setup")} /> : null}
          {tab === "history" ? <History /> : null}
        </VStack>
      </LayoutContent>
    </Layout>
  );
}

/** So sánh tối đa 5 bảng giá cạnh nhau + rà giá ≤ giá vốn / ≤ giá nhập cuối. Sửa tại ô vẫn đi qua /prices/bulk (duyệt, lịch sử). */
function Compare({ lists, canCost, canWrite }: { lists: PL[] | null; canCost: boolean; canWrite: boolean }) {
  const narrow = useNarrow();
  const [sel, setSel] = useState<string[]>([]);
  const [review, setReview] = useState("");
  const [q, setQ] = useState(""), [groupId, setGroupId] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [data, setData] = useState<any>(null), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  const [cell, setCell] = useState<{ p: any; list: any } | null>(null);
  useEffect(() => { get("/product-groups", undefined, { silent: true }).then((r) => setGroups(items<Group>(r))).catch(() => {}); }, []);
  useEffect(() => { if (lists && !sel.length) setSel(lists.filter((l) => l.active).slice(0, 3).map((l) => String(l.id))); }, [lists]); // eslint-disable-line
  useEffect(() => {
    if (!sel.length) { setData({ lists: [], items: [] }); return; }
    setData(null); setErr(false);
    const t = setTimeout(() => get("/prices/compare", { lists: sel.join(","), review: review || undefined, q: q.trim() || undefined, groupId: groupId ?? undefined, limit: 200 }, { silent: true }).then(setData).catch(() => setErr(true)), 250);
    return () => clearTimeout(t);
  }, [sel.join(","), review, q, groupId, rev]); // eslint-disable-line
  const cols = (data?.lists ?? []) as any[];
  const exportCsv = () => downloadCsv("so-sanh-gia", ["Mã", "Hàng", ...(canCost ? ["Giá vốn BQ", "Giá nhập cuối"] : []), ...cols.map((l) => l.name)], (data?.items ?? []).map((r: any) => [r.sku, r.name, ...(canCost ? [r.avgCost ?? "", r.lastCost ?? ""] : []), ...cols.map((l) => r.prices[l.id] ?? "")]));
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <VStack gap={1}><Text weight="semibold">Bảng giá (tối đa 5)</Text>
          <CheckboxList label="Bảng giá" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.slice(0, 5))} density="compact">
            {(lists ?? []).filter((l) => l.active).map((l) => <CheckboxListItem key={l.id} value={String(l.id)} label={l.name} isDisabled={sel.length >= 5 && !sel.includes(String(l.id))} />)}
          </CheckboxList>
          {sel.length >= 5 ? <Banner status="warning" title="Đã chọn đủ 5 bảng giá" description="Bỏ chọn một bảng để chọn bảng khác." container="section" collapsible={false} /> : null}</VStack>
        <VStack gap={2}>
          <TextInput label="Tìm hàng" startIcon={Search} value={q} onChange={setQ} hasClear />
          <Selector label="Nhóm hàng" hasClear hasSearch value={groupId} onChange={setGroupId} options={groupOptions(groups)} placeholder="Mọi nhóm" />
        </VStack>
        {canCost && narrow ? <Selector label="Rà soát" value={review || "all"} onChange={(v: string | null) => setReview(!v || v === "all" ? "" : v)} options={[{ value: "all", label: "Tất cả" }, { value: "below_cost", label: "Giá ≤ giá vốn" }, { value: "below_last_cost", label: "Giá ≤ giá nhập cuối" }]} /> : null}
        {canCost && !narrow ? <SegmentedControl label="Rà soát" value={review || "all"} onChange={(v: string) => setReview(v === "all" ? "" : v)}>
          <SegmentedControlItem value="all" label="Tất cả" /><SegmentedControlItem value="below_cost" label="Giá ≤ giá vốn" /><SegmentedControlItem value="below_last_cost" label="Giá ≤ giá nhập cuối" />
        </SegmentedControl> : null}
        <Button label="Xuất CSV" icon={<Icon icon={Download} />} isDisabled={!data?.items?.length} onClick={exportCsv} />
      </HStack>
      {err ? <Banner status="error" title="Không tải được bảng so sánh" endContent={<Button size="sm" label="Thử lại" onClick={() => setRev((x) => x + 1)} />} container="section" collapsible={false} />
        : data === null ? <VStack gap={2}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack>
        : !sel.length ? <EmptyState title="Chọn bảng giá để so sánh" description="Tích chọn ít nhất một bảng giá ở trên." />
        : !data.items.length ? <EmptyState title={review ? "Không có giá nào chạm vốn" : "Không có hàng nào"} description={review ? "Mọi giá bán đang cao hơn mức tham chiếu." : "Thử đổi bộ lọc."} />
        : narrow ? (
          <List hasDividers>{data.items.map((r: any) => (
            <ListItem key={r.productId} itemKey={String(r.productId)} label={r.name} description={cols.map((l) => `${l.name}: ${r.prices[l.id] ? vnd(r.prices[l.id]) : "—"}`).join(" · ")} endContent={canCost && r.avgCost ? <Text type="supporting">{`vốn ${vnd(r.avgCost)}`}</Text> : undefined} />
          ))}</List>
        ) : (
          <Table<any> data={data.items} idKey="productId" density="balanced" columns={[
            { key: "name", header: "Hàng", width: proportional(3, { minWidth: 180 }), renderCell: (r) => <VStack gap={0}><Text weight="semibold">{r.name}</Text><Text type="supporting" size="sm">{r.sku}</Text></VStack> },
            ...(canCost ? [{ key: "avgCost", header: "Giá vốn BQ", align: "end", width: pixel(110), renderCell: (r: any) => vnd(r.avgCost) }, { key: "lastCost", header: "Giá nhập cuối", align: "end", width: pixel(120), renderCell: (r: any) => vnd(r.lastCost) }] as any[] : []),
            ...cols.map((l) => ({ key: `l${l.id}`, header: l.name, align: "end", width: pixel(150), renderCell: (r: any) => {
              const v = r.prices[l.id];
              if (!v) return <Text type="supporting">—</Text>;
              const m = r.marginBp?.[l.id];
              const bad = canCost && m != null && m <= 0;
              return (
                <VStack gap={0} hAlign="end">
                  <HStack gap={1} vAlign="center"><Num tone={bad ? "red" : undefined}>{vnd(v)}</Num>{canWrite ? <Button size="sm" variant="ghost" isIconOnly label={`Sửa giá ${r.name} ở ${l.name}`} icon={<Icon icon={Pencil} />} onClick={() => setCell({ p: r, list: l })} /> : null}</HStack>
                  {canCost && m != null ? <Text size="xsm" type="supporting">{`biên ${pctBp(m)}`}</Text> : null}
                </VStack>);
            } })),
          ]} />
        )}
      {cell ? <CellEdit p={cell.p} list={cell.list} canOverride={canWrite} onClose={() => setCell(null)} onDone={() => { setCell(null); setRev((x) => x + 1); }} /> : null}
    </VStack>
  );
}

function CellEdit({ p, list, onClose, onDone }: { p: any; list: any; canOverride: boolean; onClose: () => void; onDone: () => void }) {
  const can = useCan();
  const [v, setV] = useState<number | undefined>(p.prices[list.id]), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState<any>(null);
  const run = async (override: boolean) => {
    setBusy(true);
    try { const r: any = await post("/price-setup/cells", { priceListId: list.id, items: [{ productId: p.productId, unitPrice: v }], note: note || undefined, ...(override ? { overrideMargin: true } : {}) }, { silent: true }); toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : "Đã đổi giá", "ok"); onDone(); }
    catch (e) { if (e instanceof ApiError && e.code === "below_min_margin") setBlocked(e.details); else toast(e instanceof ApiError ? e.message : "Không đổi được", "error"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={460} title={`Giá ${p.name}`} subtitle={`Bảng giá: ${list.name}`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Lưu giá" isLoading={busy} isDisabled={!v || v === p.prices[list.id]} onClick={() => run(false)} />{blocked && can("prices.approve") ? <Button label="Bỏ qua biên tối thiểu" isDisabled={note.trim().length < 3} onClick={() => run(true)} /> : null}</>}>
      <MoneyBox label="Giá mới (₫)" value={v} onChange={setV} />
      {blocked ? <Banner status="error" title="Giá thấp hơn biên lãi tối thiểu" description={`Tối thiểu ${vnd(blocked.items[0].minPrice)} (vốn ${vnd(blocked.items[0].avgCost)}). Người có quyền duyệt giá được bỏ qua kèm lý do.`} container="section" collapsible={false} /> : null}
      <TextInput label="Lý do (bắt buộc khi bỏ qua biên)" value={note} onChange={setNote} />
      <Text type="supporting">Đổi giá vẫn đi qua luồng duyệt và lưu lịch sử như ở tab Đổi giá.</Text>
    </Modal>
  );
}

function History() {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Product[]>([]);
  const [prod, setProd] = useState<Product | null>(null);
  const [h, setH] = useState<any>(null);
  useEffect(() => { if (!q.trim()) { setFound([]); return; } const t = setTimeout(() => get("/products", { sort: "relevance", q: q.trim(), limit: 6 }, { silent: true }).then((r) => setFound(items<Product>(r))).catch(() => {}), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setH(null); if (prod) get("/prices/history", { productId: prod.id }, { silent: true }).then(setH).catch(() => setH({ sell: [] })); }, [prod?.id]); // eslint-disable-line
  const rows: any[] = h?.sell ?? [], buys: any[] = h?.purchases ?? [];
  const basePl = rows.find((x) => x.kind === "base" && x.status === "active")?.priceListId ?? rows.find((x) => x.status === "active")?.priceListId;
  const pts = rows.filter((r) => r.status === "active" && r.priceListId === basePl).reverse().map((r) => ({ label: (r.effectiveFrom ?? "").slice(5, 10), value: r.unitPrice })).filter((x) => x.value);
  return (
    <Grid columns={{ minWidth: 300 }} gap={4}>
      <VStack gap={2}>
        <TextInput label="Tìm hàng để xem lịch sử giá" startIcon={Search} placeholder="Tên, SKU…" value={q} onChange={setQ} hasClear />
        <List hasDividers>{found.map((p) => <ListItem key={p.id} itemKey={String(p.id)} label={p.name} description={p.sku} onClick={() => { setProd(p); setQ(""); }} />)}</List>
        {prod ? <Text type="supporting">{`Đang xem: ${prod.name}`}</Text> : null}
      </VStack>
      <VStack gap={3}>
        {!prod ? <EmptyState title="Chọn một mặt hàng để xem lịch sử giá" description="Biểu đồ giá bán, các lần đổi giá và giá mua theo lô / nhà cung cấp." /> : h === null ? <Skeleton height={160} index={0} /> : (<>
          <Heading level={4}>{`Giá bán: ${prod.name}`}</Heading>
          {pts.length ? <LineChart points={pts} /> : <Text type="supporting">Chưa có lịch sử giá.</Text>}
          <Table<any> data={rows} idKey="id" density="compact" columns={[
            { key: "f", header: "Hiệu lực từ", width: pixel(140), renderCell: (r) => fmtDateTime(r.effectiveFrom) },
            { key: "pl", header: "Bảng giá", width: proportional(1, { minWidth: 100 }), renderCell: (r) => r.priceListName },
            { key: "t", header: "Đến", width: pixel(140), renderCell: (r) => (r.effectiveTo ? fmtDateTime(r.effectiveTo) : "Hiện hành") },
            { key: "p", header: "Giá", align: "end", width: pixel(110), renderCell: (r) => <Text weight="semibold">{vnd(r.unitPrice)}</Text> },
            { key: "s", header: "TT", width: pixel(100), renderCell: (r) => (r.status && r.status !== "active" ? <Dot variant="warning" label={({ pending: "Chờ duyệt", rejected: "Từ chối", superseded: "Đã thay" } as Record<string, string>)[r.status] ?? r.status} /> : null) },
          ]} />
          {buys.length ? (<><Heading level={4}>Giá mua theo lô / NCC</Heading><Table<any> data={buys} idKey="lotId" density="compact" columns={[
            { key: "l", header: "Lô", width: pixel(130), renderCell: (r) => r.lotCode ?? "—" },
            { key: "d", header: "Ngày nhập", width: pixel(140), renderCell: (r) => fmtDateTime(r.receivedAt) },
            { key: "s", header: "NCC", width: proportional(1, { minWidth: 100 }), renderCell: (r) => r.supplierName ?? "—" },
            { key: "c", header: "Giá mua", align: "end", width: pixel(120), renderCell: (r) => `${vnd(r.unitCost)}/${unitLabel(prod.baseUnit)}` },
          ]} /></>) : null}
        </>)}
      </VStack>
    </Grid>
  );
}
