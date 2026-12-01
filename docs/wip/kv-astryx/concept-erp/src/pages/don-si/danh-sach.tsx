import { useMemo, useState, type ReactNode } from "react";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, useTableSortableState, useTableRowExpansion, TableSelectionToolbar } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Token } from "@astryxdesign/core/Token";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Settings2, Plus, ImageUp, FileSpreadsheet, MessageSquareText, Printer, Send, Merge, CalendarClock, Download, ScanLine, ListChecks } from "lucide-react";
import { DON, KHACH, tongDon, vnd, type Don } from "./data";
import { Cong, Kpi, KpiRow, Loc, Nhom, NhanTT, Tien, Trang, useNhoGon, useXem } from "./kit";

type Dong = Record<string, unknown> & { id: string; khach: string; cn: string; ngay: string; gio: string; tt: Don["tt"]; tong: number; daThu: number; no: number; hd: string; quaHan: number; d: Don };
const dong = (d: Don): Dong => {
  const tong = tongDon(d.lines).tong;
  const huy = d.tt === "huy";
  return { id: d.id, khach: d.khach, cn: d.cn, ngay: d.ngayGiao, gio: d.gio, tt: d.tt, tong, daThu: d.daThu, no: huy ? 0 : d.hd ? tong - d.daThu : 0, hd: d.hd ?? "—", quaHan: d.quaHan ?? 0, d };
};

function ChiTietDong({ r }: { r: Dong }) {
  const [t, setT] = useState("tt");
  const d = r.d;
  const so = tongDon(d.lines);
  return (
    <VStack gap={3} padding={3}>
      <TabList value={t} onChange={setT} hasDivider>
        <Tab value="tt" label="Thông tin" />
        <Tab value="gh" label="Phiếu giao" />
        <Tab value="hd" label="Hoá đơn & thu tiền" />
        <Tab value="ls" label="Lịch sử" />
      </TabList>
      {t === "tt" && (
        <HStack gap={6} wrap="wrap" align="start">
          <MetadataList columns="single" label={{ position: "start", width: 128 }}>
            <MetadataListItem label="Khách mẹ">{d.khach} · {d.khachMa}</MetadataListItem>
            <MetadataListItem label="Chi nhánh giao">{d.cn} · {d.cnMa}</MetadataListItem>
            <MetadataListItem label="Ngày, khung giờ">{d.ngayGiao} · {d.gio}</MetadataListItem>
            <MetadataListItem label="Người phụ trách">{d.nguoi}</MetadataListItem>
            <MetadataListItem label="Ghi chú">{d.ghi ?? "—"}</MetadataListItem>
          </MetadataList>
          <MetadataList columns="single" label={{ position: "start", width: 128 }}>
            <MetadataListItem label="Tiền hàng">{vnd(so.tien)}</MetadataListItem>
            <MetadataListItem label="Thuế GTGT">{vnd(so.thue)}</MetadataListItem>
            <MetadataListItem label="Tổng cộng">{vnd(so.tong)}</MetadataListItem>
            <MetadataListItem label="Số dòng hàng">{d.lines.length} dòng</MetadataListItem>
          </MetadataList>
        </HStack>
      )}
      {t === "gh" && <Text>Phiếu giao GH-20261201-0003 · {d.cn} · {d.tt === "da-giao" ? "Đã giao đủ" : "Chưa giao"}</Text>}
      {t === "hd" && <Text>{d.hd ? `Hoá đơn ${d.hd} · hạn thanh toán ${d.hanNo} · đã thu ${vnd(d.daThu)}` : "Chưa lập hoá đơn (lập khi giao xong)"}</Text>}
      {t === "ls" && <Text>30/11 08:14 Lan tạo đơn · 30/11 08:20 Hệ thống giữ lô FEFO · 30/11 09:02 Xác nhận</Text>}
      <HStack gap={2} wrap="wrap">
        <Button label="Mở đơn" variant="primary" size="sm" href="#don-si-chi-tiet" />
        <Button label="In phiếu soạn" size="sm" icon={<Printer size={16} />} />
        <Button label="Gửi Zalo" size="sm" icon={<Send size={16} />} href="#don-si-zalo" />
        <Button label="Sao chép đơn" size="sm" href="#don-si-tao-don" />
      </HStack>
    </VStack>
  );
}

const COT_TEN: [string, string][] = [["id", "Mã đơn"], ["khach", "Khách / Chi nhánh"], ["ngay", "Ngày giao"], ["gio", "Khung giờ"], ["tt", "Trạng thái"], ["tong", "Tổng tiền"], ["daThu", "Đã thu"], ["no", "Còn nợ"], ["hd", "Hoá đơn"]];

function BangDon({ rows, cot, gom }: { rows: Dong[]; cot: string[]; gom: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set(["DS-20261130-0011"]));
  const [mo, setMo] = useState<Set<string>>(new Set(["DS-20261130-0012"]));
  const { selectionConfig, selectionState } = useTableSelectionState<Dong>({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel }) as any;
  const selection = useTableSelection<Dong>(selectionConfig);
  const { sortedData, sortConfig } = useTableSortableState<Dong>({ data: rows, defaultSort: gom ? [{ sortKey: "khach", direction: "ascending" }] : [{ sortKey: "id", direction: "descending" }] });
  const sort = useTableSortable<Dong>(sortConfig);
  const expansion = useTableRowExpansion<Dong>({
    expandedKeys: mo, getRowKey: (r) => r.id, getRowLabel: (r) => r.id, hasRowClickExpansion: true, panelVariant: "muted",
    onToggle: (k) => setMo((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; }),
    renderExpanded: (r) => <ChiTietDong r={r} />,
  });
  const all: TableColumn<Dong>[] = [
    { key: "id", header: "Mã đơn", sortable: true, width: pixel(142), renderCell: (r) => <Text weight="semibold">{r.id}</Text> },
    { key: "khach", header: "Khách / Chi nhánh", sortable: true, width: proportional(2, { minWidth: 140 }), renderCell: (r) => <VStack gap={0}><Text maxLines={1}>{r.khach}</Text><Text type="supporting" size="xsm">{r.cn}</Text></VStack> },
    { key: "ngay", header: "Ngày giao", sortable: true, width: pixel(92) },
    { key: "gio", header: "Khung giờ", width: pixel(116) },
    { key: "tt", header: "Trạng thái", width: pixel(116), renderCell: (r) => <NhanTT tt={r.tt} /> },
    { key: "tong", header: "Tổng tiền", align: "end", sortable: true, width: pixel(110), renderCell: (r) => <Tien v={vnd(r.tong)} /> },
    { key: "daThu", header: "Đã thu", align: "end", width: pixel(100), renderCell: (r) => <Tien v={r.hd === "—" ? "—" : vnd(r.daThu)} /> },
    { key: "no", header: "Còn nợ", align: "end", sortable: true, width: pixel(150), renderCell: (r) => (
      <HStack gap={1} justify="end" align="center">{r.quaHan > 0 ? <Badge variant="error" label={`Quá hạn ${r.quaHan} ngày`} /> : null}<Tien v={r.no ? vnd(r.no) : "—"} bold={!!r.no} /></HStack>) },
    { key: "hd", header: "Hoá đơn", width: pixel(104) },
  ];
  const columns = all.filter((c) => cot.includes(c.key));
  return (
    <VStack gap={2}>
      <TableSelectionToolbar selection={selectionState} label="Thao tác hàng loạt" renderSelectionLabel={(n) => `Đã chọn ${n} đơn`} clearLabel="Bỏ chọn"
        startContent={<HStack gap={1} wrap="wrap">
          <Button label="Soạn hàng" size="sm" icon={<ListChecks size={16} />} />
          <Button label="In phiếu soạn tổng" size="sm" icon={<Printer size={16} />} />
          <Button label="Gửi Zalo" size="sm" icon={<Send size={16} />} />
          <Button label="Gộp đơn" size="sm" icon={<Merge size={16} />} />
          <Button label="Đổi ngày giao" size="sm" icon={<CalendarClock size={16} />} />
          <DropdownMenu button={{ label: "Xuất file", size: "sm", icon: <Download size={16} /> }} items={[{ label: "Xuất tổng quan (1 dòng/đơn)" }, { label: "Xuất chi tiết (từng dòng hàng, thuế, lô)" }]} />
        </HStack>} />
      <Table<Dong> data={sortedData} columns={columns} idKey="id" density="compact" hasHover textOverflow="truncate" plugins={{ selection, sort, expansion }} emptyState={<Text>Không có đơn khớp bộ lọc</Text>} />
    </VStack>
  );
}

function TheDon({ r }: { r: Dong }) {
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <HStack justify="between" align="center"><Text weight="semibold">{r.id}</Text><NhanTT tt={r.tt} /></HStack>
        <Text maxLines={1}>{r.khach}</Text>
        <Text type="supporting" size="xsm">{r.cn} · {r.ngay} · {r.gio}</Text>
        <HStack justify="between" align="end">
          <VStack gap={0}><Text type="supporting" size="xsm">Tổng tiền</Text><Text hasTabularNumbers weight="semibold">{vnd(r.tong)}</Text></VStack>
          <VStack gap={0} align="end"><Text type="supporting" size="xsm">Còn nợ</Text>{r.quaHan > 0 ? <Badge variant="error" label={`Quá hạn · ${vnd(r.no)}`} /> : <Text hasTabularNumbers>{r.no ? vnd(r.no) : "—"}</Text>}</VStack>
        </HStack>
      </VStack>
    </Card>
  );
}

export function DanhSach({ dau = "ok", quyenTao = true }: { dau?: "ok" | "tai" | "rong" | "loi" | "quyen"; quyenTao?: boolean }) {
  const nho = useNhoGon();
  const [x, xem] = useXem(dau);
  const [cot, setCot] = useState(COT_TEN.map((c) => c[0]).filter((k) => k !== "gio" && k !== "hd"));
  const [gom, setGom] = useState("phang");
  const [tim, setTim] = useState("");
  const rows = useMemo(() => DON.map(dong), []);
  const tongNo = rows.reduce((a, r) => a + r.no, 0);
  const quaHan = rows.filter((r) => r.quaHan > 0).reduce((a, r) => a + r.no, 0);

  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Thời gian"><Selector label="Thời gian" isLabelHidden value="thang" onChange={() => {}} options={[{ value: "thang", label: "Tháng này (11/2026)" }, { value: "tuan", label: "Tuần này" }, { value: "hom-nay", label: "Hôm nay" }, { value: "tuy", label: "Tuỳ chọn…" }]} /></Nhom>
      <Nhom tieuDe="Khách mẹ"><Selector label="Khách mẹ" isLabelHidden hasSearch value="" onChange={() => {}} placeholder="Tất cả khách" options={[{ value: "KH-0007", label: "KH-0007 · Nhà hàng Sen Hồ Tây" }, { value: "KH-0003", label: "KH-0003 · Chuỗi cà phê Góc Phố" }, { value: "KH-0015", label: "KH-0015 · Trường MN Hoa Sen" }]} /></Nhom>
      <Nhom tieuDe="Chi nhánh giao"><Loc label="Chi nhánh giao" dau={["cn01", "cn02", "cn03"]} ds={[["cn01", "CN01 Quảng An"], ["cn02", "CN02 Lạc Long Quân"], ["cn03", "CN03 Trần Thái Tông"]]} /></Nhom>
      <Nhom tieuDe="Trạng thái"><Loc label="Trạng thái" dau={["xac-nhan", "dang-soan"]} ds={[["moi", "Mới"], ["xac-nhan", "Đã xác nhận"], ["dang-soan", "Đang soạn"], ["dang-giao", "Đang giao"], ["da-giao", "Đã giao"], ["cho-hang", "Chờ hàng về"], ["huy", "Đã huỷ"]]} /></Nhom>
      <Nhom tieuDe="Thanh toán"><Loc label="Thanh toán" ds={[["chua", "Chưa thu"], ["mot-phan", "Thu một phần"], ["du", "Đã thu đủ"], ["qua-han", "Quá hạn"]]} /></Nhom>
      <Nhom tieuDe="Khung giờ giao"><Loc label="Khung giờ" ds={[["s", "06:00–08:00"], ["s2", "08:00–10:00"], ["c", "14:00–16:00"]]} /></Nhom>
      <Nhom tieuDe="Người phụ trách"><Selector label="Người phụ trách" isLabelHidden value="" onChange={() => {}} placeholder="Tất cả" options={[{ value: "lan", label: "Lan (kinh doanh)" }, { value: "hoa", label: "Hoà (kinh doanh)" }]} /></Nhom>
    </VStack>
  );

  const actions = (
    <HStack gap={2} wrap="wrap">
      {!nho && <DropdownMenu button={{ label: "Chọn cột", icon: <Settings2 size={16} /> }} items={COT_TEN.map(([k, t]) => ({ label: t, hasCloseOnSelect: false, endContent: <Text type="supporting">{cot.includes(k) ? "Hiện" : "Ẩn"}</Text>, onClick: () => setCot((c) => (c.includes(k) ? c.filter((z) => z !== k) : [...c, k])) }))} />}
      <DropdownMenu button={{ label: "Nhập hàng loạt", icon: <ImageUp size={16} /> }} items={[
        { label: "Từ ảnh bảng đặt hàng (AI đọc)", icon: <ImageUp size={16} />, href: "#don-si-nhap-loat-1" },
        { label: "Từ tin nhắn Zalo", icon: <MessageSquareText size={16} />, href: "#don-si-nhap-loat-1" },
        { label: "Từ file Excel", icon: <FileSpreadsheet size={16} />, href: "#don-si-nhap-loat-1" }]} />
      {quyenTao ? <Button label="Tạo đơn" variant="primary" icon={<Plus size={16} />} href="#don-si-tao-don" /> : null}
    </HStack>
  );

  return (
    <Trang active="/b2b-orders" title="Đơn bán sỉ" xem={xem} actions={actions} loc={loc}
      base="/b2b-orders · SỬA: danh sách như “Hoá đơn” KiotViet (lọc trái nhiều mức, tìm nâng cao, chọn cột, hàng loạt) · MỚI: cột Đã thu / Còn nợ + chip Quá hạn, gom theo khách mẹ, lọc chi nhánh và khung giờ">
      <Cong x={x} rongTitle="Chưa có đơn sỉ" rongMoTa="Tạo đơn đầu tiên hoặc nhập hàng loạt từ ảnh, tin nhắn Zalo, Excel." rongNut={quyenTao ? <Button label="Tạo đơn" variant="primary" href="#don-si-tao-don" /> : undefined}>
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" align="center">
            <StackW><TextInput label="Tìm đơn" isLabelHidden hasClear startIcon="search" value={tim} onChange={setTim} width="100%" placeholder="Tìm mã đơn, mã/tên hàng, mã/SĐT khách, mã chi nhánh, số HĐ, ghi chú…" /></StackW>
            {!nho && <IconButton label="Quét mã đơn" icon={<ScanLine size={16} />} tooltip="Quét mã vạch phiếu" />}
          </HStack>
          <HStack gap={1} wrap="wrap" align="center">
            <Text type="supporting" size="xsm">Đang lọc:</Text>
            <Token label="Tháng 11/2026" size="sm" onRemove={() => {}} />
            <Token label="3 chi nhánh KH-0007" size="sm" onRemove={() => {}} />
            <Token label="Đã xác nhận, Đang soạn" size="sm" onRemove={() => {}} />
            {!nho && <HStack gap={1} align="center"><Text type="supporting" size="xsm">· Phím tắt:</Text><Kbd keys="F3" /><Text type="supporting" size="xsm">tìm</Text><Kbd keys="F9" /><Text type="supporting" size="xsm">tạo đơn</Text></HStack>}
          </HStack>
          <KpiRow min={nho ? 150 : 200}>
            <Kpi nhan="Số đơn" gia={String(rows.length)} ghi="trong tháng 11/2026" />
            <Kpi nhan="Giá trị đơn" gia={vnd(rows.filter((r) => r.tt !== "huy").reduce((a, r) => a + r.tong, 0))} />
            <Kpi nhan="Còn phải thu từ các đơn này" gia={vnd(tongNo)} ghi="theo hoá đơn đã lập" />
            <Kpi nhan="Quá hạn" gia={vnd(quaHan)} ghi="2 hoá đơn" />
          </KpiRow>
          <SegmentedControl label="Cách xem" value={gom} onChange={setGom} size="sm">
            <SegmentedControlItem value="phang" label="Từng đơn" />
            <SegmentedControlItem value="khach" label="Gom theo khách mẹ" />
          </SegmentedControl>
          {gom === "khach" && !nho && (
            <KpiRow min={260}>
              <Kpi nhan={`${KHACH.ma} · ${KHACH.ten}`} gia={`Dư nợ chung ${vnd(KHACH.duNo)}`} ghi={`Hạn mức ${vnd(KHACH.hanMuc)} · còn ${vnd(KHACH.hanMuc - KHACH.duNo)} · 3 chi nhánh`} />
              <Kpi nhan="KH-0003 · Chuỗi cà phê Góc Phố" gia="Dư nợ chung 41.800.000 ₫" ghi="Vượt hạn mức 40.000.000 ₫ · 4 chi nhánh" />
              <Kpi nhan="KH-0015 · Trường MN Hoa Sen" gia="Dư nợ chung 2.460.000 ₫" ghi="Hạn mức 10.000.000 ₫ · 1 chi nhánh" />
            </KpiRow>
          )}
          {nho ? <VStack gap={2}>{rows.map((r) => <TheDon key={r.id} r={r} />)}<Text type="supporting" size="xsm">Nhấn giữ một thẻ để chọn nhiều đơn và soạn hàng loạt.</Text></VStack>
            : <BangDon rows={rows} cot={cot} gom={gom === "khach"} />}
        </VStack>
      </Cong>
    </Trang>
  );
}
const StackW = ({ children }: { children: ReactNode }) => <VStack width="100%" maxWidth={720}>{children}</VStack>;
export const DanhSachRong = () => <DanhSach dau="rong" />;
export const DanhSachTai = () => <DanhSach dau="tai" />;
export const DanhSachLoi = () => <DanhSach dau="loi" />;
export const DanhSachKhongQuyen = () => <DanhSach quyenTao={false} />;
void Heading;
