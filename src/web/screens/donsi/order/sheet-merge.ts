/**
 * Trộn "bảng hàng của khách" (GET /b2b/customers/:id/order-sheet) vào tab đơn sỉ — hàm thuần, không phụ thuộc React (có test riêng).
 * Chỉ import kiểu nên test chạy được mà không kéo giao diện theo.
 */
import type { FLine, Mode, Tab } from "./model";

/** Dòng bảng hàng (order-sheet) → dòng đơn: số lượng 0, đơn vị lần trước nếu còn hợp lệ, giá theo khách điền sẵn. */
export function sheetLine(r: any): FLine {
  const units: { unit: string; factorMilli: number }[] = r.units ?? [];
  const unit = r.lastUnit && (r.lastUnit === r.baseUnit || units.some((u) => u.unit === r.lastUnit)) ? r.lastUnit : r.baseUnit;
  return {
    key: `${r.productId}-${Math.random().toString(36).slice(2, 8)}`,
    product: { id: r.productId, name: r.name, sku: r.sku, baseUnit: r.baseUnit, units, vatRateBp: r.productVatRateBp, availableMilli: r.availableMilli ?? undefined, kind: r.kind },
    unit, qty: 0, listPrice: r.unitPrice, source: r.priceSource,
    // hàng chưa có bảng giá: dùng giá gợi ý từ giá nhập (máy chủ chỉ nhận đúng giá gợi ý này nếu người lưu không có quyền duyệt)
    unitPrice: r.priceSource === "suggested" ? r.unitPrice : 0,
    ...(r.priceSource === "suggested" ? { sug: { suggested: r.unitPrice } } : {}),
    vatRateBp: r.vatRateBp, disc: 0, note: "", fromSheet: true,
  } as FLine;
}

/** Trộn bảng hàng vào tab: giữ dòng đã có (kể cả đã nhập), thêm hàng còn thiếu. */
export function mergeSheet(x: Tab, rows: any[]): Tab {
  const have = new Set(x.lines.map((l) => l.product.id));
  return { ...x, lines: [...x.lines, ...rows.filter((r) => !have.has(r.productId)).map(sheetLine)], sheetFor: x.customerId };
}

/**
 * Bảng hàng của khách `cid` vừa tải xong → tab của khách này chọn cách nhập và trộn bảng.
 *  - Tab chưa tự chọn cách nhập: mặc định "Nhập theo bảng" và trộn bảng vào.
 *  - Tab đã chốt cách nhập (`modePicked`: người dùng tự chọn, hoặc tab mở từ sao chép đơn / báo giá / đơn lặp / ảnh-Excel):
 *    giữ nguyên cách nhập; ở "Tìm từng món" giữ ĐÚNG các dòng nguồn (bảng tải muộn không đổi tab, không thêm/bớt dòng).
 *  - Đổi khách: bỏ các dòng bảng cũ chưa nhập số lượng.
 * Trả lại chính `x` khi không phải tab của khách này hoặc đã trộn rồi.
 */
export function applySheet(x: Tab, cid: string, rows: any[]): Tab {
  if (x.customerId !== cid || x.sheetFor === cid) return x;
  const mode: Mode = x.modePicked && x.mode ? x.mode : "bang";
  const keep = mode === "tim" || x.sheetFor ? x.lines.filter((l) => !(l.fromSheet && !(l.qty > 0))) : x.lines;
  return mode === "bang" ? mergeSheet({ ...x, mode, lines: keep }, rows) : { ...x, mode, lines: keep, sheetFor: cid };
}
