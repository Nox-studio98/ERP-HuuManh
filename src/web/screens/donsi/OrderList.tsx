import { useEffect, useMemo, useState } from "react";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, useTableSortableState, useTableRowExpansion, TableSelectionToolbar } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Token } from "@astryxdesign/core/Token";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Popover } from "@astryxdesign/core/Popover";
import { Icon } from "@astryxdesign/core/Icon";
import { Settings2, Plus, ImageUp, FileSpreadsheet, MessageSquareText, Send, CalendarClock, Download, ListChecks, ClipboardList, Columns3, Merge, Printer } from "lucide-react";
import { get, items, post } from "../../api";
import { downloadCsv } from "../../csv";
import { fmtDay, todayVN } from "../../format";
import { navigate } from "../../router";
import { useAuth, useCan } from "../../store";
import { toast } from "../../components/toast";
import { openPdf } from "../../download";
import { usePagedList } from "../../components/list";
import { useAsync, useDebounced } from "../../components/ui";
import { HStack, VStack, Gate, Kpi, KpiRow, Nhom, StatusBadge, Tien, Trang, useNarrow, vnd, ORDER_TT } from "./kit";
import { ZaloSheet } from "./Zalo";
import { waitLabel } from "../b2b/kit";
import { SkeletonDetail } from "../../components/skeleton";
import { CustomerPicker } from "../../components/pickers";

type Row = Record<string, unknown> & { id: number };
const COT: [string, string][] = [["code", "Mã đơn"], ["customer", "Khách / Chi nhánh"], ["day", "Ngày giao"], ["window", "Khung giờ"], ["status", "Trạng thái"], ["total", "Tổng tiền"], ["paid", "Đã thu"], ["os", "Còn nợ"]];
const COT_MAC_DINH = COT.map((c) => c[0]).filter((k) => k !== "window");
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* bộ nhớ bị chặn */ } };
/** Cột đã chọn nhớ theo người dùng (và theo thiết bị): khoá có id người dùng. */
const docCot = (key: string): string[] => {
  try { const v = JSON.parse(lsGet(key) ?? "") as unknown; if (Array.isArray(v)) { const ok = v.filter((k): k is string => COT.some((c) => c[0] === k)); if (ok.length) return ok; } } catch { /* dùng mặc định */ }
  return COT_MAC_DINH;
};
const monthStart = () => todayVN().slice(0, 8) + "01";
const PERIODS: Record<string, () => { from?: string; to?: string }> = {
  month: () => ({ from: monthStart(), to: todayVN() }), week: () => ({ from: todayVN(-6), to: todayVN() }), today: () => ({ from: todayVN(), to: todayVN() }), all: () => ({}),
};

function Chi({ id }: { id: number }) {
  const [t, setT] = useState("tt");
  const d = useAsync(() => get(`/b2b/orders/${id}`), [id]);
  const h = useAsync(() => (t === "ls" ? get(`/b2b/orders/${id}/history`) : Promise.resolve(null)), [id, t]);
  const o: any = d.data;
  if (!o) return <SkeletonDetail title pairs={8} />;
  return (
    <VStack gap={3} padding={3}>
      <TabList value={t} onChange={setT} hasDivider>
        <Tab value="tt" label="Thông tin" /><Tab value="gh" label="Phiếu giao" /><Tab value="hd" label="Hoá đơn & thu tiền" /><Tab value="ls" label="Lịch sử" />
      </TabList>
      {t === "tt" && (
        <HStack gap={6} wrap="wrap" align="start">
          <MetadataList columns="single" label={{ position: "start", width: 128 }}>
            <MetadataListItem label="Khách">{o.customerName}</MetadataListItem>
            <MetadataListItem label="Chi nhánh giao">{o.addressLabel}{o.address ? ` · ${o.address}` : ""}</MetadataListItem>
            <MetadataListItem label="Ngày, khung giờ">{fmtDay(o.deliveryDate)}{o.deliveryWindow ? ` · ${o.deliveryWindow}` : ""}</MetadataListItem>
            <MetadataListItem label="Ghi chú">{o.note || "—"}</MetadataListItem>
          </MetadataList>
          <MetadataList columns="single" label={{ position: "start", width: 128 }}>
            <MetadataListItem label="Tiền hàng">{vnd(o.subtotal)}</MetadataListItem>
            <MetadataListItem label="Thuế GTGT">{vnd(o.vatAmount)}</MetadataListItem>
            <MetadataListItem label="Tổng cộng">{vnd(o.total)}</MetadataListItem>
            <MetadataListItem label="Số dòng hàng">{o.lines.length} dòng</MetadataListItem>
          </MetadataList>
        </HStack>
      )}
      {t === "gh" && (o.deliveries.length ? <VStack gap={1}>{o.deliveries.map((x: any) => <Text key={x.id}>{x.code} · {x.status}{x.receiverName ? ` · nhận: ${x.receiverName}` : ""}</Text>)}</VStack> : <Text type="supporting">Chưa có phiếu giao.</Text>)}
      {t === "hd" && (o.invoices.length ? <VStack gap={1}>{o.invoices.map((x: any) => <Text key={x.id}>{x.code} · {vnd(x.total)} · hạn {fmtDay(x.dueDate)}</Text>)}</VStack> : <Text type="supporting">Chưa lập hoá đơn (lập khi giao xong).</Text>)}
      {t === "ls" && (((h.data as any)?.items ?? []).length ? <VStack gap={1}>{(h.data as any).items.slice(0, 12).map((x: any) => <Text key={x.id} size="sm">{new Date(x.at).toLocaleString("vi-VN")} · {x.userName ?? "Hệ thống"} · {x.action}</Text>)}</VStack> : <Text type="supporting">Chưa có lịch sử.</Text>)}
      <HStack gap={2} wrap="wrap">
        <Button label="Mở đơn" variant="primary" size="sm" onClick={() => navigate(`/b2b-orders/${id}`)} />
        {(o.status === "draft" || o.status === "new" || o.status === "confirmed") && <Button label="Sửa đơn" size="sm" onClick={() => navigate(`/b2b-orders/${id}/sua`)} />}
        <Button label="Sao chép đơn" size="sm" onClick={() => navigate(`/b2b-orders/moi?copy=${id}`)} />
      </HStack>
    </VStack>
  );
}

export default function OrderList() {
  const can = useCan();
  const nho = useNarrow();
  // ?noPrice=1 (mục nhắc "Đơn sỉ chưa có giá" ở Tổng quan): đơn còn dòng giá 0, mọi thời gian
  const [np, setNp] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("noPrice") === "1");
  const [period, setPeriod] = useState(() => (np ? "all" : "month"));
  const [cust, setCust] = useState("");
  const [branch, setBranch] = useState("");
  const [sts, setSts] = useState<string[]>([]);
  const [pay, setPay] = useState("");
  const [win, setWin] = useState("");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300); // gõ xong 300 ms mới tải lại danh sách
  const [gom, setGom] = useState("phang");
  const auth = useAuth();
  const cotKey = `donsi_cols_${auth.user?.id ?? 0}`;
  const [cot, setCot] = useState<string[]>(() => docCot(cotKey));
  useEffect(() => { lsSet(cotKey, JSON.stringify(cot)); }, [cot, cotKey]);
  const [gopMo, setGopMo] = useState(false);
  const [gopBusy, setGopBusy] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mo, setMo] = useState<Set<string>>(new Set());
  const [zalo, setZalo] = useState<number | null>(null);
  const [ngay, setNgay] = useState(false);
  const [ngayMoi, setNgayMoi] = useState(todayVN(1));

  const cd = useAsync(() => (cust ? get(`/customers/${cust}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [cust]);
  const wins = useAsync(() => get("/b2b/delivery-windows", undefined, { silent: true }).then((r: any) => r.windows as string[]).catch(() => [] as string[]), []);
  const range = PERIODS[period]();
  const list = usePagedList<any>("/b2b/orders", { customerId: cust, addressId: branch, statuses: sts.join(","), payment: pay, deliveryWindow: win, q: dq, from: range.from, to: range.to, limit: 100, ...(np ? { noPrice: "1" } : {}) }, [cust, branch, sts.join(","), pay, win, dq, period, np]);
  const sum = list.extra?.summary;
  const rows: Row[] = useMemo(() => (list.rows as any[]).map((r: any) => ({ ...r, customer: r.customerName, day: r.deliveryDate, window: r.deliveryWindow ?? "", os: r.outstanding ?? 0 })), [list.rows]);
  const tongNo = rows.reduce((a, r: any) => a + (r.outstanding ?? 0), 0);
  const quaHan = rows.filter((r: any) => r.overdue).reduce((a, r: any) => a + (r.outstanding ?? 0), 0);

  const { selectionConfig, selectionState } = useTableSelectionState<Row>({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel } as any) as any;
  const selection = useTableSelection<Row>(selectionConfig);
  const { sortedData, sortConfig } = useTableSortableState<Row>({ data: rows, defaultSort: [{ sortKey: "id", direction: "descending" }] } as any);
  const sort = useTableSortable<Row>(sortConfig);
  const expansion = useTableRowExpansion<Row>({
    expandedKeys: mo, getRowKey: (r: Row) => String(r.id), getRowLabel: (r: Row) => String(r.code), hasRowClickExpansion: true, panelVariant: "muted",
    onToggle: (k: string) => setMo((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; }),
    renderExpanded: (r: Row) => <Chi id={r.id} />,
  } as any);

  const all: TableColumn<Row>[] = [
    { key: "code", header: "Mã đơn", sortable: true, width: pixel(140), renderCell: (r) => <Text weight="semibold">{String(r.code)}</Text> },
    { key: "customer", header: "Khách / Chi nhánh", sortable: true, width: proportional(2, { minWidth: 130 }), renderCell: (r) => <VStack gap={0}><Text maxLines={1}>{String(r.customerName)}</Text><Text type="supporting" size="xsm" maxLines={1}>{String(r.addressLabel ?? "")}</Text></VStack> },
    { key: "day", header: "Ngày giao", sortable: true, width: pixel(88), renderCell: (r) => <Text>{fmtDay(String(r.day))}</Text> },
    { key: "window", header: "Khung giờ", width: pixel(110) },
    { key: "status", header: "Trạng thái", width: pixel(150), renderCell: (r) => <VStack gap={0.5}><StatusBadge status={String(r.status)} />{r.awaitingStock && ["confirmed", "preparing"].includes(String(r.status)) ? <Badge variant="warning" label={waitLabel(r.shortLines as any)} /> : null}{Number(r.noPriceLines) > 0 ? <Badge variant="warning" label="Chưa có giá" /> : null}</VStack> },
    { key: "total", header: "Tổng tiền", align: "end", sortable: true, width: pixel(108), renderCell: (r) => <Tien v={vnd(Number(r.total))} /> },
    { key: "paid", header: "Đã thu", align: "end", width: pixel(96), renderCell: (r) => <Tien v={r.invoiceId ? vnd(Number(r.paid)) : "—"} /> },
    { key: "os", header: "Còn nợ", align: "end", sortable: true, width: pixel(128), renderCell: (r) => (
      <HStack gap={1} justify="end" align="center">{r.overdue ? <Badge variant="error" label="Quá hạn" /> : null}<Tien v={r.invoiceId ? (Number(r.outstanding) ? vnd(Number(r.outstanding)) : "—") : "—"} bold={!!Number(r.outstanding)} /></HStack>) },
  ];
  const columns = all.filter((c) => cot.includes(c.key));

  const chon = rows.filter((r) => sel.has(String(r.id)));
  const doiNgay = async () => {
    // đơn đã giao / huỷ không đổi được: bỏ ra trước, phần còn lại đổi trong MỘT request (server ghi một batch)
    const doiDuoc = chon.filter((r) => ["draft", "new", "confirmed", "preparing"].includes(String(r.status)));
    let n = 0;
    if (doiDuoc.length) { try { const r: any = await post("/b2b/orders/bulk-delivery-date", { orderIds: doiDuoc.map((x) => Number(x.id)), deliveryDate: ngayMoi }); n = r.updated?.length ?? 0; } catch { /* api đã hiện lỗi */ } }
    toast(`Đã đổi ngày giao ${n}/${chon.length} đơn`, n ? "ok" : "error"); setNgay(false); setSel(new Set()); list.reload?.();
  };
  /** Điều kiện gộp kiểm ngay ở máy (server kiểm lại): ≥2 đơn, cùng khách + chi nhánh + ngày giao + trạng thái chưa soạn. */
  const gopLoi = (() => {
    if (chon.length < 2) return "Chọn ít nhất 2 đơn để gộp";
    const f: any = chon[0];
    if (chon.some((r: any) => !["draft", "new", "confirmed"].includes(r.status))) return "Chỉ gộp đơn nháp, mới hoặc đã xác nhận (chưa soạn)";
    if (chon.some((r: any) => r.status !== f.status)) return "Các đơn phải cùng trạng thái";
    if (chon.some((r: any) => r.customerId !== f.customerId)) return "Các đơn phải cùng khách";
    if (chon.some((r: any) => r.addressId !== f.addressId)) return "Các đơn phải cùng chi nhánh giao";
    if (chon.some((r: any) => r.deliveryDate !== f.deliveryDate)) return "Các đơn phải cùng ngày giao";
    if (chon.some((r: any) => r.awaitingStock)) return "Có đơn đang chờ hàng về, xử lý phần thiếu trước";
    return "";
  })();
  const gop = async () => {
    setGopBusy(true);
    try {
      const m: any = await post("/b2b/orders/merge", { orderIds: chon.map((r) => Number(r.id)) });
      toast(`Đã gộp ${chon.length} đơn thành ${m.code}`, "ok"); setGopMo(false); setSel(new Set()); navigate(`/b2b-orders/${m.id}`);
    } catch { /* api đã hiện lỗi */ } finally { setGopBusy(false); }
  };
  const [dangIn, setDangIn] = useState(false);
  const inPhieu = async (withPrice: boolean) => {
    setDangIn(true);
    try {
      const r = await openPdf("/b2b/print/delivery-notes", { orderIds: chon.map((x) => Number(x.id)), withPrice }, "phieu-giao.pdf");
      if (r?.skipped) toast(`Đã in ${r.count} phiếu; bỏ qua ${r.skipped} đơn (đã huỷ hoặc không phải đơn sỉ)`, "info");
    } finally { setDangIn(false); }
  };
  const xuat = () => downloadCsv("don-si", ["Mã đơn", "Khách", "Chi nhánh", "Ngày giao", "Khung giờ", "Trạng thái", "Tổng tiền", "Đã thu", "Còn nợ"],
    (chon.length ? chon : rows).map((r: any) => [r.code, r.customerName, r.addressLabel, r.deliveryDate, r.deliveryWindow ?? "", ORDER_TT[r.status]?.label ?? r.status, r.total, r.paid ?? "", r.outstanding ?? ""]));

  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Thời gian"><Selector label="Thời gian" isLabelHidden value={period} onChange={setPeriod} options={[{ value: "month", label: "Tháng này" }, { value: "week", label: "7 ngày qua" }, { value: "today", label: "Hôm nay" }, { value: "all", label: "Tất cả" }]} /></Nhom>
      <Nhom tieuDe="Khách mẹ"><CustomerPicker label="Khách mẹ" isLabelHidden placeholder="Tất cả khách" value={cust} onChange={(v) => { setCust(v); setBranch(""); }} /></Nhom>
      {cust && (cd.data as any)?.addresses?.length ? <Nhom tieuDe="Chi nhánh giao"><Selector label="Chi nhánh giao" isLabelHidden value={branch} onChange={setBranch} options={[{ value: "", label: "Mọi chi nhánh" }, ...(cd.data as any).addresses.map((a: any) => ({ value: String(a.id), label: a.label }))]} /></Nhom> : null}
      <Nhom tieuDe="Trạng thái">
        <CheckboxList label="Trạng thái" isLabelHidden value={sts} onChange={setSts}>
          {["draft", "new", "confirmed", "preparing", "shipping", "completed", "delivery_failed", "cancelled"].map((k) => <CheckboxListItem key={k} value={k} label={ORDER_TT[k].label} />)}
        </CheckboxList>
      </Nhom>
      <Nhom tieuDe="Thanh toán">
        <Selector label="Thanh toán" isLabelHidden value={pay} onChange={setPay} options={[{ value: "", label: "Tất cả" }, { value: "unpaid", label: "Còn nợ" }, { value: "overdue", label: "Quá hạn" }, { value: "paid", label: "Đã thu đủ" }]} />
      </Nhom>
      {wins.data?.length ? <Nhom tieuDe="Khung giờ giao"><Selector label="Khung giờ" isLabelHidden value={win} onChange={setWin} options={[{ value: "", label: "Mọi khung giờ" }, ...wins.data.map((w) => ({ value: w, label: w }))]} /></Nhom> : null}
    </VStack>
  );

  const taoDon = () => navigate("/pos?mode=si" + (cust ? `&customerId=${cust}` : ""));
  const actions = (
    <HStack gap={2} wrap="wrap">
      {!nho && (
        <Popover placement="below" alignment="end" width={240} label="Chọn cột hiển thị" content={
          <VStack gap={2}>
            <Text weight="semibold">Cột hiển thị</Text>
            <CheckboxList label="Cột" isLabelHidden value={cot} onChange={setCot} density="compact">
              {COT.map(([k, t]) => <CheckboxListItem key={k} value={k} label={t} />)}
            </CheckboxList>
            <HStack justify="between" align="center"><Text type="supporting" size="xsm">Nhớ theo tài khoản này.</Text><Button label="Mặc định" variant="ghost" size="sm" onClick={() => setCot(COT_MAC_DINH)} /></HStack>
          </VStack>}>
          <Button label="Cột" icon={<Icon icon={Columns3} />} />
        </Popover>
      )}
      {can("b2b.write") && <DropdownMenu button={{ label: "Nhập hàng loạt", icon: <ImageUp size={16} /> }} items={[
        { label: "Từ ảnh bảng đặt hàng (AI đọc)", icon: <ImageUp size={16} />, onClick: () => navigate("/b2b-orders/bulk?src=image") },
        { label: "Từ tin nhắn Zalo", icon: <MessageSquareText size={16} />, onClick: () => navigate("/b2b-orders/bulk?src=chat") },
        { label: "Từ file Excel / bảng dán", icon: <FileSpreadsheet size={16} />, onClick: () => navigate("/b2b-orders/bulk?src=sheet") }]} />}
      {can("b2b.write") && <Button label="Tạo đơn" variant="primary" icon={<Plus size={16} />} onClick={taoDon} />}
    </HStack>
  );

  const nhomKhach = useMemo(() => {
    const m = new Map<string, { ten: string; tong: number; no: number; n: number }>();
    for (const r of rows as any[]) { const g = m.get(r.customerName) ?? { ten: r.customerName, tong: 0, no: 0, n: 0 }; g.tong += r.status === "cancelled" ? 0 : r.total; g.no += r.outstanding ?? 0; g.n++; m.set(r.customerName, g); }
    return [...m.values()].sort((a, b) => b.no - a.no);
  }, [rows]);

  return (
    <Trang title="Đơn bán sỉ" hint="Mỗi chi nhánh một đơn riêng; công nợ và hạn mức tính chung cho công ty mẹ." actions={actions} loc={loc}>
      <Gate loading={list.loading} error={list.error} onRetry={list.reload} empty={!rows.length} emptyTitle="Chưa có đơn sỉ khớp bộ lọc" emptyHint="Tạo đơn đầu tiên hoặc nhập hàng loạt từ ảnh, tin nhắn Zalo, Excel." emptyAction={can("b2b.write") ? <Button label="Tạo đơn" variant="primary" onClick={taoDon} /> : undefined}>
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" align="center">
            <VStack width="100%" maxWidth={720}><TextInput label="Tìm đơn" isLabelHidden hasClear startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Tìm mã đơn, mã/tên hàng, mã/tên khách, mã chi nhánh, số hoá đơn, ghi chú" /></VStack>
          </HStack>
          {(cust || branch || sts.length || pay || win || np) && (
            <HStack gap={1} wrap="wrap" align="center">
              <Text type="supporting" size="xsm">Đang lọc:</Text>
              {cust && <Token label={(cd.data as any)?.name ?? "Khách"} size="sm" onRemove={() => { setCust(""); setBranch(""); }} />}
              {branch && <Token label="Một chi nhánh" size="sm" onRemove={() => setBranch("")} />}
              {sts.length > 0 && <Token label={sts.map((s) => ORDER_TT[s]?.label).join(", ")} size="sm" onRemove={() => setSts([])} />}
              {pay && <Token label={{ unpaid: "Còn nợ", overdue: "Quá hạn", paid: "Đã thu" }[pay] ?? pay} size="sm" onRemove={() => setPay("")} />}
              {win && <Token label={win} size="sm" onRemove={() => setWin("")} />}
              {np && <Token label="Chưa có giá (phiếu 0 đồng)" size="sm" onRemove={() => setNp(false)} />}
            </HStack>
          )}
          <KpiRow min={nho ? 150 : 200}>
            <Kpi nhan="Số đơn" gia={String(sum?.count ?? rows.length)} />
            <Kpi nhan="Giá trị đơn" gia={vnd(sum?.total ?? 0)} />
            <Kpi nhan="Còn phải thu từ các đơn này" gia={vnd(tongNo)} ghi="theo hoá đơn đã lập" />
            <Kpi nhan="Quá hạn" gia={vnd(quaHan)} />
          </KpiRow>
          <SegmentedControl label="Cách xem" value={gom} onChange={setGom} size="sm">
            <SegmentedControlItem value="phang" label="Từng đơn" /><SegmentedControlItem value="khach" label="Gom theo khách mẹ" />
          </SegmentedControl>
          {gom === "khach" && <KpiRow min={260}>{nhomKhach.slice(0, 6).map((g) => <Kpi key={g.ten} nhan={g.ten} gia={`Còn nợ ${vnd(g.no)}`} ghi={`${g.n} đơn · ${vnd(g.tong)}`} />)}</KpiRow>}
          {nho ? (
            <VStack gap={2}>
              {rows.map((r: any) => (
                <Card key={r.id} padding={3} onClick={() => navigate(`/b2b-orders/${r.id}`)}>
                  <VStack gap={2}>
                    <HStack justify="between" align="center"><Text weight="semibold">{r.code}</Text><HStack gap={1} align="center" wrap="wrap">{r.awaitingStock && ["confirmed", "preparing"].includes(String(r.status)) ? <Badge variant="warning" label={waitLabel(r.shortLines as any)} /> : null}{r.noPriceLines > 0 ? <Badge variant="warning" label="Chưa có giá" /> : null}<StatusBadge status={r.status} /></HStack></HStack>
                    <Text maxLines={1}>{r.customerName}</Text>
                    <Text type="supporting" size="xsm">{r.addressLabel} · {fmtDay(r.deliveryDate)}{r.deliveryWindow ? ` · ${r.deliveryWindow}` : ""}</Text>
                    <HStack justify="between" align="end">
                      <VStack gap={0}><Text type="supporting" size="xsm">Tổng tiền</Text><Text hasTabularNumbers weight="semibold">{vnd(r.total)}</Text></VStack>
                      <VStack gap={0} align="end"><Text type="supporting" size="xsm">Còn nợ</Text>{r.overdue ? <Badge variant="error" label={`Quá hạn · ${vnd(r.outstanding)}`} /> : <Text hasTabularNumbers>{r.outstanding ? vnd(r.outstanding) : "—"}</Text>}</VStack>
                    </HStack>
                  </VStack>
                </Card>
              ))}
            </VStack>
          ) : (
            <VStack gap={2}>
              <TableSelectionToolbar selection={selectionState} label="Thao tác hàng loạt" renderSelectionLabel={(n: number) => `Đã chọn ${n} đơn`} clearLabel="Bỏ chọn"
                startContent={<HStack gap={1} wrap="wrap">
                  <Button label="Soạn hàng" size="sm" icon={<ListChecks size={16} />} onClick={() => navigate("/deliveries")} />
                  <Button label="Phiếu soạn gộp" size="sm" icon={<ClipboardList size={16} />} onClick={() => navigate(`/deliveries?tab=gop&date=${(chon[0] as any)?.deliveryDate ?? todayVN(1)}`)} />
                  <Button label={`In phiếu giao (${chon.length})`} size="sm" icon={<Printer size={16} />} isDisabled={dangIn || !chon.length} onClick={() => inPhieu(false)} />
                  {can("prices.view_sell") && <Button label="In có giá" size="sm" isDisabled={dangIn || !chon.length} onClick={() => inPhieu(true)} />}
                  <Button label="Gửi Zalo" size="sm" icon={<Send size={16} />} onClick={() => chon[0] && setZalo(chon[0].id)} />
                  {can("b2b.write") && <Button label="Gộp đơn" size="sm" icon={<Merge size={16} />} isDisabled={chon.length < 2} onClick={() => setGopMo(true)} />}
                  <Button label="Đổi ngày giao" size="sm" icon={<CalendarClock size={16} />} onClick={() => setNgay(true)} />
                  <Button label="Xuất file" size="sm" icon={<Download size={16} />} onClick={xuat} />
                </HStack>} />
              <Table<Row> data={sortedData} columns={columns} idKey="id" density="compact" hasHover textOverflow="truncate" plugins={{ selection, sort, expansion } as any} emptyState={<Text>Không có đơn khớp bộ lọc.</Text>} />
            </VStack>
          )}
        </VStack>
      </Gate>
      {zalo != null && <ZaloSheet orderId={zalo} onClose={() => setZalo(null)} />}
      <Dialog isOpen={gopMo} onOpenChange={setGopMo} width={460}>
        <VStack gap={3}>
          <Text weight="semibold">Gộp {chon.length} đơn thành một</Text>
          {gopLoi ? <Text type="supporting">{gopLoi}.</Text> : (
            <VStack gap={2}>
              <Text>{(chon[0] as any)?.customerName} · {(chon[0] as any)?.addressLabel} · giao {fmtDay(String((chon[0] as any)?.deliveryDate))}</Text>
              <Text type="supporting" size="sm">Dòng cùng hàng, cùng giá được cộng số lượng; khác giá giữ dòng riêng. Giữ tồn chuyển sang đơn gộp; các đơn nguồn chuyển sang Đã huỷ kèm liên kết tới đơn gộp.</Text>
              <Text weight="semibold">Tổng {vnd(chon.reduce((a, r: any) => a + (r.total ?? 0), 0))} ({chon.map((r) => String(r.code)).join(", ")})</Text>
            </VStack>
          )}
          <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={() => setGopMo(false)} /><Button label="Gộp đơn" variant="primary" isDisabled={!!gopLoi} isLoading={gopBusy} onClick={gop} /></HStack>
        </VStack>
      </Dialog>
      <Dialog isOpen={ngay} onOpenChange={setNgay} width={420}>
        <VStack gap={3}>
          <Text weight="semibold">Đổi ngày giao {chon.length} đơn</Text>
          <DateInput label="Ngày giao mới" value={ngayMoi as any} onChange={(v: any) => v && setNgayMoi(v)} />
          <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={() => setNgay(false)} /><Button label="Đổi ngày" variant="primary" onClick={doiNgay} /></HStack>
        </VStack>
      </Dialog>
    </Trang>
  );
}
