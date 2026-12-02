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

/** Ảnh (blob URL) → data URL để còn xem lại sau khi màn nhập đã đóng. */
export async function toDataUrl(url: string): Promise<string | undefined> {
  try {
    const b = await (await fetch(url)).blob();
    return await new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(f.error); f.readAsDataURL(b); });
  } catch { return undefined; }
}
