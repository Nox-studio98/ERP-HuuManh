// M12 Thiết lập giá (Đổi giá có công thức, So sánh, Bảng giá, Lịch sử), M13 bảng giá có công thức.
import { useEffect, useMemo, useState } from "react";
import { Layout, LayoutHeader, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateTimeInput } from "@astryxdesign/core/DateTimeInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Banner } from "@astryxdesign/core/Banner";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Search, Plus, Calculator, Download, Pencil } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { downloadCsv } from "../../csv";
import { LineChart } from "../../components/charts";
import { CHANNELS, fmtDateTime, unitLabel } from "../../format";
import { useCan } from "../../store";
import { useSearch } from "../../router";
import { Divider } from "@astryxdesign/core/Divider";
import { Dot, Modal, Num, SideSheet, nf, pctBp, useNarrow, vnd, type Group, type Product } from "./kit";
import { groupOptions } from "./ProductForm";

const KINDS: Record<string, string> = { base: "Giá nền", group: "Theo nhóm khách", promo: "Khuyến mại", customer: "Theo khách" };
const CH: Record<string, string> = { ...CHANNELS, all: "Tất cả kênh" };
const ROUND_OPTS = [{ value: "0", label: "Không làm tròn" }, { value: "500", label: "500 ₫" }, { value: "1000", label: "1.000 ₫" }, { value: "5000", label: "5.000 ₫" }, { value: "10000", label: "10.000 ₫" }];
const MODE_OPTS = [{ value: "nearest", label: "Gần nhất" }, { value: "up", label: "Lên" }, { value: "down", label: "Xuống" }];

type PL = { id: number; name: string; channel: string; kind: string; priority: number; active: boolean; version: number; customerGroupId?: number | null; customerId?: number | null; baseListId?: number | null; formulaPctBp: number; roundTo: number; roundMode: string; autoFollow: boolean; fillMissing: boolean };

function useLists() {
  const [l, setL] = useState<PL[] | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => { get("/price-lists", undefined, { silent: true }).then((r) => setL(items<PL>(r))).catch(() => setL([])); }, [n]);
  return { lists: l, reload: () => setN((x) => x + 1) };
}

export default function PricesAx() {
  const can = useCan();
  const [tab, setTab] = useState("bulk");
  const { lists, reload } = useLists();
  const [pend, setPend] = useState(0);
  useEffect(() => { if (can("approvals.decide")) get("/approvals", { status: "pending" }, { silent: true }).then((r) => setPend(items<any>(r).filter((a) => /price/i.test(a.type ?? "")).length)).catch(() => {}); }, []); // eslint-disable-line
  return (
    <Layout height="fill" padding={0} header={
      <LayoutHeader hasDivider padding={0}>
        <VStack gap={3} padding={4} paddingBlockEnd={0}>
          <VStack gap={0.5}><Heading level={1}>Giá</Heading><Text type="supporting">Đổi giá hàng loạt, so sánh bảng giá, bảng giá có công thức và lịch sử thay đổi</Text></VStack>
          {pend > 0 ? <Banner status="info" title={`${pend} thay đổi giá đang chờ duyệt`} description="Vào mục Duyệt để xử lý." container="section" collapsible={false} /> : null}
          <TabList value={tab} onChange={setTab}><Tab value="bulk" label="Đổi giá" /><Tab value="compare" label="So sánh" /><Tab value="lists" label="Bảng giá" /><Tab value="history" label="Lịch sử" /></TabList>
        </VStack>
      </LayoutHeader>}>
      <LayoutContent padding={0}>
        <VStack gap={4} padding={4}>
          {tab === "bulk" ? <Bulk lists={lists} canWrite={can("prices.write")} canCost={can("prices.view_cost")} canApprove={can("prices.approve")} /> : null}
          {tab === "compare" ? <Compare lists={lists} canCost={can("prices.view_cost")} canWrite={can("prices.write")} /> : null}
          {tab === "lists" ? <Lists lists={lists} reload={reload} canWrite={can("prices.write")} /> : null}
          {tab === "history" ? <History /> : null}
        </VStack>
      </LayoutContent>
    </Layout>
  );
}

const localInput = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16);

/** Đổi giá hàng loạt + công thức. Giá thấp hơn biên tối thiểu bị chặn; người duyệt giá bỏ qua kèm lý do. */
function Bulk({ lists, canWrite, canCost, canApprove }: { lists: PL[] | null; canWrite: boolean; canCost: boolean; canApprove: boolean }) {
  const narrow = useNarrow();
  const search = useSearch();
  const ids = new URLSearchParams(search).get("ids");
  const [listId, setListId] = useState<string | null>(null);
  const [q, setQ] = useState(""), [groupId, setGroupId] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [prods, setProds] = useState<Product[] | null>(null);
  const [cur, setCur] = useState<Record<number, number>>({});
  const [edits, setEdits] = useState<Record<number, number | undefined>>({});
  const [eff, setEff] = useState(localInput()), [note, setNote] = useState("");
  const [res, setRes] = useState<any>(null), [blocked, setBlocked] = useState<any>(null), [busy, setBusy] = useState(false);
  const [fm, setFm] = useState({ base: null as string | null, pct: 0, round: "1000", mode: "nearest" });
  const [pv, setPv] = useState<Record<number, any>>({});
  const lid = listId ?? String((lists?.find((l) => l.kind === "base" && (l.channel === "all" || l.channel === "pos")) ?? lists?.[0])?.id ?? "");
  useEffect(() => { get("/product-groups", undefined, { silent: true }).then((r) => setGroups(items<Group>(r))).catch(() => {}); }, []);
  useEffect(() => {
    setProds(null);
    const t = setTimeout(() => get("/products", { q: q.trim() || undefined, groupId: groupId ?? undefined, ids: ids ?? undefined, active: 1, kind: "goods", limit: 100 }, { silent: true }).then((r) => setProds(items<Product>(r))).catch(() => setProds([])), 250);
    return () => clearTimeout(t);
  }, [q, groupId, ids]);
  useEffect(() => {
    if (!lid) return;
    get("/prices", { priceListId: lid }, { silent: true }).then((r) => setCur(Object.fromEntries(items<any>(r).map((x) => [x.productId, x.unitPrice])))).catch(() => {});
  }, [lid, res]);
  const changed = useMemo(() => Object.entries(edits).filter(([id, v]) => v && v > 0 && v !== cur[Number(id)]), [edits, cur]);
  const calc = async () => {
    try {
      const r: any = await post("/prices/formula-preview", { baseListId: fm.base ? Number(fm.base) : undefined, priceListId: Number(lid), pctBp: Math.round(fm.pct * 100), roundTo: Number(fm.round), roundMode: fm.mode, productIds: (prods ?? []).map((p) => p.id), includeMissing: true }, { silent: true });
      setEdits((e) => ({ ...e, ...Object.fromEntries((r.items as any[]).map((x) => [x.productId, x.unitPrice])) }));
      setPv(Object.fromEntries((r.items as any[]).map((x) => [x.productId, x])));
      toast(`Đã tính ${r.items.length} giá theo công thức`, "ok");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không tính được", "error"); }
  };
  const submit = async (override = false) => {
    setBusy(true);
    try {
      const r: any = await post("/prices/bulk", { priceListId: Number(lid), effectiveFrom: new Date(eff + ":00+07:00").toISOString(), items: changed.map(([id, v]) => ({ productId: Number(id), unitPrice: v })), ...(note ? { note } : {}), ...(override ? { overrideMargin: true } : {}) }, { silent: true });
      setRes(r); setBlocked(null); setEdits({}); setPv({});
      toast(r?.status === "pending_approval" ? "Đã gửi duyệt giá" : "Đã áp dụng giá mới", "ok");
    } catch (e) {
      if (e instanceof ApiError && e.code === "below_min_margin") setBlocked(e.details); else toast(e instanceof ApiError ? e.message : "Không áp dụng được", "error");
    } finally { setBusy(false); }
  };
  const bad = (p: Product) => { const v = edits[p.id]; return !!(v && p.avgCost && v <= p.avgCost) || !!blocked?.items?.some((x: any) => x.productId === p.id) || pv[p.id]?.warnings?.length; };
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Bảng giá" hasClear value={lid || null} onChange={(v: string | null) => { setListId(v); setEdits({}); }} options={(lists ?? []).filter((l) => l.active).map((l) => ({ value: String(l.id), label: l.name }))} />
        <DateTimeInput label="Hiệu lực từ" value={eff as never} onChange={(v) => setEff(String(v ?? localInput()).slice(0, 16))} />
        <TextInput label="Tìm hàng" startIcon={Search} placeholder="Tên, SKU, mã vạch…" value={q} onChange={setQ} hasClear />
        <Selector label="Nhóm hàng" hasClear hasSearch value={groupId} onChange={setGroupId} options={groupOptions(groups)} placeholder="Mọi nhóm" />
      </HStack>
      {ids ? <Banner status="info" title={`Đang đặt giá cho ${ids.split(",").length} hàng đã chọn`} container="section" collapsible={false} /> : null}
      {canWrite ? (
        <Collapsible defaultIsOpen={false} trigger={<HStack gap={2} vAlign="center"><Icon icon={Calculator} /><Text weight="semibold">Tính giá theo công thức</Text></HStack>}>
          <VStack gap={3} padding={3}>
            <Grid columns={{ minWidth: 180 }} gap={3}>
              <Selector label="Bảng giá gốc" hasClear value={fm.base} onChange={(v: string | null) => setFm({ ...fm, base: v })} placeholder="Chọn bảng gốc" options={(lists ?? []).filter((l) => String(l.id) !== lid).map((l) => ({ value: String(l.id), label: l.name }))} />
              <NumberInput label="Điều chỉnh (%) so với gốc" value={fm.pct} onChange={(v: number | undefined) => setFm({ ...fm, pct: v ?? 0 })} />
              <Selector label="Làm tròn đến" value={fm.round} onChange={(v: string) => setFm({ ...fm, round: v })} options={ROUND_OPTS} />
              <Selector label="Cách làm tròn" value={fm.mode} onChange={(v: string) => setFm({ ...fm, mode: v })} options={MODE_OPTS} />
            </Grid>
            <HStack gap={2}><Button label="Tính và điền vào ô Giá mới" variant="primary" isDisabled={!fm.base || !prods?.length} onClick={calc} /><Text type="supporting">Chỉ điền ô, chưa áp dụng. Giá chạm vốn hoặc dưới biên tối thiểu được đánh dấu đỏ.</Text></HStack>
          </VStack>
        </Collapsible>
      ) : null}
      {res?.belowCost?.length > 0 ? <Banner status="warning" title={`${res.belowCost.length} mặt hàng có giá mới thấp hơn giá vốn bình quân`} description={res.status === "pending_approval" ? "Đang chờ duyệt." : undefined} container="section" collapsible={false} /> : null}
      {res?.followed?.length ? <Banner status="info" title={`Đã tự cập nhật ${res.followed.length} bảng giá con theo công thức`} container="section" collapsible={false} /> : null}
      {res?.status === "pending_approval" ? <Banner status="info" title="Thay đổi giá cần quản lý duyệt trước khi có hiệu lực" container="section" collapsible={false} /> : null}
      {blocked ? (
        <Banner status="error" title={`Chặn: ${blocked.items.length} mặt hàng thấp hơn biên lãi tối thiểu ${pctBp(blocked.minMarginBp)}`} container="section" collapsible={false}
          description={blocked.items.slice(0, 5).map((x: any) => `#${x.productId}: ${vnd(x.unitPrice)} < tối thiểu ${vnd(x.minPrice)} (vốn ${vnd(x.avgCost)})`).join(" · ")}
          endContent={canApprove ? <Button size="sm" label="Bỏ qua kèm lý do" isDisabled={note.trim().length < 3} onClick={() => submit(true)} /> : undefined} />
      ) : null}
      {prods === null ? <VStack gap={2}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack> : !prods.length ? <EmptyState title="Không có hàng nào" description="Thử đổi bộ lọc hoặc từ khoá." /> : (
        narrow ? (
          <VStack gap={0}>
            {prods.map((p) => (
              <VStack key={p.id} gap={2} paddingBlock={3}>
                <HStack gap={2} vAlign="start" hAlign="between">
                  <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting" size="sm">{p.sku}</Text></VStack>
                  <VStack gap={0} hAlign="end"><Text type="supporting" size="sm">Hiện tại</Text><Text>{cur[p.id] ? `${vnd(cur[p.id])}/${unitLabel(p.baseUnit)}` : "—"}</Text></VStack>
                </HStack>
                <NumberInput label={`Giá mới ${p.name}`} isLabelHidden isDisabled={!canWrite} width="100%" value={edits[p.id]} onChange={(v: number | undefined) => setEdits({ ...edits, [p.id]: v })} placeholder={cur[p.id] ? nf(cur[p.id], 0) : "Nhập giá mới"} />
                {canCost && p.avgCost ? <Text size="xsm" type="supporting">Giá vốn BQ {vnd(p.avgCost)}{edits[p.id] ? <> · <Num tone={bad(p) ? "red" : undefined}>{`${edits[p.id]! <= p.avgCost ? "Chạm giá vốn! " : "Biên "}${pctBp(Math.round(((edits[p.id]! - p.avgCost) / edits[p.id]!) * 10000))}`}</Num></> : null}</Text> : null}
                <Divider />
              </VStack>
            ))}
          </VStack>
        ) : (
        <Table<Product> data={prods} idKey="id" density="balanced" columns={[
          { key: "name", header: "Hàng", width: proportional(3, { minWidth: 180 }), renderCell: (p) => <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting" size="sm">{p.sku}</Text></VStack> },
          ...(canCost ? [{ key: "avgCost", header: "Giá vốn BQ", align: "end", width: pixel(120), renderCell: (p: Product) => vnd(p.avgCost) } as const] : []),
          { key: "cur", header: "Giá hiện tại", align: "end", width: pixel(140), renderCell: (p) => (cur[p.id] ? `${vnd(cur[p.id])}/${unitLabel(p.baseUnit)}` : "—") },
          { key: "new", header: "Giá mới", align: "end", width: pixel(190), renderCell: (p) => (
            <VStack gap={0.5} hAlign="end">
              <NumberInput label={`Giá mới ${p.name}`} isLabelHidden size="sm" width={148} isDisabled={!canWrite} value={edits[p.id]} onChange={(v: number | undefined) => setEdits({ ...edits, [p.id]: v })} placeholder={cur[p.id] ? nf(cur[p.id], 0) : "Nhập giá"} />
              {edits[p.id] && p.avgCost ? <Text size="xsm"><Num tone={bad(p) ? "red" : undefined}>{`${edits[p.id]! <= p.avgCost ? "Chạm giá vốn! " : "Biên "}${pctBp(Math.round(((edits[p.id]! - p.avgCost) / edits[p.id]!) * 10000))}`}</Num></Text> : null}
            </VStack>) },
        ]} />
        )
      )}
      {canWrite && changed.length > 0 ? (
        <VStack gap={2}>
          <TextArea label="Ghi chú / lý do thay đổi giá" value={note} onChange={setNote} />
          <HStack><Button variant="primary" size="lg" label={`Áp dụng ${changed.length} mức giá`} isLoading={busy} onClick={() => submit(false)} /></HStack>
        </VStack>
      ) : null}
    </VStack>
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
    try { const r: any = await post("/prices/bulk", { priceListId: list.id, items: [{ productId: p.productId, unitPrice: v }], note: note || undefined, ...(override ? { overrideMargin: true } : {}) }, { silent: true }); toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : "Đã đổi giá", "ok"); onDone(); }
    catch (e) { if (e instanceof ApiError && e.code === "below_min_margin") setBlocked(e.details); else toast(e instanceof ApiError ? e.message : "Không đổi được", "error"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={460} title={`Giá ${p.name}`} subtitle={`Bảng giá: ${list.name}`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Lưu giá" isLoading={busy} isDisabled={!v || v === p.prices[list.id]} onClick={() => run(false)} />{blocked && can("prices.approve") ? <Button label="Bỏ qua biên tối thiểu" isDisabled={note.trim().length < 3} onClick={() => run(true)} /> : null}</>}>
      <NumberInput label="Giá mới (₫)" value={v} onChange={setV} />
      {blocked ? <Banner status="error" title="Giá thấp hơn biên lãi tối thiểu" description={`Tối thiểu ${vnd(blocked.items[0].minPrice)} (vốn ${vnd(blocked.items[0].avgCost)}). Người có quyền duyệt giá được bỏ qua kèm lý do.`} container="section" collapsible={false} /> : null}
      <TextInput label="Lý do (bắt buộc khi bỏ qua biên)" value={note} onChange={setNote} />
      <Text type="supporting">Đổi giá vẫn đi qua luồng duyệt và lưu lịch sử như ở tab Đổi giá.</Text>
    </Modal>
  );
}

function Lists({ lists, reload, canWrite }: { lists: PL[] | null; reload: () => void; canWrite: boolean }) {
  const narrow = useNarrow();
  const [groups, setGroups] = useState<any[]>([]);
  const [edit, setEdit] = useState<PL | "new" | null>(null);
  useEffect(() => { get("/customer-groups", undefined, { silent: true }).then((r) => setGroups(items<any>(r))).catch(() => {}); }, []);
  const gname = (id?: number | null) => (id ? groups.find((g) => g.id === id)?.name ?? `#${id}` : "—");
  return (
    <VStack gap={3}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
        <Text type="supporting">Bảng giá ưu tiên cao hơn được áp dụng trước. Bảng con có công thức tính từ bảng gốc và có thể tự cập nhật.</Text>
        {canWrite ? <Button variant="primary" label="Bảng giá mới" icon={<Icon icon={Plus} />} onClick={() => setEdit("new")} /> : null}
      </HStack>
      {lists === null ? <Skeleton height={120} index={0} /> : !lists.length ? <EmptyState title="Chưa có bảng giá" description="Tạo bảng giá nền để bắt đầu." /> : narrow ? (
        <List hasDividers>
          {lists.map((x) => (
            <ListItem key={x.id} itemKey={String(x.id)} label={x.name} onClick={canWrite ? () => setEdit(x) : undefined}
              description={[CH[x.channel] ?? x.channel, KINDS[x.kind] ?? x.kind, x.kind === "group" ? gname(x.customerGroupId) : null, `ưu tiên ${x.priority}`].filter(Boolean).join(" · ")}
              endContent={<Dot variant={x.active ? "success" : "neutral"} label={x.active ? "Đang dùng" : "Đã tắt"} />} />
          ))}
        </List>
      ) : (
        <Table<PL> data={lists} idKey="id" density="balanced" hasHover columns={[
          { key: "name", header: "Tên", width: proportional(2, { minWidth: 160 }), renderCell: (x) => <Button size="sm" variant="ghost" label={x.name} onClick={() => canWrite && setEdit(x)} /> },
          { key: "channel", header: "Kênh", width: pixel(120), renderCell: (x) => CH[x.channel] ?? x.channel },
          { key: "kind", header: "Loại", width: pixel(140), renderCell: (x) => KINDS[x.kind] ?? x.kind },
          { key: "grp", header: "Nhóm khách", width: pixel(130), renderCell: (x) => gname(x.customerGroupId) },
          { key: "formula", header: "Công thức", width: proportional(2, { minWidth: 180 }), renderCell: (x) => (x.baseListId ? <Text size="sm">{`${lists.find((l) => l.id === x.baseListId)?.name ?? "#" + x.baseListId} ${x.formulaPctBp >= 0 ? "+" : "−"}${Math.abs(x.formulaPctBp) / 100}%${x.roundTo ? `, làm tròn ${nf(x.roundTo, 0)}` : ""}${x.autoFollow ? " · tự cập nhật" : ""}`}</Text> : <Text type="supporting">—</Text>) },
          { key: "priority", header: "Ưu tiên", align: "end", width: pixel(80) },
          { key: "active", header: "TT", width: pixel(110), renderCell: (x) => <Dot variant={x.active ? "success" : "neutral"} label={x.active ? "Đang dùng" : "Đã tắt"} /> },
        ]} />
      )}
      {edit ? <ListForm pl={edit === "new" ? null : edit} lists={lists ?? []} groups={groups} canWrite={canWrite} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} /> : null}
    </VStack>
  );
}

/** M13. Bảng giá: thông tin cơ bản + khối Công thức (bảng gốc, % điều chỉnh, làm tròn, tự cập nhật, thêm mọi hàng) + nút Áp công thức. */
function ListForm({ pl, lists, groups, onClose, onSaved }: { pl: PL | null; lists: PL[]; groups: any[]; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: pl?.name ?? "", channel: pl?.channel ?? "pos", kind: pl?.kind ?? "promo", priority: pl?.priority ?? 10, customerGroupId: pl?.customerGroupId ? String(pl.customerGroupId) : null as string | null,
    customerId: pl?.customerId ? String(pl.customerId) : null as string | null, active: pl?.active ?? true, base: pl?.baseListId ? String(pl.baseListId) : null as string | null, pct: (pl?.formulaPctBp ?? 0) / 100,
    round: String(pl?.roundTo ?? 0), mode: pl?.roundMode ?? "nearest", follow: pl?.autoFollow ?? false, fill: pl?.fillMissing ?? false,
  });
  const [busy, setBusy] = useState(false), [cq, setCq] = useState(""), [custs, setCusts] = useState<any[]>([]), [prev, setPrev] = useState<any>(null);
  useEffect(() => {
    if (f.kind !== "customer") return;
    const t = setTimeout(() => get("/customers", { q: cq.trim(), limit: 20 }, { silent: true }).then((r) => setCusts(items<any>(r))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [f.kind, cq]);
  const body = () => ({
    name: f.name.trim(), channel: f.channel, kind: f.kind, priority: f.priority ?? 0, customerGroupId: f.customerGroupId ? Number(f.customerGroupId) : null,
    customerId: f.kind === "customer" && f.customerId ? Number(f.customerId) : null, baseListId: f.base ? Number(f.base) : null, formulaPctBp: Math.round((f.pct ?? 0) * 100),
    roundTo: Number(f.round), roundMode: f.mode, autoFollow: f.follow && !!f.base, fillMissing: f.fill,
  });
  const save = async () => {
    setBusy(true);
    try {
      if (pl) await put(`/price-lists/${pl.id}`, { ...body(), active: f.active, version: pl.version }, { silent: true }); else await post("/price-lists", body(), { silent: true });
      toast(pl ? "Đã lưu bảng giá" : "Đã tạo bảng giá", "ok"); onSaved();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không lưu được", "error"); } finally { setBusy(false); }
  };
  const preview = async () => {
    try { setPrev(await post("/prices/formula-preview", { priceListId: pl?.id, baseListId: f.base ? Number(f.base) : undefined, pctBp: Math.round((f.pct ?? 0) * 100), roundTo: Number(f.round), roundMode: f.mode, includeMissing: f.fill }, { silent: true })); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không xem trước được", "error"); }
  };
  const apply = async () => {
    if (!pl) return;
    try { const r: any = await post(`/price-lists/${pl.id}/apply-formula`, {}, { silent: true }); toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : `Đã áp công thức cho ${r.applied} hàng`, "ok"); setPrev(null); }
    catch (e) { toast(e instanceof ApiError ? (e.code === "below_min_margin" ? "Có giá thấp hơn biên tối thiểu — xem lại công thức hoặc đổi từng giá ở tab Đổi giá" : e.message) : "Không áp được", "error"); }
  };
  return (
    <SideSheet onClose={onClose} width={620} title={pl ? "Sửa bảng giá" : "Bảng giá mới"} footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label={pl ? "Lưu" : "Tạo"} isLoading={busy} isDisabled={!f.name.trim() || (f.kind === "customer" && !f.customerId)} onClick={save} /></>}>
      <Grid columns={{ minWidth: 220 }} gap={3}>
        <TextInput label="Tên bảng giá" value={f.name} onChange={(v: string) => setF({ ...f, name: v })} />
        <Selector label="Kênh" value={f.channel} onChange={(v: string) => setF({ ...f, channel: v })} options={Object.entries(CH).map(([value, label]) => ({ value, label }))} />
        <Selector label="Loại" value={f.kind} onChange={(v: string) => setF({ ...f, kind: v })} options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} />
        {f.kind === "group" || f.customerGroupId ? <Selector label="Nhóm khách hàng" hasClear value={f.customerGroupId} onChange={(v: string | null) => setF({ ...f, customerGroupId: v })} options={groups.map((g) => ({ value: String(g.id), label: g.name }))} /> : null}
        <NumberInput label="Ưu tiên (số lớn thắng)" value={f.priority} onChange={(v: number | undefined) => setF({ ...f, priority: v ?? 0 })} />
      </Grid>
      {f.kind === "customer" ? (
        <VStack gap={2}>
          <TextInput label="Tìm khách hàng (tên / SĐT / mã)" startIcon={Search} value={cq} onChange={setCq} />
          <Selector label="Khách hàng áp dụng" hasClear hasSearch value={f.customerId} onChange={(v: string | null) => setF({ ...f, customerId: v })} options={custs.map((x) => ({ value: String(x.id), label: `${x.name}${x.code ? ` (${x.code})` : ""}` }))} />
        </VStack>
      ) : null}
      {pl ? <Switch label="Đang dùng" value={f.active} onChange={(v: boolean) => setF({ ...f, active: v })} /> : null}
      <Heading level={4}>Công thức</Heading>
      <Grid columns={{ minWidth: 200 }} gap={3}>
        <Selector label="Bảng giá gốc" hasClear value={f.base} onChange={(v: string | null) => setF({ ...f, base: v, follow: v ? f.follow : false })} placeholder="Không dùng công thức" options={lists.filter((l) => l.id !== pl?.id).map((l) => ({ value: String(l.id), label: l.name }))} />
        <NumberInput label="Điều chỉnh (%)" value={f.pct} onChange={(v: number | undefined) => setF({ ...f, pct: v ?? 0 })} isDisabled={!f.base} />
        <Selector label="Làm tròn đến" value={f.round} onChange={(v: string) => setF({ ...f, round: v })} options={ROUND_OPTS} isDisabled={!f.base} />
        <Selector label="Cách làm tròn" value={f.mode} onChange={(v: string) => setF({ ...f, mode: v })} options={MODE_OPTS} isDisabled={!f.base} />
      </Grid>
      <VStack gap={2}>
        <Switch label="Tự cập nhật khi bảng gốc đổi giá" value={f.follow} onChange={(v: boolean) => setF({ ...f, follow: v })} isDisabled={!f.base} />
        <Switch label="Tính cả hàng chưa có giá ở bảng này" value={f.fill} onChange={(v: boolean) => setF({ ...f, fill: v })} isDisabled={!f.base} />
        <Text type="supporting">Tự cập nhật chỉ sinh dòng giá mới có hiệu lực (lịch sử giữ nguyên) và vẫn qua duyệt; giá chạm biên tối thiểu bị bỏ qua.</Text>
      </VStack>
      {f.base ? <HStack gap={2}><Button label="Xem trước" onClick={preview} />{pl ? <Button label="Áp công thức" variant="primary" onClick={apply} /> : null}</HStack> : null}
      {prev ? (
        <Table<any> data={prev.items.slice(0, 50)} idKey="productId" density="compact" columns={[
          { key: "name", header: "Hàng", width: proportional(2, { minWidth: 130 }) },
          { key: "basePrice", header: "Gốc", align: "end", width: pixel(100), renderCell: (r) => vnd(r.basePrice) },
          { key: "unitPrice", header: "Theo công thức", align: "end", width: pixel(120), renderCell: (r) => <Num tone={r.warnings?.length ? "red" : undefined}>{vnd(r.unitPrice)}</Num> },
          { key: "currentPrice", header: "Đang có", align: "end", width: pixel(100), renderCell: (r) => vnd(r.currentPrice) },
        ]} />
      ) : null}
    </SideSheet>
  );
}

function History() {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Product[]>([]);
  const [prod, setProd] = useState<Product | null>(null);
  const [h, setH] = useState<any>(null);
  useEffect(() => { if (!q.trim()) { setFound([]); return; } const t = setTimeout(() => get("/products", { q: q.trim(), limit: 6 }, { silent: true }).then((r) => setFound(items<Product>(r))).catch(() => {}), 250); return () => clearTimeout(t); }, [q]);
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
