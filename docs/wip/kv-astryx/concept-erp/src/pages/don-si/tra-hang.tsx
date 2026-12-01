import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ArrowLeftRight } from "lucide-react";
import { DON, KHACH, hang, kg, tinhDong, vnd } from "./data";
import { BangDT, Tien, Trang, useNhoGon } from "./kit";

const D = DON[5];
export function TraHang({ dau = "ok" }: { dau?: string }) {
  const nho = useNhoGon();
  const [tinh, setTinh] = useState(dau);
  const [tra, setTra] = useState<number[]>([2000, tinh === "qua" ? 20000 : 0]);
  const [chon, setChon] = useState([true, true]);
  const giao = D.lines.map((l) => l.slGiao ?? l.sl);
  const t = D.lines.map((l, i) => { const x = tinhDong({ ma: l.ma, sl: chon[i] ? tra[i] : 0, thue: undefined }); return x; });
  const hang_ = t.reduce((a, x) => a + x.tien, 0), thue = t.reduce((a, x) => a + x.tienThue, 0);
  const loi = tra.some((v, i) => chon[i] && v > giao[i]);
  const khoa = tinh === "khoa";
  const bang = D.lines.map((l, i) => (
    <Card key={i} padding={3}><VStack gap={2}>
      <HStack justify="between" align="center"><CheckboxInput label={hang(l.ma).ten} value={chon[i]} onChange={(v) => setChon(chon.map((c, k) => (k === i ? v : c)))} /><Text type="supporting" size="xsm">đã giao {kg(giao[i])} kg</Text></HStack>
      <HStack gap={2} wrap="wrap" align="end">
        <NumberInput label="SL trả (kg)" size="sm" value={tra[i] / 1000} step={0.5} min={0} onChange={(v) => setTra(tra.map((c, k) => (k === i ? Math.round(v * 1000) : c)))} width={130} status={chon[i] && tra[i] > giao[i] ? { type: "error", message: `Tối đa ${kg(giao[i])}` } : undefined} />
        <Selector label="Lý do" size="sm" value="hu" onChange={() => {}} width={170} options={[{ value: "hu", label: "Hàng hư, dập" }, { value: "sai", label: "Giao sai hàng" }, { value: "khac", label: "Khách đổi ý" }]} />
        <Selector label="Xử lý hàng" size="sm" value={i === 0 ? "kho" : "huy"} onChange={() => {}} width={150} options={[{ value: "kho", label: "Nhập lại kho" }, { value: "huy", label: "Huỷ / hao hụt" }]} />
      </HStack>
    </VStack></Card>
  ));
  const phai = (
    <VStack gap={3}>
      <Heading level={5}>Xem trước hoá đơn điều chỉnh</Heading>
      <HStack justify="between"><Text type="supporting" size="sm">Tiền hàng hoàn</Text><Text hasTabularNumbers size="sm">{vnd(hang_)}</Text></HStack>
      <HStack justify="between"><Text type="supporting" size="sm">Thuế GTGT hoàn</Text><Text hasTabularNumbers size="sm">{vnd(thue)}</Text></HStack>
      <Divider />
      <HStack justify="between"><Text weight="semibold">Giảm công nợ</Text><Text weight="semibold" hasTabularNumbers>{vnd(hang_ + thue)}</Text></HStack>
      <Text type="supporting" size="xsm">Hoá đơn {D.hd} giữ nguyên. Hệ thống lập hoá đơn điều chỉnh liên kết với {D.hd}, thuế theo đúng dòng gốc.</Text>
      <Card variant="muted" padding={3}><VStack gap={2}>
        <HStack gap={2}><Text weight="semibold" size="sm">Cách hoàn</Text><Badge variant="info" label="Đề xuất, chờ duyệt" /></HStack>
        <RadioList label="Cách hoàn" isLabelHidden value="no" onChange={() => {}}><RadioListItem value="no" label="Trừ vào công nợ" /><RadioListItem value="tien" label="Hoàn tiền (phiếu chi)" /><RadioListItem value="du" label="Giữ số dư có" /></RadioList>
      </VStack></Card>
      <Button label="Tạo phiếu trả hàng" variant="primary" isDisabled={loi || khoa || hang_ === 0} href="#don-si-hd-dieu-chinh" />
    </VStack>
  );
  return (
    <Trang active="/b2b-orders" title={`Trả hàng sỉ · ${D.id}`} phai={nho ? undefined : phai} phaiRong={340}
      base="/b2b-orders/:id sheet trả hàng · SỬA: nhập SL ≤ đã giao, lý do, nhập kho hoặc huỷ · MỚI: xem trước thuế và hoá đơn điều chỉnh trước khi xác nhận">
      <VStack gap={3}>
        <SegmentedControl label="Tình huống" value={tinh} onChange={setTinh} size="sm"><SegmentedControlItem value="ok" label="Bình thường" /><SegmentedControlItem value="khoa" label="Kỳ đã khoá" /></SegmentedControl>
        <MetadataList columns="single" label={{ width: 110 }}><MetadataListItem label="Hoá đơn gốc">{D.hd} · {vnd(7000000)} · giao {D.ngayGiao}</MetadataListItem><MetadataListItem label="Khách">{KHACH.ten} · {D.cn}</MetadataListItem></MetadataList>
        {khoa && <Banner status="error" title="Kỳ 10/2026 đã khoá" description="Hoá đơn gốc thuộc kỳ đã khoá. Chỉ tạo được chứng từ điều chỉnh ở kỳ đang mở, cần quyền b2b.approve." />}
        {loi && <Banner status="error" title="Số lượng trả vượt số đã giao" description="Sửa lại số lượng ở dòng báo đỏ." />}
        <VStack gap={2}>{bang}</VStack>
        {nho && <Card padding={3}>{phai}</Card>}
      </VStack>
    </Trang>
  );
}
export const TraHangKhoa = () => <TraHang dau="khoa" />;
export const TraHangQua = () => <TraHang dau="qua" />;

export function HdDieuChinh() {
  const nho = useNhoGon();
  return (
    <Trang active="/invoices" title="Hoá đơn điều chỉnh HD000131" actions={<Button label="Gửi Zalo" icon={<ArrowLeftRight size={16} />} href="#don-si-zalo" />}
      base="Chứng từ đảo từ trả hàng (b2b-invoice.ts) · SỬA: liên kết hai chiều gốc ↔ điều chỉnh, HĐĐT điều chỉnh">
      <VStack gap={4}>
        <Banner status="info" title="Hoá đơn gốc không bị sửa" description="HD000123 đã phát hành nên bất biến. Mọi thay đổi nằm ở hoá đơn điều chỉnh này." />
        <HStack gap={3} wrap="wrap" align="stretch">
          <Card padding={4} width={nho ? "100%" : 360}><VStack gap={1}><Badge variant="neutral" label="Hoá đơn gốc" /><Heading level={5}>HD000123</Heading><Text type="supporting" size="sm">28/11/2026 · CN01 Quảng An · {vnd(3028095)}</Text><Button label="Mở hoá đơn gốc" size="sm" variant="ghost" href="#don-si-hoa-don" /></VStack></Card>
          <Card padding={4} width={nho ? "100%" : 360}><VStack gap={1}><Badge variant="warning" label="Hoá đơn điều chỉnh" /><Heading level={5}>HD000131</Heading><Text type="supporting" size="sm">30/11/2026 · giảm {vnd(323400)} · điều chỉnh cho HD000123</Text><Badge variant="success" label="HĐĐT điều chỉnh đã phát hành" /></VStack></Card>
        </HStack>
        <BangDT idKey="m" data={[{ m: "1", t: "Táo Envy NZ", sl: "-2,000 kg", g: vnd(154000), th: "5%", tt: vnd(-308000), tx: vnd(-15400) }] as any} columns={[{ key: "t", header: "Hàng", width: proportional(2, { minWidth: 150 }) }, { key: "sl", header: "SL", align: "end", width: pixel(100) }, { key: "g", header: "Đơn giá", align: "end", width: pixel(100) }, { key: "th", header: "Thuế", align: "end", width: pixel(60) }, { key: "tt", header: "Tiền hàng", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={r.tt} /> }, { key: "tx", header: "Tiền thuế", align: "end", width: pixel(100), renderCell: (r: any) => <Tien v={r.tx} /> }]} />
        <HStack justify="end"><Text weight="semibold">Tổng điều chỉnh: {vnd(-323400)} · công nợ công ty mẹ giảm tương ứng</Text></HStack>
      </VStack>
    </Trang>
  );
}
