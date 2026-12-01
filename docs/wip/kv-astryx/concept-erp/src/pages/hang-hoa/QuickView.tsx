// M2. Xem nhanh một hàng: 4 tab Thông tin / Tồn kho / Lô – HSD / Thẻ kho (dùng cho panel phải và trang di động).
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Divider } from "@astryxdesign/core/Divider";
import { Pencil, Copy, Printer, LineChart, MoreHorizontal, X, Ban, Merge, Trash2, Boxes, Lock } from "lucide-react";
import { PRODUCTS, LOTS, MOVES, fmtVnd, fmtQty, fmtNum, margin, pct } from "./data";
import type { Product, Lot, Move } from "./data";
import { dayBadge, Dot, useNarrow } from "./kit";

export type QTab = "info" | "stock" | "lots" | "card";

export function QuickHead({ p, onClose }: { p: Product; onClose?: () => void }) {
  return (
    <HStack gap={3} vAlign="center" hAlign="between">
      <HStack gap={3} vAlign="center">
        <Text size="3xl">{p.thumb}</Text>
        <VStack gap={0.5}>
          <Heading level={3}>{p.name}</Heading>
          <Text type="supporting">{`${p.sku} · ${p.group}`}</Text>
          <HStack gap={2} wrap="wrap">
            {p.byWeight ? <Dot variant="neutral" label="Bán theo cân" /> : null}
            {p.lot ? <Dot variant="neutral" label="Quản lý lô" /> : null}
            <Dot variant={p.active ? "success" : "neutral"} label={p.active ? "Đang bán" : "Ngừng bán"} />
          </HStack>
        </VStack>
      </HStack>
      {onClose ? <IconButton label="Đóng (Esc)" icon={<Icon icon={X} />} variant="ghost" onClick={onClose} /> : null}
    </HStack>
  );
}

function InfoTab({ p, canCost }: { p: Product; canCost: boolean }) {
  return (
    <VStack gap={4}>
      <MetadataList columns="single" label={{ position: "start", width: 150 }}>
        <MetadataListItem label="Mã vạch">{p.barcode}</MetadataListItem>
        <MetadataListItem label="Đơn vị">{p.byWeight ? "kg (đơn vị chính) · khay 500 g = 0,500 kg" : `${p.unit} (đơn vị chính)`}</MetadataListItem>
        <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>
        <MetadataListItem label="Giá bán lẻ">{fmtVnd(p.price)}{p.unit === "kg" ? " / kg" : ` / ${p.unit}`}</MetadataListItem>
        <MetadataListItem label="Giá sỉ (công ty)">{fmtVnd(p.wholesale)}</MetadataListItem>
        <MetadataListItem label="Giá vốn bình quân">{canCost ? `${fmtVnd(p.cost)} · biên ${pct(margin(p.price, p.cost))}` : "Ẩn (thiếu quyền xem giá vốn)"}</MetadataListItem>
        <MetadataListItem label="HSD mặc định">{p.lot ? `${p.hsdDays ?? 7} ngày kể từ ngày nhập` : "Không quản lý"}</MetadataListItem>
        <MetadataListItem label="Tồn tối thiểu">{fmtQty(p.min, p.unit)}</MetadataListItem>
        <MetadataListItem label="Thuế GTGT">{`${p.tax}%`}</MetadataListItem>
        <MetadataListItem label="Vị trí">{p.loc}</MetadataListItem>
        <MetadataListItem label="Nhà cung cấp">{p.supplier}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
}

type LocRow = { id: string; loc: string; stock: number; hold: number };
function StockTab({ p }: { p: Product }) {
  const rows: LocRow[] = [
    { id: "a", loc: p.loc, stock: Math.round(p.stock * 0.55), hold: Math.round(p.stock * 0.08) },
    { id: "b", loc: "Kho thường – Pallet 2", stock: Math.round(p.stock * 0.45), hold: 0 },
  ];
  if (p.stock === 0) return <EmptyState isCompact title="Hết hàng" description="Chưa có tồn ở bất kỳ vị trí nào. Tạo đơn đặt NCC để nhập thêm." />;
  return (
    <VStack gap={3}>
      <Table<LocRow> data={rows} idKey="id" density="compact" columns={[
        { key: "loc", header: "Vị trí", width: proportional(2, { minWidth: 150 }) },
        { key: "stock", header: "Tồn", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.stock) },
        { key: "hold", header: "Giữ", align: "end", width: pixel(80), renderCell: (r) => fmtNum(r.hold) },
        { key: "free", header: "Khả dụng", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.stock - r.hold) },
      ]} />
      <HStack hAlign="between"><Text weight="semibold">Tổng</Text><Text weight="semibold">{fmtQty(p.stock, p.unit)}</Text></HStack>
      <Text type="supporting">Giữ = đơn sỉ đang soạn và đơn online chờ giao.</Text>
    </VStack>
  );
}

export function lotSuggest(l: Lot) {
  if (l.hold) return "Cách ly – chờ xử lý";
  if (l.days <= 0) return "Xuất huỷ";
  if (l.days <= 2) return "Giảm giá xả cuối ngày";
  if (l.days <= 5) return "Bán trước (FEFO)";
  return "";
}
function LotsTab({ p, canView }: { p: Product; canView: boolean }) {
  const narrow = useNarrow();
  const lots = LOTS.filter((l) => l.pid === p.id).sort((a, b) => a.days - b.days);
  if (!canView) return <EmptyState isCompact title="Bạn chưa có quyền" description="Cần quyền xem kho (inventory.view) để xem lô." />;
  if (!lots.length) return <EmptyState isCompact title="Chưa có lô tồn" description="Lô được tạo khi ghi sổ phiếu nhập hàng." />;
  const urgent = lots.find((l) => l.days <= 2 && !l.hold);
  return (
    <VStack gap={3}>
      {urgent ? <Banner status="warning" title={`Lô ${urgent.code} còn ${urgent.days} ngày`} description="Gợi ý: giảm giá xả cuối ngày hoặc đưa lên quầy trước." container="section" collapsible={false} /> : null}
      <Table<Lot> data={lots} idKey="id" density="compact" columns={[
        { key: "code", header: "Lô", width: proportional(2, { minWidth: 130 }), renderCell: (l) => <VStack gap={0}><Text>{l.code}</Text><Text type="supporting">{narrow ? l.loc : `Nhập ${l.inDate}`}</Text></VStack> },
        { key: "days", header: "HSD", width: pixel(104), renderCell: (l) => dayBadge(l.days) },
        { key: "qty", header: "Còn", align: "end", width: pixel(96), renderCell: (l) => fmtNum(l.qty) },
        ...(narrow ? [] : [{ key: "loc", header: "Vị trí", width: proportional(2, { minWidth: 120 }) }]),
        { key: "act", header: "", width: pixel(60), renderCell: (l) => (
          <DropdownMenu hasChevron={false} button={{ label: "Thao tác lô", isIconOnly: true, icon: <Icon icon={MoreHorizontal} />, variant: "ghost", size: "sm" }}
            items={[{ label: "Xuất huỷ", icon: <Icon icon={Trash2} />, variant: "destructive" }, { label: "Truy vết lô " + l.code, icon: <Icon icon={Boxes} /> }, { label: "Cách ly", icon: <Icon icon={Lock} /> }]} />
        ) },
      ]} />
    </VStack>
  );
}

function CardTab({ p }: { p: Product }) {
  if (p.id !== "p1") return <EmptyState isCompact title="Chưa có giao dịch trong kỳ" description="Thẻ kho ghi mọi lần nhập, bán, huỷ, kiểm kê." />;
  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap">
        <Button size="sm" variant="secondary" label="30 ngày qua" />
        <Button size="sm" variant="ghost" label="Mọi loại phiếu" />
      </HStack>
      <Table<Move> data={MOVES} idKey="doc" density="compact" columns={[
        { key: "time", header: "Thời gian", width: pixel(100) },
        { key: "doc", header: "Chứng từ", width: proportional(2, { minWidth: 150 }), renderCell: (m) => <VStack gap={0}><Button size="sm" variant="ghost" label={m.doc} /><Text type="supporting">{m.kind}</Text></VStack> },
        { key: "qty", header: "SL", align: "end", width: pixel(90), renderCell: (m) => <Text color={m.qty < 0 ? "secondary" : "accent"}>{(m.qty > 0 ? "+" : "") + fmtNum(m.qty)}</Text> },
        { key: "after", header: "Tồn sau", align: "end", width: pixel(90), renderCell: (m) => fmtNum(m.after) },
      ]} />
    </VStack>
  );
}

export function QuickBody({ p, tab: t0 = "info", canCost = true, canInv = true, onClose, footer = true }: { p: Product; tab?: QTab; canCost?: boolean; canInv?: boolean; onClose?: () => void; footer?: boolean }) {
  const [tab, setTab] = useState<string>(t0);
  const tabs: { v: QTab; l: string }[] = [{ v: "info", l: "Thông tin" }, ...(canInv ? [{ v: "stock" as QTab, l: "Tồn kho" }, { v: "lots" as QTab, l: "Lô – HSD" }, { v: "card" as QTab, l: "Thẻ kho" }] : [])];
  return (
    <VStack gap={4} padding={4}>
      <QuickHead p={p} onClose={onClose} />
      <TabList value={tab} onChange={setTab} hasDivider overflow="scroll">
        {tabs.map((x) => <Tab key={x.v} value={x.v} label={x.l} />)}
      </TabList>
      {tab === "info" ? <InfoTab p={p} canCost={canCost} /> : null}
      {tab === "stock" ? <StockTab p={p} /> : null}
      {tab === "lots" ? <LotsTab p={p} canView={canInv} /> : null}
      {tab === "card" ? <CardTab p={p} /> : null}
      {footer ? (<>
        <Divider />
        <HStack gap={2} wrap="wrap">
          <Button size="sm" label="Sửa" icon={<Icon icon={Pencil} />} variant="primary" />
          <Button size="sm" label="Sao chép" icon={<Icon icon={Copy} />} />
          <Button size="sm" label="In tem" icon={<Icon icon={Printer} />} />
          <Button size="sm" label="Phân tích" icon={<Icon icon={LineChart} />} />
          <DropdownMenu hasChevron={false} button={{ label: "Thêm thao tác", isIconOnly: true, size: "sm", icon: <Icon icon={MoreHorizontal} /> }}
            items={[{ label: "Ngừng bán", icon: <Icon icon={Ban} /> }, { label: "Gộp mã trùng", icon: <Icon icon={Merge} /> }, { label: "Xoá", icon: <Icon icon={Trash2} />, variant: "destructive" }]} />
        </HStack>
      </>) : null}
    </VStack>
  );
}
export const P1 = PRODUCTS[0];
