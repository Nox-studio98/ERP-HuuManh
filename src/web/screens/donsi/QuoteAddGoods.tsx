// Thêm nhiều hàng vào báo giá: "Theo nhóm hàng" (mọi hàng đang bán trong nhóm, giá theo bảng giá của khách) và "Chọn từng hàng" (lọc nhóm + tìm, tick nhiều).
import { useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { get, items } from "../../api";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { gridPrice, linesFor, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import { groupOptions } from "../hh/ProductForm";
import type { Group } from "../hh/kit";
import { FormDialog, HStack, VStack } from "./kit";

type Cust = { id: number; customerGroupId?: number | null } | null;

/** Dựng dòng báo giá cho các hàng: bỏ hàng đã có, lấy giá theo khách; hàng chưa có giá bán (và không có gợi ý) được đếm để báo lại. */
export async function buildQuoteLines(ps: ProductLite[], have: Set<number>, cust: Cust) {
  const fresh = [...new Map(ps.filter((p) => !have.has(p.id)).map((p) => [p.id, p] as const)).values()];
  const built = await linesFor(fresh, { groupId: cust?.customerGroupId, customerId: cust?.id });
  const lines: GridLine[] = [], noPrice: string[] = [];
  for (const g of built) {
    if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested;
    if (gridPrice(g) > 0) lines.push(g); else noPrice.push(g.product.name);
  }
  return { lines, noPrice, dup: ps.length - fresh.length };
}

/** Mọi hàng đang bán (còn bán, loại hàng hoá) trong một nhóm, gồm nhóm con; phân trang theo con trỏ. */
async function productsOfGroup(groupId: number) {
  const out: ProductLite[] = [];
  let cursor: number | null | undefined;
  do {
    const r: any = await get("/products", { groupId, active: 1, kind: "goods", limit: 200, ...(cursor ? { cursor } : {}) }, { silent: true });
    out.push(...items<ProductLite>(r));
    cursor = r?.nextCursor;
  } while (cursor && out.length < 3000);
  return out;
}

export function QuoteAddGoods({ onClose, onAdd, have, customer, groups, initialTab = "nhom" }: { initialTab?: "nhom" | "hang"; onClose: () => void; onAdd: (l: GridLine[]) => void; have: Set<number>; customer: Cust; groups: Group[] }) {
  const [tab, setTab] = useState<string>(initialTab);
  const [busy, setBusy] = useState(false);
  const [gsel, setGsel] = useState<string[]>([]);
  const [q, setQ] = useState(""), [gf, setGf] = useState<string | null>(null);
  const dq = useDebounced(q, 200);
  const [sel, setSel] = useState<string[]>([]);
  const known = useRef(new Map<string, ProductLite>());
  const r = useAsync(() => (tab === "hang" ? get("/products", { ...(dq.trim() ? { sort: "relevance", q: dq } : {}), ...(gf ? { groupId: Number(gf) } : {}), limit: 100, active: 1 }, { silent: true }).then((x) => items<ProductLite>(x)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dq, gf, tab]);
  (r.data ?? []).forEach((p) => known.current.set(String(p.id), p));
  useEffect(() => { known.current.size > 3000 && known.current.clear(); }, [r.data]);
  const shown = new Map((r.data ?? []).map((p) => [String(p.id), p] as const));
  for (const k of sel) if (!shown.has(k) && known.current.has(k)) shown.set(k, known.current.get(k)!);

  const roots = groups.filter((g) => !g.parentId);
  const gRows = roots.flatMap((g) => [g, ...groups.filter((c) => c.parentId === g.id)]);
  // đếm hàng ước tính: nhóm gốc tính cả nhóm con; chọn cả nhóm gốc lẫn nhóm con của nó thì không cộng trùng
  const gIds = gsel.map(Number);
  const est = gRows.filter((g) => gIds.includes(g.id) && !(g.parentId && gIds.includes(g.parentId))).reduce((s, g) => s + (g.parentId ? g.productCount : g.totalCount), 0);

  const finish = async (ps: ProductLite[]) => {
    setBusy(true);
    try {
      const { lines, noPrice, dup } = await buildQuoteLines(ps, have, customer);
      if (lines.length) onAdd(lines);
      const extra = [dup ? `${dup} hàng đã có nên bỏ qua` : "", noPrice.length ? `${noPrice.length} hàng chưa có giá nên chưa thêm (${noPrice.slice(0, 3).join(", ")}${noPrice.length > 3 ? "…" : ""})` : ""].filter(Boolean).join("; ");
      toast(lines.length ? `Đã thêm ${lines.length} hàng${extra ? ` — ${extra}` : ""}` : `Không có hàng nào để thêm${extra ? ` — ${extra}` : ""}`, lines.length ? "ok" : "info");
      if (lines.length) onClose();
    } finally { setBusy(false); }
  };
  const addGroups = async () => {
    setBusy(true);
    try {
      const all = (await Promise.all(gIds.map((id) => productsOfGroup(id)))).flat();
      await finish(all);
    } finally { setBusy(false); }
  };
  const addPicked = () => void finish(sel.map((k) => known.current.get(String(k))).filter((p): p is ProductLite => !!p));

  const footer = tab === "nhom" ? (
    <HStack gap={2} justify="between" align="center" wrap="wrap">
      <Text type="supporting" size="sm">{gsel.length ? `${gsel.length} nhóm · khoảng ${est} hàng` : "Chưa chọn nhóm"}</Text>
      <HStack gap={2}><Button label="Đóng" variant="ghost" onClick={onClose} /><Button label={gsel.length ? (est === 0 ? "Nhóm đã chọn chưa có hàng" : `Thêm ${est} hàng của ${gsel.length} nhóm`) : "Thêm hàng của nhóm"} variant="primary" isLoading={busy} isDisabled={busy || !gsel.length || est === 0} onClick={() => void addGroups()} /></HStack>
    </HStack>
  ) : (
    <HStack gap={2} justify="between" align="center" wrap="wrap">
      <Text type="supporting" size="sm">Đã chọn {sel.length} hàng</Text>
      <HStack gap={2}><Button label="Đóng" variant="ghost" onClick={onClose} /><Button label={sel.length ? `Thêm ${sel.length} hàng` : "Thêm hàng"} variant="primary" isLoading={busy} isDisabled={busy || !sel.length} onClick={addPicked} /></HStack>
    </HStack>
  );
  return (
    <FormDialog title="Thêm nhiều hàng" subtitle="Giá lấy theo bảng giá của khách; hàng đã có trong báo giá được bỏ qua." onClose={onClose} footer={footer} tall width={600}>
      <VStack gap={3}>
        <SegmentedControl label="Cách thêm" value={tab} onChange={setTab} size="sm"><SegmentedControlItem value="nhom" label="Theo nhóm hàng" /><SegmentedControlItem value="hang" label="Chọn từng hàng" /></SegmentedControl>
        {tab === "nhom" ? (
          gRows.length ? (
            <CheckboxList label="Nhóm hàng" isLabelHidden value={gsel} onChange={(v: string[]) => setGsel(v.map(String))}>
              {gRows.map((g) => <CheckboxListItem key={g.id} value={String(g.id)} label={g.parentId ? `— ${g.name}` : g.name} description={`${g.parentId ? g.productCount : g.totalCount} hàng`} />)}
            </CheckboxList>
          ) : <Text type="supporting" size="sm">Chưa có nhóm hàng nào.</Text>
        ) : (
          <>
            <HStack gap={2} wrap="wrap">
              <VStack width="min(100%, 260px)"><Selector label="Nhóm hàng" isLabelHidden hasClear hasSearch placeholder="Mọi nhóm hàng" value={gf} onChange={(v: string | null) => setGf(v)} options={groupOptions(groups)} /></VStack>
              <VStack width="min(100%, 260px)"><TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={q} onChange={setQ} placeholder="Tên hoặc mã hàng…" width="100%" /></VStack>
            </HStack>
            <CheckboxList label="Hàng" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.map(String))}>
              {[...shown.values()].map((p) => <CheckboxListItem key={p.id} value={String(p.id)} label={`${p.name}${p.sku ? " · " + p.sku : ""}${have.has(Number(p.id)) ? " (đã có)" : ""}`} />)}
            </CheckboxList>
            {!shown.size && !r.loading ? <Text type="supporting" size="sm">Không tìm thấy hàng.</Text> : null}
          </>
        )}
      </VStack>
    </FormDialog>
  );
}
