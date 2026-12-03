// Ảnh chụp màn gom NHÓM 3 (Đặt hàng NCC + Website) ở 1440, 1920 và 390.
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/f3 9733
//       BASE=http://localhost:9733 SEED=1 node scripts/shots-nhom3.mjs
// SEED=1: nhập kho ít rồi bán phần lớn qua POS để vài mặt hàng xuống dưới mức cần đặt (Gợi ý đặt hàng có dữ liệu thật).
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9733";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const SIZES = {
  "1440": { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  "1920": { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, ...common },
  "390": { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common },
};
const want = (process.env.SIZES ?? Object.keys(SIZES).join(",")).split(",");
const SCREENS = (process.env.ONLY ?? "ncc-goi-y,ncc-don,ncc-tu-ncc,website-khu-vuc,website-noi-dung").split(",");
const PATHS = { "ncc-goi-y": "/purchasing", "ncc-don": "/purchase-orders", "ncc-tu-ncc": "/ncc-inbox", "website-khu-vuc": "/delivery-zones", "website-noi-dung": "/website" };
const NAME = (s) => (s.startsWith("ncc") ? "gom-ncc" + s.slice(3) : "gom-website" + s.slice(7));

const browser = await chromium.launch();
const errs = [], over = [];
const J = async (page, method, path, body) => {
  const r = await page.request.fetch(BASE + "/api/v1" + path, { method, data: body, headers: { "X-Requested-With": "hm-erp", "content-type": "application/json" } });
  const t = await r.text();
  return { status: r.status(), body: t ? JSON.parse(t) : null };
};
const login = async (page) => {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill("chu");
  await page.getByLabel("Mật khẩu").fill(PASS);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
};

if (process.env.SEED === "1") {
  const ctx = await browser.newContext(SIZES["1440"]);
  const page = await ctx.newPage();
  await login(page);
  const prods = (await J(page, "GET", "/products?limit=200&active=1")).body.items;
  const byId = new Map(prods.map((p) => [p.id, p]));
  const links = [];
  for (const p of prods.slice(0, 40)) { const r = await J(page, "GET", `/product-suppliers?productId=${p.id}`); if (r.body?.items?.length) links.push(p); }
  const pick = links.slice(0, 9);
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const doc = (await J(page, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 2 })).body;
  for (const [i, p] of pick.entries()) await J(page, "POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 12 + i * 2, unitCost: 25000 + i * 9000, expiresAt: exp });
  console.log("post", (await J(page, "POST", `/stock-docs/${doc.id}/post`, {})).status);
  console.log("shift", (await J(page, "POST", "/shifts/open", { openingCash: 2000000 })).status);
  for (const [i, p] of pick.entries()) {
    const r = await J(page, "POST", "/pos/orders", { clientUuid: crypto.randomUUID(), lines: [{ productId: p.id, unit: p.baseUnit, qty: 9 + i * 2 - (i % 3) }], payments: [{ method: "cash", amount: 100000000 }] });
    console.log("bán", p.name, r.status, r.status >= 300 ? JSON.stringify(r.body).slice(0, 200) : "");
  }
  await ctx.close();
  console.log("đã tạo dữ liệu mẫu", pick.map((p) => p.name).join(", "));
}

for (const tag of want) {
  const ctx = await browser.newContext(SIZES[tag]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errs.push(`[${tag}] pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(`[${tag}] console ${m.text()}`); });
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && !/auth\/me$/.test(r.url())) errs.push(`[${tag}] ${r.status()} ${r.url()}`); });
  await login(page);
  const isRail = async () => page.evaluate(() => !!document.querySelector(".sidebar.collapsed, [data-collapsed='true']"));
  for (const s of SCREENS) {
    try {
      await page.goto(BASE + PATHS[s]); await page.locator("#main").waitFor();
      if (tag !== "390" && (await isRail())) { await page.keyboard.press("Control+b"); await page.waitForTimeout(300); }
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(900);
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (w[0] > w[1]) over.push(`[${tag}] ${s}: scrollWidth ${w[0]} > ${w[1]}`);
      await page.screenshot({ path: join(OUT, `${NAME(s)}-${tag}.png`) });
      if (s === "website-khu-vuc" && tag === "390") {
        await page.screenshot({ path: join(OUT, `${NAME(s)}-full-${tag}.png`), fullPage: true });
        // Mở một khu vực để thấy trạng thái lưu tự động
        await page.getByTestId("zone-list").locator("button.dt-card").first().click(); await page.waitForTimeout(600);
        await page.screenshot({ path: join(OUT, `${NAME(s)}-sua-${tag}.png`) });
      }
      if (s === "website-khu-vuc" && tag === "1440") {
        // Sửa phí giao → chờ lưu tự động → chụp trạng thái "Đã lưu"
        const fee = page.getByLabel("Phí giao (₫)");
        const old = await fee.inputValue();
        await fee.fill("16000"); await page.waitForTimeout(1800);
        await page.screenshot({ path: join(OUT, `${NAME(s)}-da-luu-${tag}.png`) });
        await fee.fill(old.replace(/\D/g, "")); await page.waitForTimeout(1500);
      }
    } catch (e) { errs.push(`[${tag}] ${s}: ${e.message.split("\n")[0]}`); }
  }
  await ctx.close();
}
await browser.close();
if (over.length) console.error("TRÀN NGANG:\n" + over.join("\n"));
if (errs.length) console.error(errs.join("\n"));
console.log("xong");
