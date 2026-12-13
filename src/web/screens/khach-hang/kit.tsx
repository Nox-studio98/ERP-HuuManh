// Thành phần dùng chung của nhóm Khách hàng (Astryx): thẻ số, tiêu đề trang, hộp thoại/ngăn kéo, tải dữ liệu.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Section } from "@astryxdesign/core/Section";
import { Divider } from "@astryxdesign/core/Divider";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { SkeletonRows } from "../../components/skeleton";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { ApiError } from "../../api";
import { money } from "../../format";

export const COMPACT = "(max-width: 768px)";
export const useCompact = () => useMediaQuery(COMPACT);
export const vnd = (n: number | null | undefined) => money(n ?? 0);
export const ymd = (s?: string | null) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
export type Dir = "retail" | "b2b";

/** Tải dữ liệu theo khoá; trả loading / lỗi / tải lại. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>();
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | Error | undefined>();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then((d) => { if (live) { setData(d); setErr(undefined); } }).catch((e) => { if (live) setErr(e); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [...deps, n]); // eslint-disable-line
  return { data, loading, err, reload: () => setN((x) => x + 1), setData };
}

export function LoadingRows({ rows = 6, label = "Đang tải" }: { rows?: number; label?: string }) {
  return (
    <SkeletonRows rows={rows} height={44} label={label} />
  );
}

export function ErrorBanner({ err, onRetry, title = "Không tải được dữ liệu" }: { err: unknown; onRetry?: () => void; title?: string }) {
  const msg = err instanceof Error ? err.message : "Máy chủ không phản hồi";
  return <Banner status="error" title={title} description={msg} collapsible={false} endContent={onRetry ? <Button label="Tải lại" size="sm" onClick={onRetry} /> : undefined} />;
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "error" | "warning" | "success" }) {
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={0.5}>
        <Text type="supporting">{label}</Text>
        <Text type="large" weight="semibold" hasTabularNumbers >{value}</Text>
        {sub ? (tone ? <HStack><Badge label={sub} variant={tone} /></HStack> : <Text type="supporting" color="secondary">{sub}</Text>) : null}
      </VStack>
    </Card>
  );
}
export function KpiRow({ children }: { children: ReactNode }) {
  return <Grid columns={{ minWidth: 150, max: 6 }} gap={3}>{children}</Grid>;
}

export function PageTitle({ title, sub, actions, back }: { title: string; sub?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <VStack gap={1} paddingBlock={1}>
      {back}
      <HStack gap={3} vAlign="center" wrap="wrap" justify="between">
        <VStack gap={0.5}>
          <Heading level={1}>{title}</Heading>
          {sub ? <Text type="supporting" color="secondary">{sub}</Text> : null}
        </VStack>
        <HStack gap={2} wrap="wrap" vAlign="center">{actions}</HStack>
      </HStack>
    </VStack>
  );
}

export function TypeBadge({ type }: { type: Dir }) {
  return <Badge label={type === "b2b" ? "Sỉ" : "Lẻ"} variant={type === "b2b" ? "purple" : "teal"} />;
}
export function StatusBadge({ c }: { c: { active: boolean; anonymized?: boolean; merged?: boolean } }) {
  if (c.anonymized) return <Badge label="Đã ẩn danh" variant="neutral" />;
  if (c.merged) return <Badge label="Đã gộp" variant="neutral" />;
  return <Badge label={c.active ? "Đang hoạt động" : "Ngừng hoạt động"} variant={c.active ? "success" : "warning"} />;
}

export function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <HStack gap={3} vAlign="center">
      <VStack width={118} xstyle={fx.noShrink}><Text type="supporting" maxLines={1}>{label}</Text></VStack>
      <VStack gap={0} width="100%"><ProgressBar label={label} isLabelHidden value={value} max={Math.max(max, 1)} /></VStack>
      <VStack width={72} xstyle={fx.noShrink}><Text type="supporting" hasTabularNumbers justify="end">{text}</Text></VStack>
    </HStack>
  );
}

const fx = stylex.create({ noShrink: { flexShrink: 0 } });
// Khung Dialog là cột flex bị cắt (overflow hidden) ở maxHeight: thân phải tự cuộn, chân không co → nút luôn thấy dù form dài (nhiều chi nhánh).
const md = stylex.create({
  body: { flexGrow: 1, flexShrink: 1, minHeight: 0, overflowY: "auto" },
  foot: { flexShrink: 0 },
});
const qr = stylex.create({
  sticky: { position: "sticky", bottom: "calc(-1 * var(--container-padding-block-end, 0px))", backgroundColor: colorVars["--color-background-surface"], zIndex: 1 },
});

/** Hộp thoại ở máy tính, ngăn kéo đáy ở điện thoại. */
export function Modal({ isOpen, onOpenChange, title, subtitle, width = 560, footer, children }: { isOpen: boolean; onOpenChange: (o: boolean) => void; title: string; subtitle?: string; width?: number; footer?: ReactNode; children: ReactNode }) {
  const compact = useCompact();
  if (compact)
    return (
      <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange} label={title} height="tall" padding={4} purpose="form">
        <VStack gap={4}>
          <VStack gap={0.5}><Heading level={2}>{title}</Heading>{subtitle ? <Text type="supporting">{subtitle}</Text> : null}</VStack>
          {children}
          <VStack gap={0} paddingBlock={3} xstyle={qr.sticky}><HStack gap={2} justify="end" wrap="wrap">{footer}</HStack></VStack>
        </VStack>
      </BottomSheet>
    );
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} purpose="form" width={width} maxHeight="90dvh" padding={0}>
      <VStack gap={0} xstyle={md.foot}><VStack gap={0} padding={4} paddingBlockEnd={3}><DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} /></VStack><Divider /></VStack>
      <VStack gap={0} xstyle={md.body}><Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section></VStack>
      <VStack gap={0} xstyle={md.foot}><Section variant="transparent" padding={4} dividers={["top"]}><HStack gap={2} justify="end" wrap="wrap">{footer}</HStack></Section></VStack>
    </Dialog>
  );
}

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Có lỗi xảy ra");
export const errCode = (e: unknown) => (e instanceof ApiError ? e.code : "");
