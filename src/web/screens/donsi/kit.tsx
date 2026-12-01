// Bộ khung dùng chung cho các màn Bán sỉ (Astryx). Khung ứng dụng (AppShell, thanh bên) do App.tsx lo.
import { useState, type ReactNode } from "react";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Table } from "@astryxdesign/core/Table";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Filter } from "lucide-react";
import { money } from "../../format";

export const useNarrow = () => useMediaQuery("(max-width: 900px)");
export const vnd = (n: number | null | undefined) => money(n);

/** Trạng thái đơn → nhãn + màu Badge */
export const ORDER_TT: Record<string, { label: string; variant: "neutral" | "info" | "success" | "warning" | "error" }> = {
  draft: { label: "Nháp", variant: "neutral" }, new: { label: "Mới", variant: "info" }, confirmed: { label: "Đã xác nhận", variant: "info" },
  preparing: { label: "Đang soạn", variant: "warning" }, shipping: { label: "Đang giao", variant: "warning" }, completed: { label: "Đã giao", variant: "success" },
  delivery_failed: { label: "Giao thất bại", variant: "error" }, cancelled: { label: "Đã huỷ", variant: "neutral" }, returned: { label: "Đã trả", variant: "neutral" },
};
export const StatusBadge = ({ status }: { status: string }) => {
  const t = ORDER_TT[status] ?? { label: status, variant: "neutral" as const };
  return <Badge variant={t.variant} label={t.label} />;
};

export const Tien = ({ v, bold }: { v: string; bold?: boolean }) => (
  <Text hasTabularNumbers justify="end" display="block" weight={bold ? "semibold" : undefined}>{v}</Text>
);

/** Dữ liệu tải qua API → khung xương / lỗi / rỗng / nội dung */
export function Gate({ loading, error, empty, emptyTitle = "Chưa có dữ liệu", emptyHint, emptyAction, onRetry, children }: {
  loading?: boolean; error?: boolean; empty?: boolean; emptyTitle?: string; emptyHint?: string; emptyAction?: ReactNode; onRetry?: () => void; children: ReactNode;
}) {
  if (loading) return <VStack gap={3} padding={2}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack>;
  if (error) return <Banner status="error" title="Không tải được dữ liệu" description="Máy chủ chưa trả lời. Dữ liệu cũ vẫn an toàn." endContent={onRetry ? <Button label="Thử lại" size="sm" onClick={onRetry} /> : undefined} />;
  if (empty) return <EmptyState title={emptyTitle} description={emptyHint} actions={emptyAction} />;
  return <>{children}</>;
}

/** Trang: tiêu đề + nút, cột lọc bên trái (PC) hoặc ngăn kéo (điện thoại), cột phải tuỳ chọn, chân trang cố định. */
export function Trang({ title, hint, actions, children, loc, locRong, phai, phaiRong, footer }: {
  title: string; hint?: string; actions?: ReactNode; children: ReactNode; loc?: ReactNode; locRong?: number; phai?: ReactNode; phaiRong?: number; footer?: ReactNode;
}) {
  const nho = useNarrow();
  const [mo, setMo] = useState(false);
  return (
    <>
      <Layout
        height="auto"
        header={
          <LayoutHeader hasDivider padding={nho ? 3 : 4}>
            <HStack gap={3} align="center" justify="between" wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={2}>{title}</Heading>
                {hint ? <Text type="supporting" size="xsm">{hint}</Text> : null}
              </VStack>
              <HStack gap={2} align="center" wrap="wrap">
                {loc && nho ? <Button label="Bộ lọc" icon={<Filter size={16} />} onClick={() => setMo(true)} /> : null}
                {actions}
              </HStack>
            </HStack>
          </LayoutHeader>
        }
        start={loc && !nho ? <LayoutPanel hasDivider width={locRong ?? 240} padding={4} label="Bộ lọc">{loc}</LayoutPanel> : undefined}
        end={phai && !nho ? <LayoutPanel hasDivider width={phaiRong ?? 340} padding={4} label="Thông tin kèm theo">{phai}</LayoutPanel> : undefined}
        content={<LayoutContent padding={nho ? 3 : 4}>{nho && phai ? <VStack gap={4}>{children}{phai}</VStack> : children}</LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider padding={nho ? 3 : 4}><VStack data-ds-foot="">{footer}</VStack></LayoutFooter> : undefined}
      />
      {loc && nho ? <BottomSheet isOpen={mo} onOpenChange={setMo} label="Bộ lọc" padding={4}>{loc}</BottomSheet> : null}
    </>
  );
}

export function Kpi({ nhan, gia, ghi }: { nhan: string; gia: string; ghi?: string }) {
  return (
    <Card padding={3}>
      <VStack gap={0.5}>
        <Text type="supporting" size="xsm">{nhan}</Text>
        <Heading level={3}>{gia}</Heading>
        {ghi ? <Text type="supporting" size="xsm">{ghi}</Text> : null}
      </VStack>
    </Card>
  );
}
export const KpiRow = ({ children, min = 150 }: { children: ReactNode; min?: number }) => <Grid columns={{ minWidth: min, repeat: "fit" }} gap={3}>{children}</Grid>;
export const Nhom = ({ tieuDe, children }: { tieuDe: string; children: ReactNode }) => <VStack gap={2}><Heading level={6}>{tieuDe}</Heading>{children}</VStack>;

/** Bảng trên PC; điện thoại tự đổi thành thẻ (tiêu đề cột : giá trị). */
export function BangDT({ data, columns, idKey, hasHover, onRowClick }: { data: any[]; columns: any[]; idKey: string; hasHover?: boolean; onRowClick?: (r: any) => void }) {
  const nho = useNarrow();
  if (!nho) return <Table data={data} columns={columns} idKey={idKey} density="compact" hasHover={hasHover} />;
  return (
    <VStack gap={2}>
      {data.map((r, i) => (
        <Card key={String(r[idKey]) + i} padding={3} onClick={onRowClick ? () => onRowClick(r) : undefined}>
          <VStack gap={1}>
            {columns.filter((c) => c.header).map((c, k) => (
              <HStack key={c.key} justify="between" align="center" gap={3}>
                <Text type={k === 0 ? "body" : "supporting"} size="xsm" weight={k === 0 ? "semibold" : undefined}>{c.header}</Text>
                {c.renderCell ? c.renderCell(r) : <Text size="sm" hasTabularNumbers weight={k === 0 ? "semibold" : undefined}>{String(r[c.key] ?? "")}</Text>}
              </HStack>
            ))}
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}
export { HStack, VStack };

/** Hộp thoại có đầu, thân cuộn và chân dính (nút chính luôn thấy). Điện thoại: toàn màn hình; PC: hộp thoại giữa màn. */
export function FormDialog({ title, subtitle, onClose, footer, width = 620, tall, children }: { title: string; subtitle?: string; onClose: () => void; footer: ReactNode; width?: number; tall?: boolean; children: ReactNode }) {
  const nho = useNarrow();
  const dong = (o: boolean) => { if (!o) onClose(); };
  if (nho) return (
    <Dialog isOpen onOpenChange={dong} variant="fullscreen" purpose="form" padding={0}>
      <VStack padding={3}><DialogHeader title={title} subtitle={subtitle} onOpenChange={dong} /></VStack>
      <StackItem size="fill">
        <Layout height="fill" padding={0} content={<LayoutContent padding={3} label={title}>{children}</LayoutContent>} footer={<LayoutFooter hasDivider label="Thao tác"><VStack padding={3}>{footer}</VStack></LayoutFooter>} />
      </StackItem>
    </Dialog>
  );
  if (!tall) return (
    <Dialog isOpen onOpenChange={dong} width={width} purpose="form">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={dong} />
      <VStack padding={4} gap={3}>{children}{footer}</VStack>
    </Dialog>
  );
  return (
    <Dialog isOpen onOpenChange={dong} width={width} purpose="form" maxHeight="90dvh" padding={0}>
      <VStack padding={4}><DialogHeader title={title} subtitle={subtitle} onOpenChange={dong} /></VStack>
      <VStack height="min(70dvh, 720px)">
        <Layout height="fill" padding={0} content={<LayoutContent padding={4} label={title}>{children}</LayoutContent>} footer={<LayoutFooter hasDivider label="Thao tác"><VStack padding={4}>{footer}</VStack></LayoutFooter>} />
      </VStack>
    </Dialog>
  );
}
