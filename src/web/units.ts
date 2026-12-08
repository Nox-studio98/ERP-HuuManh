import { useEffect, useState } from "react";
import { get, items, onMutate } from "./api";
import { useAsync } from "./components/ui";
import { setUnitNames, type UnitInfo } from "./format";

/* ---- Danh mục đơn vị tính (bảng units): một promise dùng chung cả phiên ---- */
export type UnitDef = { code: string; name: string; isWeight: boolean; active: boolean; sort: number; usedCount?: number };
let catP: Promise<UnitDef[]> | null = null;
let catCache: UnitDef[] = [];
const catSubs = new Set<(u: UnitDef[]) => void>();
export const invalidateUnitCatalog = () => { catP = null; };
onMutate((path) => { if (path.startsWith("/units")) { catP = null; void loadUnitCatalog().catch(() => {}); } });
export const loadUnitCatalog = () => {
  catP ??= get("/units", undefined, { silent: true })
    .then((r) => {
      catCache = items<UnitDef>(r);
      setUnitNames(new Map(catCache.map((u) => [u.code, u.name])));
      catSubs.forEach((f) => f(catCache));
      return catCache;
    })
    .catch((e) => { catP = null; throw e; });
  return catP;
};
/** Danh mục đơn vị (kể cả đã ngừng dùng) + danh sách đang dùng; tự cập nhật khi danh mục đổi. */
export function useUnitCatalog() {
  const [all, setAll] = useState<UnitDef[]>(catCache);
  useEffect(() => {
    catSubs.add(setAll);
    void loadUnitCatalog().then(setAll).catch(() => {});
    return () => { catSubs.delete(setAll); };
  }, []);
  /** Tuỳ chọn cho ô chọn đơn vị: đơn vị đang dùng + (nếu có) đơn vị hiện tại dù đã ngừng dùng. */
  const options = (current?: string | string[]) => {
    const cur = new Set([current ?? []].flat().filter(Boolean));
    return all.filter((u) => u.active || cur.has(u.code)).map((u) => ({ value: u.code, label: u.name }));
  };
  const isWeight = (code: string) => all.find((u) => u.code === code)?.isWeight ?? code === "kg";
  return { units: all, options, isWeight, reload: () => { invalidateUnitCatalog(); return loadUnitCatalog().then(setAll); } };
}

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
  void loadUnitCatalog().catch(() => {}); // nạp luôn tên đơn vị để unitLabel hiện đúng tên
  unitP ??= get("/products/units", undefined, { silent: true })
    .then((r) => new Map(items<any>(r).map((p) => [p.id, p])) as UnitMap)
    .catch((e) => { unitP = null; throw e; });
  return unitP;
};
export const useUnitMap = () => useAsync(() => loadUnitMap().catch(() => new Map() as UnitMap), []).data;
