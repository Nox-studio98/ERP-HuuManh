// M4: giảm giá dòng theo ₫ hoặc %, kèm lý do (N2). Quy ra ₫ làm tròn xuống ở client; máy chủ chỉ lưu ₫ + lý do.
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Banner } from "@astryxdesign/core/Banner";
import { money } from "../../format";
import { MoneyBox } from "../../components/money-box";
import { Dlg } from "./kit";

export function DiscountDialog({ name, gross, discount, reason, isOpen, setOpen, onApply }: { name: string; gross: number; discount: number; reason?: string; isOpen: boolean; setOpen: (v: boolean) => void; onApply: (discount: number, reason: string) => void }) {
  const [mode, setMode] = useState<"vnd" | "pct">("pct"), [val, setVal] = useState(0), [why, setWhy] = useState("");
  useEffect(() => { if (isOpen) { setMode("pct"); setVal(0); setWhy(reason ?? ""); } }, [isOpen]); // eslint-disable-line
  const amount = mode === "pct" ? Math.floor((gross * Math.min(100, Math.max(0, val))) / 100) : Math.min(gross, Math.max(0, val));
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Giảm giá dòng" subtitle={`${name} · tiền hàng ${money(gross)}`} width={460}
      footer={<><Button label="Bỏ giảm giá" onClick={() => { onApply(0, ""); setOpen(false); }} isDisabled={discount === 0} /><Button label={`Áp dụng −${money(amount)}`} variant="primary" isDisabled={amount <= 0} onClick={() => { onApply(amount, why.trim()); setOpen(false); }} /></>}>
      <SegmentedControl label="Kiểu giảm" size="sm" value={mode} onChange={(v) => { setMode(v as "vnd" | "pct"); setVal(0); }}>
        <SegmentedControlItem value="pct" label="Theo %" />
        <SegmentedControlItem value="vnd" label="Theo ₫" />
      </SegmentedControl>
      {mode === "pct"
        ? <NumberInput label="Phần trăm giảm" min={0} max={100} isIntegerOnly value={val} onChange={(n) => setVal(n || 0)} units="%" />
        : <MoneyBox label="Số tiền giảm (₫)" min={0} max={gross} value={val} onChange={setVal} />}
      <HStack hAlign="between"><Text color="secondary">Quy ra</Text><Text weight="semibold" hasTabularNumbers>−{money(amount)}</Text></HStack>
      <VStack gap={2}>
        <TextInput label="Lý do (lưu cùng hoá đơn)" value={why} onChange={setWhy} placeholder="Khách quen, hàng dập…" />
        <HStack gap={2} wrap="wrap">{["Khách quen", "Hàng sắp hết hạn", "Hàng dập", "Mua nhiều"].map((r) => <Button key={r} label={r} size="sm" onClick={() => setWhy(r)} />)}</HStack>
      </VStack>
      {amount >= gross * 0.1 && amount > 0 ? <Banner status="info" title="Giảm từ 10% có thể cần quản lý duyệt khi thanh toán (nhập PIN tại quầy)." /> : null}
    </Dlg>
  );
}
