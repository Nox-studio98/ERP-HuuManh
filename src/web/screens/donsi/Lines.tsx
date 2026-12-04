// Bộ nhập dòng hàng (Astryx) dùng cho báo giá và mẫu đơn lặp: tìm hàng, số lượng, đơn vị, thuế, thành tiền.
import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Trash2 } from "lucide-react";
import { get, items } from "../../api";
import { unitLabel, num } from "../../format";
import { useAsync, useDebounced } from "../../components/ui";
import { VAT_OPTIONS, gridAmount, gridPrice, lineFor, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import { HStack, VStack, Tien, useNarrow, vnd } from "./kit";

export function LinesEditor({ lines, setLines, customer, showPrice = true }: {
  lines: GridLine[]; setLines: (f: (l: GridLine[]) => GridLine[]) => void; customer: { id: number; customerGroupId?: number | null } | null; showPrice?: boolean;
}) {
  const nho = useNarrow();
  const [tim, setTim] = useState("");
  const dtim = useDebounced(tim, 200);
  const found = useAsync(() => (dtim.trim() ? get("/products", { sort: "relevance", q: dtim, limit: 8, active: 1 }, { silent: true }).then((r) => items<ProductLite>(r)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dtim]);
  const add = async (p: ProductLite) => {
    const g = await lineFor(p, { groupId: customer?.customerGroupId, customerId: customer?.id });
    if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested;
    setLines((a) => [...a, g]);
    setTim("");
  };
  const dat = (key: string, p: Partial<GridLine>) => setLines((a) => a.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const bo = (key: string) => setLines((a) => a.filter((l) => l.key !== key));
  const units = (l: GridLine) => [l.product.baseUnit, ...(l.product.units ?? []).map((u) => u.unit)];
  const qtyInput = (l: GridLine) => (
    <NumberInput label={`Số lượng ${l.product.name}`} isLabelHidden size="sm" hasClear formatValue={num} value={l.qty || undefined} min={0} step={0.5} onChange={(v: number | null) => dat(l.key, { qty: v || 0 })} width={92} />
  );
  const unitInput = (l: GridLine) => (l.product.units?.length ?? 0) > 0
    ? <Selector label="Đơn vị" isLabelHidden size="sm" value={l.unit} onChange={(v) => dat(l.key, { unit: v })} options={units(l).map((u) => ({ value: u, label: unitLabel(u) }))} width={84} />
    : <Text type="supporting">{unitLabel(l.unit)}</Text>;
  const vatInput = (l: GridLine) => (
    <Selector label={`Thuế ${l.product.name}`} isLabelHidden size="sm" value={String(l.vatRateBp)} onChange={(v) => dat(l.key, { vatRateBp: Number(v) })} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} width={84} />
  );
  const cols: TableColumn<GridLine & Record<string, unknown>>[] = [
    { key: "n", header: "Hàng", width: proportional(3, { minWidth: 160 }), renderCell: (l) => <VStack gap={0}><Text>{l.product.name}</Text><Text type="supporting" size="xsm">{l.product.sku}</Text></VStack> },
    { key: "q", header: "Số lượng", align: "end", width: pixel(190), renderCell: (l) => <HStack gap={1} align="center" justify="end">{qtyInput(l)}{unitInput(l)}</HStack> },
    ...(showPrice ? [{ key: "p", header: "Đơn giá", align: "end" as const, width: pixel(140), renderCell: (l: GridLine) => <VStack gap={0} align="end"><Text hasTabularNumbers>{vnd(gridPrice(l))}</Text>{l.source === "suggested" ? <Badge variant="warning" label="Giá gợi ý" /> : null}</VStack> }] : []),
    { key: "v", header: "Thuế", width: pixel(100), renderCell: (l) => vatInput(l) },
    ...(showPrice ? [{ key: "t", header: "Thành tiền", align: "end" as const, width: pixel(120), renderCell: (l: GridLine) => <Tien v={l.qty > 0 ? vnd(gridAmount(l)) : "—"} bold /> }] : []),
    { key: "x", header: "", width: pixel(44), renderCell: (l) => <IconButton label={`Xoá ${l.product.name}`} size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(l.key)} /> },
  ];
  return (
    <VStack gap={3}>
      <VStack width="100%" maxWidth={560}>
        <TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={tim} onChange={setTim} width="100%" placeholder="Gõ mã hoặc tên hàng, bấm hàng để thêm" />
      </VStack>
      {tim.trim() && (found.data ?? []).length > 0 && (
        <Card padding={2}><VStack gap={1}>{found.data!.map((p) => <Button key={p.id} variant="ghost" label={`${p.name}${p.sku ? " · " + p.sku : ""}`} onClick={() => add(p)} />)}</VStack></Card>
      )}
      {nho ? (
        <VStack gap={2}>
          {lines.length === 0 ? <Text type="supporting" size="sm">Chưa có hàng. Gõ mã hoặc tên hàng ở ô trên.</Text> : null}
          {lines.map((l) => (
            <Card key={l.key} padding={3}><VStack gap={2}>
              <HStack justify="between" align="center"><Text weight="semibold">{l.product.name}</Text><IconButton label={`Xoá ${l.product.name}`} size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(l.key)} /></HStack>
              <HStack gap={2} align="center" wrap="wrap">{qtyInput(l)}{unitInput(l)}{vatInput(l)}</HStack>
              {showPrice ? <HStack justify="between"><Text type="supporting" size="xsm">{vnd(gridPrice(l))}/{unitLabel(l.unit)}</Text><Text hasTabularNumbers weight="semibold">{l.qty > 0 ? vnd(gridAmount(l)) : "—"}</Text></HStack> : null}
            </VStack></Card>
          ))}
        </VStack>
      ) : <Table<GridLine & Record<string, unknown>> data={lines as any} columns={cols} idKey="key" density="compact" emptyState={<Text>Chưa có hàng. Gõ mã hoặc tên hàng ở ô trên.</Text>} />}
    </VStack>
  );
}
