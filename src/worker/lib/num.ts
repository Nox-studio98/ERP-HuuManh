/** Định dạng số hiển thị của cả hệ thống (chủ chốt 8/12/2026, giống KiotViet): phẩy chia nghìn, chấm thập phân — 1,300,000 ₫ · 1.5 kg. Chỉ để HIỂN THỊ (PDF, thông báo); đọc số từ file/ảnh vẫn nhận cả hai kiểu. */
export const NUM_LOCALE = "en-US";
const intFmt = new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 0 });
/** Số nguyên có phẩy chia nghìn: 1300000 → "1,300,000". */
export const grp = (n: number) => intFmt.format(Math.round(n) || 0);
/** Số có tối đa `d` chữ số thập phân: 1250.5 → "1,250.5". */
export const fmtNum = (n: number, d = 3) => new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: d }).format(n);
/** Tiền: 1300000 → "1,300,000 ₫". */
export const money = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? "—" : `${grp(n)} ₫`);
