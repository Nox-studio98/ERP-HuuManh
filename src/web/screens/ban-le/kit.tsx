// Thành phần dùng chung cho các màn nhóm Bán lẻ (chỉ ghép từ Astryx).
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Grid } from "@astryxdesign/core/Grid";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import { money, NUM_LOCALE } from "../../format";

/** true khi màn hình hẹp (điện thoại): hộp thoại dài chuyển sang toàn màn hình, chân dính. */
export function useNarrow(max = 640) {
  const q = `(max-width: ${max}px)`;
  const [n, setN] = useState(() => (typeof matchMedia === "function" ? matchMedia(q).matches : false));
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(q), f = () => setN(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return n;
}

/** Hộp thoại chuẩn: tiêu đề, nội dung, hàng nút cuối. Điện thoại: toàn màn hình, nội dung cuộn, chân (nút chính) dính đáy. */
export function Dlg({ isOpen, setOpen, title, subtitle, width = 520, children, footer }: { isOpen: boolean; setOpen: (v: boolean) => void; title: string; subtitle?: string; width?: number; children: ReactNode; footer?: ReactNode }) {
  const narrow = useNarrow();
  if (narrow) {
    return (
      <Dialog isOpen={isOpen} onOpenChange={setOpen} variant="fullscreen" purpose="form">
        <Layout
          header={<DialogHeader title={title} subtitle={subtitle} onOpenChange={setOpen} />}
          content={<LayoutContent padding={4}><VStack gap={4}>{children}</VStack></LayoutContent>}
          footer={footer ? <LayoutFooter hasDivider padding={3}><HStack gap={2} hAlign="end" width="100%" className="dlg-foot">{footer}</HStack></LayoutFooter> : undefined}
        />
      </Dialog>
    );
  }
  return (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} width={width} maxHeight="92dvh" purpose="form">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={setOpen} />
      <VStack gap={4} paddingBlockStart={4} paddingInline={4}>{children}</VStack>
      {footer ? <HStack gap={2} hAlign="end" paddingBlockStart={4} paddingInline={4} paddingBlockEnd={4} wrap="wrap">{footer}</HStack> : null}
    </Dialog>
  );
}

const nf = new Intl.NumberFormat(NUM_LOCALE);
/** Ô nhập tiền ₫ ghi nhận ngay khi gõ (khác NumberInput: chỉ chốt khi rời ô) — dùng cho quầy thu ngân. */
export function MoneyField({ label, value, onChange, isLabelHidden, size, description, placeholder = "0 ₫", width, isDisabled, onEnter, status }: { label: string; value: number; onChange: (n: number) => void; isLabelHidden?: boolean; size?: "sm" | "md" | "lg"; description?: string; placeholder?: string; width?: number | string; isDisabled?: boolean; onEnter?: () => void; status?: { type: "error" | "warning" | "success"; message?: string }}) {
  return (
    <TextInput label={label} isLabelHidden={isLabelHidden} size={size} description={description} placeholder={placeholder} width={width} isDisabled={isDisabled} onEnter={onEnter} status={status}
      inputMode="numeric" autoComplete="off" value={value > 0 ? nf.format(value) : ""} onChange={(v) => onChange(parseInt(v.replace(/\D/g, "").slice(0, 12) || "0", 10))} />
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
