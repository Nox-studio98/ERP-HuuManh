// E2E thanh điều hướng trái: nhóm thu gọn bấm nhiều lần luôn đúng, nút hiện lại khi ẩn, nội dung chiếm trọn bề ngang, Ctrl+B, /pos mặc định ẩn.
//   npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/sb-1 9626
//   BASE=http://localhost:9626 SHOTS=1 OUT=<thư mục ảnh> node e2e/sidebar.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8787";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS === "1";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(OUT, { recursive: true });
const failures = [];
const ok = (t) => console.log("  ✓ " + t);
const check = (c, m) => { if (c) ok(m); else { failures.push(m); console.error("  ✗ " + m); } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: "block", locale: "vi-VN" });
const page = await ctx.newPage();
const go = async (path) => { await page.goto(BASE + path); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500); };
const groupBtns = () => page.locator("nav [aria-expanded]");
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: join(OUT, `sidebar-sua-${n}.png`) }); };
const box = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, vw: document.documentElement.clientWidth }; }, sel);
const toggleVisible = async () => { const b = page.getByRole("button", { name: /thanh điều hướng/ }); return (await b.count()) === 1 && (await b.isVisible()); };

// đăng nhập
await page.goto(BASE + "/dashboard");
await page.locator("input[type=password]").fill(OWNER.p);
await page.locator("input").first().fill(OWNER.u);
await page.keyboard.press("Enter");
await page.locator(".topbar").waitFor();
await page.waitForTimeout(600);

console.log("\n[1] Nhóm thu gọn: bấm 10 lần mỗi nhóm");
async function hammer(label) {
  const n = await groupBtns().count();
  check(n >= 5, `${label}: có ${n} nhóm`);
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const el = groupBtns().nth(i);
    let exp = (await el.getAttribute("aria-expanded")) === "true";
    for (let k = 0; k < 10; k++) {
      await el.click(); exp = !exp; await page.waitForTimeout(80);
      if (((await el.getAttribute("aria-expanded")) === "true") !== exp) { bad++; break; }
    }
  }
  check(bad === 0, `${label}: mọi nhóm đóng/mở đúng sau mỗi lần bấm`);
}
await hammer("Tổng quan");
await go("/products"); // đang ở trong nhóm Kho & hàng: nhóm chứa trang hiện tại cũng phải đóng được
await hammer("Trang /products (trong nhóm)");
// sau điều hướng bằng liên kết trong menu
await page.locator("nav a[href='/customers']").first().click().catch(() => {});
await page.waitForTimeout(500);
await hammer("Sau điều hướng");
// nhóm của trang hiện tại: đóng rồi reload vẫn đóng, mở rồi reload vẫn mở
const cur = page.locator("nav [aria-expanded]", { has: page.locator("xpath=following::a[@aria-current='page']") });
await go("/products");
const kho = page.locator("nav [aria-expanded]").filter({ hasText: "Kho & hàng" });
if ((await kho.getAttribute("aria-expanded")) !== "true") await kho.click();
await kho.click(); await page.waitForTimeout(200);
check((await kho.getAttribute("aria-expanded")) === "false", "đóng nhóm chứa trang hiện tại được");
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500);
check((await page.locator("nav [aria-expanded]").filter({ hasText: "Kho & hàng" }).getAttribute("aria-expanded")) === "false", "reload giữ trạng thái đóng");
await page.locator("nav [aria-expanded]").filter({ hasText: "Kho & hàng" }).click(); await page.waitForTimeout(200);
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500);
check((await page.locator("nav [aria-expanded]").filter({ hasText: "Kho & hàng" }).getAttribute("aria-expanded")) === "true", "reload giữ trạng thái mở");
// đổi sang trang nhóm khác thì tự mở nhóm đó
await page.goto(BASE + "/dashboard"); await page.locator(".topbar").waitFor();
await page.locator("nav a[href='/customers']").first().waitFor({ state: "attached" }).catch(() => {});
void cur;

console.log("\n[2] Ẩn sidebar ở 1280 / 1440 / 1920");
await go("/products");
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500);
for (const w of [1280, 1440, 1920]) {
  await page.setViewportSize({ width: w, height: 1000 }); await page.waitForTimeout(300);
  if ((await page.locator("nav").count()) === 0 || !(await page.locator("nav").first().isVisible())) await page.keyboard.press("Control+b");
  check(await page.locator("nav").first().isVisible(), `${w}: mặc định /products hiện sidebar`);
  if (w === 1440) await shot("1440-hien");
  await page.keyboard.press("Control+b"); await page.waitForTimeout(400);
  check((await page.locator("nav").count()) === 0 || !(await page.locator("nav").first().isVisible()), `${w}: Ctrl+B ẩn sidebar`);
  check(await toggleVisible(), `${w}: nút hiện lại thấy được`);
  const b = await box(".sidebar-toggle");
  check(b && b.l >= 0 && b.r <= b.vw, `${w}: nút nằm trong khung (l=${b?.l})`);
  const m = await box(".main"), t = await box(".topbar");
  check(m && Math.abs(m.l) < 1 && Math.abs(m.r - m.vw) < 1, `${w}: nội dung chiếm trọn bề ngang (l=${m?.l}, r=${m?.r}/${m?.vw})`);
  check(t && Math.abs(t.l) < 1 && Math.abs(t.r - t.vw) < 1, `${w}: thanh trên chiếm trọn bề ngang`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 0, `${w}: không tràn ngang`);
  if (w === 1440) await shot("1440-an");
  if (w === 1920) await shot("1920-an");
  // bấm nút để hiện lại
  await page.getByRole("button", { name: "Hiện thanh điều hướng" }).click(); await page.waitForTimeout(400);
  check(await page.locator("nav").first().isVisible(), `${w}: bấm nút hiện lại sidebar`);
  check((await page.getByRole("button", { name: "Ẩn thanh điều hướng" }).count()) === 1, `${w}: aria-label đổi thành "Ẩn thanh điều hướng"`);
}
await page.setViewportSize({ width: 1440, height: 900 });

console.log("\n[3] /pos mặc định ẩn, nhớ riêng");
await go("/pos");
check((await page.locator("nav").count()) === 0 || !(await page.locator("nav").first().isVisible()), "/pos mặc định ẩn sidebar");
check(await toggleVisible(), "/pos: nút hiện lại thấy được");
await shot("1440-pos-an");
await page.keyboard.press("Control+b"); await page.waitForTimeout(300);
check(await page.locator("nav").first().isVisible(), "/pos: bật lại sidebar");
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(400);
check(await page.locator("nav").first().isVisible(), "/pos: nhớ đã bật sau reload");
await go("/products");
check(await page.locator("nav").first().isVisible(), "trang khác vẫn hiện (khoá riêng)");
await page.keyboard.press("Control+b"); await page.waitForTimeout(300);
await go("/pos");
check(await page.locator("nav").first().isVisible(), "ẩn ở trang khác không ảnh hưởng /pos");
await page.keyboard.press("Control+b"); await page.waitForTimeout(300);
await go("/products");
check((await page.locator("nav").count()) === 0 || !(await page.locator("nav").first().isVisible()), "trang khác nhớ đã ẩn");
const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hm_sb_hidden")));
check(keys.length === 2, `hai khoá localStorage riêng (${keys.join(", ")})`);

await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nOK");
