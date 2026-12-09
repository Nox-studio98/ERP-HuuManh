import { Fragment, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth, loadMe, logout, useCan } from "./store";
import { navigate, onLink, usePath, useSearch } from "./router";
import { Toaster } from "./components/toast";
import { ConfirmHost } from "./components/confirm";
import { Badge, Button, EmptyState, Sheet, Spinner } from "./components/ui";
import { useQueue, syncQueue } from "./offline";
import { get } from "./api";
import { ROLES } from "./format";
import { PushToggle } from "./components/PushToggle";
import { ChangePasswordSheet, CommandPalette, NotificationBell, SearchButtons, ShiftIndicator, UserMenu, useCommandK, type CmdScreen } from "./components/shell";
import Login, { ChangePassword } from "./screens/Login";
import { Apple, BadgePercent, FileInput, Inbox, SlidersHorizontal, PackagePlus, Receipt, Undo2, BarChart3, Boxes, CalendarDays, CalendarRange, CheckSquare, CircleCheck, ClipboardList, Clock, Coins, Download, FileSpreadsheet, FileText, Globe, HandCoins, History, IdCard, KeyRound, Landmark, LayoutDashboard, Lightbulb, LineChart, LogOut, MapPin, Package, Percent, PieChart, Plug, QrCode, ReceiptText, Settings as SettingsIc, ShoppingBag, ShoppingCart, Store, Table2, Tag, TrendingUp, Truck, Upload, User, UserCircle, UserCog, Users as UsersIc, Wallet, Layers, PanelLeft } from "lucide-react";
import { Badge as AxBadge } from "@astryxdesign/core/Badge";
import { AppShell } from "@astryxdesign/core/AppShell";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { TabList, Tab } from "@astryxdesign/core/TabList";

const Dashboard = lazy(() => import("./screens/Dashboard"));
const Pos = lazy(() => import("./screens/Pos"));
const ShiftClose = lazy(() => import("./screens/ShiftClose"));
const ShiftHistory = lazy(() => import("./screens/ShiftHistory"));
const DailyReport = lazy(() => import("./screens/DailyReport"));
const Orders = lazy(() => import("./screens/Orders"));
const Inventory = lazy(() => import("./screens/Inventory"));
const Products = lazy(() => import("./screens/hh/ProductsAx"));
const Import = lazy(() => import("./screens/Import"));
const Prices = lazy(() => import("./screens/hh/PricesAx"));
const Finance = lazy(() => import("./screens/Finance"));
const Sepay = lazy(() => import("./screens/Sepay"));
const Reports = lazy(() => import("./screens/Reports"));
const Approvals = lazy(() => import("./screens/Approvals"));
const Users = lazy(() => import("./screens/Users"));
const Settings = lazy(() => import("./screens/Settings"));
import { KhachHangRouter, NhomRouter, Redirect } from "./screens/khach-hang";
import { SkeletonPage } from "./components/skeleton";
const Quotes = lazy(() => import("./screens/donsi/Quotes"));
const B2bOrders = lazy(() => import("./screens/b2b/B2bOrders"));
const MessageTemplates = lazy(() => import("./screens/donsi/Zalo").then((m) => ({ default: m.MessageTemplates })));
const Delivery = lazy(() => import("./screens/donsi/Delivery"));
const Invoices = lazy(() => import("./screens/donsi/Invoices"));
const Debts = lazy(() => import("./screens/donsi/Debts"));
const Bank = lazy(() => import("./screens/b2b/Bank"));
const Suppliers = lazy(() => import("./screens/giao-dich/NhaCungCap"));
const NhapHang = lazy(() => import("./screens/giao-dich/NhapHang"));
const TraHangNhap = lazy(() => import("./screens/giao-dich/TraHangNhap"));
const HoaDonDauVao = lazy(() => import("./screens/giao-dich/HoaDonDauVao"));
const MuaDichVu = lazy(() => import("./screens/giao-dich/MuaDichVu"));
const CaiDatMuaHang = lazy(() => import("./screens/giao-dich/CaiDatMuaHang"));
const NguonDon = lazy(() => import("./screens/NguonDon"));
const TuNcc = lazy(() => import("./screens/giao-dich/TuNcc"));
const Integrations = lazy(() => import("./screens/b2b/Integrations"));
const Exports = lazy(() => import("./screens/b2b/Exports"));
const OnlineOrders = lazy(() => import("./screens/online/OnlineOrders"));
const Website = lazy(() => import("./screens/online/Website"));
const Zones = lazy(() => import("./screens/online/Zones"));
const ShopAccounts = lazy(() => import("./screens/online/ShopAccounts"));
// Đợt 4 — nhân sự (agent HR), giá đối thủ / đặt hàng / khuyến mãi / giỏ quà / báo cáo tài chính (agent D4)
const HrMe = lazy(() => import("./screens/hr/Me"));
const HrEmployees = lazy(() => import("./screens/hr/Employees"));
const HrSchedule = lazy(() => import("./screens/hr/Schedule"));
const HrAttendance = lazy(() => import("./screens/hr/Attendance"));
const HrBoard = lazy(() => import("./screens/hr/Board"));
const HrTimesheets = lazy(() => import("./screens/hr/Timesheets"));
const HrPayroll = lazy(() => import("./screens/hr/Payroll"));
const HrQrDisplay = lazy(() => import("./screens/hr/QrDisplay"));
const HrStores = lazy(() => import("./screens/hr/Stores"));
const Competitors = lazy(() => import("./screens/d4/Competitors"));
const Purchasing = lazy(() => import("./screens/giao-dich/GoiYDatHang"));
const PurchaseOrders = lazy(() => import("./screens/giao-dich/DatHangNhap"));
const Promotions = lazy(() => import("./screens/d4/Promotions"));
const FinReports = lazy(() => import("./screens/d4/FinReports"));
const SalesReports = lazy(() => import("./screens/SalesReports"));
const HrCommission = lazy(() => import("./screens/hr/Commission"));

type Nav = { path: string; label: string; icon: ReactNode; perms: string[]; el: ReactNode; hidden?: boolean; group?: string; pri?: number };
const G = { buy: "Giao dịch", sales: "Bán hàng", cust: "Đối tác", stock: "Kho & hàng", fin: "Tài chính", admin: "Quản trị", online: "Bán online", hr: "Nhân sự", report: "Báo cáo" };
const GROUP_ORDER = ["", G.sales, G.cust, G.stock, G.buy, G.online, G.fin, G.report, G.hr, G.admin];
const NAV: Nav[] = [
  { path: "/dashboard", label: "Tổng quan", pri: 5, perms: ["reports.view"], icon: <LayoutDashboard size={20} />, el: <Dashboard /> },
  // Nhóm "Bán hàng" (gộp Bán lẻ + Bán sỉ, góp ý khách 8/12): một màn Bán hàng 2 chế độ (bán lẻ tại quầy / Đơn sỉ) + các danh sách của hai luồng.
  // /pos mở được với quyền bán lẻ HOẶC quyền tạo đơn sỉ (người chỉ có quyền sỉ vào thẳng chế độ Đơn sỉ). Thứ tự dưới đây là thứ tự trong menu.
  { path: "/pos", label: "Bán hàng", group: G.sales, pri: 1, perms: ["pos.sell", "b2b.write"], icon: <ShoppingCart size={20} />, el: <Pos /> },
  { path: "/orders", label: "Hoá đơn", group: G.sales, pri: 3, perms: ["orders.view"], icon: <ReceiptText size={20} />, el: <Orders /> },
  { path: "/b2b-orders", label: "Đơn sỉ", group: G.sales, perms: ["b2b.view"], icon: <Package size={20} />, el: <B2bOrders /> },
  { path: "/quotes", label: "Báo giá", group: G.sales, perms: ["b2b.view"], icon: <FileText size={20} />, el: <Quotes /> },
  { path: "/deliveries", label: "Soạn & giao", group: G.sales, pri: 2, perms: ["b2b.deliver"], icon: <Truck size={20} />, el: <Delivery /> },
  { path: "/shift-history", label: "Lịch sử ca", group: G.sales, perms: ["pos.shift", "reports.view"], icon: <History size={20} />, el: <ShiftHistory /> },
  { path: "/shift-close", label: "Chốt ca", perms: ["pos.shift"], icon: <Clock size={20} />, el: <ShiftClose />, hidden: true },
  { path: "/promotions", label: "Khuyến mãi", group: G.sales, perms: ["prices.view_sell"], icon: <Tag size={20} />, el: <Promotions /> },
  { path: "/message-templates", label: "Mẫu tin Zalo", group: G.admin, perms: ["b2b.view"], icon: <FileText size={20} />, el: <MessageTemplates /> },
  { path: "/khach-hang", label: "Khách hàng", group: G.cust, perms: ["b2b.view"], icon: <UsersIc size={20} />, el: <KhachHangRouter /> },
  { path: "/customer-groups", label: "Nhóm khách hàng", group: G.cust, perms: ["b2b.view"], icon: <Layers size={20} />, el: <NhomRouter /> },
  // Lối tắt quen thuộc: chuyển về màn gộp /khach-hang
  { path: "/retail-customers", label: "Khách lẻ", group: G.cust, hidden: true, perms: ["b2b.view"], icon: <User size={20} />, el: <Redirect kind="retail" /> },
  { path: "/inventory", label: "Kho", group: G.stock, pri: 4, perms: ["inventory.view"], icon: <Boxes size={20} />, el: <Inventory /> },
  { path: "/products", label: "Hàng hoá", group: G.stock, perms: ["inventory.view"], icon: <Apple size={20} />, el: <Products /> },
  { path: "/import", label: "Nhập Excel", group: G.stock, hidden: true, perms: ["products.write", "b2b.write", "inventory.write"], icon: <Upload size={20} />, el: <Import /> },
  { path: "/prices", label: "Thiết lập giá", group: G.stock, perms: ["prices.view_sell"], icon: <BadgePercent size={20} />, el: <Prices /> },
  { path: "/nhap-hang", label: "Nhập hàng", group: G.buy, pri: 4, perms: ["inventory.view"], icon: <PackagePlus size={20} />, el: <NhapHang /> },
  { path: "/tra-hang-nhap", label: "Trả hàng nhập", group: G.buy, perms: ["inventory.view"], icon: <Undo2 size={20} />, el: <TraHangNhap /> },
  { path: "/purchase-invoices", label: "Hoá đơn đầu vào", group: G.buy, perms: ["reports.view"], icon: <FileInput size={20} />, el: <HoaDonDauVao /> },
  { path: "/service-purchases", label: "Mua dịch vụ", group: G.buy, perms: ["debt.view"], icon: <Receipt size={20} />, el: <MuaDichVu /> },
  { path: "/ncc-inbox", label: "Từ nhà cung cấp", group: G.buy, perms: ["purchasing.view"], icon: <Inbox size={20} />, el: <TuNcc /> },
  { path: "/purchase-settings", label: "Cài đặt mua hàng", group: G.buy, perms: ["purchasing.approve", "settings.view"], icon: <SlidersHorizontal size={20} />, el: <CaiDatMuaHang /> },
  { path: "/suppliers", label: "Nhà cung cấp", group: G.cust, perms: ["inventory.view"], icon: <Truck size={20} />, el: <Suppliers /> },
  { path: "/customers", label: "Khách sỉ", group: G.cust, hidden: true, perms: ["b2b.view"], icon: <UsersIc size={20} />, el: <Redirect kind="b2b" /> },
  { path: "/online-orders", label: "Đơn online", group: G.online, perms: ["orders.online.manage"], icon: <ShoppingBag size={20} />, el: <OnlineOrders /> },
  { path: "/website", label: "Website", group: G.online, perms: ["products.write"], icon: <Globe size={20} />, el: <Website /> },
  { path: "/delivery-zones", label: "Khu vực giao", group: G.online, perms: ["orders.online.manage"], icon: <MapPin size={20} />, el: <Zones /> },
  { path: "/shop-accounts", label: "Tài khoản khách", group: G.online, perms: ["customers.view_pii"], icon: <UserCog size={20} />, el: <ShopAccounts /> },
  { path: "/finance", label: "Tiền mặt", group: G.fin, perms: ["finance.view", "finance.shift_reconcile"], icon: <Wallet size={20} />, el: <Finance /> },
  { path: "/debts", label: "Công nợ", group: G.fin, perms: ["debt.view"], icon: <HandCoins size={20} />, el: <Debts /> },
  { path: "/invoices", label: "Hoá đơn bán sỉ", group: G.fin, perms: ["debt.view"], icon: <FileSpreadsheet size={20} />, el: <Invoices /> },
  { path: "/bank", label: "Ngân hàng", group: G.fin, perms: ["debt.view", "finance.write"], icon: <Landmark size={20} />, el: <Bank /> },
  { path: "/sepay", label: "Giao dịch SePay", group: G.fin, perms: ["finance.view"], icon: <QrCode size={20} />, el: <Sepay /> },
  { path: "/exports", label: "Xuất Excel", group: G.report, perms: ["reports.view"], icon: <Download size={20} />, el: <Exports /> },
  { path: "/reports/daily", label: "Báo cáo cuối ngày", group: G.report, perms: ["reports.view"], icon: <ClipboardList size={20} />, el: <DailyReport /> }, // đứng trước /reports (khớp tiền tố theo thứ tự)
  { path: "/reports", label: "Báo cáo", group: G.report, perms: ["reports.view"], icon: <BarChart3 size={20} />, el: <Reports /> },
  { path: "/approvals", label: "Duyệt", group: G.admin, perms: ["approvals.decide"], icon: <CheckSquare size={20} />, el: <Approvals /> },
  { path: "/integrations", label: "Tích hợp", group: G.admin, perms: ["integrations.manage"], icon: <Plug size={20} />, el: <Integrations /> },
  { path: "/users", label: "Người dùng", group: G.admin, perms: ["users.manage"], icon: <UserCircle size={20} />, el: <Users /> },
  { path: "/settings", label: "Cài đặt", group: G.admin, perms: ["settings.view"], icon: <SettingsIc size={20} />, el: <Settings /> },
  { path: "/order-sources", label: "Nguồn đơn", group: G.admin, perms: ["settings.view"], icon: <SettingsIc size={20} />, el: <NguonDon /> },
  // ===== Đợt 4 =====
  { path: "/purchasing", label: "Gợi ý đặt hàng", group: G.buy, perms: ["purchasing.view"], icon: <Lightbulb size={20} />, el: <Purchasing /> },
  { path: "/purchase-orders", label: "Đơn đặt NCC", group: G.buy, perms: ["purchasing.view"], icon: <ClipboardList size={20} />, el: <PurchaseOrders /> },
  { path: "/competitors", label: "Giá đối thủ", group: G.stock, perms: ["competitors.view"], icon: <LineChart size={20} />, el: <Competitors /> },
  { path: "/sales-reports", label: "Báo cáo bán hàng", group: G.report, perms: ["reports.view"], icon: <TrendingUp size={20} />, el: <SalesReports /> },
  { path: "/fin-reports", label: "Báo cáo tài chính", group: G.report, perms: ["reports.view"], icon: <PieChart size={20} />, el: <FinReports /> },
  { path: "/me", label: "Chấm công của tôi", group: G.hr, pri: 2, perms: ["hr.self"], icon: <Clock size={20} />, el: <HrMe /> },
  { path: "/hr/employees", label: "Nhân viên", group: G.hr, perms: ["hr.view"], icon: <IdCard size={20} />, el: <HrEmployees /> },
  { path: "/hr/attendance", label: "Bảng chấm công", group: G.hr, perms: ["hr.view"], icon: <CalendarDays size={20} />, el: <HrBoard /> },
  { path: "/hr/schedule", label: "Lịch ca", perms: ["hr.view"], hidden: true, icon: <CalendarRange size={20} />, el: <HrSchedule /> },
  { path: "/hr/approvals", label: "Duyệt chấm công", perms: ["hr.schedule"], hidden: true, icon: <CircleCheck size={20} />, el: <HrAttendance /> },
  { path: "/hr/timesheets", label: "Bảng công", group: G.hr, perms: ["hr.view"], icon: <Table2 size={20} />, el: <HrTimesheets /> },
  { path: "/payroll", label: "Bảng lương", group: G.hr, perms: ["hr.sensitive"], icon: <Coins size={20} />, el: <HrPayroll /> },
  { path: "/hr/commission", label: "Hoa hồng bán hàng", group: G.hr, perms: ["hr.sensitive"], icon: <Percent size={20} />, el: <HrCommission /> },
  { path: "/hr/stores", label: "Cửa hàng", group: G.admin, perms: ["hr.manage", "users.manage"], icon: <Store size={20} />, el: <HrStores /> },
  { path: "/hr/qr", label: "Mã QR chấm công", perms: ["hr.schedule"], hidden: true, icon: <QrCode size={20} />, el: <HrQrDisplay /> },
];

export function SyncBadge() {
  const q = useQueue();
  if (!q.length) return null;
  return <button className="badge warn" style={{ border: 0, cursor: "pointer", minHeight: 32 }} onClick={() => syncQueue(true)} aria-label={`Chờ đồng bộ ${q.length} đơn, bấm để thử lại`}>Chờ đồng bộ ({q.length})</button>;
}

/**
 * Gom menu: mỗi bộ là MỘT mục trên sidebar, các trang con hiện thành tab ở đầu màn.
 * Mỗi tab vẫn là route cũ (giữ URL, bookmark, E2E) và giữ quyền riêng của route đó: người không có quyền không thấy tab.
 * Mục sidebar trỏ tới tab đầu tiên người dùng được xem.
 */
/** `short`: nhãn ngắn khi tab nằm dưới thanh trên (điện thoại, < 1024px) để cả bộ tab vừa màn 390 không bị cắt.
 *  Tab có thể kèm `?view=` (một view của cùng route, vd. Tổng quỹ của /finance) và quyền riêng của view đó.
 *  Trên PC (≥1024px) thanh tab của mọi bộ nằm trong thanh trên cạnh tiêu đề; điện thoại / máy tính bảng hẹp để dưới thanh trên. */
type TabSet = { label: string; group: string; icon: ReactNode; tabs: { path: string; label: string; short?: string; perms?: string[] }[] };
const SETS: TabSet[] = [
  { label: "Ca bán hàng", group: G.sales, icon: <History size={20} />, tabs: [{ path: "/shift-history", label: "Lịch sử ca" }, { path: "/shift-close", label: "Chốt ca" }] },
  // Hoá đơn | Đơn sỉ (gộp 9/12): mục menu hiện khi có quyền của MỘT trong hai tab; tạo đơn sỉ đi qua /pos?mode=si.
  { label: "Hoá đơn", group: G.sales, icon: <ReceiptText size={20} />, tabs: [{ path: "/orders", label: "Hoá đơn", perms: ["orders.view"] }, { path: "/b2b-orders", label: "Đơn sỉ", perms: ["b2b.view"] }] },
  { label: "Khách hàng", group: G.cust, icon: <UsersIc size={20} />, tabs: [{ path: "/khach-hang", label: "Khách hàng" }, { path: "/shop-accounts", label: "Tài khoản website" }] },
  { label: "Đặt hàng NCC", group: G.buy, icon: <ClipboardList size={20} />, tabs: [{ path: "/purchasing", label: "Gợi ý đặt hàng", short: "Gợi ý" }, { path: "/purchase-orders", label: "Đơn đặt NCC", short: "Đơn đặt" }, { path: "/ncc-inbox", label: "Từ nhà cung cấp", short: "Từ NCC" }] },
  { label: "Chi phí đầu vào", group: G.buy, icon: <FileInput size={20} />, tabs: [{ path: "/purchase-invoices", label: "Hoá đơn đầu vào" }, { path: "/service-purchases", label: "Dịch vụ mua ngoài" }] },
  { label: "Website", group: G.online, icon: <Globe size={20} />, tabs: [{ path: "/website", label: "Nội dung website" }, { path: "/delivery-zones", label: "Khu vực giao" }] },
  { label: "Sổ quỹ", group: G.fin, icon: <Wallet size={20} />, tabs: [{ path: "/finance", label: "Tiền mặt" }, { path: "/bank", label: "Ngân hàng" }, { path: "/sepay", label: "Giao dịch SePay", short: "SePay" }, { path: "/finance?view=tong-quy", label: "Tổng quỹ", perms: ["finance.view"] }] },
  { label: "Báo cáo", group: G.report, icon: <BarChart3 size={20} />, tabs: [{ path: "/reports", label: "Tổng hợp" }, { path: "/reports/daily", label: "Cuối ngày" }, { path: "/sales-reports", label: "Bán hàng" }, { path: "/fin-reports", label: "Tài chính" }, { path: "/exports", label: "Xuất Excel", short: "Excel" }] },
  { label: "Chấm công", group: G.hr, icon: <CalendarDays size={20} />, tabs: [{ path: "/hr/attendance", label: "Bảng chấm công" }, { path: "/hr/timesheets", label: "Bảng công" }, { path: "/hr/schedule", label: "Lịch ca" }] }, // Duyệt chấm công nằm trong Bảng chấm công (nút Duyệt)
  { label: "Lương", group: G.hr, icon: <Coins size={20} />, tabs: [{ path: "/payroll", label: "Bảng lương" }, { path: "/hr/commission", label: "Hoa hồng" }] },
  { label: "Cài đặt", group: G.admin, icon: <SettingsIc size={20} />, tabs: [{ path: "/settings", label: "Cài đặt chung", short: "Chung" }, { path: "/order-sources", label: "Nguồn đơn" }, { path: "/purchase-settings", label: "Mua hàng" }, { path: "/message-templates", label: "Mẫu tin Zalo", short: "Mẫu Zalo" }] },
];
const SET_OF = new Map<string, TabSet>(SETS.flatMap((s) => s.tabs.map((t) => [t.path, s] as const)));
/** Mục sidebar: trang thường, hoặc một bộ tab (đại diện bằng tab đầu tiên người dùng được xem). */
type Entry = Nav & { set?: TabSet };
function sideEntries(nav: Nav[]): Entry[] {
  const out: Entry[] = [];
  const done = new Set<TabSet>();
  for (const n of nav) {
    const s = SET_OF.get(n.path);
    if (s) {
      if (done.has(s)) continue;
      done.add(s);
      out.push({ ...n, label: s.label, icon: s.icon, group: s.group, hidden: false, set: s });
    } else if (!n.hidden) out.push(n);
  }
  return out;
}
function SetTabs({ set, nav, cur, search, header }: { set: TabSet; nav: Nav[]; cur: Nav; search: string; header?: boolean }) {
  const can = useCan();
  const tabs = set.tabs.filter((t) => nav.some((n) => n.path === t.path.split("?")[0]) && (!t.perms || can(...t.perms)));
  const value = tabs.find((t) => t.path === cur.path + search)?.path ?? cur.path;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }); }, [value]);
  // Chỉ làm mờ mép phải khi bộ tab thật sự tràn (còn tab phải vuốt mới thấy)
  useEffect(() => {
    const el = box.current, strip = el?.querySelector<HTMLElement>(".astryx-tab-strip") ?? null;
    if (!el || !strip) return;
    const check = () => el.toggleAttribute("data-more", strip.scrollWidth - strip.clientWidth > 1 && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
    check();
    const ro = new ResizeObserver(check); ro.observe(strip);
    strip.addEventListener("scroll", check, { passive: true });
    return () => { ro.disconnect(); strip.removeEventListener("scroll", check); };
  }, [value, set]);
  if (tabs.length < 2) return null;
  return (
    <div ref={box} className={header ? "tb-tabs" : "set-tabs"}>
      <TabList value={value} onChange={(v) => navigate(v)} hasDivider={!header} overflow="scroll" aria-label={set.label}>
        {tabs.map((t) => <Tab key={t.path} value={t.path} label={!header && t.short ? t.short : t.label} href={t.path} />)}
      </TabList>
      {!header && <div id="tabbar-slot" className="tabbar-slot" />}
    </div>
  );
}

const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* bộ nhớ bị chặn */ } };
const lsJson = <T,>(k: string, d: T): T => { try { return JSON.parse(lsGet(k) ?? "") as T; } catch { return d; } };
const GROUP_ICON: Record<string, ReactNode> = {
  [G.sales]: <ShoppingCart size={20} />, [G.cust]: <UsersIc size={20} />, [G.stock]: <Boxes size={20} />, [G.buy]: <PackagePlus size={20} />,
  [G.online]: <Globe size={20} />, [G.fin]: <Wallet size={20} />, [G.hr]: <IdCard size={20} />, [G.report]: <BarChart3 size={20} />, [G.admin]: <SettingsIc size={20} />,
};
const DESKTOP_Q = "(min-width: 768px)";
const WIDE_Q = "(min-width: 1024px)";
function useDesktop() { return useMedia(DESKTOP_Q); }
function useMedia(q: string) {
  const [v, setV] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(q);
    const f = () => setV(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return v;
}
const CHEV = "M6 9l6 6 6-6";
const STAR = "M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.3l1.1-6.2L3 9.7l6.2-.9z";

/** Gõ thẳng URL không có quyền (hoặc không tồn tại): quyền đã tải xong nên báo rõ thay vì quay mãi. */
function NoAccess({ path }: { path: string }) {
  const known = NAV.some((n) => path === n.path || path.startsWith(n.path + "/"));
  return (
    <EmptyState
      title={known ? "Bạn không có quyền xem trang này" : "Không tìm thấy trang này"}
      hint={known ? "Liên hệ chủ cửa hàng nếu bạn cần truy cập." : undefined}
      action={<Button onClick={() => navigate("/", true)}>Về trang chính</Button>}
    />
  );
}

function Shell() {
  const { user } = useAuth();
  const can = useCan();
  const path = usePath();
  const search = useSearch();
  const [pw, setPw] = useState(false);
  const [pending, setPending] = useState(0);
  const k = useCommandK();
  const desktop = useDesktop();
  const wide = useMedia(WIDE_Q);
  const uid = user?.id ?? 0;
  // Thu sidebar về dải icon module (chế độ collapsed của Astryx SideNav, cùng trạng thái với nút "<" ở chân sidebar).
  // Chỉ ở màn rộng; điện thoại luôn dùng ngăn kéo. Phím tắt Ctrl+B.
  // Nhớ RIÊNG cho màn Bán hàng (/pos, mặc định dải icon cho rộng như KiotViet) và cho các trang khác (mặc định mở rộng).
  const isPos = path === "/pos" || path.startsWith("/pos/");
  const railKey = (pos: boolean) => `hm_sb_rail_${pos ? "pos_" : ""}${uid}`;
  const readRail = (pos: boolean) => { const v = lsGet(railKey(pos)); return v === null ? pos : v === "1"; };
  const [rails, setRails] = useState(() => ({ pos: readRail(true), other: readRail(false) }));
  const rail = isPos ? rails.pos : rails.other;
  const setRail = (v: boolean) => {
    if (v === rail) return;
    lsSet(railKey(isPos), v ? "1" : "0");
    setRails((r) => (isPos ? { ...r, pos: v } : { ...r, other: v }));
  };
  const toggleSb = () => setRail(!rail);
  const toggleRef = useRef(toggleSb);
  toggleRef.current = toggleSb;
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b") { e.preventDefault(); toggleRef.current(); }
    };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, []);
  const nav = NAV.filter((n) => can(...n.perms));
  const visible = nav.filter((n) => !n.hidden);
  const cur = nav.find((n) => path === n.path || path.startsWith(n.path + "/"));
  const canApprove = can("approvals.decide");
  useEffect(() => {
    if (!canApprove) return;
    get("/approvals", { status: "pending" }, { silent: true }).then((r: any) => setPending((r.items ?? r ?? []).length)).catch(() => {});
  }, [canApprove, path]);
  // Trang đích mặc định: chủ/quản lý/kế toán (có báo cáo) vào Tổng quan; thu ngân vào Bán hàng; nhân viên vào Của tôi
  useEffect(() => {
    if (!cur && nav.length && (path === "/" || path === "")) navigate(nav.find((n) => n.path === "/dashboard")?.path ?? nav[0].path, true);
  }, [cur, path, nav.length]); // eslint-disable-line
  useEffect(() => { document.title = (cur ? (curSet && curSet.label !== cur.label ? curSet.label + " – " : "") + cur.label + " · " : "") + "Rau Huy Hùng ERP"; }, [cur]);
  const entries = sideEntries(nav);
  const curSet = cur ? SET_OF.get(cur.path) : undefined;
  const groups = [...new Set(entries.map((n) => n.group ?? ""))].sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b)).map((g) => ({ g, items: entries.filter((n) => (n.group ?? "") === g) }));
  // Nhóm thu gọn: mở nhiều nhóm cùng lúc (như KiotViet); mặc định chỉ mở nhóm chứa trang đang xem
  const openKey = `hm_sb_open_${uid}`;
  const [open, setOpen] = useState<Record<string, boolean>>(() => lsJson<Record<string, boolean>>(openKey, {}));
  const curGroup = curSet?.group ?? cur?.group ?? "";
  // Tự mở nhóm chứa trang khi ĐỔI trang (hoặc lần đầu vào mà nhóm chưa có trạng thái lưu); không ép mở lại mỗi lần render
  const prevGroup = useRef<string | null>(null);
  useEffect(() => {
    const first = prevGroup.current === null;
    const changed = prevGroup.current !== curGroup;
    prevGroup.current = curGroup;
    if (!curGroup || !changed) return;
    setOpen((o) => {
      if (o[curGroup] || (first && o[curGroup] === false)) return o;
      const n = { ...o, [curGroup]: true }; lsSet(openKey, JSON.stringify(n)); return n;
    });
  }, [curGroup]); // eslint-disable-line
  const setGroup = (g: string, v: boolean) => setOpen((o) => { const n = { ...o, [g]: v }; lsSet(openKey, JSON.stringify(n)); return n; });
  const item = (n: Entry) => (
    <SideNavItem key={n.set?.label ?? n.path} label={n.label} icon={n.icon} href={n.path} isSelected={n.set ? curSet === n.set : cur === n}
      onClick={(e: any) => onLink(e, n.path)}
      endContent={n.path === "/approvals" && pending > 0 ? <AxBadge label={String(pending)} variant="warning" /> : undefined} />
  );
  const sideNav = (
    <SideNav
      aria-label="Điều hướng"
      // Điện thoại: ngăn kéo điều hướng luôn mở từ bên trái. Mặc định Astryx (side="auto") mở theo phía của nút ≡,
      // mà nút ≡ của khung nằm bên phải thanh trên → các màn thường mở từ phải, còn Bán hàng (≡ bên trái) mở từ trái.
      // SideNav chuyển prop này cho MobileNav khi ở chế độ ngăn kéo.
      {...({ side: "start" } as object)}
      collapsible={{ isCollapsed: desktop && rail, onCollapsedChange: (c: boolean) => { if (desktop) setRail(c); } }}
      resizable={{ defaultWidth: 240, minWidth: 220, maxWidth: 320, autoSaveId: "hm-sidenav" }}
      header={<SideNavHeading heading="Rau Huy Hùng" subheading={user?.storeName ?? undefined} icon={<img src="/logo-256.webp" width={32} height={32} alt="" />} headingHref="/" />}>
      {groups.map(({ g, items }) => {
        if (!g) return <SideNavSection key="_" title="Tổng quan" isHeaderHidden>{items.map(item)}</SideNavSection>;
        // Nhóm chỉ có một mục cùng tên (Báo cáo): hiện thẳng mục đó, không cần mở nhóm
        if (items.length === 1 && items[0].label === g) return item({ ...items[0], icon: GROUP_ICON[g] ?? items[0].icon });
        const isOpen = !!open[g];
        const sum = items.some((n) => n.path === "/approvals") ? pending : 0;
        return (
          <SideNavItem key={g} label={g} icon={GROUP_ICON[g]} isSelected={g === curGroup}
            collapsible={{ isCollapsed: !isOpen, onCollapsedChange: (c: boolean) => setGroup(g, !c) }}
            endContent={(!isOpen || rail) && sum > 0 ? <AxBadge label={String(sum)} variant="warning" /> : undefined}>
            {items.map(item)}
          </SideNavItem>
        );
      })}
    </SideNav>
  );
  const tabsInHeader = !!(wide && cur && curSet);
  // Ctrl K: thêm lối tắt "Tạo đơn sỉ" mở thẳng chế độ Đơn sỉ của màn Bán hàng
  const screens: CmdScreen[] = [...nav.map((n) => ({ path: n.path, label: n.label, group: n.group, icon: n.icon })),
    ...(can("b2b.write") ? [{ path: "/pos?mode=si", label: "Tạo đơn sỉ", group: G.sales, icon: <Package size={20} /> }] : [])];
  return (
    <AppShell
      height="auto"
      variant="surface"
      sideNav={sideNav}>
      <header className={"topbar" + (tabsInHeader ? " has-tabs" : "")}>
        {desktop && <button type="button" className="sidebar-toggle" onClick={toggleSb} aria-label={rail ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng về dải biểu tượng"} aria-pressed={!rail} title={(rail ? "Mở rộng" : "Thu về biểu tượng") + " thanh điều hướng (Ctrl+B)"}><PanelLeft size={18} /></button>}
        <h1>{curSet?.label ?? cur?.label ?? "Rau Huy Hùng"}</h1>
        {tabsInHeader && <SetTabs set={curSet!} nav={nav} cur={cur!} search={search} header />}
        <span className="tb-store" title="Cửa hàng">{user?.storeName ?? ""}</span>
        <ShiftIndicator path={path} mobile={!desktop && curSet?.label === "Ca bán hàng"} />
        <SyncBadge />
        {pending > 0 && <Badge tone="warn">{pending} chờ duyệt</Badge>}
        <span className="grow tb-spacer" />
        <div className="tb-right">
          <SearchButtons onOpen={() => k.setOpen(true)} />
          <NotificationBell path={path} />
          <UserMenu />
        </div>
      </header>
      <div className={"main" + (desktop && rail ? " main-full" : "")} id="main">
        <Suspense fallback={<SkeletonPage />}>{cur ? <Fragment key={cur.path}>{curSet && !tabsInHeader && <SetTabs set={curSet} nav={nav} cur={cur} search={search} />}{curSet && tabsInHeader && <div id="tabbar-slot" className="tabbar-slot tabbar-slot-main" />}{cur.el}</Fragment> : !nav.length ? <div className="empty">Tài khoản chưa được cấp quyền truy cập.</div> : path === "/" || path === "" ? <SkeletonPage /> : <NoAccess path={path} />}</Suspense>
      </div>
      {k.open && <CommandPalette screens={screens} onClose={() => k.setOpen(false)} />}
      {pw && <ChangePasswordSheet onClose={() => setPw(false)} />}
    </AppShell>
  );
}

export function App() {
  const a = useAuth();
  useEffect(() => { loadMe(); }, []);
  return (
    <>
      {a.status === "loading" ? <div className="auth"><Spinner /></div> : a.status === "out" ? <Login /> : a.mustChange ? <ChangePassword /> : <Shell />}
      <Toaster />
      <ConfirmHost />
    </>
  );
}
