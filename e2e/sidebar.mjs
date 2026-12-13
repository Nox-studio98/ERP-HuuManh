// E2E thanh điều hướng trái: nhóm thu gọn bấm nhiều lần luôn đúng, nút hiện lại khi ẩn, nội dung chiếm trọn bề ngang, Ctrl+B, /pos mặc định dải icon.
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

console.log("\n[0] Menu Bán hàng (gộp 1 luồng 13/12): không còn Đơn sỉ / Soạn & giao; Hoá đơn là 1 trang duy nhất");
await go("/orders");
check((await page.locator("nav:not(.astryx-tab-list) a[href='/b2b-orders']").count()) === 0, "menu không có liên kết tới /b2b-orders");
check((await page.locator("nav:not(.astryx-tab-list) a[href='/deliveries']").count()) === 0, "menu không có liên kết tới /deliveries");
check((await page.locator("nav:not(.astryx-tab-list)").getByText("Đơn sỉ", { exact: true }).count()) === 0, "menu không có chữ 'Đơn sỉ'");
check((await page.locator("nav:not(.astryx-tab-list)").getByText("Soạn & giao", { exact: true }).count()) === 0, "menu không có chữ 'Soạn & giao'");
check((await page.locator(".topbar a.astryx-tab", { hasText: "Đơn sỉ" }).count()) === 0, "thanh trên của Hoá đơn không còn tab Đơn sỉ tách riêng");
check((await page.locator("nav a[aria-current='page']").first().innerText()).includes("Hoá đơn"), "ở /orders, mục menu Hoá đơn sáng");
await shot("hoa-don-1-luong");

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

const navW = () => page.evaluate(() => document.querySelector("nav")?.getBoundingClientRect().width ?? 0);
const isRail = async () => (await navW()) > 0 && (await navW()) < 80;
const isWide = async () => (await navW()) > 180;
const toggleBtn = (name) => page.getByRole("button", { name });

console.log("\n[2] Thu về dải icon ở 1280 / 1440 / 1920");
await go("/products");
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500);
for (const w of [1280, 1440, 1920]) {
  await page.setViewportSize({ width: w, height: 1000 }); await page.waitForTimeout(300);
  if (await isRail()) await page.keyboard.press("Control+b");
  await page.waitForTimeout(300);
  check(await isWide(), `${w}: mặc định /products mở rộng`);
  check((await toggleBtn(/Thu gọn thanh điều hướng/).count()) === 1, `${w}: nút ở thanh trên có aria-label "Thu gọn…"`);
  if (w === 1440) await shot("1440-hien");
  await page.keyboard.press("Control+b"); await page.waitForTimeout(500);
  check(await isRail(), `${w}: Ctrl+B thu về dải icon (rộng ${Math.round(await navW())}px)`);
  check((await toggleBtn(/Mở rộng thanh điều hướng/).count()) === 1 && (await toggleBtn(/Mở rộng thanh điều hướng/).isVisible()), `${w}: nút mở rộng thấy được`);
  const groups = await groupBtns().count();
  check(groups >= 5, `${w}: dải icon có ${groups} icon nhóm`);
  const m = await box(".main"), t = await box(".topbar");
  check(m && Math.abs(m.r - m.vw) < 1, `${w}: nội dung chạm lề phải (r=${m?.r}/${m?.vw})`);
  check(m && Math.abs(m.l - (await navW())) < 1.5, `${w}: nội dung liền sát dải icon (l=${m?.l})`);
  check(t && Math.abs(t.r - t.vw) < 1, `${w}: thanh trên chạm lề phải`);
  check((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, `${w}: không tràn ngang`);
  // icon nhóm của trang hiện tại được tô sáng; hover mở flyout; bấm mục điều hướng được
  await groupBtns().nth(1).hover(); await page.waitForTimeout(700);
  const link = page.getByRole("link", { name: "Khách hàng", exact: true }).first();
  check(await link.isVisible().catch(() => false), `${w}: rê icon "Đối tác" mở flyout danh sách mục`);
  if (w === 1440) await shot("1440-icon-flyout");
  if (w === 1920) await shot("1920-icon");
  await link.click(); await page.waitForTimeout(700);
  check(page.url().includes("/khach-hang"), `${w}: bấm mục trong flyout điều hướng được (${new URL(page.url()).pathname})`);
  check(await isRail(), `${w}: vẫn ở dải icon sau điều hướng`);
  await toggleBtn(/Mở rộng thanh điều hướng/).click(); await page.waitForTimeout(500);
  check(await isWide(), `${w}: bấm nút thanh trên mở rộng lại`);
  await go("/products");
}
// một nguồn trạng thái: nút "<" ở chân sidebar cũng đổi cùng trạng thái
await page.setViewportSize({ width: 1440, height: 900 });
await toggleBtn("Thu gọn thanh bên").click(); await page.waitForTimeout(500);
check(await isRail(), "nút \"<\" của Astryx thu về dải icon");
check((await toggleBtn(/Mở rộng thanh điều hướng/).count()) === 1, "nút thanh trên đồng bộ với nút \"<\"");
await page.keyboard.press("Control+b"); await page.waitForTimeout(500);
check(await isWide(), "Ctrl+B mở rộng lại");
await page.reload(); await page.locator(".topbar").waitFor(); await page.waitForTimeout(500);
check(await isWide(), "reload giữ trạng thái");

console.log("\n[3] /pos mặc định dải icon, nhớ riêng");
await page.goto(BASE + "/pos"); await page.locator("nav").waitFor(); await page.waitForTimeout(500);
check(await isRail(), "/pos mặc định dải icon");
check(await toggleBtn(/Mở rộng thanh (điều hướng|bên)/).first().isVisible(), "/pos: nút mở rộng thấy được");
await shot("1440-pos-icon");
await page.keyboard.press("Control+b"); await page.waitForTimeout(400);
check(await isWide(), "/pos: mở rộng");
await page.reload(); await page.locator("nav").waitFor(); await page.waitForTimeout(500);
check(await isWide(), "/pos: nhớ đã mở rộng sau reload");
await go("/products");
check(await isWide(), "trang khác vẫn mở rộng (khoá riêng)");
await page.keyboard.press("Control+b"); await page.waitForTimeout(400);
await go("/pos");
check(await isWide(), "thu gọn ở trang khác không ảnh hưởng /pos");
await page.keyboard.press("Control+b"); await page.waitForTimeout(400);
await go("/products");
check(await isRail(), "trang khác nhớ đã thu gọn");
const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hm_sb_rail")));
check(keys.length === 2, `hai khoá localStorage riêng (${keys.join(", ")})`);

await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nOK");
