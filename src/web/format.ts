const TZ = "Asia/Ho_Chi_Minh";
/** Định dạng số của cả app (chủ chốt 8/12/2026, giống KiotViet): phẩy chia nghìn, chấm thập phân — 1,300,000 ₫ · 1.5 kg. Ngày giờ vẫn theo vi-VN. */
export const NUM_LOCALE = "en-US";
const intFmt = new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 3 });
/** Số nguyên có phẩy chia nghìn: 1300000 → "1,300,000". */
export const grp = (n: number) => intFmt.format(Math.round(n) || 0);
/** Số có tối đa `d` chữ số thập phân: 1250.5 → "1,250.5". */
export const fmtNum = (n: number, d = 3) => new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: d }).format(n);
/** Chữ hiện trong ô nhập tiền khi đang gõ (0 → rỗng để thấy placeholder). */
export const moneyInputText = (n: number | null | undefined) => (n ? grp(n) : "");
/** Đọc ô nhập tiền: bỏ mọi ký tự không phải số, tối đa 12 chữ số. */
export const parseMoneyInput = (s: string) => parseInt(String(s).replace(/\D/g, "").slice(0, 12) || "0", 10);
const dt = new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dOnly = new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const tOnly = new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export const money = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? "—" : `${grp(n)}\u00a0₫`);
export const num = (n: number | null | undefined) => (n == null ? "—" : numFmt.format(n));
export const qtyText = (milli: number | null | undefined, unit?: string) => (milli == null ? "—" : `${numFmt.format(milli / 1000)}${unit ? " " + unitLabel(unit) : ""}`);
export const fmtDateTime = (iso?: string | null) => (iso ? dt.format(new Date(iso)) : "—");
export const fmtDate = (iso?: string | null) => (iso ? dOnly.format(new Date(iso)) : "—");
export const fmtTime = (iso?: string | null) => (iso ? tOnly.format(new Date(iso)) : "—");
/** "YYYY-MM-DD" → "dd/mm/yyyy" (không qua Date, không lệch múi giờ) */
export const fmtDay = (ymd?: string | null) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? ""); return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd || "—"; };
/** YYYY-MM-DD theo giờ Việt Nam */
export const todayVN = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};
export const parseNum = (s: string) => {
  const v = parseFloat(String(s).replace(/,/g, ""));
  return Number.isFinite(v) ? v : 0;
};
/** Chuỗi nhập thập phân (cho phép dấu , hoặc .) → số */
export const parseDec = (s: string) => {
  const v = parseFloat(String(s).replace(",", "."));
  return Number.isFinite(v) ? v : 0;
};
/** Lọc chuỗi nhập số lượng: chỉ giữ chữ số 0-9 và tối đa một dấu thập phân (. hoặc , → .); decimal=false chỉ giữ chữ số nguyên. */
export const sanitizeDecInput = (raw: string, decimal = true): string => {
  const s = String(raw).replace(/,/g, ".");
  if (!decimal) return s.replace(/\D/g, "");
  let out = "";
  let seenDot = false;
  for (const ch of s) {
    if (ch >= "0" && ch <= "9") out += ch;
    else if (ch === "." && !seenDot) {
      out += out === "" ? "0." : ".";
      seenDot = true;
    }
  }
  return out;
};
const UNITS: Record<string, string> = { kg: "kg", trai: "trái", khay: "khay", hop: "hộp", thung: "thùng", g: "g", bo: "bó", tui: "túi", mo: "mớ", bia: "bìa", goi: "gói", vi: "vỉ", chai: "chai", lon: "lon", cai: "cái", qua: "quả" };
/** Tên đơn vị lấy từ danh mục /units (units.ts nạp vào đây); bảng UNITS chỉ là dự phòng trước khi tải xong. */
let unitNames: Map<string, string> | null = null;
export const setUnitNames = (m: Map<string, string>) => { unitNames = m; };
export const unitLabel = (u: string) => unitNames?.get(u) ?? UNITS[u] ?? u;
export const METHODS: Record<string, string> = { cash: "Tiền mặt", transfer: "Chuyển khoản", qr: "QR", card: "Thẻ", ewallet: "Ví điện tử", cod: "COD", marketplace: "Sàn", credit: "Công nợ" };
export const CHANNELS: Record<string, string> = { pos: "Tại quầy", online: "Website", b2b: "Sỉ", fresco: "Fresco", social: "Mạng xã hội" };
export const ROLES: Record<string, string> = { owner: "Chủ", manager: "Quản lý", cashier: "Thu ngân", warehouse: "Thủ kho", accountant: "Kế toán", online_staff: "NV online", staff: "Nhân viên" };
export const ORDER_STATUS: Record<string, string> = { draft: "Nháp", new: "Mới", confirmed: "Đã xác nhận", preparing: "Đang chuẩn bị", shipping: "Đang giao", completed: "Hoàn tất", cancelled: "Đã huỷ", delivery_failed: "Giao thất bại", returned: "Đã trả hàng", awaiting_payment: "Chờ thanh toán" };
export const DOC_TYPES: Record<string, string> = { receipt: "Nhập hàng", issue: "Xuất", waste: "Huỷ hàng", adjust: "Điều chỉnh", count: "Kiểm kê", transfer: "Chuyển kho", internal_use: "Xuất dùng nội bộ" };
export const DOC_STATUS: Record<string, string> = { draft: "Nháp", pending_approval: "Chờ duyệt", posted: "Đã ghi sổ", cancelled: "Đã huỷ" };
export const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); });
export const downloadHref = (path: string) => `/api/v1${path}`;

/* ---- Quy đổi hiển thị theo đơn vị của dòng ----
   Backend lưu qty_milli theo ĐƠN VỊ CHÍNH và unit_price theo ĐƠN VỊ CHÍNH; `unit` của dòng chỉ là đơn vị người dùng đã chọn. */
export type UnitInfo = { id: number; baseUnit: string; units?: { unit: string; factorMilli: number }[] };
export const unitFactor = (p: UnitInfo | undefined, unit: string) => (!p || unit === p.baseUnit ? 1000 : p.units?.find((u) => u.unit === unit)?.factorMilli ?? 1000);
/** Gắn qtyShown (milli theo đơn vị của dòng) và priceShown (giá / đơn vị của dòng) cho các dòng đơn/chứng từ. */
export function withShown<T extends { lines?: any[] }>(doc: T, pmap?: Map<number, UnitInfo>): T {
  if (!doc?.lines) return doc;
  return {
    ...doc,
    lines: doc.lines.map((l: any) => {
      const f = pmap?.has(l.productId) ? unitFactor(pmap.get(l.productId), l.unit) : (l.factor ?? 1000);
      return { ...l, factor: f, qtyShown: l.qtyMilli != null ? (l.qtyMilli * 1000) / f : l.qtyMilli, docQtyShown: l.docQtyMilli != null ? (l.docQtyMilli * 1000) / f : l.docQtyMilli, priceShown: l.unitPrice != null ? Math.round((l.unitPrice * f) / 1000) : l.unitPrice };
    }),
  };
}
