// M1/M2: màn Bán hàng (bán nhanh / bán thường) + khung dùng chung cho các hộp thoại thanh toán.
import { useState } from "react";
import type { ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Token } from "@astryxdesign/core/Token";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Item } from "@astryxdesign/core/Item";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Banknote, Clock, Lock, Plus, ScanLine, Search, Trash2, UserPlus, Truck, Wifi, WifiOff, Percent, MoreHorizontal, Gift } from "lucide-react";
import { Kv, Money, Note, StateBar, useNarrow } from "./kit";
import { canTra, gioHang, kg, khachMau, kmTuDong, lineTotal, menhGia, nguoiBan, nhomHang, num, products, tabsHoaDon, tienHang, vnd } from "./data";
import type { Line, Product } from "./data";

export type PosState = "ok" | "rong" | "offline" | "chuaca" | "quyen";
const posStates: { v: PosState; label: string }[] = [
  { v: "ok", label: "Đang bán" }, { v: "rong", label: "Giỏ rỗng" }, { v: "offline", label: "Mất mạng" }, { v: "chuaca", label: "Chưa mở ca" }, { v: "quyen", label: "Không quyền" },
];

function Shortcuts() {
  const keys: [string, string][] = [["F2", "Tìm hàng"], ["F3", "Hoá đơn mới"], ["F4", "Khách hàng"], ["F6", "Nhập nhanh"], ["F8", "Giảm giá"], ["F9", "Thanh toán"], ["F10", "Giao hàng"]];
  return (
    <LayoutFooter hasDivider padding={2}>
      <HStack gap={4} wrap="wrap" vAlign="center">
        {keys.map(([k, t]) => (
          <HStack key={k} gap={1} vAlign="center"><Kbd keys={k} /><Text type="supporting" color="secondary">{t}</Text></HStack>
        ))}
      </HStack>
    </LayoutFooter>
  );
}

function InvoiceTabs({ active, onChange }: { active: string; onChange: (v: string) => void }) {
  return (
    <HStack gap={2} vAlign="center" width="100%">
      <TabList value={active} onChange={onChange} size="sm">
        {tabsHoaDon.map((t) => (
          <Tab key={t.id} value={t.id} label={t.id} endContent={<Text type="supporting" color="secondary" hasTabularNumbers>{t.dong} dòng · {num(t.tong)}</Text>} />
        ))}
      </TabList>
      <IconButton label="Thêm hoá đơn (F3)" tooltip="Thêm hoá đơn (F3)" icon={<Icon icon={Plus} />} variant="ghost" size="sm" />
    </HStack>
  );
}

function HsdBadge({ days }: { days: number }) {
  if (days > 3) return <Text type="supporting" color="secondary">còn {days} ngày</Text>;
  return <Badge variant="warning" label={`còn ${days} ngày`} />;
}

function LinesTable({ lines }: { lines: Line[] }) {
  const narrow = useNarrow();
  if (narrow) {
    return (
      <VStack gap={0}>
        {lines.map((l) => (
          <Item key={l.ma} label={l.ten} description={`${kg(l.sl)} kg × ${num(l.gia)} · Lô ${l.lo} · còn ${l.hsd} ngày${l.giamPct ? ` · giảm ${l.giamPct}%` : ""}`} endContent={<Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text>} />
        ))}
      </VStack>
    );
  }
  const cols: TableColumn<Line>[] = [
    { key: "stt", header: "#", width: pixel(40), renderCell: (l) => <Text type="supporting" color="secondary">{l.stt}</Text> },
    {
      key: "ten", header: "Tên hàng · lô", width: proportional(2, { minWidth: 200 }),
      renderCell: (l) => (
        <VStack gap={0}>
          <Text type="body" weight="medium">{l.ten}</Text>
          <HStack gap={2} vAlign="center"><Text type="supporting" color="secondary">{l.ma} · Lô {l.lo}</Text><HsdBadge days={l.hsd} /></HStack>
          {l.ghiChu ? <Text type="supporting" color="secondary">Ghi chú: {l.ghiChu}</Text> : null}
        </VStack>
      ),
    },
    { key: "sl", header: "SL (kg)", align: "end", width: pixel(96), renderCell: (l) => <Text hasTabularNumbers>{kg(l.sl)}</Text> },
    { key: "gia", header: "Đơn giá", align: "end", width: pixel(104), renderCell: (l) => <Text hasTabularNumbers>{num(l.gia)}</Text> },
    { key: "giam", header: "Giảm giá", align: "end", width: pixel(96), renderCell: (l) => (l.giamPct ? <Badge variant="success" label={`${l.giamPct} %`} /> : <Text color="secondary">—</Text>) },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(112), renderCell: (l) => <Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text> },
    { key: "x", header: "", width: pixel(48), renderCell: () => <IconButton label="Xoá dòng" icon={<Icon icon={Trash2} />} variant="ghost" size="sm" /> },
  ];
  return <Table data={lines} columns={cols} idKey="ma" density="balanced" />;
}

function NoLines() {
  return <EmptyState icon={<Icon icon={ScanLine} size="lg" />} title="Hoá đơn chưa có hàng" description="Quét mã vạch, gõ tên hàng (F2) hoặc chọn từ lưới sản phẩm để thêm dòng đầu tiên." />;
}

/** Khung phải: khách, người bán, tổng tiền, khách đưa/tiền thừa, nút thanh toán. */
export function CheckoutPanel({ empty = false, compact = false, offline = false }: { empty?: boolean; compact?: boolean; offline?: boolean }) {
  const [khachDua, setKhachDua] = useState(700000);
  const hang = empty ? 0 : tienHang;
  const km = empty ? 0 : kmTuDong;
  const can = hang - km;
  const thua = Math.max(0, khachDua - can);
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center">
        <TextInput label="Khách hàng (F4)" isLabelHidden value={empty ? "" : "Chị Hương · 0912 345 678"} onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Tìm khách theo tên, SĐT (F4)" width="100%" />
        <IconButton label="Thêm nhanh khách" tooltip="Thêm nhanh khách" icon={<Icon icon={UserPlus} />} variant="secondary" />
      </HStack>
      {!empty ? (
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Token label={`${khachMau.ma} · ${khachMau.nhom}`} size="sm" color="green" />
          <Token label={`${khachMau.diem} điểm`} size="sm" color="orange" />
          <Token label="Nợ 0 ₫ / hạn mức 2.000.000 ₫" size="sm" />
        </HStack>
      ) : null}
      <HStack gap={2}>
        <Selector label="Người bán" size="sm" value="Hải" onChange={() => {}} options={nguoiBan} width="50%" />
        <Selector label="Bảng giá" size="sm" value="Bảng giá chung" onChange={() => {}} options={["Bảng giá chung", "Giá khách quen"]} width="50%" />
      </HStack>
      <Divider />
      <Kv k="Tổng tiền hàng" v={vnd(hang)} />
      <Kv k={<HStack gap={1} vAlign="center"><Icon icon={Gift} size="sm" color="success" /><Text color="secondary">Khuyến mãi tự động</Text></HStack>} v={<Text color="accent" weight="medium" hasTabularNumbers>{vnd(-km)}</Text>} />
      <HStack gap={2} vAlign="end">
        <NumberInput label="Giảm giá cả đơn (F8)" size="sm" value={0} onChange={() => {}} units="₫" formatValue={num} width={190} />
        <SegmentedControl label="Đơn vị giảm" size="sm" value="d" onChange={() => {}}>
          <SegmentedControlItem value="d" label="₫" /><SegmentedControlItem value="p" label="%" />
        </SegmentedControl>
      </HStack>
      <Kv k="Thu khác (phí túi, ship…)" v={vnd(0)} />
      <Divider />
      <Kv strong k="Khách cần trả" v={<Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(can)}</Text>} />
      {!compact && !empty ? (
        <Banner status="info" title="Mua thêm 316.200 ₫ để giảm 50.000 ₫" description="Khuyến mãi “Hoá đơn từ 1.000.000 ₫” — hiện đang áp “Hoá đơn từ 600.000 ₫ giảm 30.000 ₫” (KM tốt nhất)." container="card" />
      ) : null}
      <NumberInput label="Khách đưa" value={khachDua} onChange={setKhachDua} units="₫" formatValue={num} width="100%" />
      <HStack gap={2} wrap="wrap">
        <Button label="Vừa đủ" size="sm" onClick={() => setKhachDua(can)} />
        {[700000, 800000, 1000000].map((v) => <Button key={v} label={num(v)} size="sm" onClick={() => setKhachDua(v)} />)}
      </HStack>
      <Kv k="Tiền thừa trả khách" v={<Text type="large" weight="semibold" color={thua > 0 ? "accent" : "secondary"} hasTabularNumbers>{vnd(thua)}</Text>} />
      <HStack gap={2}>
        <Button label="Thanh toán (F9)" variant="primary" size="lg" width="100%" icon={<Icon icon={Banknote} />} isDisabled={empty} />
        <Button label="Giao hàng (F10)" size="lg" width="100%" icon={<Icon icon={Truck} />} isDisabled={empty} />
      </HStack>
      {offline ? <Text type="supporting" color="secondary">Đang mất mạng: ghi nợ tạm ẩn; đơn lưu vào hàng đợi đồng bộ.</Text> : null}
    </VStack>
  );
}

/** Lưới sản phẩm (bán thường). */
function ProductGrid({ nhom, onNhom }: { nhom: string; onNhom: (n: string) => void }) {
  const list = products.filter((p) => nhom === "Tất cả" || p.nhom === nhom);
  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap">
        {nhomHang.map((n) => (
          <Button key={n} label={n} size="sm" variant={n === nhom ? "primary" : "secondary"} onClick={() => onNhom(n)} />
        ))}
      </HStack>
      {list.length === 0 ? <EmptyState isCompact title="Nhóm này chưa có hàng" description="Chọn nhóm khác hoặc thêm hàng mới vào nhóm." /> : null}
      <Grid columns={{ minWidth: 168, max: 5 }} gap={3}>
        {list.map((p) => <ProductTile key={p.id} p={p} />)}
      </Grid>
    </VStack>
  );
}

function ProductTile({ p }: { p: Product }) {
  const het = p.ton <= 0;
  return (
    <ClickableCard label={`Thêm ${p.ten}`} padding={3} isDisabled={het}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="center" hAlign="between">
          <Avatar name={p.ten} shape="rounded" size={40} tooltip={false} />
          {het ? <Badge variant="error" label="Hết hàng" /> : p.hsd <= 2 ? <Badge variant="warning" label={`Hạn ${p.hsd} ngày`} /> : null}
        </HStack>
        <Text type="body" weight="medium" maxLines={2}>{p.ten}</Text>
        <Text type="body" weight="semibold" color="accent" hasTabularNumbers>{num(p.gia)} ₫/{p.ban}</Text>
        <VStack gap={0}><Text type="supporting" color="secondary">Tồn {kg(p.ton)} {p.ban}</Text>{het ? null : <Text type="supporting" color="secondary">Lô {p.lo}</Text>}</VStack>
      </VStack>
    </ClickableCard>
  );
}

function ChuaMoCa() {
  return (
    <EmptyState icon={<Icon icon={Clock} size="lg" />} title="Chưa mở ca bán hàng" description="Cần mở ca và nhập tiền đầu ca (đếm theo mệnh giá) trước khi lập hoá đơn." actions={<Button label="Mở ca" variant="primary" href="#ban-le-mo-dong-ca" />} />
  );
}
function KhongQuyen() {
  return <EmptyState icon={<Icon icon={Lock} size="lg" />} title="Bạn không có quyền bán hàng" description="Tài khoản chưa được cấp quyền pos.sell. Liên hệ chủ cửa hàng để được cấp quyền." />;
}

export type Overlay = (c: { isOpen: boolean; setOpen: (v: boolean) => void }) => ReactNode;

export function PosScreen({ mode = "nhanh", route = "/pos (Pos.tsx)", change, overlay, reopenLabel, initial = "ok" }: { mode?: "nhanh" | "thuong"; route?: string; change: string; overlay?: Overlay; reopenLabel?: string; initial?: PosState }) {
  const narrow = useNarrow();
  const [state, setState] = useState<PosState>(initial);
  const [tab, setTab] = useState("HD000124");
  const [quick, setQuick] = useState(true);
  const [nhom, setNhom] = useState("Tất cả");
  const [isOpen, setOpen] = useState(!!overlay);
  const empty = state === "rong";
  const blocked = state === "chuaca" || state === "quyen";
  const view = mode === "nhanh" ? "nhanh" : "thuong";

  const head = (
    <LayoutHeader hasDivider padding={3}>
      <VStack gap={2} width="100%">
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <Note route={route} change={change} />
          <HStack gap={2} vAlign="center" wrap="wrap">
            {overlay ? <Button label={reopenLabel ?? "Mở lại hộp thoại"} size="sm" onClick={() => setOpen(true)} /> : null}
            <StateBar value={state} onChange={setState} options={posStates} />
          </HStack>
        </HStack>
        {state === "offline" ? <Banner status="warning" icon={<Icon icon={WifiOff} />} title="Mất kết nối mạng" description="Hoá đơn vẫn lập được và lưu vào hàng đợi (3 đơn chờ đồng bộ). Ghi nợ, QR tự xác nhận và đổi điểm tạm khoá." container="card" /> : null}
        {!blocked ? <InvoiceTabs active={tab} onChange={setTab} /> : null}
        {!blocked ? (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <TextInput label="Tìm hàng" isLabelHidden value="" onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Tìm hàng theo mã, tên (F2/F3)…" width={narrow ? "100%" : 360} />
            <Button label="Quét mã (F4)" icon={<Icon icon={ScanLine} />} />
            <SegmentedControl label="Chế độ bán" value={view} onChange={() => {}}>
              <SegmentedControlItem value="nhanh" label="Bán nhanh" />
              <SegmentedControlItem value="thuong" label="Bán thường" />
            </SegmentedControl>
            <Switch label="Nhập nhanh (F6)" value={quick} onChange={setQuick} size="sm" />
            <DropdownMenu button={{ label: "Ca Lan", variant: "ghost", icon: <Icon icon={MoreHorizontal} /> }} hasChevron={false}>
              <DropdownMenuItem label="Thu / chi két" />
              <DropdownMenuItem label="Đóng ca" />
              <DropdownMenuItem label="Hoá đơn đang chờ đồng bộ" />
            </DropdownMenu>
          </HStack>
        ) : null}
      </VStack>
    </LayoutHeader>
  );

  let main: ReactNode;
  if (state === "chuaca") main = <ChuaMoCa />;
  else if (state === "quyen") main = <KhongQuyen />;
  else if (mode === "nhanh") main = empty ? <NoLines /> : <LinesTable lines={gioHang} />;
  else main = <ProductGrid nhom={nhom} onNhom={setNhom} />;

  const side: ReactNode = blocked ? null : mode === "nhanh" ? <CheckoutPanel empty={empty} offline={state === "offline"} /> : (
    <VStack gap={3}>
      <HStack hAlign="between" vAlign="center"><Text type="label">Giỏ hàng · {empty ? 0 : gioHang.length} dòng</Text><Button label="Xoá hết" variant="ghost" size="sm" /></HStack>
      {empty ? <Text type="supporting" color="secondary">Chạm vào ô hàng bên trái để thêm vào giỏ.</Text> : gioHang.map((l) => (
        <Item key={l.ma} density="compact" label={l.ten} description={`${kg(l.sl)} kg × ${num(l.gia)}${l.giamPct ? ` · giảm ${l.giamPct}%` : ""}`} endContent={<Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text>} />
      ))}
      <Divider />
      <CheckoutPanel empty={empty} compact offline={state === "offline"} />
    </VStack>
  );

  return (
    <ErpFrame active="/pos">
      {narrow ? (
        <Layout height="auto" header={head} content={<LayoutContent padding={3}><VStack gap={4}>{main}{side}</VStack></LayoutContent>} />
      ) : (
        <Layout header={head} content={<LayoutContent padding={4}>{main}</LayoutContent>} end={side ? <LayoutPanel width={400} hasDivider padding={4}>{side}</LayoutPanel> : undefined} footer={!blocked ? <Shortcuts /> : undefined} />
      )}
      {overlay ? overlay({ isOpen, setOpen }) : null}
    </ErpFrame>
  );
}

export const BanNhanh = () => <PosScreen mode="nhanh" change="SỬA: tab nhiều hoá đơn kèm tổng tiền, tiền thừa + KM + lô FEFO hiện ngay, gợi ý KM sắp đạt, thanh phím tắt (kiểu KiotViet)" />;
export const BanThuong = () => <PosScreen mode="thuong" route="/pos (chế độ Lưới ảnh)" change="SỬA: chip nhóm hàng, ô hàng có nhãn tồn + hạn dùng; giỏ rút gọn bên phải" />;
