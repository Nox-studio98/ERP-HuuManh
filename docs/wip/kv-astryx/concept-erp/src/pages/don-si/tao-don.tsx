import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Token } from "@astryxdesign/core/Token";
import { Grid } from "@astryxdesign/core/Grid";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Divider } from "@astryxdesign/core/Divider";
import { Trash2, Copy, ImageUp, FileText, Plus, ListPlus } from "lucide-react";
import { DON, HANG, KHACH, hang, kg, tinhDong, tongDon, vnd, type Dong } from "./data";
import { BangDT, Tien, Trang, useNhoGon } from "./kit";

type L = { ma: string; sl: number; thue: number };
const DAU: L[] = [{ ma: "TAO-ENVY", sl: 12000, thue: 5 }, { ma: "CAM-MY", sl: 20000, thue: 5 }, { ma: "XOAI-HL", sl: 10000, thue: 5 }];
const LON: L[] = [{ ma: "TAO-ENVY", sl: 30000, thue: 5 }, { ma: "CAM-MY", sl: 40000, thue: 5 }, { ma: "XOAI-HL", sl: 20000, thue: 5 }, { ma: "NUOC-CAM", sl: 48000, thue: 8 }];
const moNo = KHACH.cn.map((c, i) => ({ ...c, mo: [7583250, 4494000, 4437000][i], qua: i === 2 ? 1200000 : 0 }));
const dangMo = moNo.reduce((a, c) => a + c.mo, 0);

type Row = Record<string, unknown> & { i: number; l: L };
type HM = "ok" | "vuot" | "qua-han" | "ca-hai";

function CoCauNo({ che }: { che: HM }) {
  return (
    <BangDT idKey="ma" data={moNo.map((c) => ({ ...c, qua: che === "vuot" ? 0 : c.qua }))} columns={[
      { key: "ten", header: "Chi nhánh", renderCell: (r: any) => <Text>{String(r.ten)}</Text> },
      { key: "no", header: "Dư nợ hoá đơn", align: "end", renderCell: (r: any) => <Tien v={vnd(Number(r.no))} /> },
      { key: "mo", header: "Đơn đang mở", align: "end", renderCell: (r: any) => <Tien v={vnd(Number(r.mo))} /> },
      { key: "qua", header: "Quá hạn", align: "end", renderCell: (r: any) => Number(r.qua) ? <Badge variant="error" label={vnd(Number(r.qua))} /> : <Tien v="—" /> },
    ]} />
  );
}

function HopThoai({ mo, dong, tong, ban }: { mo: boolean; dong: () => void; tong: number; ban: HM }) {
  const nho = useNhoGon();
  const [che, setChe] = useState<HM>(ban === "ok" ? "vuot" : ban);
  const vuot = KHACH.duNo + dangMo + tong - KHACH.hanMuc;
  const noi = (
    <VStack gap={4}>
      <Heading level={4}>Đơn này chưa lưu được</Heading>
      {che !== "qua-han" && <Banner status="error" title={`Vượt hạn mức chung ${vnd(Math.max(vuot, 1))}`} description={`${KHACH.ten} có hạn mức ${vnd(KHACH.hanMuc)}. Dư nợ ${vnd(KHACH.duNo)} + đơn đang mở ${vnd(dangMo)} + đơn này ${vnd(tong)}.`} />}
      {che !== "vuot" && <Banner status="warning" title="Có hoá đơn quá hạn 1 ngày: 1.200.000 ₫ (CN03)" description="HD000109 hạn 29/11. Theo quy định cửa hàng cần thu trước khi giao thêm." />}
      <CoCauNo che={che} />
      <Text type="supporting" size="xsm">Hạn mức tính trên tổng đã gồm thuế, chung cho cả công ty mẹ.</Text>
      <VStack gap={2}>
        <Button label="Thu bớt nợ bằng QR" variant="primary" href="#don-si-thu-no-qr" />
        <Button label="Gửi chủ duyệt vượt hạn mức (b2b.credit_override)" />
        <Button label="Giảm đơn: quay lại bỏ bớt dòng" variant="ghost" onClick={dong} />
      </VStack>
      <Text type="supporting" size="xsm">Xem thử tình huống khác:</Text>
      <SegmentedControl label="Tình huống" value={che} onChange={(v) => setChe(v as HM)} size="sm">
        <SegmentedControlItem value="vuot" label="Vượt hạn mức" />
        <SegmentedControlItem value="qua-han" label="Có nợ quá hạn" />
        <SegmentedControlItem value="ca-hai" label="Cả hai" />
      </SegmentedControl>

    </VStack>
  );
  return nho ? <BottomSheet isOpen={mo} onOpenChange={(o) => !o && dong()} label="Vượt hạn mức" height="tall" padding={4}>{noi}</BottomSheet>
    : <Dialog isOpen={mo} onOpenChange={(o) => !o && dong()} width={640}>{noi}</Dialog>;
}

export function TaoDon({ dau = "ok" }: { dau?: HM }) {
  const nho = useNhoGon();
  const [ls, setLs] = useState<L[]>(dau === "ok" ? DAU : LON);
  const [tab, setTab] = useState("d1");
  const [mo, setMo] = useState(dau !== "ok");
  const [tim, setTim] = useState("");
  const dongs: Dong[] = ls.map((l) => ({ ma: l.ma, sl: l.sl, thue: l.thue }));
  const so = tongDon(dongs);
  const dung = KHACH.duNo + dangMo + so.tong;
  const pt = Math.round((dung / KHACH.hanMuc) * 100);
  const vuot = dung > KHACH.hanMuc;
  const rows: Row[] = ls.map((l, i) => ({ i: i + 1, l }));
  const dat = (i: number, p: Partial<L>) => setLs((a) => a.map((x, k) => (k === i ? { ...x, ...p } : x)));

  const cols: TableColumn<Row>[] = [
    { key: "i", header: "#", width: pixel(36) },
    { key: "ten", header: "Hàng", width: proportional(3, { minWidth: 200 }), renderCell: (r) => { const h = hang(r.l.ma); return <VStack gap={0}><Text>{h.ten}</Text><Text type="supporting" size="xsm">{h.ma} · tồn {h.dvt === "kg" ? kg(h.ton) + " kg" : h.ton / 1000 + " chai"}</Text></VStack>; } },
    { key: "sl", header: "Số lượng (kg)", align: "end", width: pixel(140), renderCell: (r) => <NumberInput label="Số lượng" isLabelHidden size="sm" value={r.l.sl / 1000} min={0} step={0.5} onChange={(v) => dat(r.i - 1, { sl: Math.round(v * 1000) })} /> },
    { key: "gia", header: "Đơn giá", align: "end", width: pixel(150), renderCell: (r) => { const h = hang(r.l.ma); const lech = h.giaTruoc && Math.abs(h.gia - h.giaTruoc) / h.giaTruoc > 0.03; return <VStack gap={0} align="end"><Tien v={vnd(h.gia)} />{h.giaTruoc ? <Text size="xsm" type="supporting">Lần trước {vnd(h.giaTruoc)} ({h.ngayTruoc}){lech ? ` · +${Math.round((h.gia - h.giaTruoc!) / h.giaTruoc! * 100)}%` : ""}</Text> : <Text size="xsm" type="supporting">Chưa bán cho khách</Text>}</VStack>; } },
    { key: "thue", header: "Thuế", width: pixel(96), renderCell: (r) => <Selector label="Thuế" isLabelHidden size="sm" value={String(r.l.thue)} onChange={(v) => dat(r.i - 1, { thue: Number(v) })} options={["0", "5", "8", "10"].map((x) => ({ value: x, label: x + "%" }))} /> },
    { key: "tt", header: "Gồm thuế", align: "end", width: pixel(124), renderCell: (r) => <Tien v={vnd(tinhDong({ ma: r.l.ma, sl: r.l.sl, thue: r.l.thue }).tong)} bold /> },
    { key: "x", header: "", width: pixel(44), renderCell: (r) => <IconButton label="Xoá dòng" size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => setLs((a) => a.filter((_, k) => k !== r.i - 1))} /> },
  ];

  const phai = (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={5}>Đơn gần đây của khách</Heading>
        {DON.filter((d) => d.khachMa === "KH-0007" && d.tt !== "huy").slice(0, 3).map((d) => (
          <Card key={d.id} padding={3}><VStack gap={1}>
            <HStack justify="between"><Text weight="semibold" size="sm">{d.id}</Text><Text size="sm" hasTabularNumbers>{vnd(tongDon(d.lines).tong)}</Text></HStack>
            <Text type="supporting" size="xsm">{d.cn} · {d.ngayGiao} · {d.lines.length} dòng</Text>
            <Button label="Sao chép đơn này" size="sm" icon={<Copy size={14} />} onClick={() => setLs(d.lines.map((x) => ({ ma: x.ma, sl: x.sl, thue: hang(x.ma).thue })))} />
          </VStack></Card>
        ))}
      </VStack>
      <VStack gap={2}>
        <Heading level={5}>Khách hay đặt</Heading>
        <HStack gap={1} wrap="wrap">{["CAM-MY", "TAO-ENVY", "XOAI-HL", "NUOC-CAM"].map((m) => <Token key={m} label={hang(m).ten} size="sm" icon={<Plus size={12} />} onClick={() => setLs((a) => [...a, { ma: m, sl: 5000, thue: hang(m).thue }])} />)}</HStack>
        <Text type="supporting" size="xsm">Gợi ý theo 90 ngày gần nhất. Bấm để thêm 5 kg.</Text>
      </VStack>
    </VStack>
  );

  const chan = (
    <HStack justify="between" align="center" gap={3} wrap="wrap">
      <VStack gap={0.5}>
        <Text type="supporting" size="xsm">Tổng cộng ({ls.length} dòng, đã gồm thuế {vnd(so.thue)})</Text>
        <Heading level={3}>{vnd(so.tong)}</Heading>
      </VStack>
      <HStack gap={2} wrap="wrap">
        <Button label="Huỷ" variant="ghost" href="#don-si-danh-sach" />
        <Button label={vuot ? "Lưu đơn… (xem hạn mức)" : "Lưu đơn"} variant="primary" onClick={() => vuot && setMo(true)} endContent={nho ? undefined : <Kbd keys="F9" />} />
      </HStack>
    </HStack>
  );

  return (
    <Trang active="/b2b-orders" title="Tạo đơn bán sỉ" phai={phai} phaiRong={320} footer={chan}
      base="Sheet “Tạo đơn bán sỉ” trên /b2b-orders · SỬA: thành màn bán hàng đầy đủ (tab nhiều đơn, F-phím, cột thuế dòng, giá lần trước, sao chép đơn gần đây) · MỚI: hạn mức công ty mẹ hiện trước khi lưu">
      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} size="sm">
          <Tab value="d1" label="Đơn 1 · Sen Hồ Tây CN01" />
          <Tab value="d2" label="Đơn 2 · Góc Phố CN02" />
          <Tab value="d3" label="+ Đơn mới" />
        </TabList>
        <Grid columns={{ minWidth: nho ? 240 : 200, repeat: "fit" }} gap={3}>
          <Selector label="Khách mẹ (F4)" hasSearch value="KH-0007" onChange={() => {}} options={[{ value: "KH-0007", label: "KH-0007 · Nhà hàng Sen Hồ Tây" }, { value: "KH-0003", label: "KH-0003 · Chuỗi cà phê Góc Phố" }, { value: "KH-0015", label: "KH-0015 · Trường MN Hoa Sen" }]} />
          <Selector label="Chi nhánh giao" value="KH-0007-CN01" onChange={() => {}} options={KHACH.cn.map((c) => ({ value: c.ma, label: `${c.ten} · ${c.nguoiNhan}` }))} />
          <DateInput label="Ngày giao" value="2026-12-01" onChange={() => {}} />
          <Selector label="Khung giờ giao" value="s" onChange={() => {}} options={[{ value: "s", label: "06:00–08:00" }, { value: "s2", label: "08:00–10:00" }, { value: "c", label: "14:00–16:00" }]} />
        </Grid>
        <Card padding={3} variant={vuot ? "red" : pt > 85 ? "orange" : "muted"}>
          <VStack gap={2}>
            <HStack justify="between" align="center" wrap="wrap" gap={2}>
              <Text weight="semibold">Hạn mức công ty mẹ {KHACH.ma}</Text>
              <Text size="sm" hasTabularNumbers>{vnd(dung)} / {vnd(KHACH.hanMuc)}</Text>
            </HStack>
            <ProgressBar label="Hạn mức đã dùng" isLabelHidden value={Math.min(pt, 100)} variant={vuot ? "error" : pt > 85 ? "warning" : "success"} />
            <Text type="supporting" size="xsm">Dư nợ {vnd(KHACH.duNo)} + đơn đang mở {vnd(dangMo)} + đơn này {vnd(so.tong)}. {vuot ? `Vượt ${vnd(dung - KHACH.hanMuc)}: lưu sẽ bị chặn.` : `Còn ${vnd(KHACH.hanMuc - dung)} sau đơn này.`} Tính trên tổng đã gồm thuế.</Text>
          </VStack>
        </Card>
        <HStack gap={2} wrap="wrap" align="center">
          <StackFlex><TextInput label="Gõ mã hoặc tên hàng (F2)" isLabelHidden startIcon="search" value={tim} onChange={setTim} width="100%" placeholder="Gõ mã hoặc tên hàng (F2), Enter để thêm" /></StackFlex>
          <Button label="Chọn nhiều (F8)" icon={<ListPlus size={16} />} />
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button label="Nhập từ ảnh · Zalo · Excel" size="sm" icon={<ImageUp size={16} />} href="#don-si-nhap-loat-1" />
          <Button label="Từ báo giá" size="sm" icon={<FileText size={16} />} href="#don-si-nguon-don" />
          <Button label="Sao chép đơn cũ" size="sm" icon={<Copy size={16} />} href="#don-si-nguon-don" />
        </HStack>
        {nho ? (
          <VStack gap={2}>{rows.map((r) => { const h = hang(r.l.ma); const t = tinhDong({ ma: r.l.ma, sl: r.l.sl, thue: r.l.thue }); return (
            <Card key={r.i} padding={3}><VStack gap={2}>
              <HStack justify="between"><Text weight="semibold">{h.ten}</Text><IconButton label="Xoá" size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => setLs((a) => a.filter((_, k) => k !== r.i - 1))} /></HStack>
              <Text type="supporting" size="xsm">{vnd(h.gia)}/{h.dvt}{h.giaTruoc ? ` · lần trước ${vnd(h.giaTruoc)} (${h.ngayTruoc})` : ""} · tồn {kg(h.ton)}</Text>
              <HStack gap={2} align="end"><NumberInput label="Số lượng (kg)" size="sm" value={r.l.sl / 1000} min={0} step={0.5} onChange={(v) => dat(r.i - 1, { sl: Math.round(v * 1000) })} width={140} /><Text hasTabularNumbers weight="semibold">{vnd(t.tong)}</Text></HStack>
            </VStack></Card>); })}</VStack>
        ) : <Table<Row> data={rows} columns={cols} idKey="i" density="compact" emptyState={<Text>Chưa có hàng. Gõ mã hàng ở ô trên.</Text>} />}
        <Text type="supporting" size="xsm">{HANG.length} mặt hàng có thể thêm. Dòng thiếu số lượng hoặc vượt tồn sẽ được báo đỏ trước khi lưu.</Text>
        <Divider />
      </VStack>
      <HopThoai mo={mo} dong={() => setMo(false)} tong={so.tong} ban={dau} />
    </Trang>
  );
}
const StackFlex = ({ children }: { children: React.ReactNode }) => <VStack width="100%" maxWidth={560}>{children}</VStack>;
export const HanMuc = () => <TaoDon dau="vuot" />;
