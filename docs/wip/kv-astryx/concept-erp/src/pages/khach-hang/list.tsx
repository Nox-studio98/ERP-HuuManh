// Màn 1: danh sách khách gộp (một điểm vào). Bố cục KiotViet: bộ lọc trái + bảng + khung chi tiết phải.
import { useMemo, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Token } from "@astryxdesign/core/Token";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, TableSelectionToolbar } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { Grid } from "@astryxdesign/core/Grid";
import { Section } from "@astryxdesign/core/Section";
import { Heading } from "@astryxdesign/core/Heading";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { LayoutPanel } from "@astryxdesign/core/Layout";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Plus, Upload, Download, Columns3, SlidersHorizontal, Search, Users, ListFilter, FolderTree, Ban, UserCog, Mail, Merge } from "lucide-react";
import { KHACH, COUNT, NHOM_OPTIONS } from "./data";
import type { Kh } from "./data";
import { Kpi, KpiRow, Page, PageTitle, TypeBadge, StatusBadge, vnd, useCompact } from "./kit";
import { RetailDetail } from "./retail";
import { SiTomTat } from "./wholesale";
import { ThemKhachDialog, NhapXuatDialog } from "./dialogs";

export type ListState = "ok" | "loading" | "empty" | "error" | "noperm";
type Sort = { sortKey: string; direction: "ascending" | "descending" }[];

function Filters({ f, setF, noDebt = false }: { f: FilterState; setF: (x: FilterState) => void; noDebt?: boolean }) {
  const set = (p: Partial<FilterState>) => setF({ ...f, ...p });
  return (
    <VStack gap={4}>
      <HStack justify="between" vAlign="center"><Heading level={3}>Bộ lọc</Heading><Button label="Xoá lọc" size="sm" variant="ghost" onClick={() => setF(EMPTY)} /></HStack>
      <CheckboxList label="Nhóm khách" value={f.groups} onChange={(v) => set({ groups: v })}>
        {NHOM_OPTIONS.map((g) => <CheckboxListItem key={g} value={g} label={g} />)}
      </CheckboxList>
      {noDebt ? null : <RadioList label="Công nợ" value={f.debt} onChange={(v) => set({ debt: v })}>
        <RadioListItem value="all" label="Tất cả" />
        <RadioListItem value="any" label="Đang nợ" />
        <RadioListItem value="overdue" label="Nợ quá hạn" />
        <RadioListItem value="none" label="Không nợ" />
      </RadioList>}
      <Selector label="Tổng bán 12 tháng" value={f.spend} onChange={(v) => set({ spend: v })} options={[{ value: "all", label: "Tất cả" }, { value: "5", label: "Từ 5 triệu" }, { value: "20", label: "Từ 20 triệu" }, { value: "100", label: "Từ 100 triệu" }]} />
      <Selector label="Mua gần nhất" value={f.last} onChange={(v) => set({ last: v })} options={[{ value: "all", label: "Mọi lúc" }, { value: "30", label: "Trong 30 ngày" }, { value: "90", label: "Quá 90 ngày chưa mua" }]} />
      <Selector label="Khu vực" value={f.area} onChange={(v) => set({ area: v })} hasSearch options={["all", "Ba Đình", "Cầu Giấy", "Đống Đa", "Hoàn Kiếm", "Tây Hồ", "Thanh Xuân"].map((v) => ({ value: v, label: v === "all" ? "Tất cả khu vực" : v }))} />
      <Selector label="Sinh nhật" value={f.bday} onChange={(v) => set({ bday: v })} options={[{ value: "all", label: "Bất kỳ" }, { value: "now", label: "Tháng này (12)" }, { value: "next", label: "Tháng sau (1)" }]} />
      <Selector label="Người phụ trách" value={f.owner} onChange={(v) => set({ owner: v })} options={[{ value: "all", label: "Tất cả" }, { value: "Chủ cửa hàng", label: "Chủ cửa hàng" }, { value: "Phạm Văn Quý", label: "Phạm Văn Quý" }, { value: "Lê Minh Châu", label: "Lê Minh Châu" }]} />
      <RadioList label="Trạng thái" value={f.status} onChange={(v) => set({ status: v })}>
        <RadioListItem value="Đang hoạt động" label="Đang hoạt động" />
        <RadioListItem value="Ngừng hoạt động" label="Ngừng hoạt động" />
        <RadioListItem value="Đã ẩn danh" label="Đã ẩn danh (NĐ 13)" />
        <RadioListItem value="all" label="Tất cả" />
      </RadioList>
    </VStack>
  );
}
type FilterState = { groups: string[]; debt: string; spend: string; last: string; area: string; bday: string; owner: string; status: string };
const EMPTY: FilterState = { groups: [], debt: "all", spend: "all", last: "all", area: "all", bday: "all", owner: "all", status: "Đang hoạt động" };

const ALL_COLS = ["code", "name", "group", "phone", "area", "owner", "sales", "debt", "last", "points", "status"];

export function KhachList({ initialState = "ok", initialTab = "all", preselect = [], openId = null, initialDialog = null, dupDemo = false }: { dupDemo?: boolean; initialState?: ListState; initialTab?: string; preselect?: string[]; openId?: string | null; initialDialog?: "add" | "add-si" | "nhap" | "xuat" | "cot" | null }) {
  const compact = useCompact();
  const [state, setState] = useState<ListState>(initialState);
  const [tab, setTab] = useState(initialTab);
  const [q, setQ] = useState("");
  const [adv, setAdv] = useState(false);
  const [f, setF] = useState<FilterState>(EMPTY);
  const [sort, setSort] = useState<Sort>([{ sortKey: "sales", direction: "descending" }]);
  const [sel, setSel] = useState<Set<string>>(new Set(preselect));
  const [open, setOpen] = useState<string | null>(openId);
  const [showFilter, setShowFilter] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [dlg, setDlg] = useState<string | null>(initialDialog);
  const noDebt = state === "noperm";

  const rows = useMemo(() => {
    let r = KHACH.filter((k) => (tab === "all" ? true : k.type === (tab === "retail" ? "retail" : "b2b")));
    if (q) r = r.filter((k) => (k.code + k.name + k.phone).toLowerCase().includes(q.toLowerCase()));
    if (f.groups.length) r = r.filter((k) => f.groups.includes(k.group));
    if (f.debt === "any") r = r.filter((k) => k.debt > 0);
    if (f.debt === "overdue") r = r.filter((k) => k.overdue > 0);
    if (f.debt === "none") r = r.filter((k) => k.debt === 0);
    if (f.spend !== "all") r = r.filter((k) => k.sales >= Number(f.spend) * 1000000);
    if (f.area !== "all") r = r.filter((k) => k.area === f.area);
    if (f.owner !== "all") r = r.filter((k) => k.owner === f.owner);
    if (f.status !== "all") r = r.filter((k) => k.status === f.status);
    for (const s of [...sort].reverse()) {
      const key = s.sortKey as keyof Kh;
      r = [...r].sort((a, b) => ((a[key] as number | string) > (b[key] as number | string) ? 1 : -1) * (s.direction === "ascending" ? 1 : -1));
    }
    return r;
  }, [tab, q, f, sort]);

  const { selectionConfig, selectionState } = useTableSelectionState<Kh>({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel });
  const selection = useTableSelection<Kh>({ ...selectionConfig, getRowLabel: (k: Kh) => k.name, hasRowHighlight: false });
  const sortable = useTableSortable<Kh>({ sort, onSortChange: (s) => setSort(s as Sort), allowUnsortedState: true });

  const detailOpen = open !== null && !compact;
  const cols: Record<string, TableColumn<Kh>> = {
    code: { key: "code", header: "Mã khách", width: pixel(100), sortable: true, renderCell: (k: Kh) => <Text type="supporting">{k.code}</Text> },
    name: { key: "name", header: "Tên khách", width: proportional(2, { minWidth: 200 }), sortable: true, renderCell: (k: Kh) => (
      <HStack gap={2} vAlign="center"><Button label={k.name} variant="ghost" size="sm" onClick={() => setOpen(k.id)} /><TypeBadge type={k.type} /></HStack>) },
    group: { key: "group", header: "Nhóm", width: pixel(136), sortable: true },
    phone: { key: "phone", header: "Điện thoại", width: pixel(130) },
    area: { key: "area", header: "Khu vực", width: pixel(110), sortable: true },
    owner: { key: "owner", header: "Phụ trách", width: pixel(130) },
    sales: { key: "sales", header: "Tổng bán", align: "end", width: pixel(126), sortable: true, renderCell: (k: Kh) => <Text hasTabularNumbers>{vnd(k.sales)}</Text> },
    debt: { key: "debt", header: "Nợ hiện tại", align: "end", width: pixel(150), sortable: true, renderCell: (k: Kh) => k.overdue ? <Badge label={vnd(k.debt)} variant="error" /> : k.debt ? <Text hasTabularNumbers>{vnd(k.debt)}</Text> : <Text hasTabularNumbers color="secondary">0 ₫</Text> },
    last: { key: "last", header: "Mua cuối", width: pixel(108), sortable: true },
    points: { key: "points", header: "Điểm", align: "end", width: pixel(80), sortable: true, renderCell: (k: Kh) => <Text hasTabularNumbers>{k.points || "—"}</Text> },
    status: { key: "status", header: "Trạng thái", width: pixel(140), renderCell: (k: Kh) => <StatusBadge s={k.status} /> },
  };
  const visible = detailOpen ? ["name", "debt", "sales"] : ALL_COLS.filter((c) => (noDebt ? c !== "debt" : true)).filter((c) => !["phone", "area", "owner", "points", "status"].includes(c));
  const columns = visible.map((c) => cols[c]);
  const chips = [...f.groups.map((g) => ({ k: "g" + g, label: `Nhóm: ${g}`, rm: () => setF({ ...f, groups: f.groups.filter((x) => x !== g) }) })),
    ...(f.debt !== "all" ? [{ k: "d", label: `Công nợ: ${({ any: "Đang nợ", overdue: "Quá hạn", none: "Không nợ" } as Record<string, string>)[f.debt]}`, rm: () => setF({ ...f, debt: "all" }) }] : []),
    ...(f.area !== "all" ? [{ k: "a", label: `Khu vực: ${f.area}`, rm: () => setF({ ...f, area: "all" }) }] : [])];

  const tabs = (
    <TabList value={tab} onChange={setTab} size="sm" hasDivider>
      <Tab value="all" label={compact ? `Tất cả ${COUNT.all.toLocaleString("vi-VN")}` : "Tất cả"} endContent={compact ? undefined : <Badge label={COUNT.all.toLocaleString("vi-VN")} />} />
      <Tab value="retail" label={compact ? `Lẻ ${COUNT.retail.toLocaleString("vi-VN")}` : "Khách lẻ"} endContent={compact ? undefined : <Badge label={COUNT.retail.toLocaleString("vi-VN")} />} />
      <Tab value="b2b" label={compact ? `Sỉ ${COUNT.b2b}` : "Khách sỉ"} endContent={compact ? undefined : <Badge label={String(COUNT.b2b)} />} />
    </TabList>
  );

  const actions = (
    <>
      {compact ? null : <Button label="Nhập file" size="sm" icon={<Icon icon={Upload} />} onClick={() => setDlg("nhap")} />}
      {compact ? null : <Button label="Xuất file" size="sm" icon={<Icon icon={Download} />} onClick={() => setDlg("xuat")} />}
      {compact ? null : <Button label="Cột" size="sm" icon={<Icon icon={Columns3} />} onClick={() => setDlg("cot")} />}
      <Button label="Thêm khách" variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setDlg("add")} />
    </>
  );

  const body = (() => {
    if (state === "loading")
      return (
        <VStack gap={2} role="status" aria-label="Đang tải danh sách khách">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} width="100%" height={44} index={i} />)}
        </VStack>
      );
    if (state === "error")
      return <Banner status="error" title="Không tải được danh sách khách" description="Máy chủ không phản hồi (mã 503). Dữ liệu đang xem là bản cũ; thử lại sau ít giây." endContent={<Button label="Tải lại" size="sm" onClick={() => setState("ok")} />} collapsible={false} />;
    if (state === "empty")
      return <EmptyState icon={<Icon icon={Users} size="lg" />} title="Chưa có khách hàng" description="Thêm khách đầu tiên hoặc nhập danh sách từ file Excel (khách lẻ kèm điểm đầu kỳ, khách sỉ kèm chi nhánh giao)." actions={<><Button label="Thêm khách" variant="primary" onClick={() => setDlg("add")} /><Button label="Nhập từ Excel" onClick={() => setDlg("nhap")} /></>} />;
    if (rows.length === 0)
      return <EmptyState icon={<Icon icon={Search} size="lg" />} title="Không có khách khớp bộ lọc" description="Thử bỏ bớt điều kiện hoặc tìm theo số điện thoại." actions={<Button label="Xoá lọc" onClick={() => { setF(EMPTY); setQ(""); }} />} />;
    if (compact)
      return (
        <List hasDividers edge="bleed">
          {rows.map((k) => (
            <Item key={k.id} label={k.name} description={`${k.code} · ${k.group}${!noDebt && k.debt ? ` · nợ ${vnd(k.debt)}` : ""}`}
              startContent={<TypeBadge type={k.type} />} endContent={<Text type="supporting">{k.last.slice(0, 5)}</Text>} onClick={() => setOpen(k.id)} />
          ))}
        </List>
      );
    return (
      <VStack gap={2}>
        {selectionState.hasSelection ? (
          <TableSelectionToolbar selection={selectionState} renderSelectionLabel={(n) => `Đã chọn ${n} khách`} clearLabel="Bỏ chọn"
            startContent={<>
              <Button label="Gán nhóm" icon={<Icon icon={FolderTree} />} />
              <Button label="Đổi người phụ trách" icon={<Icon icon={UserCog} />} />
              <Button label="Gửi ưu đãi" icon={<Icon icon={Mail} />} />
              <Button label="Gộp" icon={<Icon icon={Merge} />} href="#khach-hang-gop-trung" />
              <Button label="Ngừng hoạt động" icon={<Icon icon={Ban} />} />
              <Button label="Xuất" icon={<Icon icon={Download} />} onClick={() => setDlg("xuat")} />
            </>} />
        ) : null}
        <Table<Kh> data={rows} columns={columns} idKey="id" density="compact" hasHover plugins={{ selection, sortable }} rowCount={COUNT.all} />
        <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
          <Text type="supporting">Hiển thị {rows.length} trên {tab === "all" ? COUNT.all.toLocaleString("vi-VN") : tab === "retail" ? COUNT.retail.toLocaleString("vi-VN") : COUNT.b2b} khách</Text>
          <Pagination label="Trang" variant="compact" size="sm" page={1} totalPages={72} onChange={() => {}} />
        </HStack>
      </VStack>
    );
  })();

  const openK = KHACH.find((k) => k.id === open);
  const endPanel = detailOpen && openK ? (
    <LayoutPanel hasDivider padding={0} width={460} label="Chi tiết khách">
      {openK.type === "retail" ? <RetailDetail id={openK.id} inPanel onClose={() => setOpen(null)} /> : <SiTomTat onClose={() => setOpen(null)} />}
    </LayoutPanel>
  ) : undefined;
  const startPanel = !compact && showFilter && !detailOpen ? (
    <LayoutPanel hasDivider width={248} padding={4} label="Bộ lọc khách"><Filters f={f} setF={setF} noDebt={noDebt} /></LayoutPanel>
  ) : undefined;

  return (
    <Page header={
      <VStack gap={2}>
        <PageTitle title="Khách hàng" dep="/retail-customers + /customers · MỚI: một điểm vào cho khách lẻ và khách sỉ (tab loại, lọc trái, cột, hàng loạt)" actions={actions} />
        {tabs}
      </VStack>
    } start={startPanel} end={endPanel}>
      <VStack gap={3}>
        {noDebt ? <Banner status="info" title="Bạn chưa có quyền xem công nợ (debt.view)" description="Cột Nợ, thẻ nợ và bộ lọc công nợ được ẩn. SĐT hiện đã che nếu thiếu customers.view_pii." collapsible={false} /> : (
          <KpiRow>
            <Kpi label="Số khách" value={COUNT.all.toLocaleString("vi-VN")} sub={`${COUNT.retail.toLocaleString("vi-VN")} lẻ · ${COUNT.b2b} sỉ`} />
            <Kpi label="Tổng bán 12 tháng" value={vnd(1284650000)} sub="Đã trừ trả, gồm thuế" />
            <Kpi label="Công nợ phải thu" value={vnd(41205000)} sub="9 khách đang nợ" tone="warning" />
            <Kpi label="Nợ quá hạn" value={vnd(24150000)} sub="3 khách quá hạn" tone="error" />
          </KpiRow>
        )}
        <HStack gap={2} wrap="wrap" vAlign="center">
          <VStack width={compact ? "100%" : 380}><TextInput label="Tìm khách" isLabelHidden size="sm" type="search" startIcon={<Icon icon={Search} />} value={q} onChange={setQ} placeholder="Tìm theo mã, tên, SĐT, MST (F3)" hasClear /></VStack>
          <Button label={adv ? "Thu gọn tìm nâng cao" : "Tìm nâng cao"} size="sm" variant="ghost" icon={<Icon icon={ListFilter} />} onClick={() => setAdv(!adv)} />
          {compact ? <Button label="Lọc" size="sm" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} /> : null}
          {!compact && (detailOpen || !showFilter) ? <Button label="Bộ lọc" size="sm" icon={<Icon icon={SlidersHorizontal} />} onClick={() => { setOpen(null); setShowFilter(true); }} /> : null}
          {!compact && !detailOpen && showFilter ? <IconButton label="Ẩn bộ lọc" tooltip="Ẩn bộ lọc" icon={<Icon icon={SlidersHorizontal} />} size="sm" variant="ghost" onClick={() => setShowFilter(false)} /> : null}
          {chips.map((c) => <Token key={c.k} label={c.label} size="sm" onRemove={c.rm} />)}
          
        </HStack>
        {adv ? (
          <Section variant="muted" padding={3}>
            <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
              <TextInput label="Mã khách" size="sm" value="" onChange={() => {}} placeholder="KH-0007" />
              <TextInput label="Tên khách" size="sm" value="" onChange={() => {}} />
              <TextInput label="Số điện thoại" size="sm" value="" onChange={() => {}} />
              <TextInput label="Mã số thuế" size="sm" value="" onChange={() => {}} />
              <TextInput label="Địa chỉ" size="sm" value="" onChange={() => {}} />
              <TextInput label="Mã chi nhánh giao" size="sm" value="" onChange={() => {}} placeholder="KH-0007-CN01" />
              <TextInput label="Email" size="sm" value="" onChange={() => {}} />
              <VStack vAlign="end"><Button label="Tìm" variant="primary" size="sm" /></VStack>
            </Grid>
          </Section>
        ) : null}
        {body}
        <HStack gap={2} wrap="wrap" vAlign="center"><Text type="supporting">Xem thử trạng thái:</Text><SegmentedControl label="Xem thử trạng thái màn" size="sm" value={state} onChange={(v) => setState(v as ListState)}>
            <SegmentedControlItem value="ok" label="Bình thường" /><SegmentedControlItem value="loading" label="Đang tải" /><SegmentedControlItem value="empty" label="Rỗng" /><SegmentedControlItem value="error" label="Lỗi" /><SegmentedControlItem value="noperm" label="Không quyền nợ" />
          </SegmentedControl></HStack>
      </VStack>
      <BottomSheet isOpen={sheet} onOpenChange={setSheet} label="Bộ lọc khách" height="tall" padding={4}>
        <VStack gap={4}><Filters f={f} setF={setF} noDebt={noDebt} /><Button label={`Xem ${rows.length} khách`} variant="primary" onClick={() => setSheet(false)} /></VStack>
      </BottomSheet>
      {compact && openK ? (
        <BottomSheet isOpen onOpenChange={() => setOpen(null)} label="Chi tiết khách" height="tall" padding={4}>
          {openK.type === "retail" ? <RetailDetail id={openK.id} onClose={() => setOpen(null)} /> : <SiTomTat onClose={() => setOpen(null)} />}
        </BottomSheet>
      ) : null}
      <ThemKhachDialog isOpen={dlg === "add" || dlg === "add-si"} onOpenChange={(o) => setDlg(o ? "add" : null)} initialType={initialDialog === "add-si" ? "b2b" : "retail"} dupDemo={dupDemo} />
      <NhapXuatDialog kind="nhap" isOpen={dlg === "nhap"} onOpenChange={(o) => setDlg(o ? "nhap" : null)} />
      <NhapXuatDialog kind="xuat" isOpen={dlg === "xuat"} onOpenChange={(o) => setDlg(o ? "xuat" : null)} />
      <NhapXuatDialog kind="cot" isOpen={dlg === "cot"} onOpenChange={(o) => setDlg(o ? "cot" : null)} />
    </Page>
  );
}
