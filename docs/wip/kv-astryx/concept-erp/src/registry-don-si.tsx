// Màn concept nhóm don-si. Agent nhóm don-si chỉ sửa file này và src/pages/don-si/*.
import type { Page } from "./registry";
import { DanhSach, DanhSachRong, DanhSachTai, DanhSachLoi, DanhSachKhongQuyen } from "./pages/don-si/danh-sach";
import { ChiTiet, ChiTietBiChan, ChiTietChoHang, ChiTietHuy } from "./pages/don-si/chi-tiet";
import { TaoDon, HanMuc } from "./pages/don-si/tao-don";
import { NguonDon } from "./pages/don-si/nguon-don";
import { DonLap } from "./pages/don-si/don-lap";
import { NhapLoat1, NhapLoat2, NhapLoat2Duyet, QuyChuan, LoDaNhap } from "./pages/don-si/nhap-loat";
import { SoanGiao, PhieuGiao, MauIn } from "./pages/don-si/giao-hang";
import { HoaDon, MauPdf, CongNo, ThuNoQR, BangKe } from "./pages/don-si/tai-chinh";
import { TraHang, TraHangKhoa, TraHangQua, HdDieuChinh } from "./pages/don-si/tra-hang";
import { ZaloSheet, CaiDatMau } from "./pages/don-si/zalo";
const G = "Bán sỉ";
export const pages_donSi: Record<string, Page> = {
  "don-si-danh-sach": { title: "Danh sách đơn sỉ", group: G, C: DanhSach },
  "don-si-danh-sach-rong": { title: "Danh sách đơn sỉ (rỗng)", group: G, C: DanhSachRong },
  "don-si-danh-sach-tai": { title: "Danh sách đơn sỉ (đang tải)", group: G, C: DanhSachTai },
  "don-si-danh-sach-loi": { title: "Danh sách đơn sỉ (lỗi)", group: G, C: DanhSachLoi },
  "don-si-danh-sach-khong-quyen": { title: "Danh sách đơn sỉ (không có b2b.write)", group: G, C: DanhSachKhongQuyen },
  "don-si-chi-tiet": { title: "Chi tiết đơn sỉ", group: G, C: ChiTiet },
  "don-si-chi-tiet-bi-chan": { title: "Chi tiết đơn (bị chặn công nợ)", group: G, C: ChiTietBiChan },
  "don-si-chi-tiet-cho-hang": { title: "Chi tiết đơn (chờ hàng về)", group: G, C: ChiTietChoHang },
  "don-si-chi-tiet-huy": { title: "Chi tiết đơn (đã huỷ)", group: G, C: ChiTietHuy },
  "don-si-tao-don": { title: "Tạo / sửa đơn sỉ", group: G, C: TaoDon },
  "don-si-han-muc": { title: "Hộp thoại vượt hạn mức", group: G, C: HanMuc },
  "don-si-nguon-don": { title: "Tạo đơn từ báo giá / sao chép / đơn lặp", group: G, C: NguonDon },
  "don-si-don-lap": { title: "Đơn lặp", group: G, C: DonLap },
  "don-si-nhap-loat-1": { title: "Nhập hàng loạt: chọn nguồn", group: G, C: NhapLoat1 },
  "don-si-nhap-loat-2": { title: "Nhập hàng loạt: khớp tên & duyệt ô", group: G, C: NhapLoat2 },
  "don-si-nhap-loat-2-duyet": { title: "Nhập hàng loạt: đã duyệt, sẵn sàng tạo", group: G, C: NhapLoat2Duyet },
  "don-si-nhap-loat-quy-chuan": { title: "Quy chuẩn tên gọi", group: G, C: QuyChuan },
  "don-si-nhap-loat-lo": { title: "Lô đã nhập", group: G, C: LoDaNhap },
  "don-si-soan-giao": { title: "Soạn & giao", group: G, C: SoanGiao },
  "don-si-phieu-giao": { title: "Phiếu soạn / giao", group: G, C: PhieuGiao },
  "don-si-mau-in": { title: "Mẫu in phiếu soạn, phiếu giao", group: G, C: MauIn },
  "don-si-hoa-don": { title: "Hoá đơn sỉ", group: G, C: HoaDon },
  "don-si-mau-pdf": { title: "Mẫu PDF hoá đơn", group: G, C: MauPdf },
  "don-si-cong-no": { title: "Công nợ công ty mẹ", group: G, C: CongNo },
  "don-si-thu-no-qr": { title: "Thu nợ QR nhiều hoá đơn", group: G, C: ThuNoQR },
  "don-si-bang-ke": { title: "Bảng kê cuối tháng (đề xuất, chờ duyệt)", group: G, C: BangKe },
  "don-si-tra-hang": { title: "Trả hàng sỉ", group: G, C: TraHang },
  "don-si-tra-hang-khoa": { title: "Trả hàng sỉ (kỳ đã khoá)", group: G, C: TraHangKhoa },
  "don-si-tra-hang-qua": { title: "Trả hàng sỉ (quá số đã giao)", group: G, C: TraHangQua },
  "don-si-hd-dieu-chinh": { title: "Hoá đơn điều chỉnh", group: G, C: HdDieuChinh },
  "don-si-zalo": { title: "Gửi tin Zalo", group: G, C: ZaloSheet },
  "don-si-mau-tin": { title: "Cài đặt mẫu tin (đề xuất, chờ duyệt)", group: G, C: CaiDatMau },
};
