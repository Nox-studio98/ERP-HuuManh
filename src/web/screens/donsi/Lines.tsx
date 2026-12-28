// Bộ nhập dòng hàng (Astryx) dùng cho báo giá và mẫu đơn lặp: tìm hàng, số lượng, đơn vị, thuế, thành tiền.
import { vatRateText } from "../../../worker/lib/customer-vat";
import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { ArrowDown, ArrowUp, ArrowUpDown, Trash2 } from "lucide-react";
import { get, items } from "../../api";
import { unitLabel, num } from "../../format";
import { useAsync, useDebounced } from "../../components/ui";
import { VAT_OPTIONS, factorOfLine, gridAmount, gridListPricePerUnit, gridPricePerUnit, lineFor, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import type { Group } from "../hh/kit";
import { HStack, VStack, Tien, useNarrow, vnd } from "./kit";
import { MoneyBox } from "../../components/money-box";

/** Tên nhóm hàng của một dòng ("Gốc › Con") và thứ hạng nhóm trong cây nhóm (để xếp dòng theo nhóm). */
function groupInfo(groups: Group[] | undefined) {
  const byId = new Map((groups ?? []).map((g) => [g.id, g]));
  const roots = (groups ?? []).filter((g) => !g.parentId);
  const order = roots.flatMap((r) => [r, ...(groups ?? []).filter((c) => c.parentId === r.id)]).map((g) => g.id);
  const name = (id?: number | null) => { const g = id ? byId.get(id) : undefined; return g ? (g.parentId && byId.get(g.parentId) ? `${byId.get(g.parentId)!.name} › ${g.name}` : g.name) : ""; };
  const rank = (id?: number | null) => { const i = id ? order.indexOf(id) : -1; return i < 0 ? 1e9 : i; };
  return { name, rank };
}

export function LinesEditor({ lines, setLines, customer, showPrice = true, canEditPrice = false, groups, tools }: {
  lines: GridLine[]; setLines: (f: (l: GridLine[]) => GridLine[]) => void; customer: { id: number; customerGroupId?: number | null } | null; showPrice?: boolean;
  /** Cho sửa đơn giá tại chỗ (người có quyền duyệt). */ canEditPrice?: boolean;
  /** Cây nhóm hàng: hiện tên nhóm dưới tên hàng và bật nút "Xếp theo nhóm hàng". */ groups?: Group[];
  /** Nút thêm hàng khác (chọn nhiều, theo nhóm…) cạnh ô tìm. */ tools?: React.ReactNode;
}) {
  const gi = groupInfo(groups);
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
  const doi = (key: string, d: -1 | 1) => setLines((a) => { const i = a.findIndex((l) => l.key === key), j = i + d; if (i < 0 || j < 0 || j >= a.length) return a; const b = [...a]; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const gid = (l: GridLine) => l.product.groupId ?? null;
  const xepNhom = () => setLines((a) => a.map((l, i) => ({ l, i })).sort((x, y) => gi.rank(gid(x.l)) - gi.rank(gid(y.l)) || x.i - y.i).map((x) => x.l));
  const nhieuNhom = new Set(lines.map(gid)).size > 1;
  const moveBtns = (l: GridLine, i: number) => (
    <HStack gap={0}>
      <IconButton label={`Đưa ${l.product.name} lên`} size="sm" variant="ghost" icon={<ArrowUp size={14} />} isDisabled={i === 0} onClick={() => doi(l.key, -1)} />
      <IconButton label={`Đưa ${l.product.name} xuống`} size="sm" variant="ghost" icon={<ArrowDown size={14} />} isDisabled={i === lines.length - 1} onClick={() => doi(l.key, 1)} />
    </HStack>
  );
  const priceInput = (l: GridLine) => {
    const shown = gridPricePerUnit(l);
    const listShown = gridListPricePerUnit(l);
    const f = factorOfLine(l);
    const u = unitLabel(l.unit);
    if (!canEditPrice) {
      return (
        <VStack gap={0} align="end">
          <Text hasTabularNumbers>{vnd(shown)}</Text>
          {l.unit !== l.product.baseUnit ? <Text type="supporting" size="xsm">/{u}</Text> : null}
          {l.source === "suggested" ? <Badge variant="warning" label="Giá gợi ý" /> : null}
        </VStack>
      );
    }
    return (
      <VStack gap={0} align="end">
        <MoneyBox
          label={`Đơn giá ${l.product.name}`}
          isLabelHidden
          size="sm"
          value={shown || undefined}
          min={0}
          onChange={(v: number | null) => {
            const perUnit = Math.max(0, Math.round(v || 0));
            const base = f === 1000 ? perUnit : Math.round((perUnit * 1000) / f);
            dat(l.key, { unitPricePerUnit: perUnit, unitPrice: base });
          }}
          width={112}
        />
        {listShown != null && shown !== listShown ? (
          <Text type="supporting" size="xsm">bảng {vnd(listShown)}/{u}</Text>
        ) : l.unit !== l.product.baseUnit ? (
          <Text type="supporting" size="xsm">₫/{u}</Text>
        ) : null}
      </VStack>
    );
  };
  const units = (l: GridLine) => [...new Set([l.product.baseUnit, ...(l.product.units ?? []).map((u) => u.unit)])];
  const qtyInput = (l: GridLine) => (
    <NumberInput label={`Số lượng ${l.product.name}`} isLabelHidden size="sm" hasClear formatValue={num} value={l.qty || undefined} min={0} step={0.5} onChange={(v: number | null) => dat(l.key, { qty: v || 0 })} width={92} />
  );
  const unitInput = (l: GridLine) => (l.product.units?.length ?? 0) > 0
    ? <Selector label="Đơn vị" isLabelHidden size="sm" value={l.unit} onChange={(v) => dat(l.key, { unit: v, unitPricePerUnit: undefined })} options={units(l).map((u) => ({ value: u, label: unitLabel(u) }))} width={84} />
    : <Text type="supporting">{unitLabel(l.unit)}</Text>;
  // thuế khoá theo loại khách (góp ý khách 12/12/2026): chỉ hiển thị, đổi ở hồ sơ khách (Loại khách thuế)
  const vatInput = (l: GridLine) => l.vatLocked
    ? <Text hasTabularNumbers data-testid="si-vat-locked">{vatRateText(l.vatRateBp)}</Text>
    : <Selector label={`Thuế ${l.product.name}`} isLabelHidden size="sm" value={String(l.vatRateBp)} onChange={(v) => dat(l.key, { vatRateBp: Number(v) })} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} width={84} />;
  const cols: TableColumn<GridLine & Record<string, unknown>>[] = [
    { key: "n", header: "Hàng", width: proportional(3, { minWidth: 160 }), renderCell: (l) => <VStack gap={0}><Text>{l.product.name}</Text><Text type="supporting" size="xsm">{[l.product.sku, gi.name(gid(l))].filter(Boolean).join(" · ")}</Text></VStack> },
    { key: "q", header: "Số lượng", align: "end", width: pixel(176), renderCell: (l) => <HStack gap={1} align="center" justify="end">{qtyInput(l)}{unitInput(l)}</HStack> },
    ...(showPrice ? [{ key: "p", header: "Đơn giá", align: "end" as const, width: pixel(canEditPrice ? 136 : 126), renderCell: (l: GridLine) => priceInput(l) }] : []),
    { key: "v", header: "Thuế", width: pixel(92), renderCell: (l) => vatInput(l) },
    ...(showPrice ? [{ key: "t", header: "Thành tiền", align: "end" as const, width: pixel(112), renderCell: (l: GridLine) => <Tien v={l.qty > 0 ? vnd(gridAmount(l)) : "—"} bold /> }] : []),
    { key: "x", header: "", width: pixel(104), renderCell: (l) => <HStack gap={0} justify="end">{moveBtns(l, lines.findIndex((x) => x.key === l.key))}<IconButton label={`Xoá ${l.product.name}`} size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(l.key)} /></HStack> },
  ];
  const emptyBox = (
    <EmptyState
      isCompact
      title="Chưa có hàng"
      description="Gõ mã hoặc tên hàng ở ô trên, chọn nhiều hàng, thêm theo nhóm hoặc nhập từ file Excel/CSV."
    />
  );
  return (
    <VStack gap={3} width="100%">
      <HStack gap={2} align="center" wrap="wrap">
        <VStack width="min(100%, 340px)">
          <TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={tim} onChange={setTim} width="100%" placeholder="Gõ mã hoặc tên hàng, bấm hàng để thêm" />
        </VStack>
        {tools}
        {groups && nhieuNhom ? <Button label="Xếp theo nhóm hàng" variant="ghost" size="sm" icon={<ArrowUpDown size={14} />} onClick={xepNhom} /> : null}
      </HStack>
      {tim.trim() && (found.data ?? []).length > 0 && (
        <Card padding={2}><VStack gap={1}>{found.data!.map((p) => <Button key={p.id} variant="ghost" label={`${p.name}${p.sku ? " · " + p.sku : ""}`} onClick={() => add(p)} />)}</VStack></Card>
      )}
      {nho ? (
        <VStack gap={2}>
          {lines.length === 0 ? emptyBox : null}
          {lines.map((l, i) => (
            <Card key={l.key} padding={3}><VStack gap={2}>
              <HStack justify="between" align="center"><VStack gap={0}><Text weight="semibold">{l.product.name}</Text>{gi.name(gid(l)) ? <Text type="supporting" size="xsm">{gi.name(gid(l))}</Text> : null}</VStack><HStack gap={0}>{moveBtns(l, i)}<IconButton label={`Xoá ${l.product.name}`} size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(l.key)} /></HStack></HStack>
              <HStack gap={2} align="center" wrap="wrap">{qtyInput(l)}{unitInput(l)}{vatInput(l)}</HStack>
              {showPrice && canEditPrice ? <HStack gap={2} align="center" justify="between">{priceInput(l)}<Text hasTabularNumbers weight="semibold">{l.qty > 0 ? vnd(gridAmount(l)) : "—"}</Text></HStack>
                : showPrice ? <HStack justify="between"><Text type="supporting" size="xsm">{vnd(gridPricePerUnit(l))}/{unitLabel(l.unit)}</Text><Text hasTabularNumbers weight="semibold">{l.qty > 0 ? vnd(gridAmount(l)) : "—"}</Text></HStack> : null}
            </VStack></Card>
          ))}
        </VStack>
      ) : <Table<GridLine & Record<string, unknown>> data={lines as any} columns={cols} idKey="key" density="compact" emptyState={emptyBox} />}
    </VStack>
  );
}
