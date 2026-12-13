// P4: danh sách hoá đơn trên điện thoại (Astryx): tìm (quét mã), chip lọc, thanh sắp xếp, dòng tổng chọn thông tin hiển thị, nút + tạo mới.
// Dữ liệu dùng đúng API và bộ lọc của màn máy tính (usePagedList("/orders")); chạm một dòng mở chi tiết (P5, OrderDetail).
import { useState } from "react";
import { ChevronDown, Plus, ScanLine, Search } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Item } from "@astryxdesign/core/Item";
import { Popover } from "@astryxdesign/core/Popover";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Scanner } from "../../components/Scanner";
import { Sheet } from "../../components/ui";
import { rangeOf, usePagedList, type DateRange, type Preset } from "../../components/list";
import { CHANNELS, METHODS, fmtDateTime, money } from "../../format";
import { navigate, setQuery, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { openPdf } from "../../download";
import { MetaSheet, OrderDetail, useOrderSources, useSellers } from "../Orders";
import { BulkVoidDialog } from "./VoidDialog";
import { statusLabel, statusVariant } from "./MobileOrderView";
import { MScreen } from "./mobile-kit";
import { SkeletonRows } from "../../components/skeleton";

const SHOW_KEY = "hm_m_orders_show";
const loadShow = (): string[] => { try { const j = JSON.parse(localStorage.getItem(SHOW_KEY) ?? "null"); if (Array.isArray(j)) return j.filter((x) => typeof x === "string"); } catch { /* bị chặn */ } return ["khach"]; };
const RANGES: { v: Exclude<Preset, "custom">; label: string }[] = [{ v: "today", label: "Hôm nay" }, { v: "yesterday", label: "Hôm qua" }, { v: "7d", label: "7 ngày" }, { v: "month", label: "Tháng này" }, { v: "lastMonth", label: "Tháng trước" }];
const sp = () => new URLSearchParams(location.search);

export default function MobileOrders() {
  const can = useCan();
  const [range, setRange] = useState<DateRange>(() => { const q = sp(); return q.get("q") || q.get("open") || q.get("noPrice") === "1" ? rangeOf("month") : rangeOf("today"); });
  const [q, setQ] = useState(() => sp().get("q") ?? "");
  const [status, setStatus] = useState(""), [channel, setChannel] = useState(""), [source, setSource] = useState(""), [seller, setSeller] = useState("");
  const [tab, setTab] = useState(() => (sp().get("noPrice") === "1" ? "noprice" : "all")), [sort, setSort] = useState("");
  const [show, setShowState] = useState<string[]>(loadShow);
  const [scan, setScan] = useState(false);
  const [picking, setPicking] = useState(false), [picked, setPicked] = useState<Set<number>>(new Set()), [bulkOpen, setBulkOpen] = useState(false), [bulkVoid, setBulkVoid] = useState(false), [printing, setPrinting] = useState(false);
  const [sel, setSel] = useState<number | null>(() => Number(sp().get("open")) || null);
  useSearchChange((p, changed) => {
    const nq = p.get("q") ?? "", no = Number(p.get("open")) || null;
    const ext = (changed("q") && nq !== q) || (changed("open") && no !== sel);
    if (changed("q") && nq !== q) setQ(nq);
    if (changed("open") && no !== sel) setSel(no);
    if (changed("noPrice") && p.get("noPrice") === "1") setTab("noprice");
    if (ext && (nq || no)) setRange((r) => (r.preset === "today" ? rangeOf("month") : r));
  });
  const sellers = useSellers();
  const sources = useOrderSources();
  const effStatus = tab === "huy" ? "cancelled" : status;
  const payment = tab === "no" ? "unpaid" : tab === "quahan" ? "overdue" : "";
  const noPrice = tab === "noprice" ? "1" : "";
  const query = { ...(noPrice ? {} : { from: range.from, to: range.to }), channel, source, sellerId: seller, q, payment, noPrice, sort, ...(effStatus === "returns" ? { kind: "return" } : { status: effStatus }), limit: 30 };
  const list = usePagedList<any>("/orders", query, [range.from, range.to, channel, source, effStatus, seller, q, payment, noPrice, sort]);
  const sum = list.extra?.summary;
  const open = (id: number | null) => { setSel(id); setQuery({ open: id ? String(id) : undefined }); };
  const setShow = (v: string[]) => { setShowState(v); try { localStorage.setItem(SHOW_KEY, JSON.stringify(v)); } catch { /* bỏ qua */ } };
  if (sel != null) return <OrderDetail id={sel} onClose={() => open(null)} onChanged={list.reload} onOpen={open} />;

  const chips = (
    <HStack gap={2} wrap="wrap" data-testid="m-orders-chips">
      <Selector label="Thời gian" isLabelHidden variant="secondary" size="sm" value={range.preset === "custom" ? "today" : range.preset} onChange={(v) => v && setRange(rangeOf(v as Exclude<Preset, "custom">))} options={RANGES.map((r) => ({ value: r.v, label: r.label }))} />
      <Selector label="Trạng thái" isLabelHidden variant="secondary" size="sm" value={status} onChange={(v) => { setStatus(v ?? ""); setTab("all"); }} options={[{ value: "", label: "Trạng thái" }, { value: "completed", label: "Hoàn tất" }, { value: "cancelled", label: "Đã huỷ" }, { value: "returned", label: "Đã trả hàng" }, { value: "returns", label: "Phiếu trả hàng" }]} />
      <Selector label="Kênh bán" isLabelHidden variant="secondary" size="sm" value={channel} onChange={(v) => setChannel(v ?? "")} options={[{ value: "", label: "Kênh" }, ...Object.entries(CHANNELS).map(([value, label]) => ({ value, label }))]} />
      <Selector label="Nguồn đơn" isLabelHidden variant="secondary" size="sm" value={source} onChange={(v) => setSource(v ?? "")} options={[{ value: "", label: "Nguồn" }, ...(sources ?? []).map((x) => ({ value: x.code, label: x.name }))]} />
      <Selector label="Người bán" isLabelHidden variant="secondary" size="sm" value={seller} onChange={(v) => setSeller(v ?? "")} options={[{ value: "", label: "Người bán" }, ...(sellers ?? []).map((u) => ({ value: String(u.id), label: u.name }))]} />
    </HStack>
  );
  const rows = list.rows;
  const selectable = (o: any) => o.kind === "sale";
  const toggle = (id: number) => setPicked((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stopPicking = () => { setPicking(false); setPicked(new Set()); };
  return (
    <MScreen testId="m-orders" title="Hoá đơn"
      right={<HStack gap={1} vAlign="center">
        <Button label={picking ? "Thoát chọn nhiều" : "Chọn nhiều"} size="sm" variant={picking ? "secondary" : "ghost"} onClick={() => (picking ? stopPicking() : setPicking(true))} />
        <IconButton label="Quét mã hoá đơn" icon={<Icon icon={ScanLine} />} variant="ghost" onClick={() => setScan(true)} />
      </HStack>}
      sub={<VStack gap={2}>
        <TextInput label="Tìm hoá đơn" isLabelHidden value={q} onChange={(v) => { setQ(v); setQuery({ q: v || undefined }); }} startIcon={<Icon icon={Search} />} placeholder="Mã hoá đơn, khách, SĐT, tên hàng…" />
        {chips}
        <TabList value={tab} onChange={(v) => { setTab(v); setQuery({ noPrice: v === "noprice" ? "1" : undefined }); }} size="sm">
          <Tab value="all" label="Tất cả" /><Tab value="no" label="Còn nợ" /><Tab value="quahan" label="Quá hạn" /><Tab value="noprice" label="Chờ giá 0đ" /><Tab value="huy" label="Đã huỷ" />
        </TabList>
      </VStack>}>
      <VStack gap={2}>
        <Popover placement="below" width={260} label="Thông tin hiển thị" content={
          <CheckboxList label="Thông tin hiển thị" density="compact" value={show} onChange={setShow}>
            <CheckboxListItem value="khach" label="Khách hàng" /><CheckboxListItem value="ban" label="Người bán" /><CheckboxListItem value="kenh" label="Nguồn đơn" /><CheckboxListItem value="tt" label="Thanh toán" />
          </CheckboxList>}>
          <Button label={sum ? `Tổng ${money(sum.saleTotal)} · ${sum.rowsTotal} phiếu` : "Tổng hoá đơn"} variant="ghost" size="sm" endContent={<Icon icon={ChevronDown} size="sm" />} data-testid="m-orders-total" />
        </Popover>
        <SegmentedControl label="Sắp xếp" size="sm" layout="fill" value={sort || "moi"} onChange={(v) => setSort(v === "cu" ? "asc" : "")}>
          <SegmentedControlItem value="moi" label="Mới nhất" /><SegmentedControlItem value="cu" label="Cũ nhất" />
        </SegmentedControl>
      </VStack>
      {list.error ? <Banner status="error" title="Không tải được danh sách đơn" endContent={<Button label="Tải lại" size="sm" onClick={list.reload} />} />
        : list.loading ? <VStack padding={3}><SkeletonRows rows={8} height={64} label="Đang tải hoá đơn" /></VStack>
        : !rows.length ? <EmptyState title="Không có hoá đơn nào khớp" description="Thử bỏ bớt bộ lọc hoặc đổi khoảng thời gian." />
        : (
          <VStack gap={0} data-testid="m-orders-list">
            {rows.map((o: any) => {
              const info = [
                // nguồn đơn (đứng đầu để không bị cắt): luôn hiện với đơn không bán tại quầy (website, Zalo…) để phân biệt trong danh sách chung
                show.includes("kenh") || (o.sourceCode && o.sourceCode !== "quay") ? (o.sourceName ?? CHANNELS[o.channel] ?? o.channel) : null,
                show.includes("khach") ? [o.customerName ?? "Khách lẻ", o.addressLabel].filter(Boolean).join(" · ") : null,
                show.includes("ban") ? o.sellerName : null,
                show.includes("tt") && o.methods?.length ? o.methods.map((m: string) => METHODS[m] ?? m).join(" + ") : null,
              ].filter(Boolean).join(" · ");
              return (
                <Item key={o.id} onClick={() => (picking ? selectable(o) && toggle(o.id) : open(o.id))}
                  startContent={picking ? <CheckboxInput label={`Chọn đơn ${o.code}`} isLabelHidden value={picked.has(o.id)} isDisabled={!selectable(o)} onChange={() => toggle(o.id)} /> : undefined}
                  label={<HStack gap={2} vAlign="center" wrap="wrap"><Text weight="semibold">{o.code}</Text><Badge label={statusLabel(o)} variant={statusVariant(o)} />{o.noPriceLines > 0 ? <Badge label="Chờ giá" variant="warning" /> : null}{o.overdue ? <Badge label="Quá hạn" variant="error" /> : null}</HStack>}
                  description={`${fmtDateTime(o.createdAt)}${info ? " · " + info : ""}`}
                  endContent={<VStack gap={0} align="end"><Text weight="semibold" hasTabularNumbers>{o.kind === "return" ? "-" : ""}{money(o.total)}</Text>{o.debtOutstanding > 0 ? <span data-testid="m-order-debt"><Text type="supporting" color="accent" hasTabularNumbers>nợ {money(o.debtOutstanding)}</Text></span> : null}</VStack>} />
              );
            })}
          </VStack>
        )}
      {list.hasMore && !list.loading ? <Button label={list.loadingMore ? "Đang tải…" : "Xem thêm"} isDisabled={list.loadingMore} onClick={list.loadMore} width="100%" /> : null}
      {picking ? (
        <VStack gap={2} role="region" aria-label="Chọn nhiều đơn" className="m-foot">
          <HStack hAlign="between" vAlign="center"><Text><b>{picked.size}</b> đơn đã chọn</Text><Button label="Bỏ chọn" size="sm" variant="ghost" isDisabled={!picked.size} onClick={() => setPicked(new Set())} /></HStack>
          <HStack gap={2} wrap="wrap">
            <Button label={`In hoá đơn A4 (${picked.size})`} variant="primary" isLoading={printing} isDisabled={!picked.size || printing} onClick={async () => { setPrinting(true); try { await openPdf("/orders/print", { orderIds: [...picked] }, "hoa-don.pdf"); } finally { setPrinting(false); } }} />
            {can("orders.edit") ? <Button label="Sửa người bán / ghi chú" isDisabled={!picked.size} onClick={() => setBulkOpen(true)} /> : null}
            {can("pos.void") ? <Button label="Huỷ hàng loạt" variant="destructive" isDisabled={!picked.size} onClick={() => setBulkVoid(true)} /> : null}
          </HStack>
        </VStack>
      ) : null}
      <BulkVoidDialog ids={[...picked]} isOpen={bulkVoid} setOpen={setBulkVoid} onDone={() => { list.reload(); stopPicking(); }} />
      {bulkOpen ? <MetaSheet ids={[...picked]} onClose={() => setBulkOpen(false)} onDone={() => { setBulkOpen(false); stopPicking(); list.reload(); }} /> : null}
      {can("pos.sell") && !picking ? <span className="m-fab"><IconButton label="Tạo hoá đơn mới" icon={<Icon icon={Plus} />} variant="primary" size="lg" elevation="med" onClick={() => navigate("/pos")} /></span> : null}
      <Sheet open={scan} onClose={() => setScan(false)} title="Quét mã hoá đơn"><Scanner onCode={(c) => { setQ(c); setQuery({ q: c }); setScan(false); }} /></Sheet>
    </MScreen>
  );
}
