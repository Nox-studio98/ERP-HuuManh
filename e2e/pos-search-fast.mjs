// E2E tối ưu tìm kiếm POS (migration 0101 + PosSearchIndex):
// 1. Nạp danh mục POS 1 lần (/products/pos-catalog) -> gõ tìm 0ms trong RAM, KHÔNG gọi /products khi gõ, KHÔNG nháy danh sách cũ.
// 2. Highlight từ khoá không phân biệt dấu (<mark class="pk-hl">), ẩn SKU khi trùng tên (.no-sku).
// 3. Tìm viết tắt chữ cái đầu ("rmtx") + gõ nhanh số lượng ("rmtx 2.5" + Enter) giữ nguyên con trỏ ở ô tìm.
// 4. Bảo vệ sản phẩm có số ở cuối tên ("Trái Z9 034"): không tách nhầm thành SL 34; gõ "trai z9 034 1.5" + Enter thêm đúng 1.5 kg.
// 5. Kiểm tra trên điện thoại (390×844): gợi ý tức thì ở màn giỏ, highlight, gõ nhanh SL và không tràn ngang.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8871";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };

const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiPost = async (ctx, p, data) => {
  const r = await ctx.request.post(BASE + "/api/v1" + p, { headers: hdr, data });
  if (!r.ok()) throw new Error(`POST ${p} ${r.status()} ${await r.text()}`);
  return r.json();
};
const apiGet = async (ctx, p) => {
  const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr });
  if (!r.ok()) throw new Error(`GET ${p} ${r.status()}`);
  return r.json();
};

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };

async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (r.status() === 401 && /\/auth\/me$/.test(u.pathname)) return;
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()}`);
  });
  return { ctx, page };
}

async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}

try {
  step("Chuẩn bị 2 mặt hàng kiểm thử (1 hàng SKU trùng tên, 1 hàng có mã số '034' ở cuối tên)");
  const o = await newPage(desktop, "desktop");
  await login(o.page, OWNER.u, OWNER.p);

  const pDup = await apiPost(o.ctx, "/products", {
    sku: "Rau Mồng Tơi X9",
    name: "Rau Mồng Tơi X9",
    baseUnit: "kg",
    sellByWeight: true,
    active: true,
  });
  const pNum = await apiPost(o.ctx, "/products", {
    sku: "Z9-034",
    name: "Trái Z9 034",
    baseUnit: "kg",
    sellByWeight: true,
    active: true,
  });
  const pls = (await apiGet(o.ctx, "/price-lists")).items;
  const baseList = pls.find((x) => x.active && x.kind === "base") ?? pls[0];
  await apiPost(o.ctx, "/prices/bulk", {
    priceListId: baseList.id,
    items: [
      { productId: pDup.id, unitPrice: 18000 },
      { productId: pNum.id, unitPrice: 45000 },
    ],
    note: "E2E pos-search-fast",
  });
  ok(`Đã tạo 2 mặt hàng #${pDup.id} và #${pNum.id}`);

  step("[PC 1440] Mở POS: tải /products/pos-catalog 1 lần, gõ tìm 0ms không gửi request /products");
  let catalogCalls = 0;
  let searchCallsAfterLoad = 0;
  let trackingSearch = false;
  o.page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.pathname === "/api/v1/products/pos-catalog") catalogCalls++;
    if (trackingSearch && u.pathname === "/api/v1/products") searchCallsAfterLoad++;
  });

  await o.page.goto(BASE + "/pos");
  const searchIn = o.page.locator("[data-pos-search]");
  await searchIn.waitFor();
  // đợi danh mục tải xong bằng cách kiểm tra gợi ý khớp tức thì
  await searchIn.fill("mong toi x9");
  await o.page.locator('.pk-sug[aria-label="Thêm Rau Mồng Tơi X9"]').waitFor();
  assert(catalogCalls >= 1, `đã nạp /products/pos-catalog (${catalogCalls} lần)`);

  trackingSearch = true;
  await searchIn.fill("");
  await searchIn.type("mong toi", { delay: 15 });
  const sugItems = o.page.locator(".pk-suggest .pk-sug:not(.add)");
  const labels = await sugItems.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") || ""));
  assert(labels.length >= 1 && labels.every((l) => /mồng tơi/i.test(l)), `gõ 'mong toi' chỉ hiện các dòng khớp mồng tơi (không lẫn danh sách A-Z cũ): ${labels.join(", ")}`);

  await searchIn.fill("");
  await searchIn.type("mong toi x9", { delay: 15 });
  const count = await sugItems.count();
  assert(count === 1, `gõ 'mong toi x9' chỉ hiện đúng 1 dòng khớp, thấy=${count}`);
  const hasMark = await o.page.locator(".pk-suggest .pk-hl").count();
  assert(hasMark >= 1, "có tô đậm từ khoá không dấu (<mark class='pk-hl'>)");
  const hasNoSku = await sugItems.first().evaluate((el) => el.classList.contains("no-sku") && !el.querySelector(".pk-sug-sku"));
  assert(hasNoSku, "SKU trùng tên bị ẩn (.no-sku), không lặp 'Rau Mồng Tơi X9 | Rau Mồng Tơi X9'");
  assert(searchCallsAfterLoad === 0, `gõ tìm kiếm không gọi thêm GET /products (0ms RAM, calls=${searchCallsAfterLoad})`);

  step("[PC 1440] Tìm viết tắt + gõ nhanh số lượng ('rmtx 2.5' + Enter) & giữ con trỏ ô tìm");
  await searchIn.fill("rmtx 2.5");
  await o.page.getByTestId("pos-quick-qty-hint").waitFor();
  const qtyBadge = await o.page.locator(".pk-suggest .pk-sug-qty").first().innerText();
  assert(/2[.,]5/.test(qtyBadge), `hiện nhãn số lượng gõ nhanh (${qtyBadge})`);
  await searchIn.press("Enter");
  await o.page.locator(".pk-rows .pk-row").first().waitFor();
  const qtyVal1 = await o.page.getByLabel("Số lượng Rau Mồng Tơi X9").inputValue();
  assert(qtyVal1 === "2.5", `dòng Rau Mồng Tơi X9 có số lượng 2.5 (thấy=${qtyVal1})`);
  const stillFocused = await o.page.evaluate(() => document.activeElement?.hasAttribute("data-pos-search") ?? false);
  assert(stillFocused, "sau khi thêm bằng gõ nhanh SL, con trỏ vẫn nằm tại ô tìm kiếm để gõ món tiếp");

  step("[PC 1440] Bảo vệ tên hàng có số ở cuối ('Trái Z9 034'): không tách nhầm thành SL 34, gõ 'trai z9 034 1.5' thêm 1.5 kg");
  await searchIn.fill("trai z9 034");
  await o.page.locator('.pk-sug[aria-label="Thêm Trái Z9 034"]').waitFor();
  assert((await o.page.getByTestId("pos-quick-qty-hint").count()) === 0, "'trai z9 034' KHÔNG bị hiểu nhầm thành SL 34");
  await searchIn.fill("trai z9 034 1.5");
  await o.page.getByTestId("pos-quick-qty-hint").waitFor();
  await searchIn.press("Enter");
  const qtyVal2 = await o.page.getByLabel("Số lượng Trái Z9 034").inputValue();
  assert(qtyVal2 === "1.5", `dòng Trái Z9 034 có số lượng 1.5 (thấy=${qtyVal2})`);

  step("[Mobile 390] Gợi ý tức thì ở màn giỏ, tô đậm từ khoá, gõ nhanh SL và không tràn ngang");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await m.page.goto(BASE + "/pos");
  const mSearch = m.page.locator("[data-pos-search]");
  await mSearch.waitFor();
  await mSearch.fill("mong toi x9 1");
  await m.page.getByRole("button", { name: "Thêm Rau Mồng Tơi X9", exact: true }).click();
  await m.page.getByRole("button", { name: /^Xem giỏ/ }).click();
  await mSearch.fill("trai z9 034 2");
  await m.page.locator('.pm-suggest .pm-sug[aria-label="Thêm Trái Z9 034"]').waitFor();
  assert((await m.page.locator(".pm-suggest .pk-hl").count()) >= 1, "mobile suggest có tô đậm từ khoá");
  assert((await m.page.locator(".pm-suggest .pk-sug-qty").count()) >= 1, "mobile suggest có nhãn số lượng gõ nhanh");
  await m.page.locator('.pm-suggest .pm-sug[aria-label="Thêm Trái Z9 034"]').click();
  const mLines = await m.page.locator("[data-testid=m-cart-lines] .pm-line").count();
  assert(mLines === 2, `mobile giỏ có đủ 2 dòng sau khi chọn từ gợi ý nhanh (${mLines})`);
  const sw = await m.page.evaluate(() => document.documentElement.scrollWidth);
  assert(sw <= 390, `390px không tràn ngang (scrollWidth=${sw})`);

  await o.ctx.close();
  await m.ctx.close();
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\nFAILED (${failures.length}):\n - ` + failures.join("\n - "));
  process.exit(1);
}
console.log("\nALL POS SEARCH FAST E2E CHECKS PASSED!");
