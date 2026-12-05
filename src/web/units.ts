import { get, items, onMutate } from "./api";
import { useAsync } from "./components/ui";
import type { UnitInfo } from "./format";

export type UnitMap = Map<number, UnitInfo & { name: string; sku?: string }>;

/**
 * Bản đồ id → hàng hoá (tên, đơn vị, hệ số quy đổi) để hiển thị số lượng theo đúng đơn vị.
 * Lấy từ `/products/units` (MỌI hàng, không giới hạn 200, không có giá) và dùng chung một promise cả phiên:
 * nhiều màn mở cùng lúc chỉ gọi một lần. `invalidateUnitMap()` sau khi sửa / tạo hàng.
 */
let unitP: Promise<UnitMap> | null = null;
export const invalidateUnitMap = () => { unitP = null; };
onMutate((path) => { if (path.startsWith("/products") || path.startsWith("/bulk")) unitP = null; });
export const loadUnitMap = () => {
  unitP ??= get("/products/units", undefined, { silent: true })
    .then((r) => new Map(items<any>(r).map((p) => [p.id, p])) as UnitMap)
    .catch((e) => { unitP = null; throw e; });
  return unitP;
};
export const useUnitMap = () => useAsync(() => loadUnitMap().catch(() => new Map() as UnitMap), []).data;
