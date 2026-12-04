// Ảnh PR5: Đơn hàng theo nguồn, Cài đặt → Nguồn đơn, Nhóm hàng (1440 và 390).
// Chạy: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-pr5 8795 && BASE=http://localhost:8795 node e2e/nguon-don-shots.mjs
// (cần vài đơn trong ngày để màn Đơn hàng có dữ liệu)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8795";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const sizes = { "1440": { viewport: { width: 1440, height: 900 }, ...common }, "390": { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common } };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let fail = 0;
const check = (ok, msg) => { console.log((ok ? "OK  " : "LỖI ") + msg); if (!ok) fail++; };
for (const [tag, opt] of Object.entries(sizes)) {
  const ctx = await browser.newContext(opt);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("pageerror", e.message); fail++; });
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill("chu");
  await page.getByLabel("Mật khẩu").fill("ChuCuaHang-2026");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();

  await page.goto(BASE + "/orders"); await page.locator("#main").waitFor(); await page.waitForTimeout(1500);
  check(await page.getByText(/Zalo/).filter({ visible: true }).count() > 0, `${tag}: đơn hàng hiện nguồn Zalo`);
  await page.screenshot({ path: join(OUT, `don-hang-nguon-${tag}.png`) });
  if (tag === "1440") {
    await page.getByText("DH202612040002").first().click(); await page.waitForTimeout(1200);
    check(await page.getByTestId("order-ops-link").isVisible().catch(() => false), `${tag}: đơn Zalo có nút Mở xử lý đơn online`);
    await page.screenshot({ path: join(OUT, `don-hang-nguon-chi-tiet-${tag}.png`) });
  }

  await page.goto(BASE + "/order-sources"); await page.locator("#main").waitFor(); await page.waitForTimeout(1200);
  check(await page.getByText("Điện thoại").first().isVisible(), `${tag}: màn Nguồn đơn`);
  await page.screenshot({ path: join(OUT, `nguon-don-cai-dat-${tag}.png`) });

  await page.goto(BASE + "/products?nhom=1"); await page.locator("#main").waitFor(); await page.waitForTimeout(1500);
  check(await page.getByRole("dialog").isVisible(), `${tag}: mở Nhóm hàng qua ?nhom=1`);
  const first = page.getByRole("dialog").getByRole("listitem").first();
  if (await first.count()) { await first.click(); await page.waitForTimeout(400); }
  check(await page.getByLabel("Biên lãi mục tiêu (%)").isVisible().catch(() => false), `${tag}: chủ thấy ô biên lãi`);
  await page.screenshot({ path: join(OUT, `nhom-hang-${tag}.png`) });
  await ctx.close();
}
await browser.close();
console.log(fail ? `${fail} lỗi` : "Xong");
process.exit(fail ? 1 : 0);
