// M2. Xem nhanh một hàng: 4 tab Thông tin / Tồn kho / Lô – HSD / Thẻ kho (panel phải trên máy tính, ngăn kéo trên điện thoại).
import { useEffect, useState } from "react";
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
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Divider } from "@astryxdesign/core/Divider";
import { Pencil, Copy, Printer, LineChart, MoreHorizontal, X, Ban, Merge, Trash2, Lock, RotateCcw } from "lucide-react";
import { get, items } from "../../api";
import { useCan } from "../../store";
import { fmtDate, fmtDateTime, DOC_TYPES, unitLabel } from "../../format";
import { Dot, Num, dayBadge, nf, pctBp, qty, vnd, type Product } from "./kit";

export type QTab = "info" | "stock" | "lots" | "card";

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [s, setS] = useState<{ data?: T; loading: boolean; err?: unknown }>({ loading: true });
  useEffect(() => {
    let live = true;
    setS({ loading: true });
    fn().then((d) => live && setS({ data: d, loading: false })).catch((e) => live && setS({ loading: false, err: e }));
    return () => { live = false; };
  }, deps); // eslint-disable-line
  return s;
}

const Loading = () => <VStack gap={2}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={32} index={i} />)}</VStack>;

function InfoTab({ p, groupName, canCost, canPrice }: { p: Product; groupName: string; canCost: boolean; canPrice: boolean }) {
  const prices = useLoad(() => (canPrice ? get("/prices", { productId: p.id }, { silent: true }).then((r) => items<any>(r)) : Promise.resolve([])), [p.id]);
  const detail = useLoad(() => get(`/products/${p.id}`, undefined, { silent: true }), [p.id]);
  const d: any = detail.data;
  const margin = canCost && p.price && p.avgCost ? Math.round(((p.price - p.avgCost) / p.price) * 10000) : null;
  return (
    <VStack gap={4}>
      <MetadataList columns="single" label={{ position: "start", width: 150 }}>
        <MetadataListItem label="Mã vạch">{p.barcode ?? "—"}</MetadataListItem>
        <MetadataListItem label="Đơn vị">{[`${unitLabel(p.baseUnit)} (đơn vị chính)`, ...(p.units ?? []).filter((u) => u.unit !== p.baseUnit).map((u) => `${unitLabel(u.unit)} = ${nf(u.factorMilli / 1000)} ${unitLabel(p.baseUnit)}`)].join(" · ")}</MetadataListItem>
        <MetadataListItem label="Nhóm hàng">{groupName || "—"}</MetadataListItem>
        <MetadataListItem label="Xuất xứ">{p.origin || "—"}</MetadataListItem>
        {(prices.data ?? []).map((x: any) => <MetadataListItem key={x.id} label={x.priceListName}>{vnd(x.unitPrice)}</MetadataListItem>)}
        {canPrice && !(prices.data ?? []).length && !prices.loading ? <MetadataListItem label="Giá bán">Chưa có giá</MetadataListItem> : null}
        {p.kind !== "service" ? <MetadataListItem label="Giá vốn bình quân">{canCost ? `${vnd(p.avgCost)}${margin != null ? ` · biên ${pctBp(margin)}` : ""}` : "Ẩn (thiếu quyền xem giá vốn)"}</MetadataListItem> : null}
        {p.kind !== "service" ? <MetadataListItem label="HSD mặc định">{p.shelfLifeDays ? `${p.shelfLifeDays} ngày kể từ ngày nhập` : "Không đặt"}</MetadataListItem> : null}
        {p.kind !== "service" ? <MetadataListItem label="Tồn tối thiểu">{qty(p.minStockMilli ?? 0, p.baseUnit)}</MetadataListItem> : null}
        <MetadataListItem label="Thuế GTGT">{p.vatRateBp == null ? "Theo mặc định" : p.vatRateBp === -1 ? "Không chịu thuế" : `${p.vatRateBp / 100}%`}</MetadataListItem>
        <MetadataListItem label="Mô tả">{d?.description ?? p.description ?? "—"}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
}

function StockTab({ p }: { p: Product }) {
  const r = useLoad(() => get(`/products/${p.id}/stock`, undefined, { silent: true }), [p.id]);
  if (r.loading) return <Loading />;
  const d: any = r.data;
  if (!d || !d.items.length) return <EmptyState isCompact title="Chưa có tồn" description="Chưa có lô nào ở bất kỳ vị trí nào. Tạo đơn đặt NCC hoặc phiếu nhập để có hàng." />;
  return (
    <VStack gap={3}>
      <Table<any> data={d.items} idKey="locationId" density="compact" columns={[
        { key: "name", header: "Vị trí", width: proportional(2, { minWidth: 150 }) },
        { key: "onHandMilli", header: "Tồn", align: "end", width: pixel(100), renderCell: (x) => nf(x.onHandMilli / 1000) },
        { key: "reservedMilli", header: "Giữ", align: "end", width: pixel(80), renderCell: (x) => nf(x.reservedMilli / 1000) },
        { key: "availableMilli", header: "Khả dụng", align: "end", width: pixel(100), renderCell: (x) => nf(x.availableMilli / 1000) },
      ]} />
      <HStack hAlign="between"><Text weight="semibold">Tổng khả dụng</Text><Text weight="semibold">{qty(d.total.availableMilli, p.baseUnit)}</Text></HStack>
      <Text type="supporting">Giữ = đơn sỉ đang soạn và đơn online chờ giao.</Text>
    </VStack>
  );
}

export const lotSuggest = (days: number | null, status: string) => (status === "quarantine" ? "Cách ly – chờ xử lý" : days == null ? "" : days <= 0 ? "Xuất huỷ" : days <= 2 ? "Giảm giá xả cuối ngày" : days <= 5 ? "Bán trước (FEFO)" : "");

function LotsTab({ p, canView, onWaste, onTrace }: { p: Product; canView: boolean; onWaste?: (lot: any) => void; onTrace?: (lotCode: string) => void }) {
  const r = useLoad(() => get("/stock/lots", { productId: p.id, limit: 100 }, { silent: true }).then((x) => items<any>(x)), [p.id]);
  if (!canView) return <EmptyState isCompact title="Bạn chưa có quyền" description="Cần quyền xem kho (inventory.view) để xem lô." />;
  if (r.loading) return <Loading />;
  const now = Date.now();
  const lots = (r.data ?? []).map((l: any) => ({ ...l, days: l.expiresAt ? Math.ceil((Date.parse(l.expiresAt) - now) / 86400_000) : null })).sort((a: any, b: any) => (a.days ?? 1e9) - (b.days ?? 1e9));
  if (!lots.length) return <EmptyState isCompact title="Chưa có lô tồn" description="Lô được tạo khi ghi sổ phiếu nhập hàng." />;
  const urgent = lots.find((l: any) => l.days != null && l.days <= 2 && l.status === "active");
  return (
    <VStack gap={3}>
      {urgent ? <Banner status="warning" title={`Lô ${urgent.lotCode} còn ${urgent.days <= 0 ? "dưới 1" : urgent.days} ngày`} description="Gợi ý: giảm giá xả cuối ngày hoặc đưa lên quầy trước." container="section" collapsible={false} /> : null}
      <Table<any> data={lots} idKey="id" density="compact" columns={[
        { key: "lotCode", header: "Lô", width: proportional(2, { minWidth: 130 }), renderCell: (l) => <VStack gap={0}><Text>{l.lotCode}</Text><Text type="supporting">{`Nhập ${fmtDate(l.receivedAt)}`}</Text></VStack> },
        { key: "days", header: "HSD", width: pixel(112), renderCell: (l) => (l.status === "quarantine" ? <Dot variant="error" label="Cách ly" /> : dayBadge(l.days)) },
        { key: "qty", header: "Còn", align: "end", width: pixel(90), renderCell: (l) => nf(l.qtyOnHandMilli / 1000) },
        { key: "hint", header: "Gợi ý", width: proportional(2, { minWidth: 120 }), renderCell: (l) => <Text type="supporting">{lotSuggest(l.days, l.status)}</Text> },
        { key: "act", header: "", width: pixel(60), renderCell: (l) => (
          <DropdownMenu hasChevron={false} button={{ label: "Thao tác lô", isIconOnly: true, icon: <Icon icon={MoreHorizontal} />, variant: "ghost", size: "sm" }}
            items={[{ label: "Xuất huỷ", icon: <Icon icon={Trash2} />, variant: "destructive", onClick: () => onWaste?.(l) }, { label: "Truy vết lô " + l.lotCode, icon: <Icon icon={LineChart} />, onClick: () => onTrace?.(l.lotCode) }]} />
        ) },
      ]} />
    </VStack>
  );
}

function CardTab({ p, onOpenDoc }: { p: Product; onOpenDoc?: (refId: number) => void }) {
  const [type, setType] = useState("");
  const r = useLoad(() => get("/stock/card", { productId: p.id }, { silent: true }), [p.id]);
  if (r.loading) return <Loading />;
  const d: any = r.data;
  const moves = ((d?.moves ?? []) as any[]).filter((m) => !type || m.moveType === type).slice().reverse().slice(0, 100);
  if (!d || !d.moves.length) return <EmptyState isCompact title="Chưa có giao dịch" description="Thẻ kho ghi mọi lần nhập, bán, huỷ, kiểm kê." />;
  const types = Array.from(new Set((d.moves as any[]).map((m) => m.moveType)));
  const LABEL: Record<string, string> = { receipt: "Nhập", sale: "Bán", return: "Trả hàng", waste: "Huỷ", adjust: "Điều chỉnh", transfer_out: "Chuyển đi", transfer_in: "Chuyển đến", internal_use: "Xuất nội bộ" };
  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap">
        <Button size="sm" variant={type ? "ghost" : "secondary"} label="Mọi loại" onClick={() => setType("")} />
        {types.map((t) => <Button key={t as string} size="sm" variant={type === t ? "secondary" : "ghost"} label={LABEL[t as string] ?? (t as string)} onClick={() => setType(t as string)} />)}
      </HStack>
      <Table<any> data={moves} idKey="id" density="compact" columns={[
        { key: "at", header: "Thời gian", width: pixel(120), renderCell: (m) => fmtDateTime(m.at) },
        { key: "ref", header: "Chứng từ", width: proportional(2, { minWidth: 110 }), renderCell: (m) => (m.refType === "stock_doc" && onOpenDoc ? <Button size="sm" variant="ghost" label={m.refCode ?? `#${m.refId}`} onClick={() => onOpenDoc(m.refId)} /> : <Text>{`${LABEL[m.moveType] ?? m.moveType}${m.refCode ? " · " + m.refCode : ""}`}</Text>) },
        { key: "d", header: "SL", align: "end", width: pixel(84), renderCell: (m) => <Num tone={m.qtyDeltaMilli < 0 ? "red" : "green"}>{`${m.qtyDeltaMilli > 0 ? "+" : ""}${nf(m.qtyDeltaMilli / 1000)}`}</Num> },
        { key: "b", header: "Tồn sau", align: "end", width: pixel(84), renderCell: (m) => nf(m.balanceMilli / 1000) },
      ]} />
      <Text type="supporting">{`Tồn đầu ${nf(d.openingMilli / 1000)} · tồn cuối ${nf(d.closingMilli / 1000)} (${unitLabel(p.baseUnit)}). Hiện 100 dòng gần nhất.`}</Text>
    </VStack>
  );
}

export function QuickHead({ p, groupName, onClose }: { p: Product; groupName: string; onClose?: () => void }) {
  return (
    <HStack gap={3} vAlign="center" hAlign="between">
      <VStack gap={0.5}>
        <Heading level={3}>{p.name}</Heading>
        <Text type="supporting">{`${p.sku}${groupName ? " · " + groupName : ""}`}</Text>
        <HStack gap={2} wrap="wrap">
          {p.kind === "service" ? <Dot variant="accent" label="Dịch vụ" /> : null}
          {p.sellByWeight ? <Dot variant="neutral" label="Bán theo cân" /> : null}
          <Dot variant={p.active === false ? "neutral" : "success"} label={p.active === false ? "Ngừng bán" : "Đang bán"} />
        </HStack>
      </VStack>
      {onClose ? <IconButton label="Đóng (Esc)" icon={<Icon icon={X} />} variant="ghost" onClick={onClose} /> : null}
    </HStack>
  );
}

export type QuickActions = {
  onEdit: () => void; onCopy: () => void; onLabel: () => void; onAnalysis: () => void; onToggle: () => void; onMerge: () => void; onDelete: () => void;
  onWaste?: (lot: any) => void; onTrace?: (lotCode: string) => void; onOpenDoc?: (id: number) => void;
};

export function QuickBody({ p, groupName, tab: tab0 = "info", actions, onClose }: { p: Product; groupName: string; tab?: QTab; actions: QuickActions; onClose?: () => void }) {
  const can = useCan();
  const [tab, setTab] = useState<QTab>(tab0);
  useEffect(() => setTab(tab0), [p.id]); // eslint-disable-line
  const service = p.kind === "service";
  return (
    <VStack gap={3} padding={4}>
      <QuickHead p={p} groupName={groupName} onClose={onClose} />
      <TabList value={tab} onChange={(v: string) => setTab(v as QTab)} hasDivider>
        <Tab value="info" label="Thông tin" />
        {!service ? <Tab value="stock" label="Tồn kho" /> : null}
        {!service && can("inventory.view") ? <Tab value="lots" label="Lô – HSD" /> : null}
        {!service && can("inventory.view") ? <Tab value="card" label="Thẻ kho" /> : null}
      </TabList>
      {tab === "info" ? <InfoTab p={p} groupName={groupName} canCost={can("prices.view_cost")} canPrice={can("prices.view_sell")} /> : null}
      {tab === "stock" ? <StockTab p={p} /> : null}
      {tab === "lots" ? <LotsTab p={p} canView={can("inventory.view")} onWaste={actions.onWaste} onTrace={actions.onTrace} /> : null}
      {tab === "card" ? <CardTab p={p} onOpenDoc={actions.onOpenDoc} /> : null}
      <Divider />
      <HStack gap={2} wrap="wrap">
        {can("products.write") ? <Button variant="primary" label="Sửa" icon={<Icon icon={Pencil} />} onClick={actions.onEdit} /> : null}
        {can("products.write") ? <Button label="Sao chép" icon={<Icon icon={Copy} />} onClick={actions.onCopy} /> : null}
        {!service ? <Button label="In tem" icon={<Icon icon={Printer} />} onClick={actions.onLabel} /> : null}
        {can("reports.view") && !service ? <Button label="Phân tích" icon={<Icon icon={LineChart} />} onClick={actions.onAnalysis} /> : null}
        {can("products.write") ? (
          <DropdownMenu hasChevron={false} button={{ label: "Thêm thao tác", isIconOnly: true, icon: <Icon icon={MoreHorizontal} />, variant: "ghost" }}
            items={[
              { label: p.active === false ? "Cho bán lại" : "Ngừng bán", icon: <Icon icon={p.active === false ? RotateCcw : Ban} />, onClick: actions.onToggle },
              ...(!service ? [{ label: "Gộp mã trùng", icon: <Icon icon={Merge} />, onClick: actions.onMerge }] : []),
              { label: "Xoá", icon: <Icon icon={Trash2} />, variant: "destructive" as const, onClick: actions.onDelete },
            ]} />
        ) : <Icon icon={Lock} />}
      </HStack>
    </VStack>
  );
}
