// Ảnh khung xương khi tải (PR "Skeleton loading toàn hệ thống"): giữ các yêu cầu /api/** lại để chụp trạng thái đang tải,
// rồi thả ra và chụp trạng thái đã tải (kiểm không nhảy bố cục).
// Chạy sau smoke.mjs (+ shop.mjs cho phần website) trên cùng DB:
//   BASE=http://localhost:8871 SHOP=http://localhost:8873 node e2e/skeleton-shots.mjs
// Biến: SIZES=1440,390 · ONLY=orders,home · OUT (thư mục ảnh skeleton, mặc định docs/screenshots) · LOADED (thư mục ảnh đã tải, bỏ trống = không chụp).
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8801";
const SHOP = process.env.SHOP ?? "";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
const LOADED = process.env.LOADED ?? "";
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const SIZES = (process.env.SIZES ?? "1440,390").split(",");
mkdirSync(OUT, { recursive: true });
if (LOADED) mkdirSync(LOADED, { recursive: true });
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const SIZE = {
  1440: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common },
};
// Yêu cầu không giữ lại: phiên đăng nhập + thanh trên (để khung ứng dụng hiện ra, chỉ phần nội dung đang tải).
const PASS_THROUGH = /\/api\/(auth\/|notifications|shifts\/current|site$|cart|me$)/;
const ERP_SCREENS = [
  ["orders", "/orders"], ["dashboard", "/dashboard"], ["sales-reports", "/sales-reports"],
  ["hr-attendance", "/hr/attendance"], ["hr-approvals", "/hr/approvals"], ["finance", "/finance"],
  ["donsi", "/b2b-orders"], ["khach-hang", "/khach-hang"],
];
const want = (n) => !ONLY.length || ONLY.includes(n);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errs = [];

async function withHold(ctx) {
  let holding = false;
  const waiters = [];
  await ctx.route(/\/api\//, async (route) => {
    if (!holding || PASS_THROUGH.test(new URL(route.request().url()).pathname)) return route.continue();
    await new Promise((r) => waiters.push(r));
    await route.continue().catch(() => {});
  });
  return { hold: () => { holding = true; }, release: () => { holding = false; waiters.splice(0).forEach((f) => f()); } };
}

async function capture(page, h, name, tag, url) {
  h.hold();
  await page.goto(url);
  await page.locator('[aria-busy="true"]').first().waitFor({ timeout: 10000 }).catch(() => errs.push(`[${tag}] ${name}: không thấy khung xương`));
  await page.waitForTimeout(1400); // Skeleton của Astryx bắt đầu nhịp sau 1 giây
  await page.screenshot({ path: join(OUT, `skeleton-${name}-${tag}.png`) });
  const before = await page.evaluate(() => document.documentElement.scrollWidth);
  h.release();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(900);
  const busy = await page.locator('[aria-busy="true"]').count();
  const after = await page.evaluate(() => document.documentElement.scrollWidth);
  if (after > (tag === "390" ? 390 : 1440) + 1 || before > (tag === "390" ? 390 : 1440) + 1) errs.push(`[${tag}] ${name}: tràn ngang ${before}/${after}`);
  if (LOADED) await page.screenshot({ path: join(LOADED, `loaded-${name}-${tag}.png`) });
  console.log(`  ✓ ${name} ${tag}${busy ? ` (còn ${busy} vùng đang tải)` : ""}`);
}

for (const tag of SIZES) {
  // ---- ERP ----
  if (ERP_SCREENS.some(([n]) => want(n))) {
    const ctx = await browser.newContext(SIZE[tag]);
    const h = await withHold(ctx);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errs.push(`[${tag}] pageerror ${e.message}`));
    await page.goto(BASE + "/");
    await page.getByLabel("Tên đăng nhập").fill("chu");
    await page.getByLabel("Mật khẩu").fill(process.env.OWNER_PASS ?? "ChuCuaHang-2026");
    await page.getByRole("button", { name: "Đăng nhập" }).click();
    await page.locator("#main").waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});
    for (const [n, path] of ERP_SCREENS) if (want(n)) await capture(page, h, n, tag, BASE + path);
    await ctx.close();
  }
  // ---- Website ----
  if (SHOP && ["shop-home", "shop-product", "shop-catalog", "shop-account"].some(want)) {
    const ctx = await browser.newContext(SIZE[tag]);
    const h = await withHold(ctx);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errs.push(`[${tag}] shop pageerror ${e.message}`));
    const slug = (await (await fetch(SHOP + "/api/products?limit=1")).json()).items?.[0]?.slug;
    if (want("shop-home")) await capture(page, h, "shop-home", tag, SHOP + "/");
    if (want("shop-catalog")) await capture(page, h, "shop-catalog", tag, SHOP + "/san-pham");
    if (want("shop-product") && slug) await capture(page, h, "shop-product", tag, SHOP + "/san-pham/" + slug);
    if (want("shop-account")) {
      // đăng ký + đăng nhập một khách mới, rồi chụp tab "Đơn hàng" và "Sổ địa chỉ" đang tải
      const email = `sk.${Date.now().toString(36)}.${tag}@example.com`, pw = "MatKhau-Shop-2026";
      await page.goto(SHOP + "/dang-ky");
      await page.getByLabel("Họ và tên").fill("Khách Xem Thử");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Số điện thoại").fill("0913" + String(Math.floor(100000 + Math.random() * 899999)));
      await page.getByLabel("Mật khẩu", { exact: true }).fill(pw);
      await page.getByRole("button", { name: "Đăng ký" }).click();
      await page.getByText("Kiểm tra email của bạn").waitFor();
      await page.goto(SHOP + "/dang-nhap");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Mật khẩu").fill(pw);
      await page.getByRole("button", { name: "Đăng nhập" }).click();
      await page.getByRole("heading", { name: /Xin chào/ }).waitFor();
      await capture(page, h, "shop-account", tag, SHOP + "/tai-khoan/don-hang");
    }
    await ctx.close();
  }
}
await browser.close();
if (errs.length) { console.log("\nLỖI:\n" + errs.join("\n")); process.exit(1); }
console.log("\nXong.");
