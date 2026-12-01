import { useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { get, post } from "../../../api";
import { useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { HStack, VStack } from "../../donsi/kit";

/** Đơn vị bán có thể chọn khi tạo nhanh (mã lưu trong CSDL → nhãn). */
export const QUICK_UNITS: [string, string][] = [["kg", "kg"], ["trai", "trái / quả"], ["mo", "mớ"], ["bia", "bìa"], ["bo", "bó"], ["goi", "gói"], ["khay", "khay"], ["hop", "hộp"], ["thung", "thùng"], ["tui", "túi"]];

/** Đơn vị khách viết (ChatUnit) → mã đơn vị lưu trong CSDL. */
export const STORED_UNIT: Record<string, string> = { qua: "trai", cai: "cai" };
export const storedUnit = (u: string) => STORED_UNIT[u] ?? u;

export interface NewProduct { id: number; name: string; baseUnit: string }

/**
 * Tạo nhanh sản phẩm + giá sỉ (mẫu điền sẵn tên · nhóm · đơn vị · giá sỉ). Tạo SP qua POST /products và giá qua POST /prices/bulk
 * (đúng luồng sản phẩm/giá hiện có; cần products.write + prices.write — nơi gọi tự ẩn form khi thiếu quyền).
 */
export function QuickProduct({ initialName, initialUnit, customerId, onCreated, onCancel, cta = "Tạo & chọn" }: {
  initialName: string; initialUnit?: string; customerId?: number | null; onCreated: (p: NewProduct) => void | Promise<void>; onCancel: () => void; cta?: string;
}) {
  const ctx = useAsync(() => get("/bulk-import/context", customerId ? { customerId } : undefined, { silent: true }).catch(() => null), [customerId]);
  const [name, setName] = useState(initialName);
  const [groupId, setGroupId] = useState("");
  const [unit, setUnit] = useState(QUICK_UNITS.some(([v]) => v === initialUnit) ? initialUnit! : "kg");
  const [price, setPrice] = useState(0);
  const [busy, setBusy] = useState(false);
  const priceList = ctx.data?.priceList;
  const ok = name.trim().length > 0 && price > 0 && !!priceList;
  const submit = async () => {
    if (!ok || !priceList) return;
    setBusy(true);
    try {
      const sku = ("SP" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4)).toUpperCase();
      const p = await post("/products", { sku, name: name.trim(), ...(groupId ? { groupId: Number(groupId) } : {}), baseUnit: unit, sellByWeight: unit === "kg", units: [] });
      const r = await post("/prices/bulk", { priceListId: priceList.id, items: [{ productId: p.id, unitPrice: price }], note: "Tạo nhanh khi nhập đơn hàng loạt" });
      if (r?.status && r.status !== "active") toast("Giá đang chờ duyệt — đơn chưa dùng được giá này", "info");
      await onCreated({ id: p.id, name: p.name, baseUnit: p.baseUnit ?? unit });
    } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  const unitText = QUICK_UNITS.find(([v]) => v === unit)?.[1] ?? unit;
  return (
    <Card padding={3} variant="muted" data-testid="quick-product">
      <VStack gap={3}>
        <Heading level={6}>Gợi ý thêm sản phẩm mới</Heading>
        <TextInput label="Tên chuẩn" value={name} onChange={setName} />
        <Grid columns={{ minWidth: 180, repeat: "fit" }} gap={3}>
          <Selector label="Nhóm hàng" value={groupId} onChange={setGroupId} options={[{ value: "", label: "— Chưa chọn —" }, ...(ctx.data?.productGroups ?? []).map((g: any) => ({ value: String(g.id), label: g.name }))]} />
          <Selector label="Đơn vị bán" value={unit} onChange={setUnit} options={QUICK_UNITS.map(([v, l]) => ({ value: v, label: l }))} />
        </Grid>
        <NumberInput label={`Giá sỉ (VND / ${unitText})`} value={price} onChange={(v: number | null) => setPrice(v ?? 0)} units="₫" min={0} step={1000} formatValue={(v: number) => v.toLocaleString("vi-VN")}
          description={priceList ? `Ghi vào bảng giá “${priceList.name}”` : ctx.loading ? "Đang tải…" : "Chưa có bảng giá sỉ để ghi giá"} />
        <HStack gap={2} wrap="wrap">
          <Button label={cta} size="sm" variant="primary" isLoading={busy} isDisabled={!ok} onClick={submit} />
          <Button label="Huỷ" size="sm" variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
    </Card>
  );
}
