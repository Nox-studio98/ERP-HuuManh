// P2: giỏ hàng trên điện thoại (Astryx). Chỉ khác phần hiển thị so với giỏ máy tính: dữ liệu, tính tiền và hành động
// (sửa dòng, gắn khách, thu khác, thanh toán, giao hàng) đều do màn Pos truyền xuống — không nhân đôi nghiệp vụ.
import { useEffect, useState } from "react";
import { ChevronDown, Plus, Scale, X } from "lucide-react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Item } from "@astryxdesign/core/Item";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { money, unitLabel } from "../../format";
import { MoneyField } from "./kit";
import { MScreen, numVi } from "./mobile-kit";
import { PromoPanel, type PromoEligible, type PromoHint } from "./PromoPanel";

export type MCartLine = { key: string; product: any; unit: string; qty: number; discount: number; note?: string; tareId?: number; discountReason?: string };
type Tare = { enabled: boolean; items: { id: number; name: string; tareMilli: number }[] };

export type MobileCartProps = {
  title: string;
  lines: MCartLine[];
  /** đơn giá theo đơn vị của dòng */ unitPrice: (l: MCartLine) => number;
  /** tiền hàng của dòng sau khi trừ bì, trước giảm giá */ gross: (l: MCartLine) => number;
  overStock: (l: MCartLine) => boolean;
  tare?: Tare | null;
  customer: { id: number; name: string; phone?: string | null } | null;
  onPickCustomer: () => void; onClearCustomer: () => void;
  sellers: { id: number; name: string }[] | null; sellerValue: string; onSeller: (id: number) => void;
  /** Bảng giá áp dụng được (chọn tay); null = ẩn ô */ priceLists?: { items: { id: number; name: string }[]; current: { id: number; name: string } | null; value: number | null } | null; onPriceList?: (id: number | null) => void;
  discount: number; onDiscount: (n: number) => void;
  charges: { key: string; name: string; amount: number }[]; onAddCharge: () => void; onRemoveCharge: (key: string) => void;
  promo?: { eligible?: PromoEligible[]; hints?: PromoHint[]; pickedId: number | null; onPick: (id: number | null) => void };
  subtotal: number; promoRows: { description: string; amount: number }[]; total: number;
  patchLine: (key: string, p: Partial<MCartLine>) => void; removeLine: (key: string) => void; onWeigh: (key: string) => void;
  onBack: () => void; onClear: () => void; onPay: () => void; onDelivery: () => void;
};

const Kv = ({ k, v, tone }: { k: string; v: string; tone?: "accent" }) => (
  <HStack hAlign="between" vAlign="center" gap={3}>
    <Text color={tone === "accent" ? "accent" : "secondary"}>{k}</Text>
    <Text weight="medium" color={tone === "accent" ? "accent" : "primary"} hasTabularNumbers>{v}</Text>
  </HStack>
);

export function MobileCart(p: MobileCartProps) {
  const [editKey, setEditKey] = useState<string | null>(null);
  const cur = p.lines.find((l) => l.key === editKey) ?? null;
  const count = p.lines.length;
  useEffect(() => { if (editKey && !cur) setEditKey(null); }, [editKey, cur]);
  const lineTotal = (l: MCartLine) => Math.round(p.gross(l)) - l.discount;
  return (
    <MScreen testId="m-cart" title={p.title} onBack={p.onBack} backLabel="Quay lại chọn hàng"
      right={count > 0 ? <Button label="Xoá giỏ" variant="ghost" size="sm" onClick={p.onClear} /> : undefined}
      footer={<>
        <HStack hAlign="between" vAlign="center"><Text color="secondary">Khách cần trả</Text><span data-testid="m-cart-total"><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{money(p.total)}</Text></span></HStack>
        <HStack gap={2}>
          <span data-testid="pos-delivery-wrap"><Button label="Giao hàng" data-testid="pos-delivery" size="lg" isDisabled={count <= 0} onClick={p.onDelivery} /></span>
          <Button label={`Thanh toán ${money(p.total)}`} variant="primary" size="lg" width="100%" isDisabled={p.total <= 0} onClick={p.onPay} />
        </HStack>
      </>}>
      <span data-testid="pos-customer">
        <Card variant="muted" padding={2}>
          <Item label={p.customer ? p.customer.name : "Khách lẻ"} description={p.customer ? (p.customer.phone ?? "Đã gắn khách") : "Chạm để gắn khách"}
            startContent={<Avatar name={p.customer?.name ?? "Khách lẻ"} size="md" tooltip={false} />}
            endContent={p.customer ? <IconButton label="Bỏ khách" icon={<Icon icon={X} />} variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); p.onClearCustomer(); }} /> : <Icon icon={ChevronDown} />}
            onClick={p.onPickCustomer} />
        </Card>
      </span>
      {!count ? <EmptyState title="Giỏ hàng trống" description="Quay lại danh sách và chọn hàng để thêm." /> : (
        <VStack gap={0} data-testid="m-cart-lines">
          {p.lines.map((l) => {
            const up = p.unitPrice(l);
            return (
              <Item key={l.key} aria-label={`Sửa ${l.product.name}`} onClick={() => setEditKey(l.key)}
                label={<HStack gap={2} vAlign="center"><Text weight="medium" maxLines={2}>{l.product.name}</Text>{p.overStock(l) ? <Badge variant="warning" label="Vượt tồn" /> : null}</HStack>}
                description={`${numVi(l.qty)} ${unitLabel(l.unit)} × ${money(up)}${l.discount ? ` · giảm ${money(l.discount)}` : ""}${l.note?.trim() ? ` · ${l.note.trim()}` : ""}`}
                endContent={<Text weight="semibold" hasTabularNumbers>{money(lineTotal(l))}</Text>} />
            );
          })}
        </VStack>
      )}
      <Button label="Thêm hàng" icon={<Icon icon={Plus} />} width="100%" onClick={p.onBack} />
      {count > 0 ? (
        <>
          <Divider />
          <VStack gap={2} data-testid="m-cart-totals">
            <Kv k="Tổng tiền hàng" v={money(p.subtotal)} />
            {p.discount > 0 ? <Kv k="Giảm giá cả đơn" v={`-${money(p.discount)}`} /> : null}
            {p.charges.map((c) => (
              <HStack key={c.key} hAlign="between" vAlign="center" gap={2} data-testid="pos-charge-row">
                <HStack gap={1} vAlign="center"><Text color="secondary">{c.name}</Text><IconButton label={`Bỏ ${c.name}`} icon={<Icon icon={X} />} variant="ghost" size="sm" onClick={() => p.onRemoveCharge(c.key)} /></HStack>
                <Text weight="medium" hasTabularNumbers>+{money(c.amount)}</Text>
              </HStack>
            ))}
            {p.promoRows.map((d, i) => <span key={i} data-testid="pos-cart-promo"><Kv k={d.description} v={`-${money(d.amount)}`} tone="accent" /></span>)}
          </VStack>
          {p.promo ? <PromoPanel {...p.promo} /> : null}
          <Divider />
          <VStack gap={3}>
            <MoneyField label="Giảm giá cả đơn (₫)" value={p.discount} onChange={p.onDiscount} width="100%" />
            {p.priceLists ? (
              <span data-testid="pos-pricelist"><Selector label="Bảng giá" value={String(p.priceLists.value ?? "auto")} onChange={(v) => p.onPriceList?.(!v || v === "auto" ? null : Number(v))} options={[{ value: "auto", label: `Tự động${p.priceLists.current ? ` (${p.priceLists.current.name})` : ""}` }, ...p.priceLists.items.map((x) => ({ value: String(x.id), label: x.name }))]} width="100%" /></span>
            ) : null}
            {p.sellers && p.sellers.length > 0 ? (
              <span data-testid="pos-seller"><Selector label="Người bán" value={p.sellerValue} onChange={(v) => v && p.onSeller(Number(v))} options={p.sellers.map((s) => ({ value: String(s.id), label: s.name }))} width="100%" /></span>
            ) : null}
            <span data-testid="pos-charges"><Button label="Thu khác (phí đóng gói…)" icon={<Icon icon={Plus} />} data-testid="pos-add-charge" width="100%" onClick={p.onAddCharge} /></span>
          </VStack>
        </>
      ) : null}
      <BottomSheet isOpen={!!cur} onOpenChange={(v) => { if (!v) setEditKey(null); }} label="Sửa dòng hàng" height="hug">
        {cur ? <LineEditor key={cur.key} l={cur} up={p.unitPrice(cur)} gross={Math.round(p.gross(cur))} tare={p.tare} patch={(x) => p.patchLine(cur.key, x)}
          onRemove={() => { p.removeLine(cur.key); setEditKey(null); }} onWeigh={() => { const k = cur.key; setEditKey(null); p.onWeigh(k); }} onClose={() => setEditKey(null)} /> : null}
      </BottomSheet>
    </MScreen>
  );
}

/** Nội dung BottomSheet sửa một dòng: số lượng, đơn vị, giảm giá (₫ hoặc %) + lý do, ghi chú, bì. Mọi thay đổi áp vào giỏ ngay. */
function LineEditor({ l, up, gross, tare, patch, onRemove, onWeigh, onClose }: { l: MCartLine; up: number; gross: number; tare?: Tare | null; patch: (p: Partial<MCartLine>) => void; onRemove: () => void; onWeigh: () => void; onClose: () => void }) {
  const byWeight = !!l.product.sellByWeight;
  const opts: string[] = [l.product.baseUnit, ...(l.product.units ?? []).map((u: any) => u.unit).filter((u: string) => u !== l.product.baseUnit)];
  const [mode, setMode] = useState<"vnd" | "pct">(l.discount > 0 ? "vnd" : "pct");
  const [val, setVal] = useState(l.discount);
  const amount = mode === "pct" ? Math.floor((gross * Math.min(100, Math.max(0, val))) / 100) : Math.min(gross, Math.max(0, val));
  const setDisc = (m: "vnd" | "pct", v: number, why = l.discountReason) => {
    const a = m === "pct" ? Math.floor((gross * Math.min(100, Math.max(0, v))) / 100) : Math.min(gross, Math.max(0, v));
    patch({ discount: a, discountReason: a > 0 ? why : undefined });
  };
  return (
    <VStack gap={3} data-testid="m-line-editor">
      <VStack gap={0}>
        <Heading level={3}>{l.product.name}</Heading>
        <Text type="supporting" color="secondary">{money(up)}/{unitLabel(l.unit)}</Text>
      </VStack>
      <Grid columns={2} gap={3}>
        <NumberInput label={`Số lượng (${unitLabel(l.unit)})`} value={l.qty} min={byWeight ? 0.001 : 1} step={byWeight ? 0.1 : 1} isIntegerOnly={!byWeight} formatValue={numVi} onChange={(n) => patch({ qty: byWeight ? Math.round(n * 1000) / 1000 : Math.round(n) })} />
        {opts.length > 1
          ? <Selector label="Đơn vị" value={l.unit} onChange={(v) => v && patch({ unit: v })} options={opts.map((u) => ({ value: u, label: unitLabel(u) }))} />
          : <TextInput label="Đơn giá" value={`${money(up)}/${unitLabel(l.unit)}`} onChange={() => {}} isReadOnly />}
      </Grid>
      <HStack gap={2} vAlign="end">
        <NumberInput label={mode === "pct" ? "Giảm giá (%)" : "Giảm giá (₫)"} min={0} max={mode === "pct" ? 100 : gross} isIntegerOnly value={val} units={mode === "pct" ? "%" : "₫"} formatValue={mode === "vnd" ? (n) => n.toLocaleString("vi-VN") : undefined}
          onChange={(n) => { const v = n || 0; setVal(v); setDisc(mode, v); }} width={160} />
        <SegmentedControl label="Kiểu giảm" value={mode} onChange={(v) => { const m = v as "vnd" | "pct"; setMode(m); setVal(0); setDisc(m, 0); }}>
          <SegmentedControlItem value="vnd" label="₫" />
          <SegmentedControlItem value="pct" label="%" />
        </SegmentedControl>
      </HStack>
      {l.discount > 0 ? (
        <VStack gap={2}>
          <HStack hAlign="between"><Text color="secondary">Quy ra</Text><Text weight="semibold" hasTabularNumbers>−{money(amount)}</Text></HStack>
          <TextInput label="Lý do giảm giá" value={l.discountReason ?? ""} onChange={(v) => patch({ discountReason: v || undefined })} placeholder="Khách quen, hàng dập…" />
        </VStack>
      ) : null}
      <TextInput label="Ghi chú dòng" value={l.note ?? ""} onChange={(v) => patch({ note: v.slice(0, 200) })} placeholder="vd chọn quả chín" />
      {tare?.enabled && byWeight ? (
        <Selector label="Trừ bì" value={l.tareId ? String(l.tareId) : ""} onChange={(v) => patch({ tareId: v ? Number(v) : undefined })}
          options={[{ value: "", label: "Không trừ bì" }, ...tare.items.map((t) => ({ value: String(t.id), label: `${t.name} (−${t.tareMilli} g)` }))]} />
      ) : null}
      {byWeight ? <Button label="Cân ký (bàn phím số, trừ bì)" icon={<Icon icon={Scale} />} data-testid="pos-weigh" width="100%" onClick={onWeigh} /> : null}
      <HStack gap={2}>
        <Button label="Xoá dòng" variant="destructive" width="100%" onClick={onRemove} />
        <Button label="Xong" variant="primary" width="100%" onClick={onClose} />
      </HStack>
    </VStack>
  );
}

/** Điện thoại: vừa chạm hàng cân ở màn chọn hàng → mở sẵn bảng gõ khối lượng của dòng vừa vào giỏ (không thêm bước). */
export function QuickWeightSheet({ l, up, onQty, onRemove, onClose }: { l: MCartLine; up: number; onQty: (n: number) => void; onRemove: () => void; onClose: () => void }) {
  return (
    <BottomSheet isOpen onOpenChange={(v) => { if (!v) onClose(); }} label={`Khối lượng ${l.product.name}`} height="hug">
      <VStack gap={3} data-testid="m-weight-quick">
        <VStack gap={0}>
          <Heading level={3}>{l.product.name}</Heading>
          <Text type="supporting" color="secondary">{up > 0 ? `${money(up)}/${unitLabel(l.unit)}` : "Chưa có giá"}</Text>
        </VStack>
        <NumberInput label={`Số lượng (${unitLabel(l.unit)})`} value={l.qty} min={0.001} step={0.1} hasAutoFocus formatValue={numVi} onChange={(n) => onQty(Math.round(n * 1000) / 1000)} onEnter={onClose} />
        <HStack hAlign="between"><Text color="secondary">Thành tiền</Text><Text weight="semibold" hasTabularNumbers>{money(Math.round(l.qty * up) - l.discount)}</Text></HStack>
        <HStack gap={2}>
          <Button label="Xoá dòng" variant="destructive" width="100%" onClick={onRemove} />
          <Button label="Xong" variant="primary" width="100%" onClick={onClose} />
        </HStack>
      </VStack>
    </BottomSheet>
  );
}
