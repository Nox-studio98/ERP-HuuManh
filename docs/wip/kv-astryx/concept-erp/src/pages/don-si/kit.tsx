// Bộ khung dùng chung cho các màn Bán sỉ (chỉ ghép component Astryx).
import { useState, type ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel, LayoutFooter, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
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
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Filter } from "lucide-react";
import { Table } from "@astryxdesign/core/Table";
import { TT_BIEN, TT_NHAN, type TT } from "./data";

export const useNhoGon = () => useMediaQuery("(max-width: 900px)");

export type Xem = "ok" | "tai" | "rong" | "loi" | "quyen";
export function useXem(dau: Xem = "ok"): [Xem, ReactNode] {
  const [x, setX] = useState<Xem>(dau);
  return [x, (
    <SegmentedControl label="Trạng thái xem thử" value={x} onChange={(v) => setX(v as Xem)} size="sm">
      <SegmentedControlItem value="ok" label="Có dữ liệu" />
      <SegmentedControlItem value="tai" label="Đang tải" />
      <SegmentedControlItem value="rong" label="Rỗng" />
      <SegmentedControlItem value="loi" label="Lỗi" />
      <SegmentedControlItem value="quyen" label="Không quyền" />
    </SegmentedControl>
  )];
}

export function Cong({ x, children, rongTitle = "Chưa có dữ liệu", rongMoTa, rongNut, quyen = "b2b.view" }: { x: Xem; children: ReactNode; rongTitle?: string; rongMoTa?: string; rongNut?: ReactNode; quyen?: string }) {
  if (x === "tai") return (
    <VStack gap={3} padding={4}>
      {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={44} index={i} />)}
    </VStack>
  );
  if (x === "rong") return <EmptyState title={rongTitle} description={rongMoTa} actions={rongNut} />;
  if (x === "loi") return (
    <VStack gap={3} padding={4}>
      <Banner status="error" title="Không tải được dữ liệu" description="Máy chủ không phản hồi (mã lỗi 503). Dữ liệu cũ vẫn an toàn, chưa mất gì." endContent={<Button label="Thử lại" variant="secondary" size="sm" />} />
    </VStack>
  );
  if (x === "quyen") return <EmptyState title="Bạn chưa có quyền xem màn này" description={`Cần quyền ${quyen}. Liên hệ chủ cửa hàng để được cấp.`} />;
  return <>{children}</>;
}

export function Trang({ active, title, base, actions, children, loc, locRong, phai, phaiRong, footer, xem, padding = 4 }: {
  active: string; title: string; base: string; actions?: ReactNode; children: ReactNode; loc?: ReactNode; locRong?: number; phai?: ReactNode; phaiRong?: number; footer?: ReactNode; xem?: ReactNode; padding?: 3 | 4 | 5 | 6;
}) {
  const nho = useNhoGon();
  const [mo, setMo] = useState(false);
  const dau = (
    <LayoutHeader hasDivider padding={nho ? 3 : padding}>
      <VStack gap={1}>
        <HStack gap={3} align="center" justify="between" wrap="wrap">
          <Heading level={2}>{title}</Heading>
          <HStack gap={2} align="center" wrap="wrap">
            {loc && nho ? <Button label="Bộ lọc" icon={<Filter size={16} />} onClick={() => setMo(true)} /> : null}
            {actions}
          </HStack>
        </HStack>
        <Text type="supporting" size="xsm">Dựa trên: {base}</Text>
        {xem ? <HStack>{xem}</HStack> : null}
      </VStack>
    </LayoutHeader>
  );
  return (
    <ErpFrame active={active}>
      <Layout
        header={dau}
        start={loc && !nho ? <LayoutPanel hasDivider width={locRong ?? 232} padding={4} label="Bộ lọc">{loc}</LayoutPanel> : undefined}
        end={phai && !nho ? <LayoutPanel hasDivider width={phaiRong ?? 340} padding={4} label="Thông tin kèm theo">{phai}</LayoutPanel> : undefined}
        content={<LayoutContent padding={nho ? 3 : padding}>{nho && phai ? <VStack gap={4}>{children}{phai}</VStack> : children}</LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider padding={nho ? 3 : padding}>{footer}</LayoutFooter> : undefined}
      />
      {loc && nho ? <BottomSheet isOpen={mo} onOpenChange={setMo} label="Bộ lọc" padding={4}>{loc}</BottomSheet> : null}
    </ErpFrame>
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
export function KpiRow({ children, min = 160 }: { children: ReactNode; min?: number }) {
  return <Grid columns={{ minWidth: min, repeat: "fit" }} gap={3}>{children}</Grid>;
}

export function Nhom({ tieuDe, children }: { tieuDe: string; children: ReactNode }) {
  return <VStack gap={2}><Heading level={6}>{tieuDe}</Heading>{children}</VStack>;
}
export function Loc({ label, ds, dau = [] }: { label: string; ds: [string, string][]; dau?: string[] }) {
  const [v, setV] = useState<string[]>(dau);
  return (
    <CheckboxList label={label} isLabelHidden value={v} onChange={setV}>
      {ds.map(([k, t]) => <CheckboxListItem key={k} value={k} label={t} />)}
    </CheckboxList>
  );
}

export const NhanTT = ({ tt }: { tt: TT }) => <Badge variant={TT_BIEN[tt]} label={TT_NHAN[tt]} />;
export const Tien = ({ v, bold, hint }: { v: string; bold?: boolean; hint?: string }) => (
  <Text hasTabularNumbers justify="end" display="block" weight={bold ? "semibold" : undefined} type={hint ? "supporting" : "body"}>{v}</Text>
);
export { StackItem };

// Bảng trên PC; trên điện thoại tự đổi thành thẻ (tiêu đề cột : giá trị).
export function BangDT({ data, columns, idKey, hasHover }: { data: any[]; columns: any[]; idKey: string; hasHover?: boolean }) {
  const nho = useNhoGon();
  if (!nho) return <Table data={data} columns={columns} idKey={idKey} density="compact" hasHover={hasHover} />;
  return (
    <VStack gap={2}>
      {data.map((r, i) => (
        <Card key={String(r[idKey]) + i} padding={3}>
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
