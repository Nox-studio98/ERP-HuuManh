// Hồ sơ khách hàng — MỘT màn cho mọi khách (PR 4a "Bỏ phân biệt lẻ/sỉ"): trang /khach-hang/:id và bản trong ngăn kéo điện thoại.
// Mục luôn có: Thông tin, Chi nhánh, Bảng giá, Đơn mẫu (quyền b2b.view), Công nợ, Điểm, Lịch sử đơn, Phân tích (+ Web khi có tài khoản).
// Thao tác mà máy chủ còn chặn theo loại đã lưu (tạo đơn sỉ / báo giá, gộp, ẩn danh) chỉ hiện khi máy chủ cho phép, kèm ghi chú (gỡ ở PR 4b).
import { taxTypeText } from "../../../worker/lib/customer-vat";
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
import { Avatar } from "@astryxdesign/core/Avatar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Switch } from "@astryxdesign/core/Switch";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { FileText, ShoppingCart, HandCoins, QrCode, BellRing, Pencil, Plus, Scale, Ban, RotateCcw, Settings2, Maximize2, Phone, MessageCircle, Merge, ShieldOff, Trash2, Gift, Globe, Link2Off } from "lucide-react";
import { api, get, post, put, items } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { fmtDateTime, CHANNELS, ORDER_STATUS, NUM_LOCALE } from "../../format";
import { downloadFile } from "../../download";
import { Kpi, StatusBadge, ErrorBanner, LoadingRows, useCompact, useLoad, vnd, ymd } from "./kit";
import { getCustomer } from "./data";
import { PhanTich } from "./analysis";
import { ThuTienDialog, DieuChinhDialog, DieuChinhDiemDialog, QrDialog, SuaKhachDialog, HanMucDialog, LyDoDialog, XoaKhachDialog, SoDuDauKyDialog, HoanTienDialog, type OpeningDebtEntry } from "./dialogs";
import { ChiNhanhDialog, LienHeDialog, GiaRiengDialog } from "./si-dialogs";
import { TemplateList } from "../donsi/order/TemplateManager";
import { RepriceByPriceListDialog } from "../../components/RepriceByPriceListDialog";

const KIND: Record<string, string> = { earn: "Tích điểm", redeem: "Đổi điểm", reverse: "Hoàn / thu hồi", adjust: "Điều chỉnh", expire: "Hết hạn" };
const GENDER: Record<string, string> = { male: "Nam", female: "Nữ", other: "Khác" };
const masked = (s?: string | null) => !s || s.includes("*");
/** Tab cũ (?tab=history ở hồ sơ sỉ) → tab mới. */
const TAB_ALIAS: Record<string, string> = { history: "orders" };

type Row = Record<string, any>;
/** Công nợ theo chi nhánh (API nhóm đơn sỉ). 404 = máy chủ chưa có API → ẩn khối, không báo lỗi. */
function useByBranch(id: number, enabled: boolean) {
  return useLoad(async () => {
    if (!enabled) return null;
    try { return await get<any>(`/debts/customers/${id}/by-branch`, undefined, { silent: true }); } catch (e: any) { if (e?.status === 404) return null; throw e; }
  }, [id, enabled]);
}

const DOC_LABEL: Record<string, string> = {
  invoice: "Hoá đơn bán",
  invoice_adjustment: "HĐ điều chỉnh",
  opening_balance_receivable: "Nợ đầu kỳ (Khách nợ)",
  opening_balance: "Dư có đầu kỳ (Mình nợ khách)",
  payment: "Thu tiền",
  customer_refund: "Hoàn tiền dư có",
  return_credit: "Cấn trừ dư có",
  discount: "Chiết khấu",
  write_off: "Xoá nợ",
  offset: "Cấn trừ NCC",
};

function CongNo({
  c, branch, onThu, onAdj, onQr, onOpenNew, onOpenEdit, onOpenDel, onRefund, onApplyCredit,
}: {
  c: any; branch: any; onThu: (ids?: number[]) => void; onAdj: () => void; onQr: (ids?: number[]) => void;
  onOpenNew: () => void; onOpenEdit: (e: OpeningDebtEntry) => void; onOpenDel: (e: OpeningDebtEntry) => void;
  onRefund: () => void; onApplyCredit: (maxAmt: number) => void;
}) {
  const compact = useCompact();
  const can = useCan();
  const [mode, setMode] = useState(branch?.branches?.length ? "branch" : "invoice");
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (branch?.branches?.length && !touched) setMode("branch"); }, [!!branch?.branches?.length]); // eslint-disable-line
  const [sel, setSel] = useState<Set<number>>(new Set());
  const invs = useLoad(async () => items<any>(await get("/invoices", { customerId: c.id, status: "open", limit: 200 })).filter((x) => x.outstanding > 0), [c.id, c.debt?.balance]);
  const ledger = useLoad(async () => (mode === "ledger" ? await get<any>(`/debts/statements/customer/${c.id}`) : null), [c.id, mode, c.debt?.balance]);
  const list: any[] = invs.data ?? [];
  const { selectionConfig } = useTableSelectionState<any>({ data: list, idKey: "id", selectedKeys: sel as Set<any>, setSelectedKeys: setSel as any });
  const selection = useTableSelection<any>({ ...selectionConfig, getRowLabel: (i: any) => i.code });
  const picked = list.filter((i) => [...sel].map(Number).includes(i.id));
  const pickedSum = picked.reduce((s, i) => s + i.outstanding, 0);
  const d = c.debt;
  const od = c.openingDebts as { locked: boolean; entries: OpeningDebtEntry[] } | undefined;
  const openEntries: OpeningDebtEntry[] = od?.entries ?? [];
  const invEntryById = new Map<number, OpeningDebtEntry>(openEntries.filter((e) => e.kind === "invoice").map((e) => [e.id, e]));
  const creditEntries = openEntries.filter((e) => e.kind === "adjustment");
  const hasCredit = d.balance < 0;
  const availCredit = d.invoiceCredit ?? 0;
  const totalOut = list.reduce((s, i) => s + i.outstanding, 0);
  if (d.balance === 0 && list.length === 0 && openEntries.length === 0 && !invs.loading)
    return (
      <EmptyState isCompact title="Khách chưa có nợ" description="Khách không còn hoá đơn mở hoặc số dư đầu kỳ. Khi bán nợ hoặc nhập số dư đầu kỳ, công nợ hiện ở đây."
        actions={
          <HStack gap={2} wrap="wrap">
            {can("debt.write") && !od?.locked ? <Button label="Nhập số dư đầu kỳ" icon={<Icon icon={Plus} />} onClick={onOpenNew} /> : null}
            {(can("pos.sell") || can("b2b.write")) ? <Button label="Tạo đơn nhanh" variant="primary" icon={<Icon icon={ShoppingCart} />} onClick={() => navigate(`/pos?customerId=${c.id}`)} /> : null}
          </HStack>
        } />
    );
  const brRows = branch ? [
    ...branch.branches.map((b: any) => ({ key: String(b.addressId), code: b.code, label: b.label, invoices: b.invoices, outstanding: b.outstanding, overdue: b.overdue, total: false })),
    ...(branch.unassigned && (branch.unassigned.outstanding || branch.unassigned.invoices) ? [{ key: "un", code: "Nợ đầu kỳ / chưa gán chi nhánh", label: "Số dư đầu kỳ hoặc đơn chưa gắn địa chỉ giao", invoices: branch.unassigned.invoices, outstanding: branch.unassigned.outstanding, overdue: branch.unassigned.overdue, total: false }] : []),
    { key: "tot", code: "Tổng của khách", label: "Công nợ chung", invoices: branch.branches.reduce((s: number, b: any) => s + b.invoices, 0) + (branch.unassigned?.invoices ?? 0), outstanding: branch.total, overdue: (branch.branches.reduce((s: number, b: any) => s + b.overdue, 0)) + (branch.unassigned?.overdue ?? 0), total: true },
  ] : [];
  const brCols: TableColumn<Row>[] = [
    { key: "code", header: "Chi nhánh giao", renderCell: (b: Row) => <VStack gap={0}><Text weight={b.total ? "bold" : "medium"}>{b.code}</Text><Text type="supporting">{b.label}</Text></VStack> },
    ...(compact ? [] : [{ key: "invoices", header: "Hoá đơn nợ", align: "end" } as TableColumn<Row>]),
    { key: "outstanding", header: "Dư nợ", align: "end", renderCell: (b: Row) => <Text hasTabularNumbers weight={b.total ? "bold" : "normal"}>{vnd(b.outstanding)}</Text> },
    { key: "overdue", header: "Quá hạn", align: "end", renderCell: (b: Row) => b.overdue ? <Badge variant="error" label={vnd(b.overdue)} /> : <Text hasTabularNumbers color="secondary">0 ₫</Text> },
  ];
  const invAct = (i: any) => {
    const e = invEntryById.get(i.id);
    if (!e || !e.editable || !can("debt.write")) return null;
    return (
      <HStack gap={1} justify="end">
        <Button label="Sửa" size="sm" variant="ghost" onClick={() => onOpenEdit(e)} />
        <Button label="Huỷ" size="sm" variant="ghost" onClick={() => onOpenDel(e)} />
      </HStack>
    );
  };
  const invCols: TableColumn<any>[] = compact ? [
    { key: "code", header: "Hoá đơn", renderCell: (i: any) => <VStack gap={0}><HStack gap={1} vAlign="center" wrap="wrap"><Text weight="medium">{i.code}</Text>{i.isOpening ? <Badge label="Đầu kỳ" variant="info" /> : null}</HStack><Text type="supporting">hạn {ymd(i.dueDate).slice(0, 5)}</Text>{invAct(i)}</VStack> },
    { key: "outstanding", header: "Còn nợ", align: "end", width: pixel(118), renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={vnd(i.outstanding)} /> : <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
  ] : [
    { key: "code", header: "Hoá đơn", renderCell: (i: any) => <VStack gap={0}><HStack gap={1} vAlign="center" wrap="wrap"><Text weight="medium">{i.code}</Text>{i.isOpening ? <Badge label="Đầu kỳ" variant="info" /> : null}</HStack>{i.isOpening && i.note ? <Text type="supporting">{i.note}</Text> : null}</VStack> },
    { key: "issueDate", header: "Ngày", renderCell: (i: any) => <Text>{ymd(i.issueDate)}</Text> },
    { key: "dueDate", header: "Hạn thanh toán", renderCell: (i: any) => <Text>{ymd(i.dueDate)}</Text> },
    { key: "outstanding", header: "Còn nợ", align: "end", renderCell: (i: any) => <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
    { key: "late", header: "Quá hạn", renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={`${i.overdueDays} ngày`} /> : <Text color="secondary">Trong hạn</Text> },
    ...(openEntries.some((e) => e.kind === "invoice" && e.editable) && can("debt.write") ? [{ key: "act", header: "", align: "end", width: pixel(116), renderCell: (i: any) => invAct(i) ?? <Text color="secondary">—</Text> } as TableColumn<any>] : []),
  ];
  const creditCols: TableColumn<any>[] = compact ? [
    { key: "code", header: "Chứng từ", renderCell: (e: OpeningDebtEntry) => <VStack gap={0}><HStack gap={1} vAlign="center" wrap="wrap"><Text weight="medium">{e.code}</Text><Badge label="Dư có đầu kỳ" variant="success" /></HStack><Text type="supporting">{ymd(e.issueDate)} · {e.note}</Text>{e.editable && can("debt.write") ? <HStack gap={1}><Button label="Sửa" size="sm" variant="ghost" onClick={() => onOpenEdit(e)} /><Button label="Huỷ" size="sm" variant="ghost" onClick={() => onOpenDel(e)} /></HStack> : null}</VStack> },
    { key: "amt", header: "Dư có", align: "end", width: pixel(116), renderCell: (e: OpeningDebtEntry) => <Text hasTabularNumbers weight="semibold">{vnd(e.absAmount)}</Text> },
  ] : [
    { key: "code", header: "Chứng từ", renderCell: (e: OpeningDebtEntry) => <HStack gap={1} vAlign="center" wrap="wrap"><Text weight="medium">{e.code}</Text><Badge label="Dư có đầu kỳ" variant="success" /></HStack> },
    { key: "issueDate", header: "Ngày chốt", renderCell: (e: OpeningDebtEntry) => <Text>{ymd(e.issueDate)}</Text> },
    { key: "note", header: "Ghi chú", renderCell: (e: OpeningDebtEntry) => <Text>{e.note}</Text> },
    { key: "absAmount", header: "Số tiền dư có", align: "end", renderCell: (e: OpeningDebtEntry) => <Text hasTabularNumbers weight="semibold">{vnd(e.absAmount)}</Text> },
    { key: "status", header: "Trạng thái", renderCell: (e: OpeningDebtEntry) => e.usedAmount > 0 ? <Badge label={`Đã dùng ${vnd(e.usedAmount)}`} variant="neutral" /> : <Badge label="Chưa sử dụng" variant="success" /> },
    ...(can("debt.write") ? [{ key: "act", header: "", align: "end", width: pixel(116), renderCell: (e: OpeningDebtEntry) => e.editable ? <HStack gap={1} justify="end"><Button label="Sửa" size="sm" variant="ghost" onClick={() => onOpenEdit(e)} /><Button label="Huỷ" size="sm" variant="ghost" onClick={() => onOpenDel(e)} /></HStack> : <Text color="secondary">—</Text> } as TableColumn<any>] : []),
  ];
  const lines: any[] = ledger.data?.lines ?? [];
  return (
    <VStack gap={3}>
      {hasCredit || availCredit > 0 ? (
        <Banner
          status="success"
          collapsible={false}
          title={hasCredit ? `Cửa hàng đang nợ khách (Dư có): ${vnd(-d.balance)}` : `Khách đang có số dư có khả dụng: ${vnd(availCredit)}`}
          description="Khoản dư có này có thể cấn trừ khi phát sinh hoá đơn mới hoặc hoàn trả tiền cho khách."
          endContent={can("debt.write") && availCredit > 0 ? (
            <HStack gap={2} wrap="wrap">
              {totalOut > 0 ? <Button label="Cấn vào hoá đơn" size="sm" onClick={() => onApplyCredit(Math.min(availCredit, totalOut))} /> : null}
              <Button label="Hoàn tiền" size="sm" variant="primary" onClick={onRefund} />
            </HStack>
          ) : undefined}
        />
      ) : null}
      <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
        <SegmentedControl label="Cách xem công nợ" value={mode} onChange={(v) => { setTouched(true); setMode(v); }} size="sm">
          {branch?.branches?.length ? <SegmentedControlItem value="branch" label="Theo chi nhánh" /> : null}
          <SegmentedControlItem value="invoice" label={list.length === 0 && creditEntries.length > 0 ? "Số dư đầu kỳ & dư có" : "Theo hoá đơn"} />
          <SegmentedControlItem value="ledger" label="Sổ nợ" />
        </SegmentedControl>
        <HStack gap={2} wrap="wrap">
          {can("debt.write") && list.length > 0 ? <Button label="Thu tiền" variant="primary" size="sm" icon={<Icon icon={HandCoins} />} onClick={() => onThu()} /> : null}
          {can("debt.write") && list.length > 0 ? <Button label="Điều chỉnh" size="sm" icon={<Icon icon={Scale} />} onClick={onAdj} /> : null}
          {can("debt.write") && list.length > 0 ? <Button label="Tạo QR" size="sm" icon={<Icon icon={QrCode} />} onClick={() => onQr()} /> : null}
          {can("debt.write") && list.length > 0 ? <Button label="Nhắc nợ" size="sm" icon={<Icon icon={BellRing} />} onClick={() => navigate("/debts")} /> : null}
          <Button label="Xem sao kê" size="sm" variant="ghost" icon={<Icon icon={FileText} />} onClick={() => downloadFile(`/debts/statements/customer/${c.id}`, { format: "csv" }, `sao-ke-${c.code}.csv`)} />
        </HStack>
      </HStack>
      {mode === "branch" && branch ? (
        <VStack gap={2}>
          <Table<Row> data={brRows} columns={brCols} idKey="key" density="compact" />
          <Text type="supporting">Công nợ tính chung cho cả khách; bảng này chỉ chia nợ theo địa chỉ giao của từng hoá đơn.</Text>
        </VStack>
      ) : null}
      {mode === "invoice" ? (
        invs.loading ? <LoadingRows rows={3} /> : (
          <VStack gap={3}>
            {list.length > 0 ? (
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
            ) : null}
            {creditEntries.length > 0 ? (
              <VStack gap={2}>
                {list.length > 0 ? <Heading level={4}>Số dư có đầu kỳ (cửa hàng nợ khách)</Heading> : null}
                <Table<any> data={creditEntries} columns={creditCols} idKey="id" density="compact" />
              </VStack>
            ) : null}
          </VStack>
        )
      ) : null}
      {mode === "ledger" ? (
        ledger.loading ? <LoadingRows rows={3} /> : lines.length === 0 ? <EmptyState isCompact title="Chưa có phát sinh" /> : (
          <Table<any> data={[...lines].reverse().slice(0, 100).map((l, i) => ({ ...l, key: i }))} idKey="key" density="compact" columns={compact ? [
            { key: "docCode", header: "Chứng từ", renderCell: (l: any) => <VStack gap={0}><Text>{l.docCode}</Text><Text type="supporting">{ymd(l.date)} · {DOC_LABEL[l.docType] ?? l.docType}</Text></VStack> },
            { key: "chg", header: "Biến động", align: "end", width: pixel(108), renderCell: (l: any) => <Text hasTabularNumbers>{l.debit ? `+${vnd(l.debit)}` : l.credit ? `-${vnd(l.credit)}` : "0 ₫"}</Text> },
            { key: "balance", header: "Dư", align: "end", width: pixel(108), renderCell: (l: any) => <Text hasTabularNumbers weight="semibold">{vnd(l.balance)}</Text> },
          ] : [
            { key: "date", header: "Ngày", renderCell: (l: any) => <Text>{ymd(l.date)}</Text> },
            { key: "docCode", header: "Chứng từ", renderCell: (l: any) => <VStack gap={0}><Text weight="medium">{l.docCode}</Text><Text type="supporting">{DOC_LABEL[l.docType] ?? l.docType}</Text></VStack> },
            { key: "debit", header: "Tăng", align: "end", renderCell: (l: any) => <Text hasTabularNumbers>{l.debit ? vnd(l.debit) : "—"}</Text> },
            { key: "credit", header: "Giảm", align: "end", renderCell: (l: any) => <Text hasTabularNumbers>{l.credit ? vnd(l.credit) : "—"}</Text> },
            { key: "balance", header: "Dư sau dòng", align: "end", renderCell: (l: any) => <Text hasTabularNumbers weight="semibold">{vnd(l.balance)}</Text> },
          ]} />
        )
      ) : null}
    </VStack>
  );
}

export function CustomerDetail({ id, inPanel = false, initialTab = "info", onClose, onChanged }: { id: number; inPanel?: boolean; initialTab?: string; onClose?: () => void; onChanged?: () => void }) {
  const compact = useCompact();
  const can = useCan();
  const r = useLoad(() => getCustomer(id), [id]);
  const c = r.data;
  const canDebt = !!c?.debt;
  const br = useByBranch(id, canDebt && (c?.addresses ?? []).length > 0);
  const [tab, setTab] = useState(TAB_ALIAS[initialTab] ?? initialTab);
  const [dlg, setDlg] = useState<string | null>(null);
  const [preset, setPreset] = useState<number[] | undefined>();
  const [editA, setEditA] = useState<any>(null);
  const [editC, setEditC] = useState<any>(null);
  const [openEdit, setOpenEdit] = useState<OpeningDebtEntry | null>(null);
  const [openDel, setOpenDel] = useState<OpeningDebtEntry | null>(null);
  const [adjPreset, setAdjPreset] = useState<{ type?: string; amount?: number } | null>(null);
  const [priceJustSaved, setPriceJustSaved] = useState(false);
  const prices = useLoad(async () => (tab === "prices" && c?.priceListId ? items<any>(await get("/prices", { priceListId: c.priceListId }, { silent: true })) : []), [id, tab, c?.priceListId]);
  useEffect(() => { setTab(TAB_ALIAS[initialTab] ?? initialTab); }, [initialTab]);
  const dense = inPanel || compact;
  if (r.err) return <VStack padding={inPanel ? 4 : 0}><ErrorBanner err={r.err} onRetry={r.reload} title="Không tải được hồ sơ khách" /></VStack>;
  if (!c) return <VStack padding={inPanel ? 4 : 0}><LoadingRows rows={5} label="Đang tải hồ sơ" /></VStack>;
  const x = c.retail ?? {};
  const d = c.debt;
  const used = d?.balance ?? 0;
  const owes = canDebt && used > 0;
  const hasCredit = canDebt && used < 0;
  const availCredit = d?.invoiceCredit ?? 0;
  const odSig = (c.openingDebts?.entries ?? []).map((e: OpeningDebtEntry) => `${e.kind}:${e.id}:${e.amount}:${e.issueDate}:${e.dueDate ?? ""}:${e.editable}`).join("|");
  const anon = !!c.anonymized;
  const canReprice = can("sales.price_edit") && can("orders.edit") && can("debt.write") && !anon;
  const branches: any[] = c.addresses ?? [];
  const activeBranches = branches.filter((b) => b.active).length;
  const orders: any[] = x.orders ?? [];
  const accounts: any[] = x.shopAccounts ?? [];
  const reload = () => { r.reload(); br.reload(); onChanged?.(); };
  const open = (k: string, ids?: number[]) => { setPreset(ids); setDlg(k); };
  const brInfo = (br.data?.branches ?? []) as { addressId: number; code: string; label: string }[];
  // Thao tác phụ: PC hiện thành nút, điện thoại gom vào menu "Thao tác khác". PR 4b: gộp / ẩn danh cho mọi khách (máy chủ kiểm hoá đơn).
  const more = [
    // Điện thoại / khung chi tiết không có chỗ cho nút "Tạo báo giá" → đưa vào menu, để vẫn tạo được báo giá từ hồ sơ khách
    ...(can("b2b.write") && dense ? [{ label: "Tạo báo giá", icon: FileText, disabled: !c.active, run: () => navigate(`/quotes?new=${id}`) }] : []),
    ...(can("b2b.write") ? [{ label: "Gộp", icon: Merge, disabled: anon || !c.active, run: () => navigate(`/khach-hang/gop-trung?nguon=${id}`) }] : []),
    ...(can("b2b.write") ? [{ label: c.active ? "Ngừng hoạt động" : "Kích hoạt", icon: c.active ? Ban : RotateCcw, ghost: true, disabled: anon || !!c.mergedInto, run: () => open("active") }] : []),
    ...(can("b2b.approve") && !anon && !c.active ? [{ label: "Ẩn danh (NĐ 13)", icon: ShieldOff, ghost: true, run: () => open("anon") }] : []),
    ...(can("b2b.approve") && !anon ? [{ label: "Xoá khách hàng", icon: Trash2, ghost: true, danger: true, run: () => open("xoa") }] : []),
  ] as { label: string; icon: any; disabled?: boolean; ghost?: boolean; danger?: boolean; run: () => void }[];
  const tabs = [
    ["info", "Thông tin"], ["branches", "Chi nhánh"], ["prices", "Bảng giá"], ...(can("b2b.view") ? [["templates", "Đơn mẫu"]] : []), ...(canDebt ? [["debt", "Công nợ"]] : []), ["points", "Điểm"], ["orders", "Lịch sử đơn"], ["analysis", "Phân tích"], ...(accounts.length ? [["web", "Web"]] : []),
  ] as [string, string][];

  const brCols: TableColumn<any>[] = dense ? [
    { key: "code", header: "Chi nhánh", renderCell: (b: any) => <VStack gap={0}><Text weight="medium">{b.code ?? "—"}{!b.active ? " (ngừng)" : ""}</Text><Text>{b.label}</Text><Text type="supporting">{b.address}</Text></VStack> },
    { key: "act", header: "", align: "end", width: pixel(56), renderCell: (b: any) => can("b2b.write") && !anon ? <IconButton label={`Sửa chi nhánh ${b.label}`} tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" onClick={() => setEditA(b)} /> : null },
  ] : [
    { key: "code", header: "Mã chi nhánh", width: pixel(180), renderCell: (b: any) => <HStack gap={2} wrap="wrap"><Text weight="medium">{b.code ?? "—"}</Text>{b.isDefault ? <Badge label="Mặc định" variant="info" /> : null}{!b.active ? <Badge label="Ngừng" variant="warning" /> : null}</HStack> },
    { key: "label", header: "Tên / người nhận", renderCell: (b: any) => { const ct = c.contacts?.find((k: any) => k.id === b.receiverContactId); return <VStack gap={0}><Text>{b.label}</Text><Text type="supporting">{ct ? `${ct.name}${ct.phone ? ` · ${ct.phone}` : ""}` : "Chưa có người nhận"}</Text></VStack>; } },
    { key: "address", header: "Địa chỉ giao" },
    { key: "act", header: "", align: "end", width: pixel(88), renderCell: (b: any) => can("b2b.write") && !anon ? <Button label="Sửa" size="sm" variant="ghost" icon={<Icon icon={Pencil} />} onClick={() => setEditA(b)} /> : null },
  ];
  const orderCols: TableColumn<any>[] = [
    { key: "code", header: "Mã đơn", width: pixel(dense ? 96 : 140), renderCell: (o: any) => <Text weight="medium">{o.code}</Text> },
    { key: "date", header: "Ngày", width: pixel(dense ? 96 : 150), renderCell: (o: any) => <Text maxLines={1}>{dense ? ymd(o.createdAt) : fmtDateTime(o.createdAt)}</Text> },
    ...(dense ? [] : [{ key: "channel", header: "Kênh", width: pixel(110), renderCell: (o: any) => <Text>{CHANNELS[o.channel] ?? o.channel}</Text> } as TableColumn<any>]),
    { key: "total", header: "Tổng tiền", align: "end", renderCell: (o: any) => <Text hasTabularNumbers>{o.kind === "return" ? "-" : ""}{vnd(o.total)}</Text> },
    ...(compact ? [] : [{ key: "status", header: "Trạng thái", width: pixel(124), renderCell: (o: any) => <Badge label={o.kind === "return" ? "Trả hàng" : ORDER_STATUS[o.status] ?? o.status} variant={o.status === "completed" ? "success" : "warning"} /> } as TableColumn<any>]),
  ];

  return (
    <VStack gap={4} padding={inPanel ? 4 : 0}>
      <HStack gap={3} vAlign="start" justify="between">
        <HStack gap={3} vAlign="center">
          <Avatar name={c.name} size={dense ? "md" : "lg"} />
          <VStack gap={0.5}>
            <Heading level={inPanel ? 2 : 1}>{c.name}</Heading>
            <HStack gap={2} wrap="wrap" vAlign="center">
              <Text type="supporting">{c.code}{c.taxCode ? ` · MST ${c.taxCode}` : ""}</Text>
              {c.groupName ? <Badge label={c.groupName} variant="teal" /> : null}
              <StatusBadge c={c} />
              {owes ? <Badge label="Đang nợ" variant="warning" /> : null}
              {hasCredit ? <Badge label="Dư có" variant="success" /> : null}
              {activeBranches ? <Badge label={`${activeBranches} chi nhánh`} variant="neutral" /> : null}
              {c.linkedRetail ? <Badge label={`Liên kết ${c.linkedRetail.code}`} variant="purple" /> : null}
              {x.linkedB2b?.length ? <Badge label={`Liên kết ${x.linkedB2b[0].code}`} variant="purple" /> : null}
            </HStack>
          </VStack>
        </HStack>
        {inPanel ? (
          <HStack gap={1}>
            <IconButton label="Mở trang đầy đủ" tooltip="Mở trang đầy đủ" icon={<Icon icon={Maximize2} />} variant="ghost" size="sm" onClick={() => navigate(`/khach-hang/${id}`)} />
            <IconButton label="Đóng" tooltip="Đóng" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={onClose} />
          </HStack>
        ) : null}
      </HStack>
      {anon ? <Banner status="warning" title="Hồ sơ đã ẩn danh theo yêu cầu (NĐ 13/2023)" description="Tên, SĐT, email đã xoá; lịch sử đơn và điểm giữ lại để đối soát. Không thể kích hoạt lại." collapsible={false} /> : null}
      {c.mergedInto ? <Banner status="info" title="Hồ sơ này đã được gộp vào khách khác" collapsible={false} endContent={<Button label="Mở hồ sơ đích" size="sm" onClick={() => navigate(`/khach-hang/${c.mergedInto}`)} />} /> : null}
      <HStack gap={2} wrap="wrap">
        {canDebt && can("debt.write") && hasCredit && availCredit > 0
          ? <Button label="Hoàn tiền" icon={<Icon icon={HandCoins} />} variant="primary" size="sm" isDisabled={anon} onClick={() => open("refund")} />
          : canDebt && can("debt.write") ? <Button label="Thu tiền" icon={<Icon icon={HandCoins} />} variant="primary" size="sm" isDisabled={anon || !owes} onClick={() => open("thu")} /> : null}
        {(can("pos.sell") || can("b2b.write")) ? <Button label="Tạo đơn nhanh" size="sm" icon={<Icon icon={ShoppingCart} />} isDisabled={!c.active} onClick={() => navigate(`/pos?customerId=${id}`)} /> : null}
        {can("b2b.write") && !dense ? <Button label="Tạo báo giá" size="sm" icon={<Icon icon={FileText} />} isDisabled={!c.active} onClick={() => navigate(`/quotes?new=${id}`)} /> : null}
        <Button label="Gọi" icon={<Icon icon={Phone} />} size="sm" isDisabled={anon || masked(c.phone)} href={masked(c.phone) ? undefined : `tel:${c.phone}`} />
        <Button label="Zalo" icon={<Icon icon={MessageCircle} />} size="sm" isDisabled={anon || masked(c.phone)} href={masked(c.phone) ? undefined : `https://zalo.me/${String(c.phone).replace(/\D/g, "")}`} />
        {can("b2b.write") ? <Button label="Sửa" icon={<Icon icon={Pencil} />} size="sm" isDisabled={anon} onClick={() => open("sua")} /> : null}
        {dense ? (more.length ? <MoreMenu label="Thao tác khác" size="sm" variant="secondary" alignment="end" items={more.map((m) => ({ label: m.label, icon: <Icon icon={m.icon} />, onClick: m.run, isDisabled: m.disabled, variant: m.danger ? "destructive" : "default" }))} /> : null)
          : more.map((m) => <Button key={m.label} label={m.label} icon={<Icon icon={m.icon} />} size="sm" variant={m.ghost ? "ghost" : "secondary"} isDisabled={m.disabled} onClick={m.run} />)}
      </HStack>
      {canDebt ? (
        <VStack gap={3}>
          <Grid columns={{ minWidth: 150, max: 4 }} gap={3}>
            <Kpi label="Tổng bán" value={vnd(c.spend ?? 0)} sub={`${c.ordersCount ?? 0} đơn, đã trừ trả`} />
            {hasCredit
              ? <Kpi label="Cửa hàng nợ khách" value={vnd(-used)} sub="Dư có" tone="success" />
              : <Kpi label="Công nợ" value={vnd(used)} sub={d.overdueAmount ? `Quá hạn ${vnd(d.overdueAmount)}` : `Kỳ hạn ${c.paymentTermsDays ?? 0} ngày`} tone={d.overdueAmount ? "error" : owes ? "warning" : undefined} />}
            <Kpi label="Điểm tích luỹ" value={(c.points ?? 0).toLocaleString(NUM_LOCALE)} sub={x.loyalty?.enabled ? `Quy đổi ${vnd((c.points ?? 0) * (x.loyalty.pointValueVnd ?? 0))}` : "Chưa bật tích điểm"} />
            {dense ? null : <Kpi label="Mua gần nhất" value={c.lastPurchaseAt ? ymd(c.lastPurchaseAt) : "—"} sub={c.lastPurchaseAt ? undefined : "Chưa có đơn"} />}
          </Grid>
        </VStack>
      ) : (
        <VStack gap={3}>
          <Grid columns={{ minWidth: 150, max: 4 }} gap={3}>
            <Kpi label="Tổng bán" value={vnd(c.spend ?? 0)} sub={`${c.ordersCount ?? 0} đơn, đã trừ trả`} />
            <Kpi label="Điểm tích luỹ" value={(c.points ?? 0).toLocaleString(NUM_LOCALE)} />
            <Kpi label="Mua gần nhất" value={c.lastPurchaseAt ? ymd(c.lastPurchaseAt) : "—"} />
          </Grid>
          <Banner status="info" title="Bạn chưa có quyền xem công nợ" description="Công nợ và tab Công nợ được ẩn." collapsible={false} />
        </VStack>
      )}
      <TabList value={tab} onChange={setTab} hasDivider size="sm" aria-label={`Hồ sơ ${c.name}`}>
        {tabs.map(([v, l]) => <Tab key={v} value={v} label={l} endContent={v === "branches" && activeBranches ? <Badge label={String(activeBranches)} /> : undefined} />)}
      </TabList>

      {tab === "info" ? (
        <Grid columns={{ minWidth: 320, max: dense ? 1 : 2 }} gap={6}>
          <VStack gap={3}>
            <Heading level={3}>Thông tin chung</Heading>
            <MetadataList columns={1} label={dense ? { position: "top" } : { width: 160 }}>
              <MetadataListItem label="Số điện thoại">{anon ? "Đã ẩn" : c.phone ?? "—"}</MetadataListItem>
              <MetadataListItem label="Email">{anon ? "Đã ẩn" : c.email ?? "—"}</MetadataListItem>
              <MetadataListItem label="Mã số thuế">{c.taxCode ?? "—"}</MetadataListItem>
          <MetadataListItem label="Loại khách (thuế)">{taxTypeText(c.taxType)}</MetadataListItem>
              <MetadataListItem label="Địa chỉ xuất hoá đơn">{c.billingAddress ?? "—"}</MetadataListItem>
              <MetadataListItem label="Địa chỉ">{anon ? "Đã ẩn" : c.address ?? "—"}</MetadataListItem>
              <MetadataListItem label="Ngày sinh">{anon ? "Đã ẩn" : c.birthday ? `${c.birthday}${c.gender ? ` · ${GENDER[c.gender]}` : ""}` : c.gender ? GENDER[c.gender] : "—"}</MetadataListItem>
              <MetadataListItem label="Khu vực">{c.area ?? "—"}</MetadataListItem>
              <MetadataListItem label="Nhóm khách">{c.groupName ?? "—"}{c.groupLocked ? " (ghim tay)" : ""}</MetadataListItem>
              <MetadataListItem label="Người phụ trách">{c.ownerName ?? "—"}</MetadataListItem>
              <MetadataListItem label="Ngôn xưng">{c.honorific ?? "Quý khách"}</MetadataListItem>
              {c.note ? <MetadataListItem label="Ghi chú">{c.note}</MetadataListItem> : null}
            </MetadataList>
            <Switch label="Đồng ý nhận ưu đãi" value={!!c.marketingConsentAt} isDisabled size="sm" description={c.marketingConsentAt ? `Ghi nhận ${ymd(c.marketingConsentAt)}, nguồn ${c.marketingConsentSource ?? "—"}` : undefined} />
          </VStack>
          <VStack gap={3}>
            <HStack justify="between" vAlign="center"><Heading level={3}>Người liên hệ</Heading>{can("b2b.write") && !anon ? <Button label="Thêm" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditC({})} /> : null}</HStack>
            {(c.contacts ?? []).length === 0 ? <Text type="supporting">Chưa có người liên hệ riêng. Thêm khi khách có người đặt hàng hoặc nhận hàng khác.</Text> : (
              <Table density="compact" idKey="id" data={c.contacts ?? []} columns={[
                { key: "name", header: "Họ tên", renderCell: (k: any) => <Text weight="medium">{k.name}{!k.active ? " (ngừng)" : ""}</Text> },
                { key: "role", header: "Vai trò", renderCell: (k: any) => <Text>{[k.role, k.isReceiver && k.role !== "Nhận hàng" ? "Nhận hàng" : null].filter(Boolean).join(" · ") || "—"}</Text> },
                { key: "phone", header: "SĐT", renderCell: (k: any) => <Text>{k.phone ?? "—"}</Text> },
                { key: "act", header: "", align: "end", width: pixel(56), renderCell: (k: any) => can("b2b.write") && !anon ? <IconButton label={`Sửa ${k.name}`} tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" onClick={() => setEditC(k)} /> : null },
              ]} />
            )}
          </VStack>
        </Grid>
      ) : null}

      {tab === "branches" ? (
        branches.length === 0 ? <EmptyState isCompact title="Chưa có chi nhánh / địa chỉ giao" description={`Thêm khi khách có nhiều nơi nhận hàng. Mã tự sinh dạng ${c.code}-CN01; công nợ vẫn tính chung cho khách.`} actions={can("b2b.write") && !anon ? <Button label="Thêm chi nhánh" variant="primary" icon={<Icon icon={Plus} />} onClick={() => setEditA({})} /> : undefined} /> : (
          <VStack gap={3}>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting">Công nợ tính chung cho khách; chi nhánh là địa chỉ giao và người nhận riêng.</Text>
              {can("b2b.write") && !anon ? <Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditA({})} /> : null}
            </HStack>
            <Table<any> data={branches} columns={brCols} idKey="id" density="compact" hasHover />
          </VStack>
        )
      ) : null}

      {tab === "prices" ? (
        <VStack gap={3}>
          <MetadataList columns={dense ? 1 : 2} label={{ position: "top" }}>
            <MetadataListItem label="Nhóm khách (bảng giá nhóm)">{c.groupName ?? "Giá chung"}</MetadataListItem>
            <MetadataListItem label="Giá riêng">{c.priceListId ? "Có bảng giá riêng" : "Chưa có"}</MetadataListItem>
          </MetadataList>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Text type="supporting">Giá riêng ưu tiên hơn bảng giá nhóm khi lên đơn sỉ; mặt hàng không có giá riêng dùng bảng giá nhóm. Bán tại quầy dùng bảng giá nhóm.</Text>
            <HStack gap={2} wrap="wrap">
              {canReprice ? <Button label="Cập nhật giá đơn cũ" size="sm" variant="secondary" data-testid="cust-reprice-prices-btn" onClick={() => open("reprice")} /> : null}
              {can("b2b.approve") && !anon ? <Button label="Đặt giá riêng" size="sm" icon={<Icon icon={Plus} />} onClick={() => open("price")} /> : null}
            </HStack>
          </HStack>
          {priceJustSaved && canReprice ? (
            <Banner
              status="info"
              collapsible={false}
              title="Đã lưu giá riêng mới"
              description="Bạn có thể áp ngay bảng giá vừa cập nhật cho các hoá đơn cũ của khách."
              endContent={<Button size="sm" variant="primary" label="Cập nhật giá đơn cũ" onClick={() => { setPriceJustSaved(false); open("reprice"); }} />}
            />
          ) : null}
          {prices.loading ? <LoadingRows rows={3} /> : (prices.data ?? []).length === 0 ? <EmptyState isCompact title="Chưa có giá riêng" description="Khách dùng bảng giá theo nhóm." /> : (
            <Table density="compact" idKey="id" data={prices.data ?? []} columns={[
              { key: "n", header: "Mặt hàng", renderCell: (p: any) => <Text weight="medium">{p.productName}</Text> },
              { key: "p", header: "Giá riêng", align: "end", renderCell: (p: any) => <Text hasTabularNumbers weight="semibold">{vnd(p.unitPrice)}</Text> },
              { key: "f", header: "Hiệu lực từ", renderCell: (p: any) => <Text>{ymd(p.effectiveFrom)}</Text> },
            ]} />
          )}
        </VStack>
      ) : null}

      {tab === "templates" && can("b2b.view") ? <TemplateList customerId={String(id)} /> : null}

      {tab === "debt" && canDebt ? (
        <VStack gap={4}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <MetadataList columns={dense ? 1 : 3} label={{ position: "top" }}>
              <MetadataListItem label="Kỳ hạn thanh toán">{`${c.paymentTermsDays ?? 0} ngày`}</MetadataListItem>
              <MetadataListItem label={hasCredit ? "Cửa hàng nợ khách (Dư có)" : "Đang nợ"}>{vnd(hasCredit ? -used : used)}</MetadataListItem>
            </MetadataList>
            <HStack gap={2} wrap="wrap">
              {can("debt.write") && !anon && !c.openingDebts?.locked ? <Button label="Số dư đầu kỳ" size="sm" variant="ghost" icon={<Icon icon={Plus} />} onClick={() => { setOpenEdit(null); open("opening"); }} /> : null}
              {can("b2b.write") && !anon ? <Button label="Đổi kỳ hạn nợ" size="sm" variant="ghost" icon={<Icon icon={Settings2} />} onClick={() => open("limit")} /> : null}
            </HStack>
          </HStack>
          <CongNo
            c={c}
            branch={br.data}
            onThu={(ids) => open("thu", ids)}
            onAdj={() => { setAdjPreset(null); open("adj"); }}
            onQr={(ids) => open("qr", ids)}
            onOpenNew={() => { setOpenEdit(null); open("opening"); }}
            onOpenEdit={(e) => { setOpenEdit(e); open("opening"); }}
            onOpenDel={(e) => setOpenDel(e)}
            onRefund={() => open("refund")}
            onApplyCredit={(maxAmt) => { setAdjPreset({ type: "return_credit", amount: maxAmt }); open("adj"); }}
          />
        </VStack>
      ) : null}

      {tab === "points" ? (
        <VStack gap={3}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Text type="supporting">Sổ điểm không sửa được; điều chỉnh tạo bút toán mới.</Text>
            {can("loyalty.adjust") ? <Button label="Điều chỉnh điểm" icon={<Icon icon={Gift} />} size="sm" onClick={() => open("diem")} isDisabled={anon} /> : null}
          </HStack>
          {(x.loyalty?.ledger ?? []).length === 0 ? <EmptyState isCompact title="Chưa có điểm" description="Điểm được cộng khi khách mua hàng hoàn tất." /> :
            <Table data={x.loyalty.ledger} idKey="id" density="compact" columns={[
              { key: "createdAt", header: "Ngày", width: pixel(110), renderCell: (l: any) => <Text>{ymd(l.createdAt)}</Text> },
              { key: "note", header: "Nội dung", renderCell: (l: any) => <Text>{l.note || KIND[l.kind] || l.kind}</Text> },
              { key: "points", header: "Điểm", align: "end", width: pixel(80), renderCell: (l: any) => <Text hasTabularNumbers color={l.points < 0 ? "secondary" : "primary"}>{l.points > 0 ? `+${l.points}` : l.points}</Text> },
            ]} />}
        </VStack>
      ) : null}

      {tab === "orders" ? (
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
            <Text type="supporting">100 đơn gần nhất, mọi kênh.</Text>
            <HStack gap={2} wrap="wrap">
              {canReprice && orders.length > 0 ? <Button label="Cập nhật giá đơn cũ" size="sm" variant="secondary" data-testid="cust-reprice-orders-btn" onClick={() => open("reprice")} /> : null}
              {dense ? null : <Button label="Xuất file" size="sm" icon={<Icon icon={FileText} />} onClick={() => downloadFile("/customers/export", { q: c.code, cols: "code,name,spend,orders,lastPurchase" }, "khach-hang.xlsx")} />}
            </HStack>
          </HStack>
          {orders.length === 0 ? <EmptyState isCompact title="Chưa có đơn nào" description="Đơn đầu tiên của khách sẽ hiện ở đây." /> : <Table<any> data={orders} columns={orderCols} idKey="id" density="compact" hasHover />}
        </VStack>
      ) : null}

      {tab === "analysis" ? <PhanTich id={id} si={branches.length > 0} branches={brInfo} /> : null}

      {tab === "web" ? (
        accounts.length === 0 ? <EmptyState isCompact icon={<Icon icon={Link2Off} size="lg" />} title="Chưa liên kết tài khoản website" /> :
        <VStack gap={3}>{accounts.map((a: any) => (
          <MetadataList key={a.id} columns={dense ? 1 : 3} label={{ position: "top" }}>
            <MetadataListItem label="Tài khoản website" icon={<Icon icon={Globe} size="sm" />}>{a.email}</MetadataListItem>
            <MetadataListItem label="Đăng ký">{ymd(a.createdAt)}</MetadataListItem>
            <MetadataListItem label="Trạng thái">{a.active ? "Đang hoạt động" : "Đã khoá"}</MetadataListItem>
          </MetadataList>))}
        </VStack>
      ) : null}
      {inPanel ? null : <Text type="supporting">Hoá đơn đã phát hành không sửa được; sai sót xử lý bằng chứng từ điều chỉnh.</Text>}

      <SuaKhachDialog key={`s${c.version}-${odSig}`} isOpen={dlg === "sua"} onOpenChange={(o) => setDlg(o ? "sua" : null)} c={c} onDone={reload} />
      <SoDuDauKyDialog isOpen={dlg === "opening"} onOpenChange={(o) => { if (!o) { setDlg(null); setOpenEdit(null); } }} c={c} entry={openEdit} onDone={reload} />
      <HoanTienDialog isOpen={dlg === "refund"} onOpenChange={(o) => setDlg(o ? "refund" : null)} c={c} maxCredit={availCredit} onDone={reload} />
      <LyDoDialog isOpen={!!openDel} onOpenChange={(o) => { if (!o) setOpenDel(null); }} title="Huỷ chứng từ số dư đầu kỳ" subtitle={openDel ? `${openDel.code} · ${vnd(openDel.absAmount)}` : ""} confirm="Huỷ chứng từ" danger
        onSubmit={async (why) => {
          if (!openDel) return;
          await api(`/customers/${id}/opening-debt/${openDel.kind}/${openDel.id}`, { method: "DELETE", body: { reason: why } });
          toast(`Đã huỷ chứng từ đầu kỳ ${openDel.code}`, "ok");
          setOpenDel(null); reload();
        }}>
        <Banner status="warning" title="Chứng từ sẽ bị huỷ khỏi công nợ" description="Thao tác chỉ thực hiện được khi chứng từ chưa phát sinh thu/hoàn tiền và được ghi nhật ký." collapsible={false} />
      </LyDoDialog>
      <HanMucDialog key={`h${c.version}`} isOpen={dlg === "limit"} onOpenChange={(o) => setDlg(o ? "limit" : null)} c={c} onDone={reload} />
      <ThuTienDialog isOpen={dlg === "thu"} onOpenChange={(o) => setDlg(o ? "thu" : null)} c={c} presetInvoiceIds={preset} onDone={reload} />
      <DieuChinhDialog isOpen={dlg === "adj"} onOpenChange={(o) => { if (!o) { setDlg(null); setAdjPreset(null); } }} c={c} defaultType={adjPreset?.type} defaultAmount={adjPreset?.amount} onDone={reload} />
      <QrDialog isOpen={dlg === "qr"} onOpenChange={(o) => setDlg(o ? "qr" : null)} c={c} branches={brInfo} invoiceIds={preset} onDone={reload} onManual={() => open("thu", preset)} />
      <DieuChinhDiemDialog isOpen={dlg === "diem"} onOpenChange={(o) => setDlg(o ? "diem" : null)} c={{ ...c, points: c.points ?? 0 }} onDone={reload} />
      <GiaRiengDialog isOpen={dlg === "price"} onOpenChange={(o) => setDlg(o ? "price" : null)} d={c} onDone={() => { setPriceJustSaved(true); reload(); }} />
      <RepriceByPriceListDialog isOpen={dlg === "reprice"} onOpenChange={(o) => setDlg(o ? "reprice" : null)} customer={{ id: c.id, name: c.name, code: c.code, groupName: c.groupName, addresses: branches.filter((b) => b.active).map((b) => ({ id: b.id, label: b.label })) }} onDone={reload} />
      <XoaKhachDialog key={`x${c.version}`} isOpen={dlg === "xoa"} onOpenChange={(o) => setDlg(o ? "xoa" : null)} c={c} onChanged={reload} onDeleted={() => { onChanged?.(); if (inPanel) onClose?.(); else navigate("/khach-hang"); }} />
      <LyDoDialog isOpen={dlg === "active"} onOpenChange={(o) => setDlg(o ? "active" : null)} title={c.active ? "Ngừng hoạt động" : "Kích hoạt lại khách"} subtitle={`${c.name} · ${c.code}`} confirm={c.active ? "Ngừng hoạt động" : "Kích hoạt"} minLen={0}
        onSubmit={async () => {
          try { await put(`/customers/${id}`, { version: c.version, active: !c.active }, { silent: true }); }
          catch (e: any) { if (e?.code === "has_open_b2b_documents") await put(`/customers/${id}`, { version: c.version, active: !c.active, confirmOpenDocs: true }); else { toast(e?.message ?? "Có lỗi xảy ra", "error"); throw e; } }
          toast(c.active ? "Đã ngừng khách" : "Đã kích hoạt khách", "ok"); reload();
        }}>
        {c.active ? <Banner status="warning" title="Khách còn báo giá mở hoặc đơn lặp đang chạy sẽ được hỏi lại" description="Ngừng khách không xoá lịch sử; đơn lặp và báo giá nên xử lý trước." collapsible={false} /> : null}
      </LyDoDialog>
      <LyDoDialog isOpen={dlg === "anon"} onOpenChange={(o) => setDlg(o ? "anon" : null)} title="Ẩn danh theo yêu cầu NĐ 13" subtitle={`${c.name} · ${c.code}`} confirm="Ẩn danh" danger
        onSubmit={async (why) => { await post(`/customers/${id}/anonymize`, { version: c.version, reason: why }); toast("Đã ẩn danh hồ sơ", "ok"); reload(); }}>
        <Banner status="warning" title="Không hoàn tác" description="Xoá tên, SĐT, email, địa chỉ; điểm còn lại được huỷ bằng bút toán điều chỉnh. Không ẩn danh được khi khách còn nợ hoặc còn tài khoản website." collapsible={false} />
      </LyDoDialog>
      <ChiNhanhDialog isOpen={editA !== null} onOpenChange={(o) => !o && setEditA(null)} d={c} a={editA?.id ? editA : undefined} onDone={reload} />
      <LienHeDialog isOpen={editC !== null} onOpenChange={(o) => !o && setEditC(null)} d={c} c={editC?.id ? editC : undefined} onDone={reload} />
    </VStack>
  );
}
