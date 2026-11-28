// E2E màn "Thiết kế giỏ quà" (chủ cửa hàng): tạo giỏ → thêm thành phần → chi phí khác → đặt giá theo biên → lưu & áp giá
// → + biến thể → đóng giỏ từ kho (điền sẵn, extra_cost mặc định) → vốn tăng thì cảnh báo biên (giá không đổi).
// Giao diện thật + Worker thật, DB mới. Dựng: bash scripts/e2e-db.sh .wrangler/e-gift 9301
// Chạy:  ERP=http://localhost:9301 SHOTS=1 node e2e/gift-designer.mjs   (ảnh: SHOT_DIR, mặc định docs/screenshots)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const ERP = process.env.ERP ?? "http://localhost:9301";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }
const digits = (s) => parseInt(String(s).replace(/[^\d]/g, ""), 10);
const ceil50 = (n) => Math.ceil(n / 50000) * 50000;

function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => { const u = new URL(r.url()); if (r.status() >= 400 && u.pathname.startsWith("/api/")) fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()}`); });
}
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  watch(page, who);
  const r = await ctx.request.post(ERP + "/api/auth/login", { data: { username: OWNER.u, password: OWNER.p }, headers: { "X-Requested-With": "hm-erp" } });
  if (!r.ok()) throw new Error("đăng nhập thất bại " + r.status());
  return { ctx, page };
}
// ảnh PC: nâng chiều cao khung nhìn để chụp trọn trang mà menu trái cố định không bị chụp lặp
const tall = async (page, name) => { if (!SHOTS) return; await page.setViewportSize({ width: 1440, height: 1500 }); await page.waitForTimeout(200); await shot(page, name); await page.setViewportSize({ width: 1440, height: 900 }); };
const shot = async (page, name, o = {}) => { if (!SHOTS) return; await page.locator(".toast").first().waitFor({ state: "detached", timeout: 7000 }).catch(() => {}); await page.screenshot({ path: join(DIR, name), ...o }); };
const noHScroll = async (page, what) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert(over <= 1, `${what}: không tràn ngang (${over}px)`);
};
let token = "";
async function erp(method, path, body) {
  const r = await fetch(ERP + "/api/v1" + path, { method, headers: { Authorization: "Bearer " + token, "X-Requested-With": "hm-erp", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); const j = t ? JSON.parse(t) : null;
  if (!r.ok) throw new Error(`ERP ${method} ${path} → ${r.status} ${t.slice(0, 300)}`);
  return j;
}
const scrollTo = async (page, name) => { await page.getByRole("heading", { name }).evaluate((e) => e.scrollIntoView({ block: "start" })); await page.evaluate(() => window.scrollBy(0, -80)); await page.waitForTimeout(150); };
const goErp = async (page, path) => { await page.goto(ERP + path); await page.locator("main, .main").first().waitFor(); };
const toastOk = (page, re) => page.locator(".toast", { hasText: re }).first().waitFor();

let exitCode = 0, pg, mb;
try {
  step("Dựng dữ liệu: đăng nhập, hàng bao bì (nhóm 900), nhập kho trái cây + bao bì");
  const lr = await fetch(ERP + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "hm-erp" }, body: JSON.stringify({ username: OWNER.u, password: OWNER.p }) });
  if (!lr.ok) throw new Error("Không đăng nhập được ERP: " + lr.status);
  token = (await lr.json()).token;
  const mk = async (sku, name, unit) => (await erp("POST", "/products", { sku: `${sku}-${RUN}`, name, groupId: 900, baseUnit: unit })).id;
  const hop = await mk("E2E-HOP", `Giỏ mây E2E ${RUN}`, "cai");
  const no = await mk("E2E-NO", `Nơ lụa E2E ${RUN}`, "bo");
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
  const doc = await erp("POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 2 });
  for (const [pid, unit, qty, cost, e] of [[1, "kg", 80, 95000, exp], [2, "kg", 80, 150000, exp], [4, "kg", 80, 150000, soon], [hop, "cai", 6, 65000, null], [no, "bo", 40, 15000, null]])
    await erp("POST", `/stock-docs/${doc.id}/lines`, { productId: pid, unit, qty, unitCost: cost, ...(e ? { expiresAt: e } : {}) });
  await erp("POST", `/stock-docs/${doc.id}/post`, {});
  ok("đã nhập kho: Táo, Nho, Kiwi (HSD gần), giỏ mây ×6, nơ ×40");

  const d = await newPage(desktop, "chủ-PC");
  pg = d.page;

  step("Mở màn Thiết kế giỏ quà (PC 1440): có giỏ chưa gán mẫu từ seed");
  await goErp(pg, "/bundles");
  await pg.getByRole("heading", { name: "Thành phần cho 1 giỏ" }).waitFor();
  await pg.getByRole("tab", { name: "Thiết kế giỏ" }).waitFor();
  assert(await pg.getByLabel("Giỏ đang thiết kế").locator("optgroup[label='Giỏ chưa gán mẫu']").count() === 1, "danh sách có nhóm “Giỏ chưa gán mẫu”");
  assert((await pg.locator(".gd-table tbody tr").count()) >= 3, "giỏ quà Tết (seed) có ≥ 3 thành phần");

  step("Tạo mẫu giỏ mới ngay trên màn");
  await pg.getByRole("button", { name: "+ Giỏ mới" }).click();
  await pg.getByLabel("Tên mẫu giỏ (vd Giỏ Tết Phú Quý)").fill(`Giỏ Tết Phú Quý ${RUN}`);
  await pg.getByRole("button", { name: "Tạo giỏ" }).click();
  await pg.locator(".gd-name", { hasText: `Giỏ Tết Phú Quý ${RUN} — size M` }).waitFor();
  ok("đã tạo giỏ “Giỏ Tết Phú Quý — size M”");

  step("Thêm thành phần: trái cây + bao bì (cột Thêm hàng), chỉnh số lượng");
  const add = async (search, label) => {
    await pg.getByLabel("Tìm trái cây, bao bì, thiệp…").fill(search);
    await pg.getByRole("button", { name: `Thêm ${label}` }).first().click();
  };
  await add("Táo Envy", "Táo Envy");
  await add("Nho xanh", "Nho xanh Úc");
  await add("Kiwi", "Kiwi vàng");
  await add(`Giỏ mây E2E ${RUN}`, `Giỏ mây E2E ${RUN}`);
  await add(`Nơ lụa E2E ${RUN}`, `Nơ lụa E2E ${RUN}`);
  await pg.getByLabel("Tìm trái cây, bao bì, thiệp…").fill("");
  await pg.getByRole("textbox", { name: "Số lượng Táo Envy" }).fill("1,5");
  await pg.getByRole("textbox", { name: "Số lượng Nho xanh Úc" }).fill("0,6");
  await pg.getByRole("textbox", { name: "Số lượng Kiwi vàng" }).fill("0,4");
  await pg.getByRole("textbox", { name: `Số lượng Giỏ mây E2E ${RUN}` }).fill("1");
  await pg.getByRole("textbox", { name: `Số lượng Nơ lụa E2E ${RUN}` }).fill("1");
  assert((await pg.locator(".gd-sec").allInnerTexts()).join("|").match(/trái cây.*bao bì/is), "thành phần chia 2 phần: Trái cây / Bao bì & trang trí");

  step("Chi phí khác (không trừ kho) → tổng giá vốn");
  await pg.getByRole("button", { name: "+ Chi phí khác" }).click();
  await pg.getByLabel("Tên chi phí").fill("Công đóng giỏ");
  await pg.getByLabel(/^Số tiền/).fill("20000");
  // giá vốn hiển thị = Σ(vốn đơn vị × số lượng) + 20.000 (đọc vốn từng dòng trên màn)
  const unit = async (re) => digits(await pg.locator(".gd-table tbody tr", { hasText: re }).locator("td.num").first().innerText());
  const line = async (re) => digits(await pg.locator(".gd-table tbody tr", { hasText: re }).locator("td.r").nth(1).innerText());
  assert((await unit(/Giỏ mây/)) === 65000 && (await line(/Giỏ mây/)) === 65000, "dòng Giỏ mây: vốn 65.000 × 1 = 65.000");
  const sumLines = (await line(/Táo Envy/)) + (await line(/Nho xanh/)) + (await line(/Kiwi/)) + 65000 + 15000 + 20000;
  const uiCost = digits(await pg.getByTestId("gd-cost").innerText());
  assert(uiCost === sumLines && uiCost > 0, `giá vốn 1 giỏ ${uiCost.toLocaleString("vi-VN")} = Σ dòng + công đóng giỏ`);
  await pg.getByRole("button", { name: "Lưu thiết kế" }).click();
  await toastOk(pg, /Đã lưu thiết kế/);
  const prodId = (await erp("GET", `/products?limit=200&q=${encodeURIComponent("Giỏ Tết Phú Quý " + RUN)}`)).items[0].id;
  const v1 = await erp("GET", `/gift/designs/${prodId}`);
  assert(v1.cost.total === uiCost && v1.cost.extra === 20000 && v1.cost.packaging === 80000, `máy chủ tính cùng giá vốn (${v1.cost.total}), bao bì 80.000, chi phí khác 20.000`);

  step("Đặt giá theo biên lãi 35%, làm tròn lên 50.000 → Lưu & áp giá bán");
  await pg.getByRole("tab", { name: "Biên lãi", exact: true }).click();
  await pg.getByLabel("Biên lãi mục tiêu").fill("3500");
  await pg.getByRole("tab", { name: "50.000", exact: true }).click();
  const expectPrice = ceil50(Math.ceil((v1.cost.total * 10000) / 6500));
  assert(digits(await pg.getByTestId("gd-price").innerText()) === expectPrice, `giá đề xuất ${expectPrice.toLocaleString("vi-VN")}`);
  const realBp = Math.round(((expectPrice - v1.cost.total) * 10000) / expectPrice);
  assert((await pg.getByTestId("gd-real").innerText()).replace(/\s/g, "").includes((realBp / 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 }).replace(/\s/g, "")), "biên thực sau làm tròn hiển thị đúng");
  await noHScroll(pg, "Thiết kế giỏ quà (1440)");
  await tall(pg, "gift-1440-design.png");
  await pg.getByRole("button", { name: "Lưu & áp giá bán" }).first().click();
  await toastOk(pg, /Đã áp giá bán/);
  const q = await erp("GET", `/prices/quote?productId=${prodId}&channel=pos`);
  assert(q.unitPrice === expectPrice, `giá bán lẻ hiện hành = ${expectPrice} (qua bảng giá có sẵn)`);

  step("+ Biến thể size L: sao chép thành phần, chưa có giá");
  await pg.getByRole("button", { name: "+ Biến thể" }).click();
  await pg.getByLabel("Tên size (vd S, L, Lớn)").fill("L");
  await pg.getByRole("button", { name: "Tạo biến thể" }).click();
  await pg.locator(".gd-name", { hasText: "size L" }).waitFor();
  assert((await pg.locator(".gd-table tbody tr").count()) === 5, "biến thể L có đủ 5 thành phần sao chép");
  assert((await pg.locator(".gd-var").count()) === 2, "mẫu có 2 biến thể (M, L)");
  await pg.locator(".gd-var", { hasText: "Size M" }).click();
  await pg.locator(".gd-name", { hasText: "size M" }).waitFor();

  step("Tồn & hạn: đóng tối đa N giỏ (giới hạn bởi giỏ mây), cảnh báo HSD Kiwi");
  await pg.getByText("Đóng được tối đa 6 giỏ").waitFor();
  ok("hiện “Đóng được tối đa 6 giỏ” (6 giỏ mây)");
  await pg.getByText(/Kiwi vàng HSD/).first().waitFor();
  ok("cảnh báo thành phần HSD sắp hết");

  step("Đóng 6 giỏ ngay từ kho: điền sẵn, extra_cost mặc định = công 20.000 × 6");
  await pg.getByRole("button", { name: "Đóng 6 giỏ ngay từ kho" }).click();
  await pg.getByLabel("Số giỏ cần đóng").waitFor();
  assert((await pg.getByLabel("Số giỏ cần đóng").inputValue()) === "6", "số giỏ điền sẵn = 6");
  await pg.waitForFunction(() => /120\.000/.test(document.querySelector('input[inputmode="numeric"][placeholder="0"]')?.value ?? ""), null, { timeout: 8000 });
  assert(digits(await pg.getByLabel("Chi phí đóng gói thêm (₫)").inputValue()) === 120000, "chi phí đóng gói mặc định = 120.000");
  await pg.getByText("Đủ", { exact: true }).first().waitFor();
  await shot(pg, "gift-1440-assemble.png");
  await pg.getByRole("button", { name: "Đóng 6 giỏ" }).click();
  await pg.getByText(/Đã đóng giỏ/).first().waitFor();
  const asm = (await erp("GET", "/assembly-orders")).items[0];
  assert(asm.extraCost === 120000 && asm.qtyMilli === 6000, "lệnh đóng giỏ: extra_cost 120.000, 6 giỏ");
  const stock = (await erp("GET", `/products?limit=200&q=${encodeURIComponent("Giỏ Tết Phú Quý " + RUN + " — size M")}`)).items[0].availableMilli;
  assert(stock === 6000, "tồn giỏ quà tăng 6");

  step("Giá vốn thành phần tăng → cảnh báo biên; giá bán KHÔNG tự đổi");
  const doc2 = await erp("POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 2 });
  await erp("POST", `/stock-docs/${doc2.id}/lines`, { productId: hop, unit: "cai", qty: 6, unitCost: 400000 });
  await erp("POST", `/stock-docs/${doc2.id}/post`, {});
  await goErp(pg, "/bundles");
  await pg.getByLabel("Giỏ đang thiết kế").selectOption({ label: `Giỏ Tết Phú Quý ${RUN} — size M  ⚠` });
  await pg.locator("[role=alert]", { hasText: /thấp hơn ngưỡng 30%/ }).waitFor();
  await pg.getByText(/giỏ biên thấp/).first().waitFor();
  const q2 = await erp("GET", `/prices/quote?productId=${prodId}&channel=pos`);
  assert(q2.unitPrice === expectPrice, "giá bán vẫn giữ nguyên sau khi vốn tăng");
  await noHScroll(pg, "Thiết kế giỏ quà có cảnh báo");
  await tall(pg, "gift-1440-alert.png");
  await d.ctx.close();

  step("Điện thoại 390px: màn thiết kế + thanh chốt giá");
  const m = await newPage(mobile, "chủ-ĐT");
  mb = m.page;
  await goErp(mb, "/bundles");
  await mb.getByLabel("Giỏ đang thiết kế").selectOption({ label: `Giỏ Tết Phú Quý ${RUN} — size M  ⚠` });
  await mb.getByRole("heading", { name: "Thành phần cho 1 giỏ" }).waitFor();
  await mb.locator(".gd-mob").waitFor();
  await noHScroll(mb, "Thiết kế giỏ quà (390)");
  await shot(mb, "gift-390-top.png");
  await scrollTo(mb, "Thành phần cho 1 giỏ");
  await shot(mb, "gift-390-components.png");
  await scrollTo(mb, "Đặt giá bán");
  await shot(mb, "gift-390-price.png");
  await scrollTo(mb, "Thêm hàng");
  await shot(mb, "gift-390-catalog.png");
  await noHScroll(mb, "Thiết kế giỏ quà (390) sau cuộn");
  await m.ctx.close();
} catch (e) {
  exitCode = 1;
  console.error("\nLỖI KỊCH BẢN:", e?.message ?? e);
  for (const [n, x] of [["pg", pg], ["mb", mb]]) if (x) await x.screenshot({ path: `${process.env.DBG_DIR ?? "/tmp"}/gift-fail-${n}.png`, fullPage: true }).catch(() => {});
}
await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi:`); failures.forEach((f) => console.error(" - " + f)); exitCode = 1; }
else if (!exitCode) console.log("\nE2E Thiết kế giỏ quà: ĐẠT");
process.exit(exitCode);
