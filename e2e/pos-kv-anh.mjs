// Ảnh màn Bán hàng kiểu KiotViet (PR #71) để đặt cạnh bản thiết kế docs/wip/thiet-ke-kiotviet/anh/*.png:
//   1440 Bán nhanh (sidebar dải icon), 1440 sidebar mở (Ctrl+B), 1920, 1440 Bán thường, điện thoại 390 (giỏ + màn chọn hàng).
// Giỏ dựng sẵn qua localStorage (hm_pos_tabs) từ dữ liệu thật của /products để mọi ảnh cùng một giỏ: Táo 1,25 kg, Lê 0,5 kg, Dưa 2 trái, Cải.
// Chạy trên DB MỚI:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-anh 9811
//                    BASE=http://localhost:9811 node e2e/pos-kv-anh.mjs      (OUT=thư mục ảnh, mặc định docs/screenshots)
// Mỗi ảnh còn kiểm: không tràn ngang, nút THANH TOÁN hiện trong khung nhìn.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9811";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const DIR = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const check = (c, m) => { if (c) console.log("  ✓ " + m); else { failures.push(m); console.error("  ✗ " + m); } };

const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const camel = (v) => Array.isArray(v) ? v.map(camel) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), camel(x)])) : v;
const api = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return camel(await r.json()); };

const browser = await chromium.launch();
const base = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", deviceScaleFactor: 2 };
async function session(opts) {
  const ctx = await browser.newContext({ ...base, ...opts });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => failures.push("pageerror: " + e.message));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u); await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor();
  return { ctx, page };
}

try {
  const o = await session({ viewport: { width: 1440, height: 900 } });
  // ---- dữ liệu: nhập kho, khuyến mãi để có gợi ý "mua thêm", khách lẻ, mở ca
  const doc = await api(o.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  for (const [productId, unit, qty, unitCost] of [[1, "kg", 200, 100000], [5, "kg", 200, 60000], [10, "trai", 200, 80000], [9, "trai", 100, 50000], [12, "trai", 100, 40000]]) await api(o.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
  await api(o.ctx, "POST", `/stock-docs/${doc.id}/post`);
  const promo = await api(o.ctx, "POST", "/promotions", { name: "Giảm 50.000đ đơn từ 1 triệu", kind: "amount", valueAmount: 50000, minOrder: 1000000, channels: ["pos"], startsAt: "2020-01-01", endsAt: "2099-12-31" });
  await api(o.ctx, "POST", `/promotions/${promo.id}/submit`);
  const cust = await api(o.ctx, "POST", "/pos/customers", { name: `Chị Hương ${RUN}`, phone: "0912" + String(Math.floor(Math.random() * 900000) + 100000) });
  const cur = await api(o.ctx, "GET", "/shifts/current").catch(() => null);
  if (!(cur?.shift ?? cur)?.id) await api(o.ctx, "POST", "/shifts/open", { openingCash: 500000 }).catch(async () => {
    // mở ca qua giao diện nếu API khác tên
    await o.page.goto(BASE + "/pos"); await o.page.getByLabel("Tiền đầu ca (₫)").fill("500000");
    await o.page.getByRole("button", { name: "Mở ca", exact: true }).click(); await o.page.locator(".toast").first().waitFor();
  });
  const prods = (await api(o.ctx, "GET", "/products?ids=1,5,10,12&limit=10")).items;
  const P = (id) => prods.find((p) => p.id === id);
  const line = (p, unit, qty) => ({ key: `k-${p.id}-${RUN}`, product: p, unit, qty, discount: 0 });
  const lines = [line(P(1), "kg", 1.25), line(P(5), "kg", 0.5), line(P(10), "trai", 2), line(P(12), "trai", 1)].filter((l) => l.product);
  const tabs = { tabs: [{ id: "t1", lines, cartId: `c1-${RUN}`, discount: 0, note: "", customer: { id: cust.id, name: cust.name, phone: cust.phone }, sellerId: null, charges: [] }, { id: "t2", lines: [], cartId: `c2-${RUN}`, discount: 0, note: "", customer: null, sellerId: null, charges: [] }], active: "t1" };
  const seed = async (page, view = "list") => {
    await page.evaluate(([t, v]) => { localStorage.setItem("hm_pos_tabs", JSON.stringify(t)); localStorage.setItem("hm_pos_view", v); }, [tabs, view]);
  };
  const ready = async (page) => {
    await page.goto(BASE + "/pos"); await page.getByLabel("Tìm sản phẩm").first().waitFor();
    if (await page.getByRole("heading", { name: "Mở ca bán hàng" }).isVisible().catch(() => false)) {
      await page.getByLabel("Tiền đầu ca (₫)").fill("500000"); await page.getByRole("button", { name: "Mở ca", exact: true }).click();
      await page.getByLabel("Tìm sản phẩm").first().waitFor();
    }
    await page.waitForTimeout(1200); // xem trước khuyến mãi, giá theo khách
  };
  const snap = async (page, name, w) => {
    await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(300);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= w, `${name}: không tràn ngang (scrollWidth=${sw})`);
    const pay = page.getByRole("button", { name: /^Thanh toán/i }).last();
    const box = await pay.boundingBox().catch(() => null);
    const vh = page.viewportSize().height;
    check(!!box && box.y >= 0 && box.y + box.height <= vh + 1, `${name}: nút THANH TOÁN nằm trong khung nhìn`);
    await page.screenshot({ path: join(DIR, name) });
    console.log("  ảnh", name);
  };

  // ---- 1440 Bán nhanh, dải icon
  await o.page.goto(BASE + "/pos"); await seed(o.page);
  await ready(o.page);
  const isRail = () => o.page.evaluate(() => { const n = document.querySelector('nav[aria-label="Điều hướng"]'); return !!n && n.getBoundingClientRect().width < 100; });
  if (!(await isRail())) { await o.page.keyboard.press("Control+b"); await o.page.waitForTimeout(500); }
  check(await isRail(), "1440: sidebar thu về dải icon");
  await snap(o.page, "pos-kv-1440-ban-nhanh.png", 1440);
  // ---- 1440 sidebar mở
  await o.page.keyboard.press("Control+b"); await o.page.waitForTimeout(600);
  check(!(await isRail()), "1440: Ctrl+B mở sidebar");
  await snap(o.page, "pos-kv-1440-sidebar-mo.png", 1440);
  await o.page.keyboard.press("Control+b"); await o.page.waitForTimeout(400);
  // ---- 1440 Bán thường
  await seed(o.page, "grid"); await ready(o.page);
  await o.page.getByTestId("pos-photo-grid").waitFor().catch(() => {});
  await snap(o.page, "pos-kv-1440-ban-thuong.png", 1440);
  await seed(o.page, "list");

  // ---- 1920
  const w = await session({ viewport: { width: 1920, height: 1080 } });
  await w.page.goto(BASE + "/pos"); await seed(w.page); await ready(w.page);
  await snap(w.page, "pos-kv-1920.png", 1920);

  // ---- điện thoại 390: giỏ (P2) và màn chọn hàng (P1)
  const m = await session({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await m.page.goto(BASE + "/pos"); await seed(m.page); await ready(m.page);
  await m.page.getByRole("button", { name: /^Xem giỏ/ }).click();
  await m.page.getByTestId("m-cart-lines").waitFor();
  await m.page.waitForTimeout(800);
  await snap(m.page, "pos-kv-390.png", 390);
  await m.page.getByRole("button", { name: "+ Thêm hàng" }).click();
  await m.page.waitForTimeout(500);
  const sw = await m.page.evaluate(() => document.documentElement.scrollWidth);
  check(sw <= 390, `390 chọn hàng: không tràn ngang (scrollWidth=${sw})`);
  await m.page.screenshot({ path: join(DIR, "pos-kv-390-chon-hang.png") }); console.log("  ảnh pos-kv-390-chon-hang.png");
  // gõ tìm ngay ở màn giỏ → gợi ý thả xuống
  await m.page.getByRole("button", { name: /^Xem giỏ/ }).click();
  await m.page.getByLabel("Tìm sản phẩm").fill("Bưởi");
  await m.page.getByRole("group", { name: "Hàng hoá tìm thấy" }).getByRole("button").first().waitFor();
  await m.page.waitForTimeout(300);
  await m.page.screenshot({ path: join(DIR, "pos-kv-390-tim.png") }); console.log("  ảnh pos-kv-390-tim.png");
} catch (e) {
  failures.push("EXCEPTION: " + (e.stack ?? e.message));
  console.error(e);
}
await browser.close();
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length}\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (ảnh pos-kv)"));
process.exit(failures.length ? 1 : 0);
