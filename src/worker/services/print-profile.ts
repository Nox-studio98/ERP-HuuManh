import type { Env } from "../env";
import { bankByBin } from "../lib/vn-banks";

/**
 * Thông tin đầu/chân phiếu dùng chung cho MỌI mẫu in (PDF máy chủ + bản in trình duyệt), mẫu in A4 kiểu A.
 * - Tên, địa chỉ: cửa hàng đang hoạt động trong danh mục `stores`; trống thì lấy shop.name / shop.address.
 * - Tên hộ KD, MST, SĐT chủ cửa hàng (ưu tiên print.owner_phone, trống thì lấy shop.hotline), khẩu hiệu: shop.legal_name, shop.tax_code, print.owner_phone, shop.hotline, shop.tagline.
 * - Số tài khoản: payment.bank_*; chỉ in khi bật print.show_bank (chứng từ còn nợ).
 * - Logo: R2 khoá `print/logo` (PNG hoặc JPEG), tải lên ở Cài đặt → In ấn.
 */
export const LOGO_KEY = "print/logo";
export const LOGO_MAX_BYTES = 300 * 1024;

export interface PrintBank { bankName: string | null; bin: string; account: string; accountName: string | null }
export interface PrintProfile {
  name: string;
  legalName: string | null;
  taxCode: string | null;
  address: string | null;
  phone: string | null;
  tagline: string | null;
  footer: string | null;
  showSignatures: boolean;
  /** null khi chưa nhập số tài khoản hoặc tắt print.show_bank. */
  bank: PrintBank | null;
  hasLogo: boolean;
}

const KEYS = [
  "shop.name", "shop.address", "shop.hotline", "shop.tagline", "shop.legal_name", "shop.tax_code",
  "print.owner_phone", "print.footer_note", "print.show_bank", "print.show_signatures",
  "payment.bank_bin", "payment.bank_account", "payment.bank_account_name",
];

export async function printProfile(env: Env): Promise<PrintProfile> {
  const [store, rows, logo] = await Promise.all([
    env.DB.prepare(`SELECT name, address FROM stores WHERE active=1 ORDER BY id LIMIT 1`).first<{ name: string; address: string | null }>(),
    env.DB.prepare(`SELECT key, value FROM settings WHERE key IN (${KEYS.map(() => "?").join(",")})`).bind(...KEYS).all<{ key: string; value: string }>(),
    env.FILES.head(LOGO_KEY),
  ]);
  const m = new Map(rows.results.map((r) => [r.key, (r.value ?? "").trim()]));
  const g = (k: string) => m.get(k) || null;
  const account = g("payment.bank_account");
  const bin = g("payment.bank_bin") ?? "";
  return {
    name: store?.name?.trim() || g("shop.name") || "Rau Huy Hùng",
    legalName: g("shop.legal_name"),
    taxCode: g("shop.tax_code"),
    address: store?.address?.trim() || g("shop.address"),
    phone: g("print.owner_phone") || g("shop.hotline"),
    tagline: g("shop.tagline"),
    // khoá chưa có (DB cũ) → dòng mặc định; chủ để trống → không in
    footer: m.has("print.footer_note") ? g("print.footer_note") : "Cảm ơn quý khách, hẹn gặp lại!",
    showSignatures: g("print.show_signatures") !== "0",
    bank: account && g("print.show_bank") !== "0" ? { bankName: bankByBin(bin)?.shortName ?? null, bin, account, accountName: g("payment.bank_account_name") } : null,
    hasLogo: !!logo,
  };
}

/** Ảnh logo (PNG/JPEG) để nhúng vào PDF; chưa có → null. */
export async function loadLogo(env: Env): Promise<{ bytes: Uint8Array; type: "png" | "jpg" } | null> {
  const o = await env.FILES.get(LOGO_KEY);
  if (!o) return null;
  const bytes = new Uint8Array(await o.arrayBuffer());
  const type = sniffImage(bytes);
  return type ? { bytes, type } : null;
}

export function sniffImage(b: Uint8Array): "png" | "jpg" | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  return null;
}
