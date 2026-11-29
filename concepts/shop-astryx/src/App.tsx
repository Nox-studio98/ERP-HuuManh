import {lazy, Suspense, type ReactNode} from 'react';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Center} from '@astryxdesign/core/Center';
import {match, usePath} from './router';
import {Shop} from './shell';
import {IndexPage, type Entry} from './pages/Index';

const Home = lazy(() => import('./pages/Home').then(m => ({default: m.Home})));
const Catalog = lazy(() => import('./pages/Catalog').then(m => ({default: m.Catalog})));
const ProductPage = lazy(() => import('./pages/Product').then(m => ({default: m.ProductPage})));
const CartPage = lazy(() => import('./pages/Cart').then(m => ({default: m.CartPage})));
const CheckoutPage = lazy(() => import('./pages/Checkout').then(m => ({default: m.CheckoutPage})));
const SuccessPage = lazy(() => import('./pages/Order').then(m => ({default: m.SuccessPage})));
const TrackPage = lazy(() => import('./pages/Order').then(m => ({default: m.TrackPage})));
const VietQrPage = lazy(() => import('./pages/Order').then(m => ({default: m.VietQrPage})));
const ForgotPage = lazy(() => import('./pages/Auth').then(m => ({default: m.ForgotPage})));
const LoginPage = lazy(() => import('./pages/Auth').then(m => ({default: m.LoginPage})));
const RegisterPage = lazy(() => import('./pages/Auth').then(m => ({default: m.RegisterPage})));
const ResetPage = lazy(() => import('./pages/Auth').then(m => ({default: m.ResetPage})));
const VerifyPage = lazy(() => import('./pages/Auth').then(m => ({default: m.VerifyPage})));
const AccountPage = lazy(() => import('./pages/Account').then(m => ({default: m.AccountPage})));
const ContactPage = lazy(() => import('./pages/Static').then(m => ({default: m.ContactPage})));
const ErrorState = lazy(() => import('./pages/Static').then(m => ({default: m.ErrorState})));
const GiftDetail = lazy(() => import('./pages/Static').then(m => ({default: m.GiftDetail})));
const GiftList = lazy(() => import('./pages/Static').then(m => ({default: m.GiftList})));
const LoadingState = lazy(() => import('./pages/Static').then(m => ({default: m.LoadingState})));
const NotFound = lazy(() => import('./pages/Static').then(m => ({default: m.NotFound})));
const PostPage = lazy(() => import('./pages/Static').then(m => ({default: m.PostPage})));
const B2bLanding = lazy(() => import('./pages/B2b').then(m => ({default: m.B2bLanding})));
const B2bOrder = lazy(() => import('./pages/B2b').then(m => ({default: m.B2bOrder})));
const B2bRegister = lazy(() => import('./pages/B2b').then(m => ({default: m.B2bRegister})));
const NccDetail = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccDetail})));
const NccDebt = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccDebt})));
const NccPayments = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccPayments})));
const NccFrame = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccFrame})));
const NccLogin = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccLogin})));
const NccOrders = lazy(() => import('./pages/Ncc').then(m => ({default: m.NccOrders})));

type Route = Entry & {pattern: string; el: (p: Record<string, string>) => ReactNode; shell?: 'ncc'};
export const ROUTES: Route[] = [
  {group: 'A', title: 'Trang chủ', pattern: '/trang-chu', sample: '/trang-chu', el: () => <Home />},
  {group: 'A', title: 'Danh mục sản phẩm (lọc, sắp xếp)', pattern: '/san-pham', sample: '/san-pham', el: () => <Catalog />},
  {group: 'A', title: 'Danh mục: không tìm thấy', pattern: '/san-pham-khong-co', sample: '/san-pham-khong-co', el: () => <Catalog key="x" empty />},
  {group: 'A', title: 'Chi tiết sản phẩm (cân theo ký)', pattern: '/san-pham/:slug', sample: '/san-pham/tao-envy-new-zealand', el: p => <ProductPage slug={p.slug} />},
  {group: 'A', title: 'Chi tiết sản phẩm: hết hàng', pattern: '/het-hang', sample: '/san-pham/le-nam-phi', el: () => <ProductPage slug="le-nam-phi" />},
  {group: 'A', title: 'Giỏ hàng', pattern: '/gio-hang', sample: '/gio-hang', el: () => <CartPage />},
  {group: 'A', title: 'Giỏ hàng trống', pattern: '/gio-hang-trong', sample: '/gio-hang-trong', el: () => <CartPage empty />},
  {group: 'A', title: 'Thanh toán nhiều bước', pattern: '/thanh-toan', sample: '/thanh-toan', el: () => <CheckoutPage />},
  {group: 'A', title: 'Thanh toán: bước giờ giao', pattern: '/thanh-toan-gio', sample: '/thanh-toan?b=1', el: () => <CheckoutPage />},
  {group: 'A', title: 'Thanh toán: khu vực không hỗ trợ', pattern: '/thanh-toan-khu-vuc', sample: '/thanh-toan?loi=khu-vuc', el: () => <CheckoutPage />},
  {group: 'A', title: 'Thanh toán: vượt hạn mức COD', pattern: '/thanh-toan-cod', sample: '/thanh-toan?loi=cod', el: () => <CheckoutPage />},
  {group: 'A', title: 'Thanh toán: xác nhận đơn', pattern: '/thanh-toan-xac-nhan', sample: '/thanh-toan?b=3', el: () => <CheckoutPage />},
  {group: 'A', title: 'Chờ chuyển khoản VietQR', pattern: '/dat-hang/vietqr', sample: '/dat-hang/vietqr', el: () => <VietQrPage />},
  {group: 'A', title: 'Đặt hàng thành công', pattern: '/dat-hang/thanh-cong', sample: '/dat-hang/thanh-cong', el: () => <SuccessPage />},
  {group: 'A', title: 'Theo dõi đơn (cân thực tế)', pattern: '/track/:token', sample: '/track/k9x2-demo', el: p => <TrackPage token={p.token} />},
  {group: 'B', title: 'Đăng nhập', pattern: '/dang-nhap', sample: '/dang-nhap', el: () => <LoginPage />},
  {group: 'B', title: 'Đăng ký (đồng ý NĐ13)', pattern: '/dang-ky', sample: '/dang-ky', el: () => <RegisterPage />},
  {group: 'B', title: 'Quên mật khẩu', pattern: '/quen-mat-khau', sample: '/quen-mat-khau', el: () => <ForgotPage />},
  {group: 'B', title: 'Đặt lại mật khẩu', pattern: '/dat-lai-mat-khau', sample: '/dat-lai-mat-khau', el: () => <ResetPage />},
  {group: 'B', title: 'Xác thực email', pattern: '/xac-thuc-email', sample: '/xac-thuc-email', el: () => <VerifyPage />},
  {group: 'B', title: 'Tài khoản: tổng quan', pattern: '/tai-khoan', sample: '/tai-khoan', el: () => <AccountPage tab="tong-quan" />},
  {group: 'B', title: 'Tài khoản: đơn hàng', pattern: '/tai-khoan/don-hang', sample: '/tai-khoan/don-hang', el: () => <AccountPage tab="don-hang" />},
  {group: 'B', title: 'Tài khoản: chi tiết đơn', pattern: '/tai-khoan/don-hang/:code', sample: '/tai-khoan/don-hang/RHH-241129-018', el: p => <AccountPage tab="don-hang" code={p.code} />},
  {group: 'B', title: 'Tài khoản: địa chỉ', pattern: '/tai-khoan/dia-chi', sample: '/tai-khoan/dia-chi', el: () => <AccountPage tab="dia-chi" />},
  {group: 'B', title: 'Tài khoản: điểm tích luỹ', pattern: '/tai-khoan/diem', sample: '/tai-khoan/diem', el: () => <AccountPage tab="diem" />},
  {group: 'B', title: 'Tài khoản: thông tin, xoá tài khoản', pattern: '/tai-khoan/ho-so', sample: '/tai-khoan/ho-so', el: () => <AccountPage tab="ho-so" />},
  {group: 'C', title: 'Giỏ quà (danh sách)', pattern: '/gio-qua', sample: '/gio-qua', el: () => <GiftList />},
  {group: 'C', title: 'Giỏ quà (chi tiết thành phần)', pattern: '/gio-qua/:slug', sample: '/gio-qua/gio-qua-an-nhien', el: p => <GiftDetail slug={p.slug} />},
  {group: 'C', title: 'Chính sách giao hàng', pattern: '/bai-viet/:slug', sample: '/bai-viet/giao-hang', el: p => <PostPage slug={p.slug} />},
  {group: 'C', title: 'Chính sách đổi trả', pattern: '/bai-viet-doi-tra', sample: '/bai-viet/doi-tra', el: () => <PostPage slug="doi-tra" />},
  {group: 'C', title: 'Liên hệ', pattern: '/lien-he', sample: '/lien-he', el: () => <ContactPage />},
  {group: 'C', title: 'Trang 404', pattern: '/khong-tim-thay', sample: '/khong-tim-thay', el: () => <NotFound />},
  {group: 'C', title: 'Trạng thái lỗi', pattern: '/trang-thai/loi', sample: '/trang-thai/loi', el: () => <ErrorState />},
  {group: 'C', title: 'Trạng thái đang tải', pattern: '/trang-thai/dang-tai', sample: '/trang-thai/dang-tai', el: () => <LoadingState />},
  {group: 'D', title: 'Trang /si (giới thiệu)', pattern: '/si', sample: '/si', el: () => <B2bLanding />},
  {group: 'D', title: 'Đăng ký khách sỉ', pattern: '/si/dang-ky', sample: '/si/dang-ky', el: () => <B2bRegister />},
  {group: 'D', title: 'Đặt hàng sỉ, công nợ', pattern: '/si/dat-hang', sample: '/si/dat-hang', el: () => <B2bOrder />},
  {group: 'D', title: 'Lịch sử đơn sỉ', pattern: '/si/lich-su', sample: '/si/lich-su', el: () => <B2bOrder tab="lich-su" />},
  {group: 'D', title: 'Cổng NCC: đăng nhập', pattern: '/ncc/dang-nhap', sample: '/ncc/dang-nhap', el: () => <NccLogin />, shell: 'ncc'},
  {group: 'D', title: 'Cổng NCC: danh sách đơn', pattern: '/ncc', sample: '/ncc', el: () => <NccOrders />, shell: 'ncc'},
  {group: 'D', title: 'Cổng NCC: công nợ', pattern: '/ncc/cong-no', sample: '/ncc/cong-no', el: () => <NccDebt />, shell: 'ncc'},
  {group: 'D', title: 'Cổng NCC: thanh toán', pattern: '/ncc/thanh-toan', sample: '/ncc/thanh-toan', el: () => <NccPayments />, shell: 'ncc'},
  {group: 'D', title: 'Cổng NCC: chi tiết, xác nhận', pattern: '/ncc/don/:code', sample: '/ncc/don/PO-2611-014', el: p => <NccDetail code={p.code} />, shell: 'ncc'},
];

const Wait = ({children}: {children: ReactNode}) => <Suspense fallback={<Center axis="both" minHeight="60dvh"><Spinner size="lg" /></Center>}>{children}</Suspense>;

export function App() {
  const path = usePath();
  if (path === '/') return <Shop><IndexPage entries={ROUTES} /></Shop>;
  for (const r of ROUTES) {
    const m = match(r.pattern, path);
    if (m) return r.shell === 'ncc' ? <NccFrame><Wait>{r.el(m)}</Wait></NccFrame> : <Shop><Wait>{r.el(m)}</Wait></Shop>;
  }
  return <Shop><Wait><NotFound /></Wait></Shop>;
}
