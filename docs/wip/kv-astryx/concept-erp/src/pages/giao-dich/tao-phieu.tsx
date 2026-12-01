// M2. Tạo / sửa phiếu nhập: bảng sửa tại chỗ + cột tóm tắt NCC / nợ / giảm giá / cần trả / trả NCC ngay (KiotViet).
import { useState } from "react";
import type { ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Icon } from "@astryxdesign/core/Icon";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Search, Trash2, Zap, FileSpreadsheet, Save, Check } from "lucide-react";
import { DONG_PHIEU, HANG, vnd } from "./data";
import type { Dong } from "./data";
import { Note, useCompact } from "./kit";

const NCC_OPTS = [
  { value: "dl", label: "Nông sản Đà Lạt – anh Tùng", description: "Nợ 41.200.000 ₫ · hạn 7 ngày" },
  { value: "lb", label: "Vựa trái cây Long Biên", description: "Hết nợ · hạn 3 ngày" },
  { value: "ch", label: "Đại lý Cherry Mỹ – chị Hạnh", description: "Nợ 18.540.000 ₫ · hạn 15 ngày" },
];

function Row2({ k, v, bold }: { k: string; v: ReactNode; bold?: boolean }) {
  return <HStack vAlign="center"><StackItem size="fill"><Text color="secondary" size="sm">{k}</Text></StackItem><Text weight={bold ? "semibold" : "normal"} hasTabularNumbers>{v}</Text></HStack>;
}
function Dx({ n }: { n: string }) { return <Badge variant="purple" label={`${n} · đề xuất, chờ duyệt`} />; }

export function TaoPhieuBody({ compact, dx, setDx }: { compact: boolean; dx: boolean; setDx: (v: boolean) => void }) {
  const [lines, setLines] = useState<Dong[]>(DONG_PHIEU);
  const [giam, setGiam] = useState(500_000);
  const [chiPhi, setChiPhi] = useState(400_000);
  const [vat, setVat] = useState(0);
  const [tra, setTra] = useState(10_000_000);
  const [ncc, setNcc] = useState("dl");
  const [tab, setTab] = useState("p1");
  const [q, setQ] = useState("");
  const [fast, setFast] = useState(false);
  const tienHang = lines.reduce((s, d) => s + Math.round((d.slThuc / 1000) * d.gia), 0);
  const canTra = tienHang - (dx ? giam : 0) + (dx ? chiPhi + vat : 0);
  const conLai = canTra - (dx ? tra : 0);
  const upd = (i: number, patch: Partial<Dong>) => setLines((ls) => ls.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const sug = q ? HANG.filter((h) => h.ten.toLowerCase().includes(q.toLowerCase())) : [];

  const cols = [
    { key: "stt", header: "#", width: pixel(40), renderCell: (d: Dong) => <Text>{d.stt}</Text> },
    { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 140 }), renderCell: (d: Dong) => <VStack gap={0.5}><Text weight="semibold" maxLines={1}>{d.ten}</Text>
      {dx && d.giaCu && d.gia > d.giaCu ? <Badge variant="warning" label={`Giá tăng ${(((d.gia - d.giaCu) / d.giaCu) * 100).toFixed(1).replace(".", ",")}% · biên lãi 31%`} /> : <Text size="xsm" color="secondary">ĐVT {d.dvt}</Text>}</VStack> },
    { key: "slCt", header: "SL theo CT", width: pixel(96), align: "end" as const, renderCell: (d: Dong) => <Text hasTabularNumbers>{(d.slCt / 1000).toFixed(3).replace(".", ",")}</Text> },
    { key: "sl", header: "Thực nhận (kg)", width: pixel(124), align: "end" as const, renderCell: (d: Dong) => {
      const i = lines.indexOf(d);
      return <VStack gap={0.5}><NumberInput label="SL thực nhận" isLabelHidden size="sm" value={d.slThuc / 1000} step={0.5} formatValue={(v) => v.toLocaleString("vi-VN", { minimumFractionDigits: 3 })} onChange={(v) => upd(i, { slThuc: Math.round(v * 1000) })} />
        {d.slThuc !== d.slCt ? <Badge variant="warning" label={`Chênh ${((d.slThuc - d.slCt) / 1000).toFixed(3).replace(".", ",")} kg`} /> : null}</VStack>;
    } },
    { key: "gia", header: "Đơn giá nhập", width: pixel(124), align: "end" as const, renderCell: (d: Dong) => {
      const i = lines.indexOf(d);
      return <NumberInput label="Đơn giá" isLabelHidden size="sm" isIntegerOnly value={d.gia} step={1000} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => upd(i, { gia: v })} />;
    } },
    ...(dx ? [{ key: "gg", header: "Giảm giá", width: pixel(100), align: "end" as const, renderCell: () => <NumberInput label="Giảm giá dòng" isLabelHidden size="sm" isIntegerOnly value={0} onChange={() => {}} /> }] : []),
    { key: "hsd", header: "HSD", width: pixel(100), renderCell: (d: Dong) => <Text size="sm">{d.hsd}</Text> },
    { key: "tt", header: "Thành tiền", width: pixel(110), align: "end" as const, renderCell: (d: Dong) => <Text weight="semibold" hasTabularNumbers>{Math.round((d.slThuc / 1000) * d.gia).toLocaleString("vi-VN")}</Text> },
    { key: "x", header: "", width: pixel(56), renderCell: (d: Dong) => <IconButton label={`Xoá ${d.ten}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x !== d))} /> },
  ];

  const summary = (
    <VStack gap={3} padding={compact ? 3 : 1}>
      <Heading level={3}>Thông tin phiếu</Heading>
      <Selector label="Nhà cung cấp (F4)" hasSearch options={NCC_OPTS} value={ncc} onChange={(v) => setNcc(v ?? "dl")} />
      <Banner status="warning" title="Nợ hiện tại 41.200.000 ₫" description="Quá hạn 19.000.000 ₫ (PN-20261123-0002)." />
      <TextInput label="Số hoá đơn NCC" value="0001284" onChange={() => {}} description="Để trống = hoá đơn tạm tính" />
      {dx ? <HStack gap={2}><Dx n="DX-1" /></HStack> : null}
      {dx ? <TextInput label="Ngày hoá đơn NCC" value="30/11/2026" onChange={() => {}} /> : null}
      <Divider />
      <Row2 k={`Tiền hàng (${lines.length} dòng)`} v={vnd(tienHang)} />
      {dx ? <NumberInput label="Giảm giá phiếu" size="sm" isIntegerOnly value={giam} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setGiam} units="₫" /> : null}
      {dx ? <NumberInput label="Chi phí nhập (vận chuyển, bốc xếp)" size="sm" isIntegerOnly value={chiPhi} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setChiPhi} units="₫" /> : null}
      {dx ? <NumberInput label="VAT nhập" size="sm" isIntegerOnly value={vat} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setVat} units="₫" /> : null}
      <Row2 k="Cần trả NCC" v={vnd(canTra)} bold />
      {dx ? <NumberInput label="Trả NCC lần này (F8)" size="sm" isIntegerOnly value={tra} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setTra} units="₫" /> : null}
      {dx ? <Selector label="Hình thức trả" size="sm" value="ck" options={[{ value: "ck", label: "Chuyển khoản (kèm VietQR)" }, { value: "tm", label: "Tiền mặt (quỹ cửa hàng)" }]} onChange={() => {}} /> : null}
      <Row2 k="Tính vào công nợ" v={vnd(conLai)} bold />
      <TextArea label="Ghi chú" value="Hàng về sáng sớm, dâu hơi dập 1,5 kg." onChange={() => {}} rows={2} />
    </VStack>
  );

  const lineArea = (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <StackItem size="fill"><TextInput label="Tìm hàng (F3)" isLabelHidden startIcon={<Icon icon={Search} />} placeholder="Tìm hàng theo tên hoặc mã vạch (F3)" value={q} onChange={setQ} hasClear /></StackItem>
        <Switch label="Nhập nhanh (F6)" value={fast} onChange={setFast} size="sm" />
        {compact ? null : <Button label="Thêm theo nhóm / NCC" variant="secondary" size="sm" />}
        {dx && !compact ? <Button label="Nhập Excel (DX-2)" icon={<Icon icon={FileSpreadsheet} />} variant="secondary" size="sm" /> : null}
      </HStack>
      {sug.length ? (
        <VStack gap={1}>{sug.map((h) => <HStack key={h.ten} gap={2}><Text>{h.ten}</Text><Note>giá nhập gần nhất {h.gia.toLocaleString("vi-VN")} ₫/kg</Note></HStack>)}</VStack>
      ) : null}
      {fast ? <Banner status="info" title="Chế độ nhập nhanh" description="Enter chuyển ô kế tiếp; gõ số lượng rồi Tab sang giá, Enter thêm dòng mới." /> : null}
      {compact ? <VStack gap={3}>{lines.map((d, i) => (
        <Card key={d.stt} padding={3} variant="muted"><VStack gap={2}>
          <HStack vAlign="center"><StackItem size="fill"><Text weight="semibold">{d.stt}. {d.ten}</Text></StackItem>
            <IconButton label={`Xoá ${d.ten}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x !== d))} /></HStack>
          <HStack gap={2}>
            <NumberInput label="Thực nhận (kg)" size="sm" value={d.slThuc / 1000} step={0.5} formatValue={(v) => v.toLocaleString("vi-VN", { minimumFractionDigits: 3 })} onChange={(v) => upd(i, { slThuc: Math.round(v * 1000) })} />
            <NumberInput label="Đơn giá nhập" size="sm" isIntegerOnly value={d.gia} step={1000} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => upd(i, { gia: v })} />
          </HStack>
          <HStack><StackItem size="fill"><Note>Theo CT NCC {(d.slCt / 1000).toFixed(3).replace(".", ",")} kg · HSD {d.hsd}</Note></StackItem><Text weight="semibold" hasTabularNumbers>{Math.round((d.slThuc / 1000) * d.gia).toLocaleString("vi-VN")} ₫</Text></HStack>
        </VStack></Card>))}</VStack> : <Table<Dong> data={lines} columns={cols} idKey="stt" density="compact" dividers="rows" verticalAlign="middle" textOverflow="truncate" emptyState={<Note>Chưa có dòng hàng. Gõ tên hàng vào ô tìm phía trên.</Note>} />}
    </VStack>
  );

  return (
    <Layout height="fill" padding={0}
      header={<LayoutHeader hasDivider label="Phiếu nhập"><VStack gap={2} padding={3}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill"><VStack gap={0.5}><Heading level={1}>Tạo phiếu nhập</Heading>
            <Note>Dựa trên: /inventory (DocEditor nhập hàng) · SỬA: bố cục KiotViet (bảng sửa tại chỗ + cột tóm tắt), tab nhiều phiếu; MỚI: giảm giá, chi phí, VAT, trả NCC ngay (đề xuất DX-1,2,3,10)</Note></VStack></StackItem>
          <SegmentedControl label="Phiên bản" size="sm" value={dx ? "dx" : "ht"} onChange={(v) => setDx(v === "dx")}>
            <SegmentedControlItem value="ht" label="Hiện tại" /><SegmentedControlItem value="dx" label="Có đề xuất (chờ duyệt)" />
          </SegmentedControl>
        </HStack>
        <TabList value={tab} onChange={setTab} size="sm">
          <Tab value="p1" label="Phiếu 1 · Đà Lạt" /><Tab value="p2" label="Phiếu 2 · Long Biên" /><Tab value="add" label="+" />
        </TabList>
      </VStack></LayoutHeader>}
      content={<LayoutContent padding={3} label="Dòng hàng">{compact ? <VStack gap={4}>{lineArea}{summary}</VStack> : lineArea}</LayoutContent>}
      footer={<LayoutFooter hasDivider label="Thao tác phiếu"><HStack gap={2} padding={3} vAlign="center" wrap="wrap">
        <StackItem size="fill"><Text weight="semibold" hasTabularNumbers>Cần trả NCC: {vnd(canTra)}</Text></StackItem>
        <Note>Ghi sổ: <Kbd keys="Ctrl+Enter" /></Note>
        <Button label="Huỷ phiếu" variant="destructive" />
        <Button label="Lưu nháp" icon={<Icon icon={Save} />} variant="secondary" />
        <Button label="Ghi sổ" icon={<Icon icon={Check} />} variant="primary" />
      </HStack></LayoutFooter>}
      end={compact ? undefined : <LayoutPanel hasDivider width={300} label="Tóm tắt phiếu">{summary}</LayoutPanel>} />
  );
}

export function TaoPhieu() {
  const compact = useCompact();
  const [dx, setDx] = useState(false);
  return <ErpFrame active="/nhap-hang"><TaoPhieuBody compact={compact} dx={dx} setDx={setDx} /></ErpFrame>;
}
export function TaoPhieuDx() {
  const compact = useCompact();
  const [dx, setDx] = useState(true);
  return <ErpFrame active="/nhap-hang"><TaoPhieuBody compact={compact} dx={dx} setDx={setDx} /></ErpFrame>;
}
export { Zap };
