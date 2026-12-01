// Khung ERP chung cho mọi màn concept: thanh bên theo menu thật của ERP (src/web/App.tsx), logo mới.
// Màn concept truyền `active` = route đang mở (vd "/orders") và nội dung trang làm children.
import type { ReactNode } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Avatar } from "@astryxdesign/core/Avatar";
import {
  LayoutDashboard, ShoppingCart, ReceiptText, User, Tag, History, Boxes, Apple, Upload, BadgePercent,
  Truck, Lightbulb, ClipboardList, LineChart, Users, FileText, Package, PackageCheck, Globe, MapPin,
  UserCog, Wallet, HandCoins, FileSpreadsheet, Landmark, QrCode, BarChart3, CheckSquare, Plug, UserCircle,
  Settings, Clock, IdCard, CalendarDays, Coins, Store,
} from "lucide-react";

type Item = { path: string; label: string; icon: any };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Bán lẻ", items: [
    { path: "/pos", label: "Bán hàng", icon: ShoppingCart },
    { path: "/orders", label: "Hoá đơn", icon: ReceiptText },
    { path: "/promotions", label: "Khuyến mãi", icon: Tag },
    { path: "/shift-history", label: "Lịch sử ca", icon: History },
  ] },
  { title: "Khách hàng", items: [
    { path: "/khach-hang", label: "Khách hàng", icon: Users },
  ] },
  { title: "Kho & hàng", items: [
    { path: "/products", label: "Hàng hoá", icon: Apple },
    { path: "/inventory", label: "Kho", icon: Boxes },
    { path: "/prices", label: "Giá", icon: BadgePercent },
    { path: "/import", label: "Nhập Excel", icon: Upload },
    { path: "/purchasing", label: "Gợi ý đặt hàng", icon: Lightbulb },
    { path: "/competitors", label: "Giá đối thủ", icon: LineChart },
  ] },
  { title: "Giao dịch", items: [
    { path: "/nhap-hang", label: "Nhập hàng", icon: PackageCheck },
    { path: "/purchase-orders", label: "Đặt hàng nhập", icon: ClipboardList },
    { path: "/tra-hang-nhap", label: "Trả hàng nhập", icon: Package },
    { path: "/suppliers", label: "Nhà cung cấp", icon: Truck },
  ] },
  { title: "Bán sỉ", items: [
    { path: "/b2b-orders", label: "Đơn sỉ", icon: Package },
    { path: "/quotes", label: "Báo giá", icon: FileText },
    { path: "/deliveries", label: "Soạn & giao", icon: Truck },
  ] },
  { title: "Bán online", items: [
    { path: "/online-orders", label: "Đơn online", icon: Globe },
    { path: "/website", label: "Website", icon: Globe },
    { path: "/delivery-zones", label: "Khu vực giao", icon: MapPin },
    { path: "/shop-accounts", label: "Tài khoản khách", icon: UserCog },
  ] },
  { title: "Tài chính", items: [
    { path: "/finance", label: "Thu chi", icon: Wallet },
    { path: "/debts", label: "Công nợ", icon: HandCoins },
    { path: "/invoices", label: "Hoá đơn GTGT", icon: FileSpreadsheet },
    { path: "/bank", label: "Ngân hàng", icon: Landmark },
    { path: "/sepay", label: "Giao dịch SePay", icon: QrCode },
    { path: "/reports", label: "Báo cáo", icon: BarChart3 },
  ] },
  { title: "Nhân sự", items: [
    { path: "/me", label: "Chấm công", icon: Clock },
    { path: "/hr/employees", label: "Nhân viên", icon: IdCard },
    { path: "/hr/attendance", label: "Bảng chấm công", icon: CalendarDays },
    { path: "/payroll", label: "Bảng lương", icon: Coins },
    { path: "/hr/stores", label: "Cửa hàng", icon: Store },
  ] },
  { title: "Quản trị", items: [
    { path: "/approvals", label: "Duyệt", icon: CheckSquare },
    { path: "/integrations", label: "Tích hợp", icon: Plug },
    { path: "/users", label: "Người dùng", icon: UserCircle },
    { path: "/settings", label: "Cài đặt", icon: Settings },
  ] },
];

export function ErpFrame({ active, children, padding = 0 }: { active: string; children: ReactNode; padding?: 0 | 4 | 6 }) {
  return (
    <AppShell
      contentPadding={padding}
      sideNav={
        <SideNav
          collapsible
          resizable={{ defaultWidth: 248, minWidth: 220, maxWidth: 320 }}
          header={
            <SideNavHeading
              heading="Rau Huy Hùng"
              subheading="Cửa hàng 1 · Hà Nội"
              icon={<img src="./logo.webp" width={32} height={32} alt="" />}
              headingHref="#"
            />
          }
          footer={
            <SideNavSection title="Tài khoản" isHeaderHidden>
              <SideNavItem label="Chủ cửa hàng" icon={<Avatar name="Chủ cửa hàng" size="xsm" />} href="#" />
            </SideNavSection>
          }>
          <SideNavSection title="Tổng quan" isHeaderHidden>
            <SideNavItem label="Tổng quan" icon={LayoutDashboard} href="#" isSelected={active === "/dashboard"} />
          </SideNavSection>
          {GROUPS.map((g) => (
            <SideNavSection key={g.title} title={g.title}>
              {g.items.map((it) => (
                <SideNavItem key={it.path} label={it.label} icon={it.icon} href="#" isSelected={active === it.path} />
              ))}
            </SideNavSection>
          ))}
        </SideNav>
      }>
      {children}
    </AppShell>
  );
}
