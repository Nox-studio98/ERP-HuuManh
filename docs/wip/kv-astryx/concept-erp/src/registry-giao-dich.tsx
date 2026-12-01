// Màn concept nhóm giao-dich. Agent nhóm giao-dich chỉ sửa file này và src/pages/giao-dich/*.
import type { Page } from "./registry";
import { NhapHangList } from "./pages/giao-dich/nhap-hang";
import { TaoPhieu, TaoPhieuDx } from "./pages/giao-dich/tao-phieu";
import { ChiPhi, DatHang, TraHang, TraHangTao } from "./pages/giao-dich/chi-phi-dat-hang";
import { HoaDonDauVao, XacNhanHoaDon, MuaDichVu, VatNhap } from "./pages/giao-dich/hoa-don-dich-vu";
import { NccList, NccChiTiet, ThanhToanNcc, CongNcc, DienThoai } from "./pages/giao-dich/ncc";
const G = "Giao dịch & NCC";
export const pages_giaoDich: Record<string, Page> = {
  "giao-dich-nhap-hang": { title: "Nhập hàng: danh sách phiếu", group: G, C: () => <NhapHangList /> },
  "giao-dich-tao-phieu": { title: "Tạo phiếu nhập: bảng sửa tại chỗ", group: G, C: TaoPhieu },
  "giao-dich-tao-phieu-de-xuat": { title: "Tạo phiếu nhập (đề xuất, chờ duyệt)", group: G, C: TaoPhieuDx },
  "giao-dich-nhap-hang-rong": { title: "Nhập hàng: chưa có phiếu (rỗng)", group: G, C: () => <NhapHangList initial="empty" /> },
  "giao-dich-nhap-hang-loi": { title: "Nhập hàng: lỗi tải", group: G, C: () => <NhapHangList initial="error" /> },
  "giao-dich-chi-phi-nhap": { title: "Chi phí nhập hàng (đề xuất, chờ duyệt)", group: G, C: ChiPhi },
  "giao-dich-dat-hang-nhap": { title: "Đặt hàng nhập (PO)", group: G, C: DatHang },
  "giao-dich-tra-hang-nhap": { title: "Trả hàng nhập: danh sách", group: G, C: TraHang },
  "giao-dich-tra-hang-tao": { title: "Trả hàng nhập: tạo phiếu", group: G, C: TraHangTao },
  "giao-dich-hoa-don-dau-vao": { title: "Hoá đơn đầu vào (đề xuất, chờ duyệt)", group: G, C: HoaDonDauVao },
  "giao-dich-hoa-don-xac-nhan": { title: "Hoá đơn đầu vào: xác nhận dữ liệu (đề xuất, chờ duyệt)", group: G, C: XacNhanHoaDon },
  "giao-dich-mua-dich-vu": { title: "Mua dịch vụ (đề xuất, chờ duyệt)", group: G, C: MuaDichVu },
  "giao-dich-vat-nhap": { title: "VAT nhập hàng (đề xuất, chờ duyệt)", group: G, C: VatNhap },
  "giao-dich-ncc": { title: "Nhà cung cấp: danh sách", group: G, C: () => <NccList /> },
  "giao-dich-ncc-rong": { title: "Nhà cung cấp: rỗng", group: G, C: () => <NccList initial="empty" /> },
  "giao-dich-ncc-khong-quyen": { title: "Nhà cung cấp: không có quyền công nợ", group: G, C: () => <NccList initial="noperm" /> },
  "giao-dich-ncc-chi-tiet": { title: "Nhà cung cấp: chi tiết nhiều tab", group: G, C: () => <NccChiTiet /> },
  "giao-dich-ncc-cong-no": { title: "Nhà cung cấp: tab Công nợ", group: G, C: () => <NccChiTiet tab0="no" /> },
  "giao-dich-thanh-toan-ncc": { title: "Thanh toán công nợ NCC + VietQR", group: G, C: ThanhToanNcc },
  "giao-dich-cong-ncc": { title: "Cổng NCC (website /ncc)", group: G, C: CongNcc },
  "giao-dich-dien-thoai": { title: "Bản điện thoại nhập hàng và NCC", group: G, C: DienThoai },
};
