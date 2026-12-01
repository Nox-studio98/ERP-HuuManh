// M1 (+M2, M7). Danh sách hàng hoá kiểu KiotViet: lọc trái, bảng, chọn nhiều, xem nhanh bên phải. Có biến thể rỗng/tải/lỗi/không quyền.
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Layout, LayoutHeader, LayoutPanel, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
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
import { Kbd } from "@astryxdesign/core/Kbd";
import { Icon } from "@astryxdesign/core/Icon";
import { Divider } from "@astryxdesign/core/Divider";
import { Section } from "@astryxdesign/core/Section";
import { List, ListItem } from "@astryxdesign/core/List";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Search, Plus, Columns3, Download, Upload, Printer, Tag, FolderInput, ShoppingBasket, Ban, Trash2, SlidersHorizontal, X, Apple, Wrench, Boxes } from "lucide-react";
import { ErpFrame } from "../../frame/ErpFrame";
import { PRODUCTS, GROUPS, fmtVnd, fmtQty, fmtNum } from "./data";
import type { Product } from "./data";
import { Note, Stat, StatRow, useNarrow, dayBadge, Dot, Num } from "./kit";
import { QuickBody } from "./QuickView";
import type { QTab } from "./QuickView";

import * as stylex from "@stylexjs/stylex";
import { spacingVars } from "@astryxdesign/core/theme/tokens.stylex";
const fab = stylex.create({ pos: { position: "fixed", insetInlineEnd: spacingVars["--spacing-4"], insetBlockEnd: spacingVars["--spacing-6"], zIndex: 5 } });
export type ListState = "list" | "empty" | "loading" | "error" | "noperm";
export type ListProps = {
  state?: ListState; selected?: string[]; open?: string; tab?: QTab; query?: string; group?: string; stockF?: string;
  noCost?: boolean; children?: ReactNode; note?: ReactNode;
};

const ALL_COLS: { key: string; label: string }[] = [
  { key: "sku", label: "Mã hàng" }, { key: "group", label: "Nhóm hàng" }, { key: "stock", label: "Tồn kho" },
  { key: "days", label: "Còn bán được" }, { key: "hsd", label: "HSD lô gần nhất" }, { key: "cost", label: "Giá vốn" }, { key: "price", label: "Giá bán" },
  { key: "origin", label: "Xuất xứ" }, { key: "loc", label: "Vị trí" },
];

export default function ProductList(props: ListProps) {
  const narrow = useNarrow();
  const { state = "list", noCost = false } = props;
  const [query, setQuery] = useState(props.query ?? "");
  const [group, setGroup] = useState(props.group ?? "all");
  const [stockF, setStockF] = useState(props.stockF ?? "all");
  const [daysF, setDaysF] = useState("all");
  const [hsdF, setHsdF] = useState("all");
  const [origins, setOrigins] = useState<string[]>([]);
  const [statusF, setStatusF] = useState("active");
  const [supplier, setSupplier] = useState<string | null>(null);
  const [cols, setCols] = useState<string[]>(["sku", "stock", "days", "cost", "price"]);
  const [sel, setSel] = useState<Set<string>>(new Set(props.selected ?? []));
  const [openId, setOpenId] = useState<string | null>(props.open ?? null);
  const [sort, setSort] = useState<{ sortKey: string; direction: "ascending" | "descending" }[]>([]);
  const [sheet, setSheet] = useState(false);

  const rows = useMemo(() => {
    if (state === "empty") return [];
    let r = PRODUCTS.filter((p) => {
      if (query && !(p.name + p.sku + p.barcode).toLowerCase().includes(query.toLowerCase())) return false;
      if (group !== "all" && p.group !== group) return false;
      if (stockF === "low" && !(p.stock > 0 && p.stock < p.min)) return false;
      if (stockF === "out" && p.stock !== 0) return false;
      if (stockF === "ok" && p.stock < p.min) return false;
      if (daysF === "3" && !(p.daysLeft !== null && p.daysLeft <= 3 && p.active)) return false;
      if (daysF === "7" && !(p.daysLeft !== null && p.daysLeft <= 7 && p.active)) return false;
      if (hsdF === "soon" && !(p.hsdDays !== null && p.hsdDays <= 5)) return false;
      if (origins.length && !origins.includes(p.origin)) return false;
      if (statusF === "active" && !p.active) return false;
      if (statusF === "off" && p.active) return false;
      if (supplier && p.supplier !== supplier) return false;
      return true;
    });
    const s = sort[0];
    if (s) {
      const k = s.sortKey as keyof Product;
      r = [...r].sort((a, b) => {
        const x = a[k], y = b[k];
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "vi");
        return s.direction === "ascending" ? c : -c;
      });
    }
    return r;
  }, [state, query, group, stockF, daysF, hsdF, origins, statusF, supplier, sort]);

  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel });
  const selectionPlugin = useTableSelection<Product>({ ...selectionConfig, getRowLabel: (p: Product) => p.name });
  const sortPlugin = useTableSortable<Product>({ sort, onSortChange: setSort as never, allowUnsortedState: true });
  const open = PRODUCTS.find((p) => p.id === openId) ?? null;
  const src = state === "empty" ? [] : PRODUCTS;
  const low = src.filter((p) => p.active && p.stock > 0 && p.stock < p.min).length;
  const soon = src.filter((p) => p.active && p.daysLeft !== null && p.daysLeft <= 3).length;
  const filtersOn = group !== "all" || stockF !== "all" || daysF !== "all" || hsdF !== "all" || origins.length > 0 || supplier !== null || query !== "";
  const clear = () => { setGroup("all"); setStockF("all"); setDaysF("all"); setHsdF("all"); setOrigins([]); setSupplier(null); setQuery(""); setStatusF("active"); };

  const showCol = (k: string) => cols.includes(k) && (!open || ["stock", "days", "price"].includes(k));
  const columns: TableColumn<Product>[] = [
    { key: "name", header: "Hàng hoá", sortable: true, width: proportional(3, { minWidth: 240 }), renderCell: (p) => (
      <HStack gap={3} vAlign="center">
        <Text size="2xl">{p.thumb}</Text>
        <VStack gap={0}>
          <Button size="sm" variant="ghost" label={p.name} onClick={() => setOpenId(p.id)} />
          <HStack gap={2}>
            {!p.active ? <Dot variant="neutral" label="Ngừng bán" /> : null}
            {p.active && p.stock > 0 && p.stock < p.min ? <Dot variant="warning" label="Dưới tối thiểu" /> : null}
            {p.active && p.stock === 0 ? <Dot variant="error" label="Hết hàng" /> : null}
          </HStack>
        </VStack>
      </HStack>) },
    ...(showCol("sku") ? [{ key: "sku", header: "Mã hàng", sortable: true, width: pixel(110) } as TableColumn<Product>] : []),
    ...(showCol("group") ? [{ key: "group", header: "Nhóm hàng", sortable: true, width: pixel(170) } as TableColumn<Product>] : []),
    ...(showCol("stock") ? [{ key: "stock", header: "Tồn kho", sortable: true, align: "end", width: pixel(120), renderCell: (p: Product) => <Num tone={p.stock === 0 ? "red" : p.stock < p.min ? "orange" : undefined}>{p.byWeight ? fmtNum(p.stock) + " kg" : fmtNum(p.stock) + " " + p.unit}</Num> } as TableColumn<Product>] : []),
    ...(showCol("days") ? [{ key: "daysLeft", header: "Còn bán được", sortable: true, align: "end", width: pixel(140), renderCell: (p: Product) => p.daysLeft === null ? "—" : dayBadge(p.daysLeft) } as TableColumn<Product>] : []),
    ...(showCol("hsd") ? [{ key: "hsdDays", header: "HSD lô gần nhất", sortable: true, width: pixel(140), renderCell: (p: Product) => dayBadge(p.hsdDays) } as TableColumn<Product>] : []),
    ...(showCol("origin") ? [{ key: "origin", header: "Xuất xứ", sortable: true, width: pixel(130) } as TableColumn<Product>] : []),
    ...(showCol("loc") ? [{ key: "loc", header: "Vị trí", width: pixel(160) } as TableColumn<Product>] : []),
    ...(showCol("cost") && !noCost ? [{ key: "cost", header: "Giá vốn", sortable: true, align: "end", width: pixel(110), renderCell: (p: Product) => fmtVnd(p.cost) } as TableColumn<Product>] : []),
    ...(showCol("price") ? [{ key: "price", header: "Giá bán", sortable: true, align: "end", width: pixel(110), renderCell: (p: Product) => fmtVnd(p.price) } as TableColumn<Product>] : []),
    { key: "tem", header: "", width: pixel(56), renderCell: () => <IconButton label="In tem" tooltip="In tem (Ctrl+P)" icon={<Icon icon={Printer} />} variant="ghost" size="sm" /> },
  ];

  const origOptions = Array.from(new Set(PRODUCTS.map((p) => p.origin)));
  const filters = (
    <VStack gap={3} padding={4}>
      <HStack hAlign="between" vAlign="center">
        <Heading level={4}>Bộ lọc</Heading>
        {filtersOn ? <Button size="sm" variant="ghost" label="Xoá lọc" icon={<Icon icon={X} />} onClick={clear} /> : null}
      </HStack>
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Nhóm hàng</Text>}>
        <RadioList label="Nhóm hàng" isLabelHidden value={group} onChange={setGroup} size="sm">
          {GROUPS.map((g) => <RadioListItem key={g.id} value={g.id} label={g.label} description={`${g.n} hàng`} />)}
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Tồn kho</Text>}>
        <RadioList label="Tồn kho" isLabelHidden value={stockF} onChange={setStockF} size="sm">
          <RadioListItem value="all" label="Tất cả" />
          <RadioListItem value="ok" label="Còn hàng" />
          <RadioListItem value="low" label="Dưới tồn tối thiểu" />
          <RadioListItem value="out" label="Hết hàng" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Còn bán được</Text>}>
        <RadioList label="Còn bán được" isLabelHidden value={daysF} onChange={setDaysF} size="sm">
          <RadioListItem value="all" label="Tất cả" />
          <RadioListItem value="3" label="Không quá 3 ngày" description="Tính cả HSD của lô" />
          <RadioListItem value="7" label="Không quá 7 ngày" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Hạn dùng lô</Text>}>
        <RadioList label="Hạn dùng lô" isLabelHidden value={hsdF} onChange={setHsdF} size="sm">
          <RadioListItem value="all" label="Tất cả" />
          <RadioListItem value="soon" label="Sắp hết hạn (≤ 5 ngày)" />
          <RadioListItem value="over" label="Đã hết hạn" />
        </RadioList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Xuất xứ</Text>}>
        <CheckboxList label="Xuất xứ" isLabelHidden value={origins} onChange={setOrigins} density="compact">
          {origOptions.map((o) => <CheckboxListItem key={o} value={o} label={o} />)}
        </CheckboxList>
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Nhà cung cấp</Text>}>
        <Selector label="Nhà cung cấp" isLabelHidden size="sm" hasClear hasSearch placeholder="Chọn NCC" value={supplier} onChange={setSupplier}
          options={Array.from(new Set(PRODUCTS.map((p) => p.supplier))).map((s) => ({ value: s, label: s }))} />
      </Collapsible>
      <Divider />
      <Collapsible defaultIsOpen trigger={<Text weight="semibold">Trạng thái bán</Text>}>
        <RadioList label="Trạng thái bán" isLabelHidden value={statusF} onChange={setStatusF} size="sm">
          <RadioListItem value="active" label="Đang bán" />
          <RadioListItem value="off" label="Ngừng bán" />
          <RadioListItem value="all" label="Tất cả" />
        </RadioList>
      </Collapsible>
    </VStack>
  );

  const colMenu = (
    <Popover placement="below" alignment="end" width={240} label="Chọn cột hiển thị" content={
      <VStack gap={2}>
        <Text weight="semibold">Cột hiển thị</Text>
        <CheckboxList label="Cột" isLabelHidden value={cols} onChange={setCols} density="compact">
          {ALL_COLS.filter((c) => !(noCost && c.key === "cost")).map((c) => <CheckboxListItem key={c.key} value={c.key} label={c.label} />)}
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
          <Text type="supporting" maxLines={1}>{rows.filter((r) => sel.has(r.id)).slice(0, 3).map((r) => r.name).join(", ") + (sel.size > 3 ? "…" : "")}</Text>
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button size="sm" label="Đổi nhóm" icon={<Icon icon={FolderInput} />} />
          <Button size="sm" label="Đặt giá" icon={<Icon icon={Tag} />} />
          <Button size="sm" label="In tem" icon={<Icon icon={Printer} />} />
          <Button size="sm" label="Tạo đơn đặt NCC" icon={<Icon icon={ShoppingBasket} />} />
          <Button size="sm" label="Xuất file" icon={<Icon icon={Download} />} />
          <Button size="sm" label="Ngừng bán" icon={<Icon icon={Ban} />} />
          <Button size="sm" variant="destructive" label="Xoá" icon={<Icon icon={Trash2} />} />
          <Button size="sm" variant="ghost" label="Bỏ chọn" onClick={() => setSel(new Set())} />
        </HStack>
      </HStack>
    </Section>
  ) : null;

  const addMenu = (
    <DropdownMenu button={{ label: "Thêm mới", variant: "primary", icon: <Icon icon={Plus} /> }}
      items={[{ label: "Hàng hoá", icon: <Icon icon={Apple} /> }, { label: "Dịch vụ (đề xuất, chờ duyệt)", icon: <Icon icon={Wrench} /> }, { label: "Khay / combo", icon: <Icon icon={Boxes} /> }]} />
  );

  const head = (
    <VStack gap={3} padding={4}>
      {props.note ?? <Note base="/products" change="lọc trái KiotViet, chọn cột, chọn nhiều + hàng loạt, xem nhanh 4 tab" />}
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={1}>Hàng hoá</Heading>
        <HStack gap={2} wrap="wrap" vAlign="center">
          {!narrow ? <><Button label="Nhập từ Excel" icon={<Icon icon={Upload} />} /><Button label="Xuất file" icon={<Icon icon={Download} />} />{colMenu}</> : null}
          {addMenu}
        </HStack>
      </HStack>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <TextInput label="Tìm hàng hoá" isLabelHidden placeholder="Tìm theo mã, tên, mã vạch, ghi chú" startIcon={Search} hasClear value={query} onChange={setQuery} width={narrow ? "100%" : 420} />
        {!narrow ? <HStack gap={1}><Text type="supporting">Phím tắt:</Text><Kbd keys="/" /><Text type="supporting">tìm</Text><Kbd keys="N" /><Text type="supporting">thêm</Text><Kbd keys="Esc" /><Text type="supporting">đóng</Text></HStack> : <Button label="Bộ lọc" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} />}
      </HStack>
      {narrow ? (
        <HStack gap={2} wrap="wrap">
          <ToggleButton label="Tất cả" isPressed={stockF === "all" && daysF === "all" && statusF === "active"} onPressedChange={() => { setStockF("all"); setDaysF("all"); setStatusF("active"); }} />
          <ToggleButton label="Dưới tối thiểu" isPressed={stockF === "low"} onPressedChange={() => setStockF(stockF === "low" ? "all" : "low")} />
          <ToggleButton label="Còn bán ≤ 3 ngày" isPressed={daysF === "3"} onPressedChange={() => setDaysF(daysF === "3" ? "all" : "3")} />
          <ToggleButton label="Hết hàng" isPressed={stockF === "out"} onPressedChange={() => setStockF(stockF === "out" ? "all" : "out")} />
          <ToggleButton label="Ngừng bán" isPressed={statusF === "off"} onPressedChange={() => setStatusF(statusF === "off" ? "active" : "off")} />
        </HStack>
      ) : null}
      {!narrow ? <StatRow>
        <Stat label="Đang bán" value={String(src.filter((p) => p.active).length)} hint="mặt hàng" onClick={() => setStatusF("active")} isActive={statusF === "active" && stockF === "all" && daysF === "all"} />
        <Stat label="Dưới tồn tối thiểu" value={String(low)} tone="warning" onClick={() => setStockF("low")} isActive={stockF === "low"} />
        <Stat label="Còn bán ≤ 3 ngày" value={String(soon)} tone="error" hint="tính cả HSD lô" onClick={() => setDaysF("3")} isActive={daysF === "3"} />
        <Stat label="Ngừng bán" value={String(src.filter((p) => !p.active).length)} onClick={() => setStatusF("off")} isActive={statusF === "off"} />
      </StatRow> : null}
    </VStack>
  );

  let body: ReactNode;
  if (state === "noperm") body = <EmptyState title="Bạn chưa có quyền" description="Tài khoản của bạn chưa được cấp quyền xem hàng hoá (products.view). Liên hệ chủ cửa hàng." icon={<Icon icon={Ban} size="lg" />} />;
  else if (state === "error") body = <VStack padding={4} gap={3}><Banner status="error" title="Không tải được danh sách hàng hoá" description="Kết nối máy chủ bị gián đoạn. Dữ liệu chưa bị mất." endContent={<Button label="Thử lại" />} container="section" collapsible={false} /></VStack>;
  else if (state === "loading") body = (
    <VStack gap={2} padding={4}>
      <ProgressBar label="Đang tải hàng hoá" isLabelHidden isIndeterminate />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} height={44} index={i} />)}
    </VStack>);
  else if (rows.length === 0) body = state === "empty"
    ? <EmptyState title="Chưa có hàng hoá nào" description="Thêm mặt hàng đầu tiên hoặc nhập từ file Excel mẫu." icon={<Icon icon={Apple} size="lg" />} actions={<HStack gap={2}><Button variant="primary" label="Thêm mới" icon={<Icon icon={Plus} />} /><Button label="Nhập từ Excel" icon={<Icon icon={Upload} />} /></HStack>} />
    : <EmptyState title="Không có hàng nào khớp bộ lọc" description="Thử bỏ bớt điều kiện lọc." actions={<Button label="Xoá lọc" onClick={clear} />} />;
  else if (narrow) body = (
    <VStack gap={0}>
      <List hasDividers>
        {rows.map((p) => (
          <ListItem key={p.id} itemKey={p.id} onClick={() => setOpenId(p.id)} startContent={<Text size="3xl">{p.thumb}</Text>} label={p.name}
            description={`${p.sku} · Tồn ${fmtQty(p.stock, p.unit)}`}
            endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{fmtVnd(p.price)}</Text>{p.daysLeft !== null && p.active ? dayBadge(p.daysLeft) : <Dot variant="neutral" label="Ngừng bán" />}</VStack>} />
        ))}
      </List>
    </VStack>);
  else body = (
    <VStack gap={0}>
      <Table<Product> data={rows} columns={columns} idKey="id" density="balanced" hasHover plugins={{ selection: selectionPlugin, sortable: sortPlugin }} rowCount={rows.length} />
      <HStack hAlign="between" padding={4}>
        <Text type="supporting">{`Hiển thị ${rows.length} / ${PRODUCTS.length} hàng`}</Text>
        <Text weight="semibold">{`Tổng giá trị tồn theo giá bán: ${fmtVnd(rows.reduce((s, p) => s + Math.round((p.stock / 1000) * p.price), 0))}`}</Text>
      </HStack>
    </VStack>);

  const quick = open ? <LayoutPanel hasDivider padding={0} width={460} label="Xem nhanh hàng hoá"><QuickBody key={open.id} p={open} tab={props.tab ?? "info"} canCost={!noCost} onClose={() => setOpenId(null)} /></LayoutPanel> : undefined;

  return (
    <ErpFrame active="/products">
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
      {narrow && state === "list" ? <VStack xstyle={fab.pos}><IconButton label="Thêm hàng hoá" icon={<Icon icon={Plus} size="lg" />} variant="primary" size="lg" elevation="med" /></VStack> : null}
      {narrow ? (<>
        <BottomSheet isOpen={sheet} onOpenChange={setSheet} label="Bộ lọc" height="tall" padding={0}>{filters}</BottomSheet>
        <BottomSheet isOpen={!!open} onOpenChange={(o) => !o && setOpenId(null)} label="Xem nhanh hàng hoá" height="tall" padding={0}>{open ? <QuickBody p={open} tab={props.tab ?? "info"} canCost={!noCost} /> : null}</BottomSheet>
      </>) : null}
      {props.children}
    </ErpFrame>
  );
}
