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
import { Token } from "@astryxdesign/core/Token";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Divider } from "@astryxdesign/core/Divider";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Printer, ScanLine, Truck } from "lucide-react";
import { DON, KHACH, hang, kg, tinhDong, tongDon, vnd, type Don } from "./data";
import { BangDT, Cong, Loc, Nhom, Tien, Trang, useNhoGon, useXem } from "./kit";

const PH = DON.filter((d) => ["xac-nhan", "dang-soan", "moi", "dang-giao"].includes(d.tt));
const COT: [string, string, string[]][] = [["can", "Cần soạn", ["moi", "xac-nhan"]], ["dang", "Đang soạn", ["dang-soan"]], ["giao", "Đang giao", ["dang-giao"]]];
const tongKg = (d: Don) => d.lines.filter((l) => hang(l.ma).dvt === "kg").reduce((a, l) => a + l.sl, 0);

function The({ d }: { d: Don }) {
  return (
    <Card padding={3}><VStack gap={1}>
      <HStack justify="between"><Text weight="semibold" size="sm">GH-{d.id.slice(3, 11)}-{d.id.slice(-4)}</Text><Badge variant="neutral" label={d.gio} /></HStack>
      <Text size="sm">{d.khach}</Text>
      <Text type="supporting" size="xsm">{d.cn} · {d.lines.length} dòng · {kg(tongKg(d))} kg</Text>
      <HStack gap={1}><Button label="Mở phiếu" size="sm" href="#don-si-phieu-giao" /><Button label="In" size="sm" variant="ghost" icon={<Printer size={14} />} /></HStack>
    </VStack></Card>
  );
}

export function SoanGiao() {
  const nho = useNhoGon();
  const [x, xem] = useXem("ok");
  const [t, setT] = useState("can");
  const [nhom, setNhom] = useState("cn");
  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Ngày giao"><TextInput label="Ngày" isLabelHidden value="01/12/2026" onChange={() => {}} /></Nhom>
      <Nhom tieuDe="Tuyến"><Loc label="Tuyến" dau={["t1"]} ds={[["t1", "Tuyến Tây Hồ"], ["t2", "Tuyến Cầu Giấy"], ["t3", "Tuyến Hai Bà Trưng"]]} /></Nhom>
      <Nhom tieuDe="Khung giờ"><Loc label="Khung giờ" dau={["s"]} ds={[["s", "06:00–08:00"], ["s2", "08:00–10:00"], ["c", "14:00–16:00"]]} /></Nhom>
      <Nhom tieuDe="Chi nhánh"><Loc label="Chi nhánh" ds={KHACH.cn.map((c) => [c.ma, c.ten])} /></Nhom>
    </VStack>
  );
  const gop = (
    <Card padding={4}><VStack gap={2}>
      <HStack gap={2} align="center"><Heading level={5}>Soạn gộp theo mặt hàng</Heading><Badge variant="info" label="Đề xuất, chờ duyệt" /></HStack>
      <BangDT idKey="ma" data={[{ ma: "TAO", h: "Táo Envy NZ", t: 42, c: "CN01 20 · CN02 — · CN03 12 · Góc Phố —" }, { ma: "CAM", h: "Cam Mỹ", t: 75, c: "CN01 30 · CN02 25 · CN03 25" }, { ma: "XOAI", h: "Xoài cát Hoà Lộc", t: 45, c: "CN01 15 · CN02 20 · CN03 8" }] as any} columns={[{ key: "h", header: "Hàng", width: proportional(2, { minWidth: 140 }) }, { key: "t", header: "Tổng kg", align: "end", width: pixel(90) }, { key: "c", header: "Chia theo chi nhánh (kg)", width: proportional(3, { minWidth: 220 }) }]} />
      <Text type="supporting" size="xsm">Soạn một lượt theo mặt hàng, sau đó chia về từng phiếu chi nhánh. Phiếu vẫn riêng từng chi nhánh.</Text>
    </VStack></Card>
  );
  return (
    <Trang active="/deliveries" title="Soạn & giao" xem={xem} loc={loc}
      actions={<HStack gap={2}><Button label="In phiếu soạn tổng" icon={<Printer size={16} />} href="#don-si-mau-in" /><Button label="Quét mã phiếu" variant="primary" icon={<ScanLine size={16} />} href="#don-si-phieu-giao" /></HStack>}
      base="/deliveries (Delivery.tsx) · SỬA: bộ lọc trái (ngày, tuyến, khung giờ, chi nhánh), 3 cột việc như bảng kanban · MỚI: nhóm theo tuyến / chi nhánh, (đề xuất) soạn gộp theo mặt hàng">
      <Cong x={x} rongTitle="Không có việc soạn & giao" rongMoTa="Ngày 01/12 chưa có phiếu nào. Hàng chờ về sẽ hiện khi đủ tồn.">
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" align="center">
            <SegmentedControl label="Nhóm theo" value={nhom} onChange={setNhom} size="sm"><SegmentedControlItem value="cn" label="Chi nhánh" /><SegmentedControlItem value="tuyen" label="Tuyến" /><SegmentedControlItem value="hang" label="Mặt hàng (đề xuất)" /></SegmentedControl>
            <Token label="Ngày 01/12" size="sm" onRemove={() => {}} /><Token label="Tuyến Tây Hồ" size="sm" onRemove={() => {}} />
          </HStack>
          <Banner status="warning" title="Sầu riêng Ri6 chờ hàng về" description="Đơn Góc Phố KH-0003 chờ 12,000 kg, dự kiến về 05:30 ngày 01/12." />
          {nhom === "hang" ? gop : nho ? (
            <VStack gap={3}>
              <TabList value={t} onChange={setT} layout="fill">{COT.map(([k, n, s]) => <Tab key={k} value={k} label={`${n} (${PH.filter((d) => s.includes(d.tt)).length})`} />)}</TabList>
              {PH.filter((d) => COT.find((c) => c[0] === t)![2].includes(d.tt)).map((d) => <The key={d.id} d={d} />)}
            </VStack>
          ) : (
            <Grid columns={3} gap={3}>
              {COT.map(([k, n, s]) => (
                <VStack key={k} gap={2}><HStack justify="between"><Heading level={5}>{n}</Heading><Badge label={String(PH.filter((d) => s.includes(d.tt)).length)} /></HStack>
                  {PH.filter((d) => s.includes(d.tt)).map((d) => <The key={d.id} d={d} />)}</VStack>
              ))}
            </Grid>
          )}
        </VStack>
      </Cong>
    </Trang>
  );
}

type R = Record<string, unknown> & { i: number; ma: string; sl: number; giao: number; lo: string };
export function PhieuGiao() {
  const nho = useNhoGon();
  const d = DON[0];
  const [tinh, setTinh] = useState("ok");
  const [gt, setGt] = useState<Record<number, number>>({ 0: 20000, 1: 30000, 2: tinh === "lech" ? 15350 : 15000, 3: 24000 });
  const lech = tinh === "lech";
  const rows: R[] = d.lines.map((l, i) => ({ i, ma: l.ma, sl: l.sl, giao: lech && i === 2 ? 15350 : gt[i] ?? l.sl, lo: ["L1124-A", "L1126-B", "L1129-A", "L1101-N"][i] }));
  const sl = (r: R) => hang(r.ma).dvt === "kg" ? kg(r.sl) + " kg" : r.sl / 1000 + " chai";
  const chenh = tinhDong({ ma: "XOAI-HL", sl: 15350 }).tong - tinhDong({ ma: "XOAI-HL", sl: 15000 }).tong;
  return (
    <Trang active="/deliveries" title="Phiếu giao GH-20261201-0003"
      actions={<HStack gap={2}><Button label="In phiếu" icon={<Printer size={16} />} href="#don-si-mau-in" />{tinh !== "that-bai" && <Button label="Xác nhận giao" variant="primary" icon={<Truck size={16} />} />}</HStack>}
      base="/deliveries/:id (Delivery.tsx) · SỬA: quét lô FEFO, thực giao / từ chối từng dòng · MỚI (đề xuất): chênh cân, thu tiền khi giao">
      <VStack gap={4}>
        <SegmentedControl label="Tình huống" value={tinh} onChange={setTinh} size="sm"><SegmentedControlItem value="ok" label="Bình thường" /><SegmentedControlItem value="lech" label="Lệch số lượng" /><SegmentedControlItem value="that-bai" label="Giao thất bại" /></SegmentedControl>
        <HStack gap={3} wrap="wrap" align="center"><Badge variant="warning" label="Đang soạn" /><Text>{d.khach} · <strong>{d.cn}</strong> · {KHACH.cn[0].nguoiNhan} · {KHACH.cn[0].dc}</Text></HStack>
        {tinh === "that-bai" && <Banner status="error" title="Giao thất bại" description="Khách đóng cửa, không nghe máy. Hàng quay về kho, giữ lô 1 ngày." endContent={<Button label="Hẹn giao lại" size="sm" />}>{null}</Banner>}
        {lech && <Banner status="info" title="Chênh cân khi giao (đề xuất, chờ duyệt)" description={`Xoài cát: đặt 15,000 · giao 15,350 · +${vnd(chenh)}. Hoá đơn tính theo số thực giao, ghi vào tin gửi khách.`} />}
        <HStack gap={2} wrap="wrap"><TextInput label="Quét lô hoặc mã hàng" isLabelHidden startIcon="search" value="" onChange={() => {}} placeholder="Quét mã lô (FEFO gợi ý lô sớm hết hạn trước)" width="min(100%, 520px)" /><Button label="Quét" icon={<ScanLine size={16} />} /></HStack>
        {nho ? rows.map((r) => <Card key={r.i} padding={3}><VStack gap={1}><HStack justify="between"><Text weight="semibold">{hang(r.ma).ten}</Text><Text hasTabularNumbers>{sl(r)}</Text></HStack><Text type="supporting" size="xsm">Lô {r.lo}</Text><NumberInput label="Thực giao" size="sm" value={r.giao / 1000} step={0.5} onChange={() => {}} width={140} /></VStack></Card>)
          : <Table<R> data={rows} idKey="i" density="compact" columns={[
            { key: "t", header: "Hàng", width: proportional(2, { minWidth: 180 }), renderCell: (r) => <Text>{hang(r.ma).ten}</Text> },
            { key: "d", header: "Đặt", align: "end", width: pixel(110), renderCell: (r) => <Tien v={sl(r)} /> },
            { key: "lo", header: "Lô đã quét", width: pixel(130), renderCell: (r) => <Badge variant="success" label={r.lo} /> },
            { key: "g", header: "Thực giao (kg)", align: "end", width: pixel(150), renderCell: (r) => <NumberInput label="Thực giao" isLabelHidden size="sm" value={r.giao / 1000} step={0.5} onChange={(v) => setGt({ ...gt, [r.i]: Math.round(v * 1000) })} /> },
            { key: "c", header: "Chênh", align: "end", width: pixel(90), renderCell: (r) => r.giao === r.sl ? <Tien v="—" /> : <Badge variant="warning" label={`+${kg(r.giao - r.sl)}`} /> },
            { key: "x", header: "", width: pixel(100), renderCell: () => <Button label="Từ chối" size="sm" variant="ghost" /> },
          ]} />}
        <Card padding={3} variant="muted"><HStack gap={3} align="center" justify="between" wrap="wrap"><VStack gap={0}><HStack gap={2}><Text weight="semibold">Khách trả ngay khi giao</Text><Badge variant="info" label="Đề xuất, chờ duyệt" /></HStack><Text type="supporting" size="xsm">Tiền mặt vào quỹ ca hoặc QR; hệ thống lập hoá đơn rồi tự gạch.</Text></VStack><Switch label="Thu tiền khi giao" isLabelHidden value={false} onChange={() => {}} /></HStack></Card>
      </VStack>
    </Trang>
  );
}

export function MauIn() {
  const [kho, setKho] = useState("a4");
  const [gia, setGia] = useState(false);
  const d = DON[0];
  return (
    <Trang active="/deliveries" title="Mẫu in phiếu soạn, phiếu giao"
      actions={<Button label="In thử" variant="primary" icon={<Printer size={16} />} />}
      base="Phiếu in trong Delivery.tsx · SỬA: chọn A4/A5, có/không hiện giá, ô ký nhận · MỚI: phiếu soạn tổng tách theo chi nhánh">
      <VStack gap={4} hAlign="start">
        <HStack gap={3} wrap="wrap" align="center">
          <SegmentedControl label="Khổ giấy" value={kho} onChange={setKho} size="sm"><SegmentedControlItem value="a4" label="A4" /><SegmentedControlItem value="a5" label="A5" /></SegmentedControl>
          <Switch label="Hiện giá và thành tiền" value={gia} onChange={setGia} />
        </HStack>
        <Card padding={6} maxWidth={kho === "a4" ? 640 : 480} elevation="low"><VStack gap={3}>
          <HStack justify="between"><VStack gap={0}><Heading level={4}>Rau Huy Hùng</Heading><Text type="supporting" size="xsm">Phiếu giao hàng · GH-20261201-0003</Text></VStack><Text size="sm">Giao 01/12/2026 06:00–08:00</Text></HStack>
          <Divider />
          <Text size="sm">Người nhận: {KHACH.cn[0].nguoiNhan} · {KHACH.cn[0].dc}</Text>
          <Text size="sm">Khách: {KHACH.ten} ({d.cnMa})</Text>
          <BangDT idKey="ma" data={d.lines.map((l) => ({ ma: l.ma, t: hang(l.ma).ten, sl: hang(l.ma).dvt === "kg" ? kg(l.sl) + " kg" : l.sl / 1000 + " chai", g: vnd(tinhDong(l).tong) })) as any} columns={[{ key: "t", header: "Hàng", width: proportional(2) }, { key: "sl", header: "SL", align: "end", width: pixel(100) }, ...(gia ? [{ key: "g", header: "Thành tiền", align: "end" as const, width: pixel(110) }] : [])]} />
          {gia && <HStack justify="end"><Text weight="semibold">Tổng: {vnd(tongDon(d.lines).tong)}</Text></HStack>}
          <HStack justify="between" paddingBlockStart={6}><VStack gap={6}><Text size="sm">Người giao</Text><Text type="supporting" size="xsm">(ký, ghi họ tên)</Text></VStack><VStack gap={6}><Text size="sm">Người nhận</Text><Text type="supporting" size="xsm">(ký, ghi họ tên)</Text></VStack></HStack>
        </VStack></Card>
      </VStack>
    </Trang>
  );
}
