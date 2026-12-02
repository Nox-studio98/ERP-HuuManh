/**
 * Chuyển kết quả duyệt lưới của "Nhập hàng loạt" (ảnh bảng / dán Excel) sang màn Tạo đơn sỉ:
 * mỗi chi nhánh một tab, điền sẵn dòng hàng. Lưu trong bộ nhớ của trang (chuyển màn kiểu SPA, không qua URL);
 * ảnh gốc đổi sang data URL vì blob của nguồn Ảnh bảng bị thu hồi khi rời màn nhập.
 */
export type HandoffLine = { productId: number; unit: string; qty: number; /** khớp tên "gần đúng" chưa ai xác nhận */ review?: boolean };
export type HandoffTab = { addressId: number; addressLabel: string; lines: HandoffLine[] };
export type Handoff = {
  customerId: number; deliveryDate: string; source: "sheet" | "image"; clientUuid: string; title: string; tabs: HandoffTab[];
  columnsToRemember: { columnNorm: string; columnLabel?: string; addressId: number | null }[];
  aliasesToRemember: { alias: string; productId: number; unit?: string | null }[];
  unmatchedNames: string[];
  imageSrc?: string;
};

let cur: Handoff | null = null;
export const setHandoff = (h: Handoff | null) => { cur = h; };
export const peekHandoff = () => cur;

/**
 * Ảnh (blob URL) → data URL để còn xem lại sau khi màn nhập đã đóng.
 * Không dùng fetch(blob:) — CSP `connect-src 'self'` chặn; vẽ qua <img> + canvas (img-src cho phép blob:).
 */
export async function toDataUrl(url: string): Promise<string | undefined> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 2400; // đủ đọc lại chữ trong bảng, không phình bộ nhớ
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL("image/jpeg", 0.88);
  } catch { return undefined; }
}
