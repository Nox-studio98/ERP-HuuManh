// Chi tiết khách sỉ = công ty mẹ + chi nhánh giao: trang /khach-hang/:id và bản tóm tắt trong khung phải của danh sách.
import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";

import { ArrowLeft, FileText, ShoppingCart, HandCoins, QrCode, BellRing, Pencil, Plus, Download, Scale, Ban, RotateCcw, Link2, Settings2, Maximize2 } from "lucide-react";
import { get, put, items } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { Kpi, KpiRow, PageTitle, StatusBadge, ErrorBanner, LoadingRows, useCompact, useLoad, vnd, ymd } from "./kit";
import { getCustomer } from "./data";
import { PhanTich } from "./analysis";
import { ThuTienDialog, DieuChinhDialog, QrDialog, SuaKhachDialog, HanMucDialog, LyDoDialog } from "./dialogs";
import { ChiNhanhDialog, LienHeDialog, GiaRiengDialog } from "./si-dialogs";
import { downloadFile } from "../../download";

type Row = Record<string, any>;
/** Công nợ theo chi nhánh (API nhóm đơn sỉ). 404 = máy chủ chưa có API → ẩn khối, không báo lỗi. */
function useByBranch(id: number, enabled: boolean) {
  return useLoad(async () => {
    if (!enabled) return null;
    try { return await get<any>(`/debts/customers/${id}/by-branch`, undefined, { silent: true }); } catch (e: any) { if (e?.status === 404) return null; throw e; }
  }, [id, enabled]);
}

function CongNo({ c, branch, onThu, onAdj, onQr, reload }: { c: any; branch: any; onThu: (ids?: number[]) => void; onAdj: () => void; onQr: (ids?: number[]) => void; reload: () => void }) {
  const compact = useCompact();
  const can = useCan();
  const [mode, setMode] = useState(branch ? "branch" : "invoice");
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (branch && !touched) setMode("branch"); }, [!!branch]); // eslint-disable-line
  const [sel, setSel] = useState<Set<number>>(new Set());
  const invs = useLoad(async () => items<any>(await get("/invoices", { customerId: c.id, status: "open", limit: 200 })).filter((x) => x.outstanding > 0), [c.id, c.debt?.balance]);
  const ledger = useLoad(async () => (mode === "ledger" ? await get<any>(`/debts/statements/customer/${c.id}`) : null), [c.id, mode]);
  const list: any[] = invs.data ?? [];
  const { selectionConfig } = useTableSelectionState<any>({ data: list, idKey: "id", selectedKeys: sel as Set<any>, setSelectedKeys: setSel as any });
  const selection = useTableSelection<any>({ ...selectionConfig, getRowLabel: (i: any) => i.code });
  const picked = list.filter((i) => [...sel].map(Number).includes(i.id));
  const pickedSum = picked.reduce((s, i) => s + i.outstanding, 0);
  const d = c.debt;
  if (d.balance <= 0 && list.length === 0 && !invs.loading)
    return <EmptyState isCompact title="Khách chưa có nợ" description="Công ty mẹ không còn hoá đơn mở. Khi bán nợ, công nợ hiện ở đây." actions={can("b2b.write") ? <Button label="Tạo đơn sỉ" variant="primary" icon={<Icon icon={ShoppingCart} />} onClick={() => navigate(`/b2b-orders/moi?customerId=${c.id}`)} /> : undefined} />;
  const brRows = branch ? [
    ...branch.branches.map((b: any) => ({ key: String(b.addressId), code: b.code, label: b.label, invoices: b.invoices, outstanding: b.outstanding, overdue: b.overdue, total: false })),
    ...(branch.unassigned && (branch.unassigned.outstanding || branch.unassigned.invoices) ? [{ key: "un", code: "Chưa gán chi nhánh", label: "Đơn cũ chưa có địa chỉ giao", invoices: branch.unassigned.invoices, outstanding: branch.unassigned.outstanding, overdue: branch.unassigned.overdue, total: false }] : []),
    { key: "tot", code: "Tổng công ty mẹ", label: `Hạn mức chung ${vnd(branch.creditLimit)}`, invoices: branch.branches.reduce((s: number, b: any) => s + b.invoices, 0) + (branch.unassigned?.invoices ?? 0), outstanding: branch.total, overdue: (branch.branches.reduce((s: number, b: any) => s + b.overdue, 0)) + (branch.unassigned?.overdue ?? 0), total: true },
  ] : [];
  const brCols: TableColumn<Row>[] = [
    { key: "code", header: "Chi nhánh giao", renderCell: (b: Row) => <VStack gap={0}><Text weight={b.total ? "bold" : "medium"}>{b.code}</Text><Text type="supporting">{b.label}</Text></VStack> },
    ...(compact ? [] : [{ key: "invoices", header: "Hoá đơn nợ", align: "end" } as TableColumn<Row>]),
    { key: "outstanding", header: "Dư nợ", align: "end", renderCell: (b: Row) => <Text hasTabularNumbers weight={b.total ? "bold" : "normal"}>{vnd(b.outstanding)}</Text> },
    { key: "overdue", header: "Quá hạn", align: "end", renderCell: (b: Row) => b.overdue ? <Badge variant="error" label={vnd(b.overdue)} /> : <Text hasTabularNumbers color="secondary">0 ₫</Text> },
  ];
  const invCols: TableColumn<any>[] = compact ? [
    { key: "code", header: "Hoá đơn", renderCell: (i: any) => <VStack gap={0}><Text weight="medium">{i.code}</Text><Text type="supporting">hạn {ymd(i.dueDate).slice(0, 5)}</Text></VStack> },
    { key: "outstanding", header: "Còn nợ", align: "end", width: pixel(118), renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={vnd(i.outstanding)} /> : <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
  ] : [
    { key: "code", header: "Hoá đơn", renderCell: (i: any) => <Text weight="medium">{i.code}</Text> },
    { key: "issueDate", header: "Ngày", renderCell: (i: any) => <Text>{ymd(i.issueDate)}</Text> },
    { key: "dueDate", header: "Hạn thanh toán", renderCell: (i: any) => <Text>{ymd(i.dueDate)}</Text> },
    { key: "outstanding", header: "Còn nợ", align: "end", renderCell: (i: any) => <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
    { key: "late", header: "Quá hạn", renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={`${i.overdueDays} ngày`} /> : <Text color="secondary">Trong hạn</Text> },
  ];
  const lines: any[] = ledger.data?.lines ?? [];
  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
        <SegmentedControl label="Cách xem công nợ" value={mode} onChange={(v) => { setTouched(true); setMode(v); }} size="sm">
          {branch ? <SegmentedControlItem value="branch" label="Theo chi nhánh" /> : null}
          <SegmentedControlItem value="invoice" label="Theo hoá đơn" />
          <SegmentedControlItem value="ledger" label="Sổ nợ" />
        </SegmentedControl>
        <HStack gap={2} wrap="wrap">
          {can("debt.write") ? <Button label="Thu tiền" variant="primary" size="sm" icon={<Icon icon={HandCoins} />} onClick={() => onThu()} /> : null}
          {can("debt.write") ? <Button label="Điều chỉnh" size="sm" icon={<Icon icon={Scale} />} onClick={onAdj} /> : null}
          {can("debt.write") ? <Button label="Tạo QR" size="sm" icon={<Icon icon={QrCode} />} onClick={() => onQr()} /> : null}
          {can("debt.write") ? <Button label="Nhắc nợ" size="sm" icon={<Icon icon={BellRing} />} onClick={() => navigate("/debts")} /> : null}
          <Button label="Xem sao kê" size="sm" variant="ghost" icon={<Icon icon={FileText} />} onClick={() => downloadFile(`/debts/statements/customer/${c.id}`, { format: "csv" }, `sao-ke-${c.code}.csv`)} />
        </HStack>
      </HStack>
      {mode === "branch" && branch ? (
        <VStack gap={2}>
          <Table<Row> data={brRows} columns={brCols} idKey="key" density="compact" />
          <Text type="supporting">Công nợ và hạn mức tính ở công ty mẹ; bảng này chỉ chia nợ theo địa chỉ giao của từng hoá đơn.</Text>
        </VStack>
      ) : null}
      {mode === "invoice" ? (
        invs.loading ? <LoadingRows rows={3} /> : (
          <VStack gap={2}>
            <Table<any> data={list} columns={invCols} idKey="id" density="compact" plugins={{ selection }} hasHover />
            <HStack gap={3} justify="between" vAlign="center" wrap="wrap">
              <Text>{picked.length ? `Đã chọn ${picked.length} hoá đơn: ${vnd(pickedSum)}` : "Chọn hoá đơn để gạch nợ tay; không chọn thì gạch hoá đơn cũ trước."}</Text>
              <HStack gap={2}>
                {can("debt.write") && picked.length ? <Button label="Tạo QR các hoá đơn chọn" size="sm" icon={<Icon icon={QrCode} />} onClick={() => onQr(picked.map((p) => p.id))} /> : null}
                {can("debt.write") ? <Button label={picked.length ? `Thu ${vnd(pickedSum)}` : "Thu tiền"} variant="primary" size="sm" onClick={() => onThu(picked.map((p) => p.id))} /> : null}
              </HStack>
            </HStack>
          </VStack>
        )
      ) : null}
      {mode === "ledger" ? (
        ledger.loading ? <LoadingRows rows={3} /> : lines.length === 0 ? <EmptyState isCompact title="Chưa có phát sinh" /> : (
          <Table<any> data={[...lines].reverse().slice(0, 100).map((l, i) => ({ ...l, key: i }))} idKey="key" density="compact" columns={compact ? [
            { key: "docCode", header: "Chứng từ", renderCell: (l: any) => <VStack gap={0}><Text>{l.docCode}</Text><Text type="supporting">{ymd(l.date)}</Text></VStack> },
            { key: "chg", header: "Biến động", align: "end", width: pixel(108), renderCell: (l: any) => <Text hasTabularNumbers>{l.debit ? `+${vnd(l.debit)}` : `-${vnd(l.credit)}`}</Text> },
            { key: "balance", header: "Dư", align: "end", width: pixel(108), renderCell: (l: any) => <Text hasTabularNumbers weight="semibold">{vnd(l.balance)}</Text> },
          ] : [
            { key: "date", header: "Ngày", renderCell: (l: any) => <Text>{ymd(l.date)}</Text> }, { key: "docCode", header: "Chứng từ" },
            { key: "debit", header: "Tăng", align: "end", renderCell: (l: any) => <Text hasTabularNumbers>{l.debit ? vnd(l.debit) : "—"}</Text> },
            { key: "credit", header: "Giảm", align: "end", renderCell: (l: any) => <Text hasTabularNumbers>{l.credit ? vnd(l.credit) : "—"}</Text> },
            { key: "balance", header: "Dư sau dòng", align: "end", renderCell: (l: any) => <Text hasTabularNumbers weight="semibold">{vnd(l.balance)}</Text> },
          ]} />
        )
      ) : null}
    </VStack>
  );
}

export function SiDetail({ id, initialTab = "info" }: { id: number; initialTab?: string }) {
  const compact = useCompact();
  const can = useCan();
  const r = useLoad(() => getCustomer(id), [id]);
  const c = r.data;
  const canDebt = !!c?.debt;
  const br = useByBranch(id, canDebt);
  const [tab, setTab] = useState(initialTab);
  const [dlg, setDlg] = useState<string | null>(null);
  const [preset, setPreset] = useState<number[] | undefined>();
  const [editA, setEditA] = useState<any>(null);
  const [editC, setEditC] = useState<any>(null);
  const hist = useLoad(async () => (tab === "history" ? await get<any>(`/customers/${id}/history`) : null), [id, tab]);
  const prices = useLoad(async () => (tab === "prices" && c?.priceListId ? items<any>(await get("/prices", { priceListId: c.priceListId }, { silent: true })) : []), [id, tab, c?.priceListId]);
  
  if (r.err) return <VStack><ErrorBanner err={r.err} onRetry={r.reload} title="Không tải được hồ sơ khách sỉ" /></VStack>;
  if (!c) return <LoadingRows rows={5} label="Đang tải hồ sơ" />;
  const d = c.debt;
  const used = d?.balance ?? 0;
  const limit = c.creditLimit ?? 0;
  const branches: any[] = (c.addresses ?? []);
  const reload = () => { r.reload(); br.reload(); };
  const open = (k: string, ids?: number[]) => { setPreset(ids); setDlg(k); };
  const brInfo = (br.data?.branches ?? []) as { addressId: number; code: string; label: string }[];
  const histOrders = (hist.data?.orders ?? []).filter(Boolean);
  const brCols: TableColumn<any>[] = compact ? [
    { key: "code", header: "Chi nhánh giao", renderCell: (b: any) => <VStack gap={0}><Text weight="medium">{b.code}{!b.active ? " (ngừng)" : ""}</Text><Text>{b.label}</Text><Text type="supporting">{c.contacts?.find((x: any) => x.id === b.receiverContactId)?.name ?? "—"}</Text></VStack> },
    { key: "act", header: "", align: "end", width: pixel(64), renderCell: (b: any) => can("b2b.write") ? <IconButton label="Sửa chi nhánh" tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" onClick={() => setEditA(b)} /> : null },
  ] : [
    { key: "code", header: "Mã chi nhánh", renderCell: (b: any) => <HStack gap={2}><Text weight="medium">{b.code ?? "—"}</Text>{b.isDefault ? <Badge label="Mặc định" variant="info" /> : null}{!b.active ? <Badge label="Ngừng" variant="warning" /> : null}</HStack> },
    { key: "label", header: "Tên / người nhận", renderCell: (b: any) => { const ct = c.contacts?.find((x: any) => x.id === b.receiverContactId); return <VStack gap={0}><Text>{b.label}</Text><Text type="supporting">{ct ? `${ct.name}${ct.phone ? ` · ${ct.phone}` : ""}` : "Chưa có người nhận"}</Text></VStack>; } },
    { key: "address", header: "Địa chỉ giao" },
    { key: "act", header: "", align: "end", renderCell: (b: any) => can("b2b.write") ? <Button label="Sửa" size="sm" variant="ghost" icon={<Icon icon={Pencil} />} onClick={() => setEditA(b)} /> : null },
  ];
  const ordCols: TableColumn<any>[] = compact ? [
    { key: "code", header: "Đơn", renderCell: (o: any) => <VStack gap={0}><Text weight="medium">{o.code}</Text><Text type="supporting">{ymd(o.createdAt)}{o.deliveryDate ? ` · giao ${ymd(o.deliveryDate)}` : ""}</Text></VStack> },
    { key: "total", header: "Tổng", align: "end", width: pixel(112), renderCell: (o: any) => <VStack gap={0} hAlign="end"><Text hasTabularNumbers>{vnd(o.total)}</Text><Badge label={o.status === "completed" ? "Hoàn tất" : o.status} variant={o.status === "completed" ? "success" : "warning"} /></VStack> },
  ] : [
    { key: "code", header: "Mã đơn", renderCell: (o: any) => <Text weight="medium">{o.code}</Text> },
    { key: "createdAt", header: "Ngày", renderCell: (o: any) => <Text>{ymd(o.createdAt)}</Text> },
    { key: "deliveryDate", header: "Giao", renderCell: (o: any) => <Text>{ymd(o.deliveryDate)}</Text> },
    { key: "total", header: "Tổng (gồm GTGT)", align: "end", renderCell: (o: any) => <Text hasTabularNumbers>{vnd(o.total)}</Text> },
    { key: "status", header: "Trạng thái", renderCell: (o: any) => <Badge label={o.status === "completed" ? "Hoàn tất" : o.status} variant={o.status === "completed" ? "success" : "warning"} /> },
  ];
  return (
    <VStack gap={4}>
      <PageTitle
        back={<Link href="/khach-hang" onClick={(e) => { e.preventDefault(); navigate("/khach-hang?type=b2b"); }}><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Tất cả khách</Text></HStack></Link>}
        title={c.name}
        sub={`${c.code}${c.taxCode ? ` · MST ${c.taxCode}` : ""}`}
        actions={<>
          {can("b2b.write") ? <Button label="Tạo báo giá" size="sm" icon={<Icon icon={FileText} />} onClick={() => navigate(`/quotes?new=${id}`)} /> : null}
          {can("b2b.write") ? <Button label="Tạo đơn" size="sm" icon={<Icon icon={ShoppingCart} />} onClick={() => navigate(`/b2b-orders/moi?customerId=${id}`)} /> : null}
          {canDebt && can("debt.write") ? <Button label="Thu tiền" size="sm" variant="primary" icon={<Icon icon={HandCoins} />} isDisabled={used <= 0} onClick={() => open("thu")} /> : null}
          {can("b2b.write") ? <Button label="Sửa" size="sm" icon={<Icon icon={Pencil} />} onClick={() => open("sua")} /> : null}
          {can("b2b.write") ? <Button label={c.active ? "Ngừng" : "Kích hoạt"} size="sm" variant="ghost" icon={<Icon icon={c.active ? Ban : RotateCcw} />} onClick={() => open("active")} /> : null}
        </>}
      />
      <HStack gap={2} wrap="wrap" vAlign="center">
        {c.groupName ? <Badge label={c.groupName} variant="purple" /> : null}
        <StatusBadge c={c} />
        {c.ownerName ? <Badge label={`Phụ trách: ${c.ownerName}`} variant="neutral" /> : null}
        {c.linkedRetail ? <Badge label={`Cũng là khách lẻ ${c.linkedRetail.code}`} variant="teal" /> : null}
      </HStack>
      {canDebt ? (
        <VStack gap={3}>
          <KpiRow>
            <Kpi label="Công nợ công ty mẹ" value={vnd(used)} sub={branches.length > 1 ? `Gồm ${branches.length} chi nhánh` : undefined} tone={used > 0 ? "warning" : undefined} />
            <Kpi label="Quá hạn" value={vnd(d.overdueAmount)} sub={d.overdueAmount ? `Cũ nhất ${d.oldestOverdueDays} ngày` : "Không có"} tone={d.overdueAmount ? "error" : undefined} />
            {compact ? null : <Kpi label="Hạn mức chung" value={vnd(limit)} sub={`Kỳ hạn ${c.paymentTermsDays} ngày`} />}
            {compact ? null : <Kpi label="Còn được nợ" value={vnd(Math.max(0, d.available))} sub={limit ? `Đã dùng ${Math.round((used / limit) * 100)}%` : "Chưa đặt hạn mức"} tone={d.available < 0 ? "error" : undefined} />}
            {compact ? null : <Kpi label="Tổng bán" value={vnd(c.spend ?? 0)} sub={`${c.ordersCount ?? 0} đơn, đã trừ trả`} />}
          </KpiRow>
          {limit > 0 ? <ProgressBar label={compact ? `Hạn mức chung ${vnd(limit)}, còn ${vnd(Math.max(0, limit - used))}` : "Hạn mức đã dùng"} value={Math.min(used, limit)} max={limit} variant={used / limit > 0.8 ? "warning" : "accent"} /> : null}
        </VStack>
      ) : (
        <Banner status="info" title="Bạn chưa có quyền xem công nợ" description="Các thẻ nợ, hạn mức và tab Công nợ được ẩn. Liên hệ chủ cửa hàng để cấp quyền." collapsible={false} />
      )}
      <TabList value={tab} onChange={setTab} hasDivider size="sm">
        <Tab value="info" label="Thông tin" />
        <Tab value="history" label="Lịch sử mua" />
        {canDebt ? <Tab value="debt" label="Công nợ" /> : null}
        <Tab value="branches" label="Chi nhánh giao" endContent={<Badge label={String(branches.filter((b: any) => b.active).length)} />} />
        <Tab value="prices" label="Giá riêng" />
        <Tab value="analysis" label="Phân tích" />
      </TabList>
      {tab === "info" ? (
        <Grid columns={{ minWidth: 340, max: 2 }} gap={6}>
          <VStack gap={3}>
            <HStack justify="between" vAlign="center"><Heading level={3}>Công ty mẹ</Heading>{canDebt && can("b2b.approve") ? <Button label="Hạn mức" size="sm" variant="ghost" icon={<Icon icon={Settings2} />} onClick={() => open("limit")} /> : null}</HStack>
            <MetadataList columns={1} label={{ width: 150 }}>
              <MetadataListItem label="Tên công ty">{c.name}</MetadataListItem>
              <MetadataListItem label="Mã số thuế">{c.taxCode ?? "—"}</MetadataListItem>
              <MetadataListItem label="Địa chỉ xuất hoá đơn">{c.billingAddress ?? "—"}</MetadataListItem>
              <MetadataListItem label="Số điện thoại">{c.phone ?? "—"}</MetadataListItem>
              <MetadataListItem label="Email">{c.email ?? "—"}</MetadataListItem>
              <MetadataListItem label="Nhóm giá">{c.groupName ?? "—"}</MetadataListItem>
              <MetadataListItem label="Người phụ trách">{c.ownerName ?? "—"}</MetadataListItem>
              <MetadataListItem label="Ngôn xưng">{c.honorific ?? "Quý khách"}</MetadataListItem>
              {canDebt ? <MetadataListItem label="Hạn mức / kỳ hạn">{`${vnd(limit)} · ${c.paymentTermsDays} ngày`}</MetadataListItem> : null}
              {c.note ? <MetadataListItem label="Ghi chú">{c.note}</MetadataListItem> : null}
            </MetadataList>
          </VStack>
          <VStack gap={3}>
            <HStack justify="between" vAlign="center"><Heading level={3}>Liên hệ</Heading>{can("b2b.write") ? <Button label="Thêm" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditC({})} /> : null}</HStack>
            <Table density="compact" idKey="id" data={c.contacts ?? []} columns={[
              { key: "name", header: "Họ tên", renderCell: (x: any) => <Text weight="medium">{x.name}{!x.active ? " (ngừng)" : ""}</Text> },
              { key: "role", header: "Vai trò", renderCell: (x: any) => <Text>{[x.role, x.isReceiver && x.role !== "Nhận hàng" ? "Nhận hàng" : null].filter(Boolean).join(" · ") || "—"}</Text> },
              { key: "phone", header: "SĐT", renderCell: (x: any) => <Text>{x.phone ?? "—"}</Text> },
              { key: "act", header: "", align: "end", renderCell: (x: any) => can("b2b.write") ? <IconButton label={`Sửa ${x.name}`} tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" onClick={() => setEditC(x)} /> : null },
            ]} />
            <Text type="supporting">Phải có ít nhất 1 người nhận hàng cho khách sỉ.</Text>
          </VStack>
        </Grid>
      ) : null}
      {tab === "history" ? (
        hist.loading ? <LoadingRows rows={4} /> : (
          <VStack gap={3}>
            <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
              <Text type="supporting">100 đơn gần nhất</Text>
              <Button label="Xuất file" size="sm" icon={<Icon icon={Download} />} onClick={() => downloadFile("/customers/export", { type: "b2b", q: c.code, cols: "code,name,spend,orders,lastPurchase" }, "khach-hang.xlsx")} />
            </HStack>
            {histOrders.length === 0 ? <EmptyState isCompact title="Chưa có đơn" description="Khách chưa phát sinh đơn sỉ." /> : <Table<any> data={histOrders} columns={ordCols} idKey="id" density="compact" hasHover />}
            {(hist.data?.invoices ?? []).length ? <Text type="supporting">Mỗi chi nhánh có hoá đơn riêng; thuế GTGT tính theo từng dòng hàng. Hoá đơn đã phát hành không sửa được.</Text> : null}
          </VStack>
        )
      ) : null}
      {tab === "debt" && canDebt ? <CongNo c={c} branch={br.data} onThu={(ids) => open("thu", ids)} onAdj={() => open("adj")} onQr={(ids) => open("qr", ids)} reload={reload} /> : null}
      {tab === "branches" ? (
        branches.length === 0 ? <EmptyState isCompact title="Chưa có chi nhánh giao" description={`Khách sỉ cần ít nhất 1 chi nhánh (mã ${c.code}-CN01) để tạo đơn.`} actions={can("b2b.write") ? <Button label="Thêm chi nhánh" variant="primary" icon={<Icon icon={Plus} />} onClick={() => setEditA({})} /> : undefined} /> : (
          <VStack gap={3}>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting">Hạn mức và công nợ ở công ty mẹ; chi nhánh chỉ là địa chỉ giao và người nhận riêng.</Text>
              {can("b2b.write") ? <Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditA({})} /> : null}
            </HStack>
            <Table<any> data={branches} columns={brCols} idKey="id" density="compact" hasHover />
          </VStack>
        )
      ) : null}
      {tab === "prices" ? (
        <VStack gap={3}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Banner status="info" title={`Giá riêng ưu tiên hơn bảng giá ${c.groupName ?? "nhóm"}`} description="Mặt hàng không có giá riêng dùng bảng giá nhóm." collapsible={false} />
            {can("b2b.approve") ? <Button label="Đặt giá riêng" size="sm" icon={<Icon icon={Plus} />} onClick={() => open("price")} /> : null}
          </HStack>
          {prices.loading ? <LoadingRows rows={3} /> : (prices.data ?? []).length === 0 ? <EmptyState isCompact title="Chưa có giá riêng" description="Khách dùng bảng giá theo nhóm." /> : (
            <Table density="compact" idKey="id" data={prices.data ?? []} columns={[
              { key: "n", header: "Mặt hàng", renderCell: (x: any) => <Text weight="medium">{x.productName}</Text> },
              { key: "p", header: "Giá riêng", align: "end", renderCell: (x: any) => <Text hasTabularNumbers weight="semibold">{vnd(x.unitPrice)}</Text> },
              { key: "f", header: "Hiệu lực từ", renderCell: (x: any) => <Text>{ymd(x.effectiveFrom)}</Text> },
            ]} />
          )}
        </VStack>
      ) : null}
      {tab === "analysis" ? <PhanTich id={id} si branches={brInfo} /> : null}
      <Text type="supporting">Hoá đơn đã phát hành không sửa được; sai sót xử lý bằng chứng từ điều chỉnh.</Text>

      <SuaKhachDialog key={`s${c.version}`} isOpen={dlg === "sua"} onOpenChange={(o) => setDlg(o ? "sua" : null)} c={c} onDone={reload} />
      <HanMucDialog key={`h${c.version}`} isOpen={dlg === "limit"} onOpenChange={(o) => setDlg(o ? "limit" : null)} c={c} onDone={reload} />
      <ThuTienDialog isOpen={dlg === "thu"} onOpenChange={(o) => setDlg(o ? "thu" : null)} c={c} presetInvoiceIds={preset} onDone={reload} />
      <DieuChinhDialog isOpen={dlg === "adj"} onOpenChange={(o) => setDlg(o ? "adj" : null)} c={c} onDone={reload} />
      <QrDialog isOpen={dlg === "qr"} onOpenChange={(o) => setDlg(o ? "qr" : null)} c={c} branches={brInfo} invoiceIds={preset} onDone={reload} onManual={() => open("thu", preset)} />
      <GiaRiengDialog isOpen={dlg === "price"} onOpenChange={(o) => setDlg(o ? "price" : null)} d={c} onDone={reload} />
      <LyDoDialog isOpen={dlg === "active"} onOpenChange={(o) => setDlg(o ? "active" : null)} title={c.active ? "Ngừng khách sỉ" : "Kích hoạt lại khách"} subtitle={`${c.name} · ${c.code}`} confirm={c.active ? "Ngừng" : "Kích hoạt"} minLen={0}
        onSubmit={async () => {
          try { await put(`/customers/${id}`, { version: c.version, active: !c.active }); }
          catch (e: any) { if (e?.code === "has_open_b2b_documents") { await put(`/customers/${id}`, { version: c.version, active: !c.active, confirmOpenDocs: true }); } else throw e; }
          toast(c.active ? "Đã ngừng khách" : "Đã kích hoạt khách", "ok"); reload();
        }}>
        {c.active ? <Banner status="warning" title="Khách còn báo giá mở hoặc đơn lặp đang chạy sẽ được hỏi lại" description="Ngừng khách không xoá lịch sử; đơn lặp và báo giá nên xử lý trước." collapsible={false} /> : null}
      </LyDoDialog>
      <ChiNhanhDialog isOpen={editA !== null} onOpenChange={(o) => !o && setEditA(null)} d={c} a={editA?.id ? editA : undefined} onDone={reload} />
      <LienHeDialog isOpen={editC !== null} onOpenChange={(o) => !o && setEditC(null)} d={c} c={editC?.id ? editC : undefined} onDone={reload} />
    </VStack>
  );
}

/** Bản tóm tắt trong khung phải của danh sách. */
export function SiTomTat({ id, onClose }: { id: number; onClose: () => void }) {
  const can = useCan();
  const r = useLoad(() => getCustomer(id), [id]);
  const c = r.data;
  const canDebt = !!c?.debt;
  const br = useByBranch(id, canDebt);
  if (r.err) return <VStack padding={4}><ErrorBanner err={r.err} onRetry={r.reload} /></VStack>;
  if (!c) return <VStack padding={4}><LoadingRows rows={4} /></VStack>;
  const used = c.debt?.balance ?? 0;
  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" vAlign="start" gap={2} wrap="wrap">
        <VStack gap={0.5}>
          <Heading level={2}>{c.name}</Heading>
          <HStack gap={2} wrap="wrap"><Text type="supporting">{c.code}{c.taxCode ? ` · MST ${c.taxCode}` : ""}</Text>{c.groupName ? <Badge label={c.groupName} variant="purple" /> : null}<StatusBadge c={c} /></HStack>
        </VStack>
        <HStack gap={1}>
          <IconButton label="Mở trang đầy đủ" tooltip="Mở trang đầy đủ" icon={<Icon icon={Maximize2} />} variant="ghost" size="sm" onClick={() => navigate(`/khach-hang/${id}`)} />
          <IconButton label="Đóng" tooltip="Đóng" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={onClose} />
        </HStack>
      </HStack>
      {canDebt ? (
        <VStack gap={3}>
          <KpiRow>
            <Kpi label="Công nợ" value={vnd(used)} tone={used > 0 ? "warning" : undefined} sub={c.debt.overdueAmount ? `Quá hạn ${vnd(c.debt.overdueAmount)}` : undefined} />
            <Kpi label="Hạn mức chung" value={vnd(c.creditLimit)} sub={`Còn ${vnd(Math.max(0, c.debt.available))}`} />
          </KpiRow>
          {c.creditLimit > 0 ? <ProgressBar label="Hạn mức đã dùng" value={Math.min(used, c.creditLimit)} max={c.creditLimit} /> : null}
          {br.data?.branches?.length ? (
            <VStack gap={2}>
              <Heading level={3}>Nợ theo chi nhánh</Heading>
              <Table density="compact" idKey="addressId" data={br.data.branches} columns={[
                { key: "code", header: "Chi nhánh", renderCell: (b: any) => <Text>{b.code.slice(-4)} {b.label}</Text> },
                { key: "outstanding", header: "Dư nợ", align: "end", renderCell: (b: any) => <Text hasTabularNumbers>{vnd(b.outstanding)}</Text> },
              ]} />
            </VStack>
          ) : null}
        </VStack>
      ) : <Banner status="info" title="Bạn chưa có quyền xem công nợ" collapsible={false} />}
      <HStack gap={2}>
        {canDebt && can("debt.write") ? <Button label="Thu tiền" variant="primary" size="sm" isDisabled={used <= 0} onClick={() => navigate(`/khach-hang/${id}?tab=debt`)} /> : null}
        {can("b2b.write") ? <Button label="Tạo đơn" size="sm" onClick={() => navigate(`/b2b-orders/moi?customerId=${id}`)} /> : null}
      </HStack>
    </VStack>
  );
}
