// E2E G9: Trả hàng nhanh (không hoá đơn gốc) ở màn POS + Sửa hoá đơn đã lập ở màn Đơn hàng. Giao diện thật + backend thật, 1440×900 và 390×844.
// Chạy trên DB MỚI:  npm run build && bash scripts/e2e-db.sh .wrangler/e-g9r 9021
//                    BASE=http://localhost:9021 SHOTS=1 node e2e/pos-return-fix.mjs
// Biến: BASE, OWNER_USER/OWNER_PASS, SHOTS=0 để bỏ ảnh.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9021";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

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
const submitCorrection = async (page, formEl) => {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/correct") && r.request().method() === "POST"),
    formEl.getByTestId("oc-submit").click(),
  ]);
  assert(resp.status() === 201 || resp.status() === 200, `POST /correct trả ${resp.status()}`);
  await formEl.waitFor({ state: "detached" });
};
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const camel = (v) => Array.isArray(v) ? v.map(camel) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), camel(x)])) : v;
const apiGet = async (ctx, p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()}`); return camel(await r.json()); };
const apiPost = async (ctx, p, data) => { const r = await ctx.request.post(BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${p} ${r.status()} ${await r.text()}`); return camel(await r.json()); };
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

try {
  step("Chuẩn bị: nhập kho Táo Envy, mở ca, bán một đơn 2kg qua API");
  const o = await newPage(desktop, "owner");
  await login(o.page, OWNER.u, OWNER.p);
  const doc = await apiPost(o.ctx, "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await apiPost(o.ctx, `/stock-docs/${doc.id}/lines`, { productId: 1, unit: "kg", qty: 100, unitCost: 100000, expiresAt: exp });
  await apiPost(o.ctx, `/stock-docs/${doc.id}/post`);
  await apiPost(o.ctx, "/shifts/open", { openingCash: 500000 });
  const tao = (await apiGet(o.ctx, "/products?q=Táo Envy&limit=5&active=1")).items.find((p) => p.id === 1);
  const price = typeof tao.price === "number" ? tao.price : tao.price?.unitPrice;
  assert(price > 0, `Táo Envy có giá bán hiện hành (${price})`);
  const withVat = (sub) => sub + Math.round((sub * 500) / 10000); // thuế GTGT 5% mặc định cho bán lẻ (12/12/2026)
  const sell = async (qty) => apiPost(o.ctx, "/pos/orders", { clientUuid: "g9-" + Math.random().toString(36).slice(2, 12), lines: [{ productId: 1, unit: "kg", qty }], payments: [{ method: "cash", amount: withVat(price * qty) }] });
  const cashExpected = async () => { const s = await apiGet(o.ctx, "/shifts/current"); return (await apiGet(o.ctx, `/shifts/${s.shift.id}/summary`)).cashFormula.expected; };

  // ============================================================ Trả hàng nhanh (PC 1440)
  step("[PC 1440] POS → Trả hàng nhanh: chọn hàng + số lượng + lý do → hoàn tất (chủ tự duyệt); tiền trừ két, kho tăng");
  const e0 = await cashExpected();
  await go(o.page, "/pos");
  await o.page.getByLabel("Tìm sản phẩm").waitFor();
  await o.page.getByTestId("pos-quick-return-btn").click();
  const dlg = o.page.getByRole("dialog", { name: "Trả hàng nhanh" });
  await dlg.waitFor();
  await dlg.getByTestId("qr-search").fill("Táo Envy");
  await dlg.locator(".ex-pick", { hasText: "Táo Envy" }).first().click();
  await dlg.getByTestId("qr-line").waitFor();
  await dlg.getByLabel(/^Số lượng/).fill("2");
  const submit = dlg.getByTestId("qr-submit");
  assert(await submit.isDisabled(), "chưa nhập lý do → nút hoàn tất bị khoá");
  await dlg.getByLabel("Giá hoàn (₫)").fill(String(price + 1000).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
  await dlg.getByText("Không được cao hơn giá hiện hành").waitFor();
  assert(await submit.isDisabled(), "giá cao hơn hiện hành → nút bị khoá");
  await dlg.getByLabel("Giá hoàn (₫)").fill(String(price).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
  await dlg.getByTestId("qr-reason").fill("Khách trả hàng không mang hoá đơn");
  await shot(o.page, "pos-quick-return-1440.png");
  await submit.click();
  await toastOk(o.page, /Đã trả hàng/);
  const rets = (await apiGet(o.ctx, "/orders?kind=return&limit=20")).items;
  const qr = rets.find((r) => !r.originalOrderId && r.total === price * 2);
  assert(!!qr, `có phiếu trả nhanh ${price * 2} không có hoá đơn gốc`);
  assert((await cashExpected()) === e0 - price * 2, "tiền mặt dự kiến của ca giảm đúng số hoàn");
  await go(o.page, `/orders?open=${qr.id}`);
  await o.page.getByText("Trả hàng nhanh (không có hoá đơn gốc)").waitFor();
  await shot(o.page, "pos-quick-return-chi-tiet-1440.png");

  // ============================================================ Sửa hoá đơn (PC 1440 — giữ nguyên mã đơn)
  step("[PC 1440] Đơn hàng → chi tiết đơn POS → Sửa hoá đơn: đổi 2kg thành 3kg (chặn gõ chữ vào ô SL), lý do, xác nhận — giữ nguyên mã đơn");
  const ord = await sell(2);
  const e1 = await cashExpected();
  await go(o.page, `/orders?open=${ord.id}`);
  await o.page.getByTestId("order-correct-btn").click();
  const form = o.page.getByTestId("order-correction");
  await form.waitFor();
  const qtyInput = form.getByLabel(/^Số lượng/).first();
  await qtyInput.fill("3abc");
  assert((await qtyInput.inputValue()) === "3", `ô số lượng chỉ nhận số, lọc sạch ký tự chữ (got "${await qtyInput.inputValue()}")`);
  assert(await form.getByTestId("oc-submit").isDisabled(), "chưa nhập lý do → nút xác nhận bị khoá");
  await form.getByTestId("oc-reason").fill("Khách lấy thêm 1kg, nhập nhầm số lượng");
  const diff32 = withVat(price * 3) - withVat(price * 2);
  await form.getByText("Khách trả thêm").waitFor();
  await form.getByLabel("Khách đưa (₫)").fill(String(diff32).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
  await shot(o.page, "order-correction-1440.png");
  await submitCorrection(o.page, form);
  const sale = await apiGet(o.ctx, "/orders/" + ord.id);
  assert(sale.id === ord.id && sale.code === ord.code && sale.total === withVat(price * 3), `giữ nguyên mã đơn ${ord.code}, tổng mới ${withVat(price * 3)} (gồm VAT 5%)`);
  assert((await cashExpected()) === e1 + diff32, "két chỉ tăng phần chênh (khoản đã thu giữ nguyên trên đơn)");
  await o.page.getByTestId("order-correction-history").waitFor();
  await shot(o.page, "order-correction-ket-qua-1440.png");

  // ============================================================ Sửa hoá đơn Chờ giá (0đ) & Ghi nợ (1kg → 1.2kg → 1.5kg, giữ nguyên mã đơn & mã HDB) (PC 1440)
  step("[PC 1440] Sửa hoá đơn Chờ giá (0đ) & đơn Ghi nợ nhà hàng: 1kg → 1.2kg giữ 0đ, chốt giá + Ghi nợ, rồi sửa tiếp SL 1.2kg → 1.5kg & tăng giá — giữ nguyên mã đơn & mã HDB");
  const groups = (await apiGet(o.ctx, "/customer-groups")).items;
  const grp = groups.find((g) => g.code !== "le") ?? groups[0];
  const cust = await apiPost(o.ctx, "/customers", {
    name: "NH Pong Pong E2E",
    type: "b2b",
    taxType: "company",
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    addresses: [{ label: "Địa chỉ giao hàng", address: "88 Cầu Giấy", isDefault: true }],
  });
  const zBatch = await apiPost(o.ctx, "/pos/orders/batch", {
    clientUuid: "g9-zero-" + Math.random().toString(36).slice(2, 10),
    customerId: cust.id,
    paymentMode: "credit",
    orders: [{ addressId: cust.addresses[0].id, lines: [{ productId: 1, unit: "kg", qty: 1, unitPriceOverride: 0, pendingPrice: true }] }],
  });
  const zOrdId = zBatch.orders[0].id;
  const zOrdCode = zBatch.orders[0].code;
  await go(o.page, `/orders?open=${zOrdId}`);
  await o.page.getByTestId("order-correct-btn").click();
  const zForm = o.page.getByTestId("order-correction");
  await zForm.waitFor();
  await zForm.getByLabel(/^Số lượng/).first().fill("1,2kg");
  assert((await zForm.getByLabel(/^Số lượng/).first().inputValue()) === "1.2", "nhập 1,2kg tự chuẩn hoá thành 1.2 (bỏ chữ)");
  await zForm.getByTestId("oc-reason").fill("Đặt 1kg giao thực tế 1.2kg");
  assert(!(await zForm.getByTestId("oc-submit").isDisabled()), "đơn Chờ giá (0đ): đổi 1kg → 1.2kg giữ 0đ mở khoá nút Xác nhận");
  await submitCorrection(o.page, zForm);
  const zSale1 = await apiGet(o.ctx, "/orders/" + zOrdId);
  assert(zSale1.code === zOrdCode && zSale1.total === 0 && zSale1.address?.id === cust.addresses[0].id && zSale1.lines[0].qtyMilli === 1200, "giữ nguyên mã đơn, giữ 0đ (Chờ giá) và giữ nguyên chi nhánh giao hàng");

  // Sửa tiếp đơn 0đ đó: nhập giá 100,000đ và để mặc định Ghi nợ (công nợ) → 120,000đ
  await go(o.page, `/orders?open=${zOrdId}`);
  await o.page.getByTestId("order-correct-btn").click();
  const zForm2 = o.page.getByTestId("order-correction");
  await zForm2.waitFor();
  await zForm2.getByLabel("Giá / đơn vị chính (₫)").first().fill("100000");
  await zForm2.getByTestId("oc-reason").fill("Chốt giá cho nhà hàng");
  assert((await zForm2.getByTestId("oc-method").inputValue()) === "credit", "đơn 0đ của khách mặc định chọn Ghi nợ (công nợ)");
  await submitCorrection(o.page, zForm2);
  const zSale2 = await apiGet(o.ctx, "/orders/" + zOrdId);
  const invCodeBefore = zSale2.credit?.invoiceCode;
  assert(zSale2.code === zOrdCode && zSale2.total === 120000 && zSale2.credit?.outstanding === 120000 && !!invCodeBefore, `đơn sau chốt giá + ghi nợ đúng 120,000đ giữ mã ${zOrdCode} (got ${zSale2.total}, debt=${zSale2.credit?.outstanding}, inv=${invCodeBefore})`);

  // Sửa tiếp ĐƠN ĐÃ GHI NỢ: đổi số lượng 1.2kg → 1.5kg VÀ tăng giá 100,000đ → 110,000đ (owner) → 165,000đ, giữ nguyên mã đơn & mã HDB!
  await go(o.page, `/orders?open=${zOrdId}`);
  await o.page.getByTestId("order-correct-btn").click();
  const zForm3 = o.page.getByTestId("order-correction");
  await zForm3.waitFor();
  await zForm3.getByLabel(/^Số lượng/).first().fill("1.5");
  await zForm3.getByLabel("Giá / đơn vị chính (₫)").first().fill("110000");
  await zForm3.getByTestId("oc-reason").fill("Cập nhật SL 1.5kg và đơn giá mới 110k");
  assert((await zForm3.getByTestId("oc-method").inputValue()) === "credit", "đơn đã Ghi nợ mặc định giữ Ghi nợ (công nợ)");
  assert(!(await zForm3.getByTestId("oc-submit").isDisabled()), "owner sửa SL 1.2 → 1.5kg & tăng giá 100k → 110k mở khoá nút Xác nhận");
  await submitCorrection(o.page, zForm3);
  const zSale3 = await apiGet(o.ctx, "/orders/" + zOrdId);
  assert(zSale3.code === zOrdCode && zSale3.total === 165000 && zSale3.credit?.outstanding === 165000 && zSale3.credit?.invoiceCode === invCodeBefore, `giữ nguyên mã đơn ${zOrdCode} & mã HDB ${invCodeBefore}, tổng mới 165,000đ (got ${zSale3.total}, inv=${zSale3.credit?.invoiceCode})`);

  // ============================================================ ĐT 390
  step("[ĐT 390] Trả hàng nhanh + Sửa hoá đơn: bố cục, không tràn ngang");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await go(m.page, "/pos");
  await m.page.getByLabel("Tìm sản phẩm").waitFor();
  await m.page.getByTestId("pos-quick-return-btn").click();
  const md = m.page.getByRole("dialog", { name: "Trả hàng nhanh" });
  await md.waitFor();
  await md.getByTestId("qr-search").fill("Táo Envy");
  await md.locator(".ex-pick", { hasText: "Táo Envy" }).first().click();
  await md.getByTestId("qr-line").waitFor();
  await md.getByTestId("qr-reason").fill("Khách trả hàng");
  await noOverflow(m.page, "sheet Trả hàng nhanh");
  await shot(m.page, "pos-quick-return-390.png");
  await md.getByTestId("qr-submit").click();
  await toastOk(m.page, /Đã trả hàng/);
  const ord2 = await sell(2);
  await go(m.page, `/orders?open=${ord2.id}`);
  // điện thoại: chi tiết hoá đơn là màn riêng (MobileOrderView), "Điều chỉnh" nằm trong menu ⋯
  await m.page.getByTestId("m-order-menu").getByRole("button").click();
  await m.page.getByRole("menuitem", { name: "Điều chỉnh" }).click();
  const mf = m.page.getByTestId("order-correction");
  await mf.waitFor();
  await mf.getByLabel(/^Số lượng/).first().fill("1");
  await mf.getByTestId("oc-reason").fill("Khách bớt 1kg");
  await mf.getByText("Hoàn lại khách").waitFor();
  await noOverflow(m.page, "form Sửa hoá đơn");
  await shot(m.page, "order-correction-390.png");
  await submitCorrection(m.page, mf);
  const sale2 = await apiGet(o.ctx, "/orders/" + ord2.id);
  assert(sale2.code === ord2.code && sale2.total === withVat(price), `đơn giữ nguyên mã ${ord2.code}, sau khi sửa còn 1kg (${withVat(price)} gồm VAT 5%)`);
  await noOverflow(m.page, "chi tiết đơn sau khi sửa");

  // ĐT 390: đơn Chờ giá (0đ) nhiều dòng (8 dòng) — lọc nhanh, chọn lý do nhanh ngay thanh chân dính đáy, không tràn ngang
  step("[ĐT 390] Đơn Chờ giá (0đ) nhiều dòng: thanh chân dính đáy + chọn nhanh lý do + sửa SL 1kg → 1.2kg (giữ nguyên mã đơn)");
  const catalog8 = (await apiGet(o.ctx, "/products?limit=8&active=1")).items.slice(0, 8);
  assert(catalog8.length >= 6, `có ít nhất 6 sản phẩm để tạo đơn dài (${catalog8.length})`);
  const longBatch = await apiPost(o.ctx, "/pos/orders/batch", {
    clientUuid: "g9-long-" + Math.random().toString(36).slice(2, 10),
    customerId: cust.id,
    paymentMode: "credit",
    orders: [{
      addressId: cust.addresses[0].id,
      lines: catalog8.map((p) => ({ productId: p.id, unit: p.baseUnit, qty: 1, unitPriceOverride: 0, pendingPrice: true })),
    }],
  });
  const longOrdId = longBatch.orders[0].id;
  const longOrdCode = longBatch.orders[0].code;
  await go(m.page, `/orders?open=${longOrdId}`);
  await m.page.getByTestId("m-order-menu").getByRole("button").click();
  await m.page.getByRole("menuitem", { name: "Điều chỉnh" }).click();
  const mlf = m.page.getByTestId("order-correction");
  await mlf.waitFor();
  await mlf.getByTestId("oc-line-filter").waitFor();
  await mlf.getByTestId("oc-blocker").waitFor();
  assert(await mlf.getByTestId("oc-submit").isDisabled(), "chưa chọn lý do → hiển thị cảnh báo lý do và khoá nút Xác nhận");
  await mlf.getByLabel(/^Số lượng/).first().fill("1.2");
  // Chọn nhanh lý do ngay trên thanh chân dính đáy (không cần cuộn hết 8 dòng)
  await mlf.getByTestId("oc-foot-quick-reason").first().click();
  assert(!(await mlf.getByTestId("oc-submit").isDisabled()), "chọn nhanh lý do → mở khoá nút Xác nhận ngay");
  await noOverflow(m.page, "form Sửa hoá đơn nhiều dòng 390px");
  await submitCorrection(m.page, mlf);
  const longSale = await apiGet(o.ctx, "/orders/" + longOrdId);
  assert(longSale.code === longOrdCode && longSale.total === 0 && longSale.lines[0].qtyMilli === 1200, `ĐT 390 đơn nhiều dòng 0đ giữ mã ${longOrdCode} và sửa SL đúng 1.2kg (got ${longSale.lines[0].qtyMilli})`);
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ pos-return-fix)"));
process.exit(failures.length ? 1 : 0);
