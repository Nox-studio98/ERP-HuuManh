import { useState } from "react";
import { get, post } from "../../../api";
import { Button, Input, MoneyInput, Select, useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import "./bulk.css";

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
  return (
    <div className="bk-mini" data-testid="quick-product">
      <h4>Gợi ý thêm sản phẩm mới</h4>
      <div className="full"><Input label="Tên chuẩn" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <Select label="Nhóm hàng" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
        <option value="">— Chưa chọn —</option>
        {(ctx.data?.productGroups ?? []).map((g: any) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </Select>
      <Select label="Đơn vị bán" value={unit} onChange={(e) => setUnit(e.target.value)}>{QUICK_UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      <div className="full"><MoneyInput label={`Giá sỉ (VND / ${QUICK_UNITS.find(([v]) => v === unit)?.[1] ?? unit})`} value={price} onChange={setPrice} hint={priceList ? `Ghi vào bảng giá “${priceList.name}”` : ctx.loading ? "Đang tải…" : "Chưa có bảng giá sỉ để ghi giá"} /></div>
      <div className="full row wrap" style={{ gap: 8 }}>
        <Button size="sm" loading={busy} disabled={!ok} onClick={submit}>{cta}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Huỷ</Button>
      </div>
    </div>
  );
}
