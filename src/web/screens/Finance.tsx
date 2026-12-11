import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Layout, LayoutContent, LayoutHeader, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Button as Btn } from "@astryxdesign/core/Button";
import { Badge as AxBadge } from "@astryxdesign/core/Badge";
import { Card as AxCard } from "@astryxdesign/core/Card";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Icon } from "@astryxdesign/core/Icon";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Pagination } from "@astryxdesign/core/Pagination";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ArrowLeftRight, Download, Minus, Plus, Printer } from "lucide-react";
import { get, items, post } from "../api";
import { Banner, Button, Input, MoneyInput, Select, Sheet, TextArea, useAsync } from "../components/ui";
import { DateRangeFilter, rangeOf, usePagedList, type DateRange, type Preset } from "../components/list";
import { PrintDoc, usePrintDoc, type Paper } from "../components/report-print";
import { downloadCsv } from "../csv";
import { toast } from "../components/toast";
import { EnterToSave } from "../components/quick-form";
import { fmtDateTime, fmtTime, money, todayVN, uuid } from "../format";
import { navigate, setQuery, useSearchChange } from "../router";
import { useCan } from "../store";
import { Ledger } from "./ban-le/Ledger";
import { Check, Col, FilterGroup, KpiRow, ListScreen, Meta, Note, Pick, RowTable, StatusBadge, Tone, useCompact } from "./giao-dich/kit";

const CLEARING = ["cod_clearing", "marketplace_clearing", "card_clearing"];
/** Các view của Sổ quỹ, đổi qua `?view=` (URL /finance cũ = danh sách phiếu thu chi).
 *  "Tổng quỹ" là tab cấp ứng dụng (App.tsx: /finance?view=tong-quy) nên đi bằng navigate(); các view còn lại là tab con của "Thu chi". */
type View = "phieu" | "tong-quy" | "so-chi-tiet" | "chuyen-quy" | "doi-soat";
const VIEW_LABEL: Record<View, string> = { phieu: "Phiếu thu chi", "tong-quy": "Tổng quỹ", "so-chi-tiet": "Sổ chi tiết", "chuyen-quy": "Chuyển quỹ", "doi-soat": "Đối soát ca" };
const VIEW_NOTE: Record<View, string> = {
  phieu: "Phiếu thu / phiếu chi của mọi quỹ. Bấm một dòng để xem chi tiết, in, đảo hoặc huỷ phiếu.",
  "tong-quy": "Số dư từng quỹ và thu chi tháng này. Bấm một quỹ để xem phiếu của quỹ đó.",
  "so-chi-tiet": "Sổ quỹ: đầu kỳ, thu, chi, tồn và số dư luỹ kế từng dòng.",
  "chuyen-quy": "Chuyển tiền giữa các quỹ (tiền mặt ↔ ngân hàng) — không tính vào lãi lỗ.",
  "doi-soat": "Đối chiếu tiền mặt kiểm đếm với hệ thống theo từng ca.",
};
export default function Finance() {
  const can = useCan();
  const fin = can("finance.view");
  const views: View[] = [...(fin ? (["phieu", "so-chi-tiet", "chuyen-quy"] as View[]) : []), ...(can("finance.shift_reconcile") ? (["doi-soat"] as View[]) : [])];
  const sp = new URLSearchParams(location.search);
  const [view, setViewState] = useState<View>(() => { const v = sp.get("view") as View; return v === "tong-quy" && fin ? v : views.includes(v) ? v : views[0] ?? "doi-soat"; });
  const setView = (v: string) => {
    // Rời / vào Tổng quỹ: đổi URL có thông báo để tab cấp ứng dụng chọn đúng
    if (v === "tong-quy" || view === "tong-quy") { navigate("/finance" + (v === "phieu" ? "" : "?view=" + v)); return; }
    setViewState(v as View); setQuery({ view: v === "phieu" ? undefined : v });
  };
  const [fundId, setFundId] = useState(() => sp.get("fund") ?? "");
  // Tab "Tổng quỹ" ở thanh tab, "Xem sổ quỹ" (?fund=) đổi query trong lúc màn đang mở → cập nhật (màn không còn dựng lại)
  useSearchChange((p, changed) => {
    if (changed("view")) { const v = p.get("view") as View; setViewState(v === "tong-quy" && fin ? v : views.includes(v) ? v : views[0] ?? "doi-soat"); }
    if (changed("fund")) setFundId(p.get("fund") ?? "");
  });
  const [add, setAdd] = useState<null | "in" | "out">(null);
  const [xfer, setXfer] = useState(false);
  const [tick, setTick] = useState(0);
  const funds = useAsync(() => (fin ? get("/funds").then((r) => items<any>(r)) : Promise.resolve([] as any[])), []);
  const cats = useAsync(() => (fin ? get("/cash-categories").then((r) => items<any>(r)) : Promise.resolve([] as any[])), []);
  const tabs = views.map((v) => ({ value: v, label: VIEW_LABEL[v] }));
  const openVouchers = (fid = "") => navigate("/finance" + (fid ? "?fund=" + fid : ""));
  const write = can("finance.write");
  const actions = write && view !== "doi-soat" ? <>
    <Btn label="Phiếu thu" icon={<Icon icon={Plus} />} variant="secondary" onClick={() => setAdd("in")} />
    <Btn label="Phiếu chi" icon={<Icon icon={Minus} />} variant="secondary" onClick={() => setAdd("out")} />
    <Btn label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} variant="secondary" onClick={() => setXfer(true)} />
  </> : undefined;
  return (
    <>
      {view === "phieu" ? <Vouchers key={fundId} funds={funds.data ?? []} cats={cats.data ?? []} fundId={fundId} setFundId={setFundId} reloadKey={tick} onAdd={setAdd} onXfer={() => setXfer(true)} tabs={tabs} view={view} onView={setView} />
        : <ViewShell tabs={view === "tong-quy" ? [] : tabs} view={view} onView={setView} note={VIEW_NOTE[view]} actions={actions}>
          {view === "tong-quy" && <Funds funds={funds.data ?? []} loading={funds.loading} reloadKey={tick} onOpen={openVouchers} onAdd={setAdd} />}
          {view === "so-chi-tiet" && <Ledger funds={funds.data ?? []} />}
          {view === "chuyen-quy" && <Transfers funds={funds.data ?? []} reloadKey={tick} onNew={() => setXfer(true)} onChanged={() => { funds.reload(); setTick((x) => x + 1); }} />}
          {view === "doi-soat" && <Recon />}
        </ViewShell>}
      {xfer && <TransferForm funds={funds.data ?? []} onClose={() => setXfer(false)} onSaved={() => { setXfer(false); funds.reload(); setTick((x) => x + 1); if (view !== "tong-quy") setView("chuyen-quy"); }} />}
      {add && <VoucherForm dir={add} funds={funds.data ?? []} cats={cats.data ?? []} onClose={() => setAdd(null)} onSaved={(more) => { if (!more) setAdd(null); funds.reload(); setTick((x) => x + 1); }} />}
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

const vLabel = (s: string) => (s === "posted" ? "Đã ghi" : s === "pending_approval" ? "Chờ duyệt" : s === "cancelled" ? "Đã huỷ" : s);
const sgn = (x: any) => (x.direction === "in" ? x.amount : -x.amount);
const signed = (x: any) => `${x.direction === "in" ? "+" : "−"}${money(x.amount)}`;
const neg = (n: number) => (n < 0 ? ("red" as const) : undefined);
const SkeletonRows = () => <VStack gap={2}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} width="100%" height={36} index={i} />)}</VStack>;

function Funds({ funds, loading, reloadKey, onOpen, onAdd }: { funds: any[]; loading: boolean; reloadKey: number; onOpen: (fundId?: string) => void; onAdd: (d: "in" | "out") => void }) {
  const can = useCan();
  const monthFrom = rangeOf("month").from, today = todayVN();
  const recent = useAsync(() => get("/vouchers", { from: monthFrom, to: today, limit: 10 }), [reloadKey]);
  const sum = recent.data?.summary;
  const real = funds.filter((f) => !CLEARING.includes(f.type));
  const clearing = funds.filter((f) => CLEARING.includes(f.type) && f.balance);
  const total = real.reduce((a, f) => a + f.balance, 0);
  if (loading) return <SkeletonRows />;
  const rows = recent.data ? items<any>(recent.data) : [];
  const cols: Col<any>[] = [
    { key: "c", header: "Mã phiếu", width: 164, render: (x) => <Text weight="semibold">{x.code}</Text> },
    { key: "t", header: "Thời gian", width: 116, render: (x) => <Text hasTabularNumbers>{fmtShort(x.createdAt)}</Text> },
    { key: "n", header: "Nội dung", fill: 2, min: 140, render: (x) => <Text maxLines={1}>{x.counterparty || x.note || x.categoryName || "—"}</Text> },
    { key: "f", header: "Quỹ", fill: 1, min: 110, render: (x) => <Text maxLines={1}>{x.fundName}</Text> },
    { key: "a", header: "Giá trị", width: 130, align: "end", render: (x) => <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> },
  ];
  return (
    <VStack gap={4}>
      <KpiRow items={[
        { label: "Tổng số dư", value: money(total), sub: `${real.length} quỹ tiền mặt + ngân hàng`, tone: neg(total) },
        ...real.map((f) => ({ label: f.name, value: money(f.balance), sub: f.type === "bank" ? "Ngân hàng · bấm để xem phiếu" : "Tiền mặt · bấm để xem phiếu", tone: neg(f.balance), onClick: () => onOpen(String(f.id)) })),
      ]} />
      {clearing.length ? <Note>Tiền đang chờ về (quỹ trung gian): {clearing.map((f) => `${f.name} ${money(f.balance)}`).join(" · ")}</Note> : null}
      <Heading level={3}>Thu chi tháng này</Heading>
      <KpiRow items={[
        { label: "Tổng thu", value: sum ? "+" + money(sum.totalIn) : "—", tone: "green" },
        { label: "Tổng chi", value: sum ? "−" + money(sum.totalOut) : "—", tone: "red" },
        { label: "Chênh lệch thu − chi", value: sum ? money(sum.totalIn - sum.totalOut) : "—", tone: sum ? neg(sum.totalIn - sum.totalOut) : undefined },
        { label: "Phiếu chờ duyệt", value: sum ? String(sum.pending) : "—" },
      ]} />
      <HStack gap={3} vAlign="center"><StackItem size="fill"><Heading level={3}>Phiếu thu chi gần đây</Heading></StackItem><Btn label="Xem tất cả" variant="ghost" size="sm" onClick={() => onOpen()} /></HStack>
      {recent.loading ? <SkeletonRows /> : (
        <RowTable<any> cols={cols} rows={rows} idKey="id"
          card={(x) => ({ title: x.categoryName ?? (x.direction === "in" ? "Phiếu thu" : "Phiếu chi"), desc: [x.code, fmtTime(x.createdAt), x.fundName].filter(Boolean).join(" · "), end: <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> })}
          empty={{ title: "Tháng này chưa có phiếu thu chi", description: "Lập phiếu để ghi nhận tiền vào / ra các quỹ.", action: can("finance.write") ? <HStack gap={2}><Btn label="Phiếu thu" variant="secondary" onClick={() => onAdd("in")} /><Btn label="Phiếu chi" variant="primary" onClick={() => onAdd("out")} /></HStack> : undefined }} />
      )}
    </VStack>
  );
}

const REF_LABEL: Record<string, string> = {
  order: "Đơn hàng", stock_doc: "Phiếu nhập / xuất kho", import_batch: "Lô nhập hàng", shift_cash: "Nộp tiền ca", settlement: "Đối soát sàn", quote: "Báo giá", invoice: "Hoá đơn",
  customer: "Khách hàng", assembly_order: "Lệnh sơ chế", sepay_event: "Giao dịch SePay", payroll_item: "Bảng lương", salary_advance: "Tạm ứng lương", fund_transfer: "Chuyển quỹ", debt_payment: "Thanh toán công nợ",
  service_purchase: "Mua dịch vụ", order_deposit: "Đặt cọc đơn",
};
const refText = (x: any) => (x.refType ? `${REF_LABEL[x.refType] ?? x.refType}${x.refId ? ` #${x.refId}` : ""}` : "Phiếu lập tay");
const TIME_OPTS: { v: Preset; label: string }[] = [{ v: "today", label: "Hôm nay" }, { v: "yesterday", label: "Hôm qua" }, { v: "7d", label: "7 ngày qua" }, { v: "month", label: "Tháng này" }, { v: "lastMonth", label: "Tháng trước" }, { v: "custom", label: "Tuỳ chọn" }];
const PAGE = 20;

/** Đầu kỳ / thu / chi / tồn của các quỹ thật (bỏ quỹ trung gian COD, sàn, thẻ) trong khoảng ngày — một request `/funds/totals` (máy chủ cộng). */
function useFundTotals(funds: any[], fundId: string, from: string, to: string, reloadKey: number) {
  const ready = funds.length > 0;
  return useAsync(async () => {
    if (!ready) return null;
    const r: any = await get("/funds/totals", { from, to, ...(fundId ? { fundId } : {}) }, { silent: true }).catch(() => null);
    return r && r.funds > 0 ? { opening: r.opening, totalIn: r.totalIn, totalOut: r.totalOut, closing: r.closing } : null;
  }, [ready, fundId, from, to, reloadKey]);
}

/** "03/12 07:35" (giờ VN) — gọn cho cột Thời gian ở bảng 1440. */
const shortFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const fmtShort = (iso?: string | null) => {
  if (!iso) return "—";
  const p = Object.fromEntries(shortFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
};

function VoucherDetail({ x, onAct, onPrint }: { x: any; onAct: (x: any) => void; onPrint: (x: any) => void }) {
  const can = useCan();
  const act = x.refType === "fund_transfer" ? null
    : can("finance.write") && x.status === "posted" && !x.reversesId ? "Đảo phiếu"
    : x.status === "pending_approval" && x.refType !== "salary_advance" && (can("finance.approve") || can("finance.write")) ? (can("finance.approve") ? "Từ chối" : "Huỷ phiếu") : null;
  return (
    <VStack gap={3} padding={3}>
      <Meta>
        <MetadataListItem label="Người lập">{x.createdByName || "Hệ thống"}</MetadataListItem>
        <MetadataListItem label="Chứng từ gốc">{refText(x)}</MetadataListItem>
        <MetadataListItem label="Hạch toán">{x.refType === "fund_transfer" ? "Chuyển quỹ — không tính lãi lỗ" : x.pnlLine ? "Có ghi vào kết quả kinh doanh" : "Không tính vào lãi lỗ"}</MetadataListItem>
        <MetadataListItem label="Quỹ">{x.fundName}</MetadataListItem>
        <MetadataListItem label="Kỳ">{x.period}</MetadataListItem>
        <MetadataListItem label="Ghi chú">{x.note || "—"}</MetadataListItem>
        {x.reversesId ? <MetadataListItem label="Phiếu đảo">Đảo phiếu #{x.reversesId}</MetadataListItem> : null}
      </Meta>
      <HStack gap={2} wrap="wrap">
        <Btn label="In phiếu" icon={<Icon icon={Printer} />} variant="secondary" size="sm" onClick={() => onPrint(x)} />
        {act ? <Btn label={act} variant="secondary" size="sm" onClick={() => onAct(x)} /> : null}
      </HStack>
    </VStack>
  );
}

/** Bản in phiếu thu / chi (A4 mặc định) — khung in chung `PrintDoc`: người nộp/nhận, lý do, số tiền, bằng chữ, ô ký tên. */
function VoucherPrint({ x, paper }: { x: any; paper: Paper }) {
  const isIn = x.direction === "in";
  return (
    <PrintDoc paper={paper} title={isIn ? "PHIẾU THU" : "PHIẾU CHI"} docMeta={[`Số: ${x.code}`, `Ngày: ${fmtDateTime(x.createdAt)}`]}
      meta={x.status !== "posted" ? `(${vLabel(x.status)})` : undefined}
      party={[
        { label: isIn ? "Người nộp tiền" : "Người nhận tiền", value: x.counterparty || "—", bold: true, wide: true },
        { label: "Lý do", value: [x.categoryName, x.note].filter(Boolean).join(" — ") || "—", wide: true },
        { label: "Quỹ", value: x.fundName },
        { label: "Chứng từ gốc", value: refText(x) },
        { label: "Người lập", value: x.createdByName || "Hệ thống" },
      ]}
      sections={[{ kv: [["Số tiền", money(x.amount), true]] }]}
      words={x.amount}
      signatures={isIn ? ["Người nộp tiền", "Thủ quỹ", "Người lập phiếu"] : ["Người nhận tiền", "Thủ quỹ", "Người lập phiếu"]} />
  );
}

function Vouchers({ funds, cats, fundId, setFundId, reloadKey, onAdd, onXfer, tabs, view, onView }: { funds: any[]; cats: any[]; fundId: string; setFundId: (v: string) => void; reloadKey: number; onAdd: (d: "in" | "out") => void; onXfer: () => void; tabs: { value: string; label: string }[]; view: string; onView: (v: string) => void }) {
  const can = useCan();
  const compact = useCompact();
  const [range, setRange] = useState<DateRange>(() => rangeOf("month"));
  const [kind, setKind] = useState({ in: true, out: true, xfer: true });
  const [catId, setCatId] = useState(""), [status, setStatus] = useState(""), [q, setQ] = useState("");
  const [rev, setRev] = useState<any>(null);
  const [tick, setTick] = useState(0);
  const { paper, print } = usePrintDoc();
  const [printing, setPrinting] = useState<any>(null);
  // Loại chứng từ + Loại thu chi → danh sách hạng mục gửi lên máy chủ (tham số categoryIds); chọn hết = không lọc
  const isXfer = (c: any) => c.pnlLine === "transfer";
  const allowed = cats.filter((c) => (isXfer(c) ? kind.xfer : (kind.in && c.direction !== "out") || (kind.out && c.direction !== "in")));
  const picked = catId ? allowed.filter((c) => String(c.id) === catId) : allowed;
  const all = kind.in && kind.out && kind.xfer && !catId;
  const categoryIds = all || !cats.length ? "" : picked.length ? picked.map((c) => c.id).join(",") : "0";
  const direction = !kind.xfer && kind.in !== kind.out ? (kind.in ? "in" : "out") : "";
  // Phân trang số (concept Sổ quỹ): máy chủ nhận offset nên nhảy thẳng tới trang bất kỳ; đổi bộ lọc thì về trang 1
  const fk = [range.from, range.to, fundId, direction, categoryIds, status, q, reloadKey, tick].join("|");
  const [pg, setPg] = useState({ fk, i: 0 });
  const page = { fk, i: pg.fk === fk ? pg.i : 0 };
  const list = usePagedList<any>("/vouchers", { from: range.from, to: range.to, fundId, direction, categoryIds, status, q, limit: PAGE, offset: page.i ? page.i * PAGE : undefined }, [fk, page.i]);
  const tot = useFundTotals(funds, fundId, range.from, range.to, reloadKey + tick);
  const sum = list.extra?.summary;
  const t = tot.data;
  const fund = funds.find((f) => String(f.id) === fundId);
  const write = can("finance.write");
  const dirty = !!(fundId || catId || status || !all);
  const reset = () => { setFundId(""); setCatId(""); setStatus(""); setKind({ in: true, out: true, xfer: true }); };
  const exportCsv = () => downloadCsv(`phieu-thu-chi-${range.from}_${range.to}`, ["Mã", "Loại", "Thời gian", "Quỹ", "Hạng mục", "Đối tượng", "Ghi chú", "Người lập", "Trạng thái", "Số tiền"],
    list.rows.map((x) => [x.code, x.direction === "in" ? "Thu" : "Chi", fmtDateTime(x.createdAt), x.fundName, x.categoryName, x.counterparty, x.note, x.createdByName, vLabel(x.status), sgn(x)]));
  const doPrint = (x: any) => { setPrinting(x); print("a4"); };
  const cols: Col<any>[] = [
    { key: "c", header: "Mã phiếu", width: 160, render: (x) => <Text weight="semibold">{x.code}</Text> },
    { key: "t", header: "Thời gian", width: 100, render: (x) => <Text hasTabularNumbers>{fmtShort(x.createdAt)}</Text> },
    { key: "k", header: "Loại thu chi", fill: 1, min: 84, render: (x) => <Text maxLines={1}>{x.categoryName}</Text> },
    { key: "n", header: "Người nộp / nhận · ghi chú", fill: 2, min: 104, render: (x) => <Text maxLines={1}>{[x.counterparty, x.note].filter(Boolean).join(" · ") || "—"}</Text> },
    { key: "f", header: "Quỹ", fill: 1, min: 110, off: true, render: (x) => <Text maxLines={1}>{x.fundName}</Text> },
    { key: "u", header: "Người lập", fill: 1, min: 84, render: (x) => <Text maxLines={1}>{x.createdByName || "Hệ thống"}</Text> },
    { key: "a", header: "Giá trị", width: 118, align: "end", render: (x) => <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> },
    // Trạng thái + nút In phiếu chung một cột (tách riêng thì bảng tràn ngang ở 1440)
    { key: "s", header: "Trạng thái", width: 148, render: (x) => (
      <HStack gap={1} vAlign="center" justify="between">
        {x.reversesId ? <AxBadge variant="neutral" label="Phiếu đảo" /> : x.refType === "fund_transfer" && x.status === "posted" ? <AxBadge variant="info" label="Chuyển quỹ" /> : <StatusBadge s={x.status} />}
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><IconButton label={`In phiếu ${x.code}`} tooltip="In phiếu" icon={<Icon icon={Printer} />} variant="ghost" size="sm" onClick={() => doPrint(x)} /></span>
      </HStack>
    ) },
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
  const catOpts = cats.filter((c) => !isXfer(c) && ((kind.in && c.direction !== "out") || (kind.out && c.direction !== "in"))).map((c) => ({ value: String(c.id), label: c.name, description: c.direction === "in" ? "Thu" : c.direction === "out" ? "Chi" : undefined }));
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
      <Check label="Phiếu thu" on={kind.in} onChange={(v) => setKind({ ...kind, in: v })} />
      <Check label="Phiếu chi" on={kind.out} onChange={(v) => setKind({ ...kind, out: v })} />
      <Check label="Chuyển quỹ" on={kind.xfer} onChange={(v) => setKind({ ...kind, xfer: v })} />
    </FilterGroup>
    <FilterGroup title="Loại thu chi"><Pick label="Loại thu chi" isLabelHidden value={catId} onChange={setCatId} placeholder="Tất cả loại" options={catOpts} /></FilterGroup>
    <FilterGroup title="Trạng thái">
      <RadioList label="Trạng thái" isLabelHidden value={status || "all"} onChange={(v) => setStatus(v === "all" ? "" : v)}>
        <RadioListItem value="all" label="Tất cả" /><RadioListItem value="posted" label="Đã ghi sổ" /><RadioListItem value="pending_approval" label="Chờ duyệt" /><RadioListItem value="cancelled" label="Đã huỷ" />
      </RadioList>
    </FilterGroup>
    {dirty ? <Btn label="Xoá lọc" variant="ghost" size="sm" onClick={reset} /> : null}
  </>;
  const total = sum?.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const a = total ? page.i * PAGE + 1 : 0, b = page.i * PAGE + list.rows.length;
  const foot = sum ? <Note>Hiển thị {a}–{b} / {total} phiếu{sum.pending ? ` · ${sum.pending} phiếu chờ duyệt` : ""}</Note> : undefined;
  const pager = total > PAGE ? <Pagination page={page.i + 1} totalPages={pages} onChange={(n) => setPg({ fk, i: Math.min(Math.max(n, 1), pages) - 1 })}
    variant={compact ? "compact" : "pages"} size="sm" isDisabled={list.loading} label="Trang phiếu thu chi" /> : undefined;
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
        kpis={kpis} mobileTop={mobileTop} foot={foot} pager={pager}
        filters={filters} searchPh="Theo mã phiếu, người nộp / nhận, ghi chú" search={q} onSearch={setQ}
        cols={cols} rows={list.rows} idKey="id" loading={list.loading} error={!!list.error} onRetry={() => setTick((x) => x + 1)}
        detail={(x) => <VoucherDetail x={x} onAct={setRev} onPrint={doPrint} />}
        card={(x) => ({ title: x.categoryName ?? (x.direction === "in" ? "Phiếu thu" : "Phiếu chi"), desc: [x.code, fmtTime(x.createdAt), x.counterparty].filter(Boolean).join(" · "), end: <Tone bold tone={x.direction === "in" ? "green" : "red"} strike={x.status === "cancelled"}>{signed(x)}</Tone> })}
        empty={{ title: dirty || q ? "Không có phiếu nào khớp bộ lọc" : "Chưa có phiếu trong khoảng này", description: "Phiếu thu / chi tiền mặt và ngân hàng hiện ở đây.", action: write ? "+ Phiếu chi" : undefined, onAction: () => onAdd("out") }}
        mobileFooter={write ? <HStack gap={2} padding={3}>
          <StackItem size="fill"><Btn label="Phiếu thu" icon={<Icon icon={Plus} />} variant="secondary" width="100%" onClick={() => onAdd("in")} /></StackItem>
          <StackItem size="fill"><Btn label="Phiếu chi" icon={<Icon icon={Minus} />} variant="primary" width="100%" onClick={() => onAdd("out")} /></StackItem>
        </HStack> : undefined} />
      {printing ? <VoucherPrint x={printing} paper={paper} /> : null}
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
  const cols: Col<any>[] = [
    { key: "c", header: "Mã", width: 164, render: (x) => <Text weight="semibold">{x.code}</Text> },
    { key: "t", header: "Thời gian", width: 116, render: (x) => <Text hasTabularNumbers>{fmtShort(x.createdAt)}</Text> },
    { key: "r", header: "Từ quỹ → Đến quỹ", fill: 2, min: 180, render: (x) => <Text maxLines={1}>{x.fromFundName} → {x.toFundName}</Text> },
    { key: "v", header: "Cặp phiếu", fill: 1, min: 150, render: (x) => <Text maxLines={1} color="secondary" size="sm">{x.outVoucherCode} · {x.inVoucherCode}</Text> },
    { key: "n", header: "Ghi chú", fill: 1, min: 120, render: (x) => <Text maxLines={1}>{x.note || "—"}</Text> },
    { key: "a", header: "Số tiền", width: 130, align: "end", render: (x) => <Tone bold strike={x.status !== "posted"}>{money(x.amount)}</Tone> },
    { key: "s", header: "Trạng thái", width: 110, render: (x) => <StatusBadge s={x.status === "posted" ? "posted" : "cancelled"} label={x.status === "posted" ? "Đã ghi" : "Đã đảo"} /> },
    { key: "x", header: "", width: 72, render: (x) => (can("finance.write") && x.status === "posted" ? <Btn label="Đảo" variant="ghost" size="sm" onClick={() => setRev(x)} /> : null) },
  ];
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <DateRangeFilter value={range} onChange={setRange} />
        <Pick label="Quỹ" value={fundId} onChange={setFundId} placeholder="Tất cả quỹ" options={funds.map((x) => ({ value: String(x.id), label: x.name }))} />
      </HStack>
      <KpiRow items={[
        { label: "Số lần chuyển", value: String(posted.length), sub: list.rows.length - posted.length ? `${list.rows.length - posted.length} đã đảo` : undefined },
        { label: "Tổng tiền đã chuyển", value: money(posted.reduce((a, x) => a + x.amount, 0)) },
        { label: "Ảnh hưởng lãi lỗ", value: money(0), sub: "Chỉ đổi quỹ, không phải thu / chi" },
      ]} />
      {list.loading ? <SkeletonRows /> : (
        <RowTable<any> cols={cols} rows={list.rows} idKey="id"
          card={(x) => ({ title: `${x.fromFundName} → ${x.toFundName}`, desc: [x.code, fmtDateTime(x.createdAt), x.status === "posted" ? "" : "Đã đảo"].filter(Boolean).join(" · "), end: <Tone bold strike={x.status !== "posted"}>{money(x.amount)}</Tone> })}
          empty={{ title: "Chưa có lần chuyển quỹ nào", description: "Dùng khi nộp tiền mặt vào ngân hàng hoặc rút ngân hàng về quỹ tiền mặt.", action: can("finance.write") ? <Btn label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} variant="primary" onClick={onNew} /> : undefined }} />
      )}
      {list.hasMore ? <HStack justify="center"><Btn label="Tải thêm" variant="secondary" isLoading={list.loadingMore} onClick={list.loadMore} /></HStack> : null}
      {rev && (
        <Sheet open onClose={() => setRev(null)} title={`Đảo chuyển quỹ ${rev.code}`}>
          <ReverseTransfer t={rev} onDone={() => { setRev(null); onChanged(); }} />
        </Sheet>
      )}
    </VStack>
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

function VoucherForm({ dir, funds, cats, onClose, onSaved }: { dir: "in" | "out"; funds: any[]; cats: any[]; onClose: () => void; onSaved: (more?: boolean) => void }) {
  const [f, setF] = useState({ direction: dir as string, fundId: "", categoryId: "", amount: 0, counterparty: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const fc = cats.filter((c) => !c.direction || c.direction === f.direction);
  const invalid = !(f.fundId || funds[0]) || !(f.categoryId || fc[0]) || f.amount <= 0;
  /** more = "Lưu và thêm tiếp": form trống lại, giữ loại phiếu, quỹ, hạng mục đã chọn; con trỏ về ô Số tiền. */
  const save = async (more: boolean) => {
    if (invalid || busy) return;
    setBusy(true);
    try {
      const r = await post("/vouchers", { direction: f.direction, fundId: Number(f.fundId || funds[0]?.id), categoryId: Number(f.categoryId || fc[0]?.id), amount: f.amount, ...(f.counterparty ? { counterparty: f.counterparty } : {}), ...(f.note ? { note: f.note } : {}) });
      const kind = f.direction === "in" ? "phiếu thu" : "phiếu chi";
      toast(r?.status === "pending_approval" ? "Phiếu chi lớn — đã gửi duyệt" : `Đã lưu ${kind}${r?.code ? " " + r.code : ""}`, "ok");
      if (more) { setF((x) => ({ ...x, amount: 0, counterparty: "", note: "" })); setRound((n) => n + 1); onSaved(true); } else onSaved();
    } catch {} finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Lập phiếu thu / chi" footer={<div className="row" style={{ width: "100%" }}>
      <Button variant="soft" size="lg" disabled={invalid || busy} onClick={() => save(true)}>Lưu và thêm tiếp</Button>
      <Button className="grow" size="lg" loading={busy} disabled={invalid} onClick={() => save(false)}>Lưu phiếu</Button>
    </div>}>
      <EnterToSave onEnter={() => save(false)} focusKey={round}>
        <div className="seg">{[["out", "Phiếu chi"], ["in", "Phiếu thu"]].map(([k, l]) => <button key={k} aria-pressed={f.direction === k} onClick={() => setF({ ...f, direction: k, categoryId: "" })}>{l}</button>)}</div>
        <MoneyInput label="Số tiền (₫)" value={f.amount} onChange={(n) => setF({ ...f, amount: n })} />
        <Select label="Quỹ" value={f.fundId || funds[0]?.id || ""} onChange={(e) => setF({ ...f, fundId: e.target.value })}>{funds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select label="Hạng mục" value={f.categoryId || fc[0]?.id || ""} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{fc.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Input label="Đối tượng (người nhận / nộp)" value={f.counterparty} onChange={(e) => setF({ ...f, counterparty: e.target.value })} />
        <TextArea label="Ghi chú" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <div className="hint">Enter để lưu · “Lưu và thêm tiếp” giữ quỹ và hạng mục cho phiếu sau.</div>
      </EnterToSave>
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
  const exportCsv = () => downloadCsv(`doi-soat-ca-${day}`, ["Ca", "Thu ngân", "Dự kiến", "Kiểm đếm", "Chênh lệch", "Lý do"], rows.map((x) => [x.id, x.cashierName, x.expectedCash, x.countedCash, x.diff, x.diffReason]));
  const diffCell = (x: any) => { if (x.status !== "closed") return <AxBadge variant="neutral" label="Đang mở" />; const d = x.diff ?? 0; return d ? <AxBadge variant="warning" label={money(d)} /> : <AxBadge variant="success" label="Khớp" />; };
  const cols: Col<any>[] = [
    { key: "s", header: "Ca", fill: 1, min: 150, render: (x) => <Text weight="semibold" maxLines={1}>#{x.id} {x.cashierName ?? ""}</Text> },
    { key: "t", header: "Giờ", width: 130, render: (x) => <Text hasTabularNumbers>{fmtTime(x.openedAt)} – {x.closedAt ? fmtTime(x.closedAt) : "đang mở"}</Text> },
    { key: "e", header: "Dự kiến", width: 130, align: "end", render: (x) => <Tone>{money(x.expectedCash)}</Tone> },
    { key: "c", header: "Kiểm đếm", width: 130, align: "end", render: (x) => <Tone>{x.countedCash != null ? money(x.countedCash) : "—"}</Tone> },
    { key: "d", header: "Chênh lệch", width: 130, align: "end", render: diffCell },
    { key: "r", header: "Lý do", fill: 2, min: 150, render: (x) => <Text maxLines={1}>{x.diffReason ?? "—"}</Text> },
  ];
  const lech = rows.filter((x) => x.diff);
  return (
    <VStack gap={4}>
      <HStack gap={2} wrap="wrap" vAlign="end">
        <DateInput label="Ngày" size="sm" value={day as any} onChange={(v) => v && setDay(v)} />
        <Btn label="Hôm qua" variant="ghost" size="sm" onClick={() => setDay(todayVN(-1))} />
        <Btn label="Hôm nay" variant="ghost" size="sm" onClick={() => setDay(todayVN())} />
        <StackItem size="fill">{null}</StackItem>
        <Btn label="Xuất file" icon={<Icon icon={Download} />} variant="ghost" size="sm" isDisabled={!rows.length} onClick={exportCsv} />
      </HStack>
      {r.loading ? <SkeletonRows /> : <>
        <KpiRow items={[
          { label: "Số ca", value: String(rows.length) },
          { label: "Tiền mặt dự kiến", value: money(rows.reduce((a, x) => a + (x.expectedCash ?? 0), 0)) },
          { label: "Kiểm đếm", value: money(rows.reduce((a, x) => a + (x.countedCash ?? 0), 0)) },
          { label: "Ca lệch tiền", value: String(lech.length), tone: lech.length ? "red" : undefined, sub: lech.length ? `Tổng lệch ${money(lech.reduce((a, x) => a + (x.diff ?? 0), 0))}` : "Tất cả khớp" },
        ]} />
        <RowTable<any> cols={cols} rows={rows} idKey="id"
          card={(x) => ({ title: `Ca #${x.id} ${x.cashierName ?? ""}`, desc: [`${fmtTime(x.openedAt)} – ${x.closedAt ? fmtTime(x.closedAt) : "đang mở"}`, `Dự kiến ${money(x.expectedCash)}`, x.diffReason].filter(Boolean).join(" · "), end: diffCell(x) })}
          empty={{ title: "Không có ca nào trong ngày này", description: "Ca bán hàng được mở ở màn Bán hàng.", action: <Btn label="Xem hôm qua" variant="secondary" onClick={() => setDay(todayVN(-1))} /> }} />
      </>}
    </VStack>
  );
}
