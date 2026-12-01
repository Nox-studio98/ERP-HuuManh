import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Token } from "@astryxdesign/core/Token";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Plus } from "lucide-react";
import { L2_MAU, hang, vnd, tongDon } from "./data";
import { BangDT, Cong, Tien, Trang, useNhoGon, useXem } from "./kit";

const MAU = [
  { id: "m1", ten: "Sen Hồ Tây CN02, giao sáng", cn: "CN02 Lạc Long Quân", lich: "Thứ 2, 4, 6 · 08:00", tiep: "02/12 08:00", bat: true, lines: L2_MAU },
  { id: "m2", ten: "Sen Hồ Tây CN01, cuối tuần", cn: "CN01 Quảng An", lich: "Thứ 6, 7 · 08:00", tiep: "04/12 08:00", bat: true, lines: L2_MAU.slice(0, 2) },
  { id: "m3", ten: "Trường MN Hoa Sen, đầu tuần", cn: "Cơ sở chính", lich: "Thứ 2 · 07:00", tiep: "(đang tắt)", bat: false, lines: L2_MAU.slice(1) },
];

export function DonLap() {
  const nho = useNhoGon();
  const [x, xem] = useXem("ok");
  const [chon, setChon] = useState("m1");
  const [bat, setBat] = useState<Record<string, boolean>>({ m1: true, m2: true, m3: false });
  const m = MAU.find((k) => k.id === chon)!;
  const sua = (
    <VStack gap={3}>
      <Heading level={5}>Sửa mẫu: {m.ten}</Heading>
      {m.lines.map((l) => <HStack key={l.ma} justify="between" align="end" gap={2}><Text>{hang(l.ma).ten}</Text><NumberInput label="Số lượng (kg)" isLabelHidden size="sm" value={l.sl / 1000} step={0.5} onChange={() => {}} width={120} /></HStack>)}
      <Button label="Thêm hàng" size="sm" icon={<Plus size={14} />} />
      <Card variant="muted" padding={3}><VStack gap={2}>
        <HStack gap={2} align="center"><Heading level={6}>Xem trước đơn sắp sinh</Heading><Badge variant="info" label="Đề xuất, chờ duyệt" /></HStack>
        <Text type="supporting" size="xsm">Đơn ngày 02/12 · {vnd(tongDon(m.lines).tong)} · tồn đủ.</Text>
        <HStack gap={1} wrap="wrap"><Token label="Bỏ qua ngày này" size="sm" onClick={() => {}} /><Token label="Đổi SL một lần" size="sm" onClick={() => {}} /></HStack>
        <Banner status="warning" title="Báo thiếu hàng trước 1 ngày" description="Xoài cát Hoà Lộc tồn 41,200 kg, nhu cầu 3 mẫu ngày 04/12 là 52,000 kg." />
      </VStack></Card>
      <Button label="Lưu mẫu" variant="primary" />
    </VStack>
  );
  return (
    <Trang active="/b2b-orders" title="Đơn lặp" xem={xem} phai={nho ? undefined : sua} phaiRong={360}
      actions={<Button label="Tạo mẫu lặp" variant="primary" icon={<Plus size={16} />} />}
      base="Tab Đơn lặp (Recurring.tsx) · SỬA: bảng mẫu có bật/tắt, panel sửa chọn nhiều hàng và thuế · MỚI (đề xuất): xem trước đơn sắp sinh, bỏ qua một ngày, báo thiếu hàng">
      <Cong x={x} rongTitle="Chưa có đơn lặp" rongMoTa="Tạo mẫu cho khách đặt đều mỗi tuần, hệ thống tự sinh đơn lúc 08:00." rongNut={<Button label="Tạo mẫu lặp" variant="primary" />}>
        <VStack gap={3}>
          {nho ? MAU.map((k) => (
            <Card key={k.id} padding={3}><VStack gap={1}><HStack justify="between"><Text weight="semibold">{k.ten}</Text><Switch label="Bật" isLabelHidden value={bat[k.id]} onChange={(v) => setBat({ ...bat, [k.id]: v })} /></HStack>
              <Text type="supporting" size="xsm">{k.cn} · {k.lich}</Text><Text type="supporting" size="xsm">Lần tới: {k.tiep} · {k.lines.length} dòng</Text></VStack></Card>
          )) : (
            <BangDT idKey="id" data={MAU as any} columns={[
              { key: "ten", header: "Tên mẫu", width: proportional(2, { minWidth: 200 }), renderCell: (r: any) => <Button label={r.ten} variant="ghost" size="sm" onClick={() => setChon(r.id)} /> },
              { key: "cn", header: "Chi nhánh giao", width: proportional(1.4, { minWidth: 130 }) },
              { key: "lich", header: "Lịch", width: pixel(150) },
              { key: "n", header: "Dòng hàng", align: "end", width: pixel(90), renderCell: (r: any) => <Tien v={String(r.lines.length)} /> },
              { key: "tiep", header: "Lần sinh tiếp", width: pixel(130) },
              { key: "bat", header: "Bật", width: pixel(70), renderCell: (r: any) => <Switch label="Bật" isLabelHidden value={bat[r.id]} onChange={(v) => setBat({ ...bat, [r.id]: v })} /> },
            ]} />
          )}
          {nho && <Card padding={3}>{sua}</Card>}
        </VStack>
      </Cong>
    </Trang>
  );
}
