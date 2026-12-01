import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Switch } from "@astryxdesign/core/Switch";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { ImageUp, MessageSquareText, FileSpreadsheet, Download, Check } from "lucide-react";
import { KHACH, vnd } from "./data";
import { Cong, Tien, Trang, useNhoGon, useXem } from "./kit";

const TABS = (v: string, set: (s: string) => void) => (
  <TabList value={v} onChange={set} hasDivider>
    <Tab value="nhap" label="Nhập đơn" href="#don-si-nhap-loat-1" />
    <Tab value="qc" label="Quy chuẩn tên gọi" href="#don-si-nhap-loat-quy-chuan" />
    <Tab value="lo" label="Lô đã nhập" href="#don-si-nhap-loat-lo" />
    <Tab value="cot" label="Cột Excel" />
  </TabList>
);
const MAU_ZALO = "Chị ơi ngày mai 1/12 giao giúp em:\nCN Quảng An: táo envy 10kg, cam mỹ 20kg, xoài cát 10kg\nCN Lạc Long Quân: táo 8kg, cam 15kg, 2 thùng xoài, cherry 2kg\nCN Trần Thái Tông: táo 12kg, cam 25kg, xoài 8kg, nước cam ép 36 chai\nCảm ơn chị!";

export function NhapLoat1() {
  const nho = useNhoGon();
  const [nguon, setNguon] = useState("anh");
  const [tinhHuong, setTinhHuong] = useState("ok");
  const [txt, setTxt] = useState(MAU_ZALO);
  const [x, xem] = useXem("ok");
  const [tab, setTab] = useState("nhap");
  const dau = (
    <Grid columns={{ minWidth: nho ? 240 : 220, repeat: "fit" }} gap={3}>
      <Selector label="Khách mẹ" value="KH-0007" onChange={() => {}} options={[{ value: "KH-0007", label: "KH-0007 · Nhà hàng Sen Hồ Tây" }]} />
      <DateInput label="Ngày giao chung" value="2026-12-01" onChange={() => {}} />
      <Selector label="Khung giờ chung" value="s" onChange={() => {}} options={[{ value: "s", label: "06:00–08:00" }]} />
    </Grid>
  );
  return (
    <Trang active="/b2b-orders" title="Nhập đơn hàng loạt" xem={xem}
      actions={<Button label="Tiếp: khớp tên & duyệt ô" variant="primary" href="#don-si-nhap-loat-2" isDisabled={nguon === "anh" && tinhHuong !== "ok"} />}
      base="/b2b-orders/bulk (BulkImport.tsx) · SỬA: đặt ngay trong luồng Tạo đơn (giữ khách, ngày giao đã chọn), chọn nguồn dạng thẻ · MỚI: tải file mẫu Excel, khối Tuỳ chọn nhập, tạo nhiều đơn theo chi nhánh">
      <Cong x={x} rongTitle="Chưa có lô nhập nào">
        <VStack gap={4}>
          {TABS(tab, setTab)}
          <Stepper activeStep={0} density="compact"><Step step={0} label="Chọn nguồn" /><Step step={1} label="Khớp tên & duyệt ô" /><Step step={2} label="Tạo đơn" /></Stepper>
          {dau}
          <Grid columns={{ minWidth: nho ? 260 : 240, repeat: "fit" }} gap={3}>
            {[["anh", "Ảnh bảng đặt hàng", "AI đọc ảnh chụp bảng, giấy viết tay", <ImageUp size={20} />], ["zalo", "Tin nhắn Zalo", "Dán nguyên tin khách nhắn", <MessageSquareText size={20} />], ["xls", "File Excel / bảng dán", "Một dòng một hàng, một cột một chi nhánh", <FileSpreadsheet size={20} />]].map(([k, t, m, ic]: any) => (
              <SelectableCard key={k} label={t} isSelected={nguon === k} onChange={() => setNguon(k)}>
                <HStack gap={3} align="start">{ic}<VStack gap={0.5}><Text weight="semibold">{t}</Text><Text type="supporting" size="xsm">{m}</Text></VStack></HStack>
              </SelectableCard>
            ))}
          </Grid>
          {nguon === "anh" && (
            <VStack gap={3}>
              <SegmentedControl label="Tình huống ảnh" value={tinhHuong} onChange={setTinhHuong} size="sm">
                <SegmentedControlItem value="ok" label="Ảnh rõ" /><SegmentedControlItem value="dang-doc" label="Đang đọc" /><SegmentedControlItem value="mo" label="Ảnh mờ" /><SegmentedControlItem value="chua-ai" label="AI chưa cấu hình" />
              </SegmentedControl>
              {tinhHuong === "chua-ai" && <Banner status="warning" title="Chưa bật AI đọc ảnh" description="Chủ cửa hàng cần nhập khoá AI trong Cài đặt → Tích hợp. Bạn vẫn dùng được nguồn Tin nhắn Zalo và Excel." endContent={<Button label="Mở Tích hợp" size="sm" />} />}
              {tinhHuong === "mo" && <Banner status="error" title="Ảnh quá mờ, đọc được 2/9 dòng" description="Chụp lại thẳng góc, đủ sáng, hoặc tải ảnh khác." endContent={<Button label="Chụp lại" size="sm" />} />}
              {tinhHuong === "dang-doc" && <VStack gap={2}><ProgressBar label="Đang đọc bảng (dòng 6/9)" isIndeterminate /><Skeleton height={44} /><Skeleton height={44} index={1} /></VStack>}
              <FileInput label="Chọn hoặc chụp ảnh bảng đặt hàng" value={null} onChange={() => {}} accept="image/*" isMultiple />
              <Text type="supporting" size="xsm">Ảnh: tối đa 10 ảnh, mỗi ảnh dưới 8 MB. Dữ liệu đọc xong luôn qua bước duyệt, không tự tạo đơn.</Text>
            </VStack>
          )}
          {nguon === "zalo" && <TextArea label="Dán tin nhắn Zalo của khách" value={txt} onChange={setTxt} rows={6} description="Hệ thống tách chi nhánh theo tên (Quảng An, Lạc Long Quân…) và đổi “2 thùng” theo Quy chuẩn tên gọi." />}
          {nguon === "xls" && (
            <VStack gap={3}>
              <HStack gap={2} wrap="wrap"><Button label="Tải file mẫu (.xlsx)" icon={<Download size={16} />} /><Button label="Xem hướng dẫn cột" variant="ghost" /></HStack>
              <Card variant="muted" padding={3}><Text size="sm">Cột: Mã khách/CN · Mã hàng · Số lượng · Đơn giá (bỏ trống = giá khách) · Thuế · Ngày giao · Ghi chú</Text></Card>
              <FileInput label="Tải file Excel hoặc CSV" value={null} onChange={() => {}} accept=".xlsx,.csv" />
            </VStack>
          )}
          <Card padding={4}><VStack gap={3}>
            <Heading level={5}>Tuỳ chọn nhập</Heading>
            <Switch label="Giữ hàng ngay khi tạo (tắt = để đơn mới, chưa giữ lô)" value={true} onChange={() => {}} />
            <Switch label="Dùng thuế mặc định theo mặt hàng" value={true} onChange={() => {}} />
            <Switch label="Cảnh báo khi chi nhánh đã có đơn cùng ngày" value={true} onChange={() => {}} />
          </VStack></Card>
        </VStack>
      </Cong>
    </Trang>
  );
}

type Rw = Record<string, unknown> & { id: string; doc: string; ten: string; v: (string | null)[]; ghi?: string };
const RW: Rw[] = [
  { id: "1", doc: "Táo envy", ten: "Táo Envy NZ", v: ["10", "8", "12"] },
  { id: "2", doc: "Cam mỹ", ten: "Cam Mỹ", v: ["20", "15", "25"] },
  { id: "3", doc: "Xoài cát HL", ten: "Xoài cát Hoà Lộc", v: ["10", "2 thùng?", "8"], ghi: "CN02: “2 thùng” = 20 kg theo quy chuẩn 1 thùng = 10 kg" },
  { id: "4", doc: "Cherry", ten: "Cherry Mỹ", v: [null, "2", "??"], ghi: "CN03: chữ viết tay không rõ" },
  { id: "5", doc: "Nước cam ép", ten: "Nước ép cam chai 330ml", v: ["24 chai", "24 chai", "36 chai"] },
  { id: "6", doc: "Lê Hàn Quốc", ten: "Chưa khớp", v: ["5", null, null], ghi: "Dòng 7: không khớp hàng" },
];
const xemO = (s: string | null) => !!s && (s.includes("?") || s.includes("thùng"));

export function NhapLoat2({ duyet = false }: { duyet?: boolean }) {
  const nho = useNhoGon();
  const [cn, setCn] = useState("0");
  const [x, xem] = useXem("ok");
  const [done, setDone] = useState(duyet);
  const canXem = done ? 0 : 3;
  const cnTen = KHACH.cn.map((c) => c.ten);
  const o = (s: string | null, c: number, r: Rw) => !s ? <Text type="supporting">—</Text> : (
    <VStack gap={0.5} align="end">
      <Text hasTabularNumbers>{s.replace("?", "")}</Text>
      {!done && xemO(s) ? <Badge variant="warning" label="Cần xem" /> : xemO(s) ? <Badge variant="success" label="Đã duyệt" icon={<Check size={12} />} /> : null}
    </VStack>
  );
  const phai = (
    <VStack gap={4}>
      <Heading level={5}>Sẽ tạo 3 đơn</Heading>
      {KHACH.cn.map((c, i) => <Card key={c.ma} padding={3}><HStack justify="between"><VStack gap={0}><Text weight="semibold" size="sm">{c.ten}</Text><Text type="supporting" size="xsm">5 dòng · giao 01/12 06:00–08:00</Text></VStack><Text hasTabularNumbers size="sm">{vnd([4396000, 4494000, 4437000][i])}</Text></HStack></Card>)}
      <Card padding={3} variant="muted"><VStack gap={1}><Text weight="semibold" size="sm">Hạn mức công ty mẹ</Text><ProgressBar label="Hạn mức" isLabelHidden value={Math.round(((KHACH.duNo + 13327000) / KHACH.hanMuc) * 100)} variant="success" /><Text type="supporting" size="xsm">Dư nợ {vnd(KHACH.duNo)} + 3 đơn {vnd(13327000)} = {vnd(KHACH.duNo + 13327000)} / {vnd(KHACH.hanMuc)}</Text></VStack></Card>
      <Banner status="warning" title="Trùng đơn: CN01 đã có DS-20261130-0012 (ngày 01/12)" description="Chọn cách xử lý cho CN01:" collapsible={false}>
        <RadioList label="Xử lý trùng" isLabelHidden value="cong" onChange={() => {}}><RadioListItem value="cong" label="Cộng thêm vào đơn đó" /><RadioListItem value="moi" label="Tạo đơn mới" /><RadioListItem value="bo" label="Bỏ qua CN01" /></RadioList>
      </Banner>
      <VStack gap={2}><Heading level={6}>Dòng lỗi (2)</Heading>
        <Text size="sm">Dòng 7: không khớp hàng “Lê Hàn Quốc”</Text><Text size="sm">Dòng 12: số lượng không hợp lệ “1 ít”</Text><Button label="Tải danh sách lỗi (.csv)" size="sm" icon={<Download size={14} />} /></VStack>
      <VStack gap={2}><Heading level={6}>Ảnh gốc</Heading><AspectRatio ratio={4 / 3}><Card variant="muted" padding={3}><Text type="supporting" size="sm">Ảnh bảng đặt hàng 30/11 (bấm để phóng to, đối chiếu từng dòng)</Text></Card></AspectRatio></VStack>
    </VStack>
  );
  const chan = (
    <HStack justify="between" align="center" wrap="wrap" gap={3}>
      <Text>{canXem > 0 ? `Còn ${canXem} ô cần xem: chưa thể tạo đơn` : "Đã duyệt hết. Sẵn sàng tạo 3 đơn."}</Text>
      <HStack gap={2}><Button label="Quay lại" variant="ghost" href="#don-si-nhap-loat-1" /><Button label={canXem ? "Duyệt hết ô cần xem" : "Tạo 3 đơn"} variant="primary" onClick={() => setDone(true)} /></HStack>
    </HStack>
  );
  return (
    <Trang active="/b2b-orders" title="Nhập hàng loạt: khớp tên & duyệt ô" xem={xem} phai={nho ? undefined : phai} phaiRong={340} footer={chan}
      base="/b2b-orders/bulk bước kết quả · SỬA: lưới hàng × chi nhánh, báo lỗi theo số dòng · MỚI: xử lý trùng đơn (cộng thêm / mới / bỏ qua), tải danh sách lỗi, hạn mức cộng cả công ty mẹ">
      <Cong x={x}>
        <VStack gap={3}>
          <Stepper activeStep={1} density="compact"><Step step={0} label="Chọn nguồn" /><Step step={1} label="Khớp tên & duyệt ô" /><Step step={2} label="Tạo đơn" /></Stepper>
          {!done && <Banner status="warning" title="3 ô cần xem" description="Ô vàng là chỗ AI không chắc hoặc đơn vị lạ. Duyệt từng ô hoặc sửa số." />}
          {nho ? (
            <VStack gap={3}>
              <SegmentedControl label="Chi nhánh" value={cn} onChange={setCn} layout="fill" size="sm">{cnTen.map((t, i) => <SegmentedControlItem key={t} value={String(i)} label={t.slice(0, 4)} />)}</SegmentedControl>
              {RW.map((r) => <Card key={r.id} padding={3}><HStack justify="between" align="center"><VStack gap={0}><Text>{r.ten}</Text><Text type="supporting" size="xsm">đọc: “{r.doc}”</Text></VStack>{o(r.v[Number(cn)], Number(cn), r)}</HStack></Card>)}
              {phai}
            </VStack>
          ) : (
            <Table<Rw> data={RW} idKey="id" density="compact" columns={[
              { key: "doc", header: "Tên đọc được", width: pixel(130) },
              { key: "ten", header: "Khớp hàng", width: proportional(2, { minWidth: 180 }), renderCell: (r) => r.ten === "Chưa khớp" ? <Badge variant="error" label="Chưa khớp" /> : <Text>{r.ten}</Text> },
              ...KHACH.cn.map((c, i) => ({ key: c.ma, header: c.ten.slice(0, 4) + " " + c.ten.split(" ").slice(1).join(" "), align: "end" as const, width: pixel(112), renderCell: (r: Rw) => o(r.v[i], i, r) })),
              { key: "ghi", header: "Ghi chú", width: proportional(2, { minWidth: 180 }), renderCell: (r) => <Text type="supporting" size="xsm">{r.ghi ?? ""}</Text> },
            ]} />
          )}
        </VStack>
      </Cong>
    </Trang>
  );
}
export const NhapLoat2Duyet = () => <NhapLoat2 duyet />;

type Qc = Record<string, unknown> & { id: string; goi: string; hang: string; qd: string };
const QC: Qc[] = [
  { id: "1", goi: "táo, táo envy", hang: "Táo Envy NZ", qd: "1 kg" }, { id: "2", goi: "xoài, xoài cát", hang: "Xoài cát Hoà Lộc", qd: "1 thùng = 10 kg" },
  { id: "3", goi: "cam, cam mỹ", hang: "Cam Mỹ", qd: "1 thùng = 15 kg" }, { id: "4", goi: "nước cam, cam ép", hang: "Nước ép cam chai 330ml", qd: "1 thùng = 24 chai" },
];
const LO = [
  { id: "BL-20261130-02", gio: "30/11 09:12", nguon: "Ảnh bảng", khach: "KH-0007", don: "3 đơn", tt: "Đã tạo", nguoi: "Lan" },
  { id: "BL-20261129-01", gio: "29/11 16:40", nguon: "Zalo", khach: "KH-0015", don: "1 đơn", tt: "Đã tạo", nguoi: "Hoà" },
  { id: "BL-20261127-03", gio: "27/11 08:05", nguon: "Excel", khach: "KH-0003", don: "0 đơn", tt: "Lỗi 4 dòng", nguoi: "Hoà" },
];
export function QuyChuan({ tab0 = "qc" }: { tab0?: "qc" | "lo" }) {
  const nho = useNhoGon();
  const [x, xem] = useXem("ok");
  const [tab, setTab] = useState(tab0);
  return (
    <Trang active="/b2b-orders" title={tab === "qc" ? "Quy chuẩn tên gọi" : "Lô đã nhập"} xem={xem}
      actions={tab === "qc" ? <Button label="Thêm quy chuẩn" variant="primary" /> : undefined}
      base="Tab Quy chuẩn tên gọi + Lô đã nhập (NamingTab, BatchesTab) · SỬA: sửa tại bảng, quy đổi thùng/trái · MỚI: xem lô theo nguồn và số đơn đã tạo">
      <Cong x={x} rongTitle={tab === "qc" ? "Chưa có quy chuẩn" : "Chưa nhập lô nào"} rongMoTa={tab === "qc" ? "Thêm cách khách hay gọi tên hàng để khớp tự động." : "Các lô nhập từ ảnh, Zalo, Excel sẽ hiện ở đây."}>
        <VStack gap={3}>
          <TabList value={tab} onChange={(v) => setTab(v as "qc" | "lo")} hasDivider><Tab value="qc" label="Quy chuẩn tên gọi" /><Tab value="lo" label="Lô đã nhập" /></TabList>
          {tab === "qc" ? (nho ? QC.map((r) => <Card key={r.id} padding={3}><VStack gap={0.5}><Text weight="semibold">{r.hang}</Text><Text type="supporting" size="xsm">Khách gọi: {r.goi}</Text><Text size="sm">Quy đổi: {r.qd}</Text></VStack></Card>)
            : <Table<Qc> data={QC} idKey="id" density="compact" columns={[{ key: "goi", header: "Khách hay gọi", width: proportional(2) }, { key: "hang", header: "Hàng trong kho", width: proportional(2) }, { key: "qd", header: "Quy đổi", width: proportional(1.5) }, { key: "s", header: "", width: pixel(80), renderCell: () => <Button label="Sửa" size="sm" variant="ghost" /> }]} />)
            : (nho ? LO.map((r) => <Card key={r.id} padding={3}><VStack gap={0.5}><HStack justify="between"><Text weight="semibold">{r.id}</Text><Badge variant={r.tt === "Đã tạo" ? "success" : "error"} label={r.tt} /></HStack><Text type="supporting" size="xsm">{r.gio} · {r.nguon} · {r.khach} · {r.don}</Text></VStack></Card>)
            : <Table data={LO as any} idKey="id" density="compact" columns={[{ key: "id", header: "Mã lô", width: pixel(160) }, { key: "gio", header: "Thời gian", width: pixel(130) }, { key: "nguon", header: "Nguồn", width: pixel(110) }, { key: "khach", header: "Khách", width: pixel(100) }, { key: "don", header: "Đơn đã tạo", width: pixel(110) }, { key: "tt", header: "Trạng thái", width: pixel(130), renderCell: (r: any) => <Badge variant={r.tt === "Đã tạo" ? "success" : "error"} label={r.tt} /> }, { key: "nguoi", header: "Người nhập" }]} />)}
          <Tien v="" />
        </VStack>
      </Cong>
    </Trang>
  );
}
export const LoDaNhap = () => <QuyChuan tab0="lo" />;
