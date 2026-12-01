import { useEffect, useState } from "react";
import { api } from "./api";

/** Thông tin cửa hàng hiển thị công khai (GET /api/site): hotline, địa chỉ, pháp lý, menu danh mục, trang ở chân trang. */
export interface SiteInfo {
  name: string; tagline: string; hotline: string; zalo: string; email: string; address: string; hours: string;
  legalName: string; taxCode: string; legalLine: string; facebookUrl: string; zaloOaUrl: string;
  menu: { groupId: number; label: string }[];
  footerPages: { slug: string; title: string }[];
}

let cache: SiteInfo | null = null;
let inflight: Promise<SiteInfo | null> | null = null;

function load(): Promise<SiteInfo | null> {
  inflight ??= api<SiteInfo>("/site").then((s) => (cache = s), () => null).finally(() => { inflight = null; });
  return inflight;
}

/** Bản đã tải (nếu có) — cho những nơi ngoài React (tiêu đề trang). */
export const siteSnapshot = () => cache;

/** null khi chưa tải xong hoặc lỗi: giao diện vẫn dựng được bằng phần mặc định. */
export function useSite(): SiteInfo | null {
  const [site, setSite] = useState<SiteInfo | null>(cache);
  useEffect(() => {
    let live = true;
    void load().then((s) => live && s && setSite(s));
    return () => { live = false; };
  }, []);
  return site;
}

/** Tên thương hiệu ngắn: bỏ phần khẩu hiệu sau dấu "—" ("Rau Huy Hùng — Rau củ quả tươi" → "Rau Huy Hùng"). */
export const brandName = (s: SiteInfo | null) => (s?.name.split(/\s+[—–-]\s+/)[0] || "Rau Huy Hùng");
