// E2E: nhập đơn hàng loạt — phần nhiều chi nhánh (dán bảng → ghép 1 cột mới → tạo 3 đơn → xem lô → huỷ lô).
// Dựng DB:  npm run build && bash scripts/e2e-db.sh .wrangler/e-bbatch 9321
// Chạy:     BASE=http://localhost:9321 SHOT_DIR=/đường/dẫn/ảnh node e2e/bulk-batch.mjs   (SHOTS=0 để bỏ chụp ảnh)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9321";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? "/tmp/claude-0/-home-user-ERP-HuuManh/e325e702-a0d0-537d-82e2-f24292a16114/scratchpad/bulk-batch";
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const allowed = [];
const allowAlways = (status, re) => allowed.push({ status, re, used: 0 });
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (allowed.some((a) => a.status === r.status() && a.re.test(u.pathname))) return;
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}
const browser = await chromium.launch();
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  watch(page, who);
  allowAlways(401, /\/api\/auth\/me$/);
  return { ctx, page };
}
const shot = async (page, name, full = false) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(DIR, name), fullPage: full });
};
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiGet = async (ctx, path) => { const r = await ctx.request.get(BASE + "/api/v1" + path, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${path} ${r.status()}`); return r.json(); };
const apiPost = async (ctx, path, data) => { const r = await ctx.request.post(BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("main#main").waitFor(); };
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("main#main").waitFor();
}

const TSV = [
  ["TÊN NVL", "ĐVT GỌI HÀNG", "TỔNG SL", "Xã Đàn", "Láng Hạ", "Ng. Khang", "Cầu Giấy"],
  ["Táo khách gọi", "kg", "10", "5.", "3.", "2.", ""],
  ["Cam khách gọi", "kg", "2", "1.", "0,5", "", ""],   // TỔNG 2 ≠ 1,5 → lệch
  ["Nho khách gọi", "kg", "6", "", "2.", "4.", ""],
].map((r) => r.join("\t")).join("\n");

try {
  step("Chủ đăng nhập, dựng dữ liệu (khách nhiều chi nhánh + tồn kho)");
  const d = await newPage(desktop, "desktop");
  await login(d.page, OWNER.u, OWNER.p);
  const prods = (await apiGet(d.ctx, "/products?limit=200&active=1")).items.filter((p) => p.price > 0).slice(0, 3);
  assert(prods.length === 3, "có ≥3 sản phẩm có giá bán trong seed");
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await apiPost(d.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const p of prods) await apiPost(d.ctx, `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 100, unitCost: Math.round(p.price / 2), expiresAt: exp });
  await apiPost(d.ctx, `/stock-docs/${doc.id}/post`, {});
  const name = `Chuỗi Hương Sen E2E ${RUN}`;
  const cu = await apiPost(d.ctx, "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Chị Lan", phone: "0909123456", isReceiver: true }],
    addresses: [{ label: "Xã Đàn", address: "1 Xã Đàn", isDefault: true }, { label: "Láng Hạ", address: "2 Láng Hạ" }, { label: "Nguyễn Khang", address: "3 Nguyễn Khang" }],
  });
  ok(`khách ${cu.code} có 3 chi nhánh`);
  const addr = Object.fromEntries(cu.addresses.map((a) => [a.label, a.id]));

  step("Máy tính 1440: dán bảng → đọc → cột Ng. Khang chưa ghép, cột Cầu Giấy trống bị bỏ, TỔNG lệch");
  await go(d.page, `/bulk-dev?customer=${cu.id}`);
  await d.page.getByLabel("Bảng dán từ Excel").fill(TSV);
  await shot(d.page, "01-desktop-dan-bang.png");
  await d.page.getByRole("button", { name: "Đọc bảng" }).click();
  const desk = d.page.locator(".bs-desk");
  await desk.locator("table.bs-g").waitFor();
  assert((await desk.locator("thead th.br").count()) === 3, "lưới có 3 cột chi nhánh (Cầu Giấy trống cả cột đã bỏ)");
  assert((await d.page.getByText("Cột “Cầu Giấy” trống cả cột").count()) > 0, "báo cột Cầu Giấy đã bỏ qua");
  assert((await desk.locator("td.tot.bad").count()) === 1, "một ô TỔNG lệch tô đỏ (Cam)");
  assert((await desk.locator("thead th.warn").count()) === 1, "một cột chưa ghép tô vàng (Ng. Khang)");
  const createBtn = d.page.getByRole("button", { name: /^Tạo \d+ đơn/ });
  assert(await createBtn.isDisabled(), "còn việc cần xử lý → nút Tạo đang tắt");
  await shot(d.page, "02-desktop-can-xu-ly.png");

  step("Chọn sản phẩm cho 3 hàng + ghép cột mới Ng. Khang → Nguyễn Khang");
  for (let i = 0; i < 3; i++) {
    await desk.getByRole("button", { name: "Chọn sản phẩm" }).first().click();
    const dlg = d.page.getByRole("dialog").last();
    await dlg.getByRole("button", { name: new RegExp(prods[i].name) }).first().click();
  }
  assert((await desk.locator("tbody tr.need").count()) === 0, "mọi hàng đã có sản phẩm");
  await desk.getByLabel("Chi nhánh giao cho cột Ng. Khang").selectOption({ label: "Nguyễn Khang" });
  assert(await createBtn.isEnabled(), "đủ điều kiện → nút Tạo đơn bật");
  assert(/Tạo 3 đơn/.test(await createBtn.innerText()), "nút ghi 'Tạo 3 đơn'");
  await d.page.locator(".bs-brl").getByText("Nguyễn Khang").waitFor();
  await d.page.waitForFunction(() => !/≥/.test(document.querySelector(".bs-g tfoot")?.textContent ?? ""));
  await shot(d.page, "03-desktop-san-sang.png");

  step("Tạo 3 đơn → kiểm tra API: 3 đơn cùng lô, giá server, cột nhớ");
  await createBtn.click();
  await d.page.getByRole("heading", { name: "Đã tạo 3 đơn sỉ" }).waitFor();
  await shot(d.page, "04-desktop-da-tao.png");
  const batches = (await apiGet(d.ctx, `/bulk-import/batches?customerId=${cu.id}`)).items;
  assert(batches.length === 1 && batches[0].orderCount === 3 && batches[0].status === "created", "có 1 lô 3 đơn");
  const det = await apiGet(d.ctx, `/bulk-import/batches/${batches[0].id}`);
  assert(det.orders.length === 3 && det.orders.every((o) => o.status === "confirmed"), "3 đơn đã giữ hàng");
  assert(new Set(det.orders.map((o) => o.addressLabel)).size === 3, "mỗi chi nhánh một đơn");
  const cmap = await apiGet(d.ctx, `/bulk-import/column-map?customerId=${cu.id}`);
  assert(cmap.items.some((x) => x.columnNorm === "ngkhang" && x.addressId === addr["Nguyễn Khang"]), "bảng nhớ có cột 'Ng. Khang' → Nguyễn Khang");

  {
    const again = await d.ctx.request.post(BASE + "/api/v1/b2b/orders/batch", { headers: hdr, data: { customerId: cu.id, deliveryDate: det.deliveryDate, source: "sheet", clientUuid: "e2e-dup-" + RUN, orders: [{ addressId: addr["Xã Đàn"], lines: [{ productId: prods[0].id, unit: prods[0].baseUnit, qty: 1 }] }] } });
    const j = await again.json();
    assert(again.status() === 409 && j.error.code === "duplicate_batch", "tạo lô cùng khách + ngày giao → 409 duplicate_batch (client hỏi xem / tạo mới)");
  }

  step("Dán lại cùng bảng: cột Ng. Khang tự ghép từ bảng nhớ");
  await go(d.page, `/bulk-dev?customer=${cu.id}`);
  await d.page.getByLabel("Bảng dán từ Excel").fill(TSV);
  await d.page.getByRole("button", { name: "Đọc bảng" }).click();
  await d.page.locator(".bs-desk table.bs-g").waitFor();
  assert((await d.page.locator(".bs-desk thead th.warn").count()) === 0, "không còn cột chưa ghép (đã nhớ)");

  step("Thẻ Lô đã nhập: xem chi tiết lô, huỷ cả lô");
  await go(d.page, `/bulk-dev?tab=batches&customer=${cu.id}&open=${batches[0].id}`);
  await d.page.getByText(`Lô ${batches[0].id}`).first().waitFor();
  await shot(d.page, "05-desktop-lo-da-nhap.png");
  await d.page.getByRole("button", { name: "Huỷ cả lô" }).click();
  const dlg = d.page.getByRole("dialog").last();
  await dlg.getByLabel("Lý do").fill("Khách báo đổi ngày giao");
  await dlg.getByRole("button", { name: "Huỷ cả lô" }).click();
  await d.page.getByText("Đã huỷ cả lô").first().waitFor();
  const after = await apiGet(d.ctx, `/bulk-import/batches/${batches[0].id}`);
  assert(after.status === "cancelled" && after.orders.every((o) => o.status === "cancelled"), "API: lô và 3 đơn đã huỷ");
  await shot(d.page, "06-desktop-lo-da-huy.png");

  step("Thẻ Mẫu bảng khách: xem ghép cột đã nhớ");
  await go(d.page, `/bulk-dev?tab=map&customer=${cu.id}`);
  await d.page.getByText("Tên cột khách ghi").waitFor();
  await shot(d.page, "07-desktop-mau-bang.png");

  step("Điện thoại 390: dán bảng → xem theo từng chi nhánh");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await go(m.page, `/bulk-dev?customer=${cu.id}`);
  await m.page.getByLabel("Bảng dán từ Excel").fill(TSV.replace("Ng. Khang", "Ng. Khang 2"));
  await shot(m.page, "10-mobile-dan-bang.png", true);
  await m.page.getByRole("button", { name: "Đọc bảng" }).click();
  await m.page.locator(".bs-chips").waitFor();
  assert(await m.page.locator(".bs-g").isHidden(), "390px không hiện lưới 12 cột");
  await shot(m.page, "11-mobile-theo-chi-nhanh.png");
  await m.page.locator(".bs-chips button.warn").first().click();
  await shot(m.page, "12-mobile-cot-chua-ghep.png");
  await m.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await shot(m.page, "12b-mobile-cuoi-trang.png");
  await go(m.page, `/bulk-dev?tab=batches&customer=${cu.id}`);
  await m.page.locator(".dt-cards").getByText(batches[0].id).first().waitFor();
  await shot(m.page, "13-mobile-lo-da-nhap.png", true);
  await go(m.page, `/bulk-dev?tab=map&customer=${cu.id}`);
  await m.page.getByText("Tên cột khách ghi").first().waitFor().catch(() => {});
  await shot(m.page, "14-mobile-mau-bang.png", true);
} catch (e) {
  fail("Lỗi: " + e.message);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nE2E bulk-batch: đạt.");
