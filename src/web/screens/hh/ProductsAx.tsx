// M1 + M7 (+M2). Danh sách hàng hoá kiểu KiotViet: lọc trái, bảng, chọn nhiều + thao tác hàng loạt, xem nhanh bên phải.
import * as stylex from "@stylexjs/stylex";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Layout, LayoutHeader, LayoutPanel, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { Button } from "@astryxdesign/core/Button";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Popover } from "@astryxdesign/core/Popover";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Banner } from "@astryxdesign/core/Banner";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Icon } from "@astryxdesign/core/Icon";
import { Divider } from "@astryxdesign/core/Divider";
import { Section } from "@astryxdesign/core/Section";
import { List, ListItem } from "@astryxdesign/core/List";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Search, Plus, Columns3, Download, Upload, Printer, Tag, FolderInput, ShoppingBasket, Ban, Trash2, SlidersHorizontal, X, Apple, Wrench, FolderTree, Ruler } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { useCan } from "../../store";
import { navigate, useSearch, useSearchChange } from "../../router";
import { toast } from "../../components/toast";
import { unitLabel } from "../../format";
import { Dot, Num, Stat, StatRow, dayBadge, nf, qty, useNarrow, vnd, type Group, type Product } from "./kit";
import { QuickBody } from "./QuickView";
import { ProductForm } from "./ProductForm";
import { UnitsDialog } from "./UnitsDialog";
import { AnalysisDialog, BulkGroupDialog, ExportDialog, GroupsDialog, LabelDialog, MergeDialog, PoPlanDialog, StatusDialog } from "./Dialogs";

const ALL_COLS = [["sku", "Mã hàng"], ["group", "Nhóm hàng"], ["stock", "Tồn kho"], ["days", "Còn bán được"], ["cost", "Giá vốn"], ["price", "Giá bán"], ["origin", "Xuất xứ"]] as const;
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* bộ nhớ bị chặn */ } };

type Filters = { q: string; groupId: string; stock: string; coverMax: string; expiry: string; origin: string | null; supplierId: string | null; locationId: string | null; active: string; kind: string };
const F0: Filters = { q: "", groupId: "", stock: "", coverMax: "", expiry: "", origin: null, supplierId: null, locationId: null, active: "1", kind: "" };

const stick = stylex.create({ p: { position: "sticky", insetBlockStart: 56, alignSelf: "flex-start", maxHeight: "calc(100vh - 56px)", overflowY: "auto" } });

export default function ProductsAx() {
  const can = useCan();
  const narrow = useNarrow();
  const search = useSearch();
  const [f, setF] = useState<Filters>(() => ({ ...F0, q: new URLSearchParams(search).get("q") ?? "" }));
  const [rows, setRows] = useState<Product[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error" | "noperm">("loading");
  const [more, setMore] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [opts, setOpts] = useState<{ origins: { origin: string; n: number }[]; locations: { id: number; name: string }[]; suppliers: { id: number; name: string }[] }>({ origins: [], locations: [], suppliers: [] });
  const [sum, setSum] = useState<any>(null);
  const [defVat, setDefVat] = useState(500);
  const [cols, setCols] = useState<string[]>(() => { try { return JSON.parse(lsGet("hh_cols") ?? "") as string[]; } catch { return ["sku", "stock", "days", "cost", "price"]; } });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [openId, setOpenId] = useState<number | null>(null);
  const [sort, setSort] = useState<{ sortKey: string; direction: "ascending" | "descending" }[]>([{ sortKey: "name", direction: "ascending" }]);
  const [sheet, setSheet] = useState(false);
  // ?nhom=1: mở thẳng màn Nhóm hàng (liên kết từ Website → Menu danh mục)
  const [dlg, setDlg] = useState<{ kind: string; p?: Product } | null>(() => (new URLSearchParams(search).get("nhom") === "1" && can("products.write") ? { kind: "groups" } : null));
  const [rev, setRev] = useState(0);
  // Link sâu khi màn đang mở (?q= từ Ctrl+K / màn khác, ?nhom=1)
  useSearchChange((p, changed) => {
    if (changed("q")) setF((x) => ({ ...x, q: p.get("q") ?? "" }));
    if (changed("nhom") && p.get("nhom") === "1" && can("products.write")) setDlg({ kind: "groups" });
  });
  const searchRef = useRef<HTMLInputElement | null>(null);
  const costOk = can("prices.view_cost");

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    for (const [k, v] of Object.entries(f)) if (v) q[k] = String(v);
    if (f.q && f.q.length) q.searchIn = "name,sku,barcode,note,origin";
    if (f.expiry) q.expiryDays = "5";
    return q;
  }, [f]);

  const load = useCallback(async (cursor?: number) => {
    try {
      const r: any = await get("/products", { ...query, limit: 100, ...(cursor ? { cursor } : {}) }, { silent: true });
      setRows((x) => (cursor ? [...x, ...r.items] : r.items));
      setNext(r.nextCursor ?? null);
      setDefVat(r.defaultVatBp ?? 500);
      setState("ok");
    } catch (e) { setState(e instanceof ApiError && e.status === 403 ? "noperm" : "error"); }
  }, [query]);
  useEffect(() => { setState("loading"); setSel(new Set()); const t = setTimeout(() => load(), f.q ? 250 : 0); return () => clearTimeout(t); }, [load, rev]); // eslint-disable-line
  useEffect(() => {
    get("/product-groups", undefined, { silent: true }).then((r) => setGroups(items<Group>(r))).catch(() => {});
    get("/products/filter-options", undefined, { silent: true }).then(setOpts).catch(() => {});
  }, [rev]);
  useEffect(() => { get("/products/summary", undefined, { silent: true }).then(setSum).catch(() => {}); }, [rev]);
  useEffect(() => { lsSet("hh_cols", JSON.stringify(cols)); }, [cols]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { if (e.key === "Escape") (t as HTMLInputElement).blur(); return; }
      if (e.key === "/") { e.preventDefault(); (document.querySelector('input[type="search"], input[placeholder^="Tìm theo mã"]') as HTMLInputElement | null)?.focus(); }
      else if (e.key.toLowerCase() === "n" && can("products.write") && !dlg) setDlg({ kind: "form" });
      else if (e.key === "Escape") { if (dlg) setDlg(null); else setOpenId(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [dlg, can]);

  const gname = (id?: number | null) => (id ? groups.find((g) => g.id === id)?.name ?? "" : "");
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  const filtersOn = JSON.stringify({ ...f, q: "" }) !== JSON.stringify({ ...F0 }) || !!f.q;
  const clear = () => setF(F0);
  const reload = () => setRev((x) => x + 1);

  const data = useMemo(() => {
    const s = sort[0];
    if (!s) return rows;
    const g = (p: Product): number | string => (s.sortKey === "stock" ? p.availableMilli ?? 0 : s.sortKey === "days" ? p.sellableDays ?? 1e9 : s.sortKey === "cost" ? p.avgCost ?? 0 : s.sortKey === "price" ? p.price ?? 0 : s.sortKey === "group" ? gname(p.groupId) : ((p as any)[s.sortKey] ?? ""));
    return [...rows].sort((a, b) => { const x = g(a), y = g(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "vi"); return s.direction === "ascending" ? c : -c; });
  }, [rows, sort, groups]); // eslint-disable-line
  const open = rows.find((p) => p.id === openId) ?? null;
  const { selectionConfig } = useTableSelectionState({ data, idKey: "id", selectedKeys: sel as Set<any>, setSelectedKeys: setSel as any });
  const selectionPlugin = useTableSelection<Product>({ ...selectionConfig, getRowLabel: (p: Product) => p.name });
  const sortPlugin = useTableSortable<Product>({ sort, onSortChange: setSort as never, allowUnsortedState: true });
  const selIds = [...sel].map(Number);
  const selRows = rows.filter((r) => sel.has(r.id) || sel.has(String(r.id) as never));
  const lowOf = (p: Product) => p.kind !== "service" && (p.minStockMilli ?? 0) > 0 && (p.availableMilli ?? 0) < (p.minStockMilli ?? 0);

  const showCol = (k: string) => cols.includes(k) && (!open || ["stock", "days", "price"].includes(k));
  const columns: TableColumn<Product>[] = [
    { key: "name", header: "Hàng hoá", sortable: true, width: proportional(3, { minWidth: 190 }), renderCell: (p) => (
      <VStack gap={0} hAlign="start">
        <Button size="sm" variant="ghost" label={p.name} onClick={() => setOpenId(p.id)} />
        <HStack gap={2} wrap="wrap">
          {p.active === false ? <Dot variant="neutral" label="Ngừng bán" /> : null}
          {p.kind === "service" ? <Dot variant="accent" label="Dịch vụ" /> : null}
          {p.active !== false && lowOf(p) ? <Dot variant="warning" label="Dưới tối thiểu" /> : null}
          {p.active !== false && p.kind !== "service" && (p.availableMilli ?? 0) <= 0 ? <Dot variant="error" label="Hết hàng" /> : null}
        </HStack>
      </VStack>) },
    ...(showCol("sku") ? [{ key: "sku", header: "Mã hàng", sortable: true, width: pixel(150), renderCell: (p: Product) => <Tooltip content={p.sku} hasHoverIndication={false}><Text maxLines={1}>{p.sku}</Text></Tooltip> } as TableColumn<Product>] : []),
    ...(showCol("group") ? [{ key: "group", header: "Nhóm hàng", sortable: true, width: pixel(170), renderCell: (p: Product) => gname(p.groupId) || "—" } as TableColumn<Product>] : []),
    ...(showCol("stock") ? [{ key: "stock", header: "Tồn kho", sortable: true, align: "end", width: pixel(120), renderCell: (p: Product) => (p.kind === "service" ? <Text type="supporting">—</Text> : <Num tone={(p.availableMilli ?? 0) <= 0 ? "red" : lowOf(p) ? "orange" : undefined}>{qty(p.availableMilli, p.baseUnit)}</Num>) } as TableColumn<Product>] : []),
    ...(showCol("days") ? [{ key: "days", header: "Còn bán được", sortable: true, align: "end", width: pixel(128), renderCell: (p: Product) => (p.kind === "service" ? "—" : dayBadge(p.sellableDays)) } as TableColumn<Product>] : []),
    ...(showCol("origin") ? [{ key: "origin", header: "Xuất xứ", sortable: true, width: pixel(130), renderCell: (p: Product) => p.origin || "—" } as TableColumn<Product>] : []),
    ...(showCol("cost") && costOk ? [{ key: "cost", header: "Giá vốn", sortable: true, align: "end", width: pixel(110), renderCell: (p: Product) => (p.kind === "service" ? "—" : vnd(p.avgCost)) } as TableColumn<Product>] : []),
    ...(showCol("price") ? [{ key: "price", header: "Giá bán", sortable: true, align: "end", width: pixel(110), renderCell: (p: Product) => vnd(p.price) } as TableColumn<Product>] : []),
    { key: "tem", header: "", width: pixel(56), renderCell: (p) => (p.kind === "service" ? null : <IconButton label={`In tem ${p.name}`} tooltip="In tem" icon={<Icon icon={Printer} />} variant="ghost" size="sm" onClick={() => setDlg({ kind: "label", p })} />) },
  ];

  const roots = groups.filter((g) => !g.parentId);
  const filters = (
    <VStack gap={3} padding={4}>
      <HStack hAlign="between" vAlign="center">
        <Heading level={4}>Bộ lọc</Heading>
        {filtersOn ? <Button size="sm" variant="ghost" label="Xoá lọc" icon={<Icon icon={X} />} onClick={clear} /> : null}
      </HStack>
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Nhóm hàng</Text>}>
        <RadioList label="Nhóm hàng" isLabelHidden value={f.groupId || "all"} onChange={(v: string) => set("groupId", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="all" label="Tất cả" />
          {roots.flatMap((g) => [<RadioListItem key={g.id} value={String(g.id)} label={g.name} description={`${g.totalCount} hàng`} />, ...groups.filter((c) => c.parentId === g.id).map((c) => <RadioListItem key={c.id} value={String(c.id)} label={`— ${c.name}`} description={`${c.productCount} hàng`} />)])}
        </RadioList>
        {can("products.write") ? <Button size="sm" variant="ghost" label="Quản lý nhóm" icon={<Icon icon={FolderTree} />} onClick={() => setDlg({ kind: "groups" })} /> : null}
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Tồn kho</Text>}>
        <RadioList label="Tồn kho" isLabelHidden value={f.stock || "all"} onChange={(v: string) => set("stock", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="all" label="Tất cả" /><RadioListItem value="in" label="Còn hàng" /><RadioListItem value="low" label="Dưới tồn tối thiểu" /><RadioListItem value="out" label="Hết hàng" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Còn bán được</Text>}>
        <RadioList label="Còn bán được" isLabelHidden value={f.coverMax || "all"} onChange={(v: string) => set("coverMax", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="all" label="Tất cả" /><RadioListItem value="3" label="Không quá 3 ngày" description={`Theo ${sum?.coverWindowDays ?? 14} ngày bán gần nhất`} /><RadioListItem value="7" label="Không quá 7 ngày" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Hạn dùng lô</Text>}>
        <RadioList label="Hạn dùng lô" isLabelHidden value={f.expiry || "all"} onChange={(v: string) => set("expiry", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="all" label="Tất cả" /><RadioListItem value="soon" label="Sắp hết hạn (≤ 5 ngày)" /><RadioListItem value="expired" label="Đã hết hạn" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Xuất xứ</Text>}>
        <Selector label="Xuất xứ" isLabelHidden size="sm" hasClear placeholder="Chọn xuất xứ" value={f.origin} onChange={(v: string | null) => set("origin", v)} options={opts.origins.map((o) => ({ value: o.origin, label: `${o.origin} (${o.n})` }))} />
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Vị trí</Text>}>
        <Selector label="Vị trí" isLabelHidden size="sm" hasClear placeholder="Chọn vị trí" value={f.locationId} onChange={(v: string | null) => set("locationId", v)} options={opts.locations.map((o) => ({ value: String(o.id), label: o.name }))} />
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Nhà cung cấp</Text>}>
        <Selector label="Nhà cung cấp" isLabelHidden size="sm" hasClear hasSearch placeholder="Chọn NCC" value={f.supplierId} onChange={(v: string | null) => set("supplierId", v)} options={opts.suppliers.map((o) => ({ value: String(o.id), label: o.name }))} />
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Trạng thái bán</Text>}>
        <RadioList label="Trạng thái bán" isLabelHidden value={f.active || "all"} onChange={(v: string) => set("active", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="1" label="Đang bán" /><RadioListItem value="0" label="Ngừng bán" /><RadioListItem value="all" label="Tất cả" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Loại hàng</Text>}>
        <RadioList label="Loại hàng" isLabelHidden value={f.kind || "all"} onChange={(v: string) => set("kind", v === "all" ? "" : v)} size="sm">
          <RadioListItem value="all" label="Tất cả" /><RadioListItem value="goods" label="Hàng hoá" /><RadioListItem value="service" label="Dịch vụ" />
        </RadioList>
      </Collapsible>
    </VStack>
  );

  const colMenu = (
    <Popover placement="below" alignment="end" width={240} label="Chọn cột hiển thị" content={
      <VStack gap={2}>
        <Text weight="semibold">Cột hiển thị</Text>
        <CheckboxList label="Cột" isLabelHidden value={cols} onChange={setCols} density="compact">
          {ALL_COLS.filter(([k]) => costOk || k !== "cost").map(([k, l]) => <CheckboxListItem key={k} value={k} label={l} />)}
        </CheckboxList>
        <Text type="supporting">Nhớ theo thiết bị này.</Text>
      </VStack>}>
      <Button label="Cột" icon={<Icon icon={Columns3} />} />
    </Popover>
  );

  const bulk = sel.size > 0 ? (
    <Section variant="muted" padding={3}>
      <HStack gap={3} vAlign="center" wrap="wrap" hAlign="between">
        <HStack gap={2} vAlign="center">
          <Text weight="semibold">{`Đã chọn ${sel.size} hàng`}</Text>
          <Text type="supporting" maxLines={1}>{selRows.slice(0, 3).map((r) => r.name).join(", ") + (sel.size > 3 ? "…" : "")}</Text>
        </HStack>
        <HStack gap={2} wrap="wrap">
          {can("products.write") ? <Button size="sm" label="Đổi nhóm" icon={<Icon icon={FolderInput} />} onClick={() => setDlg({ kind: "bulkGroup" })} /> : null}
          {can("prices.setup") ? <Button size="sm" label="Đặt giá" icon={<Icon icon={Tag} />} onClick={() => navigate(`/prices?ids=${selIds.join(",")}`)} /> : null}
          <Button size="sm" label="In tem" icon={<Icon icon={Printer} />} isDisabled={selRows.some((r) => r.kind === "service")} onClick={() => setDlg({ kind: "label" })} />
          {can("purchasing.view") ? <Button size="sm" label="Tạo đơn đặt NCC" icon={<Icon icon={ShoppingBasket} />} onClick={() => setDlg({ kind: "poPlan" })} /> : null}
          {can("products.export") ? <Button size="sm" label="Xuất file" icon={<Icon icon={Download} />} onClick={() => setDlg({ kind: "export" })} /> : null}
          {can("products.write") ? <Button size="sm" label="Ngừng bán" icon={<Icon icon={Ban} />} onClick={async () => {
            try { const r: any = await post("/products/bulk", { action: "deactivate", ids: selIds }, { silent: true }); toast(`Đã ngừng bán ${r.updated} hàng`, "ok"); reload(); } catch (e) { toast(e instanceof ApiError ? e.message : "Không thực hiện được", "error"); }
          }} /> : null}
          <Button size="sm" variant="ghost" label="Bỏ chọn" onClick={() => setSel(new Set())} />
        </HStack>
      </HStack>
    </Section>
  ) : null;

  const addMenu = can("products.write") ? (
    <DropdownMenu button={{ label: "Thêm mới", variant: "primary", icon: <Icon icon={Plus} /> }}
      items={[{ label: "Hàng hoá", icon: <Icon icon={Apple} />, onClick: () => setDlg({ kind: "form" }) }, { label: "Dịch vụ", icon: <Icon icon={Wrench} />, onClick: () => setDlg({ kind: "form", p: { kind: "service" } as Product }) }]} />
  ) : null;

  const head = (
    <VStack gap={3} padding={4}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={0.5}><Heading level={1}>Hàng hoá</Heading><Text type="supporting">{state === "ok" ? `${rows.length}${next ? "+" : ""} mặt hàng đang hiện` : "Danh mục, tồn kho, giá bán"}</Text></VStack>
        <HStack gap={2} wrap="wrap" vAlign="center">
          {!narrow ? <>
            {can("products.write") ? <Button label="Nhập từ Excel" icon={<Icon icon={Upload} />} onClick={() => navigate("/import?kind=products")} /> : null}
            {can("products.export") ? <Button label="Xuất file" icon={<Icon icon={Download} />} onClick={() => setDlg({ kind: "export" })} /> : null}
            {colMenu}
          </> : null}
          {can("products.write") ? <Button label="Nhóm hàng" icon={<Icon icon={FolderTree} />} onClick={() => setDlg({ kind: "groups" })} /> : null}
          {can("inventory.view") ? <Button label="Đơn vị tính" icon={<Icon icon={Ruler} />} onClick={() => setDlg({ kind: "units" })} /> : null}
          {addMenu}
        </HStack>
      </HStack>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <TextInput label="Tìm hàng hoá" isLabelHidden placeholder="Tìm theo mã, tên, mã vạch, ghi chú" startIcon={Search} hasClear value={f.q} onChange={(v: string) => set("q", v)} width={narrow ? "100%" : 420} />
        {!narrow ? <HStack gap={1}><Text type="supporting">Phím tắt:</Text><Kbd keys="/" /><Text type="supporting">tìm</Text><Kbd keys="N" /><Text type="supporting">thêm</Text><Kbd keys="Esc" /><Text type="supporting">đóng</Text></HStack> : <Button label="Bộ lọc" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} />}
      </HStack>
      {narrow ? (
        <HStack gap={2} wrap="wrap">
          <ToggleButton size="sm" label="Đang bán" isPressed={f.active === "1" && !f.stock && !f.coverMax} onPressedChange={() => setF({ ...F0, q: f.q })} />
          <ToggleButton size="sm" label="Dưới tối thiểu" isPressed={f.stock === "low"} onPressedChange={() => set("stock", f.stock === "low" ? "" : "low")} />
          <ToggleButton size="sm" label="Còn bán ≤ 3 ngày" isPressed={f.coverMax === "3"} onPressedChange={() => set("coverMax", f.coverMax === "3" ? "" : "3")} />
          <ToggleButton size="sm" label="Hết hàng" isPressed={f.stock === "out"} onPressedChange={() => set("stock", f.stock === "out" ? "" : "out")} />
          <ToggleButton size="sm" label="Ngừng bán" isPressed={f.active === "0"} onPressedChange={() => set("active", f.active === "0" ? "1" : "0")} />
        </HStack>
      ) : sum ? (
        <StatRow>
          <Stat label="Đang bán" value={String(sum.active)} hint="mặt hàng" onClick={() => setF({ ...F0, q: f.q })} isActive={f.active === "1" && !f.stock && !f.coverMax} />
          <Stat label="Dưới tồn tối thiểu" value={String(sum.belowMin)} tone="warning" onClick={() => setF({ ...F0, q: f.q, stock: "low" })} isActive={f.stock === "low"} />
          <Stat label="Còn bán ≤ 3 ngày" value={String(sum.coverLe3)} tone="error" hint="tính cả HSD lô" onClick={() => setF({ ...F0, q: f.q, coverMax: "3" })} isActive={f.coverMax === "3"} />
          <Stat label="Ngừng bán" value={String(sum.inactive)} onClick={() => setF({ ...F0, q: f.q, active: "0" })} isActive={f.active === "0"} />
        </StatRow>
      ) : null}
    </VStack>
  );

  let body: ReactNode;
  if (state === "noperm") body = <EmptyState title="Bạn chưa có quyền" description="Tài khoản của bạn chưa được cấp quyền xem hàng hoá. Liên hệ chủ cửa hàng." icon={<Icon icon={Ban} size="lg" />} />;
  else if (state === "error") body = <VStack padding={4} gap={3}><Banner status="error" title="Không tải được danh sách hàng hoá" description="Kết nối máy chủ bị gián đoạn. Dữ liệu chưa bị mất." endContent={<Button label="Thử lại" onClick={reload} />} container="section" collapsible={false} /></VStack>;
  else if (state === "loading") body = (
    <VStack gap={2} padding={4}>
      <ProgressBar label="Đang tải hàng hoá" isLabelHidden isIndeterminate />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} height={44} index={i} />)}
    </VStack>);
  else if (rows.length === 0) body = filtersOn
    ? <EmptyState title="Không có hàng nào khớp bộ lọc" description="Thử bỏ bớt điều kiện lọc." actions={<Button label="Xoá lọc" onClick={clear} />} />
    : <EmptyState title="Chưa có hàng hoá nào" description="Thêm mặt hàng đầu tiên hoặc nhập từ file Excel mẫu." icon={<Icon icon={Apple} size="lg" />} actions={can("products.write") ? <HStack gap={2}><Button variant="primary" label="Thêm mới" icon={<Icon icon={Plus} />} onClick={() => setDlg({ kind: "form" })} /><Button label="Nhập từ Excel" icon={<Icon icon={Upload} />} onClick={() => navigate("/import?kind=products")} /></HStack> : undefined} />;
  else if (narrow) body = (
    <VStack gap={0}>
      <List hasDividers>
        {data.map((p) => (
          <ListItem key={p.id} itemKey={String(p.id)} onClick={() => setOpenId(p.id)} label={p.name}
            description={`${p.sku}${p.kind === "service" ? " · Dịch vụ" : ` · Tồn ${qty(p.availableMilli, p.baseUnit)}`}`}
            endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{vnd(p.price)}</Text>{p.active === false ? <Dot variant="neutral" label="Ngừng bán" /> : p.kind !== "service" ? dayBadge(p.sellableDays) : null}</VStack>} />
        ))}
      </List>
      {next ? <HStack hAlign="center" padding={3}><Button label="Tải thêm" onClick={() => load(next)} /></HStack> : null}
    </VStack>);
  else body = (
    <VStack gap={0}>
      <Table<Product> data={data} columns={columns} idKey="id" density="balanced" hasHover plugins={{ selection: selectionPlugin, sortable: sortPlugin }} rowCount={data.length} />
      <HStack hAlign="between" vAlign="center" padding={4} wrap="wrap" gap={2}>
        <Text type="supporting">{`Hiển thị ${rows.length}${next ? "+" : ""} hàng`}</Text>
        {next ? <Button label="Tải thêm" isLoading={more} onClick={async () => { setMore(true); await load(next); setMore(false); }} /> : null}
        <Text weight="semibold">{`Tổng giá trị tồn theo giá bán: ${vnd(rows.reduce((s, p) => s + Math.round(((p.availableMilli ?? 0) / 1000) * (p.price ?? 0)), 0))}`}</Text>
      </HStack>
    </VStack>);

  const actions = (p: Product) => ({
    onEdit: () => setDlg({ kind: "form", p }), onCopy: async () => { try { const r: any = await post(`/products/${p.id}/copy`, {}, { silent: true }); toast(`Đã sao chép thành ${r.sku}`, "ok"); reload(); setOpenId(r.id); } catch (e) { toast(e instanceof ApiError ? e.message : "Không sao chép được", "error"); } },
    onLabel: () => setDlg({ kind: "label", p }), onAnalysis: () => setDlg({ kind: "analysis", p }),
    onToggle: () => setDlg({ kind: "toggle", p }), onMerge: () => setDlg({ kind: "merge", p }), onDelete: () => setDlg({ kind: "delete", p }),
    onWaste: () => navigate("/inventory?doc=waste"), onTrace: (code: string) => navigate(`/inventory?trace=${encodeURIComponent(code)}`),
    onOpenDoc: (id: number) => navigate(`/inventory?open=${id}`),
  });
  const quick = open ? <LayoutPanel hasDivider padding={0} width={460} label="Xem nhanh hàng hoá" xstyle={stick.p}><QuickBody key={open.id} p={open} groupName={gname(open.groupId)} actions={actions(open)} onClose={() => setOpenId(null)} /></LayoutPanel> : undefined;

  const d = dlg;
  const done = () => { setDlg(null); reload(); };
  return (
    <>
      <Layout height="fill" padding={0}
        start={!narrow && state !== "noperm" && !open ? <LayoutPanel hasDivider padding={0} width={250} label="Bộ lọc hàng hoá">{filters}</LayoutPanel> : undefined}
        end={!narrow ? quick : undefined}
        header={<LayoutHeader hasDivider padding={0}>{head}</LayoutHeader>}>
        <LayoutContent padding={0}>
          <VStack gap={0}>
            {bulk ? <VStack padding={4} paddingBlockEnd={0}>{bulk}</VStack> : null}
            {body}
          </VStack>
        </LayoutContent>
      </Layout>
      {narrow ? (<>
        <BottomSheet isOpen={sheet} onOpenChange={setSheet} label="Bộ lọc" height="tall" padding={0}>{filters}</BottomSheet>
        <BottomSheet isOpen={!!open} onOpenChange={(o) => !o && setOpenId(null)} label="Chi tiết hàng hoá" height="100dvh" padding={0}>{open ? <QuickBody p={open} groupName={gname(open.groupId)} actions={actions(open)} onClose={() => setOpenId(null)} /> : null}</BottomSheet>
      </>) : null}
      {d?.kind === "form" ? <ProductForm onGroupCreated={reload} p={d.p?.id ? d.p : null} kind={d.p?.kind} mode={d.p?.id ? "edit" : "new"} groups={groups} locations={opts.locations} defVatBp={defVat} onClose={() => setDlg(null)} onManageGroups={() => setDlg({ kind: "groups" })} onCopy={d.p?.id ? () => { const a = actions(d.p!); setDlg(null); a.onCopy(); } : undefined} onToggle={d.p?.id ? () => setDlg({ kind: "toggle", p: d.p }) : undefined} onMerge={d.p?.id ? () => setDlg({ kind: "merge", p: d.p }) : undefined} onSaved={(id) => { setDlg(null); reload(); if (id) setOpenId(id); }} onSavedMore={d.p?.id ? undefined : () => reload()} /> : null}
      {d?.kind === "units" ? <UnitsDialog onClose={() => setDlg(null)} /> : null}
      {d?.kind === "groups" ? <GroupsDialog groups={groups} onClose={() => setDlg(null)} onChanged={reload} /> : null}
      {d?.kind === "toggle" && d.p ? <StatusDialog p={d.p} mode="toggle" onClose={() => setDlg(null)} onDone={done} /> : null}
      {d?.kind === "delete" && d.p ? <StatusDialog p={d.p} mode="delete" onClose={() => setDlg(null)} onDone={() => { setOpenId(null); done(); }} onSwitch={() => setDlg({ kind: "toggle", p: d.p })} /> : null}
      {d?.kind === "merge" && d.p ? <MergeDialog p={d.p} onClose={() => setDlg(null)} onDone={() => { setOpenId(null); done(); }} /> : null}
      {d?.kind === "bulkGroup" ? <BulkGroupDialog ids={selIds} groups={groups} onClose={() => setDlg(null)} onDone={done} /> : null}
      {d?.kind === "label" ? <LabelDialog products={d.p ? [d.p] : selRows} onClose={() => setDlg(null)} /> : null}
      {d?.kind === "export" ? <ExportDialog selected={selIds} filter={query} onClose={() => setDlg(null)} /> : null}
      {d?.kind === "analysis" && d.p ? <AnalysisDialog p={d.p} onClose={() => setDlg(null)} /> : null}
      {d?.kind === "poPlan" ? <PoPlanDialog ids={selIds} onClose={() => setDlg(null)} /> : null}
    </>
  );
}
