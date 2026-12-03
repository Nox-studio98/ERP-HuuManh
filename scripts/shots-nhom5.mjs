// Ảnh chụp màn gom NHÓM 5 (Báo cáo + Cài đặt) ở 1440, 1920 và 390.
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/f5 9735
//       BASE=http://localhost:9735 SEED=1 node scripts/shots-nhom5.mjs
// SEED=1: mở ca + bán vài đơn POS trong tháng để báo cáo có số liệu; tạo tài khoản thu ngân để chụp đối chứng quyền.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9735";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
// Tài khoản thu ngân tạm chỉ dùng trên DB local dựng cho ảnh chụp; mật khẩu sinh ngẫu nhiên mỗi lần chạy
const rnd = () => "Tn-" + crypto.randomUUID().slice(0, 12) + "-9a";
const CASHIER = { u: "thungan5", tmp: rnd(), np: rnd() };
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const SIZES = {
  "1440": { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  "1920": { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, ...common },
  "390": { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common },
};
const want = (process.env.SIZES ?? Object.keys(SIZES).join(",")).split(",");
const SCREENS = (process.env.ONLY ?? "baocao-tonghop,baocao-cuoingay,baocao-banhang,baocao-taichinh,baocao-xuatexcel,caidat").split(",");
const PATHS = { "baocao-tonghop": "/reports", "baocao-cuoingay": "/reports/daily", "baocao-banhang": "/sales-reports", "baocao-taichinh": "/fin-reports", "baocao-xuatexcel": "/exports", caidat: "/settings" };

const browser = await chromium.launch();
const errs = [], over = [];
const J = async (page, method, path, body) => {
  const r = await page.request.fetch(BASE + "/api/v1" + path, { method, data: body, headers: { "X-Requested-With": "hm-erp", "content-type": "application/json" } });
  const t = await r.text();
  let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  return { status: r.status(), body: b };
};
const login = async (page, u = "chu", p = PASS, np) => {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  if (np) {
    await page.getByLabel("Mật khẩu hiện tại").fill(p);
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(np);
    await page.getByLabel("Nhập lại mật khẩu mới").fill(np);
    await page.getByRole("button", { name: "Đổi mật khẩu" }).click();
  }
  await page.locator("#main").waitFor();
};

if (process.env.SEED === "1") {
  const ctx = await browser.newContext(SIZES["1440"]);
  const page = await ctx.newPage();
  await login(page);
  const prods = (await J(page, "GET", "/products?limit=200&active=1")).body.items;
  const pick = prods.slice(0, 8);
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const doc = (await J(page, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 2 })).body;
  for (const [i, p] of pick.entries()) await J(page, "POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 60 + i * 5, unitCost: 18000 + i * 7000, expiresAt: exp });
  console.log("nhập kho", (await J(page, "POST", `/stock-docs/${doc.id}/post`, {})).status);
  console.log("mở ca", (await J(page, "POST", "/shifts/open", { openingCash: 2000000 })).status);
  for (let k = 0; k < 12; k++) {
    const a = pick[k % pick.length], b = pick[(k * 3 + 1) % pick.length];
    const method = k % 3 === 0 ? "transfer" : "cash";
    const r = await J(page, "POST", "/pos/orders", { clientUuid: crypto.randomUUID(), lines: [{ productId: a.id, unit: a.baseUnit, qty: 1 + (k % 4) }, { productId: b.id, unit: b.baseUnit, qty: 2 }], payments: [{ method: "cash", amount: 100000000 }] });
    if (r.status >= 300) console.log("bán lỗi", r.status, JSON.stringify(r.body).slice(0, 200));
  }
  const u = await J(page, "POST", "/users", { username: CASHIER.u, fullName: "Thu ngân (ảnh chụp)", role: "cashier", tempPassword: CASHIER.tmp });
  console.log("tạo thu ngân", u.status);
  await ctx.close();
}

for (const tag of want) {
  const ctx = await browser.newContext(SIZES[tag]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errs.push(`[${tag}] pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(`[${tag}] console ${m.text()}`); });
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && !/auth\/me$/.test(r.url())) errs.push(`[${tag}] ${r.status()} ${r.url()}`); });
  await login(page);
  for (const s of SCREENS) {
    try {
      await page.goto(BASE + PATHS[s]); await page.locator("#main").waitFor();
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(900);
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (w[0] > w[1]) over.push(`[${tag}] ${s}: scrollWidth ${w[0]} > ${w[1]}`);
      await page.screenshot({ path: join(OUT, `gom-${s}-${tag}.png`) });
      if (s === "baocao-tonghop" && tag !== "390") {
        await page.getByRole("button", { name: "Báo cáo", exact: true }).click(); await page.waitForTimeout(500);
        await page.screenshot({ path: join(OUT, `gom-baocao-tonghop-dangbang-${tag}.png`) });
        await page.getByRole("button", { name: "Biểu đồ", exact: true }).click();
      }
      if (s === "baocao-tonghop" && tag === "1440") {
        await page.emulateMedia({ media: "print" });
        await page.evaluate(() => document.body.classList.add("rpt-printing"));
        await page.screenshot({ path: join(OUT, `gom-baocao-in-${tag}.png`), fullPage: true });
        await page.evaluate(() => document.body.classList.remove("rpt-printing"));
        await page.emulateMedia({ media: "screen" });
      }
      if (s === "caidat") {
        await page.getByRole("button", { name: /Bán hàng & giá/ }).first().click(); await page.waitForTimeout(500);
        await page.screenshot({ path: join(OUT, `gom-caidat-banhang-${tag}.png`) });
        // Bật/tắt tại chỗ một tham số kiểu bool → thanh "Lưu cài đặt" xuất hiện
        await page.locator('.set-row[data-key="pos.tare_enabled"]').getByRole("switch").click(); await page.waitForTimeout(400);
        await page.screenshot({ path: join(OUT, `gom-caidat-congtac-${tag}.png`) });
        await page.locator('.set-row[data-key="pos.tare_enabled"]').getByRole("switch").click();
        if (tag === "1440") {
          await page.getByRole("button", { name: /Online\/website/ }).first().click(); await page.waitForTimeout(500);
          await page.locator('.set-row[data-key="ncc.portal_enabled"]').getByRole("switch").click(); await page.waitForTimeout(700);
          await page.screenshot({ path: join(OUT, `gom-caidat-canxacnhan-${tag}.png`) });
          await page.getByRole("button", { name: "Quay lại" }).click();
        }
      }
    } catch (e) { errs.push(`[${tag}] ${s}: ${e.message.split("\n")[0]}`); }
  }
  await ctx.close();
}

// Đối chứng quyền: thu ngân xem báo cáo cuối ngày / bán hàng (không có giá vốn, lãi gộp)
if (process.env.SEED === "1") {
  const ctx = await browser.newContext(SIZES["1440"]);
  const page = await ctx.newPage();
  await login(page, CASHIER.u, CASHIER.tmp, CASHIER.np);
  for (const [s, p] of [["cuoingay", "/reports/daily"], ["banhang", "/sales-reports"], ["tonghop", "/reports"]]) {
    await page.goto(BASE + p); await page.locator("#main").waitFor();
    await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(800);
    const txt = await page.locator("#main").innerText();
    console.log(`[thu ngân] ${p}: có "giá vốn"=${/giá vốn/i.test(txt)} "lãi gộp"=${/lãi gộp/i.test(txt)}`);
    await page.screenshot({ path: join(OUT, `gom-baocao-thungan-${s}-1440.png`) });
  }
  await ctx.close();
}
await browser.close();
if (over.length) console.error("TRÀN NGANG:\n" + over.join("\n"));
if (errs.length) console.error(errs.join("\n"));
console.log("xong");
