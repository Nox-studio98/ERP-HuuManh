// E2E màn Tổng quan (Astryx dashboard-scorecard): kiểm tra số liệu, đổi kỳ Hôm nay / 7 ngày / Tháng này,
// bấm mục Việc cần làm, và kiểm tra responsive KHÔNG tràn ngang ở 4 kích thước (1440, 1024, 768, 390).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const failures = [];
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) {
  if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); }
  ok(m);
}

const browser = await chromium.launch();

async function openAt(w, h, mobile) {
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
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}

try {
  step("1. Kiểm tra Tổng quan 1440×900: Scorecards, Xu hướng 7 ngày, Việc cần làm ở cột phải");
  const { ctx, page } = await openAt(1440, 900, false);
  await page.getByTestId("dashboard-scorecard").waitFor();
  await page.getByTestId("dash-scorecards").waitFor();
  await page.getByTestId("dash-trends").waitFor();
  await page.getByTestId("dash-todo").waitFor();
  const layout1440 = await page.evaluate(() => {
    const sc = document.querySelector('[data-testid="dash-scorecards"]').getBoundingClientRect();
    const td = document.querySelector('[data-testid="dash-todo"]').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      todoRightOfMain: td.left >= sc.right - 2,
    };
  });
  assert(layout1440.overflow <= 1, `1440×900 không tràn ngang (lệch ${layout1440.overflow}px)`);
  assert(layout1440.todoRightOfMain, "1440×900: cột Việc cần làm nằm gọn bên phải cột chỉ số chính");

  step("2. Đổi kỳ so sánh Hôm nay → 7 ngày → Tháng này (gọi API thật)");
  const r7 = page.waitForResponse((r) => r.url().includes("/api/v1/dashboard?range=7d") && r.status() === 200);
  await page.getByRole("radio", { name: "7 ngày" }).click();
  await r7;
  await page.getByText("Doanh thu 7 ngày").first().waitFor();
  ok("đổi sang kỳ 7 ngày tải dữ liệu thật thành công");

  const rm = page.waitForResponse((r) => r.url().includes("/api/v1/dashboard?range=month") && r.status() === 200);
  await page.getByRole("radio", { name: "Tháng này" }).click();
  await rm;
  await page.getByText("Doanh thu tháng này").first().waitFor();
  ok("đổi sang kỳ Tháng này tải dữ liệu thật thành công");

  await page.getByRole("radio", { name: "Hôm nay" }).click();
  await page.getByText("Doanh thu hôm nay").first().waitFor();

  step("3. Bấm một mục Việc cần làm chuyển hướng đúng trang");
  await page.getByTestId("dash-todo").getByRole("button", { name: /Hàng sắp hết/ }).click();
  await page.waitForURL(/\/inventory$/);
  ok("bấm Hàng sắp hết → chuyển tới /inventory");
  await ctx.close();

  step("4. Kiểm tra responsive tại 1024×768, 768×1024 và 390×844 (không tràn ngang, xếp 1 cột gọn)");
  for (const [w, h, mobile] of [[1024, 768, false], [768, 1024, false], [390, 844, true]]) {
    const { ctx: c2, page: p2 } = await openAt(w, h, mobile);
    await p2.getByTestId("dashboard-scorecard").waitFor();
    await p2.getByTestId("dash-scorecards").waitFor();
    await p2.getByTestId("dash-todo").waitFor();
    const m = await p2.evaluate(() => {
      const sc = document.querySelector('[data-testid="dash-scorecards"]').getBoundingClientRect();
      const td = document.querySelector('[data-testid="dash-todo"]').getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        stackedBelow: td.top >= sc.bottom - 2,
      };
    });
    assert(m.overflow <= 1, `${w}×${h} không tràn ngang (lệch ${m.overflow}px)`);
    assert(m.stackedBelow, `${w}×${h}: Việc cần làm xếp gọn dưới Chỉ số chính (1 cột mượt)`);
    await c2.close();
  }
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
