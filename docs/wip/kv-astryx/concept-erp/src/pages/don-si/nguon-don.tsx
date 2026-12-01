import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { DON, hang, tongDon, vnd } from "./data";
import { BangDT, Cong, Tien, Trang, useNhoGon, useXem } from "./kit";

const BG = [
  { id: "BG-20261125-0004", han: "02/12/2026", hetHan: false, ls: [{ ma: "TAO-ENVY", gia: 148000, sl: 12000 }, { ma: "CAM-MY", gia: 86000, sl: 20000 }, { ma: "XOAI-HL", gia: 60000, sl: 0 }] },
  { id: "BG-20261110-0002", han: "20/11/2026", hetHan: true, ls: [{ ma: "CAM-MY", gia: 84000, sl: 30000 }] },
];

export function NguonDon() {
  const nho = useNhoGon();
  const [n, setN] = useState("bg");
  const [bgId, setBgId] = useState(BG[0].id);
  const bg = BG.find((b) => b.id === bgId)!;
  const [chon, setChon] = useState("DS-20261127-0005");
  const [x, xem] = useXem("ok");
  const thieu = bg.ls.filter((l) => l.sl === 0).length;
  return (
    <Trang active="/b2b-orders" title="Tạo đơn từ nguồn có sẵn" xem={xem}
      base="Sheet “Từ báo giá” trong /b2b-orders · SỬA: gộp báo giá, sao chép đơn gần đây, đơn lặp vào một bước chọn nguồn · MỚI: so sánh giá báo và giá hiện tại, điền số lượng còn thiếu"
      actions={<Button label="Tạo đơn từ nguồn này" variant="primary" href="#don-si-tao-don" isDisabled={n === "bg" && (bg.hetHan ? false : thieu > 0)} />}>
      <Cong x={x} rongTitle="Chưa có báo giá nào còn hiệu lực" rongMoTa="Tạo báo giá mới ở màn Báo giá." rongNut={<Button label="Mở Báo giá" href="#" />}>
        <VStack gap={4}>
          <SegmentedControl label="Nguồn đơn" value={n} onChange={setN}>
            <SegmentedControlItem value="bg" label="Từ báo giá" />
            <SegmentedControlItem value="cp" label="Sao chép đơn gần đây" />
            <SegmentedControlItem value="lap" label="Từ đơn lặp" />
          </SegmentedControl>
          {n === "bg" && (
            <VStack gap={3}>
              <HStack gap={3} wrap="wrap">
                {BG.map((b) => (
                  <SelectableCard key={b.id} label={b.id} isSelected={bgId === b.id} onChange={() => setBgId(b.id)} width={nho ? "100%" : 300}>
                    <VStack gap={1}><HStack justify="between"><Text weight="semibold">{b.id}</Text>{b.hetHan ? <Badge variant="warning" label="Hết hạn" /> : <Badge variant="success" label="Còn hiệu lực" />}</HStack>
                      <Text type="supporting" size="xsm">Nhà hàng Sen Hồ Tây · hạn {b.han} · {b.ls.length} dòng</Text></VStack>
                  </SelectableCard>
                ))}
              </HStack>
              {bg.hetHan && <Banner status="warning" title="Báo giá đã hết hạn 10 ngày" description="Vẫn dùng được: đơn sẽ lấy giá hiện tại nếu bạn chọn, hoặc giữ giá báo (cần ghi chú duyệt)." />}
              {thieu > 0 && <Banner status="info" title={`${thieu} dòng chưa có số lượng`} description="Báo giá chỉ ghi giá. Điền số lượng để tạo đơn." />}
              <Heading level={5}>So sánh giá báo với giá hiện tại</Heading>
              <BangDT idKey="ma" data={bg.ls.map((l) => ({ ...l, h: hang(l.ma) })) as any} columns={[
                { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (r: any) => <Text>{r.h.ten}</Text> },
                { key: "gb", header: "Giá báo", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={vnd(r.gia)} /> },
                { key: "gh", header: "Giá hiện tại", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={vnd(r.h.gia)} /> },
                { key: "c", header: "Chênh", align: "end", width: pixel(112), renderCell: (r: any) => r.h.gia === r.gia ? <Badge variant="neutral" label="Như cũ" /> : <Badge variant={r.h.gia > r.gia ? "warning" : "success"} label={`${r.h.gia > r.gia ? "+" : ""}${vnd(r.h.gia - r.gia)}`} /> },
                { key: "sl", header: "SL (kg)", align: "end", width: pixel(130), renderCell: (r: any) => <NumberInput label="Số lượng" isLabelHidden size="sm" value={r.sl / 1000} step={0.5} min={0} onChange={() => {}} status={r.sl === 0 ? { type: "error" } : undefined} /> },
              ]} />
              <Switch label="Giữ giá báo (không đổi sang giá hiện tại)" value={false} onChange={() => {}} />
            </VStack>
          )}
          {n === "cp" && (
            <VStack gap={2}>
              <Banner status="warning" title="Có thể trùng đơn (đề xuất, chờ duyệt)" description="CN01 đã có đơn DS-20261130-0012 cho ngày 01/12. Chọn Cộng thêm vào đơn đó, Tạo đơn mới hoặc Bỏ qua." endContent={<Button label="Cộng thêm vào đơn đó" size="sm" />} />
              {DON.filter((d) => d.khachMa === "KH-0007" && d.tt !== "huy").map((d) => (
                <SelectableCard key={d.id} label={d.id} isSelected={chon === d.id} onChange={() => setChon(d.id)}>
                  <HStack justify="between" wrap="wrap" gap={2}><VStack gap={0}><Text weight="semibold">{d.id} · {d.cn}</Text><Text type="supporting" size="xsm">Giao {d.ngayGiao} · {d.lines.length} dòng · giá cũ có thể đã đổi</Text></VStack><Text hasTabularNumbers>{vnd(tongDon(d.lines).tong)}</Text></HStack>
                </SelectableCard>
              ))}
            </VStack>
          )}
          {n === "lap" && (
            <Card padding={4}><MetadataList columns="single" label={{ width: 140 }}>
              <MetadataListItem label="Mẫu">Mẫu thứ 2-4-6 · Sen Hồ Tây CN02</MetadataListItem>
              <MetadataListItem label="Lần sinh tiếp theo">02/12/2026 08:00</MetadataListItem>
              <MetadataListItem label="Số dòng">3 dòng · {vnd(4494000)}</MetadataListItem>
            </MetadataList></Card>
          )}
        </VStack>
      </Cong>
    </Trang>
  );
}
