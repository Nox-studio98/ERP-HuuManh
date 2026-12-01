// Bộ khung dùng chung cho nhóm Giao dịch & NCC: danh sách kiểu KiotViet (lọc trái + bảng + mở rộng dòng).
import { useMemo, useState } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import type { ReactNode } from "react";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Popover } from "@astryxdesign/core/Popover";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { List } from "@astryxdesign/core/List";
import { Item } from "@astryxdesign/core/Item";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, useTableRowExpansion } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Search, SlidersHorizontal, Columns3, Download, Lock, Inbox, Filter } from "lucide-react";

export const COMPACT = "(max-width: 768px)";
export const useCompact = () => useMediaQuery(COMPACT);

export function Note({ children }: { children: ReactNode }) {
  return <Text type="supporting" size="xsm" color="secondary">{children}</Text>;
}

export function TtBadge({ tt }: { tt: string }) {
  const v: Record<string, "success" | "warning" | "error" | "neutral" | "info"> = {
    "Đã ghi sổ": "success", "Chờ duyệt": "warning", "Đã huỷ": "error", "Nháp": "neutral", "Đã xác nhận": "success", "Đã gửi": "info",
    "Nhận một phần": "warning", "NCC đề xuất": "info", "Hoạt động": "success", "Đã mời": "info", "Chưa mời": "neutral",
    "Mới": "info", "Đã lập phiếu nhập": "success", "Đã lập phiếu dịch vụ": "success", "Bỏ qua": "neutral", "Trùng": "error",
    "Đã thanh toán": "success", "Còn nợ": "warning", "Quá hạn": "error",
  };
  return <Badge variant={v[tt] ?? "neutral"} label={tt} />;
}

export function Kpi({ label, value, sub, isActive, onClick }: { label: string; value: string; sub?: string; isActive?: boolean; onClick?: () => void }) {
  return (
    <Card padding={3} variant={isActive ? "green" : "muted"}>
      <VStack gap={1}>
        <Text type="supporting" size="xsm" color="secondary">{label}</Text>
        <Text type="large" weight="semibold" hasTabularNumbers>{value}</Text>
        {sub ? <Text type="supporting" size="xsm" color="secondary">{sub}</Text> : onClick ? <Text type="supporting" size="xsm" color="accent">Bấm để lọc</Text> : null}
      </VStack>
    </Card>
  );
}
export function KpiRow({ items }: { items: { label: string; value: string; sub?: string }[] }) {
  return <Grid columns={{ minWidth: 150, repeat: "fit" }} gap={3}>{items.map((k) => <Kpi key={k.label} {...k} />)}</Grid>;
}

export function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack gap={2}>
      <Text type="label" weight="semibold">{title}</Text>
      {children}
    </VStack>
  );
}
export function Check({ label, on }: { label: string; on?: boolean }) {
  const [v, setV] = useState(!!on);
  return <CheckboxInput label={label} value={v} onChange={setV} size="sm" />;
}
export function Range({ a, b }: { a: string; b: string }) {
  return <HStack gap={2}><TextInput label={a} isLabelHidden placeholder={a} value="" onChange={() => {}} size="sm" /><TextInput label={b} isLabelHidden placeholder={b} value="" onChange={() => {}} size="sm" /></HStack>;
}

export type ScreenState = "ok" | "loading" | "empty" | "error" | "noperm";
export function StateSwitch({ value, onChange }: { value: ScreenState; onChange: (v: ScreenState) => void }) {
  return (
    <SegmentedControl label="Trạng thái màn hình" size="sm" value={value} onChange={(v) => onChange(v as ScreenState)}>
      <SegmentedControlItem value="ok" label="Bình thường" />
      <SegmentedControlItem value="loading" label="Đang tải" />
      <SegmentedControlItem value="empty" label="Rỗng" />
      <SegmentedControlItem value="error" label="Lỗi" />
      <SegmentedControlItem value="noperm" label="Không quyền" />
    </SegmentedControl>
  );
}

export function StateBody({ state, empty, noperm }: { state: ScreenState; empty: { title: string; description: string; action: string }; noperm?: string }) {
  if (state === "loading") {
    return <VStack gap={3} padding={4}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} width="100%" height={36} index={i} />)}</VStack>;
  }
  if (state === "error") {
    return (
      <VStack gap={3} padding={4}>
        <Banner status="error" title="Không tải được dữ liệu" description="Máy chủ không phản hồi (lỗi 503). Dữ liệu cũ chưa bị thay đổi."
          endContent={<Button label="Thử lại" variant="secondary" size="sm" />} />
      </VStack>
    );
  }
  if (state === "noperm") {
    return <EmptyState icon={<Icon icon={Lock} size="lg" />} title="Bạn chưa có quyền xem mục này" description={noperm ?? "Cần quyền công nợ (debt.view) hoặc giá nhập (prices.view_cost). Liên hệ chủ cửa hàng để được cấp."} actions={<Button label="Xin cấp quyền" variant="secondary" />} />;
  }
  return <EmptyState icon={<Icon icon={Inbox} size="lg" />} title={empty.title} description={empty.description} actions={<Button label={empty.action} variant="primary" />} />;
}

export type Col<T> = {
  key: string; header: string; width?: number; fill?: number; align?: "start" | "end" | "center";
  render: (r: T) => ReactNode; sort?: (r: T) => string | number; off?: boolean;
};

export type ListProps<T extends Record<string, unknown>> = {
  active: string; title: string; note: string; actions?: ReactNode; tabs?: { value: string; label: string }[]; kpis?: { label: string; value: string; sub?: string }[];
  filters: ReactNode; searchPh: string; cols: Col<T>[]; rows: T[]; idKey: keyof T & string;
  detail?: (r: T) => ReactNode; bulk?: ReactNode; card: (r: T) => { title: string; desc: string; end: ReactNode; sub?: string };
  empty: { title: string; description: string; action: string }; initial?: ScreenState; noperm?: string; extraTop?: ReactNode; fabLabel?: string;
};

export function ListScreen<T extends Record<string, unknown>>(p: ListProps<T>) {
  const compact = useCompact();
  const [state, setState] = useState<ScreenState>(p.initial ?? "ok");
  const [tab, setTab] = useState(p.tabs?.[0]?.value ?? "");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<Array<{ sortKey: string; direction: "ascending" | "descending" }>>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set(p.cols.filter((c) => c.off).map((c) => c.key)));
  const [filterOpen, setFilterOpen] = useState(false);

  const rows = useMemo(() => {
    let r = p.rows.filter((x) => !q || JSON.stringify(Object.values(x)).toLowerCase().includes(q.toLowerCase()));
    if (sort[0]) {
      const c = p.cols.find((k) => k.key === sort[0].sortKey);
      if (c?.sort) { const d = sort[0].direction === "ascending" ? 1 : -1; r = [...r].sort((a, b) => (c.sort!(a) > c.sort!(b) ? d : -d)); }
    }
    return r;
  }, [p.rows, q, sort, p.cols]);

  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: p.idKey, selectedKeys: sel, setSelectedKeys: setSel });
  const selection = useTableSelection<T>({ ...selectionConfig, getRowLabel: (r) => String(r[p.idKey]) });
  const sortable = useTableSortable<T>({ sort, onSortChange: setSort, allowUnsortedState: true });
  const expansion = useTableRowExpansion<T>({
    expandedKeys: open, getRowKey: (r) => String(r[p.idKey]), getRowLabel: (r) => String(r[p.idKey]),
    onToggle: (k) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; }),
    renderExpanded: (r) => p.detail?.(r), hasRowClickExpansion: true, panelVariant: "muted",
  });

  const columns: TableColumn<T>[] = p.cols.filter((c) => !hidden.has(c.key)).map((c) => ({
    key: c.key, header: c.header, align: c.align, sortable: !!c.sort,
    width: c.width ? pixel(c.width) : proportional(c.fill ?? 1, { minWidth: 130 }),
    renderCell: c.render,
  }));

  const colMenu = (
    <Popover label="Chọn cột hiển thị" placement="below" alignment="end" width={240} content={
      <VStack gap={2}>
        <Text type="label" weight="semibold">Cột hiển thị</Text>
        {p.cols.map((c) => <CheckboxInput key={c.key} size="sm" label={c.header} value={!hidden.has(c.key)}
          onChange={(v) => setHidden((h) => { const n = new Set(h); if (v) n.delete(c.key); else n.add(c.key); return n; })} />)}
      </VStack>}>
      <IconButton label="Chọn cột hiển thị" icon={<Icon icon={Columns3} />} variant="secondary" tooltip="Chọn cột hiển thị" />
    </Popover>
  );

  const header = (
    <LayoutHeader hasDivider label="Tiêu đề và công cụ">
      <VStack gap={3} padding={4}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill"><VStack gap={1}><Heading level={1}>{p.title}</Heading><Note>{p.note}</Note></VStack></StackItem>
          <HStack gap={2} wrap="wrap">{p.actions}</HStack>
        </HStack>
        <HStack gap={3} vAlign="center" wrap="wrap">
          {p.tabs ? <StackItem size="fill"><TabList value={tab} onChange={setTab}>{p.tabs.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}</TabList></StackItem> : null}
          <StateSwitch value={state} onChange={setState} />
        </HStack>
        {state === "ok" && p.kpis ? <KpiRow items={compact ? p.kpis.slice(0, 2) : p.kpis} /> : null}
        {p.extraTop}
        <HStack gap={2} vAlign="center">
          <StackItem size="fill"><TextInput label="Tìm kiếm" isLabelHidden startIcon={<Icon icon={Search} />} placeholder={p.searchPh} value={q} onChange={setQ} hasClear /></StackItem>
          {compact ? <IconButton label="Bộ lọc" icon={<Icon icon={Filter} />} variant="secondary" onClick={() => setFilterOpen(true)} /> : <Button label="Tìm nâng cao" icon={<Icon icon={SlidersHorizontal} />} variant="secondary" />}
          {compact ? null : colMenu}
          {compact ? null : <IconButton label="Xuất file" icon={<Icon icon={Download} />} variant="secondary" tooltip="Xuất file" />}
        </HStack>
        {sel.size > 0 && !compact ? (
          <HStack gap={2} vAlign="center"><Badge variant="info" label={`Đã chọn ${sel.size}`} />{p.bulk}<Button label="Bỏ chọn" variant="ghost" size="sm" onClick={() => setSel(new Set())} /></HStack>
        ) : null}
      </VStack>
    </LayoutHeader>
  );

  let body: ReactNode;
  if (state !== "ok" || rows.length === 0) {
    body = <StateBody state={state === "ok" ? "empty" : state} empty={p.empty} noperm={p.noperm} />;
  } else if (compact) {
    body = (
      <List hasDividers edge="bleed">
        {rows.map((r) => { const c = p.card(r); return (
          <Item key={String(r[p.idKey])} label={c.title} description={c.desc} endContent={c.end} labelLines={1} descriptionLines={2} onClick={() => {}} />
        ); })}
      </List>
    );
  } else {
    body = <Table<T> data={rows} columns={columns} idKey={p.idKey} density="balanced" hasHover verticalAlign="middle" textOverflow="truncate"
      plugins={{ selection, sortable, ...(p.detail ? { expansion } : {}) }} rowCount={rows.length} />;
  }

  return (
    <ErpFrame active={p.active}>
      <Layout height="fill" padding={0}
        start={compact ? undefined : <LayoutPanel hasDivider width={232} label="Bộ lọc"><VStack gap={5} padding={1}><Heading level={3}>Bộ lọc</Heading>{p.filters}</VStack></LayoutPanel>}
        content={<Layout height="fill" padding={0} header={header}
          content={<LayoutContent padding={compact ? 0 : 3} label={p.title}>{body}</LayoutContent>}
          footer={compact && p.fabLabel ? <HStack padding={3} justify="end"><Button label={p.fabLabel} variant="primary" size="lg" /></HStack> : undefined} />} />
      <BottomSheet isOpen={compact && filterOpen} onOpenChange={setFilterOpen} label="Bộ lọc" height="tall">
        <VStack gap={5} padding={4}>{p.filters}<Button label="Áp dụng" variant="primary" onClick={() => setFilterOpen(false)} /></VStack>
      </BottomSheet>
    </ErpFrame>
  );
}

export function Money({ n, bold, color, warn }: { n: number; bold?: boolean; color?: "primary" | "secondary" | "accent"; warn?: boolean }) {
  if (warn && n > 0) return <Badge variant="error" label={n.toLocaleString("vi-VN") + " ₫"} />;
  return <Text hasTabularNumbers weight={bold ? "semibold" : "normal"} color={color} justify="end">{n.toLocaleString("vi-VN")} ₫</Text>;
}
export { Divider };

export function PageShell({ active, title, note, actions, children, width }: { active: string; title: string; note: string; actions?: ReactNode; children: ReactNode; width?: number }) {
  return (
    <ErpFrame active={active}>
      <Layout height="fill" padding={0}
        header={<LayoutHeader hasDivider label={title}><HStack gap={3} padding={4} vAlign="center" wrap="wrap">
          <StackItem size="fill"><VStack gap={1}><Heading level={1}>{title}</Heading><Note>{note}</Note></VStack></StackItem>
          <HStack gap={2} wrap="wrap">{actions}</HStack></HStack></LayoutHeader>}
        content={<LayoutContent padding={4} label={title}><VStack gap={0} maxWidth={width ?? "100%"}>{children}</VStack></LayoutContent>} />
    </ErpFrame>
  );
}
export function Dx({ n }: { n: string }) { return <Badge variant="purple" label={`${n} · đề xuất, chờ duyệt`} />; }
export function KV({ k, v, bold }: { k: string; v: ReactNode; bold?: boolean }) {
  return <HStack vAlign="center" gap={2}><StackItem size="fill"><Text color="secondary" size="sm">{k}</Text></StackItem><Text weight={bold ? "semibold" : "normal"} hasTabularNumbers>{v}</Text></HStack>;
}

// Bảng thích ứng: PC là Table, điện thoại là danh sách thẻ (mỗi dòng một thẻ, cột đầu làm tiêu đề).
export function DTable<T extends Record<string, unknown>>(p: { data: T[]; columns: TableColumn<T>[]; idKey: keyof T & string; density?: "compact" | "balanced" | "spacious"; emptyState?: ReactNode; dividers?: "rows" | "none" }) {
  const compact = useCompact();
  if (!compact) return <Table<T> data={p.data} columns={p.columns} idKey={p.idKey} density={p.density} emptyState={p.emptyState} dividers={p.dividers} />;
  if (p.data.length === 0) return <>{p.emptyState}</>;
  const [first, ...rest] = p.columns;
  return (
    <VStack gap={2}>
      {p.data.map((r) => (
        <Card key={String(r[p.idKey])} padding={3} variant="muted"><VStack gap={1}>
          <Text weight="semibold">{first.renderCell?.(r) ?? String(r[first.key] ?? "")}</Text>
          {rest.map((c) => (c.header ? (
            <HStack key={c.key} vAlign="center" gap={2}><StackItem size="fill"><Text size="sm" color="secondary">{c.header}</Text></StackItem>{c.renderCell?.(r)}</HStack>
          ) : <HStack key={c.key} justify="end">{c.renderCell?.(r)}</HStack>))}
        </VStack></Card>
      ))}
    </VStack>
  );
}
