// Ảnh màn Tạo đơn sỉ theo bản thiết kế KiotViet (docs/wip/thiet-ke-kiotviet/DonSi*.dc.html):
// 1440 dải icon, 1440 sidebar mở (Ctrl+B), 1920, 390 và màn nhiều chi nhánh (dán bảng 3 chi nhánh → 3 tab).
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-dsshots 9911
// Chạy:     BASE=http://localhost:9911 node e2e/donsi-kv-shots.mjs   (SHOT_DIR mặc định docs/screenshots)
// Có kiểm tra tối thiểu: không tràn ngang ở 390, chân cố định nằm trong khung nhìn, không lỗi console.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9911";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-4);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const browser = await chromium.launch();
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
async function newPage(w, h, mobile = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`console.error: ${m.text()}`); });
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const api = async (ctx, method, path, data) => {
  const r = await ctx.request.fetch(BASE + "/api/v1" + path, { method, headers: hdr, data });
  if (!r.ok()) throw new Error(`${method} ${path} ${r.status()} ${await r.text()}`);
  return r.json();
};
const shot = async (page, name) => {
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(DIR, name) });
  console.log("  ảnh " + name);
};

const NAMES = ["Cải ngọt", "Cà chua", "Nấm đùi gà", "Hành lá"];
const QTY = [10, 8, 5, 2];
try {
  const d = await newPage(1440, 900);
  // ---- dữ liệu: khách mẹ 3 chi nhánh, hạn mức 20tr, tồn kho (Nấm đùi gà thiếu 1 kg) ----
  const prods = [];
  for (const n of NAMES) { const r = await api(d.ctx, "GET", `/products?q=${encodeURIComponent(n)}&limit=5&active=1`); const p = r.items.find((x) => x.name === n) ?? r.items[0]; prods.push(p); }
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await api(d.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const [i, p] of prods.entries()) await api(d.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: i === 2 ? 4 : 30, unitCost: 10000, expiresAt: exp });
  await api(d.ctx, "POST", `/stock-docs/${doc.id}/post`, {});
  const name = `Nhà hàng Sen Việt ${RUN}`;
  const cu = await api(d.ctx, "POST", "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 20_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Chị Mai", phone: "0909123123", isReceiver: true }],
    addresses: [{ label: "Tây Hồ", address: "12 Quảng An, Tây Hồ", isDefault: true }, { label: "Cầu Giấy", address: "8 Trần Thái Tông" }, { label: "Đống Đa", address: "5 Thái Hà" }],
  });
  ok(`khách ${cu.code} 3 chi nhánh`);

  const fillOrder = async (page) => {
    await page.goto(`${BASE}/b2b-orders/moi?customerId=${cu.id}`);
    await page.getByText(name).first().waitFor();
    for (const [i, p] of prods.entries()) {
      const s = page.getByLabel("Tìm hàng").first();
      await s.fill(p.sku ?? p.name);
      await page.getByRole("button", { name: new RegExp(`^${p.name} · `) }).first().click();
      const q = page.getByLabel("Số lượng", { exact: true }).nth(i);
      await q.fill(String(QTY[i]));
      await q.blur();
    }
    const sua = page.getByRole("button", { name: `Sửa dòng ${prods[0].name}` });
    if (await sua.count()) await sua.click(); // điện thoại: phần ghi chú / CK nằm sau nút ⋯
    await page.getByLabel("Ghi chú dòng").first().fill("Lá non");
    if (await sua.count()) await page.getByRole("button", { name: `Đóng sửa dòng ${prods[0].name}` }).click();
    await page.keyboard.press("Tab");
    await page.waitForTimeout(800);
  };

  // ---- 1440 dải icon (Ctrl+B thu sidebar; trang khác /pos mặc định mở rộng) ----
  await fillOrder(d.page);
  await d.page.locator("body").click({ position: { x: 5, y: 890 } }).catch(() => {});
  await d.page.keyboard.press("Control+b");
  await d.page.waitForTimeout(500);
  await shot(d.page, "donsi-kv-1440-dai-icon.png");
  // ---- 1440 sidebar mở ----
  await d.page.keyboard.press("Control+b");
  await d.page.waitForTimeout(500);
  await shot(d.page, "donsi-kv-1440-sidebar-mo.png");
  await d.page.keyboard.press("Control+b"); // về dải icon cho ảnh nhiều chi nhánh
  // ---- 1920 ----
  const w = await newPage(1920, 1080);
  await fillOrder(w.page);
  await shot(w.page, "donsi-kv-1920.png");
  // ---- 390 ----
  const m = await newPage(390, 844, true);
  await fillOrder(m.page);
  await m.page.evaluate(() => window.scrollTo(0, 0));
  await shot(m.page, "donsi-kv-390.png");
  const sw = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `390: không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
  const fb = await m.page.getByRole("region", { name: "Tổng và lưu đơn" }).boundingBox();
  assert(!!fb && fb.y + fb.height <= 845, "390: chân cố định (tổng + nút lưu) nằm trong khung nhìn");

  // ---- nhiều chi nhánh: dán bảng 3 cột chi nhánh → 3 tab ----
  const TSV = [["TÊN NVL", "ĐVT", "Tây Hồ", "Cầu Giấy", "Đống Đa"], [prods[0], "10", "6", ""], [prods[1], "8", "4", "3"], [prods[2], "5", "", "2"], [prods[3], "2", "3", ""]].map((r) => (typeof r[0] === "string" ? r : [r[0].name, r[0].baseUnit, ...r.slice(1)]))
    .map((r) => r.join("\t")).join("\n");
  const openTabs = async (page) => {
    await page.goto(`${BASE}/b2b-orders/bulk`);
    await page.getByPlaceholder("Gõ tên, mã hoặc SĐT khách…").fill(RUN);
    await page.getByRole("option", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "Dán từ Excel" }).click();
    await page.getByLabel("Bảng dán từ Excel").fill(TSV);
    await page.getByRole("button", { name: "Đọc bảng" }).click();
    const btn = page.getByRole("region", { name: "Tóm tắt đơn" }).getByRole("button", { name: /^Mở \d+ tab chi nhánh/ });
    await btn.waitFor();
    for (let i = 0; i < 40 && !(await btn.isEnabled()); i++) await page.waitForTimeout(250);
    if (!(await btn.isEnabled())) await page.screenshot({ path: join(DIR, "debug-bulk.png"), fullPage: true });
    await btn.click();
    await page.waitForURL(/\/b2b-orders\/moi\?from=bulk/);
    await page.getByRole("tab", { name: /Đống Đa/ }).waitFor();
    await page.getByLabel("Số lượng", { exact: true }).first().waitFor();
    await page.waitForTimeout(800);
  };
  await openTabs(d.page);
  assert((await d.page.getByRole("tab").count()) === 3, "3 tab chi nhánh");
  await shot(d.page, "donsi-kv-nhieu-cn-1440.png");
  await openTabs(m.page);
  await m.page.evaluate(() => window.scrollTo(0, 0));
  await shot(m.page, "donsi-kv-nhieu-cn-390.png");
  const sw2 = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw2.sw <= sw2.iw + 1, `390 nhiều chi nhánh: không tràn ngang (${sw2.sw} ≤ ${sw2.iw})`);
} catch (e) {
  fail("Lỗi: " + e.message);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nẢnh đơn sỉ KiotViet: xong.");
