// Thiết lập giá theo KiotViet: chọn nhiều bảng giá cạnh nhau, sửa giá trực tiếp trong ô, thêm / bỏ hàng khỏi bảng giá.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Banner } from "@astryxdesign/core/Banner";
import { Popover } from "@astryxdesign/core/Popover";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Table, pixel, proportional, useTableStickyColumns } from "@astryxdesign/core/Table";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { Divider } from "@astryxdesign/core/Divider";
import { Section } from "@astryxdesign/core/Section";
import { Calculator, ArrowDown, ArrowUp, ArrowUpDown, Columns3, Download, Lock, MoreVertical, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { selectAllOnFocus } from "../../components/ui";
import { toast } from "../../components/toast";
import { downloadFile } from "../../download";
import { unitLabel } from "../../format";
import { useCan } from "../../store";
import { navigate, useSearch } from "../../router";
import { Dot, Num, nf, useNarrow, vnd, type Group } from "./kit";
import { groupOptions } from "./ProductForm";
import { PriceListDialog, type PriceList } from "./PriceListDialog";
import { CellFormula, FormulaDialog, GroupAddDialog, ImportDialog } from "./PriceTools";
import { confirmDialog } from "../../components/confirm";
import { MoneyBox } from "../../components/money-box";

type Cell = { price: number; priceId: number } | null;
type Row = { productId: number; sku: string; name: string; baseUnit: string; groupName?: string | null; basePrice: number | null; prices: Record<string, Cell>; avgCost?: number | null; lastCost?: number | null };
type Meta = PriceList & { locked: boolean; hasFormula: boolean; applyingNow: boolean; hasSchedule: boolean };
type Grid = { common: { id: number; name: string } | null; lists: Meta[]; allLists: Meta[]; total: number; page: number; pageSize: number; minMarginBp?: number; canCost: boolean; items: Row[] };

const LS = "gia.thietlap.sel";
const readSel = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LS) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const OPT_COLS = [{ value: "cost", label: "Giá vốn" }, { value: "last", label: "Giá nhập cuối" }, { value: "common", label: "Bảng giá chung" }, { value: "group", label: "Nhóm hàng" }];

/** Ô giá thấp hơn giá vốn hoặc biên lãi tối thiểu → đỏ. */
function isLow(r: Row, price: number | null | undefined, minBp: number) {
  if (price == null || r.avgCost == null) return false;
  return price <= r.avgCost || (minBp > 0 && price < Math.ceil((r.avgCost * (10000 + minBp)) / 10000));
}

function PriceInput({ r, value, label, onCommit, readOnly, minBp }: { r: Row; value: number | null; label: string; onCommit: (v: number) => void; readOnly?: boolean; minBp: number }) {
  // Gõ giữ ở ô nháp (chia nhóm ngay khi gõ), chốt khi rời ô — onCommit có hỏi lại và gọi API nên không chạy từng phím.
  const [draft, setDraft] = useState(value ?? 0);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value ?? 0); }, [value]);
  const bad = isLow(r, focused.current ? draft : value, minBp);
  return <MoneyBox label={label} isLabelHidden size="sm" width={104} min={0} value={draft} isReadOnly={readOnly} status={bad ? { type: "error" } : undefined}
    onFocus={(e) => { focused.current = true; selectAllOnFocus(e); }}
    onBlur={() => { focused.current = false; if (!readOnly && draft !== (value ?? 0)) onCommit(draft); }}
    onChange={setDraft} />;
}

export default function PriceSetup() {
  const can = useCan();
  const canWrite = can("prices.setup"), canCost = can("prices.view_cost"), canApprove = can("prices.approve");
  const canReprice = can("sales.price_edit") && can("orders.edit") && can("debt.write");
  const narrow = useNarrow();
  const ids = new URLSearchParams(useSearch()).get("ids");
  const [sel, setSel] = useState<string[]>(readSel);
  const [q, setQ] = useState(""), [dq, setDq] = useState(""), [groupId, setGroupId] = useState<string | null>(null), [scope, setScope] = useState("all");
  const [sort, setSort] = useState<{ k: string; dir: "asc" | "desc" }>({ k: "sku", dir: "asc" });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<Grid | null>(null), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  const [groups, setGroups] = useState<Group[]>([]);
  const [cols, setCols] = useState<string[]>(["cost", "common"]);
  const [dlg, setDlg] = useState<{ pl: PriceList | null } | null>(null);
  const [formula, setFormula] = useState<PriceList | null>(null), [groupAdd, setGroupAdd] = useState<PriceList | null>(null), [imp, setImp] = useState(false);
  const [blocked, setBlocked] = useState<{ listId: number; items: any[]; note: string; payload: any } | null>(null);
  const [sheet, setSheet] = useState<{ r: Row; list: Meta | "common" } | null>(null);
  const [cellFormula, setCellFormula] = useState<{ list: Meta; r: Row } | null>(null);
  const reload = () => setRev((x) => x + 1);
  const sticky = useTableStickyColumns<Row>({ startKeys: ["sku", "name"] }); // mã + tên hàng luôn thấy khi cuộn ngang
  /** Mở hộp thoại sửa: lấy bản đầy đủ của bảng giá (phiên bản, ưu tiên, nhóm khách, khung giờ...). */
  const openEdit = async (l: PriceList) => {
    try { const r = items<PriceList>(await get("/price-lists", undefined, { silent: true })).find((x) => x.id === l.id); setDlg({ pl: r ?? l }); }
    catch { toast("Không tải được bảng giá", "error"); }
  };

  useEffect(() => { get("/product-groups", undefined, { silent: true }).then((r) => setGroups(items<Group>(r))).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => { setDq(q.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(sel)); } catch { /* không lưu được thì thôi */ } }, [sel]);
  useEffect(() => {
    let live = true;
    setErr(false);
    get<Grid>("/price-setup/grid", { lists: sel.join(","), q: dq || undefined, groupId: groupId ?? undefined, ids: ids ?? undefined, scope: scope === "all" ? undefined : scope, sort: sort.k, dir: sort.dir, page, pageSize }, { silent: true })
      .then((r) => { if (live) setData(r); })
      .catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [sel.join(","), dq, groupId, scope, sort.k, sort.dir, page, pageSize, rev, ids]); // eslint-disable-line
  // lần đầu chưa chọn bảng giá nào: chọn bảng đầu tiên không phải bảng chung
  useEffect(() => {
    if (data && !sel.length && !localStorage.getItem(LS + ".seen")) {
      try { localStorage.setItem(LS + ".seen", "1"); } catch { /* bỏ qua */ }
      const first = data.allLists.find((l) => l.id !== data.common?.id);
      if (first) setSel([String(first.id)]);
    }
  }, [data]); // eslint-disable-line
  // bỏ bảng giá đã bị xoá khỏi danh sách chọn
  useEffect(() => { if (data) { const ok = new Set(data.allLists.map((l) => String(l.id))); if (sel.some((s) => !ok.has(s))) setSel((x) => x.filter((s) => ok.has(String(s)))); } }, [data]); // eslint-disable-line

  const minBp = data?.minMarginBp ?? 0;
  const common = data?.common ?? null;
  const lists = data?.lists ?? [];
  const selectable = (data?.allLists ?? []).filter((l) => l.id !== common?.id);
  const show = (k: string) => cols.includes(k);
  const toggleSort = (k: string) => { setSort((s) => (s.k === k ? { k, dir: s.dir === "asc" ? "desc" : "asc" } : { k, dir: "asc" })); setPage(1); };

  // ---- ghi giá: gom nhiều ô sửa liên tiếp thành một lần gọi cho mỗi bảng giá
  const queue = useRef(new Map<number, Map<number, number>>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const patch = useCallback((listId: number, productId: number, price: number | null) => {
    setData((d) => (d ? { ...d, items: d.items.map((r) => (r.productId !== productId ? r : listId === d.common?.id ? { ...r, basePrice: price } : { ...r, prices: { ...r.prices, [String(listId)]: price == null ? null : { price, priceId: 0 } } })) } : d));
  }, []);
  const send = async (listId: number, items: { productId: number; unitPrice: number }[], extra: Record<string, unknown> = {}) => {
    try {
      const r: any = await post("/price-setup/cells", { priceListId: listId, items, note: "Sửa trực tiếp ở Thiết lập giá", ...extra }, { silent: true });
      if (r.status === "pending_approval") { toast("Đã gửi duyệt giá", "ok"); reload(); }
      else if (r.followed?.length) { toast(`Đã đổi giá và tự cập nhật ${r.followed.length} bảng giá con`, "ok"); reload(); }
      setBlocked(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "below_min_margin") setBlocked({ listId, items: (e.details as any)?.items ?? [], note: "", payload: items });
      else toast(e instanceof ApiError ? e.message : "Không lưu được giá", "error");
      if (!(e instanceof ApiError && e.code === "below_min_margin")) reload();
    }
  };
  const flush = () => {
    timer.current = null;
    const q2 = queue.current; queue.current = new Map();
    for (const [listId, m] of q2) void send(listId, [...m].map(([productId, unitPrice]) => ({ productId, unitPrice })));
  };
  const commit = async (listId: number, productId: number, price: number) => {
    // giá lớn bất thường (> 100 triệu hoặc > 100 lần giá hiện tại): hỏi lại, tránh gõ nhầm / gõ nối vào số cũ
    const row = data?.items.find((x) => x.productId === productId);
    const old = row ? (listId === common?.id ? row.basePrice : row.prices[String(listId)]?.price) ?? 0 : 0;
    if ((price > 100_000_000 || (old > 0 && price > old * 100)) && !(await confirmDialog({ title: `Giá ${vnd(price)} lớn bất thường`, message: old ? `Giá cũ ${vnd(old)}. Kiểm tra lại số 0 trước khi lưu.` : "Kiểm tra lại số 0 trước khi lưu.", confirmLabel: "Vẫn lưu", cancelLabel: "Sửa lại" }))) { reload(); return; }
    patch(listId, productId, price);
    let m = queue.current.get(listId);
    if (!m) queue.current.set(listId, (m = new Map()));
    m.set(productId, price);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 350);
  };
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, []); // eslint-disable-line

  const addOne = async (list: Meta, r: Row) => {
    try {
      const x: any = await post(`/price-lists/${list.id}/products`, { productIds: [r.productId] }, { silent: true });
      if (x.status === "pending_approval") toast("Đã gửi duyệt giá", "ok");
      else if (!x.added) toast(x.skipped?.length ? "Giá khởi tạo thấp hơn biên lãi tối thiểu — nhập giá thủ công" : "Hàng chưa có giá ở bảng gốc để lấy giá khởi tạo", "info");
      reload();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được", "error"); }
  };
  const removeOne = async (list: Meta, r: Row) => {
    try { await post(`/price-lists/${list.id}/remove-products`, { productIds: [r.productId] }, { silent: true }); patch(list.id, r.productId, null); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không bỏ được", "error"); }
  };
  const addMany = async (list: Meta, body: Record<string, unknown>, text: string) => {
    try {
      const x: any = await post(`/price-lists/${list.id}/products`, body, { silent: true });
      toast(x.status === "pending_approval" ? "Đã gửi duyệt giá" : `Đã thêm ${x.added} hàng ${text}.${x.skipped?.length ? ` Bỏ qua ${x.skipped.length} hàng vì dưới biên lãi tối thiểu.` : ""}${x.noSource ? ` ${x.noSource} hàng chưa có giá gốc.` : ""}`, "ok");
      reload();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được", "error"); }
  };
  const removeAll = async (list: Meta) => {
    if (!(await confirmDialog({ title: `Bỏ tất cả hàng khỏi bảng giá "${list.name}"?`, message: "Lịch sử giá vẫn được giữ.", confirmLabel: "Bỏ tất cả", danger: true }))) return;
    try { const x: any = await post(`/price-lists/${list.id}/remove-products`, { all: true }, { silent: true }); toast(`Đã bỏ ${x.removed} hàng khỏi bảng giá`, "ok"); reload(); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không bỏ được", "error"); }
  };
  const exportXlsx = () => downloadFile("/price-setup/export", { lists: sel.join(","), q: dq || undefined, groupId: groupId ?? undefined }, "thiet-lap-gia.xlsx");

  // ---- giao diện
  const SortHead = ({ k, label, end }: { k: string; label: string; end?: boolean }) => (
    <HStack gap={0.5} vAlign="center" hAlign={end ? "end" : "start"}>
      <Text weight="semibold" size="sm">{label}</Text>
      <Button isIconOnly size="sm" variant="ghost" label={`Sắp xếp theo ${label}`} icon={<Icon icon={sort.k === k ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown} />} onClick={() => toggleSort(k)} />
    </HStack>
  );
  const status = (l: Meta) => (!l.active ? <Dot variant="neutral" label="Chưa áp dụng" /> : !l.applyingNow ? <Dot variant="warning" label="Ngoài khung giờ" /> : <Dot variant="success" label="Đang áp dụng" />);
  const listMenu = (l: Meta) => (
    <DropdownMenu button={{ label: `Thao tác bảng giá ${l.name}`, variant: "ghost", size: "sm", isIconOnly: true, icon: <Icon icon={MoreVertical} /> }} hasChevron={false} alignment="end">
      <DropdownMenuItem label="Sửa thông tin bảng giá" icon={<Icon icon={Pencil} />} onClick={() => openEdit(l)} />
      {canWrite ? <><DropdownMenuDivider />
        <DropdownMenuItem label="Thêm tất cả hàng vào bảng giá" onClick={() => addMany(l, { all: true }, "vào bảng giá")} />
        {dq ? <DropdownMenuItem label={`Thêm hàng đang tìm thấy (${data?.total ?? 0})`} onClick={() => addMany(l, { q: dq }, "tìm thấy vào bảng giá")} /> : null}
        {groupId ? <DropdownMenuItem label="Thêm nhóm hàng đang chọn" onClick={() => addMany(l, { groupId: Number(groupId) }, "của nhóm vào bảng giá")} /> : null}
        <DropdownMenuItem label="Thêm theo nhóm hàng…" onClick={() => setGroupAdd(l)} />
        {!l.locked ? <DropdownMenuItem label="Đặt giá theo công thức…" onClick={() => setFormula(l)} /> : null}
        <DropdownMenuDivider />
        <DropdownMenuItem label="Bỏ tất cả hàng khỏi bảng giá" icon={<Icon icon={Trash2} />} onClick={() => removeAll(l)} /></> : null}
    </DropdownMenu>
  );

  const columns = useMemo(() => {
    const c: any[] = [
      { key: "sku", header: <SortHead k="sku" label="Mã hàng" />, width: pixel(96), renderCell: (r: Row) => <Tooltip content={r.sku}><Text size="sm" maxLines={1}>{r.sku}</Text></Tooltip> },
      { key: "name", header: <SortHead k="name" label="Tên hàng" />, width: proportional(3, { minWidth: 110 }), renderCell: (r: Row) => <VStack gap={0}><Text>{r.name}</Text>{show("group") && r.groupName ? <Text type="supporting" size="xsm">{r.groupName}</Text> : null}</VStack> },
    ];
    if (canCost && show("cost")) c.push({ key: "cost", header: <SortHead k="cost" label="Giá vốn" end />, align: "end", width: pixel(88), renderCell: (r: Row) => <Text hasTabularNumbers>{nf(r.avgCost, 0)}</Text> });
    if (canCost && show("last")) c.push({ key: "last", header: <SortHead k="lastCost" label="Giá nhập cuối" end />, align: "end", width: pixel(120), renderCell: (r: Row) => <Text hasTabularNumbers>{nf(r.lastCost, 0)}</Text> });
    if (common && show("common")) c.push({ key: "common", header: <SortHead k="base" label={common.name} end />, align: "end", width: pixel(138), renderCell: (r: Row) => <PriceInput r={r} value={r.basePrice} label={`${common.name} — ${r.name}`} readOnly={!canWrite} minBp={minBp} onCommit={(v) => commit(common.id, r.productId, v)} /> });
    for (const l of lists) {
      c.push({
        key: `l${l.id}`, align: "end", width: pixel(190),
        header: <HStack gap={0.5} vAlign="center" hAlign="end"><VStack gap={0} hAlign="end"><SortHead k={`l${l.id}`} label={l.name} end />{status(l)}</VStack>{listMenu(l)}</HStack>,
        renderCell: (r: Row) => {
          const v = r.prices[String(l.id)];
          if (!v) return canWrite ? <Button isIconOnly size="sm" variant="secondary" label={`Thêm ${r.name} vào ${l.name}`} icon={<Icon icon={Plus} />} onClick={() => addOne(l, r)} /> : <Text type="supporting">—</Text>;
          return (
            <HStack gap={1} vAlign="center" hAlign="end">
              <PriceInput r={r} value={v.price} label={`${l.name} — ${r.name}`} readOnly={!canWrite || l.locked} minBp={minBp} onCommit={(x) => commit(l.id, r.productId, x)} />
              {l.locked ? <Icon icon={Lock} label="Giá tự tính theo bảng gốc" /> : canWrite ? <CellFormula list={l} lists={data?.allLists ?? []} canCost={canCost} productId={r.productId} name={r.name} onDone={reload} /> : null}
              {canWrite ? <Button isIconOnly size="sm" variant="ghost" label={`Bỏ ${r.name} khỏi ${l.name}`} icon={<Icon icon={Trash2} />} onClick={() => removeOne(l, r)} /> : null}
            </HStack>
          );
        },
      });
    }
    return c;
  }, [lists, common, cols.join(","), canWrite, canCost, minBp, sort.k, sort.dir, data?.total, dq, groupId]); // eslint-disable-line

  const filters = (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={4}>Bảng giá</Heading>
        <MultiSelector label="Bảng giá" isLabelHidden options={selectable.map((l) => ({ value: String(l.id), label: l.name }))} value={sel} onChange={(v: string[]) => { setSel(v.slice(0, 4)); setPage(1); }} placeholder="Chọn bảng giá" triggerDisplay="labels" />
        {sel.length >= 4 ? <Text type="supporting" size="xsm">Tối đa 4 bảng giá cạnh nhau.</Text> : null}
        {canWrite ? <Button variant="primary" size="sm" label="Bảng giá" icon={<Icon icon={Plus} />} onClick={() => setDlg({ pl: null })} /> : null}
        {lists.length ? (
          <VStack gap={1}>
            {lists.map((l) => (
              <HStack key={l.id} gap={1} vAlign="center" hAlign="between">
                <VStack gap={0}><Text weight="semibold" size="sm" maxLines={1}>{l.name}</Text>{status(l)}</VStack>
                <Button isIconOnly size="sm" variant="ghost" label={`Sửa bảng giá ${l.name}`} icon={<Icon icon={Pencil} />} onClick={() => openEdit(l)} />
              </HStack>
            ))}
          </VStack>
        ) : null}
      </VStack>
      <Selector label="Nhóm hàng" hasClear hasSearch value={groupId} onChange={(v: string | null) => { setGroupId(v); setPage(1); }} options={groupOptions(groups)} placeholder="Tất cả" />
      {lists.length ? (
        <Selector label="Hiển thị hàng" value={scope} onChange={(v: string) => { setScope(v); setPage(1); }} options={[{ value: "all", label: "Tất cả hàng" }, { value: "in", label: "Đã có trong bảng giá" }, { value: "out", label: "Chưa có trong bảng giá" }]} />
      ) : null}
    </VStack>
  );

  const mobileFilters = (
    <VStack gap={2}>
      <MultiSelector label="Bảng giá" isLabelHidden options={selectable.map((l) => ({ value: String(l.id), label: l.name }))} value={sel} onChange={(v: string[]) => { setSel(v.slice(0, 4)); setPage(1); }} placeholder="Chọn bảng giá" triggerDisplay="labels" />
      <HStack gap={2} wrap="wrap" vAlign="center">
        {lists.map((l) => <Button key={l.id} size="sm" variant="secondary" label={l.name} icon={<Icon icon={Pencil} />} aria-label={`Sửa bảng giá ${l.name}`} onClick={() => openEdit(l)} />)}
        {canWrite ? <Button size="sm" variant="primary" label="Bảng giá" icon={<Icon icon={Plus} />} onClick={() => setDlg({ pl: null })} /> : null}
      </HStack>
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold" size="sm">Lọc theo nhóm hàng</Text>}>
        <VStack gap={3} paddingBlockStart={2}>
          <Selector label="Nhóm hàng" hasClear hasSearch value={groupId} onChange={(v: string | null) => { setGroupId(v); setPage(1); }} options={groupOptions(groups)} placeholder="Tất cả" />
          {lists.length ? <Selector label="Hiển thị hàng" value={scope} onChange={(v: string) => { setScope(v); setPage(1); }} options={[{ value: "all", label: "Tất cả hàng" }, { value: "in", label: "Đã có trong bảng giá" }, { value: "out", label: "Chưa có trong bảng giá" }]} /> : null}
        </VStack>
      </Collapsible>
    </VStack>
  );

  const toolbar = (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <StackItem size="fill"><TextInput label="Tìm theo mã, tên hàng" isLabelHidden startIcon={Search} placeholder="Tìm theo mã, tên hàng" value={q} onChange={setQ} hasClear /></StackItem>
      {!narrow ? (<>
        {canWrite ? <Button variant="primary" label="Bảng giá" icon={<Icon icon={Plus} />} onClick={() => setDlg({ pl: null })} /> : null}
        {canReprice ? <Button variant="secondary" label="Áp cho đơn cũ" data-testid="price-setup-reprice-link" onClick={() => navigate("/orders")} /> : null}
        {canWrite ? <Button label="Nhập file" icon={<Icon icon={Upload} />} onClick={() => setImp(true)} /> : null}
        <Button label="Xuất file" icon={<Icon icon={Download} />} onClick={exportXlsx} />
        <Popover label="Chọn cột hiển thị" placement="below" alignment="end" content={
          <CheckboxList label="Cột hiển thị" value={cols} onChange={(v: string[]) => setCols(v)} density="compact">
            {OPT_COLS.filter((o) => canCost || (o.value !== "cost" && o.value !== "last")).map((o) => <CheckboxListItem key={o.value} value={o.value} label={o.label} />)}
          </CheckboxList>}>
          <Button isIconOnly label="Chọn cột hiển thị" variant="secondary" icon={<Icon icon={Columns3} />} />
        </Popover>
      </>) : (
        <DropdownMenu button={{ label: "Thao tác", variant: "secondary", isIconOnly: true, icon: <Icon icon={MoreVertical} /> }} hasChevron={false} alignment="end">
          {canReprice ? <DropdownMenuItem label="Áp bảng giá cho đơn cũ" onClick={() => navigate("/orders")} /> : null}
          {canWrite ? <DropdownMenuItem label="Nhập file Excel" onClick={() => setImp(true)} /> : null}
          <DropdownMenuItem label="Xuất file Excel" onClick={exportXlsx} />
        </DropdownMenu>
      )}
    </HStack>
  );

  const body = err ? <Banner status="error" title="Không tải được bảng giá" endContent={<Button size="sm" label="Thử lại" onClick={reload} />} container="section" collapsible={false} />
    : !data ? <VStack gap={2}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack>
    : !data.items.length ? <EmptyState title="Không có hàng nào" description={dq || groupId || scope !== "all" ? "Thử đổi từ khoá hoặc bộ lọc." : "Chưa có mặt hàng nào."} />
    : narrow ? (
      <VStack gap={0}>
        {data.items.map((r) => (
          <VStack key={r.productId} gap={2} paddingBlock={3}>
            <HStack hAlign="between" vAlign="start" gap={2}>
              <VStack gap={0}><Text weight="semibold">{r.name}</Text><Text type="supporting" size="sm">{r.sku} · {unitLabel(r.baseUnit)}</Text></VStack>
              {canCost && r.avgCost != null ? <VStack gap={0} hAlign="end"><Text type="supporting" size="xsm">Giá vốn</Text><Text size="sm" hasTabularNumbers>{nf(r.avgCost, 0)}</Text></VStack> : null}
            </HStack>
            {common ? <PriceLine label={common.name} value={r.basePrice} low={isLow(r, r.basePrice, minBp)} onClick={canWrite ? () => setSheet({ r, list: "common" }) : undefined} /> : null}
            {lists.map((l) => <PriceLine key={l.id} label={l.name} value={r.prices[String(l.id)]?.price ?? null} low={isLow(r, r.prices[String(l.id)]?.price, minBp)} locked={l.locked} onClick={canWrite ? () => setSheet({ r, list: l }) : undefined} />)}
            <Divider />
          </VStack>
        ))}
      </VStack>
    ) : <Table<Row> data={data.items} idKey="productId" density="balanced" verticalAlign="middle" columns={columns} plugins={{ sticky }} />;

  const foot = data && data.total > 0 ? (
    <VStack gap={2}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <Text type="supporting" size="sm">{`Hiển thị ${(data.page - 1) * data.pageSize + 1} - ${Math.min(data.page * data.pageSize, data.total)} trên tổng số ${data.total} mã hàng`}</Text>
        <Pagination page={page} onChange={setPage} totalItems={data.total} pageSize={pageSize} pageSizeOptions={[10, 20, 50, 100]} onPageSizeChange={(n: number) => { setPageSize(n); setPage(1); }} size="sm" />
      </HStack>
      {canCost ? <Text type="supporting" size="xsm">Ô viền đỏ: giá thấp hơn hoặc bằng giá vốn{minBp > 0 ? ` hoặc dưới biên lãi tối thiểu ${minBp / 100}%` : ""}. Ô xám: giá tự cập nhật theo bảng gốc, không sửa tay.</Text> : <Text type="supporting" size="xsm">Ô xám: giá tự cập nhật theo bảng gốc, không sửa tay.</Text>}
    </VStack>
  ) : null;

  const blockedBar = blocked ? (
    <Banner status="error" container="section" collapsible={false} title={`Chặn: ${blocked.items.length} giá thấp hơn biên lãi tối thiểu ${minBp / 100}% so với giá vốn`}
      description={blocked.items.slice(0, 4).map((x: any) => `${vnd(x.unitPrice)} < tối thiểu ${vnd(x.minPrice)} (vốn ${vnd(x.avgCost)})`).join(" · ")}
      endContent={<HStack gap={2} vAlign="center">
        {canApprove ? <TextArea label="Lý do bỏ qua" isLabelHidden placeholder="Lý do bỏ qua biên tối thiểu" value={blocked.note} onChange={(v: string) => setBlocked({ ...blocked, note: v })} rows={1} /> : null}
        {canApprove ? <Button size="sm" label="Bỏ qua kèm lý do" isDisabled={blocked.note.trim().length < 3} onClick={() => send(blocked.listId, blocked.payload, { overrideMargin: true, note: blocked.note.trim() })} /> : null}
        <Button size="sm" variant="ghost" label="Huỷ thay đổi" onClick={() => { setBlocked(null); reload(); }} />
      </HStack>} />
  ) : null;

  return (
    <>
      {narrow ? (
        <VStack gap={3}>{toolbar}{mobileFilters}{blockedBar}{body}{foot}</VStack>
      ) : (
        <HStack gap={4} vAlign="start">
          <Section variant="muted" padding={3}><VStack width={200}>{filters}</VStack></Section>
          <StackItem size="fill"><VStack gap={3}>{toolbar}{blockedBar}{lists.length >= 3 ? <Text type="supporting" size="xsm">Kéo ngang bảng (hoặc cuộn bằng Shift + lăn chuột) để xem thêm bảng giá; cột Mã và Tên hàng luôn cố định.</Text> : null}{ids ? <Banner status="info" title={`Đang đặt giá cho ${ids.split(",").length} hàng đã chọn`} container="section" collapsible={false} /> : null}{body}{foot}</VStack></StackItem>
        </HStack>
      )}
      {dlg ? <PriceListDialog pl={dlg.pl} lists={(data?.allLists ?? [])} canCost={canCost} canWrite={canWrite} onClose={() => setDlg(null)}
        onSaved={(id, isNew) => { setDlg(null); if (isNew) setSel((s) => (s.includes(String(id)) ? s : [...s, String(id)].slice(-4))); reload(); }}
        onDeleted={() => { setDlg(null); reload(); }} /> : null}
      {formula ? <FormulaDialog list={formula} lists={(data?.allLists ?? [])} canCost={canCost} pageProductIds={(data?.items ?? []).map((r) => r.productId)} onClose={() => setFormula(null)} onDone={() => { setFormula(null); reload(); }} /> : null}
      {groupAdd ? <GroupAddDialog list={groupAdd} groups={groups} onClose={() => setGroupAdd(null)} onDone={() => { setGroupAdd(null); reload(); }} /> : null}
      {cellFormula ? <FormulaDialog list={cellFormula.list} lists={data?.allLists ?? []} canCost={canCost} pageProductIds={[]} onlyProducts={[cellFormula.r.productId]} onClose={() => setCellFormula(null)} onDone={() => { setCellFormula(null); reload(); }} /> : null}
      {imp ? <ImportDialog onClose={() => setImp(false)} onDone={() => { setImp(false); reload(); }} /> : null}
      <CellSheet sheet={sheet} common={common} minBp={minBp} onClose={() => setSheet(null)}
        onSave={(listId, r, v) => { commit(listId, r.productId, v); setSheet(null); }}
        onFormula={(l, r) => { setSheet(null); setCellFormula({ list: l, r }); }} onAdd={(l, r) => { setSheet(null); void addOne(l, r); }} onRemove={(l, r) => { setSheet(null); void removeOne(l, r); }} />
    </>
  );
}

/** Dòng "Bảng giá: 1,700,000" trên thẻ hàng (điện thoại); chạm để sửa. */
function PriceLine({ label, value, low, locked, onClick }: { label: string; value: number | null; low: boolean; locked?: boolean; onClick?: () => void }) {
  return (
    <HStack gap={2} vAlign="center" hAlign="between">
      <Text type="supporting" size="sm" maxLines={1}>{label}{locked ? " (tự tính)" : ""}</Text>
      <Button size="sm" variant={value == null ? "secondary" : "ghost"} label={value == null ? "Thêm giá" : vnd(value)} isDisabled={!onClick} onClick={onClick} icon={value == null ? <Icon icon={Plus} /> : undefined} endContent={value != null && onClick && !locked ? <Icon icon={Pencil} /> : undefined} aria-label={`${label}: ${value == null ? "chưa có giá" : vnd(value)}`} />
      {low ? <Num tone="red">!</Num> : null}
    </HStack>
  );
}

/** BottomSheet sửa giá một ô trên điện thoại. */
function CellSheet({ sheet, common, minBp, onClose, onSave, onAdd, onRemove, onFormula }: {
  sheet: { r: Row; list: Meta | "common" } | null; common: { id: number; name: string } | null; minBp: number; onClose: () => void;
  onSave: (listId: number, r: Row, v: number) => void; onAdd: (l: Meta, r: Row) => void; onRemove: (l: Meta, r: Row) => void; onFormula: (l: Meta, r: Row) => void;
}) {
  const [v, setV] = useState<number | null>(null);
  const isCommon = sheet?.list === "common";
  const list = sheet && !isCommon ? (sheet.list as Meta) : null;
  const cur = sheet ? (isCommon ? sheet.r.basePrice : sheet.r.prices[String(list!.id)]?.price ?? null) : null;
  useEffect(() => { setV(cur); }, [sheet?.r.productId, list?.id, cur]); // eslint-disable-line
  const id = isCommon ? common?.id : list?.id;
  const title = sheet ? `${isCommon ? common?.name : list!.name}: ${sheet.r.name}` : "";
  return (
    <BottomSheet isOpen={!!sheet} onOpenChange={(o) => { if (!o) onClose(); }} label="Sửa giá" height="hug">
      {sheet ? (
        <VStack gap={3} padding={4}>
          <VStack gap={0}><Text weight="semibold">{title}</Text><Text type="supporting" size="sm">{sheet.r.sku}</Text></VStack>
          {list?.locked ? <Banner status="info" title="Giá tự cập nhật theo bảng gốc" description="Sửa công thức trong bảng giá để đổi." container="section" collapsible={false} /> : null}
          {cur == null && list ? (
            <Button variant="primary" size="lg" label="Thêm vào bảng giá" icon={<Icon icon={Plus} />} onClick={() => onAdd(list, sheet.r)} />
          ) : (<>
            <MoneyBox label="Giá bán (₫)" width="100%" min={0} value={v} isReadOnly={!!list?.locked} status={isLow(sheet.r, v, minBp) ? { type: "error", message: "Thấp hơn giá vốn hoặc biên lãi tối thiểu" } : undefined} onChange={(x: number) => setV(x)} />
            {sheet.r.avgCost != null ? <Text type="supporting" size="sm">{`Giá vốn ${nf(sheet.r.avgCost, 0)}${sheet.r.lastCost != null ? ` · nhập cuối ${nf(sheet.r.lastCost, 0)}` : ""}`}</Text> : null}
            <Button variant="primary" size="lg" label="Lưu" isDisabled={v == null || v === cur || !!list?.locked || id == null} onClick={() => onSave(id!, sheet.r, v!)} />
            {list && !list.locked ? <Button variant="secondary" label="Đặt theo công thức" icon={<Icon icon={Calculator} />} onClick={() => onFormula(list, sheet.r)} /> : null}
            {list ? <Button variant="ghost" label="Bỏ khỏi bảng giá" icon={<Icon icon={Trash2} />} onClick={() => onRemove(list, sheet.r)} /> : null}
          </>)}
        </VStack>
      ) : null}
    </BottomSheet>
  );
}
