// Thành phần dùng chung cho các màn nhóm Bán lẻ (chỉ ghép từ Astryx).
import type { ReactNode } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Grid } from "@astryxdesign/core/Grid";
import { money } from "../../format";

/** Hộp thoại chuẩn: tiêu đề, nội dung, hàng nút cuối. */
export function Dlg({ isOpen, setOpen, title, subtitle, width = 520, children, footer }: { isOpen: boolean; setOpen: (v: boolean) => void; title: string; subtitle?: string; width?: number; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} width={width} maxHeight="92dvh" purpose="form">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={setOpen} />
      <VStack gap={4} paddingBlockStart={4} paddingInline={4}>{children}</VStack>
      {footer ? <HStack gap={2} hAlign="end" paddingBlockStart={4} paddingInline={4} paddingBlockEnd={4} wrap="wrap">{footer}</HStack> : null}
    </Dialog>
  );
}

export const DENOMS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500] as const;
export type Denoms = Record<string, number>;
export const denomsTotal = (d: Denoms) => Object.entries(d).reduce((t, [k, n]) => t + Number(k) * (n || 0), 0);

/** Đếm tiền theo mệnh giá (N8): nhập số tờ, tự cộng. */
export function DenomCounter({ value, onChange }: { value: Denoms; onChange: (d: Denoms) => void }) {
  return (
    <VStack gap={3}>
      <Grid columns={{ minWidth: 150, max: 5 }} gap={3}>
        {DENOMS.map((d) => (
          <NumberInput key={d} label={money(d)} size="sm" min={0} max={100000} isIntegerOnly value={value[String(d)] ?? 0} onChange={(n) => onChange({ ...value, [String(d)]: Math.max(0, n || 0) })} />
        ))}
      </Grid>
      <HStack hAlign="between" vAlign="center">
        <Text type="label" color="secondary">Tổng đếm được</Text>
        <Text type="large" weight="semibold" hasTabularNumbers data-testid="denoms-total">{money(denomsTotal(value))}</Text>
      </HStack>
    </VStack>
  );
}
