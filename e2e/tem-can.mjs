// E2E POS: tem cân EAN-13 (2 + mã hàng 5 số + gram 6 số + số kiểm) quét bằng máy quét giả lập, và bán hàng loại Dịch vụ ở POS.
// Chạy trên DB MỚI:  bash scripts/e2e-db.sh .wrangler/e-tc 9731 && BASE=http://localhost:9731 SHOTS=0 node e2e/tem-can.mjs
// Biến: BASE, OWNER_USER / OWNER_PASS, SHOTS=0 bỏ chụp ảnh. Dữ liệu chuẩn bị qua API.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8871";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
const SELLER_NAME = `Người bán ${RUN}`;
const NEWPW = "MatKhau-Moi-2026";
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

// phản hồi 4xx được CHỦ ĐÍCH mong đợi (mỗi lần gọi cho phép đúng một phản hồi)
const allowed = [];
const allow = (status, re, why) => allowed.push({ status, re, why, used: 0 });
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (r.status() === 401 && /\/auth\/me$/.test(u.pathname)) return;
    const hit = allowed.find((a) => a.status === r.status() && a.re.test(u.pathname) && a.used === 0);
    if (hit) { hit.used++; return; }
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  watch(page, who);
  return { ctx, page };
}
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(DIR, name) });
};
const toastOk = (page, re) => page.locator(".toast").filter({ hasText: re }).first().waitFor();
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
// máy chủ trả snake_case ở một số phản hồi; giao diện tự chuyển sang camelCase (src/web/api.ts) → bộ E2E làm tương tự
const camel = (v) => Array.isArray(v) ? v.map(camel) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), camel(x)])) : v;
const apiGet = async (ctx, p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()}`); return camel(await r.json()); };
const apiSend = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const apiPost = (ctx, p, data) => apiSend(ctx, "POST", p, data);
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
const noOverflow = async (page, what) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(w <= 390, `390px: ${what} không tràn ngang (scrollWidth=${w})`);
};
/** Trên điện thoại giỏ nằm ở màn riêng: bấm "Xem giỏ" nếu có. Trên PC giỏ luôn hiện. */
const showCart = async (page) => {
  const b = page.getByRole("button", { name: /^Xem giỏ/ });
  if (await b.isVisible().catch(() => false)) await b.click();
  await page.locator(".grand, [data-testid=m-cart-total]").first().waitFor();
};
const tabBadge = async (page, i) => {
  const n = page.getByTestId(`pos-tab-${i}`).locator(".pos-tab-n");
  return (await n.count()) ? parseInt(await n.innerText(), 10) : 0;
};
const tabCount = (page) => page.locator('[data-testid^="pos-tab-"]:not([data-testid="pos-tab-add"])').count();
/** Máy tính: panel thanh toán luôn hiện bên phải (không có hộp thoại); điện thoại: màn P3. */
const isDesk = (page) => page.getByTestId("pos-desk").isVisible().catch(() => false);
const payScope = (page) => page.getByTestId("pos-panel").or(page.getByTestId("m-checkout"));
async function openPay(page) { if (!(await isDesk(page))) await page.getByRole("button", { name: /^Thanh toán/ }).click(); return payScope(page); }
/** Chọn phương thức (máy tính: radio ở panel; điện thoại: chip ở P3). */
async function pickMethod(page, k, label) { if (await isDesk(page)) await page.getByTestId(`pos-method-${k}`).click(); else await page.getByTestId("m-checkout").getByRole("button", { name: label, exact: true }).click(); }
const payButton = async (page, re) => ((await isDesk(page)) ? page.getByTestId("pos-pay") : page.getByTestId("m-checkout").getByRole("button", { name: re }));
async function donePay(page, re = /^Hoàn tất/) { await (await payButton(page, re)).click(); }
/** Thêm hàng: ô ô hàng (điện thoại / Bán thường) hoặc gõ vào ô tìm rồi chọn gợi ý (máy tính, Bán nhanh). */
const addProduct = async (page, name) => {
  const b = page.getByRole("button", { name: `Thêm ${name}`, exact: true });
  if (!(await b.first().isVisible().catch(() => false))) await page.getByLabel("Tìm sản phẩm").fill(name);
  await b.click();
};
const digits = (s) => parseInt(String(s).replace(/\D/g, ""), 10);
async function payCash(page) {
  await openPay(page);
  await donePay(page);
  const rcpt = page.getByRole("dialog", { name: "Hoá đơn" });
  await rcpt.getByText("HOÁ ĐƠN BÁN HÀNG").waitFor();
  const code = (await rcpt.getByTestId("receipt-code").innerText()).trim();
  await rcpt.getByRole("button", { name: "Đơn mới" }).click();
  return code;
}
const findOrder = async (ctx, code) => {
  const list = (await apiGet(ctx, "/orders?limit=100")).items;
  const o = list.find((x) => x.code === code);
  if (!o) throw new Error("không thấy đơn " + code);
  return apiGet(ctx, "/orders/" + o.id);
};


const ean13Check = (d12) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 === 0 ? 1 : 3); return (10 - (s % 10)) % 10; };
const temCan = (productId, grams) => { const b = `2${String(productId).padStart(5, "0")}${String(grams).padStart(6, "0")}`; return b + ean13Check(b); };
const swallow = async (page) => { await page.evaluate(() => document.activeElement?.blur?.()); };

try {
  step("Chuẩn bị: nhập kho Táo Envy (bán theo cân), tạo hàng Dịch vụ + đặt giá");
  const o = await newPage(desktop, "owner");
  await login(o.page, OWNER.u, OWNER.p);
  await apiPost(o.ctx, "/shifts/open", { openingCash: 0 }).catch(() => {}); // POS chỉ hiện ô tìm sản phẩm khi đã mở ca
  const doc = await apiPost(o.ctx, "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await apiPost(o.ctx, `/stock-docs/${doc.id}/lines`, { productId: 1, unit: "kg", qty: 100, unitCost: 100000, expiresAt: exp });
  await apiPost(o.ctx, `/stock-docs/${doc.id}/post`);
  const SVC = `Phí gọt cắt ${RUN}`;
  const svc = await apiPost(o.ctx, "/products", { sku: `PGC-${RUN}`, name: SVC, baseUnit: "lan", kind: "service", sellByWeight: false });
  await apiPost(o.ctx, "/prices/bulk", { priceListId: 1, items: [{ productId: svc.id, unitPrice: 20000 }], overrideMargin: true, note: "E2E dịch vụ" });
  const taoPrice = (await apiGet(o.ctx, "/products/1")).price;
  assert(taoPrice > 0, `Táo Envy có giá bán ${taoPrice}`);
  const lotBefore = (await apiGet(o.ctx, "/stock/lots?productId=1")).items.reduce((s, l) => s + (l.qtyOnHandMilli ?? 0), 0);

  const run = async (who, opts) => {
    const { page } = who;
    await go(page, "/pos");
    await page.getByLabel("Tìm sản phẩm").waitFor();
    await page.getByTestId("pos-settings").click();
    const sc = page.getByTestId("pos-scanner-on");
    if (!(await sc.isChecked())) await sc.check();
    await page.keyboard.press("Escape");
    await page.locator(".sheet-back").waitFor({ state: "detached" });
    await swallow(page);
  };
  await run(o);

  step("Tem cân: quét 001250 → thêm đúng hàng, đúng 1,25 kg, tính theo giá hiện hành");
  const T1 = temCan(1, 1250);
  await o.page.keyboard.type(T1, { delay: 5 });
  await o.page.keyboard.press("Enter");
  await toastOk(o.page, /Đã thêm: Táo Envy · 1\.25/);
  const qtyInput = o.page.getByLabel("Số lượng Táo Envy").last();
  assert(/^1[,.]25$/.test(await qtyInput.inputValue()), "dòng Táo Envy có khối lượng 1,25 kg từ tem");
  await shot(o.page, "tem-can-1440.png");

  step("Tem cân sai số kiểm: báo lỗi riêng, không thêm hàng");
  allow(422, /\/products\/lookup$/, "tem cân sai số kiểm");
  const bad = T1.slice(0, 12) + String((Number(T1[12]) + 1) % 10);
  const nBefore = await o.page.locator(".pk-row").count();
  await swallow(o.page);
  await o.page.keyboard.type(bad, { delay: 5 });
  await o.page.keyboard.press("Enter");
  await toastOk(o.page, /sai số kiểm/);
  assert((await o.page.locator(".pk-row").count()) === nBefore, "tem lỗi không thêm dòng vào giỏ");

  step("Tem cân thứ hai cùng hàng: có cộng dồn hoặc thêm dòng, tổng khối lượng 1,25 + 0,5");
  await swallow(o.page);
  await o.page.keyboard.type(temCan(1, 500), { delay: 5 });
  await o.page.keyboard.press("Enter");
  await toastOk(o.page, /Đã thêm: Táo Envy · 0\.5/);
  const qtys = await o.page.locator('input[aria-label="Số lượng Táo Envy"]').evaluateAll((els) => els.map((e) => parseFloat(e.value.replace(",", "."))).filter((n) => !Number.isNaN(n)));
  assert(Math.abs(qtys.reduce((a, b) => a + b, 0) - 1.75) < 1e-9, `tổng khối lượng Táo Envy trong giỏ = 1,75 (${qtys.join(" + ")})`);

  step("Dịch vụ ở POS: thêm hàng Dịch vụ cùng hàng thật, bán tiền mặt; dịch vụ không trừ kho");
  await o.page.getByLabel("Tìm sản phẩm").fill(SVC);
  await addProduct(o.page, SVC);
  await o.page.getByLabel("Tìm sản phẩm").fill("");
  assert((await o.page.getByLabel(`Số lượng ${SVC}`).count()) > 0, "giỏ có dòng dịch vụ");
  assert(!(await o.page.getByRole("button", { name: `Cân ${SVC}` }).count()), "dòng dịch vụ không có nút Cân");
  await o.page.getByLabel(`Số lượng ${SVC}`).last().fill("2");
  const code = await payCash(o.page);
  const ord = await findOrder(o.ctx, code);
  const svcLine = ord.lines.find((l) => l.productId === svc.id);
  const taoLines = ord.lines.filter((l) => l.productId === 1);
  // thuế GTGT theo loại khách (mặc định từ migration 0098): khách lẻ chịu 5% cộng thêm → so tiền hàng trước thuế, tổng = tiền hàng + thuế
  const net = (l) => l.lineTotal - (l.vatAmount ?? 0);
  const vatSum = ord.lines.reduce((s, l) => s + (l.vatAmount ?? 0), 0);
  assert(svcLine && svcLine.qtyMilli === 2000 && net(svcLine) === 40000, `đơn ${code}: dịch vụ 2 lần = 40.000 trước thuế (${svcLine && net(svcLine)})`);
  assert(taoLines.reduce((s, l) => s + l.qtyMilli, 0) === 1750, "đơn: Táo Envy 1,75 kg");
  assert(Math.abs(ord.total - vatSum - (Math.round(1.75 * taoPrice) + 40000)) <= 2, `tổng đơn ${ord.total} = 1,75 kg × giá + 40.000 + thuế ${vatSum}`);
  const lotAfter = (await apiGet(o.ctx, "/stock/lots?productId=1")).items.reduce((s, l) => s + (l.qtyOnHandMilli ?? 0), 0);
  assert(lotBefore - lotAfter === 1750, `kho Táo Envy giảm đúng 1,75 kg (${lotBefore - lotAfter} milli)`);
  const svcLots = (await apiGet(o.ctx, `/stock/lots?productId=${svc.id}`)).items ?? [];
  assert(svcLots.length === 0, "dịch vụ không có lô tồn");

  step("Đơn chỉ có Dịch vụ cũng bán được");
  await go(o.page, "/pos");
  await o.page.getByLabel("Tìm sản phẩm").fill(SVC);
  await addProduct(o.page, SVC);
  const code2 = await payCash(o.page);
  const ord2 = await findOrder(o.ctx, code2);
  assert(ord2.total - (ord2.lines[0]?.vatAmount ?? 0) === 20000 && ord2.lines.length === 1, `đơn ${code2} chỉ dịch vụ = 20.000 trước thuế (tổng ${ord2.total})`);

  step("[390] Quét tem cân trên điện thoại (máy quét ngoài) → giỏ có Táo Envy");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await run(m);
  await m.page.keyboard.type(temCan(1, 2000), { delay: 5 });
  await m.page.keyboard.press("Enter");
  await toastOk(m.page, /Đã thêm: Táo Envy · 2/);
  await showCart(m.page);
  await noOverflow(m.page, "POS giỏ có tem cân");
  await shot(m.page, "tem-can-390.png");
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
for (const a of allowed) if (a.used === 0) fail(`phản hồi ${a.status} chủ đích (${a.why}) không xảy ra`);
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ tem-can)"));
process.exit(failures.length ? 1 : 0);
