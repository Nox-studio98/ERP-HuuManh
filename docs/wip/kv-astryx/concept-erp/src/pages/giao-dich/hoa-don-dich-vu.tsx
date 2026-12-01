// M7 hoá đơn đầu vào, M8 mua dịch vụ, M9 VAT nhập (đều là đề xuất, chờ duyệt).
import { useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Plus, Camera, FileCode2, FileText, Printer, Copy, Repeat } from "lucide-react";
import { vnd } from "./data";
import { ListScreen, PageShell, TtBadge, Money, FilterGroup, Check, Range, Note, Dx, KV, KpiRow, DTable, useCompact } from "./kit";

type Hd = { id: string; ngay: string; so: string; ncc: string; mst: string; tien: number; vat: number; nguon: string; tt: string };
const HD: Hd[] = [
  { id: "1", ngay: "30/11/2026", so: "C26TAA 0001284", ncc: "Nông sản Đà Lạt – anh Tùng", mst: "0312345678", tien: 18_600_000, vat: 0, nguon: "XML", tt: "Mới" },
  { id: "2", ngay: "29/11/2026", so: "C26TLB 0005521", ncc: "Vựa trái cây Long Biên", mst: "0108765432", tien: 7_480_000, vat: 598_400, nguon: "Ảnh (AI đọc)", tt: "Đã lập phiếu nhập" },
  { id: "3", ngay: "28/11/2026", so: "C26TGL 0090417", ncc: "Kho nhập khẩu Gia Lâm", mst: "0105551234", tien: 15_400_000, vat: 1_232_000, nguon: "Nhập tay", tt: "Đã lập phiếu nhập" },
  { id: "4", ngay: "27/11/2026", so: "C26TVT 0000318", ncc: "Công ty điện lực khu vực (tiền điện)", mst: "0100100079", tien: 4_250_000, vat: 340_000, nguon: "XML", tt: "Đã lập phiếu dịch vụ" },
  { id: "5", ngay: "27/11/2026", so: "C26TLB 0005521", ncc: "Vựa trái cây Long Biên", mst: "0108765432", tien: 7_480_000, vat: 598_400, nguon: "Ảnh (AI đọc)", tt: "Trùng" },
];

export function HoaDonDauVao() {
  return (
    <ListScreen<Hd>
      active="/invoices"
      title="Hoá đơn đầu vào" note="MỚI (đề xuất DX-11, chờ duyệt): route /purchase-invoices, nhóm Tài chính. Giữ nghiệp vụ nhập hàng hiện tại; hoá đơn là chứng từ độc lập rồi lập phiếu nhập hoặc phiếu dịch vụ"
      actions={<><Button label="Tải XML" icon={<Icon icon={FileCode2} />} variant="secondary" /><Button label="Chụp ảnh" icon={<Icon icon={Camera} />} variant="secondary" /><Button label="Nhập hoá đơn" icon={<Icon icon={Plus} />} variant="primary" /></>}
      tabs={[{ value: "ds", label: "Danh sách" }, { value: "ls", label: "Lịch sử tải" }]}
      extraTop={<Banner status="info" title="Kết nối Cơ quan Thuế: chưa hỗ trợ" description="Hiện nhập hoá đơn bằng XML, ảnh (AI đọc) hoặc nhập tay." />}
      kpis={[{ label: "Mới, chưa lập phiếu", value: "1" }, { label: "Phiếu tạm tính chưa có HĐ", value: "1", sub: "PN-20261130-0003" }, { label: "VAT đầu vào kỳ", value: vnd(2_170_400) }, { label: "Nghi trùng", value: "1", sub: "Số HĐ lặp" }]}
      filters={<><FilterGroup title="Trạng thái"><Check label="Mới" on /><Check label="Đã lập phiếu nhập" on /><Check label="Đã lập phiếu dịch vụ" on /><Check label="Bỏ qua" /><Check label="Trùng" on /></FilterGroup>
        <FilterGroup title="Nguồn"><Check label="XML" on /><Check label="Ảnh (AI đọc)" on /><Check label="Nhập tay" on /></FilterGroup>
        <FilterGroup title="Ngày hoá đơn"><Range a="Từ ngày" b="Tới ngày" /></FilterGroup></>}
      searchPh="Tìm theo số hoá đơn, MST hoặc tên NCC" idKey="id" rows={HD}
      bulk={<><Button label="Bỏ qua" variant="secondary" size="sm" /><Button label="Xuất file" variant="secondary" size="sm" /></>}
      cols={[
        { key: "ngay", header: "Ngày HĐ", width: 100, sort: (r) => r.ngay, render: (r) => <Text>{r.ngay}</Text> },
        { key: "so", header: "Ký hiệu / số", width: 150, render: (r) => <Text weight="semibold">{r.so}</Text> },
        { key: "ncc", header: "NCC · MST", fill: 2, render: (r) => <VStack gap={0}><Text maxLines={1}>{r.ncc}</Text><Note>MST {r.mst}</Note></VStack> },
        { key: "tien", header: "Tiền hàng", width: 120, align: "end", off: true, sort: (r) => r.tien, render: (r) => <Money n={r.tien} /> },
        { key: "vat", header: "VAT", width: 110, align: "end", render: (r) => <Money n={r.vat} /> },
        { key: "tong", header: "Tổng", width: 130, align: "end", render: (r) => <Money bold n={r.tien + r.vat} /> },
        { key: "nguon", header: "Nguồn", width: 110, off: true, render: (r) => <Text>{r.nguon}</Text> },
        { key: "tt", header: "Trạng thái", width: 170, render: (r) => <TtBadge tt={r.tt} /> },
        { key: "act", header: "", width: 124, render: (r) => r.tt === "Mới" ? <Button label="Lập phiếu" size="sm" variant="secondary" /> : null },
      ]}
      card={(r) => ({ title: r.ncc, desc: `${r.so} · ${vnd(r.tien + r.vat)}`, end: <TtBadge tt={r.tt} /> })} fabLabel="Chụp ảnh hoá đơn"
      empty={{ title: "Chưa có hoá đơn đầu vào", description: "Có 3 cách: tải file XML của NCC, chụp ảnh để AI đọc, hoặc nhập tay.", action: "Nhập hoá đơn" }} />
  );
}

export function XacNhanHoaDon() {
  const rows = [
    { id: "1", dong: "Dâu tây Đà Lạt", khop: "Dâu tây Đà Lạt", diem: 98, sl: 78.5, gia: 120_000 },
    { id: "2", dong: "Hồng giòn 1kg", khop: "Hồng giòn Đà Lạt", diem: 86, sl: 60, gia: 88_000 },
    { id: "3", dong: "Bơ 034 loại 1", khop: "", diem: 41, sl: 40, gia: 70_000 },
  ];
  return (
    <PageShell active="/nhap-hang" title="Xác nhận dữ liệu hoá đơn" note="MỚI (đề xuất DX-11, chờ duyệt): ảnh/XML bên trái, khớp NCC + khớp hàng bên phải; nút Tạo phiếu nhập chỉ bật khi khớp hết"
      actions={<Dx n="DX-11" />}>
      <Grid columns={{ minWidth: 420 }} gap={4}>
        <Card padding={3}><VStack gap={3}><Heading level={3}>Ảnh hoá đơn C26TAA 0001284</Heading>
          <AspectRatio ratio={1.3}><VStack hAlign="center" vAlign="center" gap={2} height="100%"><Icon icon={FileText} size="lg" /><Text color="secondary">Ảnh hoá đơn (xem phóng to, xoay)</Text></VStack></AspectRatio>
          <Banner status="warning" title="AI đọc chưa chắc dòng 3" description="Dòng 'Bơ 034 loại 1' chưa khớp mặt hàng nào. Chọn hàng hoặc thêm mới." /></VStack></Card>
        <VStack gap={4}>
          <Card padding={3}><VStack gap={3}><Heading level={3}>Nhà cung cấp</Heading>
            <HStack gap={2} vAlign="center"><Selector label="NCC khớp theo MST 0312345678" value="a" onChange={() => {}} options={[{ value: "a", label: "Nông sản Đà Lạt – anh Tùng" }]} /><Badge variant="success" label="Khớp MST" /></HStack></VStack></Card>
          <Card padding={3}><VStack gap={3}><Heading level={3}>Khớp hàng</Heading>
            <DTable<(typeof rows)[number]> data={rows} idKey="id" density="compact" columns={[
              { key: "d", header: "Dòng trên hoá đơn", width: proportional(1, { minWidth: 130 }), renderCell: (r) => <Text>{r.dong}</Text> },
              { key: "k", header: "Hàng trong kho", width: proportional(1, { minWidth: 160 }), renderCell: (r) => r.khop ? <Text weight="semibold">{r.khop}</Text> : <Button label="+ Thêm mới" size="sm" variant="secondary" /> },
              { key: "p", header: "Điểm", width: pixel(76), align: "end", renderCell: (r) => <Badge variant={r.diem > 80 ? "success" : "warning"} label={`${r.diem}%`} /> },
              { key: "t", header: "Thành tiền", width: pixel(120), align: "end", renderCell: (r) => <Money n={Math.round(r.sl * r.gia)} /> },
            ]} />
            <KV k="Tổng khớp được" v="2 / 3 dòng" bold />
            <HStack gap={2} justify="end"><Button label="Bỏ qua hoá đơn" variant="secondary" /><Button label="Tạo phiếu nhập" variant="primary" isDisabled /></HStack>
            <Note>Nút Tạo phiếu nhập bật khi khớp hết dòng và có NCC.</Note></VStack></Card>
        </VStack>
      </Grid>
    </PageShell>
  );
}

// ---------- M8 ----------
type Mdv = { id: string; ngay: string; loai: string; ncc: string; so: string; tong: number; da: number; no: number; tt: string };
const MDV: Mdv[] = [
  { id: "MDV-20261130-0002", ngay: "30/11/2026", loai: "Thuê mặt bằng", ncc: "Chủ nhà phố Hàng Bông", so: "—", tong: 28_000_000, da: 28_000_000, no: 0, tt: "Đã thanh toán" },
  { id: "MDV-20261128-0001", ngay: "28/11/2026", loai: "Điện", ncc: "Công ty điện lực khu vực", so: "C26TVT 0000318", tong: 4_590_000, da: 0, no: 4_590_000, tt: "Còn nợ" },
  { id: "MDV-20261125-0003", ngay: "25/11/2026", loai: "Vận chuyển nhập khẩu", ncc: "Xe tải anh Hải", so: "—", tong: 1_800_000, da: 800_000, no: 1_000_000, tt: "Còn nợ" },
  { id: "MDV-20261110-0001", ngay: "10/11/2026", loai: "Nước", ncc: "Công ty nước sạch Hà Nội", so: "C26TNS 0001102", tong: 612_000, da: 0, no: 612_000, tt: "Quá hạn" },
];
function MdvDetail({ r }: { r: Mdv }) {
  const [lap, setLap] = useState(false);
  const [bat, setBat] = useState(r.no === 0);
  return (
    <VStack gap={3} padding={3}>
      <Grid columns={{ minWidth: 220 }} gap={3}>
        <Selector label="Loại chi (bắt buộc)" value={r.loai} onChange={() => {}} options={[r.loai, "Điện", "Nước", "Thuê mặt bằng"]} />
        <Selector label="Đối tượng" value={r.ncc} onChange={() => {}} options={[r.ncc, "Khác (nhập tên)"]} />
        <TextInput label="Số hoá đơn đầu vào" value={r.so} onChange={() => {}} description="Gợi ý hoá đơn chưa liên kết" />
        <NumberInput label="Cần thanh toán" isIntegerOnly value={r.tong} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} />
        <NumberInput label="VAT" isIntegerOnly value={Math.round(r.tong * 0.08)} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} />
        <NumberInput label="Thanh toán ngay" isIntegerOnly value={r.da} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} />
      </Grid>
      <HStack gap={4} wrap="wrap"><Switch label="Lặp hàng tháng" size="sm" value={lap} onChange={setLap} /><Switch label="Đã thanh toán đủ" size="sm" value={bat} onChange={setBat} /></HStack>
      <HStack gap={2} wrap="wrap"><Button label="Thanh toán" size="sm" variant="primary" /><Button label="Sao chép" icon={<Icon icon={Copy} />} size="sm" variant="secondary" /><Button label="Huỷ (đảo phiếu chi)" size="sm" variant="destructive" /></HStack>
    </VStack>
  );
}
export function MuaDichVu() {
  return (
    <ListScreen<Mdv>
      active="/finance"
      title="Mua dịch vụ" note="MỚI (đề xuất DX-12, chờ duyệt): route /service-purchases, nhóm Tài chính. Chi không nhập kho (điện, nước, thuê, vận chuyển) có hoá đơn, công nợ, VAT"
      actions={<Button label="Mua dịch vụ" icon={<Icon icon={Plus} />} variant="primary" />}
      kpis={[{ label: "Chi dịch vụ tháng", value: vnd(35_002_000) }, { label: "Còn nợ", value: vnd(6_202_000) }, { label: "Quá hạn", value: vnd(612_000) }, { label: "Phiếu lặp sắp tới", value: "2", sub: "Thuê mặt bằng 05/12" }]}
      filters={<><FilterGroup title="Thời gian"><Selector label="Thời gian" isLabelHidden value="t" onChange={() => {}} options={[{ value: "t", label: "Tháng này" }]} /></FilterGroup>
        <FilterGroup title="Loại chi"><Check label="Điện" on /><Check label="Nước" on /><Check label="Thuê mặt bằng" on /><Check label="Vận chuyển" on /></FilterGroup>
        <FilterGroup title="Công nợ"><Check label="Còn nợ" /><Check label="Quá hạn" /></FilterGroup></>}
      searchPh="Tìm theo mã MDV, loại chi hoặc NCC" idKey="id" rows={MDV} detail={(r) => <MdvDetail r={r} />}
      bulk={<Button label="Xuất file" variant="secondary" size="sm" />}
      cols={[
        { key: "id", header: "Mã MDV", width: 170, sort: (r) => r.id, render: (r) => <Text weight="semibold">{r.id}</Text> },
        { key: "ngay", header: "Ngày", width: 100, render: (r) => <Text>{r.ngay}</Text> },
        { key: "loai", header: "Loại chi · NCC / đối tượng", fill: 2, render: (r) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{r.loai}</Text><Note>{r.ncc}</Note></VStack> },
        { key: "tong", header: "Tổng", width: 120, align: "end", sort: (r) => r.tong, render: (r) => <Money n={r.tong} bold /> },
        { key: "da", header: "Đã trả", width: 120, align: "end", off: true, render: (r) => <Money n={r.da} /> },
        { key: "no", header: "Còn nợ", width: 120, align: "end", render: (r) => <Money n={r.no} bold={r.no > 0} /> },
        { key: "tt", header: "Trạng thái", width: 150, render: (r) => <TtBadge tt={r.tt} /> },
      ]}
      card={(r) => ({ title: `${r.loai} · ${r.ncc}`, desc: `${r.id} · còn nợ ${vnd(r.no)}`, end: <TtBadge tt={r.tt} /> })} fabLabel="+ Mua dịch vụ"
      empty={{ title: "Chưa có phiếu mua dịch vụ", description: "Ghi nhận điện, nước, thuê mặt bằng, vận chuyển... có hoá đơn và công nợ.", action: "Mua dịch vụ" }} />
  );
}

// ---------- M9 ----------
export function VatNhap() {
  const compact = useCompact();
  const [mode, setMode] = useState("dong");
  const [tab, setTab] = useState("kh");
  return (
    <PageShell active="/reports" title="Thuế GTGT đầu vào" note="MỚI (đề xuất DX-10, chờ duyệt): thẻ Cài đặt + báo cáo tab Thuế GTGT trong /fin-reports. Giữ nguyên VAT đầu ra theo dòng hiện tại" actions={<><Dx n="DX-10" /><Button label="Xuất Excel" variant="secondary" /></>} width={1040}>
      <VStack gap={4}>
        <Card padding={4}><VStack gap={3}><Heading level={3}>Cài đặt: Thuế GTGT đầu vào</Heading>
          <RadioList label="Chế độ theo dõi" orientation={compact ? "vertical" : "horizontal"} value={mode} onChange={setMode}>
            <RadioListItem value="kt" label="Không theo dõi" description="Ẩn báo cáo" /><RadioListItem value="dong" label="Theo từng dòng hàng" description="Thuế suất mặc định theo hàng" /><RadioListItem value="hd" label="Theo hoá đơn NCC" description="Nhập tổng VAT cả phiếu" />
          </RadioList>
          <Banner status="info" title="Thuế suất mặc định theo hàng" description="Trái cây tươi 5% hoặc không chịu thuế tuỳ mặt hàng; có thể sửa ở từng dòng khi nhập." /></VStack></Card>
        <KpiRow items={[{ label: "VAT đầu vào kỳ 11/2026", value: vnd(2_170_400) }, { label: "Đủ điều kiện khấu trừ", value: vnd(1_830_400) }, { label: "Chưa đủ điều kiện", value: vnd(340_000), sub: "Thiếu số HĐ / tạm tính" }, { label: "VAT đầu ra kỳ", value: vnd(5_412_000) }]} />
        <TabList value={tab} onChange={setTab} hasDivider><Tab value="kh" label="Theo thuế suất" /><Tab value="hd" label="Theo hoá đơn NCC" /><Tab value="dc" label="Đối chiếu đầu ra – đầu vào" /></TabList>
        {tab === "kh" ? <DTable<{ id: string; ts: string; gt: number; vat: number }> data={[{ id: "1", ts: "0% (không chịu thuế)", gt: 61_240_000, vat: 0 }, { id: "2", ts: "5%", gt: 22_800_000, vat: 1_140_000 }, { id: "3", ts: "8%", gt: 12_880_000, vat: 1_030_400 }]} idKey="id" density="compact" columns={[
          { key: "ts", header: "Thuế suất", width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text weight="semibold">{r.ts}</Text> },
          { key: "gt", header: "Giá trị hàng mua", width: pixel(160), align: "end", renderCell: (r) => <Money n={r.gt} /> },
          { key: "v", header: "VAT đầu vào", width: pixel(150), align: "end", renderCell: (r) => <Money bold n={r.vat} /> }]} />
        : <DTable<Hd> data={HD.slice(0, 4)} idKey="id" density="compact" columns={[
          { key: "so", header: "Số hoá đơn", width: pixel(150), renderCell: (r) => <Text weight="semibold">{r.so}</Text> },
          { key: "ncc", header: "NCC", width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text maxLines={1}>{r.ncc}</Text> },
          { key: "v", header: "VAT", width: pixel(120), align: "end", renderCell: (r) => <Money n={r.vat} /> },
          { key: "dk", header: "Khấu trừ", width: pixel(140), renderCell: (r) => <Badge variant={r.vat ? "success" : "neutral"} label={r.vat ? "Đủ điều kiện" : "Không có VAT"} /> }]} />}
        <Banner status="warning" title="Kỳ 10/2026 đã khoá" description="Báo cáo kỳ đã khoá chỉ xem, không chỉnh VAT. Muốn sửa phải lập chứng từ điều chỉnh ở kỳ đang mở." />
      </VStack>
    </PageShell>
  );
}
export { Printer, Repeat };
