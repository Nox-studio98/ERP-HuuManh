import { getSettingInt } from "./settings";
import { vatBpForTaxType } from "../lib/customer-vat";

/** Thuế suất cả đơn (bp) theo loại khách; không có khách (khách lẻ) = Cá nhân. */
export async function customerVatBp(db: D1Database, customerId: number | null | undefined): Promise<number> {
  if (!customerId) return vatBpForTaxType("personal");
  const r = await db.prepare(`SELECT tax_type FROM customers WHERE id = ?`).bind(customerId).first<{ tax_type: string | null }>();
  return vatBpForTaxType(r?.tax_type ?? "personal");
}

/** Bán lẻ tại quầy: bật pos.vat_by_customer → thuế cả đơn theo loại khách (khoá); tắt → null (theo dòng như trước, mặc định 0%). */
export async function posVatLockBp(db: D1Database, customerId: number | null | undefined): Promise<number | null> {
  if ((await getSettingInt(db, "pos.vat_by_customer", 1)) !== 1) return null;
  return customerVatBp(db, customerId);
}

/** Đơn sỉ, báo giá, website B2B: bật b2b.vat_by_customer (mặc định) → thuế cả đơn theo loại khách; tắt → theo mặt hàng / chọn tay như trước. */
export async function b2bVatLockBp(db: D1Database, customerId: number | null | undefined): Promise<number | null> {
  if ((await getSettingInt(db, "b2b.vat_by_customer", 1)) !== 1) return null;
  return customerVatBp(db, customerId);
}

const num = (v: string | null | undefined, fb: number) => { const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : fb; };

/**
 * Đơn sỉ: thuế khoá theo khách + thuế mặc định của mặt hàng trong MỘT lệnh D1 (màn tra giá đếm số lệnh).
 * lockBp = null khi tắt b2b.vat_by_customer hoặc chưa chọn khách.
 */
export async function b2bVatContext(db: D1Database, customerId: number | null | undefined): Promise<{ lockBp: number | null; defaultVatBp: number }> {
  const r = await db
    .prepare(`SELECT (SELECT value FROM settings WHERE key = 'b2b.vat_by_customer') AS on_, (SELECT value FROM settings WHERE key = 'product.default_vat_bp') AS def, (SELECT tax_type FROM customers WHERE id = ?) AS t`)
    .bind(customerId ?? 0)
    .first<{ on_: string | null; def: string | null; t: string | null }>();
  const lockBp = customerId && num(r?.on_, 1) === 1 ? vatBpForTaxType(r?.t ?? "personal") : null;
  return { lockBp, defaultVatBp: num(r?.def, 500) };
}
