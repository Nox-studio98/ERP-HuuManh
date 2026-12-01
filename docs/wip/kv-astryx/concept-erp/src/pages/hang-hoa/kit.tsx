// Thành phần dùng chung cho nhóm Hàng hoá & kho (chỉ ghép từ component Astryx).
import type { ReactNode } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Section } from "@astryxdesign/core/Section";
import { Card } from "@astryxdesign/core/Card";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { ErpFrame } from "../../frame/ErpFrame";

export const useNarrow = () => useMediaQuery("(max-width: 767px)");

/** Dòng "Dựa trên: … · MỚI/SỬA: …" đầu mỗi màn. */
export function Note({ base, change, kind = "SỬA" }: { base: string; change: string; kind?: "MỚI" | "SỬA" }) {
  return <Text type="supporting">{`Dựa trên: ${base} · ${kind}: ${change}`}</Text>;
}

export function Top({ title, subtitle, note, actions }: { title: string; subtitle?: string; note: ReactNode; actions?: ReactNode }) {
  return (
    <VStack gap={1}>
      {note}
      <HStack gap={3} vAlign="center" wrap="wrap" hAlign="between">
        <VStack gap={0.5}>
          <Heading level={1}>{title}</Heading>
          {subtitle ? <Text type="supporting">{subtitle}</Text> : null}
        </VStack>
        {actions ? <HStack gap={2} wrap="wrap" vAlign="center">{actions}</HStack> : null}
      </HStack>
    </VStack>
  );
}

export function Dot({ variant, label }: { variant: "success" | "warning" | "error" | "accent" | "neutral"; label: string }) {
  return <HStack gap={1.5} vAlign="center"><StatusDot variant={variant} label={label} /><Text size="sm">{label}</Text></HStack>;
}

export function Stat({ label, value, hint, tone = "neutral", isActive, onClick }: {
  label: string; value: string; hint?: string; tone?: "neutral" | "error" | "warning" | "success"; isActive?: boolean; onClick?: () => void;
}) {
  return (
    <ClickableCard label={`${label}: ${value}`} onClick={onClick} padding={3} variant={isActive ? "green" : "default"} width={168}>
      <VStack gap={0.5}>
        <HStack gap={1.5} vAlign="center">{tone !== "neutral" ? <StatusDot variant={tone} label={label} /> : null}<Text type="supporting">{label}</Text></HStack>
        <Heading level={3}>{value}</Heading>
        {hint ? <Text type="supporting" size="xsm">{hint}</Text> : null}
      </VStack>
    </ClickableCard>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <HStack gap={3} wrap="wrap">{children}</HStack>;
}

export function Page({ active, children, padding = 4 }: { active: string; children: ReactNode; padding?: 0 | 4 | 6 }) {
  return <ErpFrame active={active} padding={padding}><VStack gap={4}>{children}</VStack></ErpFrame>;
}

export function Panel({ title, children, end }: { title?: string; children: ReactNode; end?: ReactNode }) {
  return (
    <Card padding={4}>
      <VStack gap={3}>
        {title ? <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap"><Heading level={3}>{title}</Heading>{end}</HStack> : null}
        {children}
      </VStack>
    </Card>
  );
}

export function dayBadge(days: number | null) {
  if (days === null) return <Text type="supporting">—</Text>;
  if (days <= 0) return <Dot variant="error" label="Hết hạn" />;
  if (days <= 3) return <Dot variant="error" label={`${days} ngày`} />;
  if (days <= 7) return <Dot variant="warning" label={`${days} ngày`} />;
  return <Dot variant="success" label={`${days} ngày`} />;
}

import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Divider } from "@astryxdesign/core/Divider";

const tones = stylex.create({
  red: { color: colorVars['--color-text-red'] },
  orange: { color: colorVars['--color-text-orange'] },
  green: { color: colorVars['--color-text-green'] },
});
/** Chữ số có màu theo mức độ (đỏ = nguy hiểm, cam = cảnh báo, xanh = tốt). */
export function Num({ children, tone, size, bold }: { children: ReactNode; tone?: "red" | "orange" | "green"; size?: "xsm" | "sm"; bold?: boolean }) {
  return <Text size={size} weight={tone || bold ? "semibold" : "normal"} xstyle={tone ? tones[tone] : undefined}>{children}</Text>;
}

const st = stylex.create({
  body: { flexGrow: 1, flexShrink: 1, minHeight: 0, overflowY: "auto" },
  foot: { flexShrink: 0 },
});

/** Hộp thoại có đầu, thân cuộn, chân nút. Mở sẵn để chụp; đóng được. */
export function Modal({ title, subtitle, width = 640, footer, children }: { title: string; subtitle?: string; width?: number; footer: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog isOpen={open} onOpenChange={setOpen} purpose="form" width={width} maxHeight="94dvh">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={setOpen} />
      <VStack gap={0} xstyle={st.body}><Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section></VStack>
      <VStack gap={0} xstyle={st.foot}><Divider /><Section variant="transparent" padding={3}><HStack gap={2} hAlign="end" wrap="wrap">{footer}</HStack></Section></VStack>
    </Dialog>
  );
}

/** Khung trượt phải (Sheet) cho form thêm/sửa. */
export function SideSheet({ title, subtitle, width = 760, footer, children }: { title: string; subtitle?: string; width?: number; footer: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <Drawer isOpen={open} onOpenChange={setOpen} label={title} width={width} purpose="form" padding={0} experimental={{ isFullWidthOnMobile: true }}>
      <VStack gap={0} height="100%">
        <Section variant="transparent" padding={4} xstyle={st.foot}><DrawerHeader title={title} subtitle={subtitle} onOpenChange={setOpen} /></Section>
        <VStack gap={0} xstyle={st.body}><Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section></VStack>
        <VStack gap={0} xstyle={st.foot}><Divider /><Section variant="transparent" padding={3}><HStack gap={2} hAlign="end" wrap="wrap">{footer}</HStack></Section></VStack>
      </VStack>
    </Drawer>
  );
}
