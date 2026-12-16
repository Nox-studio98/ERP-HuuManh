import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { Button } from "@astryxdesign/core/Button";
import { api, type Me } from "./lib/api";
import { match, useLocation, usePageMeta } from "./lib/router";
import { AuthContext, LOGGED_FLAG, ls, useLive } from "./lib/store";
import { Empty, Page, ShopFrame } from "./kit";
import { Home } from "./pages/Home";
import { SkArticle, SkAuthSplit, SkCartPage, SkFormPage, SkListPage, SkOrder, SkPage, SkProductPage } from "./kit-skeleton";
const Catalog = lazy(() => import("./pages/Catalog").then((m) => ({ default: m.Catalog })));
const ProductPage = lazy(() => import("./pages/Product").then((m) => ({ default: m.ProductPage })));
const CartPage = lazy(() => import("./pages/Cart").then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import("./pages/Checkout").then((m) => ({ default: m.CheckoutPage })));
const TrackPage = lazy(() => import("./pages/Track").then((m) => ({ default: m.TrackPage })));
const AuthPages = lazy(() => import("./pages/Auth"));
const LoginPage = () => <AuthPages which="login" />;
const RegisterPage = () => <AuthPages which="register" />;
const ForgotPage = () => <AuthPages which="forgot" />;
const ResetPage = () => <AuthPages which="reset" />;
const VerifyEmailPage = () => <AuthPages which="verify" />;
const PostPage = lazy(() => import("./pages/Post").then((m) => ({ default: m.PostPage })));
const StaticPage = lazy(() => import("./pages/Page").then((m) => ({ default: m.StaticPage })));

// Trang ít dùng tách bundle riêng: cổng nhà cung cấp (/ncc), khách sỉ (/si), tài khoản.
const NccApp = lazy(() => import("./pages/ncc/NccShell"));
const B2bPage = lazy(() => import("./pages/B2b").then((m) => ({ default: m.B2bPage })));
const AccountPage = lazy(() => import("./pages/Account").then((m) => ({ default: m.AccountPage })));

const I18n = lazy(() => import("./i18n"));

const cleanPath = (loc: string) => loc.split("?")[0].replace(/\/+$/, "") || "/";

function LiveRegion() {
  const l = useLive();
  return <VisuallyHidden><div role="status" aria-live="polite" aria-atomic="true" key={l.seq}>{l.msg}</div></VisuallyHidden>;
}

function NotFound() {
  usePageMeta("Không tìm thấy trang");
  return <Page><Empty title="Không tìm thấy trang" actions={<Button label="Về trang chủ" variant="primary" href="/" />}>Đường dẫn này không tồn tại hoặc đã được di chuyển.</Empty></Page>;
}

function fallbackFor(path: string): ReactNode {
  if (path === "/gio-hang") return <SkCartPage />;
  if (path === "/thanh-toan" || path === "/si") return <SkFormPage />;
  if (path === "/dang-nhap" || path === "/dang-ky") return <SkAuthSplit />;
  if (path.startsWith("/san-pham/")) return <SkProductPage />;
  if (path.startsWith("/track/")) return <Page width={1100}><SkOrder /></Page>;
  if (path.startsWith("/tai-khoan")) return <SkListPage label="Đang tải tài khoản" />;
  if (path.startsWith("/bai-viet/") || path.startsWith("/trang/")) return <SkArticle />;
  return <SkPage />;
}

function Routes(): ReactNode {
  const loc = useLocation();
  const path = cleanPath(loc);
  if (path === "/") return <Home />;
  // Catalog, sản phẩm, bài viết, trang tĩnh không cần nhãn dịch của Astryx: bỏ qua I18n cho nhẹ.
  const light = path === "/san-pham" || path.startsWith("/san-pham/") || path.startsWith("/bai-viet/") || path.startsWith("/trang/");
  const routes = <OtherRoutes path={path} />;
  return <Suspense fallback={fallbackFor(path)}>{light ? routes : <I18n>{routes}</I18n>}</Suspense>;
}

function OtherRoutes({ path }: { path: string }): ReactNode {
  let m: Record<string, string> | null;
  if (path === "/san-pham") return <Catalog />;
  if ((m = match("/san-pham/:slug", path))) return <ProductPage key={m.slug} slug={m.slug} />;
  if (path === "/gio-hang") return <CartPage />;
  if (path === "/thanh-toan") return <CheckoutPage />;
  if ((m = match("/track/:token", path))) return <TrackPage key={m.token} token={m.token} />;
  if (path === "/dang-nhap") return <LoginPage />;
  if (path === "/dang-ky") return <RegisterPage />;
  if (path === "/quen-mat-khau") return <ForgotPage />;
  if (path === "/reset-password") return <ResetPage />;
  if (path === "/verify-email") return <VerifyEmailPage />;
  if (path === "/si") return <B2bPage />;
  if ((m = match("/bai-viet/:slug", path))) return <PostPage key={m.slug} slug={m.slug} />;
  if ((m = match("/trang/:slug", path))) return <StaticPage key={m.slug} slug={m.slug} />;
  if (path === "/tai-khoan" || path.startsWith("/tai-khoan/")) return <AccountPage path={path} />;
  return <NotFound />;
}

function ShopApp() {
  const [me, setMeState] = useState<Me | null>(null);
  const [ready, setReady] = useState(!ls.get(LOGGED_FLAG));
  const setMe = useCallback((m: Me | null) => { setMeState(m); if (m) ls.set(LOGGED_FLAG, "1"); else ls.del(LOGGED_FLAG); setReady(true); }, []);
  const refresh = useCallback(async () => {
    try { const m = await api<Me>("/me"); setMe(m); return m; } catch { setMe(null); return null; }
  }, [setMe]);
  useEffect(() => { if (ls.get(LOGGED_FLAG)) void refresh(); }, [refresh]);
  const ctx = useMemo(() => ({ me, ready, setMe, refresh }), [me, ready, setMe, refresh]);
  return (
    <AuthContext.Provider value={ctx}>
      <ShopFrame>
        <Suspense fallback={<SkPage />}><Routes /></Suspense>
      </ShopFrame>
      <LiveRegion />
    </AuthContext.Provider>
  );
}

export function App() {
  const path = useLocation().split("?")[0];
  if (path === "/ncc" || path.startsWith("/ncc/")) return <Suspense fallback={<SkListPage label="Đang tải cổng nhà cung cấp" />}><I18n><NccApp /></I18n></Suspense>;
  return <ShopApp />;
}
