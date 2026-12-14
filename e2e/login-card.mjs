// E2E màn Đăng nhập chuẩn Astryx `login-card`:
// - Kiểm tra bố cục 3 tầng (logo ngoài phía trên thẻ → thẻ căn giữa ≤400px → chân trang ngoài phía dưới) ở 1440px và 390px.
// - Kiểm tra trạng thái báo lỗi inline ngay dưới ô mật khẩu + nút Quên mật khẩu? + hộp hướng dẫn nội bộ.
// - Kiểm tra gõ lại xoá lỗi, nhấn Enter đăng nhập thành công và đăng nhập bình thường.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const failures = [];
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) {
  if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); }
  ok(m);
}

const browser = await chromium.launch();

async function openLogin(w, h, mobile) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    serviceWorkers: "block",
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => failures.push(`[${w}x${h}] pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) failures.push(`[${w}x${h}] console.error: ${m.text()}`); });
  await page.goto(BASE + "/");
  await page.getByTestId("login-card-page").waitFor();
  return { ctx, page };
}

try {
  step("1. Kiểm tra bố cục 3 tầng login-card trên Desktop (1440×900) và Mobile (390×844)");
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const { ctx, page } = await openLogin(w, h, mobile);
    await page.getByText("Chào mừng trở lại").waitFor();
    await page.getByText("Tài khoản nội bộ").waitFor();
    const geom = await page.evaluate(() => {
      const brand = document.querySelector('[data-testid="auth-brand"]').getBoundingClientRect();
      const card = document.querySelector('[data-testid="auth-card"]').getBoundingClientRect();
      const footer = document.querySelector('[data-testid="auth-footer"]').getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        cardW: Math.round(card.width),
        brandAboveCard: brand.bottom <= card.top + 1,
        footerBelowCard: footer.top >= card.bottom - 1,
        centeredDelta: Math.abs((card.left + card.right) / 2 - window.innerWidth / 2),
      };
    });
    assert(geom.overflow <= 1, `[${w}×${h}] không tràn ngang (lệch ${geom.overflow}px)`);
    assert(geom.brandAboveCard, `[${w}×${h}] logo & tên thương hiệu nằm ngoài phía trên thẻ`);
    assert(geom.footerBelowCard, `[${w}×${h}] dòng chân trang nằm ngoài phía dưới thẻ`);
    assert(geom.cardW <= 402, `[${w}×${h}] độ rộng thẻ gọn (${geom.cardW}px ≤ 400px)`);
    assert(geom.centeredDelta <= 2, `[${w}×${h}] thẻ căn giữa ngang chuẩn (lệch ${geom.centeredDelta.toFixed(1)}px)`);
    await ctx.close();
  }

  step("2. Kiểm tra báo lỗi inline Astryx khi sai mật khẩu, nút Quên mật khẩu? và hộp hướng dẫn");
  const { ctx, page } = await openLogin(1440, 900, false);
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill("SaiMatKhau-12345");
  const badResp = page.waitForResponse((r) => r.url().includes("/api/auth/login") && r.status() === 401);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await badResp;
  await page.getByText(/Sai tên đăng nhập hoặc mật khẩu/).waitFor();
  await page.getByTestId("forgot-password-link").waitFor();
  ok("hiện thông báo lỗi inline ngay dưới ô mật khẩu và hiện nút Quên mật khẩu?");

  await page.getByTestId("forgot-password-link").click();
  await page.getByTestId("login-help-box").waitFor();
  ok("bấm Quên mật khẩu? mở hộp hướng dẫn liên hệ chủ cửa hàng");

  step("3. Gõ lại mật khẩu đúng để xoá lỗi và nhấn Enter đăng nhập vào ứng dụng");
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  assert((await page.getByTestId("forgot-password-link").count()) === 0, "gõ lại tự xoá trạng thái lỗi inline");
  await page.getByLabel("Mật khẩu").press("Enter");
  await page.locator("#main").waitFor();
  ok("nhấn Enter đăng nhập thành công và vào màn hình chính");
  await ctx.close();
} catch (e) {
  console.error("EXCEPTION:", e.message);
  if (!failures.length) failures.push("EXCEPTION " + e.message);
}

await browser.close();
if (failures.length) {
  console.error("\nKẾT QUẢ: " + failures.length + " lỗi\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("\nKẾT QUẢ: ĐẠT");
