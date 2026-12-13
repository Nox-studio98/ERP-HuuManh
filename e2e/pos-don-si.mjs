// E2E Bán hàng 1 luồng (13/12/2026): không phân biệt sỉ/lẻ, không bắt buộc mở ca khi không thu tiền mặt,
// không có bước xác nhận soạn/giao — chốt 1 bước trừ kho, ghi công nợ/thu tiền và in hoá đơn A4 gọn ngay.
// Kiểm cả: menu gọn (ẩn Đơn sỉ & Soạn & giao), dải chi nhánh + chép đơn + chốt nhiều chi nhánh 1 lượt + in A4 hàng loạt,
// dòng 0đ (chờ giá) → lọc & Điền giá trên /orders, và giao diện điện thoại 390px.
// Chạy trên DB MỚI:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-posi 8873
//                    BASE=http://localhost:8873 SHOTS=1 node e2e/pos-don-si.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
const SI = `Quán Ốc ${RUN}`, LE = `Khách Lẻ ${RUN}`;
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (r.status() === 401 && /\/auth\/me$/.test(u.pathname)) return;
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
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
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiPost = async (ctx, p, data) => { const r = await ctx.request.post(BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const apiPut = async (ctx, p, data) => { const r = await ctx.request.put(BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`PUT ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const apiGet = async (ctx, p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()} ${await r.text()}`); return r.json(); };
async function login(page) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
const noOverflow = async (page, what, max) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(w <= max, `${max}px: ${what} không tràn ngang (scrollWidth=${w})`);
};
const addProduct = async (page, name) => {
  const b = page.getByRole("button", { name: `Thêm ${name}`, exact: true });
  if (!(await b.first().isVisible().catch(() => false))) await page.getByLabel("Tìm sản phẩm").first().fill(name);
  await b.first().click();
};
async function attachCustomer(page, name) {
  const pc = page.getByRole("button", { name: /^(Gắn khách|Đổi khách)/ });
  if (await pc.first().isVisible().catch(() => false)) await pc.first().click();
  else await page.getByTestId("pos-customer").getByRole("button").first().click();
  const dlg = page.getByRole("dialog", { name: "Gắn khách hàng" });
  await dlg.getByLabel("Tên, mã hoặc số điện thoại").fill(name);
  await dlg.locator("button.dt-card", { hasText: name }).first().click();
  await page.getByTestId("pos-customer").getByText(name).waitFor();
}
const qty = async (page, name, v) => { const i = page.getByLabel(`Số lượng ${name}`); await i.fill(String(v)); await i.press("Tab"); };

try {
  step("Chuẩn bị (API): bật bán nợ, tạo khách 2 chi nhánh, khách lẻ và 1 hàng chưa có giá (0đ)");
  const o = await newPage(desktop, "owner");
  await login(o.page);
  await apiPut(o.ctx, "/settings", { settings: { "pos.retail_credit_enabled": 1 } });
  const grp = (await apiGet(o.ctx, "/customer-groups")).items?.[0]?.id ?? 1;
  const si = await apiPost(o.ctx, "/customers", {
    name: SI, type: "b2b", customerGroupId: grp, paymentTermsDays: 7,
    phone: "09" + String(Math.floor(Math.random() * 90000000) + 10000000),
    contacts: [{ name: "Chủ quán", isReceiver: true }],
    addresses: [{ label: "CN Trần Phú", address: "85 Trần Phú", isDefault: true }, { label: "CN Nguyễn Trãi", address: "120 Nguyễn Trãi" }],
  });
  const le = await apiPost(o.ctx, "/pos/customers", { name: LE, phone: "0918" + String(Date.now()).slice(-6) });
  const pZero = await apiPost(o.ctx, "/products", { sku: "CG-" + RUN.toUpperCase(), name: `Rau chờ giá ${RUN}`, baseUnit: "kg", sellByWeight: true, units: [] });
  assert(si.id > 0 && le.id > 0 && pZero.id > 0, "đã tạo dữ liệu thử");

  const prods = (await apiGet(o.ctx, "/products?limit=40&active=1")).items.filter((p) => p.kind !== "service" && (p.price ?? 0) > 0);
  const [pa, pb] = [...prods].sort((x, y) => (y.availableMilli ?? 0) - (x.availableMilli ?? 0));
  assert(pa && pb, `có 2 hàng để bán: ${pa?.name}, ${pb?.name}`);
  // Nhập tồn khởi tạo để DB mới luôn có sẵn tồn dương cho 2 hàng thử (dùng baseUnit của từng hàng)
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const doc = await apiPost(o.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const p of [pa, pb]) {
    await apiPost(o.ctx, `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 50, unitCost: 15000, expiresAt: exp });
  }
  await apiPost(o.ctx, `/stock-docs/${doc.id}/post`, {});

  step("[1440] Menu Bán hàng gọn: chỉ còn Bán hàng · Hoá đơn · Báo giá · Ca bán hàng · Khuyến mãi (ẩn Đơn sỉ & Soạn & giao)");
  await go(o.page, "/products");
  const g = o.page.locator("nav [aria-expanded]").filter({ hasText: /^Bán hàng$/ });
  if ((await g.getAttribute("aria-expanded")) !== "true") await g.click();
  const hrefs = await o.page.locator("nav a[href]").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  assert(hrefs.some(([, h]) => h === "/pos") && hrefs.some(([, h]) => h === "/orders"), "có Bán hàng và Hoá đơn");
  assert(!hrefs.some(([, h]) => h === "/b2b-orders") && !hrefs.some(([, h]) => h === "/deliveries"), "đã ẩn Đơn sỉ và Soạn & giao khỏi sidebar");

  step("[1440] Vào /pos KHÔNG bị chặn bởi màn Mở ca; không còn công tắc Sỉ/Lẻ; bán ghi nợ 1 bước ra hoá đơn A4 ngay");
  await go(o.page, "/pos");
  await o.page.getByLabel("Tìm sản phẩm").waitFor();
  assert((await o.page.getByTestId("pos-si-switch").count()) === 0 && (await o.page.getByTestId("pos-si-panel").count()) === 0, "không còn công tắc hay panel Đơn sỉ tách riêng");
  assert(/Chưa mở ca/.test(await o.page.getByTestId("pos-shift-chip").innerText()), "chip thanh trên hiện Chưa mở ca");
  await addProduct(o.page, pa.name);
  await qty(o.page, pa.name, 2);
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-branch-strip").waitFor();
  await o.page.waitForTimeout(350);
  await o.page.getByTestId("pos-method-credit").click();
  await o.page.getByTestId("pos-credit-all").click();
  const stockBefore = (await apiGet(o.ctx, `/products?ids=${pa.id}`)).items[0].availableMilli;
  await o.page.getByTestId("pos-pay").click();
  const rc = o.page.getByRole("dialog", { name: "Hoá đơn" });
  await rc.getByText("HOÁ ĐƠN BÁN HÀNG").waitFor();
  await rc.getByTestId("receipt-code").waitFor();
  await shot(o.page, "1luong-hoa-don-a4.png");
  await rc.getByRole("button", { name: "Đơn mới" }).click();
  const stockAfter = (await apiGet(o.ctx, `/products?ids=${pa.id}`)).items[0].availableMilli;
  assert(stockAfter === stockBefore - 2000, `bán 1 bước trừ kho ngay (${stockBefore} → ${stockAfter})`);

  step("[1440] Chưa mở ca chọn Tiền mặt → cảnh báo + nút Mở ca; mở ca từ chip trên thanh");
  await addProduct(o.page, pb.name);
  await o.page.getByTestId("pos-method-cash").click();
  await o.page.getByTestId("pos-shift-warn").waitFor();
  assert(await o.page.getByTestId("pos-pay").isDisabled(), "thu tiền mặt khi chưa mở ca bị khoá");
  await o.page.getByTestId("pos-shift-chip").click();
  const shDlg = o.page.getByRole("dialog", { name: "Mở ca bán hàng" });
  await shDlg.getByLabel("Tiền đầu ca (₫)").fill("500000");
  await shDlg.getByRole("button", { name: "Mở ca", exact: true }).click();
  await shDlg.waitFor({ state: "detached" });
  assert(/Ca #/.test(await o.page.getByTestId("pos-shift-chip").innerText()), "mở ca xong chip chuyển thành Ca #...");
  await o.page.getByRole("button", { name: "Xoá giỏ" }).click();

  step("[1440] Chốt nhiều chi nhánh 1 lượt (chép đơn → Hoàn tất tất cả → In tất cả A4)");
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-branch-strip").waitFor();
  await addProduct(o.page, pa.name);
  await o.page.getByTestId("pos-branch-copy").click();
  const cpDlg = o.page.locator('[role="dialog"]').filter({ hasText: "Chép đơn sang chi nhánh khác" }).last();
  await cpDlg.getByRole("button", { name: "Chọn tất cả" }).click();
  await cpDlg.getByTestId("pos-branch-copy-go").click();
  await o.page.getByTestId("pos-batch-box").waitFor();
  await shot(o.page, "1luong-nhieu-chi-nhanh.png");
  await o.page.getByTestId("pos-batch-pay").click();
  await o.page.getByTestId("pos-batch-result").waitFor();
  const pdfWait = o.page.waitForResponse((r) => r.url().includes("/orders/print"));
  await o.page.getByTestId("pos-batch-print").click();
  const pdfRes = await pdfWait;
  assert(pdfRes.status() === 200 && (pdfRes.headers()["content-type"] ?? "").includes("pdf"), "In tất cả hoá đơn A4 trả PDF");
  await o.page.getByRole("button", { name: "Đơn mới" }).click();

  step("[1440] Bán dòng 0đ (chờ giá) → lọc Chờ giá trên /orders → Điền giá");
  await attachCustomer(o.page, SI);
  await addProduct(o.page, pZero.name);
  await o.page.getByTestId("pos-zero-price").waitFor();
  await o.page.getByTestId("pos-pay").click();
  const rc0 = o.page.getByRole("dialog", { name: "Hoá đơn" });
  const code0 = (await rc0.getByTestId("receipt-code").innerText()).trim();
  await rc0.getByRole("button", { name: "Đơn mới" }).click();

  await go(o.page, "/orders?noPrice=1");
  await o.page.getByText(code0).first().click();
  await o.page.getByTestId("order-set-prices-btn").click();
  await o.page.getByTestId("order-set-prices-form").waitFor();
  const pIn = o.page.getByLabel(new RegExp(`Đơn giá ${pZero.name}`));
  await pIn.click(); await o.page.keyboard.press("Control+A"); await o.page.keyboard.type("45000"); await o.page.keyboard.press("Tab");
  await o.page.getByTestId("order-set-prices-submit").click();
  await o.page.locator(".toast", { hasText: "Đã cập nhật giá" }).waitFor();
  ok(`đã điền giá cho đơn chờ giá ${code0}`);

  step("[390] Điện thoại: giỏ 1 luồng không có công tắc Sỉ/Lẻ, có dải chi nhánh, không tràn ngang");
  const m = await newPage(mobile, "mobile");
  await login(m.page);
  await go(m.page, "/pos");
  await m.page.getByLabel("Tìm sản phẩm").first().waitFor();
  await addProduct(m.page, pa.name);
  const q = m.page.getByTestId("m-weight-quick");
  if (await q.isVisible().catch(() => false)) await q.getByRole("button", { name: "Xong" }).click();
  await m.page.getByRole("button", { name: /^Xem giỏ/ }).first().click();
  await m.page.getByTestId("m-cart").waitFor();
  assert((await m.page.getByTestId("pos-si-switch").count()) === 0, "giỏ điện thoại không còn công tắc Sỉ/Lẻ");
  await attachCustomer(m.page, SI);
  await m.page.getByTestId("m-branch-strip").waitFor();
  await noOverflow(m.page, "giỏ 1 luồng 390px", 390);
  await shot(m.page, "1luong-mobile.png");
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ bán hàng 1 luồng)"));
process.exit(failures.length ? 1 : 0);
