// M1 Danh sách phiếu nhập hàng + M2 tạo/sửa phiếu (bảng sửa tại chỗ + cột tóm tắt) + M3 chi phí nhập. Nối /purchase-receipts, /stock-docs/:id/purchase.
import { useEffect, useMemo, useRef, useState } from "react";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { NUM_LOCALE } from "../../format";

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Trash2, Save, Check, Plus, Printer, Undo2, Copy, X, CircleCheck, Upload } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { downloadFile } from "../../download";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { selectAllOnFocus } from "../../components/ui";
import { ProductPicker, SupplierPicker, type ProductLite } from "../../components/pickers";
import NhapDongDialog, { type ImportedLine, type ImportMeta } from "./NhapDong";
import { Meta, Check as Chk, Col, dmy, FilterGroup, KV, ListScreen, Money, Note, StatusBadge, useCompact, vnd, Pick } from "./kit";
import { SkeletonDetail, SkeletonRows } from "../../components/skeleton";
import { confirmDialog } from "../../components/confirm";
import { MoneyBox } from "../../components/money-box";

type Row = Record<string, any>;

// ---------------------------------------------------------------- chi tiết một phiếu (mở rộng dưới dòng)
function PhieuDetail({ r, reload, onCopy }: { r: Row; reload: () => void; onCopy: (id: number) => void }) {
  const can = useCan();
  const [t, setT] = useState("hang");
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { get(`/purchase-receipts/${r.id}`).then(setD).catch(() => setErr(true)); }, [r.id]);
  if (err) return <VStack padding={3}><Banner status="error" title="Không tải được chi tiết phiếu" /></VStack>;
  if (!d) return <VStack padding={3}><SkeletonDetail title pairs={6} /></VStack>;
  const bill = d.bill;
  const cost = can("prices.view_cost");
  return (
    <VStack gap={3} padding={3}>
      <TabList value={t} onChange={setT} size="sm" hasDivider>
        <Tab value="hang" label="Hàng & tiền" /><Tab value="tt" label="Thanh toán" /><Tab value="tra" label={`Trả hàng (${d.returns.length})`} />
      </TabList>
      {t === "hang" ? (
        <VStack gap={3}>
          <Table<Row> data={d.lines} idKey="id" density="compact" dividers="rows" columns={[
            { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 120 }), renderCell: (l) => <Text>{l.productName}</Text> },
            { key: "sl", header: "SL nhận (kg)", width: pixel(110), align: "end", renderCell: (l) => <Text hasTabularNumbers>{(l.qtyMilli / 1000).toLocaleString(NUM_LOCALE)}</Text> },
            ...(cost ? [
              { key: "gia", header: "Đơn giá", width: pixel(100), align: "end" as const, renderCell: (l: Row) => <Text hasTabularNumbers>{(l.unitCost ?? 0).toLocaleString(NUM_LOCALE)}</Text> },
              { key: "von", header: "Giá vốn lô", width: pixel(100), align: "end" as const, renderCell: (l: Row) => <Text hasTabularNumbers>{(l.landedUnitCost ?? l.unitCost ?? 0).toLocaleString(NUM_LOCALE)}</Text> },
              { key: "tt", header: "Thành tiền", width: pixel(110), align: "end" as const, renderCell: (l: Row) => <Text hasTabularNumbers>{((l.amount ?? 0) - (l.discount ?? 0)).toLocaleString(NUM_LOCALE)}</Text> },
            ] : []),
            { key: "hsd", header: "HSD · lô", width: pixel(130), renderCell: (l) => <Text type="supporting" size="xsm">{dmy(l.expiresAt)} · {l.lotCode ?? "—"}</Text> },
          ]} />
          {bill?.isProvisional ? <Badge variant="warning" label="HĐ tạm tính: chưa có số hoá đơn NCC" /> : null}
          {d.costs.length ? <Note>Chi phí nhập: {d.costs.map((c: Row) => `${c.typeName} ${vnd(c.amount)}`).join(" · ")}</Note> : null}
          {bill ? (
            <Meta>
              {cost ? <MetadataListItem label="Giảm giá">{vnd(bill.discountAmount)}</MetadataListItem> : null}
              {cost ? <MetadataListItem label="Chi phí NCC thu hộ">{vnd(bill.costAmount)}</MetadataListItem> : null}
              {cost ? <MetadataListItem label="VAT nhập">{vnd(bill.vatAmount)}</MetadataListItem> : null}
              {bill.total != null ? <MetadataListItem label="Cần trả NCC"><Text weight="semibold">{vnd(bill.total)}</Text></MetadataListItem> : null}
              {bill.paid != null ? <MetadataListItem label="Đã trả">{vnd(bill.paid)}</MetadataListItem> : null}
              {bill.outstanding != null ? <MetadataListItem label="Còn nợ"><Text weight="semibold">{vnd(bill.outstanding)}</Text></MetadataListItem> : null}
              <MetadataListItem label="Hạn trả">{dmy(bill.dueDate)}</MetadataListItem>
              <MetadataListItem label="Ngày hoá đơn">{dmy(bill.invoiceDate)}</MetadataListItem>
            </Meta>
          ) : <Note>Phiếu chưa có hoá đơn mua (chưa ghi sổ hoặc không có NCC).</Note>}
          {d.payReconStatus === "pending" ? <Banner status="warning" title="Thủ kho đã trả tiền mặt — chờ kế toán đối soát"
            endContent={can("debt.write") ? <Button label="Đã đối soát" size="sm" variant="secondary" icon={<Icon icon={CircleCheck} />} onClick={async () => { await post(`/purchase-receipts/${r.id}/reconcile-payment`); toast("Đã đối soát khoản trả", "ok"); reload(); }} /> : undefined} /> : null}
        </VStack>
      ) : t === "tt" ? (
        <Table<Row> data={d.payments ?? []} idKey="code" density="compact" emptyState={<Text color="secondary">Chưa có khoản thanh toán nào cho phiếu này.</Text>} columns={[
          { key: "c", header: "Chứng từ", renderCell: (x) => <Text>{x.code}</Text> },
          { key: "n", header: "Ngày", renderCell: (x) => <Text>{dmy(x.paidAt)}</Text> },
          { key: "m", header: "Hình thức", renderCell: (x) => <Text>{x.kind === "adjustment" ? "Cấn trừ / điều chỉnh" : x.method === "cash" ? "Tiền mặt" : "Chuyển khoản"}</Text> },
          { key: "s", header: "Số tiền", align: "end", renderCell: (x) => <Money n={x.amount} /> },
        ]} />
      ) : (
        <Table<Row> data={d.returns} idKey="id" density="compact" emptyState={<Text color="secondary">Chưa có phiếu trả hàng NCC gắn với {r.code}.</Text>} columns={[
          { key: "c", header: "Phiếu trả", renderCell: (x) => <Text>{x.code}</Text> },
          { key: "n", header: "Ngày", renderCell: (x) => <Text>{dmy(x.createdAt)}</Text> },
          { key: "s", header: "Trạng thái", renderCell: (x) => <StatusBadge s={x.status} /> },
          { key: "t", header: "Giá trị", align: "end", renderCell: (x) => <Money n={x.total} /> },
        ]} />
      )}
      <HStack gap={2} wrap="wrap">
        <Button label="In phiếu" icon={<Icon icon={Printer} />} variant="secondary" size="sm" onClick={() => void downloadFile(`/purchase-receipts/${r.id}/pdf`, {}, `${r.code}.pdf`)} />
        {r.status === "draft" && can("inventory.write") ? <Button label="Sửa phiếu nháp" variant="primary" size="sm" onClick={() => onCopy(-r.id)} /> : null}
        {r.status === "posted" && can("debt.write") && bill?.outstanding > 0 ? <Button label="Thanh toán NCC" variant="secondary" size="sm" onClick={() => navigate(`/debts?supplier=${r.supplierId}`)} /> : null}
        {r.status === "posted" && can("inventory.write") ? <Button label="Trả hàng NCC" icon={<Icon icon={Undo2} />} variant="secondary" size="sm" onClick={() => navigate(`/tra-hang-nhap?receipt=${r.id}`)} /> : null}
        {can("inventory.write") ? <Button label="Sao chép" icon={<Icon icon={Copy} />} variant="ghost" size="sm" onClick={() => onCopy(r.id)} /> : null}
        {r.status === "draft" && can("inventory.write") ? <Button label="Huỷ phiếu nháp" icon={<Icon icon={X} />} variant="destructive" size="sm" onClick={async () => { if (!(await confirmDialog({ title: `Huỷ phiếu nháp ${r.code}?`, message: "Phiếu nháp chưa ghi kho; huỷ xong không khôi phục được.", confirmLabel: "Huỷ phiếu", cancelLabel: "Giữ phiếu", danger: true }))) return; await post(`/stock-docs/${r.id}/cancel`); toast("Đã huỷ phiếu nháp", "ok"); reload(); }} /> : null}
      </HStack>
    </VStack>
  );
}

// ---------------------------------------------------------------- trang danh sách
export default function NhapHang() {
  const can = useCan();
  const [q, setQ] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [period, setPeriod] = useState("month");
  const [stat, setStat] = useState<Record<string, boolean>>({ draft: true, pending_approval: true, posted: true, cancelled: false });
  const [hasDebt, setHasDebt] = useState(false);
  const [prov, setProv] = useState(false);
  type EdTab = { key: number; id: number | null; label: string };
  const [eds, setEds] = useState<{ tabs: EdTab[]; active: number } | null>(null);
  const saveRef = useRef<null | (() => Promise<boolean>)>(null);
  const nk = useRef(1);
  const setEditor = (e: { id: number | null } | null) => setEds(e ? { tabs: [{ key: nk.current, id: e.id, label: e.id ? `Phiếu #${e.id}` : "Phiếu mới" }], active: nk.current++ } : null);
  const switchTab = async (key: number) => { if (saveRef.current && !(await saveRef.current())) return; setEds((x) => (x ? { ...x, active: key } : x)); };
  const addTab = async () => { if (saveRef.current && !(await saveRef.current())) return; setEds((x) => (x ? { tabs: [...x.tabs, { key: nk.current, id: null, label: "Phiếu mới" }], active: nk.current++ } : x)); };
  const [tab, setTab] = useState("ct");
  const range = useMemo(() => {
    const now = new Date(Date.now() + 7 * 3600_000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    if (period === "today") return { from: ymd(now), to: ymd(now) };
    if (period === "week") return { from: ymd(new Date(now.getTime() - 6 * 86400_000)), to: ymd(now) };
    if (period === "month") return { from: ymd(now).slice(0, 8) + "01", to: ymd(now) };
    return {};
  }, [period]);
  const statuses = Object.entries(stat).filter(([, v]) => v).map(([k]) => k);
  const list = usePagedList<Row>("/purchase-receipts", { q, supplierId, hasDebt: hasDebt ? 1 : undefined, provisional: prov ? 1 : undefined, ...range, limit: 50 }, [q, supplierId, hasDebt, prov, period]);
  const rows = list.rows.filter((r) => statuses.includes(r.status));
  const kpi = list.extra?.kpi;
  const debtView = can("debt.view");

  useEffect(() => { if (tab === "tra") navigate("/tra-hang-nhap"); }, [tab]);
  const open = async (id: number) => {
    if (id < 0) return setEditor({ id: -id });
    try { const c = await post(`/purchase-receipts/${id}/copy`); toast("Đã tạo phiếu nháp từ bản sao", "ok"); setEditor({ id: c.id }); list.reload(); } catch { /* toast */ }
  };
  const cols: Col<Row>[] = [
    { key: "code", header: "Mã phiếu", width: 160, render: (r) => <Text weight="semibold">{r.code}</Text> },
    { key: "ngay", header: "Ngày", width: 100, render: (r) => <Text>{dmy(r.postedAt ?? r.createdAt)}</Text> },
    { key: "ncc", header: "Nhà cung cấp", fill: 2, render: (r) => <Text maxLines={1}>{r.supplierName ?? "—"}</Text> },
    { key: "soHd", header: "Số HĐ NCC", width: 120, render: (r) => r.isProvisional ? <Badge variant={r.provisionalOverdue ? "error" : "warning"} label="Tạm tính" /> : <Text>{r.supplierRef ?? "—"}</Text> },
    ...(can("prices.view_cost") ? [
      { key: "gross", header: "Tiền hàng", width: 120, align: "end" as const, off: true, render: (r: Row) => <Money n={r.gross} /> },
      { key: "giam", header: "Giảm giá", width: 110, align: "end" as const, off: true, render: (r: Row) => <Money n={(r.lineDiscount ?? 0) + (r.discountAmount ?? 0)} /> },
      { key: "cp", header: "Chi phí", width: 110, align: "end" as const, off: true, render: (r: Row) => <Money n={r.costAmount} /> },
      { key: "vat", header: "VAT", width: 100, align: "end" as const, off: true, render: (r: Row) => <Money n={r.vatAmount} /> },
    ] : []),
    ...(debtView ? [
      { key: "can", header: "Cần trả", width: 120, align: "end" as const, render: (r: Row) => <Money n={r.status === "posted" ? (r.payable ?? r.totalAmount) : null} bold /> },
      { key: "da", header: "Đã trả", width: 120, align: "end" as const, off: true, render: (r: Row) => <Money n={r.paid} /> },
      { key: "no", header: "Còn nợ", width: 120, align: "end" as const, render: (r: Row) => <Money n={r.outstanding} bold={(r.outstanding ?? 0) > 0} /> },
    ] : []),
    { key: "tt", header: "Trạng thái", width: 124, render: (r) => <StatusBadge s={r.status} /> },
  ];
  return (
    <>
      <ListScreen<Row>
        title="Nhập hàng" note="Phiếu nhập từ nhà cung cấp: lô, hạn dùng, hoá đơn mua và công nợ trong một chỗ."
        actions={<>
          {can("purchasing.write", "inventory.write") ? <Button label="Nhận hàng theo PO" variant="secondary" onClick={() => navigate("/purchase-orders")} /> : null}
          {can("inventory.write") ? <Button label="Phiếu nhập" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setEditor({ id: null })} /> : null}
        </>}
        tabs={[{ value: "ct", label: "Phiếu nhập" }, { value: "tra", label: "Trả hàng NCC" }]} tab={tab} onTab={setTab}
        kpis={kpi ? [
          { label: "Số phiếu đã ghi sổ", value: String(kpi.count), sub: period === "month" ? "Tháng này" : undefined },
          { label: "Giá trị ghi sổ", value: vnd(kpi.value) },
          ...(debtView ? [{ label: "Còn nợ NCC", value: vnd(kpi.debt), isActive: hasDebt, onClick: () => setHasDebt((v) => !v) }] : []),
          { label: "HĐ tạm tính", value: `${kpi.provisional} phiếu`, sub: "Chờ số hoá đơn NCC", isActive: prov, onClick: () => setProv((v) => !v) },
        ] : undefined}
        filters={<>
          <FilterGroup title="Thời gian"><Pick label="Thời gian" isLabelHidden value={period} onChange={(v) => setPeriod(v ?? "month")}
            options={[{ value: "today", label: "Hôm nay" }, { value: "week", label: "7 ngày qua" }, { value: "month", label: "Tháng này" }, { value: "all", label: "Tất cả" }]} /></FilterGroup>
          <FilterGroup title="Nhà cung cấp"><SupplierPicker label="Nhà cung cấp" isLabelHidden activeOnly={false} placeholder="Tất cả NCC" value={supplierId} onChange={(v) => setSupplierId(v)} /></FilterGroup>
          <FilterGroup title="Trạng thái">
            {([["draft", "Nháp"], ["pending_approval", "Chờ duyệt"], ["posted", "Đã ghi sổ"], ["cancelled", "Đã huỷ"]] as const).map(([k, l]) => <Chk key={k} label={l} on={!!stat[k]} onChange={(v) => setStat((s) => ({ ...s, [k]: v }))} />)}
          </FilterGroup>
          {debtView ? <FilterGroup title="Thanh toán"><Chk label="Chỉ phiếu còn nợ" on={hasDebt} onChange={setHasDebt} /></FilterGroup> : null}
          <FilterGroup title="Hoá đơn tạm tính"><Chk label="Chỉ phiếu chưa có số HĐ NCC" on={prov} onChange={setProv} /></FilterGroup>
        </>}
        searchPh="Tìm theo mã phiếu, số HĐ NCC, NCC hoặc tên hàng" search={q} onSearch={setQ}
        cols={cols} rows={rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(r, reload) => <PhieuDetail r={r} reload={() => { reload(); list.reload(); }} onCopy={open} />}
        card={(r) => ({ title: r.supplierName ?? "Phiếu nhập", desc: `${r.code}${r.outstanding != null ? ` · còn nợ ${vnd(r.outstanding)}` : ""}`, end: <StatusBadge s={r.status} /> })}
        fabLabel="+ Phiếu nhập" onFab={() => setEditor({ id: null })}
        empty={{ title: "Chưa có phiếu nhập", description: "Tạo phiếu nhập đầu tiên hoặc nhận hàng theo đơn đặt hàng nhập.", action: can("inventory.write") ? "+ Phiếu nhập" : undefined }} />
      {eds ? <PhieuEditor key={eds.active} id={eds.tabs.find((t) => t.key === eds.active)!.id} tabs={eds.tabs} active={eds.active} onSelectTab={(k) => void switchTab(k)} onNewTab={() => void addTab()} registerSave={(f) => { saveRef.current = f; }}
        onMeta={(id, label) => setEds((x) => (x ? { ...x, tabs: x.tabs.map((t) => (t.key === x.active ? { ...t, id, label } : t)) } : x))}
        onClose={(changed) => { if (changed && eds.tabs.length > 1) { setEds((x) => (x ? { tabs: x.tabs.filter((t) => t.key !== x.active), active: x.tabs.find((t) => t.key !== x.active)!.key } : x)); list.reload(); } else { setEds(null); if (changed) list.reload(); } }} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- M2 + M3: tạo / sửa phiếu nhập
/**
 * Dòng phiếu nhập. `unitCost` có thể lẻ khi nhập theo thành tiền (góp ý khách 9/12/2026: "có số lượng, có thành tiền → tự tính đơn giá"):
 * `fixTotal` = thành tiền (sau giảm giá dòng) người dùng gõ; đổi số lượng / giảm giá thì đơn giá tính lại, thành tiền giữ nguyên.
 * Máy chủ nhận đơn giá lẻ và tính thành tiền = round(SL × đơn giá) → đúng số đã gõ.
 */
type Line = { key: number; productId: number; name: string; unit: string; qty: number; docQty: number; unitCost: number; discount: number; vatRateBp: number | null; expiresAt?: string | null; fixTotal?: number };
/** Đơn giá theo đơn vị của dòng khi mở lại phiếu: đơn giá lưu đã làm tròn theo đơn vị chính; dòng nhập theo thành tiền thì lấy lại từ thành tiền đã lưu. */
function exactCost(l: { unitCost?: number; amount?: number | null; qtyMilli?: number }, f: number) {
  const u = Math.round((l.unitCost ?? 0) * f), qty = (l.qtyMilli ?? 0) / 1000 / f;
  return l.amount != null && qty > 0 && Math.round(qty * u) !== l.amount ? l.amount / qty : u;
}
const lineNet = (l: Line) => Math.round(l.qty * l.unitCost) - l.discount;
/** Áp thay đổi cho một dòng; dòng đang giữ thành tiền thì tính lại đơn giá = (thành tiền + giảm giá) / số lượng. */
export function patchLine(l: Line, patch: Partial<Line>): Line {
  const n = { ...l, ...patch };
  if ("unitCost" in patch) delete n.fixTotal;
  if (n.fixTotal != null) n.unitCost = n.qty > 0 ? (n.fixTotal + n.discount) / n.qty : 0;
  return n;
}
type CostRow = { key: number; typeId: number; amount: number; fundId: number | null };
let seq = 1;

function PhieuEditor({ id, tabs, active, onSelectTab, onNewTab, registerSave, onMeta, onClose }: { id: number | null; tabs: { key: number; id: number | null; label: string }[]; active: number; onSelectTab: (k: number) => void; onNewTab: () => void; registerSave: (f: () => Promise<boolean>) => void; onMeta: (id: number | null, label: string) => void; onClose: (changed: boolean) => void }) {
  const compact = useCompact();
  const can = useCan();
  const [docId, setDocId] = useState<number | null>(id);
  const [loading, setLoading] = useState(!!id);
  const [lines, setLines] = useState<Line[]>([]);
  const [supplierId, setSupplierId] = useState<string>("");
  const [supplierRef, setSupplierRef] = useState("");
  const [invoiceDate, setInvoiceDate] = useState<string | undefined>(undefined);
  const [note, setNote] = useState("");
  const [discount, setDiscount] = useState(0);
  const [costs, setCosts] = useState<CostRow[]>([]);
  const [payAmt, setPayAmt] = useState(0);
  const [payMethod, setPayMethod] = useState("cash");
  const [payFund, setPayFund] = useState<string>("");
  const [dupReason, setDupReason] = useState("");
  const [dupInfo, setDupInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [supName, setSupName] = useState("");
  const [types, setTypes] = useState<Row[]>([]);
  const [funds, setFunds] = useState<Row[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [overview, setOverview] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const locRef = useRef<number | null>(null);

  useEffect(() => {
    get("/purchase-cost-types", undefined, { silent: true }).then((r) => setTypes(items<Row>(r).filter((t) => t.active))).catch(() => {});
    get("/purchase-funds", undefined, { silent: true }).then((r) => setFunds(items<Row>(r))).catch(() => {});
    get("/locations", undefined, { silent: true }).then((r) => { const l = items<Row>(r); locRef.current = (l.find((x) => x.sellable) ?? l[0])?.id ?? null; }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!id) return;
    get(`/purchase-receipts/${id}`).then((d) => {
      setSupplierId(d.supplierId ? String(d.supplierId) : ""); setSupName(d.supplierName ?? ""); setSupplierRef(d.supplierRef ?? ""); setInvoiceDate(d.invoiceDate ?? undefined); setNote(d.note ?? "");
      setDiscount(d.discountAmount ?? 0); setPayAmt(d.payNowAmount ?? 0); setPayMethod(d.payNowMethod ?? "cash"); setPayFund(d.payNowFundId ? String(d.payNowFundId) : ""); setDupReason(d.dupRefReason ?? "");
      // số lượng lưu theo milli đơn vị chính, đơn giá theo đơn vị chính → đổi về đơn vị của dòng (1 thùng = 10 kg: factorMilli 10000)
      setLines(d.lines.map((l: Row) => { const f = (l.factorMilli ?? 1000) / 1000; return { key: seq++, productId: l.productId, name: l.productName, unit: l.unit, qty: l.qtyMilli / 1000 / f, docQty: (l.docQtyMilli ?? l.qtyMilli) / 1000 / f, unitCost: exactCost(l, f), discount: l.discount ?? 0, vatRateBp: l.vatRateBp ?? null, expiresAt: l.expiresAt ? String(l.expiresAt).slice(0, 10) : null }; }));
      setCosts(d.costs.map((c: Row) => ({ key: seq++, typeId: c.typeId, amount: c.amount, fundId: c.fundId ?? null })));
      setPreview(d.preview ?? null);
    }).catch(() => setErr("Không tải được phiếu")).finally(() => setLoading(false));
  }, [id]);
  useEffect(() => {
    setOverview(null);
    if (supplierId && can("debt.view")) get(`/suppliers/${supplierId}/overview`, undefined, { silent: true }).then(setOverview).catch(() => {});
  }, [supplierId]); // eslint-disable-line

  const gross = lines.reduce((s, l) => s + Math.round(l.qty * l.unitCost), 0);
  const lineDisc = lines.reduce((s, l) => s + l.discount, 0);
  const supCost = costs.filter((c) => types.find((t) => t.id === c.typeId)?.payer === "supplier").reduce((s, c) => s + c.amount, 0);
  const net = gross - lineDisc - discount;
  const canTra = net + (supplierId ? supCost : 0);
  const conLai = canTra - payAmt;
  const upd = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? patchLine(l, patch) : l)));
  // Giá nhập lần trước: tải MỘT lần theo NCC (map productId → đơn giá / đơn vị chính), thêm hàng chỉ tra map, không gọi mạng.
  const lastCosts = useRef<{ sup: string; p: Promise<Record<string, number>> } | null>(null);
  const lastCostsFor = (sup: string) => {
    if (lastCosts.current?.sup !== sup) {
      const p = can("prices.view_cost") ? get("/purchasing/last-costs", { supplierId: sup || undefined }, { silent: true }).then((r) => (r?.prices ?? {}) as Record<string, number>).catch(() => ({})) : Promise.resolve({});
      lastCosts.current = { sup, p };
    }
    return lastCosts.current.p;
  };
  useEffect(() => { void lastCostsFor(supplierId); }, [supplierId]); // eslint-disable-line
  const addProduct = async (p: ProductLite) => {
    if (lines.some((l) => l.productId === p.id)) return toast(`${p.name} đã có trong phiếu`, "info");
    const cost = (await lastCostsFor(supplierId))[String(p.id)] ?? 0;
    setLines((ls) => (ls.some((l) => l.productId === p.id) ? ls : [...ls, { key: seq++, productId: p.id, name: p.name, unit: p.baseUnit, qty: 1, docQty: 1, unitCost: cost, discount: 0, vatRateBp: null }]));
  };

  /** Dòng đã duyệt từ màn "Nhập dòng": cùng hàng + đơn vị + đơn giá → cộng dồn số lượng, còn lại thêm dòng nháp mới. */
  const addImported = (add: ImportedLine[], meta: ImportMeta) => {
    setLines((ls) => {
      const out = ls.map((l) => ({ ...l }));
      for (const a of add) {
        const same = out.find((l) => l.productId === a.productId && l.unit === a.unit && l.unitCost === a.unitCost && (l.expiresAt ?? null) === (a.expiresAt ?? null));
        if (same) { same.qty = Math.round((same.qty + a.qty) * 1000) / 1000; same.docQty = Math.round((same.docQty + a.qty) * 1000) / 1000; same.discount += a.discount; }
        else out.push({ key: seq++, productId: a.productId, name: a.name, unit: a.unit, qty: a.qty, docQty: a.qty, unitCost: a.unitCost, discount: a.discount, vatRateBp: null, expiresAt: a.expiresAt });
      }
      return out;
    });
    if (meta.supplierRef && !supplierRef.trim()) setSupplierRef(meta.supplierRef);
    if (meta.invoiceDate && !invoiceDate) setInvoiceDate(meta.invoiceDate);
    setImporting(false);
    toast(`Đã thêm ${add.length} dòng nháp vào phiếu`, "ok");
  };

  const save = async (doPost: boolean, quiet = false): Promise<boolean> => {
    if (quiet && !docId && !lines.length) return true; // tab trống: không cần lưu
    setBusy(true); setErr(null); setDupInfo(null);
    try {
      let did = docId;
      if (!did) {
        if (!locRef.current) throw new Error("Chưa có vị trí kho");
        const d = await post("/stock-docs", { type: "receipt", locationId: locRef.current, ...(supplierId ? { supplierId: Number(supplierId) } : {}) });
        did = d.id; setDocId(did);
      }
      // MỘT request thay toàn bộ dòng (server xoá + thêm trong một batch), không xoá/thêm từng dòng
      await put(`/stock-docs/${did}/lines`, { lines: lines.map((l) => ({ productId: l.productId, unit: l.unit, qty: l.qty, docQty: l.docQty, unitCost: l.unitCost, ...(l.discount ? { discount: l.discount } : {}), ...(l.vatRateBp != null ? { vatRateBp: l.vatRateBp } : {}), ...(l.expiresAt ? { expiresAt: l.expiresAt } : {}) })) });
      const res = await put(`/stock-docs/${did}/purchase`, {
        supplierId: supplierId ? Number(supplierId) : null, supplierRef: supplierRef.trim() || null, invoiceDate: invoiceDate ?? null, note: note.trim() || null, discountAmount: discount,
        ...(dupReason.trim() ? { dupRefReason: dupReason.trim() } : {}),
        payNow: payAmt > 0 && payFund ? { amount: payAmt, method: payMethod, fundId: Number(payFund) } : null,
        costs: costs.filter((c) => c.amount > 0).map((c) => ({ typeId: c.typeId, amount: c.amount, ...(c.fundId ? { fundId: c.fundId } : {}) })),
      });
      setPreview(res.preview);
      onMeta(did, `${supplierId && supName ? supName.split(" ").slice(-2).join(" ") : "Phiếu"} · ${lines.length} dòng`);
      if (doPost) {
        const r = await post(`/stock-docs/${did}/post`);
        const w = r.purchaseWarnings ?? [];
        toast(w.length ? `Đã ghi sổ ${r.code}. Có ${w.length} cảnh báo giá — xem lại giá nhập.` : `Đã ghi sổ phiếu ${r.code}`, "ok");
        onClose(true);
      } else if (!quiet) toast("Đã lưu nháp", "ok");
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate_supplier_ref") setDupInfo(e.message);
      else if (e instanceof ApiError) setErr(e.message);
      return false;
    } finally { setBusy(false); }
  };
  const saveRefLatest = useRef(save); saveRefLatest.current = save;
  useEffect(() => { registerSave(() => saveRefLatest.current(false, true)); }, []); // eslint-disable-line
  // Phím tắt: F3 tìm hàng, F4 chọn NCC, F8 ô trả NCC, Ctrl+Enter ghi sổ
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "F3") { e.preventDefault(); (document.querySelector(".gd-find input") as HTMLInputElement | null)?.focus(); }
      else if (e.key === "F4") { e.preventDefault(); (document.querySelector(".gd-supplier input") as HTMLInputElement | null)?.focus(); }
      else if (e.key === "F8") { e.preventDefault(); (document.querySelector(".gd-pay input") as HTMLInputElement | null)?.focus(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void saveRefLatest.current(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const warnFor = (lineId: number | undefined) => (preview?.warnings ?? []).filter((w: Row) => w.productId === lineId);
  const lineCols = [
    { key: "stt", header: "#", width: pixel(40), renderCell: (_: Line, i?: number) => <Text>{i ?? ""}</Text> },
    { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (l: Line) => <VStack gap={0.5}><Text weight="semibold" maxLines={1}>{l.name}</Text>
      {warnFor(l.productId).map((w: Row) => <Badge key={w.code} variant="warning" label={w.code === "price_change" ? `Giá ${w.pct > 0 ? "tăng" : "giảm"} ${Math.abs(w.pct).toString()}% so với lần trước` : w.code === "margin_low" ? "Giá bán thấp hơn giá vốn + biên tối thiểu" : "Giá vốn bằng 0"} />)}
      <Text size="xsm" color="secondary">ĐVT {l.unit}</Text></VStack> },
    { key: "docQty", header: "SL theo CT", width: pixel(104), align: "end" as const, renderCell: (l: Line) => <NumberInput label="SL theo chứng từ" isLabelHidden size="sm" onFocus={selectAllOnFocus} value={l.docQty} step={0.5} onChange={(v) => upd(l.key, { docQty: v })} /> },
    { key: "qty", header: "Thực nhận", width: pixel(112), align: "end" as const, renderCell: (l: Line) => <VStack gap={0.5}><NumberInput label="SL thực nhận" isLabelHidden size="sm" onFocus={selectAllOnFocus} value={l.qty} step={0.5} onChange={(v) => upd(l.key, { qty: v })} />
      {l.qty !== l.docQty ? <Badge variant="warning" label={`Chênh ${(l.qty - l.docQty).toLocaleString(NUM_LOCALE)}`} /> : null}</VStack> },
    { key: "cost", header: "Đơn giá nhập", width: pixel(124), align: "end" as const, renderCell: (l: Line) => <MoneyBox label="Đơn giá nhập" isLabelHidden size="sm" onFocus={selectAllOnFocus} value={Math.round(l.unitCost)} onChange={(v) => upd(l.key, { unitCost: v })} /> },
    { key: "disc", header: "Giảm giá", width: pixel(108), align: "end" as const, renderCell: (l: Line) => <MoneyBox label="Giảm giá dòng" isLabelHidden size="sm" onFocus={selectAllOnFocus} value={l.discount} onChange={(v) => upd(l.key, { discount: v })} /> },
    { key: "vat", header: "VAT %", width: pixel(84), align: "end" as const, renderCell: (l: Line) => <NumberInput label="Thuế suất VAT (%)" isLabelHidden size="sm" onFocus={selectAllOnFocus} isIntegerOnly min={0} max={30} value={l.vatRateBp == null ? 0 : l.vatRateBp / 100} onChange={(v) => upd(l.key, { vatRateBp: v ? v * 100 : null })} /> },
    { key: "tt", header: "Thành tiền", width: pixel(124), align: "end" as const, renderCell: (l: Line) => <MoneyBox label={`Thành tiền ${l.name}`} isLabelHidden size="sm" onFocus={selectAllOnFocus} value={lineNet(l)} onChange={(v) => upd(l.key, { fixTotal: Math.max(0, v ?? 0) })} /> },
    { key: "x", header: "", width: pixel(52), renderCell: (l: Line) => <IconButton label={`Xoá ${l.name}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} /> },
  ];
  const fundOpts = funds.map((f) => ({ value: String(f.id), label: f.name }));

  const lineArea = (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center">
        <StackItem size="fill"><ProductPicker label="Tìm hàng" isLabelHidden containerClassName="gd-find" placeholder={compact ? "Tìm hàng theo tên, mã…" : "Tìm hàng theo tên, mã hoặc mã vạch (F3)"} clearOnSelect showPrice={false} onChange={(p) => { if (p) void addProduct(p); }} /></StackItem>
        <Button label="Nhập dòng" icon={<Icon icon={Upload} />} variant="secondary" onClick={() => setImporting(true)} data-testid="nhap-dong" />
      </HStack>
      {compact ? <VStack gap={3}>{lines.map((l) => (
        <Card key={l.key} padding={3} variant="muted"><VStack gap={2}>
          <HStack vAlign="center"><StackItem size="fill"><Text weight="semibold">{l.name}</Text></StackItem><IconButton label={`Xoá ${l.name}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} /></HStack>
          <HStack gap={2}>
            <NumberInput label="Thực nhận" size="sm" value={l.qty} step={0.5} onChange={(v) => upd(l.key, { qty: v, ...(l.docQty === l.qty ? { docQty: v } : {}) })} />
            <MoneyBox label="Đơn giá nhập" size="sm" value={Math.round(l.unitCost)} onChange={(v) => upd(l.key, { unitCost: v })} />
            <MoneyBox label="Thành tiền" size="sm" value={lineNet(l)} onChange={(v) => upd(l.key, { fixTotal: Math.max(0, v ?? 0) })} />
          </HStack>
        </VStack></Card>))}</VStack>
        : <Table<Line> data={lines} columns={lineCols.map((c) => ({ ...c, renderCell: (l: Line) => c.renderCell(l, lines.indexOf(l) + 1) })) as any} idKey="key" density="compact" dividers="rows" verticalAlign="middle" textOverflow="truncate"
          emptyState={<Note>Chưa có dòng hàng. Gõ tên hàng vào ô tìm phía trên.</Note>} />}
    </VStack>
  );

  const summary = (
    <VStack gap={3} padding={compact ? 0 : 1}>
      <Heading level={3}>Thông tin phiếu</Heading>
      <SupplierPicker label="Nhà cung cấp (F4)" containerClassName="gd-supplier" placeholder="Tìm nhà cung cấp" value={supplierId} onChange={(v, s) => { setSupplierId(v); setSupName(s?.name ?? ""); }} />
      {overview?.debt ? <Banner status={overview.debt.overdueAmount > 0 ? "warning" : "info"} title={`Nợ hiện tại ${vnd(overview.debt.balance)}`} description={overview.debt.overdueAmount > 0 ? `Quá hạn ${vnd(overview.debt.overdueAmount)}.` : overview.debt.credit > 0 ? `Dư có NCC ${vnd(overview.debt.credit)} sẽ tự cấn vào hoá đơn này.` : undefined} /> : null}
      <TextInput label="Số hoá đơn NCC" value={supplierRef} onChange={setSupplierRef} description="Để trống = hoá đơn tạm tính" />
      <DateInput label="Ngày hoá đơn NCC" value={invoiceDate as any} onChange={setInvoiceDate} hasClear description="Hạn trả tính từ ngày này" />
      {dupInfo ? <Banner status="error" title="Trùng số hoá đơn NCC" description={dupInfo}>{null}</Banner> : null}
      {dupInfo || dupReason ? <TextInput label="Lý do cho phép nhập trùng (ghi nhật ký)" value={dupReason} onChange={setDupReason} /> : null}
      <Divider />
      <KV k={`Tiền hàng (${lines.length} dòng)`} v={vnd(gross)} />
      {lineDisc ? <KV k="Giảm giá theo dòng" v={`− ${vnd(lineDisc)}`} /> : null}
      <MoneyBox label="Giảm giá cả phiếu" size="sm" value={discount} onChange={setDiscount} />
      <VStack gap={2}>
        <HStack vAlign="center"><StackItem size="fill"><Text type="label" weight="semibold">Chi phí nhập hàng</Text></StackItem>
          {types.length ? <Button label="+ Chi phí" size="sm" variant="ghost" onClick={() => setCosts((c) => [...c, { key: seq++, typeId: types[0].id, amount: 0, fundId: null }])} /> : null}</HStack>
        {costs.map((c) => {
          const t = types.find((x) => x.id === c.typeId);
          return (
            <Card key={c.key} padding={2} variant="muted"><VStack gap={2}>
              <HStack gap={2}><StackItem size="fill"><Pick label="Loại chi phí" isLabelHidden size="sm" value={String(c.typeId)} onChange={(v) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, typeId: Number(v) } : x)))}
                options={types.map((x) => ({ value: String(x.id), label: x.name, description: x.payer === "supplier" ? "NCC thu hộ, cộng vào nợ" : "Ta trả bên thứ ba" }))} /></StackItem>
                <IconButton label="Bỏ chi phí" icon={<Icon icon={X} />} variant="ghost" size="sm" onClick={() => setCosts((cs) => cs.filter((x) => x.key !== c.key))} /></HStack>
              <MoneyBox label="Số tiền" size="sm" value={c.amount} onChange={(v) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, amount: v } : x)))} />
              {t?.payer === "third_party" && fundOpts.length ? <Pick label="Chi từ quỹ (để trống = chi sau)" size="sm" hasClear value={c.fundId ? String(c.fundId) : null} options={fundOpts} onChange={(v) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, fundId: v ? Number(v) : null } : x)))} /> : null}
            </VStack></Card>
          );
        })}
        {!types.length ? <Note>Chưa có loại chi phí nhập hàng (Cài đặt → Mua hàng).</Note> : null}
      </VStack>
      {preview?.vatTotal ? <KV k={preview.vatPayable ? "VAT khấu trừ (cộng vào nợ)" : "VAT đầu vào (đã gồm trong giá)"} v={vnd(preview.vatTotal)} /> : null}
      <KV k="Cần trả NCC" v={vnd(canTra)} bold />
      {funds.length && supplierId ? (
        <VStack gap={2}>
          <MoneyBox label="Trả NCC lần này (F8)" containerClassName="gd-pay" size="sm" value={payAmt} onChange={setPayAmt} />
          {payAmt > 0 ? <HStack gap={2}>
            <Pick label="Hình thức" size="sm" value={payMethod} onChange={(v) => setPayMethod(v ?? "cash")} options={[{ value: "cash", label: "Tiền mặt" }, ...(can("debt.write") ? [{ value: "transfer", label: "Chuyển khoản" }] : [])]} />
            <Pick label="Quỹ" size="sm" value={payFund || null} onChange={(v) => setPayFund(v ?? "")} options={fundOpts} />
          </HStack> : null}
          {!can("debt.write") && payAmt > 0 ? <Note>Thủ kho chỉ ghi được tiền mặt trong hạn mức ngày; kế toán sẽ đối soát.</Note> : null}
        </VStack>
      ) : null}
      <KV k="Tính vào công nợ" v={vnd(Math.max(conLai, 0))} bold />
      <TextArea label="Ghi chú" value={note} onChange={setNote} rows={2} />
    </VStack>
  );

  const closeBtn = <Button label="Đóng" variant="secondary" width={compact ? "100%" : undefined} onClick={() => onClose(false)} />;
  const draftBtn = <Button label="Lưu nháp" icon={compact ? undefined : <Icon icon={Save} />} variant="secondary" width={compact ? "100%" : undefined} isLoading={busy} isDisabled={!lines.length} onClick={() => void save(false)} />;
  const postBtn = <Button label="Ghi sổ" icon={compact ? undefined : <Icon icon={Check} />} variant="primary" width={compact ? "100%" : undefined} isLoading={busy} isDisabled={!lines.length || lines.some((l) => l.qty <= 0)} onClick={() => void save(true)} />;

  return (
    <>
    <Dialog isOpen onOpenChange={(o) => { if (!o && !importing) onClose(false); }} variant="fullscreen" purpose="form" padding={0}>
      <VStack padding={3}><DialogHeader title={docId ? "Sửa phiếu nhập" : "Tạo phiếu nhập"} subtitle={compact ? undefined : "F3 tìm hàng · F4 chọn NCC · F8 trả NCC · Ctrl+Enter ghi sổ"} onOpenChange={(o) => { if (!o) onClose(false); }} /></VStack>
      <HStack gap={2} padding={2} vAlign="center"><StackItem size="fill"><TabList value={String(active)} onChange={(v) => { if (v === "new") onNewTab(); else onSelectTab(Number(v)); }} size="sm">
        {tabs.map((t) => <Tab key={t.key} value={String(t.key)} label={t.key === active && docId ? `${t.label}` : t.label} />)}<Tab value="new" label="+" />
      </TabList></StackItem></HStack>
      {loading ? <VStack padding={4}><SkeletonRows rows={6} height={36} label="Đang tải phiếu" /></VStack> : (
        <StackItem size="fill"><Layout height="fill" padding={0}
          content={<LayoutContent padding={3} label="Dòng hàng">
            {err ? <Banner status="error" title="Chưa lưu được phiếu" description={err} /> : null}
            {compact ? <VStack gap={4}>{lineArea}{summary}</VStack> : lineArea}
          </LayoutContent>}
          footer={<LayoutFooter hasDivider label="Thao tác phiếu">{compact
            ? <VStack gap={2} padding={3}><Text weight="semibold" hasTabularNumbers>Cần trả NCC: {vnd(canTra)}</Text><HStack gap={2}><StackItem size="fill">{closeBtn}</StackItem><StackItem size="fill">{draftBtn}</StackItem><StackItem size="fill">{postBtn}</StackItem></HStack></VStack>
            : <HStack gap={2} padding={3} vAlign="center"><StackItem size="fill"><Text weight="semibold" hasTabularNumbers>Cần trả NCC: {vnd(canTra)}</Text></StackItem>{closeBtn}{draftBtn}{postBtn}</HStack>}</LayoutFooter>}
          end={compact ? undefined : <LayoutPanel hasDivider width={320} label="Tóm tắt phiếu">{summary}</LayoutPanel>} /></StackItem>
      )}
    </Dialog>
    {importing ? <NhapDongDialog supplierId={supplierId ? Number(supplierId) : null} onAdd={addImported} onClose={() => setImporting(false)} /> : null}
    </>
  );
}
