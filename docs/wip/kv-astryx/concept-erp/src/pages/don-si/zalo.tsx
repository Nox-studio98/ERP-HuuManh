import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Token } from "@astryxdesign/core/Token";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ChatMessageBubble } from "@astryxdesign/core/Chat";
import { Send, Copy } from "lucide-react";
import { vnd } from "./data";
import { BangDT, Cong, Trang, useNhoGon, useXem } from "./kit";

const MAU: Record<string, [string, string]> = {
  don: ["Xác nhận đơn", "Chào anh Tuấn, Rau Huy Hùng xác nhận đơn DS-20261130-0012 giao CN01 Quảng An sáng 01/12 (06:00–08:00).\nTáo Envy NZ 20,000 kg, Cam Mỹ 30,000 kg, Xoài cát Hoà Lộc 15,000 kg, Nước ép cam 24 chai.\nTổng 7.583.250 ₫ (đã gồm thuế GTGT, làm tròn từng dòng). Cảm ơn anh!"],
  giao: ["Giao hàng", "Rau Huy Hùng báo: đơn GH-20261201-0003 đang trên đường tới CN01 Quảng An, dự kiến 07:15. Xoài cát đặt 15,000 · giao 15,350 kg."],
  hd: ["Hoá đơn", "Gửi anh hoá đơn HD000123 (28/11) CN01 Quảng An: 3.028.095 ₫, đã thu 1.000.000 ₫, còn 2.028.095 ₫, hạn 12/12/2026.\nChuyển khoản theo QR đính kèm."],
  no: ["Nhắc nợ", "Chào anh, công nợ Nhà hàng Sen Hồ Tây tính đến 30/11 là 6.215.000 ₫ (CN01 3.180.000 · CN02 1.835.000 · CN03 1.200.000). Quá hạn: HD000109 (CN03) 1.200.000 ₫. Anh vui lòng thanh toán, cảm ơn anh."],
};
export function ZaloSheet() {
  const nho = useNhoGon();
  const [m, setM] = useState("don");
  const [het, setHet] = useState(false);
  const [txt, setTxt] = useState(MAU.don[1]);
  const chon = (k: string) => { setM(k); setTxt(MAU[k][1]); };
  const khoa = m === "no" && het;
  return (
    <Trang active="/b2b-orders" title="Gửi tin Zalo" actions={<Button label="Xong" href="#don-si-chi-tiet" />}
      base="Chia sẻ tin trong message-templates.ts · SỬA: chọn mẫu theo vòng đời (đơn, giao, hoá đơn, nhắc nợ), xem trước bong bóng, sửa từng lần gửi · MỚI: khoá Nhắc nợ khi khách hết nợ">
      <VStack gap={3} maxWidth={560}>
        <SegmentedControl label="Mẫu tin" value={m} onChange={chon} layout={nho ? "fill" : "hug"} size="sm">{Object.entries(MAU).map(([k, [t]]) => <SegmentedControlItem key={k} value={k} label={nho ? t.split(" ")[0] : t} />)}</SegmentedControl>
        {m === "no" && <Switch label="Xem thử: khách đã hết nợ" value={het} onChange={setHet} />}
        {khoa ? <Banner status="info" title="Khách hết nợ nên không gửi nhắc nợ" description="Nhà hàng Sen Hồ Tây không còn hoá đơn chưa thu." /> : (
          <VStack gap={3}>
            <Card variant="muted" padding={3}><VStack gap={2}><Text type="supporting" size="xsm">Xem trước trong Zalo</Text><ChatMessageBubble name="Rau Huy Hùng" metadata="09:14">{txt}</ChatMessageBubble></VStack></Card>
            <TextArea label="Sửa nội dung trước khi gửi" value={txt} onChange={setTxt} rows={5} />
            <HStack gap={1} wrap="wrap"><Text type="supporting" size="xsm">Biến có sẵn:</Text><Token label="{khách}" size="sm" /><Token label="{chi_nhánh}" size="sm" /><Token label="{tổng}" size="sm" /><Token label="{hạn_nợ}" size="sm" /></HStack>
            <HStack gap={2}><Button label="Chia sẻ qua Zalo" variant="primary" icon={<Send size={16} />} /><Button label="Sao chép" icon={<Copy size={16} />} /></HStack>
          </VStack>)}
      </VStack>
    </Trang>
  );
}

const TPL = [{ id: "don", t: "Xác nhận đơn", d: "Khi đơn được xác nhận", s: "Mặc định" }, { id: "giao", t: "Giao hàng", d: "Khi phiếu giao xuất kho", s: "Đã sửa 20/11" }, { id: "hd", t: "Hoá đơn", d: "Khi lập hoá đơn", s: "Mặc định" }, { id: "no", t: "Nhắc nợ", d: "Gửi tay hoặc nhắc định kỳ", s: "Đã sửa 25/11" }];
export function CaiDatMau() {
  const nho2 = () => n2;
  const n2 = useNhoGon();
  const [x, xem] = useXem("ok");
  const [sel, setSel] = useState("no");
  return (
    <Trang active="/settings" title="Cài đặt mẫu tin" xem={xem} actions={<Badge variant="info" label="Đề xuất, chờ duyệt" />}
      base="Mẫu tin cố định trong message-templates.ts · MỚI (đề xuất, chờ duyệt): chủ sửa mẫu, biến cố định, không có biến giá vốn / ghi chú nội bộ">
      <Cong x={x} quyen="settings.write">
        <HStack gap={4} align="start" wrap="wrap">
          <VStack width={nho2() ? "100%" : 420} gap={2}>
            <BangDT idKey="id" hasHover data={TPL as any} columns={[{ key: "t", header: "Mẫu", width: proportional(1.2, { minWidth: 110 }), renderCell: (r: any) => <Button label={r.t} variant="ghost" size="sm" onClick={() => setSel(r.id)} /> }, { key: "d", header: "Khi nào", width: proportional(1.5, { minWidth: 130 }) }, { key: "s", header: "Trạng thái", width: pixel(110) }]} />
          </VStack>
          <Card padding={4} width={nho2() ? "100%" : 440}><VStack gap={3}>
            <Heading level={5}>Sửa mẫu: {TPL.find((z) => z.id === sel)!.t}</Heading>
            <TextArea label="Nội dung" value={MAU[sel][1]} onChange={() => {}} rows={5} />
            <HStack gap={1} wrap="wrap"><Token label="{khách}" size="sm" /><Token label="{chi_nhánh}" size="sm" /><Token label="{tổng}" size="sm" /><Token label="{hạn_nợ}" size="sm" /><Token label="{hotline}" size="sm" /></HStack>
            <Text type="supporting" size="xsm">Không dùng được biến giá vốn hoặc ghi chú nội bộ. Nhân viên chỉ sửa từng lần gửi, không đổi mẫu.</Text>
            <HStack gap={2}><Button label="Lưu mẫu" variant="primary" /><Button label="Khôi phục mặc định" variant="ghost" /></HStack>
          </VStack></Card>
        </HStack>
      </Cong>
    </Trang>
  );
}
void vnd;
