// Thành phần dùng chung cho nhóm Hàng hoá, Giá, Kho (chỉ ghép từ component Astryx).
import { useState } from "react";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Section } from "@astryxdesign/core/Section";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Divider } from "@astryxdesign/core/Divider";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { unitLabel, NUM_LOCALE } from "../../format";

export const useNarrow = () => useMediaQuery("(max-width: 767px)");

export const vnd = (n: number | null | undefined) => (n == null ? "—" : `${new Intl.NumberFormat(NUM_LOCALE).format(Math.round(n))} ₫`);
export const nf = (n: number | null | undefined, d = 3) => (n == null ? "—" : new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: d }).format(n));
export const qty = (milli: number | null | undefined, unit?: string) => (milli == null ? "—" : `${nf(milli / 1000)}${unit ? " " + unitLabel(unit) : ""}`);
export const pctBp = (bp: number | null | undefined) => (bp == null ? "—" : `${(bp / 100).toFixed(1)}%`);

export function Dot({ variant, label }: { variant: "success" | "warning" | "error" | "accent" | "neutral"; label: string }) {
  return <HStack gap={1.5} vAlign="center"><StatusDot variant={variant} label={label} /><Text size="sm">{label}</Text></HStack>;
}

const tones = stylex.create({
  red: { color: colorVars["--color-text-red"] },
  orange: { color: colorVars["--color-text-orange"] },
  green: { color: colorVars["--color-text-green"] },
});
/** Chữ số có màu theo mức độ (đỏ = nguy hiểm, cam = cảnh báo, xanh = tốt). */
export function Num({ children, tone, bold }: { children: ReactNode; tone?: "red" | "orange" | "green"; bold?: boolean }) {
  return <Text weight={tone || bold ? "semibold" : "normal"} xstyle={tone ? tones[tone] : undefined}>{children}</Text>;
}

/** Nhãn "còn bán được": ≤ 0 hết hạn, ≤ 3 đỏ, ≤ 7 cam, còn lại xanh. */
export function dayBadge(days: number | null | undefined) {
  if (days == null) return <Text type="supporting">—</Text>;
  if (days <= 0) return <Dot variant="error" label="Hết hạn" />;
  const label = `${nf(days, 1)} ngày`;
  return <Dot variant={days <= 3 ? "error" : days <= 7 ? "warning" : "success"} label={label} />;
}

export function Stat({ label, value, hint, tone = "neutral", isActive, onClick, w = 168 }: {
  w?: number; label: string; value: string; hint?: string; tone?: "neutral" | "error" | "warning" | "success"; isActive?: boolean; onClick?: () => void;
}) {
  const narrow = useNarrow();
  return (
    <ClickableCard label={`${label}: ${value}`} onClick={onClick} padding={3} variant={isActive ? "green" : "default"} width={narrow ? "100%" : w}>
      <VStack gap={0.5}>
        <HStack gap={1.5} vAlign="center">{tone !== "neutral" ? <StatusDot variant={tone} label={label} /> : null}<Text type="supporting">{label}</Text></HStack>
        <Heading level={3}>{value}</Heading>
        {hint ? <Text type="supporting" size="xsm">{hint}</Text> : null}
      </VStack>
    </ClickableCard>
  );
}
/** Hàng thẻ số liệu: máy tính xếp ngang, điện thoại chia 2 cột. */
export function StatRow({ children }: { children: ReactNode }) {
  const narrow = useNarrow();
  return narrow ? <Grid columns={2} gap={2}>{children}</Grid> : <HStack gap={3} wrap="wrap">{children}</HStack>;
}

const st = stylex.create({
  bar: { position: "sticky", insetBlockEnd: 0, zIndex: 5, backgroundColor: colorVars["--color-background-surface"] },
  body: { flexGrow: 1, flexShrink: 1, minHeight: 0, overflowY: "auto" },
  foot: { flexShrink: 0 },
});

/** Hộp thoại có đầu, thân cuộn, chân nút. */
export function Modal({ title, subtitle, width = 640, footer, footerStart, children, onClose }: { title: string; subtitle?: string; width?: number; footer: ReactNode; footerStart?: ReactNode; children: ReactNode; onClose: () => void }) {
  const narrow = useNarrow(); // điện thoại: toàn màn hình, chân nút dính đáy
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} purpose="form" width={width} maxHeight="94dvh" variant={narrow ? "fullscreen" : "standard"}>
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={0} xstyle={st.body}><Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section></VStack>
      <VStack gap={0} xstyle={st.foot}><Divider /><Section variant="transparent" padding={3}><HStack gap={2} hAlign={footerStart ? "between" : "end"} vAlign="center" wrap="wrap">{footerStart}<HStack gap={2} wrap="wrap">{footer}</HStack></HStack></Section></VStack>
    </Dialog>
  );
}

/** Thanh hành động dính đáy màn hình (chọn nhiều trên điện thoại). */
export function StickyBar({ children, label }: { children: ReactNode; label: string }) {
  return (
    <VStack gap={0} xstyle={st.bar} role="region" aria-label={label}>
      <Divider /><Section variant="transparent" padding={3}><VStack gap={2}>{children}</VStack></Section>
    </VStack>
  );
}

/** Khung trượt phải cho form thêm/sửa. */
export function SideSheet({ title, subtitle, width = 760, footer, children, onClose }: { title: string; subtitle?: string; width?: number; footer: ReactNode; children: ReactNode; onClose: () => void }) {
  return (
    <Drawer isOpen onOpenChange={(o) => !o && onClose()} label={title} width={width} purpose="form" padding={0} experimental={{ isFullWidthOnMobile: true }}>
      <VStack gap={0} height="100%">
        <Section variant="transparent" padding={4} xstyle={st.foot}><DrawerHeader title={title} subtitle={subtitle} onOpenChange={(o) => !o && onClose()} /></Section>
        <VStack gap={0} xstyle={st.body}><Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section></VStack>
        <VStack gap={0} xstyle={st.foot}><Divider /><Section variant="transparent" padding={3}><HStack gap={2} hAlign="end" wrap="wrap">{footer}</HStack></Section></VStack>
      </VStack>
    </Drawer>
  );
}

/** Giữ trạng thái đóng/mở của một hộp thoại con. */
export function useOpen(initial = false) {
  const [o, setO] = useState(initial);
  return { open: o, show: () => setO(true), hide: () => setO(false) };
}

export type Product = {
  id: number; sku: string; name: string; barcode?: string | null; groupId?: number | null; baseUnit: string; sellByWeight?: boolean; origin?: string | null;
  shelfLifeDays?: number | null; minStockMilli?: number; active?: boolean; kind?: "goods" | "service"; description?: string | null; defaultLocationId?: number | null;
  vatRateBp?: number | null; version: number; units?: { unit: string; factorMilli: number; barcode?: string | null }[]; availableMilli?: number;
  price?: number | null; avgCost?: number | null; daysCover?: number | null; nearestExpiryDays?: number | null; sellableDays?: number | null; expiryRisk?: boolean;
  imageUrl?: string | null; createdAt?: string | null;
};
export type Group = { id: number; name: string; parentId: number | null; productCount: number; childCount: number; totalCount: number; targetMarginBp?: number; sortOrder?: number };
