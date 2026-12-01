// M11: chi tiết hoá đơn 3 tab (dùng trong dòng mở rộng của danh sách và màn riêng).
import { useState } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Banner } from "@astryxdesign/core/Banner";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Copy, Download, Pencil, Printer, QrCode, RotateCcw, Ban, FilePenLine, Lock } from "lucide-react";
import { Kv, MenuBtn, Note, PageTop, StateBar, StatusBadge } from "./kit";
import { gioHang, kg, kmTuDong, lineTotal, num, vnd, hoaDon } from "./data";
import type { Invoice, Line } from "./data";

export type DetailState = "ok" | "huy" | "dieuchinh" | "khoa" | "khonggiao" | "quyen";
export const detailStates: { v: DetailState; label: string }[] = [
  { v: "ok", label: "Bình thường" }, { v: "huy", label: "Đã huỷ" }, { v: "dieuchinh", label: "Đã điều chỉnh" }, { v: "khoa", label: "Kỳ khoá" }, { v: "khonggiao", label: "Không giao hàng" }, { v: "quyen", label: "Thiếu quyền" },
];

function MetaGrid({ inv }: { inv: Invoice }) {
  return (
    <Grid columns={{ minWidth: 220, max: 3 }} gap={4}>
      <VStack gap={0}><Text type="supporting" color="secondary">Khách hàng</Text><Text weight="medium">{inv.khach}</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Người bán · Thu ngân</Text><Text weight="medium">{inv.nguoiBan} · {inv.thuNgan}</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Bảng giá · Kênh</Text><Text weight="medium">Bảng giá chung · {inv.kenh}</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Thời gian · Ca</Text><Text weight="medium">{inv.gio} · {inv.ca}</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Hạn thanh toán nợ</Text><Text weight="medium">{inv.canTra > inv.daTra ? "07/12/2026 (còn 7 ngày)" : "—"}</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Ghi chú</Text><Text weight="medium">Giao trước 10:00</Text></VStack>
    </Grid>
  );
}

function LinesTable() {
  const cols: TableColumn<Line>[] = [
    { key: "stt", header: "#", width: pixel(40), renderCell: (l) => <Text color="secondary">{l.stt}</Text> },
    { key: "ma", header: "Mã hàng", width: pixel(120), renderCell: (l) => <Text>{l.ma}</Text> },
    { key: "ten", header: "Tên hàng · lô", width: proportional(2, { minWidth: 180 }), renderCell: (l) => <VStack gap={0}><Text weight="medium">{l.ten}</Text><Text type="supporting" color="secondary">Lô {l.lo}</Text></VStack> },
    { key: "sl", header: "SL (kg)", align: "end", width: pixel(90), renderCell: (l) => <Text hasTabularNumbers>{kg(l.sl)}</Text> },
    { key: "gia", header: "Đơn giá", align: "end", width: pixel(100), renderCell: (l) => <Text hasTabularNumbers>{num(l.gia)}</Text> },
    { key: "giam", header: "Giảm giá", align: "end", width: pixel(90), renderCell: (l) => <Text hasTabularNumbers>{l.giamPct ? `${l.giamPct} %` : "—"}</Text> },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(110), renderCell: (l) => <Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text> },
  ];
  return <Table data={gioHang} columns={cols} idKey="ma" density="compact" />;
}

function Totals({ inv }: { inv: Invoice }) {
  const no = inv.canTra - inv.daTra;
  return (
    <VStack gap={2} width="100%" maxWidth={360}>
      <Kv k="Tổng tiền hàng" v={vnd(inv.tienHang)} />
      <Kv k="Khuyến mãi / giảm giá" v={vnd(-(inv.giam || kmTuDong))} />
      <Divider />
      <Kv strong k="Khách cần trả" v={vnd(inv.canTra)} />
      <Kv k="Khách đã trả" v={vnd(inv.daTra)} />
      <Kv k="Còn nợ" v={<Text weight="semibold" color={no > 0 ? "accent" : "secondary"} hasTabularNumbers>{vnd(no)}</Text>} />
    </VStack>
  );
}

export function ChiTietHoaDon({ inv, state = "ok", bare }: { inv: Invoice; state?: DetailState; bare?: boolean }) {
  const [tab, setTab] = useState("info");
  const giao = state !== "khonggiao" && inv.kenh !== "Tại quầy";
  const hasGiaoTab = state === "khonggiao" ? false : true;
  const huy = state === "huy" || inv.tt === "Đã huỷ";
  const khoa = state === "khoa" || !!inv.khoa;
  const noQuyen = state === "quyen";
  const no = inv.canTra - inv.daTra;
  const block = huy || khoa || noQuyen;
  return (
    <VStack gap={3} padding={bare ? 0 : 3} width="100%">
      {huy ? <Banner status="error" title="Hoá đơn đã huỷ" description="Lý do: khách đổi ý — huỷ lúc 09:50 bởi Hải. Kho đã nhập lại lô L2611-02; tiền hoàn tiền mặt vào két ca sáng 30/11." /> : null}
      {state === "dieuchinh" ? <Banner status="info" title="Đã điều chỉnh" description={<>Hoá đơn này đã bị đảo và thay bằng <Link href="#ban-le-hoa-don-chi-tiet">HD000127</Link> (điều chỉnh lúc 10:30). Không sửa được nữa.</>} /> : null}
      {khoa ? <Banner status="warning" icon={<Icon icon={Lock} />} title="Kỳ đã khoá sổ" description="Không huỷ / sửa trực tiếp. Muốn thay đổi, tạo chứng từ điều chỉnh ở kỳ đang mở." /> : null}
      {noQuyen ? <Banner status="warning" title="Bạn không có quyền huỷ / điều chỉnh" description="Cần quyền pos.void và orders.correct. Các nút tương ứng bị khoá." /> : null}
      <TabList value={tab} onChange={setTab} size="sm" hasDivider>
        <Tab value="info" label="Thông tin" />
        <Tab value="pay" label="Lịch sử thanh toán" />
        {hasGiaoTab ? <Tab value="ship" label="Lịch sử giao hàng" /> : null}
      </TabList>
      {tab === "info" ? (
        <VStack gap={4}>
          <MetaGrid inv={inv} />
          <LinesTable />
          <HStack hAlign="end"><Totals inv={inv} /></HStack>
        </VStack>
      ) : null}
      {tab === "pay" ? (
        <VStack gap={3}>
          <Table density="compact" idKey="ma" data={[
            { ma: "PT000341", gio: "30/11/2026 09:42", pt: "Tiền mặt", tien: inv.daTra, nguoi: "Lan", ghi: "Thu tại quầy" },
            ...(no > 0 ? [{ ma: "QR-0007", gio: "30/11/2026 09:50", pt: "VietQR · chờ", tien: no, nguoi: "Hệ thống", ghi: "Khoản chờ tự xác nhận (HDS000121)" }] : []),
          ]} columns={[
            { key: "ma", header: "Phiếu", width: pixel(110), renderCell: (r) => <Text weight="medium">{r.ma}</Text> },
            { key: "gio", header: "Thời gian", width: pixel(150) },
            { key: "pt", header: "Phương thức", width: pixel(140) },
            { key: "tien", header: "Số tiền", align: "end", width: pixel(120), renderCell: (r) => <Text hasTabularNumbers>{num(r.tien as number)}</Text> },
            { key: "nguoi", header: "Người thu", width: pixel(110) },
            { key: "ghi", header: "Ghi chú", width: proportional(1, { minWidth: 160 }) },
          ]} />
          <Text type="supporting" color="secondary">Phiếu thu đã phát hành là bất biến — muốn sửa thì tạo phiếu đảo.</Text>
        </VStack>
      ) : null}
      {tab === "ship" ? (
        <VStack gap={3}>
          <Stepper activeStep={giao ? 2 : 1} orientation="horizontal">
            <Step step={0} label="Đã tạo 08:58" /><Step step={1} label="Đã soạn 09:20" /><Step step={2} label="Đang giao 09:35" /><Step step={3} label="Đã giao" />
          </Stepper>
          <MetaGridShip />
        </VStack>
      ) : null}
      <Divider />
      <HStack gap={2} wrap="wrap" vAlign="center">
        <Button label="Huỷ" variant="destructive" icon={<Icon icon={Ban} />} isDisabled={block} href="#ban-le-huy-hoa-don" />
        <Button label="Sao chép" icon={<Icon icon={Copy} />} />
        <MenuBtn label="Xuất file" icon={<Icon icon={Download} />} items={["Xuất PDF", "Xuất Excel"]} />
        <Button label="Sửa thông tin" icon={<Icon icon={Pencil} />} isDisabled={huy || khoa} tooltip="Chỉ sửa ghi chú, người bán, giao hàng — không sửa tiền" />
        <Button label="Điều chỉnh" icon={<Icon icon={FilePenLine} />} isDisabled={block || state === "dieuchinh"} href="#ban-le-dieu-chinh" />
        <Button label="Trả hàng" icon={<Icon icon={RotateCcw} />} isDisabled={huy || khoa} href="#ban-le-tra-hang" />
        <Button label="In" icon={<Icon icon={Printer} />} />
        <Button label="Tạo QR" icon={<Icon icon={QrCode} />} isDisabled={no <= 0 || huy} tooltip={no <= 0 ? "Hoá đơn không còn nợ" : undefined} href="#ban-le-qr-thu-no" />
      </HStack>
    </VStack>
  );
}

function MetaGridShip() {
  return (
    <Grid columns={{ minWidth: 220, max: 3 }} gap={4}>
      <VStack gap={0}><Text type="supporting" color="secondary">Người giao</Text><Text weight="medium">Minh (nhân viên)</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Khung giờ hẹn</Text><Text weight="medium">16:00–18:00</Text></VStack>
      <VStack gap={0}><Text type="supporting" color="secondary">Thu hộ COD</Text><Text weight="medium">850.000 ₫ (chưa thu)</Text></VStack>
    </Grid>
  );
}

export function ChiTietPage() {
  const [st, setSt] = useState<DetailState>("ok");
  const inv = st === "dieuchinh" ? hoaDon.find((h) => h.ma === "HD000116")! : st === "khoa" ? hoaDon.find((h) => h.ma === "HD000115")! : st === "huy" ? hoaDon.find((h) => h.ma === "HD000118")! : hoaDon[2];
  const shown = st === "ok" || st === "quyen" ? { ...hoaDon[0] } : inv;
  return (
    <ErpFrame active="/orders">
      <Layout
        header={<PageTop note={<Note route="/orders (khung chi tiết trong Orders.tsx)" change="SỬA: chi tiết 3 tab (Thông tin / Lịch sử thanh toán / Lịch sử giao hàng) + hàng nút đủ Huỷ, Sao chép, Xuất file, Sửa, Điều chỉnh, Trả hàng, In, Tạo QR" />}
          title={<HStack gap={3} vAlign="center"><Link href="#ban-le-hoa-don">← Hoá đơn</Link><Heading level={2}>{shown.ma}</Heading><StatusBadge label={shown.tt} /></HStack>}
          actions={<StateBar value={st} onChange={setSt} options={detailStates} />} />}
        content={<LayoutContent padding={4}><ChiTietHoaDon inv={shown} state={st} bare /></LayoutContent>}
      />
    </ErpFrame>
  );
}
