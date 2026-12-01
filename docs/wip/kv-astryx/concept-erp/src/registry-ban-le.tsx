// Màn concept nhóm ban-le. Agent nhóm ban-le chỉ sửa file này và src/pages/ban-le/*.
import type { Page } from "./registry";
import { BanNhanh, BanThuong } from "./pages/ban-le/pos";
import { CanKy, KhuyenMai, ThanhToan, VietQr, GiaoHang, ThemNhanh } from "./pages/ban-le/dialogs";
import { HoaDonDs, HoaDonTimNangCao, HoaDonHangLoat } from "./pages/ban-le/hoadon-list";
import { ChiTietPage } from "./pages/ban-le/hoadon-detail";
import { HuyHoaDon, DieuChinh, TraHang, QrThuNo } from "./pages/ban-le/hoadon-actions";
import { MoDongCa, ThuChiKet, SoQuy } from "./pages/ban-le/ca-quy";
import { P1, P2, P3, P4, P5, P6 } from "./pages/ban-le/mobile";
const G = "Bán lẻ";
export const pages_banLe: Record<string, Page> = {
  "ban-le-ban-nhanh": { title: "Bán hàng — Bán nhanh", group: G, C: BanNhanh },
  "ban-le-ban-thuong": { title: "Bán hàng — Bán thường (lưới ảnh)", group: G, C: BanThuong },
  "ban-le-can-ky": { title: "Cân ký (hộp thoại)", group: G, C: CanKy },
  "ban-le-khuyen-mai": { title: "Giảm giá & khuyến mãi", group: G, C: KhuyenMai },
  "ban-le-thanh-toan": { title: "Thanh toán nhiều phương thức", group: G, C: ThanhToan },
  "ban-le-vietqr": { title: "Thanh toán VietQR chờ xác nhận", group: G, C: VietQr },
  "ban-le-giao-hang": { title: "Bán giao hàng", group: G, C: GiaoHang },
  "ban-le-them-nhanh": { title: "Thêm nhanh khách / hàng", group: G, C: ThemNhanh },
  "ban-le-hoa-don": { title: "Hoá đơn — danh sách", group: G, C: HoaDonDs },
  "ban-le-hoa-don-tim-nang-cao": { title: "Hoá đơn — tìm nâng cao", group: G, C: HoaDonTimNangCao },
  "ban-le-hoa-don-chi-tiet": { title: "Hoá đơn — chi tiết 3 tab", group: G, C: ChiTietPage },
  "ban-le-hoa-don-hang-loat": { title: "Hoá đơn — thao tác hàng loạt", group: G, C: HoaDonHangLoat },
  "ban-le-huy-hoa-don": { title: "Huỷ hoá đơn", group: G, C: HuyHoaDon },
  "ban-le-dieu-chinh": { title: "Điều chỉnh hoá đơn", group: G, C: DieuChinh },
  "ban-le-tra-hang": { title: "Trả hàng một phần", group: G, C: TraHang },
  "ban-le-qr-thu-no": { title: "Tạo QR thu nợ trên hoá đơn", group: G, C: QrThuNo },
  "ban-le-mo-dong-ca": { title: "Mở ca (đếm mệnh giá)", group: G, C: () => <MoDongCa initial="mo" /> },
  "ban-le-dong-ca": { title: "Đóng ca & kiểm két", group: G, C: () => <MoDongCa initial="dong" /> },
  "ban-le-thu-chi-ket": { title: "Thu/chi két trong ca (đề xuất, chờ duyệt)", group: G, C: ThuChiKet },
  "ban-le-so-quy": { title: "Sổ quỹ", group: G, C: SoQuy },
  "ban-le-p1-chon-nhieu": { title: "Điện thoại — Bán chọn nhiều", group: G, C: P1 },
  "ban-le-p2-gio-hang": { title: "Điện thoại — Giỏ / hoá đơn đang lập", group: G, C: P2 },
  "ban-le-p3-thanh-toan": { title: "Điện thoại — Thanh toán", group: G, C: P3 },
  "ban-le-p4-ds-hoa-don": { title: "Điện thoại — Danh sách hoá đơn", group: G, C: P4 },
  "ban-le-p5-chi-tiet": { title: "Điện thoại — Chi tiết hoá đơn + chia sẻ", group: G, C: P5 },
  "ban-le-p6-ca": { title: "Điện thoại — Mở/đóng ca", group: G, C: P6 },
};
