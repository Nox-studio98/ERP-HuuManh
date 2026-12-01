// Thành phần dùng ở trang tải trễ (giỏ, thanh toán, theo dõi, tài khoản…): tách khỏi kit.tsx để trang chủ không tải.
import { useState, type ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Plus, Minus, Check, Copy, TriangleAlert, Info, CircleCheck } from "lucide-react";
import { num, unitName } from "./lib/format";
import { stepInUnit, type CartItem } from "./lib/store";
import { s } from "./styles";

export function Notice({ kind = "info", title, children }: { kind?: "info" | "warn" | "err" | "ok"; title?: ReactNode; children?: ReactNode }) {
  const v = ({ info: "blue", warn: "yellow", err: "red", ok: "green" } as const)[kind];
  const ic = ({ info: Info, warn: TriangleAlert, err: TriangleAlert, ok: CircleCheck } as const)[kind];
  return (
    <Card variant={v} padding={4} role={kind === "err" ? "alert" : "status"}>
      <HStack gap={3} vAlign="start">
        <Icon icon={ic} />
        <VStack gap={0.5}>
          {title && <Text weight="semibold">{title}</Text>}
          {children && <Text>{children}</Text>}
        </VStack>
      </HStack>
    </Card>
  );
}

export function Stepper({ item, onChange, allowRemove, size = "md" }: { allowRemove?: boolean; size?: "sm" | "md"; item: Pick<CartItem, "name" | "unit" | "qtyMilli" | "factorMilli" | "stepMilli">; onChange: (qtyMilli: number) => void }) {
  const step = stepInUnit(item);
  const u = unitName(item.unit);
  return (
    <HStack gap={1} vAlign="center" role="group" aria-label={`Số lượng ${item.name}`}>
      <Button label={allowRemove && item.qtyMilli - step <= 0 ? `Bỏ ${item.name} khỏi giỏ` : `Giảm ${num(step / 1000)} ${u}`} variant="secondary" size={size} isIconOnly icon={<Icon icon={Minus} />} onClick={() => onChange(item.qtyMilli - step)} />
      <Text weight="semibold" hasTabularNumbers justify="center" xstyle={s.qty}>{num(item.qtyMilli / 1000)} {u}</Text>
      <Button label={`Tăng ${num(step / 1000)} ${u}`} variant="secondary" size={size} isIconOnly icon={<Icon icon={Plus} />} onClick={() => onChange(item.qtyMilli + step)} />
    </HStack>
  );
}

export function CopyButton({ text, what, label }: { text: string; what: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      label={`Sao chép ${what}`}
      variant="secondary"
      size="sm"
      icon={<Icon icon={done ? Check : Copy} />}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); } catch {
          const t = document.createElement("textarea");
          t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
          document.body.appendChild(t); t.select();
          try { document.execCommand("copy"); } catch { /* bỏ qua */ }
          t.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }}
    >{done ? "Đã chép" : label ?? "Chép"}</Button>
  );
}
