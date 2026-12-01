// M9/M10/M12: danh sách hoá đơn kiểu KiotViet (bộ lọc trái, hàng tổng cộng, chọn cột, tìm nâng cao, mở rộng dòng, thao tác hàng loạt).
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Token } from "@astryxdesign/core/Token";
import { Divider } from "@astryxdesign/core/Divider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Popover } from "@astryxdesign/core/Popover";
import { DateRangeInput } from "@astryxdesign/core/DateRangeInput";
import { Table, TableSelectionToolbar, pixel, proportional, useTableRowExpansion, useTableSelection, useTableSelectionState, useTableSortable, useTableSortableState } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { ChevronsUpDown, Columns3, Download, FileUp, ListChecks, Lock, Plus, Printer, Search, SlidersHorizontal } from "lucide-react";
import { Money, MenuBtn, Note, PageTop, SplitLeft, StateBar, StateGate, StatusBadge, useNarrow, viewOptions } from "./kit";
import type { ViewState } from "./kit";
import { hoaDon, num, tongHoaDon } from "./data";
import type { Invoice } from "./data";
import { ChiTietHoaDon } from "./hoadon-detail";

type Row = Invoice;
const TONG: Row = { ma: "TONG", gio: "", khach: "", kenh: "", nguoiBan: "", thuNgan: "", tienHang: tongHoaDon.tienHang, giam: tongHoaDon.giam, canTra: tongHoaDon.canTra, daTra: tongHoaDon.daTra, pttt: "", tt: "Hoàn thành", ca: "" };

const ALL_COLS: { k: string; label: string; on: boolean }[] = [
  { k: "ma", label: "Mã hoá đơn", on: true }, { k: "gio", label: "Thời gian", on: true }, { k: "khach", label: "Khách hàng", on: true }, { k: "kenh", label: "Kênh bán", on: false },
  { k: "nguoiBan", label: "Người bán", on: false }, { k: "thuNgan", label: "Thu ngân", on: false }, { k: "tienHang", label: "Tổng tiền hàng", on: true }, { k: "giam", label: "Giảm giá", on: false },
  { k: "canTra", label: "Khách cần trả", on: true }, { k: "conNo", label: "Còn nợ", on: true }, { k: "pttt", label: "Thanh toán", on: false }, { k: "ca", label: "Ca", on: false }, { k: "tt", label: "Trạng thái", on: true },
];

function FilterBlock({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  return <Collapsible defaultIsOpen={open} trigger={<Text type="label">{title}</Text>}><VStack paddingBlockStart={2}>{children}</VStack></Collapsible>;
}

function LeftFilters({ conNo, setConNo }: { conNo: boolean; setConNo: (v: boolean) => void }) {
  const [time, setTime] = useState("homnay");
  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center"><Text type="label">Bộ lọc</Text><Button label="Xoá lọc" variant="ghost" size="sm" /></HStack>
      <Switch label="Chỉ hiện đơn còn nợ" size="sm" value={conNo} onChange={setConNo} />
      <Divider />
      <FilterBlock title="Thời gian">
        <RadioList label="Thời gian" isLabelHidden size="sm" value={time} onChange={setTime}>
          <RadioListItem value="homnay" label="Hôm nay" /><RadioListItem value="homqua" label="Hôm qua" /><RadioListItem value="tuan" label="Tuần này" /><RadioListItem value="thang" label="Tháng này" /><RadioListItem value="tuychon" label="Tuỳ chọn" />
        </RadioList>
        {time === "tuychon" ? <DateRangeInput label="Khoảng ngày" value={null} onChange={() => {}} placeholder="Chọn khoảng ngày" /> : null}
      </FilterBlock>
      <Divider />
      <FilterBlock title="Kênh bán">
        <CheckboxList label="Kênh bán" isLabelHidden density="compact" value={["quay", "giao"]} onChange={() => {}}>
          <CheckboxListItem value="quay" label="Tại quầy" /><CheckboxListItem value="giao" label="Giao hàng" /><CheckboxListItem value="online" label="Online (website)" />
        </CheckboxList>
      </FilterBlock>
      <Divider />
      <FilterBlock title="Trạng thái">
        <CheckboxList label="Trạng thái" isLabelHidden density="compact" value={["ht", "no"]} onChange={() => {}}>
          <CheckboxListItem value="ht" label="Hoàn thành" /><CheckboxListItem value="no" label="Còn nợ" /><CheckboxListItem value="tra" label="Trả một phần" /><CheckboxListItem value="dc" label="Đã điều chỉnh" /><CheckboxListItem value="huy" label="Đã huỷ" />
        </CheckboxList>
      </FilterBlock>
      <Divider />
      <FilterBlock title="Giao hàng" open={false}>
        <CheckboxList label="Giao hàng" isLabelHidden density="compact" value={[]} onChange={() => {}}>
          <CheckboxListItem value="a" label="Chờ soạn" /><CheckboxListItem value="b" label="Đang giao" /><CheckboxListItem value="c" label="Đã giao" /><CheckboxListItem value="d" label="Giao thất bại" />
        </CheckboxList>
      </FilterBlock>
      <FilterBlock title="Thanh toán" open={false}>
        <CheckboxList label="Thanh toán" isLabelHidden density="compact" value={[]} onChange={() => {}}>
          <CheckboxListItem value="a" label="Tiền mặt" /><CheckboxListItem value="b" label="Chuyển khoản / VietQR" /><CheckboxListItem value="c" label="Thẻ" /><CheckboxListItem value="d" label="Ghi nợ" />
        </CheckboxList>
      </FilterBlock>
      <Divider />
      <Selector label="Thu ngân" size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả thu ngân" }, { value: "lan", label: "Lan" }, { value: "minh", label: "Minh" }]} />
      <Selector label="Người bán" size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả người bán" }, { value: "hai", label: "Hải" }, { value: "lan", label: "Lan" }, { value: "minh", label: "Minh" }]} />
      <Selector label="Ca bán hàng" size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả ca" }, { value: "s", label: "Ca sáng 30/11 (Lan)" }, { value: "t", label: "Ca tối 29/11 (Minh)" }]} />
      <Selector label="Thu khác" size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả" }, { value: "co", label: "Có thu khác" }]} />
      <Divider />
      <Button label="Lưu bộ lọc này" variant="ghost" size="sm" icon={<Icon icon={Plus} />} />
    </VStack>
  );
}

function AdvancedSearch({ onClose }: { onClose: () => void }) {
  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center"><Text type="label">Tìm kiếm nâng cao</Text><Badge variant="neutral" label="Nhập nhiều ô cùng lúc — kết quả khớp tất cả" /></HStack>
        <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
          <TextInput label="Mã hoá đơn" value="HD0001" onChange={() => {}} placeholder="vd HD000123" />
          <TextInput label="Mã / tên hàng" value="Cherry" onChange={() => {}} placeholder="vd CHERRY-MY" />
          <TextInput label="Khách hàng / SĐT" value="" onChange={() => {}} placeholder="Tên, mã KH, SĐT" />
          <TextInput label="Số hoá đơn điện tử" value="" onChange={() => {}} placeholder="Chỉ có khi bật HĐĐT" isDisabled disabledMessage="Chờ pháp lý duyệt phát hành HĐĐT" />
          <TextInput label="Mã vận đơn" value="" onChange={() => {}} placeholder="vd GHN-8842001" />
          <TextInput label="Ghi chú hoá đơn" value="" onChange={() => {}} placeholder="Từ khoá trong ghi chú" />
          <TextInput label="Ghi chú hàng" value="Chọn quả to" onChange={() => {}} placeholder="Ghi chú trên dòng hàng" />
          <Selector label="Công nợ" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả" }, { value: "no", label: "Còn nợ" }, { value: "het", label: "Đã thanh toán đủ" }]} />
        </Grid>
        <HStack gap={2} hAlign="between" wrap="wrap" vAlign="center">
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Text type="supporting" color="secondary">Bộ lọc đã lưu:</Text>
            <Token label="Đơn nợ cuối tuần" size="sm" onRemove={() => {}} />
            <Token label="Đơn giao chưa thu COD" size="sm" onRemove={() => {}} />
          </HStack>
          <HStack gap={2}>
            <Button label="Thu gọn" onClick={onClose} />
            <Button label="Lưu bộ lọc" />
            <Button label="Tìm kiếm" variant="primary" icon={<Icon icon={Search} />} />
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}

function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <VStack gap={0}>
      <Text type="supporting" color="secondary">{label}</Text>
      {value}
      {hint ? <Text type="supporting" color="secondary">{hint}</Text> : null}
    </VStack>
  );
}

export type ListVariant = "list" | "search" | "bulk";

export function HoaDonList({ variant, route, change }: { variant: ListVariant; route: string; change: string }) {
  const narrow = useNarrow();
  const [state, setState] = useState<ViewState>("ok");
  const [adv, setAdv] = useState(variant === "search");
  const [conNo, setConNo] = useState(false);
  const [cols, setCols] = useState(ALL_COLS.filter((c) => c.on).map((c) => c.k));
  const [selected, setSelected] = useState<Set<string>>(new Set(variant === "bulk" ? ["HD000123", "HD000122", "HD000118"] : []));
  const [expanded, setExpanded] = useState<Set<string>>(new Set(variant === "list" ? ["HD000121"] : []));
  const [multi, setMulti] = useState(variant === "bulk");
  const [bulkState, setBulkState] = useState("ok");

  const base = useMemo(() => (conNo ? hoaDon.filter((h) => h.canTra > h.daTra) : hoaDon), [conNo]);
  const { sortedData, sortConfig } = useTableSortableState<Row>({ data: base, defaultSort: [{ sortKey: "gio", direction: "descending" }], comparators: { gio: (a, b) => hoaDon.indexOf(b) - hoaDon.indexOf(a) } });
  const data = [TONG, ...sortedData];
  const sortPlugin = useTableSortable<Row>(sortConfig);
  const { selectionConfig, selectionState } = useTableSelectionState<Row>({ data, idKey: "ma", selectedKeys: selected, setSelectedKeys: setSelected, getIsItemSelectable: (r) => r.ma !== "TONG" });
  const selectionPlugin = useTableSelection<Row>({ ...selectionConfig, getRowLabel: (r) => r.ma });
  const expansion = useTableRowExpansion<Row>({
    expandedKeys: expanded,
    onToggle: (k) => setExpanded((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; }),
    getRowKey: (r) => r.ma, getRowLabel: (r) => r.ma, getIsItemExpandable: (r) => r.ma !== "TONG",
    renderExpanded: (r) => <ChiTietHoaDon inv={r} />, panelVariant: "muted",
  });

  const all: Record<string, TableColumn<Row>> = {
    ma: { key: "ma", header: "Mã hoá đơn", width: pixel(128), sortable: true, renderCell: (r) => r.ma === "TONG" ? <Text weight="bold">Tổng cộng</Text> : <HStack gap={1} vAlign="center"><Text weight="semibold">{r.ma}</Text>{r.khoa ? <Icon icon={Lock} size="sm" color="secondary" label="Kỳ đã khoá" /> : null}</HStack> },
    gio: { key: "gio", header: "Thời gian", width: pixel(120), sortable: true, renderCell: (r) => <Text hasTabularNumbers>{r.gio}</Text> },
    khach: { key: "khach", header: "Khách hàng", width: proportional(1, { minWidth: 150 }), renderCell: (r) => <Text>{r.khach}</Text> },
    kenh: { key: "kenh", header: "Kênh bán", width: pixel(100), renderCell: (r) => <Text>{r.kenh}</Text> },
    nguoiBan: { key: "nguoiBan", header: "Người bán", width: pixel(100), renderCell: (r) => <Text>{r.nguoiBan}</Text> },
    thuNgan: { key: "thuNgan", header: "Thu ngân", width: pixel(100), renderCell: (r) => <Text>{r.thuNgan}</Text> },
    tienHang: { key: "tienHang", header: "Tổng tiền hàng", align: "end", width: pixel(122), sortable: true, renderCell: (r) => <Text hasTabularNumbers weight={r.ma === "TONG" ? "bold" : undefined}>{num(r.tienHang)}</Text> },
    giam: { key: "giam", header: "Giảm giá", align: "end", width: pixel(100), renderCell: (r) => <Text hasTabularNumbers weight={r.ma === "TONG" ? "bold" : undefined}>{num(r.giam)}</Text> },
    canTra: { key: "canTra", header: "Khách cần trả", align: "end", width: pixel(122), sortable: true, renderCell: (r) => <Text hasTabularNumbers weight={r.ma === "TONG" ? "bold" : "semibold"}>{num(r.canTra)}</Text> },
    conNo: { key: "conNo", header: "Còn nợ", align: "end", width: pixel(100), renderCell: (r) => { const n = r.canTra - r.daTra; return n > 0 ? <Text hasTabularNumbers weight="semibold" color="accent">{num(n)}</Text> : <Text color="secondary" hasTabularNumbers>{r.ma === "TONG" ? num(hoaDon.reduce((s, x) => s + x.canTra - x.daTra, 0)) : "0"}</Text>; } },
    pttt: { key: "pttt", header: "Thanh toán", width: pixel(160), renderCell: (r) => <Text>{r.pttt}</Text> },
    ca: { key: "ca", header: "Ca", width: pixel(130), renderCell: (r) => <Text color="secondary">{r.ca}</Text> },
    tt: { key: "tt", header: "Trạng thái", width: pixel(140), renderCell: (r) => (r.ma === "TONG" ? null : <StatusBadge label={r.tt} />) },
  };
  const columns = ALL_COLS.filter((c) => cols.includes(c.k)).map((c) => all[c.k]);

  const colPicker = (
    <Popover placement="below" alignment="end" width={240} content={
      <CheckboxList label="Cột hiển thị" density="compact" value={cols} onChange={setCols}>
        {ALL_COLS.map((c) => <CheckboxListItem key={c.k} value={c.k} label={c.label} isDisabled={c.k === "ma"} />)}
      </CheckboxList>}>
      <Button label="Cột" icon={<Icon icon={Columns3} />} />
    </Popover>
  );

  const selectedCount = selected.size;
  const lan = variant === "bulk" && bulkState === "lan";
  const nhieu = variant === "bulk" && bulkState === "nhieu";
  const ketqua = variant === "bulk" && bulkState === "ketqua";
  const bar = multi && selectedCount > 0 ? (
    <TableSelectionToolbar selection={selectionState} size="md" renderSelectionLabel={(n) => `Đã chọn ${nhieu ? 128 : n} hoá đơn`} clearLabel="Bỏ chọn tất cả"
      startContent={<HStack gap={2} wrap="wrap">
        <MenuBtn label="Xuất file" icon={<Icon icon={Download} />} items={["Xuất danh sách (Excel)", "Xuất chi tiết dòng hàng", "Xuất PDF"]} />
        <Button label="In" icon={<Icon icon={Printer} />} />
        <MenuBtn label="Thao tác khác" items={["Sửa người bán / ghi chú", "Sửa thông tin giao hàng", "Thanh toán cho người giao", "Gửi Zalo", "Huỷ hàng loạt (đề xuất N10, chờ duyệt)", "Phát hành HĐĐT (chờ pháp lý)"]} />
      </HStack>} />
  ) : null;

  const toolbar = (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <TextInput label="Tìm hoá đơn" isLabelHidden value="" onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Theo mã hoá đơn, tên/SĐT khách…" width={narrow ? "100%" : 340} />
      <Button label="Tìm nâng cao" icon={<Icon icon={SlidersHorizontal} />} variant={adv ? "primary" : "secondary"} onClick={() => setAdv(!adv)} />
      {narrow ? <Button label="Bộ lọc" icon={<Icon icon={ListChecks} />} /> : null}
      <HStack gap={2} wrap="wrap" hAlign="end" vAlign="center">
        <MenuBtn label="Tạo mới" variant="primary" icon={<Icon icon={Plus} />} items={["Bán hàng (/pos)", "Hoá đơn bán nhanh", "Trả hàng"]} />
        <Button label="Import (chờ chủ duyệt Q6)" icon={<Icon icon={FileUp} />} isDisabled tooltip="Mặc định không làm — chỉ vẽ khi chủ chọn" />
        <MenuBtn label="Xuất file" icon={<Icon icon={Download} />} items={["Xuất danh sách (Excel)", "Xuất chi tiết dòng hàng"]} />
        <Switch label="Chọn nhiều" size="sm" value={multi} onChange={setMulti} />
        {colPicker}
      </HStack>
    </HStack>
  );

  const kpi = (
    <HStack gap={narrow ? 4 : 8} wrap="wrap" vAlign="start">
      <Kpi label="Số hoá đơn" value={<Text type="large" weight="semibold">{hoaDon.length}</Text>} hint="đang lọc: hôm nay + 2 ngày trước" />
      <Kpi label="Tổng tiền hàng" value={<Money value={tongHoaDon.tienHang} type="large" weight="semibold" />} />
      <Kpi label="Khách đã trả" value={<Money value={tongHoaDon.daTra} type="large" weight="semibold" />} />
      <Kpi label="Còn nợ" value={<HStack gap={2} vAlign="center"><Money value={hoaDon.reduce((s, x) => s + x.canTra - x.daTra, 0)} type="large" weight="semibold" color="accent" /><Button label="Chỉ xem đơn nợ" size="sm" variant="ghost" onClick={() => setConNo(true)} /></HStack>} />
    </HStack>
  );

  const head = (
    <PageTop note={<Note route={route} change={change} />} title="Hoá đơn" actions={<StateBar value={state} onChange={setState} options={viewOptions} />}>
      {toolbar}
      {adv ? <AdvancedSearch onClose={() => setAdv(false)} /> : null}
      {variant === "bulk" ? (
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Text type="supporting" color="secondary">Tình huống chọn:</Text>
          <Selector label="Tình huống chọn" isLabelHidden size="sm" value={bulkState} onChange={(v) => v && setBulkState(v)} options={[{ value: "ok", label: "Chọn bình thường (3 đơn)" }, { value: "lan", label: "Chọn lẫn đơn trả/huỷ" }, { value: "nhieu", label: "Quá 100 đơn" }, { value: "ketqua", label: "Kết quả sau khi chạy" }]} width={260} />
        </HStack>
      ) : null}
    </PageTop>
  );

  const main = (
    <VStack gap={3}>
      {kpi}
      {bar}
      {lan ? <Banner status="warning" title="Có 1 đơn đã huỷ trong phần chọn" description="HD000118 (đã huỷ) sẽ được bỏ qua khi Gửi Zalo / Sửa giao hàng. Các đơn còn lại vẫn chạy." /> : null}
      {nhieu ? <Banner status="error" title="Quá 100 đơn một lần" description="Đã chọn 128 hoá đơn, tối đa 100. Bỏ bớt hoặc chia thành 2 lượt." endContent={<Button label="Chỉ giữ 100 đơn đầu" size="sm" />} /> : null}
      {ketqua ? (
        <Card variant="muted" padding={3}>
          <VStack gap={2}>
            <HStack gap={2} vAlign="center"><Text type="label">Kết quả “Gửi Zalo”:</Text><Badge variant="success" label="2 thành công" /><Badge variant="error" label="1 thất bại" /></HStack>
            <Text type="supporting">HD000123 — đã gửi lúc 10:02 · HD000122 — đã gửi lúc 10:02 · HD000118 — bỏ qua: đơn đã huỷ</Text>
          </VStack>
        </Card>
      ) : null}
      <StateGate state={state} rongTitle="Không có hoá đơn nào khớp bộ lọc" rongDesc="Thử đổi khoảng thời gian, bỏ bớt bộ lọc hoặc xoá từ khoá tìm kiếm." rongAction={<Button label="Xoá bộ lọc" />} quyen="Tài khoản chưa có quyền orders.view. Liên hệ chủ cửa hàng.">
        <Table data={data} columns={columns} idKey="ma" density="balanced" hasHover plugins={multi ? { selection: selectionPlugin, sort: sortPlugin, expansion } : { sort: sortPlugin, expansion }} />
      </StateGate>
    </VStack>
  );

  return (
    <ErpFrame active="/orders">
      <SplitLeft header={head} left={<LeftFilters conNo={conNo} setConNo={setConNo} />} main={main} />
    </ErpFrame>
  );
}

export const HoaDonDs = () => <HoaDonList variant="list" route="/orders (Orders.tsx)" change="SỬA: bộ lọc trái (thời gian, kênh, trạng thái, giao hàng, thanh toán, thu ngân, người bán, ca), hàng Tổng cộng, chọn cột, mở rộng dòng 3 tab; giữ KPI + “Còn nợ” 1 chạm" />;
export const HoaDonTimNangCao = () => <HoaDonList variant="search" route="/orders (ô tìm)" change="MỚI: tìm nâng cao nhiều ô (mã HĐ, hàng, khách/SĐT, mã vận đơn, ghi chú…), lưu bộ lọc" />;
export const HoaDonHangLoat = () => <HoaDonList variant="bulk" route="/orders (chọn nhiều)" change="MỚI: thanh “Đã chọn N” + Xuất file/In/Thao tác khác; cảnh báo lẫn đơn huỷ, quá 100 đơn, kết quả từng đơn" />;
