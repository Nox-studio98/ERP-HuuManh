// Thành phần dùng chung nhóm khách hàng.
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Layout, LayoutContent, LayoutHeader } from "@astryxdesign/core/Layout";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import viVN from "@astryxdesign/core/locales/vi-VN.generated.js";
import { ErpFrame } from "../../frame/ErpFrame";
import type { Kh } from "./data";

const fx = stylex.create({ noShrink: { flexShrink: 0 } });
export const COMPACT = "(max-width: 768px)";
export const useCompact = () => useMediaQuery(COMPACT);
export const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
export const vndShort = (n: number) => (n >= 1000000 ? `${(n / 1000000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr` : vnd(n));

export function Dep({ children }: { children: ReactNode }) {
  return <Text type="supporting" color="secondary">Dựa trên: {children}</Text>;
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "error" | "warning" }) {
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={0.5}>
        <Text type="supporting">{label}</Text>
        <Text type="large" weight="semibold" hasTabularNumbers color={tone === "error" ? "inherit" : "primary"}>{value}</Text>
        {sub ? <Text type="supporting" color="secondary">{sub}</Text> : null}
      </VStack>
    </Card>
  );
}
export function KpiRow({ children }: { children: ReactNode }) {
  return <Grid columns={{ minWidth: 150, max: 6 }} gap={3}>{children}</Grid>;
}

export function Page({ active = "/khach-hang", header, children, end, start, footer }: { active?: string; header: ReactNode; children: ReactNode; end?: ReactNode; start?: ReactNode; footer?: ReactNode }) {
  return (
    <InternationalizationProvider locale="vi-VN" messages={{ "vi-VN": viVN }}>
      <ErpFrame active={active}>
        <Layout height="fill" padding={0} start={start} end={end} footer={footer}
          header={<LayoutHeader hasDivider padding={4} paddingBlockEnd={0} label="Tiêu đề trang">{header}</LayoutHeader>}
          content={<LayoutContent padding={4} label="Nội dung">{children}</LayoutContent>} />
      </ErpFrame>
    </InternationalizationProvider>
  );
}

export function PageTitle({ title, dep, actions, back }: { title: string; dep: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <VStack gap={1} paddingBlock={1}>
      {back}
      <HStack gap={3} vAlign="center" wrap="wrap" justify="between">
        <VStack gap={0.5}>
          <Heading level={1}>{title}</Heading>
          <Dep>{dep}</Dep>
        </VStack>
        <HStack gap={2} wrap="wrap" vAlign="center">{actions}</HStack>
      </HStack>
    </VStack>
  );
}

export function TypeBadge({ type }: { type: Kh["type"] }) {
  return <Badge label={type === "b2b" ? "Sỉ" : "Lẻ"} variant={type === "b2b" ? "purple" : "teal"} />;
}
export function StatusBadge({ s }: { s: Kh["status"] }) {
  return <Badge label={s} variant={s === "Đang hoạt động" ? "success" : s === "Đã ẩn danh" ? "neutral" : "warning"} />;
}

export function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <HStack gap={3} vAlign="center">
      <VStack width={118} xstyle={fx.noShrink}><Text type="supporting" maxLines={1}>{label}</Text></VStack>
      <VStack gap={0} width="100%"><ProgressBar label={label} isLabelHidden value={value} max={max} /></VStack>
      <VStack width={64} xstyle={fx.noShrink}><Text type="supporting" hasTabularNumbers justify="end">{text}</Text></VStack>
    </HStack>
  );
}

export { Icon };
