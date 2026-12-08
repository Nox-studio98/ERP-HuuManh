// E2E màn Bán hàng 2 chế độ (góp ý khách 8/12, mục 6–7): menu gộp "Bán hàng", chế độ "Đơn sỉ" ngay trong khung màn Bán hàng
// (/pos?mode=si), chuyển qua lại không tải lại trang và không mất giỏ quầy, nhớ chế độ gần nhất, Alt+S, gợi ý khách sỉ,
// Ctrl K "Tạo đơn sỉ", /b2b-orders/moi cũ vẫn mở. 1440×900 và 390×844.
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
const SI = `Quán Sỉ ${RUN}`, LE = `Khách Lẻ ${RUN}`;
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

try {
  step("Chuẩn bị (API): khách sỉ có 2 chi nhánh, khách lẻ không chi nhánh");
  const o = await newPage(desktop, "owner");
  await login(o.page);
  await apiPost(o.ctx, "/customers", { name: SI, phone: "0909" + String(Date.now()).slice(-6), addresses: [{ label: "Quận 1", address: "1 Lê Lợi, Q1", isDefault: true }, { label: "Quận 3", address: "9 Võ Văn Tần, Q3" }] });
  await apiPost(o.ctx, "/customers", { name: LE, phone: "0918" + String(Date.now()).slice(-6) });
  ok("đã tạo 2 khách");

  step("[1440] Menu: một nhóm \"Bán hàng\" thay cho \"Bán lẻ\" + \"Bán sỉ\"");
  await go(o.page, "/products");
  const groups = await o.page.locator("nav [aria-expanded]").allInnerTexts();
  assert(groups.some((t) => t.trim() === "Bán hàng"), `có nhóm "Bán hàng" (${groups.map((t) => t.trim()).join(", ")})`);
  assert(!groups.some((t) => /^Bán (lẻ|sỉ)$/.test(t.trim())), "không còn nhóm Bán lẻ / Bán sỉ");
  const g = o.page.locator("nav [aria-expanded]").filter({ hasText: /^Bán hàng$/ });
  if ((await g.getAttribute("aria-expanded")) !== "true") await g.click();
  const want = [["Bán hàng", "/pos"], ["Hoá đơn", "/orders"], ["Đơn sỉ", "/b2b-orders"], ["Báo giá", "/quotes"], ["Soạn & giao", "/deliveries"], ["Ca bán hàng", "/shift-history"], ["Khuyến mãi", "/promotions"]];
  const hrefs = await o.page.locator("nav a[href]").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  const idx = want.map(([, h]) => hrefs.findIndex(([, x]) => x === h));
  assert(idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]), `nhóm Bán hàng đủ mục, đúng thứ tự: ${want.map((w) => w[0]).join(" · ")}`);
  assert(hrefs.filter(([, h]) => h === "/b2b-orders").length === 1, "không trùng mục Đơn sỉ");
  await shot(o.page, "pos-don-si-1440-menu.png");

  step("[1440] Ctrl K có \"Tạo đơn sỉ\"");
  await o.page.keyboard.press("Control+k");
  await o.page.getByRole("dialog").getByRole("combobox").or(o.page.getByRole("dialog").getByRole("textbox")).first().fill("tạo đơn sỉ");
  await o.page.getByRole("dialog").getByText("Tạo đơn sỉ", { exact: true }).first().waitFor();
  ok("Ctrl K tìm thấy Tạo đơn sỉ");
  await o.page.keyboard.press("Escape");

  step("[1440] Mở ca, Bán nhanh: giỏ có hàng");
  await go(o.page, "/pos");
  await o.page.getByRole("heading", { name: "Mở ca bán hàng" }).or(o.page.getByLabel("Tìm sản phẩm")).first().waitFor();
  if (await o.page.getByRole("heading", { name: "Mở ca bán hàng" }).isVisible()) { // DB mới: chưa có ca
    await o.page.getByLabel("Tiền đầu ca (₫)").fill("500000");
    await o.page.getByRole("button", { name: "Mở ca", exact: true }).click();
  }
  await o.page.getByLabel("Tìm sản phẩm").waitFor();
  assert((await o.page.evaluate(() => localStorage.getItem("hm_pos_view"))) !== "si", "mặc định là bán lẻ");
  await addProduct(o.page, "Dưa lưới Đài Loan");
  await o.page.getByRole("button", { name: "Thêm Dưa lưới Đài Loan" }).waitFor({ state: "hidden" }).catch(() => {});
  assert((await tabBadge(o.page, 1)) === 1, "giỏ quầy có 1 dòng");
  assert(await modeRadio(o.page, "Đơn sỉ").isVisible(), "thanh chế độ có \"Đơn sỉ\" cạnh Bán nhanh / Bán thường / Bán giao hàng");
  assert((await modeRadio(o.page, "Đơn sỉ").getAttribute("title"))?.includes("Alt+S"), "nút Đơn sỉ ghi phím tắt Alt+S");
  await shot(o.page, "pos-don-si-1440-ban-nhanh.png");

  step("[1440] Bấm \"Đơn sỉ\": màn tạo đơn sỉ trong khung Bán hàng, không tải lại trang");
  await mark(o.page);
  const rail0 = await navW(o.page);
  await modeRadio(o.page, "Đơn sỉ").click();
  await o.page.getByTestId("pos-si").waitFor();
  await o.page.locator(".ds-root").waitFor();
  assert(new URL(o.page.url()).pathname === "/pos" && new URL(o.page.url()).searchParams.get("mode") === "si", `URL /pos?mode=si (${o.page.url()})`);
  assert(await marked(o.page), "không tải lại trang");
  assert(Math.abs((await navW(o.page)) - rail0) < 2 && rail0 > 0, `giữ dải điều hướng trái (${Math.round(rail0)}px)`);
  assert((await modeRadio(o.page, "Đơn sỉ").getAttribute("aria-checked")) === "true", "thanh chế độ đánh dấu Đơn sỉ");
  assert(await o.page.locator("input[aria-label='Tìm hàng']").isVisible(), "ô tìm hàng của đơn sỉ (F2)");
  assert(!(await o.page.locator(".topbar").isVisible()), "ẩn thanh tiêu đề chung như bán lẻ");
  await noOverflow(o.page, "chế độ Đơn sỉ", 1440);
  await shot(o.page, "pos-don-si-1440-che-do-si.png");

  step("[1440] Quay lại Bán nhanh: giỏ quầy còn nguyên; nhớ chế độ gần nhất");
  await modeRadio(o.page, "Bán nhanh").click();
  await o.page.getByTestId("pos-desk").waitFor();
  assert(await marked(o.page), "quay lại không tải lại trang");
  assert((await tabBadge(o.page, 1)) === 1, "giỏ quầy còn 1 dòng (không bị chuyển sang đơn sỉ)");
  await modeRadio(o.page, "Đơn sỉ").click();
  await o.page.getByTestId("pos-si").waitFor();
  await go(o.page, "/pos");
  await o.page.getByTestId("pos-si").waitFor();
  ok("mở lại /pos: vẫn ở Đơn sỉ (chế độ gần nhất lưu localStorage)");
  await o.page.locator(".ds-root").waitFor();
  await o.page.keyboard.press("Alt+s");
  await o.page.getByTestId("pos-desk").waitFor();
  ok("Alt+S từ Đơn sỉ về Bán nhanh");
  await o.page.keyboard.press("Alt+s");
  await o.page.getByTestId("pos-si").waitFor();
  ok("Alt+S từ bán lẻ sang Đơn sỉ");
  await modeRadio(o.page, "Bán nhanh").click();
  await o.page.getByTestId("pos-desk").waitFor();
  assert((await tabBadge(o.page, 1)) === 1, "sau nhiều lần chuyển, giỏ quầy vẫn 1 dòng");

  step("[1440] Gợi ý khách sỉ: hiện với khách 2 chi nhánh, không hiện với khách lẻ, không chặn bán");
  await mark(o.page); // bước trên có tải lại trang (/pos) — đặt lại dấu
  await attachCustomer(o.page, LE);
  await o.page.waitForTimeout(800);
  assert((await o.page.getByTestId("pos-si-hint").count()) === 0, "khách lẻ: không có dải gợi ý");
  await attachCustomer(o.page, SI);
  await o.page.getByTestId("pos-si-hint").waitFor();
  assert(/Khách sỉ — tạo đơn sỉ \(giao sau, nhiều chi nhánh, theo mẫu\)/.test(await o.page.getByTestId("pos-si-hint").innerText()), "dải gợi ý đúng câu chữ");
  assert(/2 chi nhánh/.test(await o.page.getByTestId("pos-si-hint").innerText()), "nêu lý do: 2 chi nhánh");
  assert(await o.page.getByTestId("pos-pay").isVisible(), "vẫn bán tại quầy được (nút thanh toán còn)");
  await shot(o.page, "pos-don-si-1440-goi-y-khach-si.png");
  await o.page.getByTestId("pos-si-hint-go").click();
  await o.page.getByRole("button", { name: "Chuyển sang đơn sỉ" }).click();
  await o.page.waitForURL(/\/pos\?mode=si&from=pos/);
  await o.page.getByTestId("pos-si").waitFor();
  // khách nằm trong ô chọn khách (giá trị input) của thẻ Giao hàng; dòng hàng trong bảng dòng
  await o.page.waitForFunction((name) => { const r = document.querySelector(".ds-root"); return !!r && ([...r.querySelectorAll("input")].some((i) => i.value.includes(name)) || r.innerText.includes(name)); }, SI);
  await o.page.waitForFunction(() => document.querySelector(".ds-left")?.innerText.includes("Dưa lưới Đài Loan"));
  assert(await marked(o.page), "chuyển giỏ sang đơn sỉ không tải lại trang");
  ok("đơn sỉ mang theo khách + giỏ");
  await shot(o.page, "pos-don-si-1440-chuyen-gio.png");
  assert((await o.page.evaluate(() => localStorage.getItem("hm_pos_view"))) !== "si", "chuyển giỏ không đổi chế độ đã nhớ");
  await modeRadio(o.page, "Bán nhanh").click();
  await o.page.getByTestId("pos-desk").waitFor();
  assert((await tabBadge(o.page, 1)) === 0, "giỏ quầy đã xoá sau khi chuyển");

  step("[1440] Link cũ /b2b-orders/moi vẫn mở màn tạo đơn sỉ");
  await go(o.page, "/b2b-orders/moi");
  await o.page.locator(".ds-root").waitFor();
  assert((await o.page.getByTestId("pos-si").count()) === 0, "/b2b-orders/moi mở OrderForm ngoài khung POS như cũ");

  step("[1440] Rộng 1920: thanh chế độ không vỡ");
  await o.page.setViewportSize({ width: 1920, height: 1000 });
  await go(o.page, "/pos?mode=si");
  await o.page.locator(".ds-root").waitFor();
  await noOverflow(o.page, "Đơn sỉ 1920", 1920);
  await shot(o.page, "pos-don-si-1920-che-do-si.png");
  await go(o.page, "/pos?mode=le");
  await o.page.getByTestId("pos-desk").waitFor();
  await shot(o.page, "pos-don-si-1920-ban-nhanh.png");

  // ============================================================ điện thoại
  step("[390] Bán nhanh → Đơn sỉ trong ô chọn chế độ → quay lại");
  const m = await newPage(mobile, "mobile");
  await login(m.page);
  await go(m.page, "/pos");
  await m.page.getByLabel("Tìm sản phẩm").first().waitFor();
  await m.page.getByRole("button", { name: "Mở điều hướng" }).first().click();
  const dlg = m.page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Bán hàng", exact: true }).waitFor();
  const bh = dlg.getByRole("button", { name: "Bán hàng", exact: true });
  if ((await bh.getAttribute("aria-expanded")) !== "true") await bh.click();
  await dlg.getByRole("link", { name: "Đơn sỉ" }).waitFor();
  assert((await dlg.getByRole("button", { name: /^Bán (lẻ|sỉ)$/ }).count()) === 0, "menu điện thoại: một nhóm Bán hàng, có Đơn sỉ");
  await shot(m.page, "pos-don-si-390-menu.png");
  await m.page.keyboard.press("Escape");
  await m.page.waitForTimeout(300);
  await shot(m.page, "pos-don-si-390-ban-nhanh.png");
  const seg = m.page.getByRole("radiogroup", { name: "Chế độ bán" }).or(m.page.getByRole("group", { name: "Chế độ bán" })).first();
  await seg.getByText("Đơn sỉ", { exact: true }).click();
  await m.page.getByTestId("pos-si").waitFor();
  await m.page.getByTestId("pos-mode-switch-m").waitFor();
  await noOverflow(m.page, "chế độ Đơn sỉ (điện thoại)", 390);
  await shot(m.page, "pos-don-si-390-che-do-si.png");
  await m.page.getByTestId("pos-mode-switch-m").getByText("Bán nhanh", { exact: true }).click();
  await m.page.getByLabel("Tìm sản phẩm").first().waitFor();
  ok("điện thoại: Đơn sỉ ↔ Bán nhanh qua ô chọn chế độ");

  step("[390] Gợi ý khách sỉ trong giỏ");
  await m.page.getByLabel("Tìm sản phẩm").first().fill("Dưa lưới");
  await m.page.waitForTimeout(800);
  await m.page.locator(".ptile").first().click();
  await m.page.getByRole("button", { name: /Xem giỏ/ }).first().click();
  await attachCustomer(m.page, SI);
  await m.page.getByTestId("pos-si-hint").waitFor();
  await noOverflow(m.page, "giỏ có gợi ý khách sỉ", 390);
  await shot(m.page, "pos-don-si-390-goi-y-khach-si.png");
  await m.page.getByRole("button", { name: "Ẩn gợi ý khách sỉ" }).click();
  assert((await m.page.getByTestId("pos-si-hint").count()) === 0, "ẩn được dải gợi ý");
  await m.page.getByRole("button", { name: "Xoá giỏ" }).click().catch(() => {});
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ pos-don-si)"));
process.exit(failures.length ? 1 : 0);
