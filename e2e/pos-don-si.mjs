// E2E MỘT giỏ, MỘT luồng (gom đơn sỉ vào màn Bán hàng, máy tính): công tắc "Thu tiền ngay | Đơn sỉ (giao sau)" trên cùng giỏ,
// tự bật khi chọn khách sỉ (gạt về được), giá theo khách, cột Thuế GTGT, chi nhánh / ngày giao / công nợ, "Lưu & giữ hàng" →
// đơn sỉ đúng chi nhánh / ngày / dòng + tồn được giữ, ở lại màn Bán hàng + toast "In phiếu giao", (không còn credit_blocked), Alt+S, F9,
// /pos?mode=si, ghi nợ bán tại quầy vẫn chạy khi gạt về "Thu tiền ngay". Điện thoại (390): cùng giỏ, công tắc trong giỏ, bottom sheet "Đơn sỉ" thay màn thanh toán.
// Chạy trên DB MỚI:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-posi 8873
//                    BASE=http://localhost:8873 SHOTS=1 node e2e/pos-don-si.mjs     (SHOTS=0 để bỏ ảnh; OUT=<thư mục ảnh>)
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
const SI = `Quán Sỉ ${RUN}`, LE = `Khách Lẻ ${RUN}`, NHO = `Tiệm Nhỏ ${RUN}`;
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
    if (r.status() === 409 && /\/b2b\/orders$/.test(u.pathname) && r.request().method() === "POST") return; // (cũ) credit_blocked — không còn xảy ra sau khi bỏ hạn mức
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
const tabBadge = async (page, i) => {
  const n = page.getByTestId(`pos-tab-${i}`).locator(".pos-tab-n");
  return (await n.count()) ? parseInt(await n.innerText(), 10) : 0;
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
const navW = (page) => page.evaluate(() => document.querySelector("nav")?.getBoundingClientRect().width ?? 0);
/** Dấu trên window: còn nguyên = không tải lại trang khi chuyển chế độ. */
const mark = (page) => page.evaluate(() => { window.__hmMark = 1; });
const marked = (page) => page.evaluate(() => window.__hmMark === 1);
const modeRadio = (page, name) => page.getByRole("radiogroup", { name: "Chế độ bán" }).getByRole("radio", { name });
const sw = (page, name) => page.getByTestId("pos-si-switch").getByRole("radio", { name });
const digits = (t) => Number(String(t ?? "").replace(/[^\d]/g, "") || 0);
const apiGet = async (ctx, p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const tomorrowVN = () => new Date(Date.now() + 7 * 3600e3 + 86400e3).toISOString().slice(0, 10);
const qty = async (page, name, v) => { const i = page.getByLabel(`Số lượng ${name}`); await i.fill(String(v)); await i.press("Tab"); };

try {
  step("Chuẩn bị (API): khách sỉ 2 chi nhánh, khách 1 chi nhánh có MST, khách lẻ");
  const o = await newPage(desktop, "owner");
  await login(o.page);
  const grp = (await apiGet(o.ctx, "/customer-groups")).items?.[0]?.id ?? 1;
  const mk = (name, taxCode, addresses) => apiPost(o.ctx, "/customers", { name, type: "b2b", customerGroupId: grp, ...(taxCode ? { taxCode } : {}), paymentTermsDays: 7, phone: "09" + String(Math.floor(Math.random() * 90000000) + 10000000), contacts: [{ name: "Kế toán", isReceiver: true }], addresses });
  const si = await mk(SI, null, [{ label: "Quận 1", address: "1 Lê Lợi, Q1", isDefault: true }, { label: "Quận 3", address: "9 Võ Văn Tần, Q3" }]);
  const nho = await mk(NHO, "03" + String(Date.now()).slice(-8), [{ label: "Cửa hàng chính", address: "5 Nguyễn Trãi, Q5", isDefault: true }]);
  const le = await apiPost(o.ctx, "/pos/customers", { name: LE, phone: "0918" + String(Date.now()).slice(-6) });
  assert(si.id > 0 && nho.id > 0 && le.id > 0, "đã tạo 3 khách");
  const prods = (await apiGet(o.ctx, "/products?limit=40&active=1")).items.filter((p) => p.kind !== "service" && (p.availableMilli ?? 0) >= 9000);
  // hai hàng còn nhiều tồn nhất (chạy lại trên cùng DB vẫn đủ hàng để giữ)
  const [pa, pb] = [...prods].sort((x, y) => y.availableMilli - x.availableMilli);
  assert(pa && pb && pa.availableMilli >= 9000, `có 2 hàng để bán: ${pa?.name} (tồn ${pa?.availableMilli}), ${pb?.name} (tồn ${pb?.availableMilli})`);
  const PA = pa.name;
  const PB = pb.name;

  step("[1440] Menu: một nhóm \"Bán hàng\" thay cho \"Bán lẻ\" + \"Bán sỉ\"");
  await go(o.page, "/products");
  const groups = await o.page.locator("nav [aria-expanded]").allInnerTexts();
  assert(groups.some((t) => t.trim() === "Bán hàng"), `có nhóm "Bán hàng" (${groups.map((t) => t.trim()).join(", ")})`);
  assert(!groups.some((t) => /^Bán (lẻ|sỉ)$/.test(t.trim())), "không còn nhóm Bán lẻ / Bán sỉ");
  const g = o.page.locator("nav [aria-expanded]").filter({ hasText: /^Bán hàng$/ });
  if ((await g.getAttribute("aria-expanded")) !== "true") await g.click();
  const want = [["Bán hàng", "/pos"], ["Hoá đơn", "/orders"], ["Báo giá", "/quotes"], ["Soạn & giao", "/deliveries"], ["Ca bán hàng", "/shift-history"], ["Khuyến mãi", "/promotions"]];
  const hrefs = await o.page.locator("nav a[href]").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  const idx = want.map(([, h]) => hrefs.findIndex(([, x]) => x === h));
  assert(idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]), `nhóm Bán hàng đủ mục, đúng thứ tự: ${want.map((w) => w[0]).join(" · ")}`);
  // Từ 9/12/2026 bỏ mục menu riêng "Đơn sỉ": danh sách đơn sỉ là tab "Đơn sỉ" trong bộ tab Hoá đơn.
  assert(!hrefs.some(([t, h]) => t === "Đơn sỉ" && h === "/b2b-orders"), "menu không còn mục \"Đơn sỉ\" riêng");

  step("[1440] Ctrl K có \"Tạo đơn sỉ\"");
  await o.page.keyboard.press("Control+k");
  await o.page.getByRole("dialog").getByRole("combobox").or(o.page.getByRole("dialog").getByRole("textbox")).first().fill("tạo đơn sỉ");
  await o.page.getByRole("dialog").getByText("Tạo đơn sỉ", { exact: true }).first().waitFor();
  ok("Ctrl K tìm thấy Tạo đơn sỉ");
  await o.page.keyboard.press("Escape");

  step("[1440] Giỏ khách lẻ: công tắc ở \"Thu tiền ngay\", panel thu tiền như cũ, thanh chế độ không còn \"Đơn sỉ\"");
  await go(o.page, "/pos");
  await o.page.getByRole("heading", { name: "Mở ca bán hàng" }).or(o.page.getByLabel("Tìm sản phẩm")).first().waitFor();
  if (await o.page.getByRole("heading", { name: "Mở ca bán hàng" }).isVisible()) {
    assert(await o.page.getByTestId("pos-open-si").isVisible(), "chưa mở ca: có nút \"Lập đơn sỉ (không cần mở ca)\"");
    await o.page.getByLabel("Tiền đầu ca (₫)").fill("500000");
    await o.page.getByRole("button", { name: "Mở ca", exact: true }).click();
  }
  await o.page.getByLabel("Tìm sản phẩm").waitFor();
  await addProduct(o.page, PA);
  assert((await tabBadge(o.page, 1)) === 1, "giỏ quầy có 1 dòng");
  assert((await sw(o.page, "Thu tiền ngay").getAttribute("aria-checked")) === "true", "công tắc đang ở \"Thu tiền ngay\"");
  assert(await sw(o.page, "Đơn sỉ (giao sau)").isVisible(), "công tắc có lựa chọn \"Đơn sỉ (giao sau)\"");
  assert(await o.page.getByTestId("pos-pay").isVisible(), "panel thu tiền (nút Thanh toán)");
  assert((await o.page.getByTestId("pos-si-panel").count()) === 0 && (await o.page.getByTestId("pos-si-vat-select").count()) === 0, "chưa có panel / cột thuế của Đơn sỉ");
  assert((await o.page.getByRole("radiogroup", { name: "Chế độ bán" }).getByRole("radio", { name: "Đơn sỉ" }).count()) === 0, "thanh chế độ dưới không còn nút \"Đơn sỉ\"");
  assert((await o.page.getByTestId("pos-si-hint").count()) === 0 && (await o.page.getByTestId("pos-to-b2b").count()) === 0, "không còn dải gợi ý / nút \"Chuyển thành đơn sỉ\"");
  await shot(o.page, "b1-1-gio-khach-le-thu-tien-ngay.png");
  await attachCustomer(o.page, LE);
  await o.page.waitForTimeout(1200);
  assert((await o.page.getByTestId("pos-si-panel").count()) === 0 && (await o.page.getByTestId("pos-pay").isVisible()), "khách lẻ: không tự chuyển sang đơn sỉ");

  step("[1440] Chọn khách sỉ: công tắc TỰ BẬT, toast có nút gạt về, panel Đơn sỉ, cột Thuế, giá theo khách");
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-si-panel").waitFor();
  assert((await sw(o.page, "Đơn sỉ (giao sau)").getAttribute("aria-checked")) === "true", "công tắc tự bật sang Đơn sỉ (giao sau)");
  await o.page.locator(".toast", { hasText: "Đã chuyển sang đơn sỉ" }).getByRole("button", { name: "Thu tiền ngay" }).waitFor();
  ok("toast \"Đã chuyển sang đơn sỉ\" có nút \"Thu tiền ngay\"");
  assert((await o.page.getByTestId("pos-pay").count()) === 0 && (await o.page.locator("#pk-voucher").count()) === 0 && (await o.page.getByTestId("pos-add-charge").count()) === 0 && (await o.page.getByTestId("pos-points").count()) === 0, "ẩn thanh toán / voucher / thu khác / điểm");
  await o.page.getByTestId("pos-si-vat-select").first().waitFor();
  assert(await o.page.locator(".pk-thead .c-vat").first().isVisible(), "bảng giỏ có cột Thuế GTGT");
  assert(/chi nhánh/i.test(await o.page.getByTestId("pos-si-panel").innerText()), "panel nêu số chi nhánh của khách");
  const quote = await apiGet(o.ctx, `/prices/quote?productId=${pa.id}&channel=b2b&customerId=${si.id}`);
  await o.page.waitForFunction((n) => { const i = document.querySelector(`input[aria-label="Đơn giá ${n}"]`); return i && /\d/.test(i.value); }, PA);
  assert(digits(await o.page.getByLabel(`Đơn giá ${PA}`).inputValue()) === quote.unitPrice, `đơn giá theo khách (bảng giá sỉ): ${quote.unitPrice}`);
  assert((await o.page.getByTestId("pos-si-pricelist").innerText()).length > 0, "dòng \"Bảng giá\" của panel");
  await o.page.getByTestId("pos-si-credit").waitFor();
  assert(/Đang nợ/.test(await o.page.getByTestId("pos-si-credit").innerText()) && !/[Hh]ạn mức/.test(await o.page.getByTestId("pos-si-credit").innerText()), "panel hiện công nợ, không còn hạn mức");

  step("[1440] Chưa chọn chi nhánh (khách 2 chi nhánh): nút lưu khoá + nhắc rõ");
  const saveBtn = o.page.getByTestId("pos-si-save");
  assert((await saveBtn.isDisabled()) && (await o.page.getByTestId("pos-si-draft").isDisabled()), "Lưu nháp / Lưu & giữ hàng bị khoá");
  assert(/chọn chi nhánh giao/i.test(await o.page.getByTestId("pos-si-need-branch").innerText()), "nhắc \"chọn chi nhánh giao\"");
  await shot(o.page, "b1-3-chua-chon-chi-nhanh.png");

  step("[1440] Nhập 2 hàng, chọn chi nhánh Quận 3 + ngày giao mặc định ngày mai");
  await o.page.getByLabel("Tìm sản phẩm").first().fill(PB);
  await o.page.getByRole("button", { name: `Thêm ${PB}`, exact: true }).first().click();
  await o.page.getByLabel("Tìm sản phẩm").first().fill("");
  await qty(o.page, PA, 5); await qty(o.page, PB, 3);
  const bsel = o.page.getByTestId("pos-branch").locator("select");
  await bsel.selectOption(await bsel.locator("option", { hasText: "Quận 3" }).getAttribute("value"));
  await o.page.getByTestId("pos-si-need-branch").waitFor({ state: "detached" });
  await o.page.waitForFunction(() => !document.querySelector('[data-testid="pos-si-save"]')?.disabled);
  assert(!(await saveBtn.isDisabled()), "chọn chi nhánh + có hàng → nút \"Lưu & giữ hàng\" mở");
  const totalTxt = digits(await o.page.getByTestId("pos-total").innerText());
  assert(totalTxt > 0, `tổng cộng ${totalTxt}đ (thuế ${await o.page.getByTestId("pos-si-vat").innerText()})`);
  await shot(o.page, "b1-2-don-si-san-sang-luu.png");
  const stockBefore = (await apiGet(o.ctx, `/products?ids=${pa.id}`)).items[0].availableMilli;

  step("[1440] Lưu & giữ hàng: ở lại màn Bán hàng, giỏ xoá, toast có mã đơn + In phiếu giao");
  await mark(o.page);
  const resp = o.page.waitForResponse((r) => r.url().includes("/api/v1/b2b/orders") && r.request().method() === "POST");
  await saveBtn.click();
  const created = await (await resp).json();
  const toastEl = o.page.locator(".toast", { hasText: "Đã lưu đơn sỉ" });
  await toastEl.waitFor();
  assert((await toastEl.innerText()).includes(created.code), `toast nêu mã đơn ${created.code}`);
  await toastEl.getByRole("button", { name: "In phiếu giao" }).waitFor();
  if (SHOTS) { await o.page.waitForTimeout(300); await o.page.screenshot({ path: join(DIR, "b1-4-sau-luu-toast.png") }); }
  assert(new URL(o.page.url()).pathname === "/pos" && (await marked(o.page)), "vẫn ở /pos, không chuyển trang");
  assert((await tabBadge(o.page, 1)) === 0, "giỏ đã xoá");
  assert((await sw(o.page, "Thu tiền ngay").getAttribute("aria-checked")) === "true", "giỏ mới ở \"Thu tiền ngay\"");
  const pdf = o.page.waitForResponse((r) => r.url().includes("/b2b/print/delivery-notes"));
  await toastEl.getByRole("button", { name: "In phiếu giao" }).click();
  const pr = await pdf;
  assert(pr.status() === 200 && (pr.headers()["content-type"] ?? "").includes("pdf"), "In phiếu giao trả PDF");
  const od = await apiGet(o.ctx, `/b2b/orders/${created.id}`);
  assert(od.addressLabel === "Quận 3" && od.deliveryDate === tomorrowVN() && od.lines.length === 2, `đơn ${od.code}: chi nhánh Quận 3, giao ${od.deliveryDate}, 2 dòng`);
  assert(od.status === "confirmed" && od.lines.every((l) => l.reservedMilli > 0), `đơn đã xác nhận, hàng được giữ (${od.lines.map((l) => l.reservedMilli).join(", ")})`);
  const la = od.lines.find((l) => l.productId === pa.id), lb = od.lines.find((l) => l.productId === pb.id);
  assert(la && lb && la.qtyMilli === 5000 && lb.qtyMilli === 3000, `dòng đúng số lượng: ${PA} 5, ${PB} 3`);
  const list = await apiGet(o.ctx, `/b2b/orders?customerId=${si.id}`);
  assert(list.items.some((x) => x.id === created.id && x.addressLabel === "Quận 3"), "GET /b2b/orders có đơn đúng chi nhánh");
  const stockAfter = (await apiGet(o.ctx, `/products?ids=${pa.id}`)).items[0].availableMilli;
  assert(stockAfter === stockBefore - 5000, `tồn khả dụng ${PA} giảm 5 (giữ hàng): ${stockBefore} → ${stockAfter}`);
  assert(Math.abs(od.total - totalTxt) <= 1, `tổng đơn ${od.total} khớp tổng đã thấy ${totalTxt}`);

  step("[1440] Gạt về \"Thu tiền ngay\" qua toast, rồi ghi nợ bán tại quầy vẫn chạy");
  await addProduct(o.page, PA);
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-si-panel").waitFor();
  await o.page.locator(".toast", { hasText: "Đã chuyển sang đơn sỉ" }).getByRole("button", { name: "Thu tiền ngay" }).last().click(); // toast của lần chọn khách trước có thể còn (15 giây)
  await o.page.getByTestId("pos-pay").waitFor();
  assert((await sw(o.page, "Thu tiền ngay").getAttribute("aria-checked")) === "true", "đã về \"Thu tiền ngay\"");
  await o.page.waitForTimeout(1500);
  assert((await o.page.getByTestId("pos-si-panel").count()) === 0, "không tự bật lại đơn sỉ cho cùng khách");
  await o.page.getByTestId("pos-method-credit").click();
  await o.page.getByTestId("pos-credit").waitFor();
  await o.page.getByTestId("pos-credit-all").click();
  await o.page.getByTestId("pos-credit-row").waitFor();
  await shot(o.page, "b1-5-gat-ve-ghi-no.png");
  await o.page.getByTestId("pos-pay").click();
  const rc = o.page.getByRole("dialog", { name: "Hoá đơn" });
  await rc.getByTestId("receipt-credit").waitFor();
  ok("ghi nợ bán tại quầy: hoá đơn có dòng CÒN NỢ");
  await rc.getByRole("button", { name: "Đơn mới" }).click();

  step("[1440] Alt+S bật/tắt công tắc; F9 lưu ở Đơn sỉ");
  await addProduct(o.page, PA);
  await o.page.getByLabel("Tìm sản phẩm").first().press("Alt+s");
  await o.page.getByTestId("pos-si-panel").waitFor();
  assert(/Chọn khách sỉ/.test(await o.page.getByTestId("pos-si-need-customer").innerText()), "Alt+S bật Đơn sỉ (chưa có khách → nhắc chọn khách)");
  await o.page.keyboard.press("Alt+s");
  await o.page.getByTestId("pos-pay").waitFor();
  ok("Alt+S lần 2 về Thu tiền ngay");
  await o.page.keyboard.press("Alt+s");
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-si-panel").waitFor();
  await qty(o.page, PA, 2);
  const bsel2 = o.page.getByTestId("pos-branch").locator("select");
  await bsel2.selectOption(await bsel2.locator("option", { hasText: "Quận 1" }).getAttribute("value"));
  await o.page.waitForFunction(() => !document.querySelector('[data-testid="pos-si-save"]')?.disabled);
  const resp2 = o.page.waitForResponse((r) => r.url().includes("/api/v1/b2b/orders") && r.request().method() === "POST");
  await o.page.getByLabel("Tìm sản phẩm").first().click();
  await o.page.keyboard.press("F9");
  const c2 = await (await resp2).json();
  await o.page.locator(".toast", { hasText: `Đã lưu đơn sỉ ${c2.code}` }).waitFor();
  assert((await apiGet(o.ctx, `/b2b/orders/${c2.id}`)).addressLabel === "Quận 1", `F9 lưu đơn ${c2.code} chi nhánh Quận 1`);

  step("[1440] Khách 1 chi nhánh có MST → tự sang Đơn sỉ; đơn lưu là giữ hàng ngay (không còn hạn mức / chặn công nợ)");
  await addProduct(o.page, PB);
  await attachCustomer(o.page, NHO);
  await o.page.getByTestId("pos-si-panel").waitFor();
  await qty(o.page, PB, 4);
  await o.page.waitForFunction(() => !document.querySelector('[data-testid="pos-si-save"]')?.disabled);
  await o.page.getByTestId("pos-si-credit").getByText(/Đang nợ/).waitFor();
  await shot(o.page, "b1-6-cong-no.png");
  const resp3 = o.page.waitForResponse((r) => r.url().includes("/api/v1/b2b/orders") && r.request().method() === "POST");
  await o.page.getByTestId("pos-si-save").click();
  const r3 = await resp3;
  assert(r3.status() === 201, "lưu → 201 (không còn 409 credit_blocked)");
  await o.page.locator(".toast", { hasText: "Đã lưu đơn sỉ" }).first().waitFor();
  const lst = await apiGet(o.ctx, `/b2b/orders?customerId=${nho.id}`);
  assert(lst.items.length === 1 && lst.items[0].status === "confirmed", `đơn ${lst.items[0]?.code} đã giữ hàng (${lst.items[0]?.status})`);
  assert((await o.page.getByTestId("credit-blocked").count()) === 0 && (await tabBadge(o.page, 1)) === 0, "không có hộp chặn, giỏ đã xoá sau khi lưu");

  step("[1440] /pos?mode=si&customerId=… (đường dẫn cũ): mở sẵn công tắc Đơn sỉ + khách");
  await go(o.page, `/pos?mode=si&customerId=${si.id}`);
  await o.page.getByTestId("pos-si-panel").waitFor();
  await o.page.getByTestId("pos-customer").getByText(SI).waitFor();
  assert(!new URL(o.page.url()).searchParams.has("mode"), "query mode đã dọn khỏi URL");
  await o.page.reload(); await o.page.locator("#main").waitFor();
  await o.page.getByTestId("pos-si-panel").waitFor();
  ok("tải lại trang: công tắc Đơn sỉ của tab vẫn bật (lưu cùng giỏ)");

  step("[1440] Đơn sỉ không vỡ ở 1440, 1920, 1024");
  await o.page.getByLabel("Tìm sản phẩm").first().fill(PA);
  await o.page.getByRole("button", { name: `Thêm ${PA}`, exact: true }).first().click();
  await qty(o.page, PA, 2);
  const b3 = o.page.getByTestId("pos-branch").locator("select");
  await b3.selectOption(await b3.locator("option", { hasText: "Quận 1" }).getAttribute("value"));
  await noOverflow(o.page, "Đơn sỉ 1440", 1440);
  await shot(o.page, "b1-8-1440-don-si.png");
  await o.page.setViewportSize({ width: 1920, height: 1000 }); await o.page.waitForTimeout(400);
  await noOverflow(o.page, "Đơn sỉ 1920", 1920);
  await shot(o.page, "b1-9-1920-don-si.png");
  await o.page.setViewportSize({ width: 1024, height: 768 }); await o.page.waitForTimeout(400);
  await noOverflow(o.page, "Đơn sỉ 1024", 1024);
  await shot(o.page, "b1-10-1024-don-si.png");
  await o.page.setViewportSize({ width: 1440, height: 900 });
  await o.page.getByRole("button", { name: "Xoá giỏ" }).click();

  // ============================================================ điện thoại (390)
  const pickOpt = async (page, scope, name) => { await scope.getByRole("combobox").click(); await page.getByRole("option", { name: new RegExp(`(^|· )${name}$`) }).click(); };
  // hàng cân vừa thêm mở sẵn bảng gõ khối lượng (QuickWeightSheet): đóng bằng "Xong" rồi mới mở giỏ
  const showCart = async (page) => {
    await page.waitForTimeout(400);
    const q = page.getByTestId("m-weight-quick");
    if (await q.isVisible().catch(() => false)) await q.getByRole("button", { name: "Xong" }).click();
    await page.getByRole("button", { name: /^Xem giỏ/ }).first().click(); await page.getByTestId("m-cart").waitFor();
  };
  const mqty = async (page, name, v) => { const i = page.getByRole("textbox", { name: `Số lượng ${name}` }); await i.fill(String(v)); await i.press("Tab"); };
  const msw = (page, name) => page.getByTestId("pos-si-switch").getByRole("radio", { name });

  step("[390] Menu + giỏ lẻ: công tắc \"Thu tiền ngay\", thanh chế độ không còn \"Đơn sỉ\", không còn gợi ý / nút Chuyển thành đơn sỉ");
  const m = await newPage(mobile, "mobile");
  await login(m.page);
  await go(m.page, "/pos");
  await m.page.getByLabel("Tìm sản phẩm").first().waitFor();
  await m.page.getByRole("button", { name: "Mở điều hướng" }).first().click();
  const dlg = m.page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Bán hàng", exact: true }).waitFor();
  const bh = dlg.getByRole("button", { name: "Bán hàng", exact: true });
  if ((await bh.getAttribute("aria-expanded")) !== "true") await bh.click();
  // 9/12: bỏ mục menu "Đơn sỉ" riêng — đơn sỉ là tab trong "Hoá đơn" (xem e2e/sidebar.mjs)
  await dlg.getByRole("link", { name: "Hoá đơn", exact: true }).waitFor();
  assert((await dlg.getByRole("button", { name: /^Bán (lẻ|sỉ)$/ }).count()) === 0 && (await dlg.getByRole("link", { name: "Đơn sỉ", exact: true }).count()) === 0, "menu điện thoại: một nhóm Bán hàng, có Hoá đơn, không còn mục Đơn sỉ riêng");
  await m.page.keyboard.press("Escape");
  await m.page.waitForTimeout(300);
  await shot(m.page, "m1-ban-nhanh.png");
  const seg = m.page.getByRole("radiogroup", { name: "Chế độ bán" });
  assert((await seg.getByRole("radio", { name: "Bán nhanh" }).count()) === 1 && (await seg.getByRole("radio", { name: "Đơn sỉ" }).count()) === 0, "thanh xanh điện thoại: Bán nhanh / Bán thường, không còn \"Đơn sỉ\"");
  await addProduct(m.page, PA);
  await showCart(m.page);
  assert((await msw(m.page, "Thu tiền ngay").getAttribute("aria-checked")) === "true" && (await msw(m.page, "Đơn sỉ (giao sau)").isVisible()), "giỏ điện thoại: công tắc ở \"Thu tiền ngay\", có lựa chọn \"Đơn sỉ (giao sau)\"");
  assert((await m.page.getByTestId("pos-si-hint").count()) === 0 && (await m.page.getByTestId("pos-to-b2b").count()) === 0 && (await m.page.getByTestId("m-si-open").count()) === 0, "không còn dải gợi ý / nút \"Chuyển thành đơn sỉ\"; nút chính vẫn là Thanh toán");
  await noOverflow(m.page, "giỏ lẻ", 390);
  await shot(m.page, "m2-gio-le.png");
  await attachCustomer(m.page, LE);
  await m.page.waitForTimeout(1200);
  assert((await msw(m.page, "Thu tiền ngay").getAttribute("aria-checked")) === "true", "khách lẻ: công tắc không tự bật");

  step("[390] Chọn khách sỉ: công tắc TỰ BẬT (+ toast gạt về), giá theo khách, thẻ sửa dòng có Thuế GTGT, nút chính \"Lưu đơn sỉ\"");
  await attachCustomer(m.page, SI);
  await m.page.getByTestId("m-si-open").waitFor();
  assert((await msw(m.page, "Đơn sỉ (giao sau)").getAttribute("aria-checked")) === "true", "công tắc tự bật sang Đơn sỉ (giao sau)");
  await m.page.locator(".toast", { hasText: "Đã chuyển sang đơn sỉ" }).getByRole("button", { name: "Thu tiền ngay" }).waitFor();
  ok("toast \"Đã chuyển sang đơn sỉ\" có nút \"Thu tiền ngay\"");
  assert((await m.page.getByTestId("pos-add-charge").count()) === 0 && (await m.page.getByTestId("pos-delivery").count()) === 0 && (await m.page.getByTestId("pos-promo-panel").count()) === 0 && (await m.page.getByTestId("pos-seller").count()) === 0, "ẩn thu khác / giao hàng / khuyến mãi / người bán");
  await m.page.getByTestId("m-si-pricelist").waitFor();
  await m.page.getByRole("button", { name: `Sửa ${PA}` }).waitFor();
  await m.page.waitForFunction(() => /thuế/.test(document.querySelector('[data-testid="m-cart-lines"]')?.textContent ?? ""));
  ok("mỗi dòng ghi thuế");
  const mq = await apiGet(o.ctx, `/prices/quote?productId=${pa.id}&channel=b2b&customerId=${si.id}`);
  await m.page.waitForFunction((p) => (document.querySelector('[data-testid="m-cart-lines"]')?.textContent ?? "").replace(/[^\d]/g, "").includes(String(p)), mq.unitPrice);
  ok(`đơn giá theo khách (bảng giá sỉ) ${mq.unitPrice} hiện ở dòng`);
  await noOverflow(m.page, "giỏ khách sỉ", 390);
  await shot(m.page, "m3-khach-si-bat-cong-tac.png");
  await m.page.getByRole("button", { name: `Sửa ${PA}` }).click();
  const ed = m.page.getByTestId("m-line-editor");
  await ed.waitFor();
  await pickOpt(m.page, ed.getByTestId("m-line-vat"), "8%");
  await shot(m.page, "m4-sua-dong-co-thue.png");
  await ed.getByRole("button", { name: "Xong" }).click();
  await m.page.waitForFunction(() => /thuế 8%/.test(document.querySelector('[data-testid="m-cart-lines"]')?.textContent ?? ""));
  ok("dòng đổi thuế 8%");
  await m.page.getByRole("button", { name: "+ Thêm hàng" }).click();
  await addProduct(m.page, PB);
  await showCart(m.page);
  await mqty(m.page, PA, 5); await mqty(m.page, PB, 3);

  step("[390] Bấm \"Lưu đơn sỉ\" → bottom sheet \"Đơn sỉ\": chưa chọn chi nhánh thì khoá + nhắc, nút luôn thấy");
  await m.page.getByTestId("m-si-open").click();
  const sheet = m.page.getByTestId("m-si-sheet");
  await sheet.waitFor();
  assert(/Đơn sỉ/.test(await sheet.innerText()), "sheet \"Đơn sỉ\" mở (thay màn thanh toán)");
  assert((await m.page.getByTestId("m-checkout").count()) === 0, "không mở màn thanh toán");
  await sheet.getByTestId("pos-si-need-branch").waitFor();
  assert((await sheet.getByTestId("pos-si-save").isDisabled()) && (await sheet.getByTestId("pos-si-draft").isDisabled()), "Lưu nháp / Lưu & giữ hàng bị khoá khi chưa chọn chi nhánh");
  assert(await sheet.getByTestId("pos-si-save").isVisible(), "nút \"Lưu & giữ hàng\" dính đáy, thấy được ở đầu sheet");
  await shot(m.page, "m5-sheet-chua-chon-chi-nhanh.png");
  await pickOpt(m.page, sheet.getByTestId("pos-branch"), "Quận 3");
  await sheet.getByTestId("pos-si-need-branch").waitFor({ state: "detached" });
  await m.page.waitForFunction(() => !document.querySelector('[data-testid="pos-si-save"]')?.disabled);
  await sheet.getByTestId("pos-si-credit").waitFor();
  assert(/Đang nợ/.test(await sheet.getByTestId("pos-si-credit").innerText()) && !/[Hh]ạn mức/.test(await sheet.getByTestId("pos-si-credit").innerText()), "sheet hiện công nợ, không còn hạn mức");
  await sheet.getByTestId("pos-si-window").waitFor();
  await sheet.getByTestId("pos-si-date").waitFor();
  const mtotal = digits(await sheet.getByTestId("pos-total").innerText());
  assert(mtotal > 0, `tổng cộng ${mtotal}đ (thuế ${await sheet.getByTestId("pos-si-vat").innerText()})`);
  await shot(m.page, "m6-sheet-don-si-dau.png");
  await sheet.getByTestId("pos-total").scrollIntoViewIfNeeded();
  assert(await sheet.getByTestId("pos-si-save").isVisible(), "cuối sheet: nút \"Lưu & giữ hàng\" vẫn thấy");
  await shot(m.page, "m7-sheet-don-si-cuoi.png");
  await noOverflow(m.page, "sheet Đơn sỉ", 390);

  step("[390] Lưu & giữ hàng: ở lại màn Bán hàng, giỏ xoá, toast có mã đơn + In phiếu giao, GET /b2b/orders có đơn");
  await mark(m.page);
  const mresp = m.page.waitForResponse((r) => r.url().includes("/api/v1/b2b/orders") && r.request().method() === "POST");
  await sheet.getByTestId("pos-si-save").click();
  const mcreated = await (await mresp).json();
  const mtoast = m.page.locator(".toast", { hasText: "Đã lưu đơn sỉ" });
  await mtoast.waitFor();
  assert((await mtoast.innerText()).includes(mcreated.code), `toast nêu mã đơn ${mcreated.code}`);
  await mtoast.getByRole("button", { name: "In phiếu giao" }).waitFor();
  if (SHOTS) { await m.page.waitForTimeout(300); await m.page.screenshot({ path: join(DIR, "m8-sau-luu-toast.png") }); }
  assert(new URL(m.page.url()).pathname === "/pos" && (await marked(m.page)), "vẫn ở /pos, không chuyển trang");
  assert((await m.page.getByTestId("m-si-sheet").count()) === 0 && (await m.page.getByTestId("m-cart-lines").count()) === 0, "sheet đóng, giỏ đã xoá");
  const mpdf = m.page.waitForResponse((r) => r.url().includes("/b2b/print/delivery-notes"));
  await mtoast.getByRole("button", { name: "In phiếu giao" }).click();
  const mpr = await mpdf;
  assert(mpr.status() === 200 && (mpr.headers()["content-type"] ?? "").includes("pdf"), "In phiếu giao trả PDF");
  const mod = await apiGet(o.ctx, `/b2b/orders/${mcreated.id}`);
  assert(mod.addressLabel === "Quận 3" && mod.deliveryDate === tomorrowVN() && mod.lines.length === 2, `đơn ${mod.code}: chi nhánh Quận 3, giao ${mod.deliveryDate}, 2 dòng`);
  assert(mod.status === "confirmed" && mod.lines.every((l) => l.reservedMilli > 0), "đơn đã xác nhận, hàng được giữ");
  const mla = mod.lines.find((l) => l.productId === pa.id);
  assert(mla && mla.qtyMilli === 5000 && mla.vatRateBp === 800, `dòng ${PA}: 5 kg, thuế 8% (vatRateBp=${mla?.vatRateBp})`);
  const mlist = await apiGet(o.ctx, `/b2b/orders?customerId=${si.id}`);
  assert(mlist.items.some((x) => x.id === mcreated.id && x.addressLabel === "Quận 3"), "GET /b2b/orders có đơn đúng chi nhánh");
  assert(Math.abs(mod.total - mtotal) <= 1, `tổng đơn ${mod.total} khớp tổng đã thấy ${mtotal}`);

  step("[390] Khách có MST, đơn lớn → lưu là giữ hàng ngay, không chặn");
  await addProduct(m.page, PB);
  await showCart(m.page);
  await attachCustomer(m.page, NHO);
  await m.page.getByTestId("m-si-open").waitFor();
  await mqty(m.page, PB, 4);
  await m.page.getByTestId("m-si-open").click();
  const sh2 = m.page.getByTestId("m-si-sheet");
  await sh2.getByTestId("pos-si-credit").getByText(/Đang nợ/).waitFor();
  await m.page.waitForFunction(() => !document.querySelector('[data-testid="pos-si-save"]')?.disabled);
  await shot(m.page, "m9-sheet-cong-no.png");
  const mresp2 = m.page.waitForResponse((r) => r.url().includes("/api/v1/b2b/orders") && r.request().method() === "POST");
  await sh2.getByTestId("pos-si-save").click();
  assert((await mresp2).status() === 201, "lưu → 201 (không còn credit_blocked)");
  const mtoast2 = m.page.locator(".toast", { hasText: "Đã lưu đơn sỉ" }).first();
  await mtoast2.waitFor();
  await mtoast2.waitFor({ state: "detached", timeout: 30000 }).catch(() => {}); // toast (có nút In phiếu giao) che lưới hàng ở 390px
  const mlst = await apiGet(o.ctx, `/b2b/orders?customerId=${nho.id}`);
  assert(mlst.items.length === 2 && mlst.items.every((x) => x.status === "confirmed"), "cả hai đơn đã giữ hàng");
  assert((await m.page.getByTestId("m-si-sheet").count()) === 0, "sheet đã đóng, giỏ xoá");

  step("[390] Gạt về \"Thu tiền ngay\" → nút Thanh toán; /pos?mode=si mở giỏ với công tắc bật; 768");
  await addProduct(m.page, PA);
  await showCart(m.page);
  await attachCustomer(m.page, SI);
  await m.page.getByTestId("m-si-open").waitFor();
  await m.page.locator(".toast", { hasText: "Đã chuyển sang đơn sỉ" }).getByRole("button", { name: "Thu tiền ngay" }).last().click(); // toast của lần chọn khách trước có thể còn (15 giây)
  await m.page.getByRole("button", { name: /^Thanh toán/ }).waitFor();
  assert((await m.page.getByTestId("m-si-open").count()) === 0, "về \"Thu tiền ngay\": nút chính là Thanh toán");
  await m.page.getByRole("button", { name: "Xoá giỏ" }).click();
  await go(m.page, `/pos?mode=si&customerId=${si.id}`);
  await addProduct(m.page, PA);
  await showCart(m.page);
  assert((await msw(m.page, "Đơn sỉ (giao sau)").getAttribute("aria-checked")) === "true", "/pos?mode=si trên điện thoại: công tắc Đơn sỉ bật");
  await m.page.getByTestId("pos-customer").getByText(SI).waitFor();
  await m.page.setViewportSize({ width: 768, height: 1024 });
  await m.page.waitForTimeout(500);
  await noOverflow(m.page, "giỏ Đơn sỉ 768", 768);
  await shot(m.page, "m11-768-gio-don-si.png");
  await m.page.setViewportSize({ width: 390, height: 844 });
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ pos-don-si)"));
process.exit(failures.length ? 1 : 0);
