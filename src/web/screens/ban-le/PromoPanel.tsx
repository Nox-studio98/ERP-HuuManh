// Khuyến mãi tại quầy: gợi ý "mua thêm … để được …" và hộp chọn tay khi giỏ đủ điều kiện nhiều khuyến mãi.
// Dữ liệu từ POST /promotions/preview; máy chủ kiểm lại lựa chọn khi thanh toán (không tin client).
import { useState } from "react";
import { Gift, Sparkles } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Text } from "@astryxdesign/core/Text";
import { money, NUM_LOCALE } from "../../format";
import { Dlg } from "./kit";

export type PromoHint = { promotionId: number; name: string; benefit: string; kind: "amount" | "product" | "combo"; missingAmount?: number; targets?: string[]; missing?: { name: string; qtyMilli: number }[] };
export type PromoEligible = { promotionId: number; name: string; amount: number; stackable: boolean; applied: boolean };

const qty = (milli: number) => (milli / 1000).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 3 });

export function hintText(h: PromoHint): string {
  const tail = `để được ${h.name} (${h.benefit})`;
  if (h.kind === "amount") return `Mua thêm ${money(h.missingAmount ?? 0)}${h.targets?.length ? ` ${h.targets.join(", ")}` : ""} ${tail}`;
  if (h.kind === "combo") return `Thêm ${(h.missing ?? []).map((m) => `${qty(m.qtyMilli)} ${m.name}`).join(", ")} để đủ combo ${h.name} (${h.benefit})`;
  return `Mua ${(h.targets ?? []).join(", ")} ${tail}`;
}

/** Hộp chọn khuyến mãi tay. Chọn "Tự động" = bỏ chọn tay, máy chủ lấy khuyến mãi tốt nhất. */
export function PromoPickDialog({ eligible, pickedId, onPick, onClose }: { eligible: PromoEligible[]; pickedId: number | null; onPick: (id: number | null) => void; onClose: () => void }) {
  const [sel, setSel] = useState(pickedId != null && eligible.some((e) => e.promotionId === pickedId) ? String(pickedId) : "auto");
  const best = eligible[0];
  return (
    <Dlg isOpen setOpen={(v) => { if (!v) onClose(); }} title="Chọn khuyến mãi" subtitle="Đơn đủ điều kiện nhiều khuyến mãi — mỗi đơn áp một khuyến mãi" width={520}
      footer={<><Button label="Đóng" onClick={onClose} /><Button label="Áp dụng" variant="primary" data-testid="promo-pick-apply" onClick={() => { onPick(sel === "auto" ? null : Number(sel)); onClose(); }} /></>}>
      <span data-testid="promo-pick">
        <RadioList label="Khuyến mãi áp dụng" isLabelHidden value={sel} onChange={setSel}>
          <RadioListItem value="auto" label="Tự động (tốt nhất)" description={best ? `Hiện là ${best.name}` : undefined} endContent={best ? <Text weight="medium" color="accent" hasTabularNumbers>-{money(best.amount)}</Text> : undefined} />
          {eligible.map((e) => (
            <RadioListItem key={e.promotionId} value={String(e.promotionId)} label={e.name}
              endContent={<Text weight="medium" color="accent" hasTabularNumbers>-{money(e.amount)}</Text>} />
          ))}
        </RadioList>
      </span>
    </Dlg>
  );
}

/** Khối trong giỏ: tối đa 2 gợi ý + nút chọn khuyến mãi khi có ≥ 2 khuyến mãi đủ điều kiện (hoặc đang chọn tay). */
export function PromoPanel({ eligible, hints, pickedId, onPick }: { eligible?: PromoEligible[]; hints?: PromoHint[]; pickedId: number | null; onPick: (id: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const el = eligible ?? [];
  const hs = (hints ?? []).slice(0, 2);
  const canPick = el.length > 1 || pickedId != null;
  if (!hs.length && !canPick) return null;
  return (
    <VStack gap={2} data-testid="pos-promo-panel">
      {hs.map((h) => (
        <HStack key={h.promotionId} gap={2} vAlign="start" data-testid="pos-promo-hint">
          <Icon icon={Sparkles} color="accent" />
          <Text type="supporting" color="secondary">{hintText(h)}</Text>
        </HStack>
      ))}
      {canPick ? (
        <HStack gap={2} vAlign="center" hAlign="between">
          <HStack gap={1} vAlign="center"><Icon icon={Gift} color="accent" /><Text type="supporting" color="secondary">{pickedId != null ? "Đang chọn khuyến mãi tay" : `${el.length} khuyến mãi đủ điều kiện`}</Text></HStack>
          <Button label={pickedId != null ? "Đổi" : "Chọn khuyến mãi"} size="sm" data-testid="pos-promo-pick" onClick={() => setOpen(true)} />
        </HStack>
      ) : null}
      {open ? <PromoPickDialog eligible={el} pickedId={pickedId} onPick={onPick} onClose={() => setOpen(false)} /> : null}
    </VStack>
  );
}
