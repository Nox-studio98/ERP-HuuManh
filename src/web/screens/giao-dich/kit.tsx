// Bộ khung dùng chung nhóm Giao dịch (Mua hàng + NCC): danh sách kiểu KiotViet — lọc trái, KPI, bảng, mở rộng dòng, cột chọn được.
// Port từ concept Astryx (ax-erp/src/pages/giao-dich/kit.tsx), nối API thật (usePagedList), khung ERP do App.tsx lo.
import { Children, cloneElement, Fragment, isValidElement, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Popover } from "@astryxdesign/core/Popover";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { SkeletonRows } from "../../components/skeleton";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { List } from "@astryxdesign/core/List";
import { Item } from "@astryxdesign/core/Item";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Heading } from "@astryxdesign/core/Text";
import { Table, pixel, proportional, useTableRowExpansion } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Selector } from "@astryxdesign/core/Selector";
import { Search, Columns3, Inbox, Filter, ChevronLeft, ChevronRight } from "lucide-react";
import { MetadataList } from "@astryxdesign/core/MetadataList";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { money, NUM_LOCALE } from "../../format";

export const useCompact = () => useMediaQuery("(max-width: 768px)");
export const vnd = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString(NUM_LOCALE) + "\u00a0₫");
export const kg = (milli: number | null | undefined) => (milli == null ? "—" : (milli / 1000).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 3 }));
export const dmy = (iso?: string | null) => {
  if (!iso) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T00:00:00+07:00") : new Date(iso);
  return d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
};

export function Note({ children }: { children: ReactNode }) {
  return <Text type="supporting" size="xsm" color="secondary">{children}</Text>;
}

type BadgeVariant = "success" | "warning" | "error" | "neutral" | "info";
const STATUS: Record<string, [string, BadgeVariant]> = {
  draft: ["Nháp", "neutral"], pending_approval: ["Chờ duyệt", "warning"], posted: ["Đã ghi sổ", "success"], cancelled: ["Đã huỷ", "error"], rejected: ["Từ chối", "error"],
  new: ["Mới", "info"], receipt_created: ["Đã lập phiếu nhập", "success"], service_created: ["Đã lập phiếu dịch vụ", "success"], ignored: ["Bỏ qua", "neutral"], duplicate: ["Trùng", "error"],
  paid: ["Đã thanh toán", "success"], owing: ["Còn nợ", "warning"], overdue: ["Quá hạn", "error"], active: ["Hoạt động", "success"], inactive: ["Ngừng", "neutral"],
};
export function StatusBadge({ s, label }: { s: string; label?: string }) {
  const [t, v] = STATUS[s] ?? [s, "neutral" as BadgeVariant];
  return <Badge variant={v} label={label ?? t} />;
}

export function Money({ n, bold, warn }: { n: number | null | undefined; bold?: boolean; warn?: boolean }) {
  if (n == null) return <Text color="secondary" justify="end">—</Text>;
  if (warn && n > 0) return <Badge variant="error" label={vnd(n)} />;
  return <Text hasTabularNumbers weight={bold ? "semibold" : "normal"} justify="end" xstyle={moneyStyle.nowrap}>{vnd(n)}</Text>;
}

const moneyStyle = stylex.create({ nowrap: { whiteSpace: "nowrap" } });
const tones = stylex.create({ red: { color: colorVars["--color-text-red"] }, green: { color: colorVars["--color-text-green"] } });
/** Chữ có màu theo dấu tiền: xanh = thu / tăng, đỏ = chi / giảm. */
export function Tone({ tone, children, bold, strike }: { tone?: "red" | "green"; children: ReactNode; bold?: boolean; strike?: boolean }) {
  return <Text weight={bold ? "semibold" : "normal"} hasTabularNumbers hasStrikethrough={strike} color={strike ? "secondary" : undefined} xstyle={tone && !strike ? tones[tone] : undefined}>{children}</Text>;
}
type KpiItem = { label: string; value: string; sub?: string; isActive?: boolean; onClick?: () => void; tone?: "red" | "green" };
export function Kpi({ label, value, sub, isActive, onClick, tone }: KpiItem) {
  const inner = (
    <VStack gap={1}>
      <Text type="supporting" size="xsm" color="secondary">{label}</Text>
      <Text type="large" weight="semibold" hasTabularNumbers xstyle={tone ? tones[tone] : undefined}>{value}</Text>
      {sub ? <Text type="supporting" size="xsm" color="secondary">{sub}</Text> : onClick ? <Text type="supporting" size="xsm" color="accent">Bấm để lọc</Text> : null}
    </VStack>
  );
  return <Card padding={3} variant={isActive ? "green" : "muted"} {...(onClick ? { onClick } : {})}>{inner}</Card>;
}
export function KpiRow({ items }: { items: KpiItem[] }) {
  return <Grid columns={{ minWidth: 150, repeat: "fit" }} gap={3}>{items.map((k) => <Kpi key={k.label} {...k} />)}</Grid>;
}

export function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return <VStack gap={2}><Text type="label" weight="semibold">{title}</Text>{children}</VStack>;
}
export function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <CheckboxInput label={label} value={on} onChange={onChange} size="sm" />;
}
export function KV({ k, v, bold }: { k: string; v: ReactNode; bold?: boolean }) {
  return <HStack vAlign="center" gap={2}><StackItem size="fill"><Text color="secondary" size="sm">{k}</Text></StackItem><Text weight={bold ? "semibold" : "normal"} hasTabularNumbers>{v}</Text></HStack>;
}

export function LoadingBody() {
  return <VStack padding={4}><SkeletonRows rows={6} height={36} /></VStack>;
}
export function ErrorBody({ onRetry }: { onRetry?: () => void }) {
  return <VStack gap={3} padding={4}><Banner status="error" title="Không tải được dữ liệu" description="Máy chủ không phản hồi hoặc mất kết nối. Dữ liệu cũ chưa bị thay đổi." endContent={onRetry ? <Button label="Thử lại" variant="secondary" size="sm" onClick={onRetry} /> : undefined} /></VStack>;
}

export type Col<T> = { key: string; header: string; width?: number; fill?: number; min?: number; align?: "start" | "end" | "center"; render: (r: T) => ReactNode; off?: boolean };

export type ListProps<T extends Record<string, unknown>> = {
  title: string; note?: string; actions?: ReactNode; tabs?: { value: string; label: string }[]; tab?: string; onTab?: (v: string) => void;
  kpis?: KpiItem[];
  /** Điện thoại: khối tóm tắt thay cho 2 KPI đầu; chân dính nhiều nút thay cho nút FAB; dòng chú thích dưới bảng. */
  mobileTop?: ReactNode; mobileFooter?: ReactNode; foot?: ReactNode;
  filters: ReactNode; searchPh: string; search: string; onSearch: (v: string) => void;
  cols: Col<T>[]; rows: T[]; idKey: keyof T & string; loading: boolean; error: boolean; onRetry: () => void; hasMore?: boolean; onMore?: () => void; loadingMore?: boolean;
  /** Phân trang đánh số (thay cho nút "Tải thêm"). */
  pager?: ReactNode;
  /** Cho phép chữ trong ô xuống dòng (mặc định cắt "…"), dùng khi cột tên dài như người bán. */
  wrapCells?: boolean;
  detail?: (r: T, reload: () => void) => ReactNode; card: (r: T) => { title: string; desc: string; end: ReactNode };
  empty: { title: string; description: string; action?: string; onAction?: () => void }; extraTop?: ReactNode; fabLabel?: string; onFab?: () => void; noperm?: boolean;
};

export function ListScreen<T extends Record<string, unknown>>(p: ListProps<T>) {
  const compact = useCompact();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set(p.cols.filter((c) => c.off).map((c) => c.key)));
  const [filterOpen, setFilterOpen] = useState(false);
  const expansion = useTableRowExpansion<T>({
    expandedKeys: open, getRowKey: (r) => String(r[p.idKey]), getRowLabel: (r) => String(r[p.idKey]),
    onToggle: (k) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; }),
    renderExpanded: (r) => p.detail?.(r, p.onRetry), hasRowClickExpansion: true, panelVariant: "muted",
  });
  const columns: TableColumn<T>[] = p.cols.filter((c) => !hidden.has(c.key)).map((c) => ({
    key: c.key, header: c.header, align: c.align, width: c.width ? pixel(c.width) : proportional(c.fill ?? 1, { minWidth: c.min ?? 130 }), renderCell: c.render,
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
    <LayoutHeader hasDivider label="Công cụ danh sách">
      <VStack gap={3} padding={compact ? 3 : 4}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">{p.note ? <Note>{p.note}</Note> : null}</StackItem>
          <HStack gap={2} wrap="wrap">{p.actions}</HStack>
        </HStack>
        {p.tabs ? <TabList value={p.tab ?? p.tabs[0].value} onChange={(v) => p.onTab?.(v)} size="sm">{p.tabs.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}</TabList> : null}
        {compact && p.mobileTop ? p.mobileTop : p.kpis && !p.loading && !p.error ? <KpiRow items={compact ? p.kpis.slice(0, 2) : p.kpis} /> : null}
        {p.extraTop}
        <HStack gap={2} vAlign="center">
          <StackItem size="fill"><TextInput label="Tìm kiếm" isLabelHidden startIcon={<Icon icon={Search} />} placeholder={p.searchPh} value={p.search} onChange={p.onSearch} hasClear /></StackItem>
          {compact ? <IconButton label="Bộ lọc" icon={<Icon icon={Filter} />} variant="secondary" onClick={() => setFilterOpen(true)} /> : colMenu}
        </HStack>
      </VStack>
    </LayoutHeader>
  );
  let body: ReactNode;
  if (p.noperm) body = <EmptyState icon={<Icon icon={Inbox} size="lg" />} title="Bạn chưa có quyền xem mục này" description="Liên hệ chủ cửa hàng để được cấp quyền." />;
  else if (p.loading) body = <LoadingBody />;
  else if (p.error) body = <ErrorBody onRetry={p.onRetry} />;
  else if (p.rows.length === 0) body = <EmptyState icon={<Icon icon={Inbox} size="lg" />} title={p.empty.title} description={p.empty.description} actions={p.empty.action ? <Button label={p.empty.action} variant="primary" onClick={p.onFab ?? p.empty.onAction} /> : undefined} />;
  else if (compact) {
    body = (
      <VStack gap={0}>
        <List hasDividers edge="bleed">
          {p.rows.map((r) => { const c = p.card(r); return (
            <Item key={String(r[p.idKey])} label={c.title} description={c.desc} endContent={c.end} labelLines={1} descriptionLines={2}
              onClick={p.detail ? () => setOpen((o) => { const n = new Set(o); const k = String(r[p.idKey]); if (n.has(k)) n.delete(k); else n.add(k); return n; }) : undefined} />
          ); })}
        </List>
        {p.detail && open.size ? <VStack gap={2} padding={3}>{p.rows.filter((r) => open.has(String(r[p.idKey]))).map((r) => <Card key={String(r[p.idKey])} padding={0} variant="muted">{p.detail!(r, p.onRetry)}</Card>)}</VStack> : null}
        {p.pager ? <HStack padding={3} justify="center">{p.pager}</HStack> : null}
        {p.hasMore && !p.pager ? <HStack padding={3} justify="center"><Button label="Tải thêm" variant="secondary" isLoading={p.loadingMore} onClick={p.onMore} /></HStack> : null}
        {p.foot ? <HStack padding={3} justify="center">{p.foot}</HStack> : null}
      </VStack>
    );
  } else {
    body = (
      <VStack gap={3}>
        <Table<T> data={p.rows} columns={columns} idKey={p.idKey} density="balanced" hasHover verticalAlign="middle" textOverflow={p.wrapCells ? "wrap" : "truncate"} plugins={p.detail ? { expansion } : {}} rowCount={p.rows.length} />
        {p.hasMore || p.foot || p.pager ? <HStack vAlign="center" gap={3}><StackItem size="fill">{p.foot}</StackItem>{p.pager ?? null}{p.hasMore && !p.pager ? <Button label="Tải thêm" variant="secondary" isLoading={p.loadingMore} onClick={p.onMore} /> : null}</HStack> : null}
      </VStack>
    );
  }
  return (
    <>
      <Layout height="fill" padding={0}
        start={compact ? undefined : <LayoutPanel hasDivider width={232} label="Bộ lọc"><VStack gap={5} padding={1}><Heading level={3}>Bộ lọc</Heading>{p.filters}</VStack></LayoutPanel>}
        content={<Layout height="fill" padding={0} header={header}
          content={<LayoutContent padding={compact ? 0 : 3} label={p.title}>{body}</LayoutContent>}
          footer={compact && p.mobileFooter ? <LayoutFooter hasDivider label="Thao tác">{p.mobileFooter}</LayoutFooter> : compact && p.fabLabel ? <HStack padding={3} justify="end"><Button label={p.fabLabel} variant="primary" size="lg" onClick={p.onFab} /></HStack> : undefined} />} />
      <BottomSheet isOpen={compact && filterOpen} onOpenChange={setFilterOpen} label="Bộ lọc" height="tall">
        <VStack gap={5} padding={4}>{p.filters}<Button label="Áp dụng" variant="primary" onClick={() => setFilterOpen(false)} /></VStack>
      </BottomSheet>
    </>
  );
}

/** Bảng gọn cho các view phụ (không lọc trái): máy tính = Table của Astryx, điện thoại = danh sách dòng. */
export function RowTable<T extends Record<string, unknown>>({ cols, rows, idKey, card, empty }: { cols: Col<T>[]; rows: T[]; idKey: keyof T & string; card: (r: T) => { title: string; desc: string; end: ReactNode }; empty: { title: string; description: string; action?: ReactNode } }) {
  const compact = useCompact();
  if (!rows.length) return <EmptyState icon={<Icon icon={Inbox} size="lg" />} title={empty.title} description={empty.description} actions={empty.action} />;
  if (compact) return (
    <List hasDividers edge="bleed">
      {rows.map((r) => { const c = card(r); return <Item key={String(r[idKey])} label={c.title} description={c.desc} endContent={c.end} labelLines={1} descriptionLines={2} />; })}
    </List>
  );
  const columns: TableColumn<T>[] = cols.filter((c) => !c.off).map((c) => ({ key: c.key, header: c.header, align: c.align, width: c.width ? pixel(c.width) : proportional(c.fill ?? 1, { minWidth: c.min ?? 130 }), renderCell: c.render }));
  return <Table<T> data={rows} columns={columns} idKey={idKey} density="balanced" hasHover verticalAlign="middle" textOverflow="truncate" rowCount={rows.length} />;
}

/** Phân trang đánh số: "Trang x / y" + nút trước / sau (máy chủ phân trang theo con trỏ, nên chỉ đi tuần tự). */
export function Pager({ page, pages, busy, onPrev, onNext }: { page: number; pages: number; busy?: boolean; onPrev: () => void; onNext: () => void }) {
  return (
    <HStack gap={2} vAlign="center">
      <Text size="sm" color="secondary" hasTabularNumbers>Trang {page} / {Math.max(pages, 1)}</Text>
      <IconButton label="Trang trước" icon={<Icon icon={ChevronLeft} />} variant="secondary" size="sm" isDisabled={busy || page <= 1} onClick={onPrev} />
      <IconButton label="Trang sau" icon={<Icon icon={ChevronRight} />} variant="secondary" size="sm" isDisabled={busy || page >= pages} onClick={onNext} />
    </HStack>
  );
}

/** Trang đơn giản (không có lọc trái): tiêu đề phụ + nội dung cuộn. */
export function PageShell({ note, actions, children }: { note?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Layout height="fill" padding={0}
      header={<LayoutHeader hasDivider label="Công cụ trang"><HStack gap={3} padding={4} vAlign="center" wrap="wrap"><StackItem size="fill">{note ? <Note>{note}</Note> : null}</StackItem><HStack gap={2} wrap="wrap">{actions}</HStack></HStack></LayoutHeader>}
      content={<LayoutContent padding={4} label="Nội dung">{children}</LayoutContent>} />
  );
}

export { money };

/** Ô chọn một giá trị, "" = chưa chọn (Selector của Astryx cần hasClear khi giá trị có thể rỗng). */
export function Pick({ value, onChange, options, ...rest }: { label: string; value: string | null; onChange: (v: string) => void; options: { value: string; label: string; description?: string }[] } & Record<string, unknown>) {
  const S = Selector as any;
  return <S {...rest} options={options} value={value || null} hasClear onChange={(v: string | null) => onChange(v ?? "")} />;
}

/** Danh sách thông tin: 3 cột ở máy tính, 1 cột ở điện thoại. */
export function Meta({ children }: { children: ReactNode }) {
  const compact = useCompact();
  return <MetadataList columns={compact ? 1 : 3} label={{ position: "top" }}>{children}</MetadataList>;
}

/** Hộp thoại biểu mẫu dùng chung của nhóm Giao dịch & NCC.
 *  Máy tính (> 768px): hộp thoại rộng `width`, nút cuối nội dung, căn phải.
 *  Điện thoại (≤ 768px): toàn màn hình (quy tắc `dialog.astryx-dialog[data-variant="fullscreen"]` trong app.css),
 *  vùng nội dung cuộn riêng, CHÂN DÍNH chứa các nút (nút chính luôn thấy), như phiếu nhập / nhận hàng theo PO.
 *  `actions`: các nút (Đóng trước, nút chính sau), truyền dưới dạng fragment. */
export function FormDialog({ title, subtitle, width, onClose, actions, children, purpose = "form", fullscreen }: { title: ReactNode; subtitle?: string; width: number; onClose: () => void; actions: ReactNode; children: ReactNode; purpose?: "form" | "info"; fullscreen?: boolean }) {
  const compact = useCompact() || !!fullscreen; // fullscreen: toàn màn hình + chân dính cả ở máy tính (màn có bảng rộng)
  const close = (o: boolean) => { if (!o) onClose(); };
  if (!compact) return (
    <Dialog isOpen onOpenChange={close} width={width} purpose={purpose}>
      <DialogHeader title={title as string} subtitle={subtitle} onOpenChange={close} />
      <VStack gap={3} padding={4}>{children}<HStack gap={2} justify="end">{actions}</HStack></VStack>
    </Dialog>
  );
  const flat = isValidElement(actions) && actions.type === Fragment ? (actions as ReactElement<{ children?: ReactNode }>).props.children : actions;
  const buttons = Children.toArray(flat).filter(isValidElement) as ReactElement<{ width?: string }>[];
  return (
    <Dialog isOpen onOpenChange={close} variant="fullscreen" purpose={purpose} padding={0}>
      <VStack padding={3}><DialogHeader title={title as string} subtitle={subtitle} onOpenChange={close} /></VStack>
      <StackItem size="fill">
        <Layout height="fill" padding={0}
          content={<LayoutContent padding={3} label="Nội dung biểu mẫu"><VStack gap={3}>{children}</VStack></LayoutContent>}
          footer={<LayoutFooter hasDivider label="Thao tác"><HStack gap={2} padding={3}>{buttons.map((b, i) => <StackItem key={b.key ?? i} size="fill">{cloneElement(b, { width: "100%" })}</StackItem>)}</HStack></LayoutFooter>} />
      </StackItem>
    </Dialog>
  );
}
