import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Truck, Printer, Send, Copy, Undo2, FileText } from "lucide-react";
import { DON, KHACH, tongDon, vnd, type Don } from "./data";
import { BangHang } from "./bang-hang";
import { Kpi, KpiRow, NhanTT, Trang, useNhoGon } from "./kit";

function Phai({ d }: { d: Don }) {
  const cho = d.tt === "huy" ? 0 : d.tt === "moi" ? 0 : d.tt === "xac-nhan" ? 1 : 2;
  return (
    <VStack gap={5}>
      <VStack gap={2}>
        <Heading level={5}>Phiếu giao & hoá đơn</Heading>
        <Card padding={3}><VStack gap={1}>
          <HStack justify="between"><Text weight="semibold">GH-20261201-0003</Text><Badge variant="warning" label="Cần soạn" /></HStack>
          <Text type="supporting" size="xsm">Giao {d.cn} · {d.ngayGiao} {d.gio}</Text>
          <Button label="Mở phiếu soạn" size="sm" href="#don-si-phieu-giao" />
        </VStack></Card>
        <Card padding={3}><VStack gap={1}>
          <Text weight="semibold">{d.hd ?? "Chưa lập hoá đơn"}</Text>
          <Text type="supporting" size="xsm">Hoá đơn lập khi giao xong. Người mua: {KHACH.ten} · MST {KHACH.mst}. Giao tại {d.cnMa}.</Text>
        </VStack></Card>
      </VStack>
      <VStack gap={2}>
        <Heading level={5}>Công nợ công ty mẹ theo chi nhánh</Heading>
        {KHACH.cn.map((c) => <HStack key={c.ma} justify="between"><Text size="sm">{c.ten}</Text><Text size="sm" hasTabularNumbers>{vnd(c.no)}</Text></HStack>)}
        <HStack justify="between"><Text weight="semibold" size="sm">Tổng dư nợ chung</Text><Text size="sm" weight="semibold" hasTabularNumbers>{vnd(KHACH.duNo)}</Text></HStack>
        <ProgressBar label="Hạn mức đã dùng" value={Math.round((KHACH.duNo / KHACH.hanMuc) * 100)} hasValueLabel variant="success" />
        <Text type="supporting" size="xsm">Hạn mức chung {vnd(KHACH.hanMuc)} · còn {vnd(KHACH.hanMuc - KHACH.duNo)}</Text>
      </VStack>
      <VStack gap={2}>
        <Heading level={5}>Lịch sử đơn</Heading>
        <Stepper activeStep={cho} orientation="vertical" density="compact">
          <Step step={0} label="Tạo đơn" description="30/11 08:14 · Lan" />
          <Step step={1} label="Xác nhận, giữ lô" description="30/11 09:02 · Lan" />
          <Step step={2} label="Soạn hàng" description="Chờ thủ kho" />
          <Step step={3} label="Giao & lập hoá đơn" />
        </Stepper>
      </VStack>
    </VStack>
  );
}

export function ChiTiet({ id = "DS-20261130-0012", bi = false }: { id?: string; bi?: boolean }) {
  const d = DON.find((x) => x.id === id)!;
  const nho = useNhoGon();
  const so = tongDon(d.lines);
  const nut = d.tt === "huy" ? null : bi ? <Button label="Gửi chủ duyệt vượt hạn mức" variant="primary" /> : d.tt === "cho-hang" ? <Button label="Giữ hàng khi hàng về" variant="primary" /> : <Button label="Soạn hàng" variant="primary" icon={<Truck size={16} />} href="#don-si-soan-giao" />;
  const actions = (
    <HStack gap={2} wrap="wrap">
      {!nho && <Button label="In phiếu soạn" icon={<Printer size={16} />} />}
      <Button label="Gửi Zalo" icon={<Send size={16} />} href="#don-si-zalo" />
      <DropdownMenu button={{ label: "Khác" }} items={[{ label: "Sao chép đơn", icon: <Copy size={16} />, href: "#don-si-tao-don" }, { label: "Trả hàng", icon: <Undo2 size={16} />, href: "#don-si-tra-hang" }, { label: "Xem hoá đơn", icon: <FileText size={16} />, href: "#don-si-hoa-don" }, { type: "divider" }, { label: "Huỷ đơn", variant: "destructive" }]} />
      {nut}
    </HStack>
  );
  return (
    <Trang active="/b2b-orders" title={`Đơn ${d.id}`} actions={actions} phai={<Phai d={d} />}
      base="/b2b-orders/:id · SỬA: KPI công nợ công ty mẹ + hạn mức còn, bảng hàng có thuế dòng và lô giữ, cột phải nợ theo chi nhánh, dòng thời gian">
      <VStack gap={4}>
        <HStack gap={3} align="center" wrap="wrap"><NhanTT tt={d.tt} /><Text>{d.khach} · <strong>{d.cn}</strong> · giao {d.ngayGiao}, {d.gio} · phụ trách {d.nguoi}</Text></HStack>
        {bi && <Banner status="error" title="Đơn đang bị chặn bởi công nợ" description={`Dư nợ chung ${vnd(41800000)} đã vượt hạn mức ${vnd(40000000)}. Cần thu bớt nợ hoặc chủ duyệt (quyền b2b.credit_override).`} endContent={<Button label="Thu nợ QR" size="sm" href="#don-si-thu-no-qr" />} />}
        {d.tt === "cho-hang" && !bi && <Banner status="warning" title="Chờ hàng về" description="Sầu riêng Ri6 còn 8,000 kg, đơn cần 12,000 kg. Dự kiến về 01/12 05:30." />}
        {d.tt === "huy" && <Banner status="info" title="Đơn đã huỷ" description="Huỷ 06/11 bởi Hoà · lý do: khách đổi lịch. Lô đã trả về kho." />}
        <KpiRow>
          <Kpi nhan="Giá trị đơn" gia={vnd(so.tong)} ghi={`đã gồm thuế ${vnd(so.thue)}`} />
          <Kpi nhan="Công nợ công ty mẹ" gia={vnd(bi ? 41800000 : KHACH.duNo)} ghi="chung 3 chi nhánh" />
          <Kpi nhan="Hạn mức còn" gia={vnd(bi ? -1800000 : KHACH.hanMuc - KHACH.duNo)} ghi={`trên ${vnd(bi ? 40000000 : KHACH.hanMuc)}`} />
          <Kpi nhan="Quá hạn" gia={vnd(0)} ghi="không có hoá đơn quá hạn" />
        </KpiRow>
        <VStack gap={2}><Heading level={4}>Hàng trong đơn</Heading><BangHang lines={d.lines} giaoThuc={d.tt === "da-giao"} /></VStack>
        {d.ghi && <MetadataList columns="single" label={{ width: 96 }}><MetadataListItem label="Ghi chú">{d.ghi}</MetadataListItem></MetadataList>}
      </VStack>
    </Trang>
  );
}
export const ChiTietBiChan = () => <ChiTiet id="DS-20261129-0009" bi />;
export const ChiTietChoHang = () => <ChiTiet id="DS-20261129-0009" />;
export const ChiTietHuy = () => <ChiTiet id="DS-20261105-0001" />;
