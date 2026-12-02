/**
 * Mẫu tin Zalo gửi khách sỉ (N14): chủ sửa trong Cài đặt (khoá message.tpl.*), nhân viên chỉ sửa nội dung từng lần gửi.
 * Biến cố định; KHÔNG có biến giá vốn, lãi, ghi chú nội bộ. Biến lạ bị từ chối khi lưu.
 */
export const TEMPLATE_VARS: { name: string; label: string }[] = [
  { name: "ten_khach", label: "Tên khách (công ty mẹ)" },
  { name: "xung_ho", label: "Ngôn xưng theo khách (anh, chị, quý khách…)" },
  { name: "ma_don", label: "Mã đơn" },
  { name: "ngay_giao", label: "Ngày giao" },
  { name: "khung_gio", label: "Khung giờ giao" },
  { name: "chi_nhanh", label: "Chi nhánh nhận hàng" },
  { name: "tong", label: "Tổng tiền" },
  { name: "so_hoa_don", label: "Số hoá đơn" },
  { name: "han_thanh_toan", label: "Hạn thanh toán" },
  { name: "no_con_lai", label: "Dư nợ hiện tại" },
  { name: "han_muc", label: "Hạn mức công nợ" },
  { name: "so_tien", label: "Số tiền (thu/nhắc)" },
  { name: "ma_thanh_toan", label: "Mã thanh toán (nội dung chuyển khoản)" },
  { name: "cua_hang", label: "Tên cửa hàng" },
  { name: "hotline", label: "Hotline" },
];
const ALLOWED = new Set(TEMPLATE_VARS.map((v) => v.name));

export const TEMPLATE_DEFS: { key: string; id: string; label: string; text: string }[] = [
  { key: "message.tpl.order_confirm", id: "order_confirm", label: "Xác nhận đơn", text: "{cua_hang} xác nhận đơn {ma_don} của {ten_khach}.\nGiao {ngay_giao} {khung_gio} tại {chi_nhanh}. Tổng: {tong}.\nCảm ơn {xung_ho} đã đặt hàng ạ. Liên hệ: {hotline}" },
  { key: "message.tpl.preparing", id: "preparing", label: "Đang soạn hàng", text: "{cua_hang}: đơn {ma_don} đang được soạn, sẽ giao {ngay_giao} {khung_gio} tại {chi_nhanh}. {xung_ho} cần đổi gì nhắn em sớm giúp ạ." },
  { key: "message.tpl.delivered", id: "delivered", label: "Đã giao hàng", text: "{cua_hang}: đơn {ma_don} đã giao tại {chi_nhanh}. Hoá đơn {so_hoa_don}, tổng {tong}, hạn thanh toán {han_thanh_toan}. Cảm ơn {xung_ho} ạ." },
  { key: "message.tpl.invoice", id: "invoice", label: "Gửi hoá đơn + QR", text: "{cua_hang} gửi {xung_ho} hoá đơn {so_hoa_don} ({tong}), hạn {han_thanh_toan}.\nChuyển khoản đúng nội dung {ma_thanh_toan} để hệ thống tự gạch nợ ạ." },
  { key: "message.tpl.paid", id: "paid", label: "Đã nhận tiền", text: "{cua_hang} đã nhận {so_tien} của {ten_khach}. Cảm ơn {xung_ho} ạ. Dư nợ còn lại: {no_con_lai}." },
  { key: "message.tpl.reminder_soon", id: "reminder_soon", label: "Nhắc nợ sắp đến hạn", text: "{cua_hang} xin nhắc {ten_khach}: khoản {so_tien} sắp đến hạn ({han_thanh_toan}). Dư nợ hiện tại {no_con_lai}. Cảm ơn {xung_ho} ạ." },
  { key: "message.tpl.reminder_overdue", id: "reminder_overdue", label: "Nhắc nợ quá hạn", text: "{cua_hang} xin nhắc {ten_khach}: khoản {so_tien} đã quá hạn ({han_thanh_toan}). {xung_ho} sắp xếp thanh toán giúp em, chuyển khoản nội dung {ma_thanh_toan}. Nếu đã chuyển rồi xin bỏ qua tin này." },
  { key: "message.tpl.reminder_late", id: "reminder_late", label: "Nhắc nợ quá hạn nặng", text: "{cua_hang} kính gửi {ten_khach}: công nợ {no_con_lai} đã quá hạn nhiều ngày (khoản gần nhất hạn {han_thanh_toan}). Rất mong {xung_ho} thanh toán sớm, liên hệ {hotline} nếu cần trao đổi." },
  { key: "message.tpl.thanks", id: "thanks", label: "Cảm ơn", text: "{cua_hang} cảm ơn {ten_khach} đã đặt hàng. Hẹn {xung_ho} đơn kế tiếp ạ." },
  { key: "message.tpl.short_stock", id: "short_stock", label: "Đơn thiếu hàng", text: "{cua_hang}: đơn {ma_don} của {ten_khach} hiện thiếu một số mặt hàng, em sẽ giao phần còn lại sau. {xung_ho} thông cảm giúp em ạ. Liên hệ: {hotline}" },
];

/** Biến dùng trong mẫu mà không nằm trong danh sách cho phép. */
export function unknownVars(text: string): string[] {
  const bad = new Set<string>();
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) if (!ALLOWED.has(m[1])) bad.add(m[1]);
  return [...bad];
}

/** Ngôn xưng mặc định khi khách chưa chọn. */
export const DEFAULT_HONORIFIC = "quý khách";
export const honorificOf = (v: string | null | undefined) => v?.trim() || DEFAULT_HONORIFIC;

/** Thay {biến}; biến chưa có giá trị bị bỏ (kèm dọn khoảng trắng thừa). {xung_ho} đứng đầu câu thì viết hoa chữ đầu ("Quý khách"). */
export function renderTemplate(text: string, vars: Record<string, string | number | null | undefined>): string {
  return text
    .replace(/\{([a-z_]+)\}/g, (_, k, off: number, all: string) => {
      if (!ALLOWED.has(k) || vars[k] == null) return "";
      const v = String(vars[k]);
      return k === "xung_ho" && (off === 0 || /(^|[.!?:]\s+|\n\s*)$/.test(all.slice(0, off))) ? v.charAt(0).toUpperCase() + v.slice(1) : v;
    })
    .replace(/[ \t]+([,.;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}
