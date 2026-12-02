import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Layout, LayoutContent, LayoutHeader, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Button as Btn } from "@astryxdesign/core/Button";
import { Badge as AxBadge } from "@astryxdesign/core/Badge";
import { Card as AxCard } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { Icon } from "@astryxdesign/core/Icon";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { DateInput } from "@astryxdesign/core/DateInput";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ArrowLeftRight, Download, Minus, Plus } from "lucide-react";
import { get, items, post } from "../api";
import { Badge, Banner, Button, Card, DataTable, EmptyState, Input, MoneyInput, Select, Sheet, Spinner, TextArea, useAsync } from "../components/ui";
import { ExportButton, FilterBar, FilterSelect, KpiRow, rangeOf, usePagedList, type DateRange, type Preset, DateRangeFilter } from "../components/list";
import { downloadCsv } from "../csv";
import { toast } from "../components/toast";
import { fmtDateTime, fmtTime, money, todayVN, uuid } from "../format";
import { setQuery } from "../router";
import { useCan } from "../store";
import { Ledger } from "./ban-le/Ledger";
import { Col, FilterGroup, ListScreen, Meta, Note, Pick, StatusBadge, Tone, useCompact } from "./giao-dich/kit";

const CLEARING = ["cod_clearing", "marketplace_clearing", "card_clearing"];
/** Các view của Sổ quỹ, đổi qua `?view=` (URL /finance cũ = danh sách phiếu thu chi). */
type View = "phieu" | "tong-quy" | "so-chi-tiet" | "chuyen-quy" | "doi-soat";
const VIEW_LABEL: Record<View, string> = { phieu: "Phiếu thu chi", "tong-quy": "Tổng quỹ", "so-chi-tiet": "Sổ chi tiết", "chuyen-quy": "Chuyển quỹ", "doi-soat": "Đối soát ca" };
const VIEW_NOTE: Record<View, string> = {
  phieu: "Phiếu thu / phiếu chi của mọi quỹ. Bấm một dòng để xem chi tiết, đảo hoặc huỷ phiếu.",
  "tong-quy": "Số dư từng quỹ và phiếu thu chi gần đây.",
  "so-chi-tiet": "Sổ quỹ: đầu kỳ, thu, chi, tồn và số dư luỹ kế từng dòng.",
  "chuyen-quy": "Chuyển tiền giữa các quỹ (tiền mặt ↔ ngân hàng) — không tính vào lãi lỗ.",
  "doi-soat": "Đối chiếu tiền mặt kiểm đếm với hệ thống theo từng ca.",
};
export default function Finance() {
  const can = useCan();
  const views: View[] = [...(can("finance.view") ? (["phieu", "tong-quy", "so-chi-tiet", "chuyen-quy"] as View[]) : []), ...(can("finance.shift_reconcile") ? (["doi-soat"] as View[]) : [])];
  const [view, setViewState] = useState<View>(() => { const v = new URLSearchParams(location.search).get("view") as View; return views.includes(v) ? v : views[0] ?? "doi-soat"; });
  const setView = (v: string) => { setViewState(v as View); setQuery({ view: v === "phieu" ? undefined : v }); };
  const [fundId, setFundId] = useState("");
  const [add, setAdd] = useState<null | "in" | "out">(null);
  const [xfer, setXfer] = useState(false);
  const [tick, setTick] = useState(0);
  const funds = useAsync(() => (can("finance.view") ? get("/funds").then((r) => items<any>(r)) : Promise.resolve([] as any[])), []);
  const cats = useAsync(() => (can("finance.view") ? get("/cash-categories").then((r) => items<any>(r)) : Promise.resolve([] as any[])), []);
  const tabs = views.map((v) => ({ value: v, label: VIEW_LABEL[v] }));
  const openVouchers = (fid = "") => { setFundId(fid); setView("phieu"); };
  const write = can("finance.write");
  const actions = write && view !== "doi-soat" ? <>
    <Btn label="Phiếu thu" icon={<Icon icon={Plus} />} variant="secondary" onClick={() => setAdd("in")} />
    <Btn label="Phiếu chi" icon={<Icon icon={Minus} />} variant="secondary" onClick={() => setAdd("out")} />
    <Btn label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} variant="secondary" onClick={() => setXfer(true)} />
  </> : undefined;
  return (
    <>
      {view === "phieu" ? <Vouchers key={fundId} funds={funds.data ?? []} cats={cats.data ?? []} fundId={fundId} setFundId={setFundId} reloadKey={tick} onAdd={setAdd} onXfer={() => setXfer(true)} tabs={tabs} view={view} onView={setView} />
        : <ViewShell tabs={tabs} view={view} onView={setView} note={VIEW_NOTE[view]} actions={actions}>
          {view === "tong-quy" && <Funds funds={funds.data ?? []} loading={funds.loading} reloadKey={tick} onOpen={openVouchers} onAdd={setAdd} />}
          {view === "so-chi-tiet" && <Ledger funds={funds.data ?? []} />}
          {view === "chuyen-quy" && <Transfers funds={funds.data ?? []} reloadKey={tick} onNew={() => setXfer(true)} onChanged={() => { funds.reload(); setTick((x) => x + 1); }} />}
          {view === "doi-soat" && <Recon />}
        </ViewShell>}
      {xfer && <TransferForm funds={funds.data ?? []} onClose={() => setXfer(false)} onSaved={() => { setXfer(false); funds.reload(); setTick((x) => x + 1); setView("chuyen-quy"); }} />}
      {add && <VoucherForm dir={add} funds={funds.data ?? []} cats={cats.data ?? []} onClose={() => setAdd(null)} onSaved={() => { setAdd(null); funds.reload(); setTick((x) => x + 1); }} />}
    </>
  );
}

/** Khung các view phụ (Tổng quỹ, Sổ chi tiết, Chuyển quỹ, Đối soát ca): cùng thanh tab + nút như danh sách phiếu. */
function ViewShell({ tabs, view, onView, note, actions, children }: { tabs: { value: string; label: string }[]; view: string; onView: (v: string) => void; note: string; actions?: ReactNode; children: ReactNode }) {
  const compact = useCompact();
  return (
    <Layout height="fill" padding={0}
      header={<LayoutHeader hasDivider label="Công cụ sổ quỹ">
        <VStack gap={3} padding={compact ? 3 : 4}>
          <HStack gap={3} vAlign="center" wrap="wrap"><StackItem size="fill"><Note>{note}</Note></StackItem><HStack gap={2} wrap="wrap">{actions}</HStack></HStack>
          {tabs.length > 1 ? <TabList value={view} onChange={onView} size="sm">{tabs.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}</TabList> : null}
        </VStack>
      </LayoutHeader>}
      content={<LayoutContent padding={compact ? 3 : 4} label={VIEW_LABEL[view as View] ?? "Sổ quỹ"}>{children}</LayoutContent>} />
  );
}

const vTone = (s: string) => (s === "posted" ? "ok" : s === "pending_approval" ? "warn" : "danger") as any;
const vLabel = (s: string) => (s === "posted" ? "Đã ghi" : s === "pending_approval" ? "Chờ duyệt" : s === "cancelled" ? "Đã huỷ" : s);
const sgn = (x: any) => (x.direction === "in" ? x.amount : -x.amount);

function Funds({ funds, loading, reloadKey, onOpen, onAdd }: { funds: any[]; loading: boolean; reloadKey: number; onOpen: (fundId?: string) => void; onAdd: (d: "in" | "out") => void }) {
  const can = useCan();
  const monthFrom = rangeOf("month").from, today = todayVN();
  const recent = useAsync(() => get("/vouchers", { from: monthFrom, to: today, limit: 10 }), [reloadKey]);
  const sum = recent.data?.summary;
  const total = funds.reduce((a, f) => a + f.balance, 0);
  if (loading) return <Spinner />;
  return (
    <div className="stack">
      <KpiRow cols={funds.length + 1 > 5 ? 3 : funds.length + 1} items={[
        { label: "Tổng số dư", value: <span style={{ color: total < 0 ? "var(--danger)" : undefined }}>{money(total)}</span>, sub: `${funds.length} quỹ` },
        ...funds.map((f) => ({ label: f.name, value: <span style={{ color: f.balance < 0 ? "var(--danger)" : undefined }}>{money(f.balance)}</span>, sub: f.type === "bank" ? "Ngân hàng" : "Tiền mặt", onClick: () => onOpen(String(f.id)) })),
      ]} />
      <div className="two-col wide-left">
        <Card title="Phiếu thu chi gần đây" className="finance-recent" actions={<Button size="sm" variant="ghost" onClick={() => onOpen()}>Xem tất cả →</Button>}>
          {recent.loading ? <Spinner /> : (
            <DataTable rows={recent.data ? items<any>(recent.data) : []} rowKey={(x) => x.id} onRowClick={() => onOpen()}
              emptyState={<EmptyState title="Tháng này chưa có phiếu thu chi" hint="Lập phiếu để ghi nhận tiền vào / ra các quỹ." action={can("finance.write") ? <div className="row wrap" style={{ justifyContent: "center" }}><Button variant="soft" onClick={() => onAdd("in")}>+ Phiếu thu</Button><Button onClick={() => onAdd("out")}>+ Phiếu chi</Button></div> : undefined} />}
              cols={[
                { key: "c", label: "Mã", title: true, render: (x) => <b className="nw">{x.code}</b> },
                { key: "t", label: "Thời gian", render: (x) => <span className="nw">{fmtDateTime(x.createdAt)}</span> },
                { key: "n", label: "Nội dung", render: (x) => x.counterparty || x.note || x.categoryName || "—" },
                { key: "f", label: "Quỹ", hideBelow: 1440, render: (x) => x.fundName },
                { key: "a", label: "Số tiền", num: true, render: (x) => <b className="money" style={{ color: x.direction === "in" ? "var(--accent)" : undefined }}>{x.direction === "in" ? "+" : "−"}{money(x.amount)}</b> },
              ]} />
          )}
        </Card>
        <div className="stack">
          <KpiRow cols={2} items={[
            { label: "Thu tháng này", value: sum ? money(sum.totalIn) : "—", tone: "ok" },
            { label: "Chi tháng này", value: sum ? money(sum.totalOut) : "—" },
            { label: "Chênh lệch thu − chi", value: sum ? money(sum.totalIn - sum.totalOut) : "—", tone: sum && sum.totalIn - sum.totalOut < 0 ? "danger" : undefined },
            { label: "Phiếu chờ duyệt", value: sum?.pending ?? "—", tone: sum?.pending ? "warn" : undefined },
          ]} />
        </div>
      </div>
    </div>
  );
}

const REF_LABEL: Record<string, string> = {
  order: "Đơn hàng", stock_doc: "Phiếu nhập / xuất kho", import_batch: "Lô nhập hàng", shift_cash: "Nộp tiền ca", settlement: "Đối soát sàn", quote: "Báo giá", invoice: "Hoá đơn",
  customer: "Khách hàng", assembly_order: "Lệnh sơ chế", sepay_event: "Giao dịch SePay", payroll_item: "Bảng lương", salary_advance: "Tạm ứng lương", fund_transfer: "Chuyển quỹ", debt_payment: "Thanh toán công nợ",
  service_purchase: "Mua dịch vụ", order_deposit: "Đặt cọc đơn",
};
const TIME_OPTS: { v: Preset; label: string }[] = [{ v: "today", label: "Hôm nay" }, { v: "yesterday", label: "Hôm qua" }, { v: "7d", label: "7 ngày qua" }, { v: "month", label: "Tháng này" }, { v: "lastMonth", label: "Tháng trước" }, { v: "custom", label: "Tuỳ chọn" }];
const signed = (x: any) => `${x.direction === "in" ? "+" : "−"}${money(x.amount)}`;

/** Đầu kỳ / thu / chi / tồn của các quỹ thật (bỏ quỹ trung gian COD, sàn, thẻ) trong khoảng ngày — cộng từ sổ quỹ từng quỹ. */
function useFundTotals(funds: any[], fundId: string, from: string, to: string, reloadKey: number) {
  const ids = fundId ? [fundId] : funds.filter((f) => f.active !== 0 && !CLEARING.includes(f.type)).map((f) => String(f.id));
  return useAsync(async () => {
    if (!ids.length) return null;
    const all = await Promise.all(ids.map((id) => get(`/funds/${id}/ledger`, { from, to }, { silent: true }).catch(() => null)));
    const ok = all.filter(Boolean) as any[];
    if (!ok.length) return null;
    return ok.reduce((a, d) => ({ opening: a.opening + d.opening, totalIn: a.totalIn + d.totalIn, totalOut: a.totalOut + d.totalOut, closing: a.closing + d.closing }), { opening: 0, totalIn: 0, totalOut: 0, closing: 0 });
  }, [ids.join(","), from, to, reloadKey]);
}

function VoucherDetail({ x, onAct }: { x: any; onAct: (x: any) => void }) {
  const can = useCan();
  const act = x.refType === "fund_transfer" ? null
    : can("finance.write") && x.status === "posted" && !x.reversesId ? "Đảo phiếu"
    : x.status === "pending_approval" && x.refType !== "salary_advance" && (can("finance.approve") || can("finance.write")) ? (can("finance.approve") ? "Từ chối" : "Huỷ phiếu") : null;
  return (
    <VStack gap={3} padding={3}>
      <Meta>
        <MetadataListItem label="Quỹ">{x.fundName}</MetadataListItem>
        <MetadataListItem label="Chứng từ gốc">{x.refType ? `${REF_LABEL[x.refType] ?? x.refType}${x.refId ? ` #${x.refId}` : ""}` : "Phiếu lập tay"}</MetadataListItem>
        <MetadataListItem label="Hạch toán">{x.refType === "fund_transfer" ? "Chuyển quỹ — không tính lãi lỗ" : x.pnlLine ? "Có ghi vào kết quả kinh doanh" : "Không tính vào lãi lỗ"}</MetadataListItem>
        <MetadataListItem label="Kỳ">{x.period}</MetadataListItem>
        <MetadataListItem label="Ghi chú">{x.note || "—"}</MetadataListItem>
        {x.reversesId ? <MetadataListItem label="Phiếu đảo">Đảo phiếu #{x.reversesId}</MetadataListItem> : null}
      </Meta>
      {act ? <HStack gap={2}><Btn label={act} variant="secondary" size="sm" onClick={() => onAct(x)} /></HStack> : null}
    </VStack>
  );
}

function Vouchers({ funds, cats: _cats, fundId, setFundId, reloadKey, onAdd, onXfer, tabs, view, onView }: { funds: any[]; cats: any[]; fundId: string; setFundId: (v: string) => void; reloadKey: number; onAdd: (d: "in" | "out") => void; onXfer: () => void; tabs: { value: string; label: string }[]; view: string; onView: (v: string) => void }) {
  const can = useCan();
  const compact = useCompact();
  const [range, setRange] = useState<DateRange>(() => rangeOf("month"));
  const [dir, setDir] = useState(""), [status, setStatus] = useState(""), [q, setQ] = useState("");
  const [rev, setRev] = useState<any>(null);
  const [tick, setTick] = useState(0);
  const list = usePagedList<any>("/vouchers", { from: range.from, to: range.to, fundId, direction: dir, status, q, limit: 50 }, [range.from, range.to, fundId, dir, status, q, reloadKey, tick]);
  const tot = useFundTotals(funds, fundId, range.from, range.to, reloadKey + tick);
  const sum = list.extra?.summary;
  const t = tot.data;
  const fund = funds.find((f) => String(f.id) === fundId);
  const write = can("finance.write");
  const dirty = !!(fundId || dir || status);
  const reset = () => { setFundId(""); setDir(""); setStatus(""); };
  const exportCsv = () => downloadCsv(`phieu-thu-chi-${range.from}_${range.to}`, ["Mã", "Loại", "Thời gian", "Quỹ", "Hạng mục", "Đối tượng", "Ghi chú", "Trạng thái", "Số tiền"],
    list.rows.map((x) => [x.code, x.direction === "in" ? "Thu" : "Chi", fmtDateTime(x.createdAt), x.fundName, x.categoryName, x.counterparty, x.note, vLabel(x.status), sgn(x)]));
  const cols: Col<any>[] = [
    { key: "c", header: "Mã phiếu", width: 180, render: (x) => <Text weight="semibold">{x.code}</Text> },
    { key: "t", header: "Thời gian", width: 140, render: (x) => <Text hasTabularNumbers>{fmtDateTime(x.createdAt)}</Text> },
    { key: "k", header: "Loại thu chi", fill: 1, render: (x) => <Text maxLines={1}>{x.categoryName}</Text> },
    { key: "n", header: "Người nộp / nhận · ghi chú", fill: 2, render: (x) => <Text maxLines={1}>{[x.counterparty, x.note].filter(Boolean).join(" · ") || "—"}</Text> },
    { key: "f", header: "Quỹ", fill: 1, off: true, render: (x) => <Text maxLines={1}>{x.fundName}</Text> },
    { key: "a", header: "Giá trị", width: 140, align: "end", render: (x) => <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> },
    { key: "s", header: "Trạng thái", width: 150, render: (x) => x.reversesId ? <AxBadge variant="neutral" label="Phiếu đảo" /> : x.refType === "fund_transfer" && x.status === "posted" ? <AxBadge variant="info" label="Chuyển quỹ" /> : <StatusBadge s={x.status} /> },
  ];
  const kpis = [
    { label: "Quỹ đầu kỳ", value: t ? money(t.opening) : "—" },
    { label: "Tổng thu", value: t ? "+" + money(t.totalIn) : "—", tone: "green" as const },
    { label: "Tổng chi", value: t ? "−" + money(t.totalOut) : "—", tone: "red" as const },
    { label: fund ? `Tồn ${fund.name}` : "Tồn quỹ", value: t ? money(t.closing) : "—", sub: fund ? undefined : "Tiền mặt + ngân hàng" },
  ];
  const mobileTop = (
    <AxCard variant="muted" padding={3}>
      <VStack gap={2}>
        <Text type="supporting" size="xsm" color="secondary">{fund ? `Tồn ${fund.name}` : "Tồn quỹ"} · {TIME_OPTS.find((o) => o.v === range.preset)?.label.toLowerCase()}</Text>
        <Text type="large" weight="semibold" hasTabularNumbers>{t ? money(t.closing) : "—"}</Text>
        <HStack gap={3} wrap="wrap">
          <Text size="sm" color="secondary">Đầu kỳ <Tone>{t ? money(t.opening) : "—"}</Tone></Text>
          <Text size="sm" color="secondary">Thu <Tone tone="green">{t ? "+" + money(t.totalIn) : "—"}</Tone></Text>
          <Text size="sm" color="secondary">Chi <Tone tone="red">{t ? "−" + money(t.totalOut) : "—"}</Tone></Text>
        </HStack>
      </VStack>
    </AxCard>
  );
  const filters = <>
    <FilterGroup title="Thời gian">
      <RadioList label="Thời gian" isLabelHidden value={range.preset} onChange={(v) => setRange(v === "custom" ? { ...range, preset: "custom" } : rangeOf(v as Exclude<Preset, "custom">))}>
        {TIME_OPTS.map((o) => <RadioListItem key={o.v} value={o.v} label={o.label} />)}
      </RadioList>
      {range.preset === "custom" ? <VStack gap={2}>
        <DateInput label="Từ ngày" size="sm" value={range.from as any} onChange={(v) => v && setRange({ preset: "custom", from: v, to: range.to < v ? v : range.to })} />
        <DateInput label="Đến ngày" size="sm" value={range.to as any} onChange={(v) => v && setRange({ preset: "custom", from: range.from > v ? v : range.from, to: v })} />
      </VStack> : null}
    </FilterGroup>
    <FilterGroup title="Quỹ"><Pick label="Quỹ" isLabelHidden value={fundId} onChange={setFundId} placeholder="Tất cả quỹ" options={funds.map((f) => ({ value: String(f.id), label: f.name }))} /></FilterGroup>
    <FilterGroup title="Loại chứng từ">
      <RadioList label="Loại chứng từ" isLabelHidden value={dir || "all"} onChange={(v) => setDir(v === "all" ? "" : v)}>
        <RadioListItem value="all" label="Thu & chi" /><RadioListItem value="in" label="Phiếu thu" /><RadioListItem value="out" label="Phiếu chi" />
      </RadioList>
    </FilterGroup>
    <FilterGroup title="Trạng thái">
      <RadioList label="Trạng thái" isLabelHidden value={status || "all"} onChange={(v) => setStatus(v === "all" ? "" : v)}>
        <RadioListItem value="all" label="Tất cả" /><RadioListItem value="posted" label="Đã ghi sổ" /><RadioListItem value="pending_approval" label="Chờ duyệt" /><RadioListItem value="cancelled" label="Đã huỷ" />
      </RadioList>
    </FilterGroup>
    {dirty ? <Btn label="Xoá lọc" variant="ghost" size="sm" onClick={reset} /> : null}
  </>;
  const foot = sum ? <Note>Hiển thị {list.rows.length} / {sum.count} phiếu{sum.pending ? ` · ${sum.pending} phiếu chờ duyệt` : ""}</Note> : undefined;
  return (
    <>
      <ListScreen<any>
        title="Phiếu thu chi" note={VIEW_NOTE.phieu} tabs={tabs.length > 1 ? tabs : undefined} tab={view} onTab={onView}
        actions={<>
          {write && !compact ? <>
            <Btn label="Phiếu thu" icon={<Icon icon={Plus} />} variant="secondary" onClick={() => onAdd("in")} />
            <Btn label="Phiếu chi" icon={<Icon icon={Minus} />} variant="secondary" onClick={() => onAdd("out")} />
            <Btn label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} variant="secondary" onClick={onXfer} />
          </> : null}
          {write && compact ? <Btn label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} variant="secondary" size="sm" onClick={onXfer} /> : null}
          {!compact ? <Btn label="Xuất file" icon={<Icon icon={Download} />} variant="ghost" isDisabled={!list.rows.length} onClick={exportCsv} /> : null}
        </>}
        kpis={kpis} mobileTop={mobileTop} foot={foot}
        filters={filters} searchPh="Theo mã phiếu, người nộp / nhận, ghi chú" search={q} onSearch={setQ}
        cols={cols} rows={list.rows} idKey="id" loading={list.loading} error={!!list.error} onRetry={() => setTick((x) => x + 1)} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(x) => <VoucherDetail x={x} onAct={setRev} />}
        card={(x) => ({ title: x.categoryName ?? (x.direction === "in" ? "Phiếu thu" : "Phiếu chi"), desc: [x.code, fmtTime(x.createdAt), x.counterparty].filter(Boolean).join(" · "), end: <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> })}
        empty={{ title: dirty || q ? "Không có phiếu nào khớp bộ lọc" : "Chưa có phiếu trong khoảng này", description: "Phiếu thu / chi tiền mặt và ngân hàng hiện ở đây.", action: write ? "+ Phiếu chi" : undefined, onAction: () => onAdd("out") }}
        mobileFooter={write ? <HStack gap={2} padding={3}>
          <StackItem size="fill"><Btn label="Phiếu thu" icon={<Icon icon={Plus} />} variant="secondary" width="100%" onClick={() => onAdd("in")} /></StackItem>
          <StackItem size="fill"><Btn label="Phiếu chi" icon={<Icon icon={Minus} />} variant="primary" width="100%" onClick={() => onAdd("out")} /></StackItem>
        </HStack> : undefined} />
      {rev && <ReverseSheet v={rev} onClose={() => setRev(null)} onDone={() => { setRev(null); setTick((x) => x + 1); }} />}
    </>
  );
}

function Transfers({ funds, reloadKey, onNew, onChanged }: { funds: any[]; reloadKey: number; onNew: () => void; onChanged: () => void }) {
  const can = useCan();
  const [range, setRange] = useState<DateRange>(() => rangeOf("month"));
  const [fundId, setFundId] = useState("");
  const [rev, setRev] = useState<any>(null);
  const list = usePagedList<any>("/fund-transfers", { from: range.from, to: range.to, fundId, limit: 50 }, [range.from, range.to, fundId, reloadKey]);
  const posted = list.rows.filter((x) => x.status === "posted");
  return (
    <div className="stack">
      <FilterBar dirty={!!fundId} onReset={() => setFundId("")} activeCount={fundId ? 1 : 0} advanced={<FilterSelect label="Quỹ" value={fundId} onChange={setFundId} options={funds.map((x) => ({ v: String(x.id), label: x.name }))} />}>
        <DateRangeFilter value={range} onChange={setRange} />
      </FilterBar>
      <KpiRow cols={3} items={[
        { label: "Số lần chuyển", value: posted.length, sub: list.rows.length - posted.length ? `${list.rows.length - posted.length} đã đảo` : undefined },
        { label: "Tổng tiền đã chuyển", value: money(posted.reduce((a, x) => a + x.amount, 0)) },
        { label: "Ảnh hưởng lãi lỗ", value: money(0), sub: "Chỉ đổi quỹ, không phải thu / chi" },
      ]} />
      {list.loading ? <Spinner /> : (
        <DataTable rows={list.rows} rowKey={(x) => x.id} hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={list.loadMore}
          emptyState={<EmptyState title="Chưa có lần chuyển quỹ nào" hint="Dùng khi nộp tiền mặt vào ngân hàng hoặc rút ngân hàng về quỹ tiền mặt." action={can("finance.write") ? <Button onClick={onNew}>⇄ Chuyển quỹ</Button> : undefined} />}
          cols={[
            { key: "c", label: "Mã", title: true, sort: (x) => x.code, render: (x) => <b className="nw">{x.code}</b> },
            { key: "t", label: "Thời gian", sort: (x) => x.createdAt, render: (x) => <span className="nw">{fmtDateTime(x.createdAt)}</span> },
            { key: "r", label: "Từ quỹ → Đến quỹ", render: (x) => <span>{x.fromFundName} <span className="muted">→</span> {x.toFundName}</span> },
            { key: "v", label: "Phiếu", hideBelow: 1280, render: (x) => <span className="small muted"><span className="nw">{x.outVoucherCode}</span> · <span className="nw">{x.inVoucherCode}</span></span> },
            { key: "n", label: "Ghi chú", hideBelow: 1440, render: (x) => x.note || "—" },
            { key: "s", label: "TT", render: (x) => <Badge tone={x.status === "posted" ? "ok" : "danger"}>{x.status === "posted" ? "Đã ghi" : "Đã đảo"}</Badge> },
            { key: "a", label: "Số tiền", num: true, sort: (x) => x.amount, render: (x) => <b className="money">{money(x.amount)}</b> },
            { key: "x", label: "", render: (x) => (can("finance.write") && x.status === "posted" ? <Button size="sm" variant="ghost" onClick={() => setRev(x)}>Đảo</Button> : null) },
          ]} />
      )}
      {rev && (
        <Sheet open onClose={() => setRev(null)} title={`Đảo chuyển quỹ ${rev.code}`}>
          <ReverseTransfer t={rev} onDone={() => { setRev(null); onChanged(); }} />
        </Sheet>
      )}
    </div>
  );
}
function ReverseTransfer({ t, onDone }: { t: any; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  return (
    <div className="stack">
      <Banner>Đảo cả cặp phiếu: {money(t.amount)} quay lại <b>{t.fromFundName}</b> và rút khỏi <b>{t.toFundName}</b>. Phiếu cũ không bị sửa; hai phiếu đảo được ghi ở kỳ hiện tại.</Banner>
      <TextArea label="Lý do đảo" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button block variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); try { await post(`/fund-transfers/${t.id}/reverse`, { reason: reason.trim() }); toast("Đã đảo cả cặp phiếu", "ok"); onDone(); } catch {} finally { setBusy(false); } }}>Đảo chuyển quỹ {money(t.amount)}</Button>
    </div>
  );
}

/** Chuyển tiền giữa các quỹ: một thao tác tạo cặp phiếu chi + phiếu thu liên kết; client gửi khoá chống bấm đúp. */
function TransferForm({ funds, onClose, onSaved }: { funds: any[]; onClose: () => void; onSaved: () => void }) {
  const real = funds.filter((f) => f.active !== 0 && !CLEARING.includes(f.type));
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [amount, setAmount] = useState(0), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const key = useRef(uuid());
  const fromId = from || String(real[0]?.id ?? "");
  const toId = to && to !== fromId ? to : String(real.find((f) => String(f.id) !== fromId)?.id ?? "");
  const src = real.find((f) => String(f.id) === fromId), dst = real.find((f) => String(f.id) === toId);
  const over = !!src && amount > src.balance;
  return (
    <Sheet open onClose={onClose} title="Chuyển tiền giữa các quỹ" footer={<Button block size="lg" loading={busy} disabled={!src || !dst || amount <= 0 || over || fromId === toId} onClick={async () => {
      setBusy(true);
      try { await post("/fund-transfers", { fromFundId: Number(fromId), toFundId: Number(toId), amount, idempotencyKey: key.current, ...(note.trim() ? { note: note.trim() } : {}) }); toast("Đã chuyển quỹ — tạo cặp phiếu chi / thu", "ok"); onSaved(); } catch {} finally { setBusy(false); }
    }}>Chuyển {amount > 0 ? money(amount) : "quỹ"}</Button>}>
      <div className="stack">
        <Banner tone="info">Tạo một phiếu chi ở quỹ nguồn và một phiếu thu ở quỹ đích, liên kết với nhau. Không tính vào lãi lỗ.</Banner>
        <Select label="Từ quỹ" value={fromId} onChange={(e) => setFrom(e.target.value)}>{real.map((f) => <option key={f.id} value={f.id}>{f.name} — {money(f.balance)}</option>)}</Select>
        <Select label="Đến quỹ" value={toId} onChange={(e) => setTo(e.target.value)}>{real.filter((f) => String(f.id) !== fromId).map((f) => <option key={f.id} value={f.id}>{f.name} — {money(f.balance)}</option>)}</Select>
        <MoneyInput label="Số tiền (₫)" value={amount} onChange={setAmount} />
        {src && <div className="row between small" style={{ gap: 8 }}><span className="muted" style={{ minWidth: 0 }}>Số dư {src.name}: <b className="money" style={{ color: over ? "var(--danger)" : undefined }}>{money(src.balance)}</b></span>{src.balance > 0 && <Button size="sm" variant="ghost" style={{ whiteSpace: "nowrap", flexShrink: 0 }} onClick={() => setAmount(src.balance)}>Chuyển hết</Button>}</div>}
        {over && <Banner tone="danger">Quỹ nguồn không đủ số dư để chuyển.</Banner>}
        {src && dst && amount > 0 && !over && <div className="card flat" style={{ padding: 12 }}><div className="small muted">Sau khi chuyển</div><div className="row between"><span>{src.name}</span><b className="money">{money(src.balance - amount)}</b></div><div className="row between"><span>{dst.name}</span><b className="money">{money(dst.balance + amount)}</b></div></div>}
        <TextArea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} placeholder="vd: Nộp tiền mặt cuối ngày vào ngân hàng" />
      </div>
    </Sheet>
  );
}

function VoucherForm({ dir, funds, cats, onClose, onSaved }: { dir: "in" | "out"; funds: any[]; cats: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ direction: dir as string, fundId: "", categoryId: "", amount: 0, counterparty: "", note: "" });
  const [busy, setBusy] = useState(false);
  const fc = cats.filter((c) => !c.direction || c.direction === f.direction);
  return (
    <Sheet open onClose={onClose} title="Lập phiếu thu / chi" footer={<Button block size="lg" loading={busy} disabled={!(f.fundId || funds[0]) || !(f.categoryId || fc[0]) || f.amount <= 0} onClick={async () => {
      setBusy(true);
      try { const r = await post("/vouchers", { direction: f.direction, fundId: Number(f.fundId || funds[0]?.id), categoryId: Number(f.categoryId || fc[0]?.id), amount: f.amount, ...(f.counterparty ? { counterparty: f.counterparty } : {}), ...(f.note ? { note: f.note } : {}) }); toast(r?.status === "pending_approval" ? "Phiếu chi lớn — đã gửi duyệt" : "Đã lập phiếu", "ok"); onSaved(); } catch {} finally { setBusy(false); }
    }}>Lưu phiếu</Button>}>
      <div className="stack">
        <div className="seg">{[["out", "Phiếu chi"], ["in", "Phiếu thu"]].map(([k, l]) => <button key={k} aria-pressed={f.direction === k} onClick={() => setF({ ...f, direction: k, categoryId: "" })}>{l}</button>)}</div>
        <Select label="Quỹ" value={f.fundId || funds[0]?.id || ""} onChange={(e) => setF({ ...f, fundId: e.target.value })}>{funds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select label="Hạng mục" value={f.categoryId || fc[0]?.id || ""} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{fc.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <MoneyInput label="Số tiền (₫)" value={f.amount} onChange={(n) => setF({ ...f, amount: n })} />
        <Input label="Đối tượng (người nhận / nộp)" value={f.counterparty} onChange={(e) => setF({ ...f, counterparty: e.target.value })} />
        <TextArea label="Ghi chú" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Sheet>
  );
}
function ReverseSheet({ v, onClose, onDone }: { v: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const can = useCan();
  if (v.status === "pending_approval") {
    const reject = can("finance.approve");
    return (
      <Sheet open onClose={onClose} title={`${reject ? "Từ chối" : "Huỷ"} phiếu ${v.code}`} footer={<Button block variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); try { await post(`/vouchers/${v.id}/${reject ? "reject" : "cancel"}`, { reason }); toast(reject ? "Đã từ chối phiếu" : "Đã huỷ phiếu", "ok"); onDone(); } catch {} finally { setBusy(false); } }}>{reject ? "Từ chối phiếu" : "Huỷ phiếu"} {money(v.amount)}</Button>}>
        <div className="stack"><Banner>Phiếu chờ duyệt chưa tác động quỹ. Phiếu thuộc kỳ đã khoá sổ không duyệt được — hãy từ chối rồi lập phiếu mới ở kỳ hiện tại.</Banner><TextArea label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </Sheet>
    );
  }
  return (
    <Sheet open onClose={onClose} title={`Đảo phiếu ${v.code}`} footer={<Button block variant="danger" loading={busy} disabled={!reason.trim()} onClick={async () => { setBusy(true); try { await post(`/vouchers/${v.id}/reverse`, { reason }); toast("Đã tạo phiếu đảo", "ok"); onDone(); } catch {} finally { setBusy(false); } }}>Tạo phiếu đảo {money(v.amount)}</Button>}>
      <div className="stack"><Banner>Phiếu cũ không bị sửa; hệ thống tạo phiếu đảo ở kỳ hiện tại.</Banner><TextArea label="Lý do đảo" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
    </Sheet>
  );
}

function Recon() {
  const [day, setDay] = useState(todayVN());
  const r = useAsync(() => get("/reconcile/shifts", { day }).then((x) => items<any>(x)), [day]);
  const rows = r.data ?? [];
  return (
    <div className="stack">
      <FilterBar>
        <Input label="Ngày" type="date" value={day} max={todayVN()} onChange={(e) => setDay(e.target.value)} />
        <Button size="sm" variant="ghost" onClick={() => setDay(todayVN(-1))}>Hôm qua</Button><Button size="sm" variant="ghost" onClick={() => setDay(todayVN())}>Hôm nay</Button>
        <span style={{ marginLeft: "auto" }}><ExportButton filename={`doi-soat-ca-${day}`} rows={r.data ?? []} columns={[{ label: "Ca", value: (x: any) => x.id }, { label: "Thu ngân", value: (x: any) => x.cashierName }, { label: "Dự kiến", value: (x: any) => x.expectedCash }, { label: "Kiểm đếm", value: (x: any) => x.countedCash }, { label: "Chênh lệch", value: (x: any) => x.diff }, { label: "Lý do", value: (x: any) => x.diffReason }]} /></span>
      </FilterBar>
      {!r.loading && <KpiRow items={[
        { label: "Số ca", value: rows.length },
        { label: "Tiền mặt dự kiến", value: money(rows.reduce((a, x) => a + (x.expectedCash ?? 0), 0)) },
        { label: "Kiểm đếm", value: money(rows.reduce((a, x) => a + (x.countedCash ?? 0), 0)) },
        { label: "Ca lệch tiền", value: rows.filter((x) => x.diff).length, tone: rows.some((x) => x.diff) ? "warn" : "ok", sub: rows.some((x) => x.diff) ? `Tổng lệch ${money(rows.reduce((a, x) => a + (x.diff ?? 0), 0))}` : "Tất cả khớp" },
      ]} />}
      {r.loading ? <Spinner /> : <DataTable rows={rows} rowKey={(x) => x.id} emptyState={<EmptyState title="Không có ca nào trong ngày này" hint="Ca bán hàng được mở ở màn Bán hàng." action={<Button variant="ghost" onClick={() => setDay(todayVN(-1))}>Xem hôm qua</Button>} />} rowClass={(x) => (x.diff ? "bad" : "")} cols={[
        { key: "s", label: "Ca", title: true, render: (x) => <b>#{x.id} {x.cashierName ?? ""}</b> },
        { key: "t", label: "Giờ", render: (x) => `${fmtTime(x.openedAt)} – ${x.closedAt ? fmtTime(x.closedAt) : "đang mở"}` },
        { key: "e", label: "Dự kiến", right: true, render: (x) => money(x.expectedCash) },
        { key: "c", label: "Kiểm đếm", right: true, render: (x) => x.countedCash != null ? money(x.countedCash) : "—" },
        { key: "d", label: "Chênh lệch", right: true, render: (x) => { if (x.status !== "closed") return <Badge>Đang mở</Badge>; const d = x.diff ?? 0; return d ? <Badge tone="warn">{money(d)}</Badge> : <Badge tone="ok">Khớp</Badge>; } },
        { key: "r", label: "Lý do", render: (x) => x.diffReason ?? "—" },
      ]} />}
    </div>
  );
}
