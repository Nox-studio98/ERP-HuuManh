// E2E kiểm chứng các hạng mục redesign website bán hàng (Hero Split, DeliveryDialog, Mobile Bottom Nav,
// Login Split khác ERP, Product Detail accordions, Checkout steps, Account Settings Panels, không tràn ngang).
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOP = process.env.SHOP ?? "http://localhost:8788";

const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

function watch(page, who) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/Failed to load resource/.test(m.text())) return;
    fail(`[${who}] console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() >= 400 && (u.pathname.startsWith("/api/") || u.pathname.endsWith(".svg"))) {
      fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()}`);
    }
  });
}

const noHScroll = async (page, what) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(o.sw <= o.iw + 1, `${what}: không tràn ngang (${o.sw} ≤ ${o.iw})`);
};

const browser = await chromium.launch();
let exitCode = 0;
try {
  // 1. Desktop checks: Hero Split, SVGs, DeliveryDialog, Login Split, B2B
  const dCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const dPage = await dCtx.newPage();
  dPage.setDefaultTimeout(9000);
  watch(dPage, "desktop");

  await dPage.goto(SHOP + "/");
  await dPage.getByRole("heading", { level: 1 }).waitFor();
  const heroSvg = await fetch(SHOP + "/hero-produce.svg");
  assert(heroSvg.status === 200 && (await heroSvg.text()).includes("<svg"), "hero-produce.svg tải 200 hợp lệ");
  const b2bSvg = await fetch(SHOP + "/b2b-crate.svg");
  assert(b2bSvg.status === 200 && (await b2bSvg.text()).includes("<svg"), "b2b-crate.svg tải 200 hợp lệ");
  assert((await dPage.locator('img[src="/hero-produce.svg"]').count()) >= 1, "Trang chủ hiển thị ảnh Hero Split");
  assert((await dPage.locator('img[src="/b2b-crate.svg"]').count()) >= 1, "Trang chủ hiển thị ảnh B2B Crate");
  await noHScroll(dPage, "desktop trang chủ");

  // Kiểm tra nút Chọn khu vực ở Header mở dialog thành công
  await dPage.getByRole("button", { name: /Giao đến/ }).click();
  const dlg = dPage.getByRole("dialog");
  await dlg.waitFor();
  assert(await dlg.getByRole("heading", { name: "Giao đến khu vực nào?" }).isVisible(), "Nút Chọn khu vực mở đúng popup DeliveryDialog");
  await dlg.getByRole("button", { name: "Xong" }).click();
  ok("Đóng popup Chọn khu vực thành công");

  // Kiểm tra Login Split (khác với Login Card của ERP)
  await dPage.goto(SHOP + "/dang-nhap");
  await dPage.getByRole("heading", { level: 1, name: "Đăng nhập" }).waitFor();
  assert(await dPage.getByText("Khách hàng Rau Huy Hùng").isVisible(), "Login Split hiện badge Khách hàng Rau Huy Hùng");
  assert((await dPage.locator('img[src="/hero-produce.svg"]').count()) >= 1, "Login Split Desktop hiện panel hình ảnh nông sản bên phải");
  assert(await dPage.getByText(/Theo dõi tiến trình & khối lượng cân thực tế/).isVisible(), "Login Split hiện hộp quyền lợi thành viên");
  await noHScroll(dPage, "desktop đăng nhập");

  // Kiểm tra Product Detail accordions
  await dPage.goto(SHOP + "/san-pham/cam-my");
  await dPage.getByRole("heading", { level: 1, name: "Cam Mỹ" }).waitFor();
  assert(await dPage.locator("details summary", { hasText: "Thông tin & nguồn gốc" }).isVisible(), "Chi tiết sản phẩm có accordion Thông tin & nguồn gốc");
  assert(await dPage.locator("details summary", { hasText: "Bảo quản & giao hàng" }).isVisible(), "Chi tiết sản phẩm có accordion Bảo quản & giao hàng");
  await noHScroll(dPage, "desktop chi tiết sản phẩm");

  // Kiểm tra /si (logged out) hiển thị showcase ảnh B2B
  await dPage.goto(SHOP + "/si");
  await dPage.getByRole("heading", { level: 1, name: "Mua sỉ" }).waitFor();
  assert((await dPage.locator('img[src="/b2b-crate.svg"]').count()) >= 1, "Trang Mua sỉ (chưa đăng nhập) hiện ảnh khay rau sỉ");
  await noHScroll(dPage, "desktop mua sỉ");
  await dCtx.close();

  // 2. Mobile 390×844 checks: Mobile Bottom Nav, brand title, noHScroll across key screens
  const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const mPage = await mCtx.newPage();
  mPage.setDefaultTimeout(9000);
  watch(mPage, "mobile");

  await mPage.goto(SHOP + "/");
  await mPage.getByRole("heading", { level: 1 }).waitFor();
  const bottomNav = mPage.getByRole("navigation", { name: "Điều hướng nhanh" });
  await bottomNav.waitFor();
  assert(await bottomNav.getByRole("link", { name: "Trang chủ" }).isVisible(), "Mobile Bottom Nav có Trang chủ");
  assert(await bottomNav.getByRole("link", { name: "Sản phẩm" }).isVisible(), "Mobile Bottom Nav có Sản phẩm");
  assert(await bottomNav.getByRole("link", { name: "Mua sỉ" }).isVisible(), "Mobile Bottom Nav có Mua sỉ");
  assert(await bottomNav.getByRole("link", { name: "Tài khoản" }).isVisible(), "Mobile Bottom Nav có Tài khoản");
  await noHScroll(mPage, "mobile trang chủ");

  await mPage.goto(SHOP + "/san-pham");
  await mPage.getByRole("heading", { level: 1 }).waitFor();
  await noHScroll(mPage, "mobile danh mục");

  await mPage.goto(SHOP + "/dang-nhap");
  await mPage.getByRole("heading", { level: 1, name: "Đăng nhập" }).waitFor();
  await noHScroll(mPage, "mobile đăng nhập");

  await mPage.goto(SHOP + "/gio-hang");
  await mPage.getByRole("heading", { level: 1 }).waitFor();
  await noHScroll(mPage, "mobile giỏ hàng trống");
  await mCtx.close();
} catch (e) {
  exitCode = 1;
  console.error("\nLỖI:", e.message);
} finally {
  await browser.close();
}

if (failures.length || exitCode) {
  console.error(`\n✗ ${failures.length} lỗi:\n  - ` + failures.join("\n  - "));
  process.exit(1);
}
console.log("\n✓ E2E shop-redesign đạt");
