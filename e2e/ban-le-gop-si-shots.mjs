// Gộp bán lẻ + sỉ ở POS: bỏ "Nhập theo bảng", ghi nợ bật mặc định (chi nhánh + khách chưa hạn mức), "Chuyển thành đơn sỉ" mang giỏ sang Tạo đơn sỉ.
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/ghinosi 9861 && SHOTS=0 BASE=http://localhost:9861 node e2e/smoke.mjs
// Chạy:     BASE=http://localhost:9861 node e2e/ban-le-gop-si-shots.mjs   (SHOTS=0 bỏ ảnh)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9861";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); } ok(m); }
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const camel = (v) => Array.isArray(v) ? v.map(camel) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), camel(x)])) : v;
const apiGet = async (ctx, p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()}`); return camel(await r.json()); };
const apiSend = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return camel(await r.json()); };
const shot = async (page, name) => { if (!SHOTS) return; await page.waitForTimeout(500); await page.screenshot({ path: join(DIR, name) }); };

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function login(page) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}
async function openPos(page) {
  await page.goto(BASE + "/pos");
  const open = page.getByRole("heading", { name: "Mở ca bán hàng" });
  await open.or(page.getByLabel("Tìm sản phẩm")).first().waitFor();
  if (await open.isVisible()) {
    await page.getByLabel("Tiền đầu ca (₫)").fill("500000");
    await page.getByRole("button", { name: "Mở ca", exact: true }).click();
  }
  await page.getByLabel("Tìm sản phẩm").first().waitFor();
}
async function attachCustomer(page, name) {
  const pc = page.getByRole("button", { name: /^(Gắn khách|Đổi khách)$/ });
  if (await pc.isVisible().catch(() => false)) await pc.click();
  else await page.getByTestId("pos-customer").getByRole("button").first().click();
  const dlg = page.getByRole("dialog", { name: "Gắn khách hàng" });
  await dlg.getByLabel("Tên, mã hoặc số điện thoại").fill(name);
  await dlg.locator("button.dt-card", { hasText: name }).first().click();
  await page.getByTestId("pos-customer").getByText(name).waitFor();
}
async function addProducts(page, names) {
  for (const n of names) {
    await page.getByLabel("Tìm sản phẩm").first().fill(n);
    await page.waitForTimeout(700);
    await page.getByLabel("Tìm sản phẩm").first().press("Enter");
    await page.waitForTimeout(500);
    await page.getByLabel("Tìm sản phẩm").first().fill("");
  }
}

try {
  const o = await browser.newContext(desktop);
  const page = await o.newPage();
  page.setDefaultTimeout(10000);
  await login(page);
  // dữ liệu: khách sỉ 2 chi nhánh, hạn mức 5tr; khách lẻ chưa hạn mức
  const grp = (await apiGet(o, "/customer-groups")).items?.[0]?.id ?? 1;
  const SI = `Cty Sỉ ${RUN}`, LE = `Chị Lẻ ${RUN}`;
  const si = await apiSend(o, "POST", "/customers", { name: SI, type: "b2b", customerGroupId: grp, creditLimit: 5000000, paymentTermsDays: 7, phone: "0907" + String(Math.floor(Math.random() * 900000) + 100000), contacts: [{ name: "Kế toán", isReceiver: true }], addresses: [{ label: "Kho Quận 7", address: "1 Nguyễn Văn Linh", isDefault: true }, { label: "Cửa hàng Thủ Đức", address: "22 Võ Văn Ngân" }] });
  assert(si.id > 0, "tạo khách sỉ 2 chi nhánh");
  const le = await apiSend(o, "POST", "/pos/customers", { name: LE, phone: "0905" + String(Math.floor(Math.random() * 900000) + 100000) });
  assert(le.id > 0, "tạo khách lẻ chưa hạn mức");
  const cfg = await apiGet(o, "/pos/credit-config");
  assert(cfg.enabled === true, "bán nợ tại quầy bật mặc định");

  await openPos(page);
  // 1. thanh chế độ không còn "Nhập theo bảng"
  assert((await page.getByTestId("pos-mode-table").count()) === 0, "không còn nút Nhập theo bảng");
  assert((await page.getByText("Nhập theo bảng").count()) === 0, "không còn chữ Nhập theo bảng");
  await page.evaluate(() => localStorage.setItem("hm_pos_view", "table"));
  await page.reload();
  await page.getByLabel("Tìm sản phẩm").first().waitFor();
  assert((await page.getByRole("radio", { name: "⚡ Bán nhanh" }).getAttribute("aria-checked")) === "true", "giá trị 'table' cũ trong localStorage → về Bán nhanh");

  await addProducts(page, ["Táo", "Cam"]);
  await attachCustomer(page, SI);
  await shot(page, "pos-gop-si-1440-giohang.png");
  const toB2b = page.getByTestId("pos-to-b2b");
  await toB2b.waitFor();
  ok("nút Chuyển thành đơn sỉ hiện khi giỏ có hàng");

  // 2. thanh toán: ghi nợ + chọn chi nhánh
  await page.getByRole("radio", { name: "Ghi nợ" }).click();
  await page.getByTestId("pos-branch").waitFor();
  assert((await page.getByTestId("pos-branch").locator("option").count()) === 2, "khách sỉ có 2 chi nhánh để chọn");
  await shot(page, "pos-gop-si-1440-ghino-chinhanh.png");

  // 3. khách chưa hạn mức
  await attachCustomer(page, LE);
  await page.getByRole("radio", { name: "Ghi nợ" }).click();
  await page.getByTestId("pos-credit-nolimit").waitFor();
  ok("khách chưa hạn mức: báo rõ 'Khách chưa có hạn mức nợ — đặt hạn mức'");
  await shot(page, "pos-gop-si-1440-chua-han-muc.png");

  // 4. chuyển thành đơn sỉ
  await attachCustomer(page, SI);
  await page.getByTestId("pos-to-b2b").click();
  await page.getByRole("button", { name: "Chuyển sang đơn sỉ" }).click();
  await page.waitForURL(/\/b2b-orders\/moi\?from=pos/);
  await page.locator(".ds-lines, [role=table]").first().waitFor();
  await page.waitForTimeout(1500);
  assert((await page.getByText(SI).count()) > 0, "OrderForm điền sẵn khách");
  await shot(page, "pos-gop-si-1440-orderform.png");
  await openPos(page);
  assert((await page.getByTestId("pos-to-b2b").count()) === 0, "giỏ POS đã xoá sau khi chuyển");

  // 390
  const m = await browser.newContext(mobile);
  const mp = await m.newPage();
  mp.setDefaultTimeout(10000);
  await login(mp);
  await openPos(mp);
  await shot(mp, "pos-gop-si-390-ban.png");
  const w = await mp.evaluate(() => document.documentElement.scrollWidth);
  assert(w <= 390, `390px không tràn ngang (${w})`);
  await mp.getByLabel("Tìm sản phẩm").first().fill("Táo");
  await mp.waitForTimeout(800);
  await mp.locator(".ptile").first().click();
  await mp.getByRole("button", { name: "Xong", exact: true }).click();
  await mp.getByRole("button", { name: /Xem giỏ/ }).first().click();
  await mp.waitForTimeout(500);
  await shot(mp, "pos-gop-si-390-giohang.png");
  if (await mp.getByTestId("pos-to-b2b").count()) {
    await mp.getByTestId("pos-to-b2b").click();
    await mp.getByRole("button", { name: "Chuyển sang đơn sỉ" }).click();
    await mp.waitForURL(/\/b2b-orders\/moi\?from=pos/);
    await mp.waitForTimeout(1500);
    await shot(mp, "pos-gop-si-390-orderform.png");
    const w2 = await mp.evaluate(() => document.documentElement.scrollWidth);
    assert(w2 <= 390, `390px OrderForm không tràn ngang (${w2})`);
  }
} catch (e) {
  failures.push(String(e?.stack ?? e));
  console.error(e);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
