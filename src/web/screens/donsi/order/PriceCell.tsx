import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Popover } from "@astryxdesign/core/Popover";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Text } from "@astryxdesign/core/Text";
import { unitLabel, NUM_LOCALE } from "../../../format";
import { gridPrice, sugLabel, type GridLine } from "../../b2b/OrderLines";
import { MoneyBox } from "../../../components/money-box";

const n3 = (n: number) => new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 0 }).format(Math.round(n));

/** Nguồn giá của dòng: "Nhập tay" khi giá khác bảng giá sỉ / giá gợi ý. */
export function priceSourceOf(l: GridLine): { label: string; typed: boolean } {
  const ref = l.source === "suggested" ? l.sug?.suggested : l.listPrice;
  const typed = l.unitPrice > 0 && l.unitPrice !== ref;
  return { typed, label: typed ? "Nhập tay" : l.source === "price_list" ? "Bảng giá sỉ" : l.source === "suggested" ? sugLabel(l.sug) : "Chưa có giá" };
}


type Props = {
  line: GridLine;
  /** Giá bán lần trước cho khách (đơn vị chính). */
  lastPrice?: number | null;
  /** Quyền sales.price_edit: sửa giá tay. Không có → chỉ xem giá + nguồn giá. */
  canEdit: boolean;
  /** prices.view_cost: hiện giá nhập + % lãi trong khung gợi ý. */
  canCost: boolean;
  /** unitPrice mới của dòng (0 = theo bảng giá sỉ). */
  onPrice: (unitPrice: number) => void;
  /** Điện thoại: khung gợi ý mở dạng bảng dưới. */
  nho?: boolean;
};

/**
 * Ô đơn giá đơn sỉ (bảng máy tính, thẻ điện thoại, bảng nhập theo khách): giá + nguồn giá (Bảng giá sỉ / Gợi ý từ giá nhập / Nhập tay).
 * Người có quyền sửa giá bấm vào giá → khung: "Dùng giá …" (bảng giá sỉ, gợi ý từ giá nhập, lần trước) và "Nhập giá khác".
 * Giá dưới giá vốn / biên lãi tối thiểu: máy chủ chặn nếu người lưu không có quyền duyệt đơn sỉ.
 */
export default function PriceCell({ line: l, lastPrice, canEdit, canCost, onPrice, nho }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const eff = gridPrice(l);
  const src = priceSourceOf(l);
  const unit = unitLabel(l.product.baseUnit);
  const label = <Text type="supporting" size="xsm" color={src.typed ? "accent" : "secondary"}>{src.label}</Text>;
  if (!canEdit)
    return (
      <VStack gap={0} align={nho ? "start" : "end"}>
        {eff ? <Text weight="semibold" hasTabularNumbers>{n3(eff)}</Text> : <Text color="secondary">Chưa có giá</Text>}
        {label}
      </VStack>
    );

  const opts: { key: string; label: string; price: number; value: number }[] = [];
  if (l.source === "price_list" && l.listPrice != null) opts.push({ key: "list", label: "Bảng giá sỉ", price: l.listPrice, value: 0 });
  if (l.sug?.suggested) opts.push({ key: "sug", label: sugLabel(l.sug), price: l.sug.suggested, value: l.sug.suggested });
  if (l.sug?.generalPrice) opts.push({ key: "general", label: "Giá chung", price: l.sug.generalPrice, value: l.sug.generalPrice });
  if (lastPrice != null && lastPrice > 0 && !(l.sug?.basis === "last" && l.sug.suggested === lastPrice)) opts.push({ key: "last", label: "Lần trước", price: lastPrice, value: lastPrice });
  const use = (v: number) => { onPrice(v); setOpen(false); };
  const apply = () => { const v = draftRef.current; if (v != null && v > 0) use(Math.round(v)); };
  const s = l.sug;
  const content = (
    <VStack gap={3}>
      <VStack gap={0}>
        <Text weight="semibold">Giá bán · {l.product.name}</Text>
        <Text type="supporting" color="secondary">Đang dùng {eff ? `${n3(eff)}/${unit}` : "—"} · {src.label}</Text>
      </VStack>
      {opts.length ? (
        <VStack gap={2}>
          {opts.map((o) => (
            <HStack key={o.key} hAlign="between" vAlign="center" gap={2}>
              <VStack gap={0}>
                <Text type="supporting" color="secondary">{o.label}</Text>
                <Text weight="semibold" hasTabularNumbers>{n3(o.price)}/{unit}</Text>
              </VStack>
              <Button size="sm" variant={o.price === eff ? "ghost" : "secondary"} isDisabled={o.price === eff} label={o.price === eff ? "Đang dùng" : `Dùng giá ${n3(o.price)}`} onClick={() => use(o.value)} />
            </HStack>
          ))}
        </VStack>
      ) : null}
      {canCost && s?.lastCost != null ? (
        <Text type="supporting" color="secondary">Giá nhập gần nhất {n3(s.lastCost)}{s.supplier ? ` (${s.supplier})` : ""} · lãi gợi ý {((s.marginBp ?? 0) / 100).toString()}%{s.marginFrom === "group" && s.groupName ? ` (nhóm ${s.groupName})` : " (mức chung)"}, làm tròn lên nghìn</Text>
      ) : null}
      <Divider />
      <HStack gap={2} vAlign="end" wrap="wrap">
        <MoneyBox label={`Nhập giá khác (₫/${unit})`} value={draft} min={0} max={10_000_000_000} hasAutoFocus={!nho} width={nho ? "100%" : 196} onChange={(n) => { const v = Number.isFinite(n) ? n : null; draftRef.current = v; setDraft(v); }} onEnter={() => setTimeout(apply, 0)} />
        <Button label="Áp dụng" variant="primary" width={nho ? "100%" : undefined} onClick={() => setTimeout(apply, 0)} />
      </HStack>
      <Text type="supporting" color="secondary">Giá chỉ áp cho đơn này. Thấp hơn giá vốn hoặc biên lãi tối thiểu cần người có quyền duyệt đơn sỉ.</Text>
    </VStack>
  );
  return (
    <VStack gap={0} align={nho ? "start" : "end"}>
      <Popover label={`Giá bán ${l.product.name}`} placement="below" alignment="end" width={nho ? "100%" : 340} presentation={nho ? "bottom-sheet" : "popover"}
        isOpen={open} onOpenChange={(o) => { setOpen(o); if (o) { draftRef.current = null; setDraft(null); } }} content={open ? content : null}>
        <Button size="sm" variant="ghost" label={eff ? n3(eff) : "Nhập giá"} tooltip="Sửa giá bán" endContent={<Icon icon={Pencil} size="xsm" />} />
      </Popover>
      {label}
    </VStack>
  );
}
