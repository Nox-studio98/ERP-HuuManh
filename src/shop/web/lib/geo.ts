import { createElement, useEffect, useState } from "react";
/**
 * Quận/huyện cho ô chọn khu vực giao: lấy từ GET /api/delivery/zones (khu vực cửa hàng cấu hình trong ERP).
 * DISTRICTS chỉ là dự phòng khi API lỗi; server vẫn quyết định vùng có hỗ trợ hay không (zone_unsupported).
 */
export const PROVINCE = "TP. Hà Nội";
export const DISTRICTS = [
  "Ba Đình", "Hoàn Kiếm", "Tây Hồ", "Long Biên", "Cầu Giấy", "Đống Đa",
  "Hai Bà Trưng", "Hoàng Mai", "Thanh Xuân", "Nam Từ Liêm", "Bắc Từ Liêm", "Hà Đông",
];


let cache: string[] | null = null;
let inflight: Promise<string[]> | null = null;

function loadDistricts(): Promise<string[]> {
  if (cache) return Promise.resolve(cache);
  inflight ??= fetch("/api/delivery/zones", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((raw: unknown) => {
      const d = raw as { zones?: { districts?: string[] }[] };
      const list = [...new Set((d.zones ?? []).flatMap((z) => z.districts ?? []))];
      cache = list.length ? list : DISTRICTS;
      return cache;
    })
    .catch(() => DISTRICTS)
    .finally(() => { inflight = null; });
  return inflight;
}

export function useDistricts(): string[] {
  const [list, setList] = useState<string[]>(cache ?? DISTRICTS);
  useEffect(() => { let live = true; loadDistricts().then((l) => live && setList(l)); return () => { live = false; }; }, []);
  return list;
}

/** Các <option> quận/huyện — dùng trong <select>. */
export function DistrictOptions() {
  const list = useDistricts();
  return createElement("optgroup", { label: "Khu vực giao hàng" }, ...list.map((d) => createElement("option", { key: d, value: d }, d)));
}
