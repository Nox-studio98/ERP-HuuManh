import { lazy, Suspense, useState } from "react";
import { ApiError, api, get, items, post } from "../api";
import { Badge, Banner, Button, DataTable, DecInput, EmptyState, MoneyInput, Select, Sheet, TextArea, useAsync, type Col } from "../components/ui";
import { DateRangeFilter, DetailPanel, ExportButton, FilterBar, FilterSelect, KpiRow, PageHeader, SearchInput, SplitLayout, useWide, rangeOf, useColumnPrefs, usePagedList, type DateRange } from "../components/list";
import { Receipt, lineName, receiptText } from "../components/Receipt";
import { PosDebtSheet } from "../components/PosDebtSheet";
import { confirmDialog } from "../components/confirm";
import { toast } from "../components/toast";
import { CHANNELS, METHODS, ORDER_STATUS, fmtDateTime, fmtTime, money, qtyText, unitLabel, withShown } from "../format";
import { navigate, setQuery, useSearch, useSearchChange } from "../router";
import { useUnitMap } from "../units";
import { useCan } from "../store";
import { downloadFile, openPdf } from "../download";
import { ExchangeForm } from "./Exchange";
import { CorrectionForm } from "./OrderCorrection";
import { BulkVoidDialog, VoidDialog } from "./ban-le/VoidDialog";
import { PinApprovalPanel } from "./ban-le/PinApproval";
import { OrderExtras, OrderTabsBar, type OrderTab } from "./ban-le/OrderExtras";
import { OrderDeliveryPhotos } from "../components/OrderDeliveryPhotos";
import { OrderPriceAdjustmentsBox, RepriceByPriceListDialog, useRepricedOrderIds } from "../components/RepriceByPriceListDialog";
import { AdvancedSearch, EMPTY_ADV, type Adv } from "./ban-le/AdvancedSearch";
import { MobileOrderView } from "./ban-le/MobileOrderView";
import { MScreen, useMobile } from "./ban-le/mobile-kit";
import { SkeletonDetail, SkeletonField, SkeletonRows } from "../components/skeleton";
import { AggregateProductsDialog } from "./orders/AggregateProductsDialog";

const tone = (s: string) => (s === "completed" ? "ok" : s === "cancelled" || s === "returned" ? "danger" : "info") as any;
const STATUS_OPTS = [...Object.entries(ORDER_STATUS).filter(([k]) => k !== "draft").map(([v, label]) => ({ v, label })), { v: "returns", label: "Phiếu trả hàng" }];
const sp = () => new URLSearchParams(location.search);

const MobileOrders = lazy(() => import("./ban-le/MobileOrders")); // điện thoại (P4): chỉ tải khi cần
const TodayOrders = lazy(() => import("./orders/TodayOrders")); // Công việc hôm nay (?view=today)
/** `?view=today`: bảng tác nghiệp 4 bước + Tổng hợp sản phẩm; mặc định: Quản lý đơn hàng (máy tính / điện thoại). */
export default function Orders() {
  const search = useSearch();
  const isToday = new URLSearchParams(search).get("view") === "today";
  const mobile = useMobile();
  if (isToday) return <Suspense fallback={<SkeletonRows rows={8} height={56} />}><TodayOrders /></Suspense>;
  return mobile ? <Suspense fallback={<SkeletonRows rows={8} height={64} />}><MobileOrders /></Suspense> : <OrdersDesktop />;
}

function OrdersDesktop() {
  const can = useCan();
  const wide = useWide();
  const [range, setRange] = useState<DateRange>(() => { const q = sp(); return q.get("q") || q.get("open") || q.get("noPrice") === "1" ? rangeOf("month") : rangeOf("today"); });
  const [channel, setChannel] = useState(""), [source, setSource] = useState(() => sp().get("source") ?? ""), [status, setStatus] = useState(""), [cashier, setCashier] = useState(""), [method, setMethod] = useState(""), [seller, setSeller] = useState("");
  const [picking, setPicking] = useState(false), [picked, setPicked] = useState<Set<number>>(new Set()), [bulkOpen, setBulkOpen] = useState(false), [bulkVoid, setBulkVoid] = useState(false), [bulkReprice, setBulkReprice] = useState(false), [bulkAgg, setBulkAgg] = useState(false), [repriceRev, setRepriceRev] = useState(0), [printing, setPrinting] = useState(false);
  const [q, setQ] = useState(() => sp().get("q") ?? "");
  const [sort, setSort] = useState(""), [payment, setPayment] = useState(""), [noPrice, setNoPrice] = useState(() => sp().get("noPrice") === "1"), [adv, setAdv] = useState<Adv>(EMPTY_ADV), [advOpen, setAdvOpen] = useState(false);
  const [sel, setSel] = useState<number | null>(() => Number(sp().get("open")) || null);
  useSearchChange((p, changed) => {
    const nq = p.get("q") ?? "", no = Number(p.get("open")) || null;
    const ext = (changed("q") && nq !== q) || (changed("open") && no !== sel);
    if (changed("q") && nq !== q) setQ(nq);
    if (changed("open") && no !== sel) setSel(no);
    if (changed("noPrice")) setNoPrice(p.get("noPrice") === "1");
    if (ext && (nq || no)) setRange((r) => (r.preset === "today" ? rangeOf("month") : r));
    if (changed("source")) setSource(p.get("source") ?? "");
  });
  const cashiers = useAsync(() => get("/orders/cashiers").then((r) => items<{ id: number; name: string }>(r)), []);
  const sellers = useSellers();
  const sources = useOrderSources();
  const query = { ...(noPrice ? {} : { from: range.from, to: range.to }), channel, source, cashierId: cashier, sellerId: seller, method, q, payment, ...(noPrice ? { noPrice: "1" } : {}), sort, ...adv, ...(status === "returns" ? { kind: "return" } : { status }), limit: 50 };
  const list = usePagedList<any>("/orders", query, [range.from, range.to, channel, source, status, cashier, seller, method, q, payment, noPrice, sort, JSON.stringify(adv)]);
  const repricedIds = useRepricedOrderIds(list.rows.map((o: any) => o.id), repriceRev);
  const sum = list.extra?.summary;
  const dirty = !!(channel || source || status || cashier || seller || method || q || payment || noPrice || Object.values(adv).some(Boolean));
  const reset = () => { setChannel(""); setSource(""); setStatus(""); setCashier(""); setSeller(""); setMethod(""); setQ(""); setPayment(""); setNoPrice(false); setSort(""); setAdv(EMPTY_ADV); setQuery({ q: undefined, noPrice: undefined }); };
  const canEdit = can("orders.edit");
  const canReprice = can("sales.price_edit") && can("orders.edit") && can("debt.write");
  const selectable = (o: any) => o.kind === "sale";
  const toggle = (id: number) => setPicked((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stopPicking = () => { setPicking(false); setPicked(new Set()); };
  const printPicked = async () => {
    if (!picked.size) return;
    setPrinting(true);
    try { await openPdf("/orders/print", { orderIds: [...picked] }, "hoa-don.pdf"); }
    finally { setPrinting(false); }
  };
  const open = (id: number | null) => { setSel(id); setQuery({ open: id ? String(id) : undefined }); };
  const rangeLabel = range.from === range.to ? fmtDay(range.from) : `${fmtDay(range.from)} – ${fmtDay(range.to)}`;
  const signed = (o: any) => (o.kind === "return" ? -o.total : o.total);
  const allCols: Col<any>[] = [
        { key: "code", label: "Mã đơn", title: true, sort: (o) => o.code, render: (o) => (
          <span className="row nw" style={{ gap: 8 }}>
            {picking && <label className="check-hit" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Chọn đơn ${o.code}`} disabled={!selectable(o)} checked={picked.has(o.id)} onChange={() => toggle(o.id)} onClick={(e) => e.stopPropagation()} /></label>}
            <b>{o.code}</b>
          </span>) },
        { key: "t", label: "Thời gian", sort: (o) => o.createdAt, render: (o) => (range.from === range.to ? fmtTime(o.createdAt) : `${fmtDayShort(o.createdAt)} ${fmtTime(o.createdAt)}`) },
        { key: "src", label: "Nguồn đơn", sort: (o) => o.sourceName ?? "", render: (o) => <span className="nw">{o.sourceName ?? CHANNELS[o.channel] ?? o.channel}</span> },
        { key: "ch", label: "Kênh", hideBelow: 1600, sort: (o) => CHANNELS[o.channel] ?? o.channel, render: (o) => <span className="nw">{CHANNELS[o.channel] ?? o.channel}</span> },
        { key: "cu", label: "Khách", sort: (o) => o.customerName ?? "", render: (o) => o.customerName ? <span>{o.customerName}{(o.addressLabel || o.customerPhone) && <div className="small muted">{[o.addressLabel, o.customerPhone].filter(Boolean).join(" · ")}</div>}</span> : <span className="muted">Khách lẻ</span> },
        { key: "sl", label: "Người bán", hideBelow: 1024, sort: (o) => o.sellerName ?? "", render: (o) => <span className="nw">{o.sellerName ?? "—"}</span> },
        { key: "ca", label: "Thu ngân", hideBelow: 1600, sort: (o) => o.cashierName ?? "", render: (o) => <span className="nw">{o.cashierName ?? "—"}</span> },
        { key: "pm", label: "Thanh toán", hideBelow: 1600, render: (o) => (o.methods?.length ? o.methods.map((m: string) => METHODS[m] ?? m).join(" + ") : "—") },
        { key: "st", label: "Trạng thái", sort: (o) => o.status, render: (o) => (
          <span className="row wrap" style={{ gap: 4 }}>
            <Badge tone={tone(o.status)}>{o.kind === "return" ? "Trả hàng" : ORDER_STATUS[o.status] ?? o.status}</Badge>
            {o.noPriceLines > 0 && <Badge tone="warn">Chờ giá</Badge>}
            {o.overdue && <Badge tone="danger">Quá hạn</Badge>}
            {o.einvoiceStatus === "issued" && <Badge tone="ok">HĐĐT</Badge>}
            {o.deliveryPhotoCount > 0 && <span title={`${o.deliveryPhotoCount} ảnh giao hàng`} data-testid="order-photo-badge"><Badge tone="info">Ảnh ({o.deliveryPhotoCount})</Badge></span>}
            {repricedIds.has(o.id) && <span data-testid="order-repriced-badge"><Badge tone="info">Đã chỉnh giá</Badge></span>}
          </span>
        ) },
        { key: "tt", label: "Tổng", num: true, sort: signed, render: (o) => <span className="money">{o.kind === "return" ? "-" : ""}{money(o.total)}{o.debtOutstanding > 0 ? <span className="small" style={{ display: "block", color: "var(--warn)" }} data-testid="order-debt">nợ {money(o.debtOutstanding)}</span> : null}</span> },
  ];
  const cp = useColumnPrefs("orders", allCols);
  const [exporting, setExporting] = useState(false);
  const exportLines = async () => { setExporting(true); await downloadFile("/exports/order-lines.xlsx", { ...query, limit: undefined }, "chi-tiet-dong-hang.xlsx"); setExporting(false); };
  const empty = (
    <EmptyState
      title={dirty ? "Không có đơn nào khớp bộ lọc" : range.preset === "today" ? "Hôm nay chưa có đơn hàng nào" : "Không có đơn nào trong khoảng này"}
      hint={dirty ? "Thử bỏ bớt bộ lọc hoặc đổi khoảng thời gian." : "Đơn bán tại quầy, online và đơn sỉ sẽ hiện ở đây."}
      action={
        <div className="row wrap" style={{ justifyContent: "center" }}>
          {dirty && <Button variant="soft" onClick={reset}>Xoá lọc</Button>}
          {can("pos.sell") && <Button onClick={() => navigate("/pos")}>Bán hàng</Button>}
          {!(range.preset === "yesterday") && <Button variant="ghost" onClick={() => setRange(rangeOf("yesterday"))}>Xem hôm qua</Button>}
        </div>
      }
    />
  );
  return (
    <div className="stack orders-screen">
      <PageHeader subtitle={<>{noPrice ? "Tất cả đơn chờ giá (0đ)" : rangeLabel}{sum ? <> · {sum.rowsTotal} phiếu</> : null}</>}
        actions={<><Button variant={picking ? "soft" : "ghost"} data-testid="orders-picking-btn" onClick={() => (picking ? stopPicking() : setPicking(true))}>{picking ? "Thoát chọn nhiều" : "Chọn nhiều"}</Button>{cp.menu}<Button variant="ghost" size="sm" disabled={exporting} onClick={exportLines} title="Mỗi dòng hàng một dòng Excel, theo đúng bộ lọc hiện tại">{exporting ? "Đang xuất…" : "Xuất chi tiết hàng (Excel)"}</Button><ExportButton filename={`don-hang-${range.from}_${range.to}`} rows={list.rows} columns={[
          { label: "Mã đơn", value: (o) => o.code }, { label: "Thời gian", value: (o) => fmtDateTime(o.createdAt) }, { label: "Kênh", value: (o) => CHANNELS[o.channel] ?? o.channel }, { label: "Nguồn đơn", value: (o) => o.sourceName ?? "" },
          { label: "Loại", value: (o) => (o.kind === "return" ? "Trả hàng" : "Bán") }, { label: "Trạng thái", value: (o) => ORDER_STATUS[o.status] ?? o.status },
          { label: "Khách hàng", value: (o) => o.customerName }, { label: "Chi nhánh", value: (o) => o.addressLabel ?? "" }, { label: "SĐT", value: (o) => o.customerPhone }, { label: "Thu ngân", value: (o) => o.cashierName }, { label: "Người bán", value: (o) => o.sellerName },
          { label: "Thanh toán", value: (o) => (o.methods ?? []).map((m: string) => METHODS[m] ?? m).join(" + ") }, { label: "Giảm giá", value: (o) => o.discount }, { label: "Tổng", value: signed },
        ]} /></>} />
      <div className="page-side">
      <FilterBar side dirty={dirty} onReset={reset} activeCount={[channel, source, status, cashier, seller, method, payment, noPrice, sort, ...Object.values(adv)].filter(Boolean).length} advanced={<>
        <FilterSelect label="Nguồn đơn" value={source} onChange={setSource} options={(sources ?? []).map((x) => ({ v: x.code, label: x.name }))} />
        <FilterSelect label="Kênh" value={channel} onChange={setChannel} options={Object.entries(CHANNELS).map(([v, label]) => ({ v, label }))} />
        <FilterSelect label="Trạng thái" value={status} onChange={setStatus} options={STATUS_OPTS} />
        <FilterSelect label="Thu ngân" value={cashier} onChange={setCashier} options={(cashiers.data ?? []).map((u) => ({ v: String(u.id), label: u.name }))} />
        <FilterSelect label="Người bán" value={seller} onChange={setSeller} options={(sellers ?? []).map((u) => ({ v: String(u.id), label: u.name }))} />
        <FilterSelect label="Sắp xếp" value={sort} onChange={setSort} options={[{ v: "asc", label: "Cũ nhất trước" }]} />
        <FilterSelect label="Công nợ" value={payment} onChange={setPayment} options={[{ v: "unpaid", label: "Còn nợ" }, { v: "overdue", label: "Quá hạn" }, { v: "paid", label: "Đã thu đủ" }]} />
        <FilterSelect label="Thanh toán" value={method} onChange={setMethod} options={Object.entries(METHODS).map(([v, label]) => ({ v, label }))} />
      </>}>
        <DateRangeFilter value={range} onChange={(r) => { setRange(r); if (noPrice) { setNoPrice(false); setQuery({ noPrice: undefined }); } }} />
        <SearchInput value={q} onSearch={(v) => { setQ(v); setQuery({ q: v || undefined }); }} placeholder="Mã đơn, SĐT, khách, tên hàng, ghi chú…" label="Tìm đơn hàng" />
        <Button variant={noPrice ? "soft" : "ghost"} size="sm" data-testid="orders-noprice-filter" onClick={() => { const next = !noPrice; setNoPrice(next); setQuery({ noPrice: next ? "1" : undefined }); }}>Chờ giá (0đ)</Button>
        <Button variant="ghost" size="sm" onClick={() => setAdvOpen(true)}>Tìm nâng cao</Button>
      </FilterBar>
      <div className="stack">
      <AdvancedSearch key={JSON.stringify(adv)} value={adv} onApply={setAdv} isOpen={advOpen} setOpen={setAdvOpen} />
      <div className="orders-kpis"><KpiRow loading={list.loading && !sum} items={[
        { label: "Số đơn", value: sum ? sum.orderCount : "—", sub: sum ? `${sum.saleCount} đã hoàn tất` : undefined },
        { label: "Doanh thu", value: sum ? money(sum.revenue) : "—", sub: sum && sum.returnTotal ? `đã trừ trả ${money(sum.returnTotal)}` : "đơn hoàn tất", tone: "ok" },
        { label: "Trả / huỷ", value: sum ? sum.returnCount + sum.cancelledCount : "—", sub: sum ? `${sum.returnCount} trả · ${sum.cancelledCount} huỷ` : undefined, tone: sum && sum.returnCount + sum.cancelledCount > 0 ? "warn" : undefined },
        { label: "Giá trị TB / đơn", value: sum ? money(sum.avgOrder) : "—" },
      ]} /></div>
      {picking && (
        <div className="card row wrap between" role="region" aria-label="Chọn nhiều đơn" style={{ padding: "10px 14px", gap: 10 }}>
          <span><b>{picked.size}</b> đơn đã chọn <span className="muted small">(chỉ đơn bán)</span></span>
          <div className="row wrap">
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(list.rows.filter(selectable).slice(0, 100).map((o: any) => o.id)))}>Chọn tất cả đang hiển thị</Button>
            <Button size="sm" variant="ghost" disabled={!picked.size} onClick={() => setPicked(new Set())}>Bỏ chọn</Button>
            <Button size="sm" variant="soft" disabled={!picked.size} data-testid="orders-bulk-aggregate" onClick={() => setBulkAgg(true)}>Tổng hợp sản phẩm ({picked.size})</Button>
            <Button size="sm" loading={printing} disabled={!picked.size} data-testid="orders-bulk-print" onClick={printPicked}>In hoá đơn A4 ({picked.size})</Button>
            {canReprice && <Button size="sm" variant="soft" disabled={!picked.size} data-testid="orders-bulk-reprice" onClick={() => setBulkReprice(true)}>Cập nhật theo bảng giá ({picked.size})</Button>}
            {canEdit && <Button size="sm" variant="soft" disabled={!picked.size} onClick={() => setBulkOpen(true)}>Sửa người bán / ghi chú</Button>}
            {can("pos.void") && <Button size="sm" variant="danger" disabled={!picked.size} onClick={() => setBulkVoid(true)}>Huỷ hàng loạt</Button>}
          </div>
        </div>
      )}
      <BulkVoidDialog ids={[...picked]} isOpen={bulkVoid} setOpen={setBulkVoid} onDone={() => { list.reload(); }} />
      <RepriceByPriceListDialog isOpen={bulkReprice} onOpenChange={setBulkReprice} orderIds={[...picked]} onDone={() => { stopPicking(); setRepriceRev((r) => r + 1); list.reload(); }} />
      <AggregateProductsDialog open={bulkAgg} onClose={() => setBulkAgg(false)} query={{ orderIds: [...picked] }} subtitle={`Tổng hợp từ ${picked.size} đơn đã chọn`} />
      {bulkOpen && <MetaSheet ids={[...picked]} onClose={() => setBulkOpen(false)} onDone={() => { setBulkOpen(false); stopPicking(); list.reload(); }} />}
      {(() => {
        const table = list.error ? <Banner tone="danger">Không tải được danh sách đơn. <Button size="sm" variant="ghost" onClick={list.reload}>Tải lại</Button></Banner>
          : (
            <DataTable loading={list.loading} skeletonRows={10} rows={list.rows} rowKey={(o) => o.id} onRowClick={(o) => (picking ? selectable(o) && toggle(o.id) : open(sel === o.id && wide ? null : o.id))} selectedKey={picking ? null : sel} rowClass={(o) => (picking && picked.has(o.id) ? "sel" : "")} emptyState={empty}
              expandedKey={wide && !picking ? sel : null} renderExpanded={() => (sel != null ? <OrderDetail inline id={sel} onClose={() => open(null)} onChanged={() => { setRepriceRev((r) => r + 1); list.reload(); }} onOpen={open} /> : null)}
              hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={list.loadMore}
              footer={`Đang hiển thị ${list.rows.length}${sum ? ` / ${sum.rowsTotal}` : ""} phiếu${sum ? ` · Tổng cộng: bán ${money(sum.saleTotal)} − trả ${money(sum.returnTotal)} = ${money(sum.revenue)}` : ""}`}
              cols={cp.cols} />
          );
        return wide ? table : <SplitLayout open={sel != null} panel={sel != null ? <OrderDetail id={sel} onClose={() => open(null)} onChanged={() => { setRepriceRev((r) => r + 1); list.reload(); }} onOpen={open} /> : null}>{table}</SplitLayout>;
      })()}
      </div>
      </div>
    </div>
  );
}
/** Nguồn đơn đang dùng (Cài đặt → Nguồn đơn) cho bộ lọc. */
export function useOrderSources() {
  const r = useAsync(() => get("/order-sources", undefined, { silent: true }).then((x) => items<{ code: string; name: string }>(x)).catch(() => []), []);
  return r.data;
}
/** Đơn không bán tại quầy được xử lý (xác nhận, đóng gói, giao) ở màn chuyên trách: đơn online/mạng xã hội/Fresco → Đơn online, đơn sỉ → Đơn sỉ. */
export const opsLink = (d: { id: number; channel: string; kind: string }) =>
  d.kind !== "sale" ? null
    : d.channel === "b2b" ? { href: `/b2b-orders/${d.id}`, label: "Mở xử lý đơn sỉ", perm: "b2b.view" }
    : d.channel === "online" || d.channel === "social" || d.channel === "fresco" ? { href: `/online-orders/${d.id}`, label: "Mở xử lý đơn online", perm: "orders.online.manage" }
    : null;

/** Danh sách người bán để lọc: dùng /pos/sellers nếu có quyền bán, không thì danh sách người đã lập đơn. */
export function useSellers() {
  const can = useCan();
  const r = useAsync(() => get(can("pos.sell") ? "/pos/sellers" : "/orders/cashiers", undefined, { silent: true }).then((x) => items<{ id: number; name: string }>(x)).catch(() => []), []);
  return r.data;
}

const fmtDay = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const fmtDayShort = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).format(new Date(iso));

export function OrderDetail({ id, onClose, onChanged, onOpen, inline }: { inline?: boolean; id: number; onClose: () => void; onChanged: () => void; onOpen: (id: number) => void }) {
  const can = useCan();
  const mobile = useMobile(); // ≤ 768px: phần xem là màn riêng (P5); các biểu mẫu và hành động dùng chung với máy tính
  const o = useAsync(() => get(`/orders/${id}`), [id]);
  const pmap = useUnitMap();
  const [mode, setMode] = useState<"view" | "return" | "exchange" | "correct" | "receipt" | "meta" | "prices">("view");
  const [voidOpen, setVoidOpen] = useState(false);
  const [debtOpen, setDebtOpen] = useState(false);
  const [repriceOne, setRepriceOne] = useState(false);
  const [repriceRev, setRepriceRev] = useState(0);
  const [issuing, setIssuing] = useState(false);
  const [tab, setTab] = useState<OrderTab>("info");
  const d = o.data && pmap ? withShown(o.data, pmap) : o.data;
  const done = () => { onChanged(); o.reload(); setMode("view"); };
  const canSetPrices = !!(d && can("sales.price_edit") && d.kind === "sale" && d.status !== "cancelled" && (d.noPriceLines ?? 0) > 0);
  const outstanding = Number(d?.invoice?.outstanding ?? d?.credit?.outstanding ?? 0);
  const canCollectDebt = !!(d && can("pos.sell") && d.customer && outstanding > 0);
  const canIssueInvoice = !!(d && can("invoices.issue") && d.kind === "sale" && d.status === "completed" && (d.noPriceLines ?? 0) === 0 && d.invoice?.einvoiceStatus !== "issued" && d.invoice?.einvoiceStatus !== "queued");
  const canRepriceOne = !!(d && can("sales.price_edit") && can("orders.edit") && can("debt.write") && d.kind === "sale" && d.status === "completed" && d.invoice?.einvoiceStatus !== "issued" && d.invoice?.einvoiceStatus !== "queued");
  const issueEinvoice = async () => {
    if (!d || issuing) return;
    if (!(await confirmDialog({ title: `Xuất HĐĐT cho đơn ${d.code}?`, message: "Hệ thống sẽ lập hoá đơn thuế và xếp hàng phát hành hoá đơn điện tử cho đơn này.", confirmLabel: "Xuất HĐĐT", cancelLabel: "Để sau" }))) return;
    setIssuing(true);
    try {
      await post(`/orders/${d.id}/issue-invoice`, {});
      toast("Đã xếp hàng xuất hoá đơn điện tử", "ok");
      done();
    } catch { /* api đã báo */ } finally { setIssuing(false); }
  };
  /** Biểu mẫu của các chế độ ngoài "view" (dùng chung máy tính và điện thoại). */
  const form = !d || !pmap ? null : mode === "receipt" ? (
    <div className="stack"><Receipt order={d} />{!mobile && <Button variant="ghost" onClick={() => setMode("view")}>← Quay lại</Button>}</div>
  ) : mode === "meta" ? (
    <MetaForm order={d} onCancel={() => setMode("view")} onDone={done} />
  ) : mode === "prices" ? (
    <SetPricesForm order={d} onCancel={() => setMode("view")} onDone={done} />
  ) : mode === "return" ? (
    <ReturnForm order={d} onCancel={() => setMode("view")} onDone={done} />
  ) : mode === "exchange" ? (
    <ExchangeForm order={d} onCancel={() => setMode("view")} onDone={done} />
  ) : mode === "correct" ? (
    <CorrectionForm order={d} onCancel={() => setMode("view")} onDone={(r: any) => { done(); if (r?.sale?.id && r.sale.id !== d.id) onOpen(r.sale.id); }} />
  ) : null;
  const voidDlg = d ? <VoidDialog order={d} isOpen={voidOpen} setOpen={setVoidOpen} onDone={() => { onChanged(); onClose(); }} /> : null;
  const debtDlg = debtOpen && d?.customer ? <PosDebtSheet initialCustomer={{ id: d.customer.id, name: d.customer.name, phone: d.customer.phone }} onClose={() => { setDebtOpen(false); done(); }} /> : null;
  const repriceDlg = d ? <RepriceByPriceListDialog isOpen={repriceOne} onOpenChange={setRepriceOne} orderIds={[d.id]} onDone={() => { setRepriceRev((r) => r + 1); done(); }} /> : null;
  if (mobile) {
    if (!d || !pmap) return <MScreen title="Đơn hàng" onBack={onClose} backLabel="Về danh sách hoá đơn"><SkeletonDetail title pairs={8} /></MScreen>;
    if (form) return <MScreen title={MODE_TITLE[mode] ?? "Đơn hàng"} subtitle={d.code} onBack={() => setMode("view")} backLabel="Quay lại hoá đơn">{form}</MScreen>;
    const returnable = can("pos.return") && d.kind !== "return" && d.status !== "cancelled";
    return (
      <>
        <MobileOrderView d={d} tab={tab} onTab={setTab} onBack={onClose} onOpen={onOpen} onPhotosChanged={() => { onChanged(); o.reload(); }} actions={{
          onReceipt: () => { o.reload(); setMode("receipt"); },
          ops: (() => { const l = opsLink(d); return l && can(l.perm) && !(d.channel === "b2b" && d.status === "completed") ? { label: l.label, onClick: () => navigate(l.href) } : undefined; })(),
          onSetPrices: canSetPrices ? () => setMode("prices") : undefined,
          onCollectDebt: canCollectDebt ? () => setDebtOpen(true) : undefined,
          onIssueInvoice: canIssueInvoice ? () => { void issueEinvoice(); } : undefined,
          onCopy: can("pos.sell") && d.kind === "sale" && d.channel === "pos" ? () => copyToPos(d) : undefined,
          onMeta: can("orders.edit") && d.kind === "sale" ? () => setMode("meta") : undefined,
          onReturn: returnable ? () => setMode("return") : undefined,
          onExchange: can("pos.return") && can("pos.sell") && d.kind !== "return" && d.status === "completed" && d.channel === "pos" ? () => setMode("exchange") : undefined,
          onCorrect: can("orders.edit") && can("pos.sell") && can("pos.return") && d.kind === "sale" && d.status === "completed" && d.channel === "pos" && d.correction?.role !== "replaced" ? () => setMode("correct") : undefined,
          onVoid: can("pos.void") && d.kind !== "return" && d.status !== "cancelled" ? () => setVoidOpen(true) : undefined,
        }} />
        {voidDlg}
        {debtDlg}
        {repriceDlg}
      </>
    );
  }
  return (
    <DetailPanel inline={inline} onClose={onClose} title={d ? `Đơn ${d.code}` : "Đơn hàng"}>
      {!d || d.id !== id || !pmap ? <SkeletonDetail title pairs={8} /> : form ?? (
        <div className="stack">
          <div className="row wrap">
            <Badge tone={tone(d.status)}>{ORDER_STATUS[d.status] ?? d.status}</Badge>
            {d.noPriceLines > 0 && <Badge tone="warn">Chờ giá ({d.noPriceLines})</Badge>}
            {d.invoice?.einvoiceStatus === "issued" && <Badge tone="ok">HĐĐT {d.invoice.einvoiceNo ?? d.invoice.code}</Badge>}
            {d.invoice?.einvoiceStatus === "queued" && <Badge tone="info">Đang xuất HĐĐT</Badge>}
            <span className="muted small">{d.sourceName ? `${d.sourceName} · ` : ""}{CHANNELS[d.channel] ?? d.channel} · {fmtTime(d.createdAt)}</span>
          </div>
          <OrderTabsBar d={d} tab={tab} onChange={setTab} />
          {d.voidReason && <Banner tone="danger">Đã huỷ: {d.voidReason}</Banner>}
          {d.correction && <Banner tone="info">{d.correction.role === "replacement" ? "Đơn này thay thế đơn đã sửa" : "Đơn đã được sửa — đơn thay thế"}: <Button size="sm" variant="soft" onClick={() => onOpen(d.correction.linkedId)}>{d.correction.linkedCode}</Button></Banner>}
          {d.kind === "return" && !d.originalOrderId && <Banner tone="info">Trả hàng nhanh (không có hoá đơn gốc).{d.note ? <> {d.note}</> : null}</Banner>}
          {d.exchange && <Banner tone="info">{d.exchange.role === "new_sale" ? "Đơn đổi hàng từ đơn" : "Phiếu trả của lần đổi hàng, đơn mới:"} <b>{d.exchange.linkedCode}</b></Banner>}
          {tab === "info" && d.kind === "sale" && (
            <div className="small stack" style={{ gap: 2 }}>
              {d.address?.label && <div><span className="muted">Chi nhánh: </span><b>{d.address.label}</b>{d.address.address ? <span className="muted"> · {d.address.address}</span> : null}</div>}
              <div><span className="muted">Người bán: </span><b>{d.sellerName ?? d.cashierName ?? "—"}</b>{d.sellerId && d.sellerId !== d.createdBy ? <span className="muted"> · thu ngân {d.cashierName}</span> : null}</div>
              {d.note ? <div><span className="muted">Ghi chú: </span>{d.note}</div> : null}
            </div>
          )}
          {tab === "info" && <DataTable rows={d.lines ?? []} rowKey={(l: any) => l.id} cols={[
            { key: "n", label: "Hàng", title: true, render: (l: any) => lineName(l) },
            { key: "q", label: "SL", right: true, render: (l: any) => qtyText(l.qtyShown, l.unit) },
            { key: "p", label: "Đơn giá", right: true, render: (l: any) => (l.unitPrice === 0 ? <Badge tone="warn">0đ</Badge> : money(l.priceShown)) },
            { key: "t", label: "Thành tiền", right: true, render: (l: any) => money(l.lineTotal) },
          ]} />}
          {tab === "info" && <div className="totals">
            {d.discount ? <div><span className="muted">Giảm giá</span><span className="money">-{money(d.discount)}</span></div> : null}
            <div className="grand"><span>Tổng</span><span className="money">{money(d.total)}</span></div>
            {(d.payments ?? []).map((p: any, i: number) => <div key={i}><span className="muted">{METHODS[p.method] ?? p.method}</span><span className="money">{money(p.amount)}</span></div>)}
            {outstanding > 0 && <div><span className="muted">Còn nợ</span><b className="money" style={{ color: "var(--warn)" }}>{money(outstanding)}</b></div>}
          </div>}
          {tab !== "info" && <OrderExtras d={d} tab={tab} />}
          {(() => { const l = opsLink(d); return l && can(l.perm) && !(d.channel === "b2b" && d.status === "completed") ? <Banner tone="info">Đơn {CHANNELS[d.channel] ?? d.channel} — xử lý ở màn riêng. <Button size="sm" variant="soft" data-testid="order-ops-link" onClick={() => navigate(l.href)}>{l.label}</Button></Banner> : null; })()}
          <div className="row wrap">
            <Button variant="soft" onClick={() => { o.reload(); setMode("receipt"); }}>In lại</Button>
            {canSetPrices && <Button data-testid="order-set-prices-btn" onClick={() => setMode("prices")}>Điền giá</Button>}
            {canCollectDebt && <Button variant="soft" data-testid="order-collect-debt-btn" onClick={() => setDebtOpen(true)}>Thu nợ</Button>}
            {canIssueInvoice && <Button variant="soft" loading={issuing} data-testid="order-issue-einvoice-btn" onClick={issueEinvoice}>Xuất HĐĐT</Button>}
            {canRepriceOne && <Button variant="ghost" data-testid="order-reprice-btn" onClick={() => setRepriceOne(true)}>Cập nhật theo bảng giá</Button>}
            <Button variant="ghost" onClick={() => shareReceipt(d)}>Chia sẻ</Button>
            {can("pos.sell") && d.kind === "sale" && d.channel === "pos" && <Button variant="ghost" onClick={() => copyToPos(d)}>Sao chép</Button>}
            {can("orders.edit") && d.kind === "sale" && <Button variant="ghost" onClick={() => setMode("meta")}>Sửa thông tin</Button>}
            {can("pos.return") && d.kind !== "return" && d.status !== "cancelled" && <Button variant="ghost" onClick={() => setMode("return")}>Trả hàng</Button>}
            {can("pos.return") && can("pos.sell") && d.kind !== "return" && d.status === "completed" && d.channel === "pos" && <Button variant="ghost" onClick={() => setMode("exchange")}>Đổi hàng</Button>}
            {can("orders.edit") && can("pos.sell") && can("pos.return") && d.kind === "sale" && d.status === "completed" && d.channel === "pos" && d.correction?.role !== "replaced" && <Button variant="ghost" data-testid="order-correct-btn" onClick={() => setMode("correct")}>Sửa hoá đơn</Button>}
            {can("pos.void") && d.kind !== "return" && d.status !== "cancelled" && <Button variant="danger" onClick={() => setVoidOpen(true)}>Huỷ đơn</Button>}
          </div>
          {tab === "info" && d.kind === "sale" && (d.correctionHistory?.length ?? 0) > 0 && (
            <div className="card" style={{ padding: 12 }} data-testid="order-correction-history">
              <div className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Lịch sử sửa hoá đơn ({d.correctionHistory.length} lần)</div>
              <div className="stack" style={{ gap: 6 }}>
                {d.correctionHistory.map((h: any) => (
                  <div key={h.id} className="small" style={{ borderTop: "1px dashed var(--border)", paddingTop: 6 }}>
                    <div className="row between wrap">
                      <span><b>{h.actorName ?? "Nhân viên"}</b> · <span className="muted">{fmtDateTime(h.at)}</span></span>
                      {h.oldTotal != null && h.newTotal != null && (
                        <span className="money">{money(h.oldTotal)} → <b>{money(h.newTotal)}</b></span>
                      )}
                    </div>
                    {h.reason && <div className="muted">{h.reason}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {tab === "info" && d.kind === "sale" && <OrderPriceAdjustmentsBox orderId={d.id} refreshKey={repriceRev} />}
          {tab === "info" && d.kind === "sale" && (
            <OrderDeliveryPhotos
              orderId={d.id}
              orderCode={d.code}
              orderStatus={d.status}
              photos={d.deliveryPhotos ?? []}
              onChanged={() => { onChanged(); o.reload(); }}
            />
          )}
        </div>
      )}
      {voidDlg}
      {debtDlg}
      {repriceDlg}
    </DetailPanel>
  );
}

const MODE_TITLE: Record<string, string> = { receipt: "In lại hoá đơn", meta: "Sửa thông tin", prices: "Điền giá bán", return: "Trả hàng", exchange: "Đổi hàng", correct: "Điều chỉnh hoá đơn" };

/** A5: đưa hàng của đơn sang một tab mới ở màn POS (hợp đồng với màn POS: sessionStorage["hm_pos_copy"]). */
function copyToPos(d: any) {
  // qtyMilli theo ĐƠN VỊ CHÍNH (như order_lines.qty_milli); màn POS tự quy ra số lượng theo `unit` của dòng
  const lines = (d.lines ?? []).map((l: any) => ({ productId: l.productId, unit: l.unit, qtyMilli: l.qtyMilli }));
  try {
    sessionStorage.setItem("hm_pos_copy", JSON.stringify({ ...(d.customer ? { customerId: d.customer.id, customerName: d.customer.name } : {}), lines }));
  } catch { toast("Trình duyệt không cho lưu tạm, không sao chép được đơn", "error"); return; }
  navigate("/pos?copy=1");
}

/** A6: gửi hoá đơn qua Web Share (Zalo…); không hỗ trợ thì sao chép văn bản. */
async function shareReceipt(d: any) {
  const text = receiptText(d);
  try {
    if (navigator.share) await navigator.share({ title: `Hoá đơn ${d.code}`, text });
    else { await navigator.clipboard.writeText(text); toast("Đã sao chép nội dung hoá đơn", "ok"); }
  } catch (e) { if ((e as Error)?.name !== "AbortError") toast("Không chia sẻ được hoá đơn", "error"); }
}

type Seller = { id: number; name: string };
function useSellerList() {
  const r = useAsync(() => get("/pos/sellers").then((x) => items<Seller>(x)), []);
  return r.data;
}

function MetaForm({ order, onCancel, onDone }: { order: any; onCancel: () => void; onDone: () => void }) {
  const sellers = useSellerList();
  const [seller, setSeller] = useState(String(order.sellerId ?? order.createdBy ?? "")), [note, setNote] = useState(order.note ?? ""), [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api(`/orders/${order.id}/meta`, { method: "PATCH", body: { sellerId: Number(seller), note: note.trim() || null, version: order.metaVersion } });
      toast("Đã cập nhật thông tin đơn", "ok"); onDone();
    } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <div className="muted small">Chỉ sửa người bán và ghi chú. Tiền và hàng của đơn không đổi.</div>
      {!sellers ? <SkeletonField label="Đang tải danh sách người bán" /> : (
        <Select label="Người bán" value={seller} onChange={(e) => setSeller(e.target.value)}>
          {sellers.map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === order.createdBy ? " (thu ngân)" : ""}</option>)}
        </Select>
      )}
      <TextArea label="Ghi chú" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <div className="row"><Button variant="ghost" onClick={onCancel}>Quay lại</Button><Button className="grow" loading={busy} disabled={!sellers} onClick={submit}>Lưu thông tin</Button></div>
    </div>
  );
}

export function MetaSheet({ ids, onClose, onDone }: { ids: number[]; onClose: () => void; onDone: () => void }) {
  const sellers = useSellerList();
  const [seller, setSeller] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const nothing = !seller && !note.trim();
  const submit = async () => {
    setBusy(true);
    try {
      await post("/orders/meta/bulk", { ids, ...(seller ? { sellerId: Number(seller) } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
      toast(`Đã cập nhật ${ids.length} đơn`, "ok"); onDone();
    } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={`Sửa ${ids.length} đơn đã chọn`} footer={<Button block size="lg" loading={busy} disabled={nothing} onClick={submit}>Áp dụng cho {ids.length} đơn</Button>}>
      <div className="stack">
        <Banner tone="info">Chỉ đổi người bán và ghi chú, không đổi tiền hay hàng. Việc này được ghi vào nhật ký. Đơn thuộc kỳ đã khoá sổ sẽ không sửa được.</Banner>
        {!sellers ? <SkeletonField label="Đang tải danh sách người bán" /> : (
          <Select label="Người bán" value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">— Không đổi —</option>
            {sellers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        )}
        <TextArea label="Ghi chú (thay ghi chú cũ)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        <div className="hint">Để trống ô ghi chú nếu không muốn đổi ghi chú.</div>
      </div>
    </Sheet>
  );
}

const REASON_VI: Record<string, string> = { other_shift: "đơn không thuộc ca đang mở", high_value: "giá trị lớn", no_restock: "không nhập lại kho" };

function ReturnForm({ order, onCancel, onDone }: { order: any; onCancel: () => void; onDone: () => void }) {
  const [q, setQ] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState(true), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const [method, setMethod] = useState((order.payments?.[0]?.method as string) ?? "cash");
  const [approval, setApproval] = useState<{ id: number; reasons: string[] } | null>(null);
  const chosen = (order.lines ?? []).filter((l: any) => (q[l.id] ?? 0) > 0);
  const submit = async () => {
    setBusy(true);
    try {
      await post(`/orders/${order.id}/return`, { lines: chosen.map((l: any) => ({ orderLineId: l.id, qty: q[l.id], unit: l.unit, restock, reason })), refundMethod: method, ...(approval ? { approvalId: approval.id } : {}) });
      toast("Đã tạo phiếu trả hàng", "ok"); onDone();
    } catch (e) {
      // A-16: thu ngân trả đơn ca khác / giá trị lớn / không nhập lại kho cần quản lý duyệt, rồi bấm xác nhận lại
      if (e instanceof ApiError && e.code === "approval_required") setApproval({ id: e.details?.approvalId, reasons: e.details?.reasons ?? [] });
      else if (e instanceof ApiError && e.code === "approval_invalid") setApproval(null);
    } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <div className="muted">Nhập số lượng khách trả cho từng dòng.</div>
      {(order.lines ?? []).map((l: any) => (
        <div key={l.id} className="row between wrap">
          <div style={{ minWidth: 0 }}><b>{lineName(l)}</b><div className="small muted">Đã mua {qtyText(l.qtyShown, l.unit)}</div></div>
          <div style={{ width: 140 }}><DecInput label={`Trả (${unitLabel(l.unit)})`} value={q[l.id] ?? ""} onChange={(n) => setQ({ ...q, [l.id]: Math.min(n, l.qtyShown / 1000) })} /></div>
        </div>
      ))}
      <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} style={{ width: 22, height: 22 }} /> <span>Nhập lại kho (hàng còn bán được)</span></label>
      {!restock && <div className="hint">Không nhập lại kho: ghi nhận hao hụt.</div>}
      <Select label="Hoàn tiền bằng" value={method} onChange={(e) => setMethod(e.target.value)}>{["cash", "transfer", "qr", "card"].map((m) => <option key={m} value={m}>{METHODS[m]}</option>)}</Select>
      {approval && <Banner tone="info">Trả hàng này cần quản lý duyệt ({approval.reasons.map((r) => REASON_VI[r] ?? r).join(", ")}). Đã gửi yêu cầu duyệt #{approval.id}; khi quản lý duyệt xong, bấm “Xác nhận trả hàng” lại.</Banner>}
      {approval?.id && <PinApprovalPanel approvalId={approval.id} onApproved={() => void submit()} />}
      <TextArea label="Lý do trả hàng" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="row"><Button variant="ghost" onClick={onCancel}>Quay lại</Button><Button className="grow" loading={busy} disabled={!chosen.length || !reason.trim()} onClick={submit}>Xác nhận trả hàng</Button></div>
    </div>
  );
}

function SetPricesForm({ order, onCancel, onDone }: { order: any; onCancel: () => void; onDone: () => void }) {
  const zeroLines = (order.lines ?? []).filter((l: any) => l.unitPrice === 0);
  const [prices, setPrices] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const filled = zeroLines.filter((l: any) => (prices[l.id] ?? 0) > 0);
  const submit = async () => {
    if (!filled.length) return;
    setBusy(true);
    try {
      await post(`/orders/${order.id}/set-prices`, { lines: filled.map((l: any) => ({ orderLineId: l.id, unitPricePerUnit: prices[l.id] })) });
      toast("Đã cập nhật giá cho đơn", "ok");
      onDone();
    } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  return (
    <div className="stack" data-testid="order-set-prices-form">
      <Banner tone="info">Điền đơn giá theo đúng đơn vị bán của từng dòng cho các mặt hàng chờ giá 0đ. Đơn đã hoàn tất có gắn khách sẽ tự động cộng công nợ tương ứng.</Banner>
      {zeroLines.map((l: any) => {
        const up = prices[l.id] ?? 0;
        const shownQty = l.qtyShown ?? l.qtyMilli;
        const est = up > 0 ? Math.round((up * shownQty) / 1000) : 0;
        return (
          <div key={l.id} className="row between wrap" style={{ gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <b>{lineName(l)}</b>
              <div className="small muted">
                Số lượng: {qtyText(shownQty, l.unit)}
                {est > 0 && <> · Thành tiền: <b className="money" style={{ color: "var(--text)" }}>{money(est)}</b></>}
              </div>
            </div>
            <div style={{ width: 190 }}>
              <MoneyInput label={`Đơn giá ${lineName(l)} (₫/${unitLabel(l.unit)})`} value={up} onChange={(v) => setPrices((p) => ({ ...p, [l.id]: v }))} />
            </div>
          </div>
        );
      })}
      <div className="row">
        <Button variant="ghost" onClick={onCancel}>Quay lại</Button>
        <Button className="grow" loading={busy} disabled={!filled.length} data-testid="order-set-prices-submit" onClick={submit}>Lưu giá ({filled.length}/{zeroLines.length} dòng)</Button>
      </div>
    </div>
  );
}

export { EmptyState };
