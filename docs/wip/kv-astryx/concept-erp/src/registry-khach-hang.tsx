// Màn concept nhóm khach-hang. Agent nhóm khach-hang chỉ sửa file này và src/pages/khach-hang/*.
import type { Page } from "./registry";
import { KhachList } from "./pages/khach-hang/list";
import { RetailDetail, LienHe } from "./pages/khach-hang/retail";
import { SiDetail } from "./pages/khach-hang/wholesale";
import { NhomList, NhomChiTiet } from "./pages/khach-hang/groups";
import { GopTrung } from "./pages/khach-hang/merge";
import { LayoutPanel } from "@astryxdesign/core/Layout";
import { Page as Pg, PageTitle, useCompact } from "./pages/khach-hang/kit";
import { PhanTich } from "./pages/khach-hang/analysis";

const G = "Khách hàng";
const Retail = ({ tab = "orders", v = "normal", id = "k5" }: { tab?: string; v?: "normal" | "anon" | "new"; id?: string }) => {
  const compact = useCompact();
  return (
  <Pg header={<PageTitle title="Khách lẻ" dep="/retail-customers (khung chi tiết) · SỬA: trang riêng /customers/:id, thu nợ và điều chỉnh điểm ngay trong chi tiết" />}
    end={compact ? undefined : <LayoutPanel hasDivider padding={0} width={300} label="Liên hệ"><LienHe /></LayoutPanel>}>
    <RetailDetail id={id} initialTab={tab} variant={v} />
  </Pg>
  );
};
const Phan = ({ si, empty }: { si?: boolean; empty?: boolean }) => (
  <Pg header={<PageTitle title={si ? "Phân tích khách sỉ" : "Phân tích khách lẻ"} dep="Tab Phân tích của chi tiết khách · MỚI: hành vi mua, kênh, top sản phẩm" />}><PhanTich si={si} empty={empty} /></Pg>
);

export const pages_khachHang: Record<string, Page> = {
  "khach-hang-danh-sach": { title: "1. Danh sách khách gộp", group: G, C: () => <KhachList /> },
  "khach-hang-danh-sach-dang-tai": { title: "1a. Danh sách: đang tải", group: G, C: () => <KhachList initialState="loading" /> },
  "khach-hang-danh-sach-rong": { title: "1b. Danh sách: rỗng", group: G, C: () => <KhachList initialState="empty" /> },
  "khach-hang-danh-sach-loi": { title: "1c. Danh sách: lỗi", group: G, C: () => <KhachList initialState="error" /> },
  "khach-hang-danh-sach-khong-quyen": { title: "1d. Danh sách: không có quyền xem nợ", group: G, C: () => <KhachList initialState="noperm" /> },
  "khach-hang-danh-sach-hang-loat": { title: "1e. Danh sách: chọn nhiều dòng, thao tác hàng loạt", group: G, C: () => <KhachList preselect={["k3", "k5", "k9"]} /> },
  "khach-hang-danh-sach-chi-tiet-le": { title: "1f. Danh sách: mở khung chi tiết khách lẻ", group: G, C: () => <KhachList openId="k5" /> },
  "khach-hang-danh-sach-chi-tiet-si": { title: "1g. Danh sách: mở khung chi tiết khách sỉ", group: G, C: () => <KhachList openId="k1" initialTab="b2b" /> },
  "khach-hang-chi-tiet-le": { title: "2. Chi tiết khách lẻ", group: G, C: () => <Retail /> },
  "khach-hang-chi-tiet-le-diem": { title: "2a. Chi tiết khách lẻ: tab Điểm", group: G, C: () => <Retail tab="points" /> },
  "khach-hang-chi-tiet-le-no": { title: "2b. Chi tiết khách lẻ: tab Công nợ", group: G, C: () => <Retail tab="debt" id="k6" /> },
  "khach-hang-chi-tiet-le-web": { title: "2c. Chi tiết khách lẻ: tab Web", group: G, C: () => <Retail tab="web" /> },
  "khach-hang-chi-tiet-le-moi": { title: "2d. Khách lẻ mới (chưa có đơn, điểm, web)", group: G, C: () => <Retail v="new" /> },
  "khach-hang-chi-tiet-le-an-danh": { title: "2e. Khách lẻ đã ẩn danh (NĐ 13)", group: G, C: () => <Retail v="anon" id="k12" /> },
  "khach-hang-chi-tiet-si": { title: "3. Chi tiết khách sỉ (công ty mẹ)", group: G, C: () => <SiDetail /> },
  "khach-hang-chi-tiet-si-chi-nhanh": { title: "3a. Khách sỉ: tab Chi nhánh giao", group: G, C: () => <SiDetail initialTab="branches" /> },
  "khach-hang-chi-tiet-si-lich-su": { title: "3b. Khách sỉ: tab Lịch sử mua", group: G, C: () => <SiDetail initialTab="history" /> },
  "khach-hang-chi-tiet-si-gia": { title: "3c. Khách sỉ: tab Giá riêng", group: G, C: () => <SiDetail initialTab="prices" /> },
  "khach-hang-chi-tiet-si-chua-chi-nhanh": { title: "3d. Khách sỉ: chưa có chi nhánh", group: G, C: () => <SiDetail initialTab="branches" state="no-branch" /> },
  "khach-hang-cong-no-si": { title: "4. Công nợ khách sỉ gom theo chi nhánh", group: G, C: () => <SiDetail initialTab="debt" /> },
  "khach-hang-cong-no-si-hoa-don": { title: "4a. Công nợ: theo hoá đơn (tích chọn gạch nợ)", group: G, C: () => <SiDetail initialTab="debt" debtMode="invoice" /> },
  "khach-hang-cong-no-si-so-no": { title: "4e. Công nợ: sổ nợ có dư sau từng dòng", group: G, C: () => <SiDetail initialTab="debt" debtMode="ledger" /> },
  "khach-hang-cong-no-si-khong-no": { title: "4b. Công nợ: khách chưa có nợ", group: G, C: () => <SiDetail initialTab="debt" state="no-debt" /> },
  "khach-hang-cong-no-si-khong-quyen": { title: "4c. Công nợ: thiếu quyền debt.view", group: G, C: () => <SiDetail initialTab="info" state="no-perm" /> },
  "khach-hang-cong-no-si-khoa-ky": { title: "4d. Công nợ: kỳ đã khoá sổ", group: G, C: () => <SiDetail initialTab="debt" state="locked" initialDialog="thu" /> },
  "khach-hang-thu-tien": { title: "5. Hộp thoại Thu tiền", group: G, C: () => <SiDetail initialTab="debt" initialDialog="thu" /> },
  "khach-hang-dieu-chinh": { title: "5a. Hộp thoại Điều chỉnh công nợ", group: G, C: () => <SiDetail initialTab="debt" initialDialog="adj" /> },
  "khach-hang-qr": { title: "5b. Hộp thoại Tạo QR thu nợ", group: G, C: () => <SiDetail initialTab="debt" initialDialog="qr" /> },
  "khach-hang-them-khach": { title: "6. Thêm khách lẻ (báo trùng SĐT)", group: G, C: () => <KhachList initialDialog="add" dupDemo /> },
  "khach-hang-them-khach-si": { title: "6a. Thêm khách sỉ (vượt ngưỡng hạn mức)", group: G, C: () => <KhachList initialDialog="add-si" /> },
  "khach-hang-nhap": { title: "7. Nhập khách từ Excel", group: G, C: () => <KhachList initialDialog="nhap" /> },
  "khach-hang-xuat": { title: "7a. Xuất danh sách khách", group: G, C: () => <KhachList initialDialog="xuat" /> },
  "khach-hang-cot": { title: "7b. Chọn cột hiển thị", group: G, C: () => <KhachList initialDialog="cot" /> },
  "khach-hang-nhom": { title: "8. Nhóm khách hàng", group: G, C: () => <NhomList /> },
  "khach-hang-nhom-rong": { title: "8a. Nhóm khách: chưa có nhóm tự động", group: G, C: () => <NhomList empty /> },
  "khach-hang-nhom-tao": { title: "9. Tạo nhóm khách (điều kiện tự động)", group: G, C: () => <NhomList initialDialog /> },
  "khach-hang-nhom-tao-loi": { title: "9a. Tạo nhóm: lỗi trường", group: G, C: () => <NhomList initialDialog dialogErrors /> },
  "khach-hang-nhom-chi-tiet": { title: "10. Chi tiết nhóm khách", group: G, C: () => <NhomChiTiet /> },
  "khach-hang-gop-trung": { title: "11. Gộp khách trùng", group: G, C: () => <GopTrung /> },
  "khach-hang-gop-trung-chan": { title: "11a. Gộp khách trùng: bị chặn vì còn nợ", group: G, C: () => <GopTrung initialIndex={2} swapped /> },
  "khach-hang-gop-trung-rong": { title: "11b. Gộp khách trùng: không có trùng", group: G, C: () => <GopTrung empty /> },
  "khach-hang-phan-tich": { title: "12. Phân tích khách sỉ", group: G, C: () => <Phan si /> },
  "khach-hang-phan-tich-le": { title: "12a. Phân tích khách lẻ", group: G, C: () => <Phan /> },
  "khach-hang-phan-tich-rong": { title: "12b. Phân tích: chưa đủ dữ liệu", group: G, C: () => <Phan empty /> },
};
