import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Me } from "./lib/api";
import { LogoMark } from "./lib/art";
import { money } from "./lib/format";
import { cartSubtotalEst } from "./lib/quote";
import { Link, match, navigate, useLocation, useQuery, usePageMeta } from "./lib/router";
import { AuthContext, LOGGED_FLAG, ls, prefs, useAuth, useCart, useDistrict, useLive } from "./lib/store";
import { DistrictOptions } from "./lib/geo";
import { Icon, Loading, Modal } from "./ui";
import { Home } from "./pages/Home";
import { Catalog } from "./pages/Catalog";
import { ProductPage } from "./pages/Product";
import { CartPage } from "./pages/Cart";
import { CheckoutPage } from "./pages/Checkout";
import { TrackPage } from "./pages/Track";
import { ForgotPage, LoginPage, RegisterPage, ResetPage, VerifyEmailPage } from "./pages/Auth";
import { PostPage } from "./pages/Post";
import { StaticPage } from "./pages/Page";
import { GiftPage } from "./pages/Gift";
import { brandName, useSite } from "./lib/site";

// Trang ít dùng tách bundle riêng: cổng nhà cung cấp (/ncc), khách sỉ (/si), tài khoản.
const NccApp = lazy(() => import("./pages/ncc/NccShell"));
const B2bPage = lazy(() => import("./pages/B2b").then((m) => ({ default: m.B2bPage })));
const AccountPage = lazy(() => import("./pages/Account").then((m) => ({ default: m.AccountPage })));

const cleanPath = (loc: string) => loc.split("?")[0].replace(/\/+$/, "") || "/";

/** Trang con ở điện thoại dùng thanh tiêu đề có nút quay lại (thay cho logo + ô tìm kiếm) và thanh dưới riêng. */
function simpleTitle(path: string): { title: string; back: string } | null {
  if (path === "/gio-hang") return { title: "Giỏ hàng", back: "/san-pham" };
  if (path === "/thanh-toan") return { title: "Thanh toán", back: "/gio-hang" };
  if (match("/san-pham/:slug", path)) return { title: "Chi tiết sản phẩm", back: "/san-pham" };
  return null;
}

function DeliveryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const district = useDistrict();
  return (
    <Modal open={open} onClose={onClose} title="Giao đến khu vực nào?" foot={<button className="btn" onClick={onClose}>Xong</button>}>
      <p className="muted">Chọn quận/huyện để xem phí giao hàng và khung giờ phù hợp.</p>
      <div className="field">
        <label htmlFor="deliver-district">Quận/huyện</label>
        <select id="deliver-district" value={district} onChange={(e) => prefs.setDistrict(e.target.value)}>
          <option value="">Chọn quận/huyện…</option>
          <DistrictOptions />
        </select>
      </div>
    </Modal>
  );
}

function UtilBar() {
  const site = useSite();
  const { me } = useAuth();
  const tel = site?.hotline ? site.hotline.replace(/[^\d+]/g, "") : "";
  return (
    <div className="util">
      <div className="wrap util-in">
        <span>Giao trong ngày tại Hà Nội{site?.hours ? ` · Mở cửa ${site.hours}` : ""}</span>
        <div className="util-r">
          {site?.hotline && <span>Hotline <a href={`tel:${tel}`}>{site.hotline}</a></span>}
          <Link to={me ? "/tai-khoan/don-hang" : "/dang-nhap?next=/tai-khoan/don-hang"}>Theo dõi đơn</Link>
          <Link to="/si">Mua sỉ</Link>
        </div>
      </div>
    </div>
  );
}

function Header({ path }: { path: string }) {
  const cart = useCart();
  const { me } = useAuth();
  const site = useSite();
  const q = useQuery();
  const loc = useLocation();
  const district = useDistrict();
  const [term, setTerm] = useState(q.get("q") ?? "");
  const [pick, setPick] = useState(false);
  useEffect(() => { if (!loc.startsWith("/san-pham")) setTerm(""); }, [loc]);
  const count = cart.length;
  const brand = brandName(site);
  const simple = simpleTitle(path);
  return (
    <>
      <header className={`top ${simple ? "simple-route" : ""}`}>
        <div className="wrap top-in">
          <Link to="/" className="brand" aria-label={`${brand} — trang chủ`}>
            <LogoMark size={48} />
            <span className="brand-name">{brand}</span>
          </Link>
          <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); navigate(`/san-pham${term.trim() ? `?q=${encodeURIComponent(term.trim())}` : ""}`); }}>
            <input type="search" aria-label="Tìm trái cây" placeholder="Tìm táo, nho, cherry, giỏ quà…" value={term} onChange={(e) => setTerm(e.target.value)} enterKeyHint="search" />
            <button type="submit">Tìm</button>
          </form>
          <div className="top-tools">
            <button type="button" className="top-deliver" onClick={() => setPick(true)} aria-label={`Giao đến ${district || "chưa chọn khu vực"}, bấm để đổi`}>
              <Icon n="pin" size={18} />
              <span className="d-txt"><span className="d-lbl">Giao đến</span><span className="d-val">{district || "Chọn khu vực"}</span></span>
            </button>
            <Link to={me ? "/tai-khoan" : "/dang-nhap"} className="top-acct" aria-label={me ? "Tài khoản của tôi" : "Đăng nhập"}>
              <Icon n="user" size={20} />{me ? me.fullName.split(" ").slice(-1)[0] : "Đăng nhập"}
            </Link>
            <Link to="/gio-hang" className="top-cart" aria-label={`Giỏ hàng, ${count} mặt hàng`}>
              <Icon n="cart" size={22} />
              {count > 0 && <span className="count" aria-hidden="true">{count}</span>}
              <span className="c-txt" aria-hidden="true"><small>Giỏ hàng ({count})</small><strong>{money(cartSubtotalEst(cart))}</strong></span>
            </Link>
          </div>
        </div>
        {simple && (
          <div className="top-simple">
            <button type="button" className="icon-btn" aria-label="Quay lại" onClick={() => (history.length > 1 ? history.back() : navigate(simple.back))}><Icon n="chevL" size={24} /></button>
            <span className="t">{simple.title}</span>
            <Link to="/gio-hang" className="top-cart" aria-label={`Giỏ hàng, ${count} mặt hàng`} style={{ display: path === "/gio-hang" ? "none" : undefined }}>
              <Icon n="cart" size={22} />
              {count > 0 && <span className="count" aria-hidden="true">{count}</span>}
            </Link>
          </div>
        )}
      </header>
      <DeliveryModal open={pick} onClose={() => setPick(false)} />
    </>
  );
}

function TabBar({ path, hide }: { path: string; hide: boolean }) {
  const { me } = useAuth();
  const tabs = [
    { to: "/", n: "home", t: "Trang chủ", on: path === "/" },
    { to: "/san-pham", n: "grid", t: "Danh mục", on: path.startsWith("/san-pham") || path === "/gio-qua" },
    { to: me ? "/tai-khoan/don-hang" : "/dang-nhap?next=/tai-khoan/don-hang", n: "receipt", t: "Đơn hàng", on: path.startsWith("/tai-khoan/don-hang") || path.startsWith("/track") },
    { to: me ? "/tai-khoan" : "/dang-nhap", n: "user", t: "Tài khoản", on: (path.startsWith("/tai-khoan") && !path.startsWith("/tai-khoan/don-hang")) || path === "/dang-nhap" || path === "/dang-ky" },
  ];
  return (
    <nav className={`tabbar ${hide ? "hide" : ""}`} aria-label="Điều hướng nhanh">
      {tabs.map((t) => (
        <Link key={t.t} to={t.to} className={t.on ? "on" : ""} aria-current={t.on ? "page" : undefined}>
          <span className="ti"><Icon n={t.n} size={22} /></span>
          <span>{t.t}</span>
        </Link>
      ))}
    </nav>
  );
}

/** Thanh giỏ nổi (điện thoại): hiện khi giỏ có hàng, ở các trang xem hàng. */
function CartBar({ path }: { path: string }) {
  const cart = useCart();
  const show0 = cart.length > 0;
  const show = path === "/" || path === "/san-pham" || path === "/gio-qua" || path.startsWith("/bai-viet") || path.startsWith("/trang/") || path === "/tai-khoan" || path.startsWith("/tai-khoan/");
  const visible = show0 && show;
  useEffect(() => { document.body.classList.toggle("has-cartbar", visible); return () => document.body.classList.remove("has-cartbar"); }, [visible]);
  if (!visible) return null;
  return (
    <div className="cartbar">
      <span className="cb-t"><small>{cart.length} món · tạm tính</small><strong>{money(cartSubtotalEst(cart))}</strong></span>
      <Link to="/gio-hang">Xem giỏ</Link>
    </div>
  );
}

function Footer() {
  const site = useSite();
  const brand = brandName(site);
  const tel = site?.hotline ? site.hotline.replace(/[^\d+]/g, "") : "";
  const social = [site?.facebookUrl && { href: site.facebookUrl, label: "Facebook" }, site?.zaloOaUrl && { href: site.zaloOaUrl, label: "Zalo OA" }].filter(Boolean) as { href: string; label: string }[];
  const legal = site ? [site.legalName, site.taxCode && `MST ${site.taxCode}`].filter(Boolean).join(" · ") : "";
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-col">
          <span className="foot-brand"><LogoMark size={64} />{brand}</span>
          {site?.address && <span>{site.address}</span>}
          {site?.hours && <span>Mở cửa {site.hours}</span>}
          {site?.hotline && <span>Hotline <a href={`tel:${tel}`}>{site.hotline}</a></span>}
          {site?.zalo && <span>Zalo {site.zalo}</span>}
          {site?.email && <a href={`mailto:${site.email}`}>{site.email}</a>}
          {social.map((x) => <a key={x.href} href={x.href} target="_blank" rel="noopener noreferrer nofollow">{x.label}</a>)}
        </div>
        <nav className="foot-col" aria-label="Chính sách">
          <h2>Chính sách</h2>
          <ul>{(site?.footerPages ?? []).map((p) => <li key={p.slug}><Link to={`/trang/${p.slug}`}>{p.title}</Link></li>)}</ul>
        </nav>
        <nav className="foot-col" aria-label="Hỗ trợ">
          <h2>Hỗ trợ</h2>
          <ul>
            <li><Link to="/si">Khách sỉ, nhà hàng</Link></li>
            <li><Link to="/ncc">Nhà cung cấp</Link></li>
            <li><Link to="/tai-khoan/don-hang">Theo dõi đơn</Link></li>
            <li><Link to="/gio-qua">Giỏ quà biếu</Link></li>
          </ul>
        </nav>
        <div className="foot-col">
          <h2>Thanh toán</h2>
          <span>Tiền mặt khi nhận hàng (COD)</span>
          <span>Chuyển khoản VietQR</span>
        </div>
      </div>
      <div className="foot-legal">
        <div className="wrap foot-legal-in">
          <span>© {new Date().getFullYear()} {brand}{legal ? ` · ${legal}` : ""}</span>
          {site?.legalLine && <span>{site.legalLine}</span>}
        </div>
      </div>
    </footer>
  );
}

function LiveRegion() {
  const l = useLive();
  return <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" key={l.seq}>{l.msg}</div>;
}

function NotFound() {
  usePageMeta("Không tìm thấy trang");
  return (
    <div className="wrap page"><div className="state"><h1>Không tìm thấy trang</h1><p>Đường dẫn này không tồn tại hoặc đã được di chuyển.</p><Link to="/" className="btn">Về trang chủ</Link></div></div>
  );
}

function Routes(): ReactNode {
  const loc = useLocation();
  const path = cleanPath(loc);
  let m: Record<string, string> | null;
  if (path === "/") return <Home />;
  if (path === "/san-pham") return <Catalog />;
  if ((m = match("/san-pham/:slug", path))) return <ProductPage key={m.slug} slug={m.slug} />;
  if (path === "/gio-hang") return <CartPage />;
  if (path === "/thanh-toan") return <CheckoutPage />;
  if (path === "/gio-qua") return <GiftPage />;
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
  const path = cleanPath(useLocation());
  const simple = !!simpleTitle(path);
  const noTabs = simple || path.startsWith("/track");
  const hasBuybar = !!match("/san-pham/:slug", path);
  useEffect(() => {
    document.body.classList.toggle("no-tabbar", noTabs);
    document.body.classList.toggle("has-buybar", hasBuybar);
  }, [noTabs, hasBuybar]);
  return (
    <AuthContext.Provider value={ctx}>
      <a href="#main" className="skip">Bỏ qua điều hướng</a>
      <UtilBar />
      <Header path={path} />
      <main id="main" tabIndex={-1}><Suspense fallback={<div className="wrap page"><Loading /></div>}><Routes /></Suspense></main>
      <Footer />
      <CartBar path={path} />
      <TabBar path={path} hide={noTabs} />
      <LiveRegion />
    </AuthContext.Provider>
  );
}

export function App() {
  const path = useLocation().split("?")[0];
  if (path === "/ncc" || path.startsWith("/ncc/")) return <Suspense fallback={<Loading />}><NccApp /></Suspense>;
  return <ShopApp />;
}
