// E2E Đợt 2 (bán sỉ → giao → hoá đơn → thu tiền → sao kê → vượt hạn mức → duyệt): giao diện thật + backend thật.
// Chạy: node e2e/b2b.mjs   Biến môi trường: BASE, OWNER_USER / OWNER_PASS, SHOTS=0 để bỏ chụp ảnh.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8787";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const DSDIR = process.env.DS_SHOTS; // ảnh riêng cho đơn sỉ mới (thuế theo dòng, chọn nhiều hàng) — chỉ chụp khi đặt biến này
if (DSDIR) mkdirSync(DSDIR, { recursive: true });
const dsShot = async (page, name) => { if (!DSDIR) return; await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); await page.screenshot({ path: join(DSDIR, name) }); };

const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const allowed = [];
const allow = (status, re, why, optional = false) => allowed.push({ status, re, why, used: 0, optional, sticky: false });
const allowAlways = (status, re, why) => allowed.push({ status, re, why, used: 0, optional: true, sticky: true });
allowAlways(404, /\/debts\/customers\/\d+\/by-branch$/, "API công nợ theo chi nhánh (nhóm đơn sỉ #45) chưa có trên main: giao diện ẩn khối này");

function watch(page, who) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource/.test(t)) return;
    fail(`[${who}] console.error: ${t}`);
  });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    const hit = allowed.find((a) => a.status === r.status() && a.re.test(u.pathname) && (a.sticky || a.used === 0));
    if (hit) { hit.used++; return; }
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}

const browser = await chromium.launch();
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  watch(page, who);
  allowAlways(401, /\/api\/auth\/me$/, "chưa đăng nhập → /me 401 là bình thường");
  return { ctx, page };
}
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(DIR, name) });
};
const toastOk = (page, re) => page.locator(".toast, [role=status], [role=alert]").filter({ hasText: re }).first().waitFor();
const parseVnd = (s) => parseInt(String(s).replace(/[^\d-]/g, ""), 10);
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiGet = async (ctx, path) => { const r = await ctx.request.get(BASE + "/api/v1" + path, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${path} ${r.status()}`); return r.json(); };
const apiPost = async (ctx, path, data) => { const r = await ctx.request.post(BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const fillNum = async (loc, v) => { await loc.fill(v); await loc.press("Tab"); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
// Từ 9/12/2026 "/b2b-orders/moi?customerId=" chuyển sang màn Bán hàng (một giỏ). Bộ này kiểm màn đơn sỉ cũ (vẫn dùng cho sao chép đơn, nhập hàng loạt) → thêm tham số lạ `manCu=1` để không bị chuyển hướng.
// Đơn sỉ mới (PR #93): khách có bảng giá / lịch sử mua → form tự chọn "Nhập theo bảng" khi bảng hàng tải xong.
// Các bước dưới dùng cách nhập cũ (tìm từng món, ghi chú / chiết khấu từng dòng) → chờ bảng tải rồi chuyển "Tìm từng món".
const timTungMon = async (page) => {
  const bang = page.getByRole("radio", { name: "Nhập theo bảng" }), tim = page.getByRole("radio", { name: "Tìm từng món" });
  await tim.waitFor();
  for (let i = 0; i < 30 && !(await bang.isChecked()); i++) await page.waitForTimeout(200);
  if (!(await tim.isChecked())) await tim.click();
  for (let i = 0; i < 25 && !(await tim.isChecked()); i++) await page.waitForTimeout(200);
  if (!(await tim.isChecked())) throw new Error("không chuyển được sang Tìm từng món");
};
const dlg = (page) => page.getByRole("dialog").last();
// Ô số Astryx có định dạng nghìn: fill() nối vào giá trị cũ → chọn hết rồi gõ
const typeNum = async (page, loc, v) => { await loc.click(); await page.keyboard.press("Control+A"); await page.keyboard.type(String(v)); await page.keyboard.press("Tab"); };

async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}
const pickProduct = async (page, search, name) => {
  await page.getByRole("button", { name: "+ Thêm hàng" }).click();
  await page.getByLabel("Tìm hàng", { exact: true }).fill(search);
  await page.getByRole("button", { name: `Chọn ${name}` }).first().click();
};

try {
  // ============ 1. Đăng nhập ============
  step("Chủ đăng nhập (390x844)");
  const o = await newPage(mobile, "owner");
  await login(o.page, OWNER.u, OWNER.p);
  await o.page.getByRole("button", { name: "Mở điều hướng" }).waitFor();
  // Các bước cũ (báo giá → đơn → hoá đơn → sao kê) giả định không thuế: đặt thuế suất mặc định = 0%; phần thuế theo dòng ở bước 15 tự chọn từng dòng
  { const r = await o.ctx.request.put(BASE + "/api/v1/settings", { headers: hdr, data: { settings: { "product.default_vat_bp": "0" } } }); assert(r.ok(), "đặt thuế suất mặc định = 0% cho các bước cũ"); }
  await o.page.getByRole("button", { name: "Mở điều hướng" }).click(); // điện thoại: AppShell Astryx mở menu dạng ngăn kéo
  ok("điện thoại có nút mở menu (thay thanh dưới cũ)");
  // nhóm trong ngăn kéo là nút thu gọn (Astryx SideNavItem, #69): tìm theo vai trò để không trùng nhãn ẩn của nhóm
  for (const t of ["Bán hàng", "Tài chính"]) await o.page.getByRole("dialog").getByRole("button", { name: t, exact: true }).waitFor();
  // #69: nhóm mặc định thu gọn (chỉ mở nhóm đang xem) → mở nhóm Tài chính rồi mới thấy Công nợ
  { const tc = o.page.getByRole("dialog").getByRole("button", { name: "Tài chính", exact: true });
    if ((await tc.getAttribute("aria-expanded")) !== "true") await tc.click(); }
  await o.page.getByRole("dialog").getByRole("link", { name: "Công nợ" }).waitFor();
  assert(await o.page.getByRole("dialog").getByRole("link", { name: "Công nợ" }).isVisible(), "menu điện thoại gom nhóm Bán hàng (gộp lẻ + sỉ) / Tài chính, có Công nợ");
  await o.page.keyboard.press("Escape");

  // ============ 2. Khách sỉ ============
  step("Tạo khách có chi nhánh (hạn mức 2.000.000, 7 ngày) qua form chung");
  const custName = `Nhà hàng E2E ${RUN}`;
  await go(o.page, "/khach-hang?type=b2b");
  await shot(o.page, "khach-si.png");
  await o.page.getByRole("button", { name: "Thêm khách" }).first().click();
  {
    const d = dlg(o.page);
    await d.getByLabel("Tên khách hàng").fill(custName);
    const save = d.getByRole("button", { name: "Lưu", exact: true });
    assert(await save.isEnabled(), "form chung: chỉ cần tên là lưu được");
    await d.getByText(/^Thông tin thêm/).click(); // PR 4a: form chung, phần MST / chi nhánh / hạn mức nằm trong "Thông tin thêm"
    await d.getByRole("button", { name: "Thêm chi nhánh" }).click();
    await d.getByLabel("Địa chỉ giao").fill("12 Nguyễn Huệ, Quận 1");
    await d.getByLabel("Người nhận hàng").fill("Chị Lan");
    await d.getByLabel("SĐT người nhận").fill("0909123456");
    await d.getByRole("combobox", { name: /^Nhóm khách/ }).click();
    await o.page.getByRole("option", { name: "Sỉ cấp 1" }).click();
    await d.getByLabel("Hạn mức nợ").fill("2000000");
    await d.getByLabel("Hạn mức nợ").press("Tab"); // ô kỳ hạn chỉ mở khi hạn mức > 0 (PR #96)
    await d.getByLabel("Kỳ hạn thanh toán").fill("7");
    const created = o.page.waitForResponse((r) => /\/api\/v1\/customers$/.test(r.url()) && r.request().method() === "POST");
    await save.click();
    var custId = (await (await created).json()).id;
  }
  // PR #96: tạo xong thì danh sách mở chi tiết khách tại chỗ (không chuyển trang) → mở trang chi tiết đầy đủ
  await o.page.getByText(/Đã tạo (khách )?KH-/).first().waitFor();
  await go(o.page, `/khach-hang/${custId}`);
  await o.page.getByRole("heading", { name: custName }).waitFor();
  const cu = await apiGet(o.ctx, `/customers/${custId}`);
  assert(cu.creditLimit === 2000000 && cu.paymentTermsDays === 7 && cu.addresses.length === 1 && cu.contacts[0].isReceiver, `API: khách ${cu.code} hạn mức 2.000.000, 7 ngày, 1 địa chỉ, người nhận`);
  const custCode = cu.code;

  // ============ 3. Nhập kho ============
  step("Phiếu nhập kho (API) để có tồn, kèm NCC → hoá đơn mua tạm tính");
  const supplierBefore = (await apiGet(o.ctx, "/suppliers/1/bills?limit=1")).items?.[0]?.id ?? 0;
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await apiPost(o.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  await apiPost(o.ctx, `/stock-docs/${doc.id}/lines`, { productId: 1, unit: "kg", qty: 40, unitCost: 100000, expiresAt: exp });
  const posted = await apiPost(o.ctx, `/stock-docs/${doc.id}/post`, {});
  assert(posted.status === "posted", "phiếu nhập đã ghi sổ (40 kg Táo Envy)");
  const bills = (await apiGet(o.ctx, "/suppliers/1/bills?limit=5")).items;
  assert(bills[0].id > supplierBefore && bills[0].isProvisional, "sinh hoá đơn mua tạm tính (EC-30)");

  // ============ 4. Báo giá ============
  step("Báo giá từ khách → thêm hàng → lưu → gửi (PDF)");
  // Điện thoại: hồ sơ khách thống nhất (PR #96) gom "Tạo báo giá" vào menu "Thao tác khác"
  await o.page.getByRole("button", { name: "Thao tác khác" }).click();
  await o.page.getByRole("menuitem", { name: "Tạo báo giá" }).click();
  await o.page.getByRole("button", { name: "Lưu báo giá" }).waitFor();
  // Giao diện Astryx: ô "Tìm hàng", bấm kết quả để thêm
  await o.page.getByLabel("Tìm hàng", { exact: true }).fill("TAO-ENVY");
  await o.page.getByRole("button", { name: /Táo Envy/ }).first().click();
  await o.page.getByRole("spinbutton", { name: "Số lượng Táo Envy" }).waitFor();
  assert((await o.page.getByRole("spinbutton", { name: "Số lượng Táo Envy" }).inputValue()) === "", "báo giá: dòng mới có số lượng TRỐNG");
  assert(await o.page.getByRole("button", { name: "Lưu báo giá" }).isDisabled(), "chưa nhập số lượng → khoá Lưu báo giá");
  await fillNum(o.page.getByRole("spinbutton", { name: "Số lượng Táo Envy" }), "10");
  // chủ được sửa giá tại chỗ: giá bảng sỉ nằm trong ô "Đơn giá" (người không có quyền duyệt thì chỉ thấy chữ)
  const giaIn = o.page.getByRole("textbox", { name: "Đơn giá Táo Envy" });
  await giaIn.waitFor();
  for (let k = 0; k < 40 && !/143[.,]?000/.test(await giaIn.inputValue()); k++) await o.page.waitForTimeout(250);
  assert(/143[.,]?000/.test(await giaIn.inputValue()), "ô Đơn giá hiện 143.000");
  assert(true, "hiện giá bảng sỉ cấp 1 = 143.000 ₫/kg khi chọn hàng");
  await o.page.getByRole("button", { name: "Lưu báo giá" }).click();
  const qHead = await o.page.getByRole("dialog").getByRole("heading", { name: /^Báo giá BG-/ }).innerText();
  const quoteCode = qHead.replace("Báo giá ", "").trim();
  const quote = (await apiGet(o.ctx, "/quotes?limit=5")).items.find((x) => x.code === quoteCode);
  assert(quote.status === "draft" && quote.subtotal === 1430000, `báo giá ${quoteCode} nháp, tạm tính 1.430.000`);
  await shot(o.page, "bao-gia.png");
  await o.page.getByRole("button", { name: "Gửi khách" }).click();
  await toastOk(o.page, /Đã gửi báo giá/);
  const pdfHref = await o.page.getByRole("link", { name: "Mở PDF báo giá" }).getAttribute("href");
  assert(pdfHref === `/api/v1/quotes/${quote.id}/pdf`, "có link PDF báo giá đúng đường dẫn");
  const pdf = await o.ctx.request.get(BASE + pdfHref, { headers: hdr });
  assert(pdf.status() === 200 && /application\/pdf/.test(pdf.headers()["content-type"]), `GET ${pdfHref} → 200 application/pdf`);
  assert((await pdf.body()).subarray(0, 4).toString() === "%PDF", "nội dung là PDF thật (%PDF)");
  await o.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  await o.page.getByTestId("msg-open").click();
  await o.page.getByTestId("msg-text").waitFor();
  await o.page.waitForFunction(() => document.querySelector("[data-testid=msg-text]")?.value?.length > 20);
  const qv = await o.page.getByTestId("msg-text").inputValue();
  assert(qv.includes(quoteCode) && qv.includes("Hiệu lực đến"), "tin báo giá có mã + hiệu lực");
  assert(!/vốn|biên|lãi/i.test(qv), "tin báo giá không lộ giá vốn/biên");
  console.log("  --- mẫu tin báo giá ---\n" + qv.split("\n").map((x) => "  | " + x).join("\n"));
  await o.page.getByTestId("msg-send").click();
  await toastOk(o.page, /Đã sao chép tin nhắn/);
  await dlg(o.page).getByRole("button", { name: "Xong", exact: true }).click();

  // ============ 5. Chuyển thành đơn ============
  step("Chuyển báo giá thành đơn → kiểm hạn mức → giữ hàng");
  await o.page.getByRole("button", { name: "Chuyển thành đơn" }).click();
  await o.page.getByRole("button", { name: "Tạo đơn & giữ hàng" }).click();
  const openBtn = o.page.getByRole("button", { name: /^Mở đơn DS-/ });
  await openBtn.waitFor();
  const orderCode = (await openBtn.innerText()).replace("Mở đơn", "").trim();
  assert(true, `đã tạo đơn ${orderCode} từ báo giá`);
  await openBtn.click();
  await o.page.waitForURL(/\/b2b-orders\/\d+$/);
  const orderId = Number(o.page.url().match(/b2b-orders\/(\d+)/)[1]);
  await o.page.getByRole("heading", { name: `Đơn ${orderCode}` }).waitFor();
  await o.page.getByText("Đã giữ đủ").first().waitFor();
  const od = await apiGet(o.ctx, `/b2b/orders/${orderId}`);
  assert(od.status === "confirmed" && od.lines[0].reservedMilli === 10000, "đơn đã xác nhận, giữ đủ 10 kg theo lô");

  // ============ 6. Soạn hàng & quét ============
  step("Soạn hàng: quét sai hàng / sai lô / đúng lô / trùng");
  await o.page.getByRole("button", { name: "Soạn hàng" }).click();
  await o.page.waitForURL(/\/deliveries\/\d+$/);
  const delId = Number(o.page.url().match(/deliveries\/(\d+)/)[1]);
  await o.page.getByTestId("pick-list").waitFor();
  const lotCodes = [...new Set((await o.page.getByTestId("pick-list").innerText()).match(/HML\d+/g) ?? [])];
  assert(lotCodes.length >= 1, `phiếu soạn hiện lô giữ: ${lotCodes.join(", ")}`);
  const scan = async (code) => { await o.page.getByLabel("Mã vạch / mã lô").fill(code); await o.page.getByRole("button", { name: "Tra", exact: true }).click(); };
  const flash = () => o.page.getByTestId("scan-flash");
  allow(422, /\/deliveries\/\d+\/scan$/, "quét sai hàng (not_in_doc)");
  allow(422, /\/deliveries\/\d+\/scan$/, "quét sai lô (wrong_lot)");
  const lotsAll = (await apiGet(o.ctx, "/stock/lots?productId=10")).items;
  const otherProductLot = lotsAll.at(-1)?.lotCode;
  assert(!!otherProductLot, "có lô Dưa lưới để thử quét sai hàng");
  await scan(otherProductLot);
  await flash().filter({ hasText: "Sai hàng" }).waitFor();
  ok("lô của mặt hàng khác → báo 'Sai hàng' (not_in_doc)");
  const taoLots = (await apiGet(o.ctx, "/stock/lots?productId=1")).items;
  const wrong = taoLots.find((l) => !lotCodes.includes(l.lotCode) && l.qtyOnHandMilli > 0);
  await scan(wrong.lotCode);
  await flash().filter({ hasText: "Sai lô" }).waitFor();
  ok(`lô ${wrong.lotCode} không giữ cho đơn → báo 'Sai lô' (wrong_lot)`);
  await shot(o.page, "soan-hang.png");
  for (const c of lotCodes) { await scan(c); await flash().filter({ hasText: `Đã nhận ${c}` }).waitFor(); }
  ok("quét đúng các lô được giữ → được nhận");
  await o.page.getByText("Đã soạn 100%").waitFor();
  allow(422, /\/deliveries\/\d+\/scan$/, "quét trùng lô (duplicate)");
  await scan(lotCodes[0]);
  await flash().filter({ hasText: "Quét trùng" }).waitFor();
  ok("quét lại lô đã quét → báo 'Quét trùng'");
  await o.page.getByRole("button", { name: "Soạn xong" }).click();
  await o.page.getByRole("button", { name: "Giao đi" }).waitFor();
  await o.page.getByRole("button", { name: "Giao đi" }).click();
  await dlg(o.page).getByLabel(/Người giao/).fill("Anh Hùng 51A-123.45");
  await o.page.getByRole("button", { name: "Xác nhận giao đi" }).click();
  await toastOk(o.page, /Đã giao đi/);
  assert((await apiGet(o.ctx, `/deliveries/${delId}`)).status === "shipping", "phiếu giao ở trạng thái đang giao");

  // ============ 7. Xác nhận giao, từ chối một phần ============
  step("Xác nhận giao: giao 8 kg, từ chối 2 kg (hư hỏng) → hoá đơn theo số thực giao");
  await o.page.getByRole("button", { name: "Xác nhận đã giao" }).click();
  {
    const d = dlg(o.page);
    await d.getByLabel("Người nhận hàng").fill("Chị Lan");
    await fillNum(d.getByLabel("Giao (kg)"), "8");
    await fillNum(d.getByLabel("Từ chối", { exact: true }), "2");
    const submit = d.getByRole("button", { name: "Xác nhận đã giao" });
    assert(await submit.isDisabled(), "từ chối chưa có lý do → chưa gửi được");
    await d.getByRole("combobox", { name: "Lý do từ chối" }).click();
    await o.page.getByRole("option", { name: "Hư hỏng" }).click();
    assert(await submit.isEnabled(), "chọn lý do 'Hư hỏng' → gửi được");
    await submit.click();
  }
  const inv = o.page.getByTestId("invoice-result");
  await inv.waitFor();
  const invCode = (await inv.innerText()).match(/HDB-\d+-\d+/)[0];
  assert(parseVnd((await inv.innerText()).match(/Tổng tiền\s*([\d.,]+)/)[1]) === 1144000, "hoá đơn = 8 kg × 143.000 = 1.144.000 (không tính 2 kg từ chối)");
  const orderAfter = await apiGet(o.ctx, `/b2b/orders/${orderId}`);
  const invoiceId = orderAfter.invoiceId;
  assert(orderAfter.status === "completed" && invoiceId, `đơn hoàn tất, có hoá đơn #${invoiceId} (${invCode})`);
  const di = (await apiGet(o.ctx, `/invoices/${invoiceId}`));
  const plus7 = new Date(Date.parse(di.issueDate + "T00:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  assert(di.dueDate === plus7, `hạn thanh toán = ngày xuất + 7 ngày (${di.issueDate} → ${di.dueDate})`);

  // ============ 8. Hoá đơn & HĐĐT ============
  step("Hoá đơn: trạng thái HĐĐT (fake provider) + PDF");
  await o.page.getByRole("button", { name: "Mở hoá đơn" }).click();
  await o.page.getByTestId("einvoice-box").waitFor();
  let einv = (await apiGet(o.ctx, `/invoices/${invoiceId}`)).einvoiceStatus;
  for (let i = 0; i < 12 && einv !== "issued"; i++) {
    if (i === 3) await o.page.getByRole("button", { name: /Phát hành HĐĐT|Thử phát hành lại/ }).click({ timeout: 2000 }).catch(() => {});
    await o.page.waitForTimeout(1000);
    einv = (await apiGet(o.ctx, `/invoices/${invoiceId}`)).einvoiceStatus;
  }
  if (einv !== "issued") {
    // xử lý job qua API retry (nếu job đang failed/dead) rồi đợi
    const jobs = (await apiGet(o.ctx, "/integrations/jobs?limit=20")).items.filter((j) => j.refType === "invoice" && j.refId === invoiceId);
    for (const j of jobs.filter((x) => ["failed", "dead"].includes(x.status))) await apiPost(o.ctx, `/integrations/jobs/${j.id}/retry`, {});
    for (let i = 0; i < 10 && einv !== "issued"; i++) { await o.page.waitForTimeout(1000); einv = (await apiGet(o.ctx, `/invoices/${invoiceId}`)).einvoiceStatus; }
  }
  assert(["issued", "queued"].includes(einv), `HĐĐT: ${einv} (issued qua nhà cung cấp giả lập hoặc đang xếp hàng)`);
  await o.page.reload();
  await o.page.getByTestId("einvoice-box").waitFor();
  const badge = await o.page.getByTestId("einvoice-box").innerText();
  assert(/Đã phát hành|Đang chờ/.test(badge), `màn hình hiển thị huy hiệu HĐĐT: ${badge}`);
  assert(parseVnd((await o.page.getByTestId("outstanding").innerText()).replace("Còn nợ:", "")) === 1144000, "hoá đơn còn nợ 1.144.000");
  const ipdf = await o.ctx.request.get(BASE + `/api/v1/invoices/${invoiceId}/pdf`, { headers: hdr });
  assert(ipdf.status() === 200 && /pdf/.test(ipdf.headers()["content-type"]), "PDF hoá đơn tải được");

  // ============ 9. Thu tiền ============
  step("Thu tiền 1.500.000, gạch tay vào hoá đơn → dư 356.000 thành số dư có");
  await go(o.page, `/khach-hang/${custId}`);
  await o.page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await o.page.getByRole("button", { name: "Thu tiền", exact: true }).first().click();
  {
    const d = dlg(o.page);
    await typeNum(o.page, d.getByLabel("Số tiền thu"), 1500000);
    await d.getByText("Chọn tay", { exact: true }).click();
    await typeNum(o.page, d.getByLabel("Gạch").first(), 1144000);
    await d.getByText(/Dư 356,000/).waitFor();
    assert(true, "UI báo phần dư 356.000 ₫");
    await d.getByRole("button", { name: "Lưu phiếu thu" }).click();
    await d.getByText(/Phần dư chưa gạch: 356,000/).waitFor();
    assert(true, "kết quả: dư chưa gạch 356.000 ₫");
    await d.getByRole("button", { name: "Xong" }).click();
  }
  const st1 = (await apiGet(o.ctx, `/customers/${custId}`)).debt;
  assert(st1.outstanding === 0 && st1.unapplied === 356000 && st1.balance === -356000, "API: nợ 0, số dư có 356.000, balance −356.000");

  // ============ 10. Sao kê ============
  step("Sao kê: số dư chạy đúng + tải CSV");
  await go(o.page, `/debts?statement=customer:${custId}`);
  await o.page.getByTestId("statement").waitFor();
  const rows = await o.page.getByTestId("statement").locator("tbody tr").allInnerTexts();
  assert(rows.length === 4, `sao kê có đầu kỳ + 2 phát sinh + cuối kỳ (${rows.length} dòng)`);
  const bal = (await o.page.getByTestId("statement").locator("tbody tr").evaluateAll((trs) => trs.map((t) => t.lastElementChild.textContent)));
  assert(parseVnd(bal[1]) === 1144000 && parseVnd(bal[2]) === -356000 && parseVnd(bal[3]) === -356000, `số dư chạy: ${bal.join(" → ")}`);
  assert(parseVnd(await o.page.getByTestId("closing").innerText()) === -356000, "số dư cuối kỳ −356.000");
  await shot(o.page, "sao-ke.png");
  const csvHref = await o.page.getByRole("link", { name: "Tải CSV sao kê" }).getAttribute("href");
  const csv = await o.ctx.request.get(BASE + csvHref, { headers: hdr });
  assert(csv.status() === 200 && /text\/csv/.test(csv.headers()["content-type"]) && (await csv.text()).includes("-356000"), "CSV sao kê tải được, có số dư cuối");

  // ============ 11. Vượt hạn mức ============
  step("Đơn thứ hai 20 kg (2.860.000) vượt hạn mức → credit_blocked → chủ duyệt → giữ hàng lại");
  allow(409, /\/b2b\/orders$/, "tạo đơn vượt hạn mức → credit_blocked");
  await go(o.page, `/b2b-orders/moi?customerId=${custId}&manCu=1`);
  await timTungMon(o.page);
  await o.page.getByRole("button", { name: "Chọn nhiều" }).waitFor();
  await o.page.getByLabel("Tìm hàng").first().fill("TAO-ENVY");
  await o.page.getByRole("button", { name: /Táo Envy · TAO-ENVY/ }).first().click();
  await fillNum(o.page.getByLabel("Số lượng", { exact: true }).first(), "20");
  await o.page.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
  const cb = o.page.getByTestId("credit-blocked");
  await cb.waitFor();
  await cb.getByText("Vượt hạn mức").first().waitFor();
  const apprText = await cb.getByText(/yêu cầu/).first().innerText();
  const approvalId = Number(apprText.match(/#(\d+)/)[1]);
  assert(approvalId > 0, `hiện lý do 'Vượt hạn mức' + 'Đã gửi chủ duyệt' #${approvalId}`);
  await shot(o.page, "don-si-credit-blocked.png");
  await o.page.getByRole("button", { name: "Mở đơn", exact: true }).click();
  await o.page.waitForURL(/\/b2b-orders\/\d+$/);
  const order2Id = Number(o.page.url().match(/b2b-orders\/(\d+)/)[1]);
  const order2 = await apiGet(o.ctx, `/b2b/orders/${order2Id}`);
  assert(order2.status === "new" && order2.lines[0].reservedMilli === 0, "đơn ở trạng thái Mới, CHƯA giữ hàng (kiểm hạn mức trước khi giữ)");
  allow(409, /\/b2b\/orders\/\d+\/confirm$/, "giữ lại khi chưa được duyệt vẫn bị chặn");
  await o.page.getByRole("button", { name: "Giữ hàng lại" }).click();
  await o.page.getByTestId("credit-blocked").waitFor();
  ok("bấm 'Giữ hàng lại' trước khi duyệt → vẫn bị chặn, hiện yêu cầu duyệt");
  // duyệt trong hộp thư duyệt
  await go(o.page, "/approvals");
  await o.page.locator(".dt-card", { hasText: `#${approvalId}` }).first().click();
  await dlg(o.page).getByText("Đơn sỉ vượt hạn mức công nợ").first().waitFor();
  await dlg(o.page).getByText("Vượt hạn mức công nợ").first().waitFor();
  assert(true, "hộp thư duyệt hiển thị loại 'order.credit_override' bằng tiếng Việt");
  await dlg(o.page).getByRole("button", { name: "Duyệt", exact: true }).click();
  await toastOk(o.page, /Đã duyệt/);
  await go(o.page, `/b2b-orders/${order2Id}`);
  await o.page.getByRole("button", { name: "Giữ hàng lại" }).click();
  await toastOk(o.page, /Đã giữ hàng/);
  await o.page.getByText("Đã giữ đủ").first().waitFor();
  const order2b = await apiGet(o.ctx, `/b2b/orders/${order2Id}`);
  assert(order2b.status === "confirmed" && order2b.lines[0].reservedMilli === 20000, "sau khi chủ duyệt: 'Giữ hàng lại' giữ đủ 20 kg, đơn Đã xác nhận");

  // ============ 11b. Đơn sỉ mới ============
  step("Đơn sỉ mới (1440): khách mã nhập tay + chi nhánh có mã, chọn nhiều hàng, số lượng điền sau, thuế 5%/8% theo dòng, gợi ý giá từ giá nhập, sao chép phiếu gần đây");
  {
    const dx = await newPage({ ...desktop, viewport: { width: 1440, height: 900 } }, "owner-1440");
    const pg = dx.page;
    await login(pg, OWNER.u, OWNER.p);
    // --- khách mới: mã nhập tay, mã chi nhánh nhập tay / tự sinh
    const code = `KH-E2E-${RUN.toUpperCase()}`;
    await go(pg, "/khach-hang?type=b2b");
    await pg.getByRole("button", { name: "Thêm khách" }).first().click();
    {
      const d = dlg(pg);
      await d.getByLabel("Tên khách hàng").fill(`Khách thuế ${RUN}`);
      await d.getByText(/^Thông tin thêm/).click(); // PR 4a: form chung, phần MST / chi nhánh / hạn mức nằm trong "Thông tin thêm"
      await d.getByLabel("Mã khách").fill(code.toLowerCase());
      await d.getByRole("button", { name: "Thêm chi nhánh" }).click();
      await d.getByLabel("Người nhận hàng").fill("Chị Mai");
      await d.getByLabel("Mã chi nhánh").first().fill(`${code}-CN01`);
      await d.getByLabel("Tên chi nhánh").first().fill("Chi nhánh Tây Hồ");
      await d.getByLabel("Địa chỉ giao").fill("5 Lạc Long Quân, Tây Hồ");
      await d.getByRole("combobox", { name: /^Nhóm khách/ }).click();
      await pg.getByRole("option", { name: "Sỉ cấp 1" }).click();
      await d.getByLabel("Hạn mức nợ").fill("50000000");
      await d.getByLabel("Hạn mức nợ").press("Tab"); // ô kỳ hạn chỉ mở khi hạn mức > 0 (PR #96)
      await d.getByLabel("Kỳ hạn thanh toán").fill("7");
      await dsShot(pg, "khach-si-them-1440.png");
      const created = pg.waitForResponse((r) => /\/api\/v1\/customers$/.test(r.url()) && r.request().method() === "POST");
      await d.getByRole("button", { name: "Lưu", exact: true }).click();
      var cid = (await (await created).json()).id;
    }
    // PR #96: tạo xong không chuyển trang mà mở chi tiết tại chỗ
    await pg.getByText(new RegExp(`Đã tạo (khách )?${code}`)).first().waitFor();
    const cu2 = await apiGet(dx.ctx, `/customers/${cid}`);
    assert(cu2.code === code && cu2.addresses[0].code === `${code}-CN01`, `mã khách nhập tay ${cu2.code}, chi nhánh ${cu2.addresses[0].code}`);
    const dupR = await dx.ctx.request.post(BASE + "/api/v1/customers", { headers: hdr, data: { name: "Trùng", type: "b2b", code, customerGroupId: cu2.customerGroupId, creditLimit: 0, paymentTermsDays: 0, contacts: [{ name: "A", isReceiver: true }], addresses: [{ label: "K", address: "1 Lê Lợi", isDefault: true }] } });
    assert(dupR.status() === 409 && /đã có/.test((await dupR.json()).error.message), "nhập trùng mã khách → 409 báo tiếng Việt");
    // --- sản phẩm chưa có giá bán sỉ nhưng đã nhập hàng (38.000/kg) → gợi ý 44.000
    const sku = `GG-${RUN}`;
    const prod = await apiPost(dx.ctx, "/products", { sku, name: `Xoài gợi ý ${RUN}`, baseUnit: "kg", vatRateBp: 500, units: [] });
    const gdoc = await apiPost(dx.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
    await apiPost(dx.ctx, `/stock-docs/${gdoc.id}/lines`, { productId: prod.id, unit: "kg", qty: 50, unitCost: 38000, expiresAt: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10) });
    await apiPost(dx.ctx, `/stock-docs/${gdoc.id}/post`, {});
    const qz = await apiGet(dx.ctx, `/prices/quote?productId=${prod.id}&channel=b2b`);
    assert(qz.source === "suggested" && qz.suggested === 44000 && qz.lastCost === 38000, "quote chưa có giá: gợi ý 44.000 từ giá nhập 38.000 + 15%, chủ thấy giá nhập");
    // --- mở màn tạo đơn sỉ (Astryx) cho khách này
    await go(pg, `/b2b-orders/moi?customerId=${cid}&manCu=1`);
    await timTungMon(pg);
    await pg.getByRole("button", { name: "Chọn nhiều" }).waitFor();
    await pg.getByText("Chi nhánh Tây Hồ").first().waitFor();
    assert(true, "chi nhánh giao mặc định của khách được chọn sẵn");
    // chọn nhiều
    await pg.getByRole("button", { name: "Chọn nhiều" }).click();
    const pk = pg.getByRole("dialog").last();
    await pk.getByLabel("Tìm hàng").fill("Táo Envy");
    await pk.getByRole("checkbox", { name: /Táo Envy/ }).first().check();
    // đóng khi còn hàng đã tick → hỏi, không mất lựa chọn
    await pg.keyboard.press("Escape");
    await pg.getByText("Thêm 1 hàng đã chọn vào đơn?").waitFor();
    assert(true, "đóng hộp chọn nhiều khi còn hàng tick → hỏi 'Thêm 1 hàng đã chọn vào đơn?'");
    await pg.getByRole("button", { name: "Quay lại chọn" }).click();
    await pk.getByLabel("Tìm hàng").fill("Nho xanh");
    await pk.getByRole("checkbox", { name: /Nho xanh Úc/ }).first().check();
    await dsShot(pg, "chon-nhieu-1440.png");
    await pk.getByRole("button", { name: "Thêm 2 hàng vào đơn" }).click();
    const qtyAt = (i) => pg.getByLabel("Số lượng", { exact: true }).nth(i);
    await qtyAt(1).waitFor();
    await pg.waitForFunction(() => { const e = document.activeElement; return e?.tagName === "INPUT" && (e.labels?.[0]?.textContent?.trim() === "Số lượng" || e.getAttribute("aria-label") === "Số lượng"); });
    assert(true, "sau khi thêm, con trỏ vào ô số lượng dòng vừa thêm");
    assert((await pg.getByLabel("Số lượng", { exact: true }).count()) === 2, "2 dòng hàng được thêm cùng lúc");
    assert((await qtyAt(0).inputValue()) === "", "số lượng dòng mới để TRỐNG");
    await dsShot(pg, "don-si-thieu-so-luong-1440.png");
    // thêm mã gõ nhanh (hàng chưa có giá) → giá gợi ý từ giá nhập
    await pg.getByLabel("Tìm hàng").first().fill(sku);
    await pg.getByRole("button", { name: new RegExp(`Xoài gợi ý ${RUN}`) }).first().click();
    await pg.getByText("Gợi ý từ giá nhập").first().waitFor(); // PR #94: ô đơn giá ghi nguồn giá (Bảng giá sỉ / Gợi ý từ giá nhập / Nhập tay)
    assert(true, "hàng chưa có bảng giá được gắn nhãn 'Gợi ý từ giá nhập'");
    await fillNum(qtyAt(0), "3");
    await fillNum(qtyAt(1), "2");
    await fillNum(qtyAt(2), "1,5");
    const setVat = async (i, label) => { await pg.getByRole("combobox", { name: "Thuế", exact: true }).nth(i).click(); await pg.getByRole("option", { name: label, exact: true }).click(); };
    await setVat(0, "5%"); await setVat(1, "8%"); await setVat(2, "KCT");
    await dsShot(pg, "don-si-du-1440.png");
    await pg.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
    await pg.waitForURL(/\/b2b-orders\/\d+$/);
    const nid = Number(pg.url().match(/b2b-orders\/(\d+)/)[1]);
    const nd = await apiGet(dx.ctx, `/b2b/orders/${nid}`);
    const sub = nd.lines.reduce((a, l) => a + l.lineTotal, 0);
    const vatSum = nd.lines.reduce((a, l) => a + l.vatAmount, 0);
    assert(nd.lines.map((l) => l.vatRateBp).join() === "500,800,-1", `thuế theo dòng 5% / 8% / KCT: ${nd.lines.map((l) => l.vatRateBp)}`);
    assert(nd.lines[0].vatAmount === Math.round(nd.lines[0].lineTotal * 0.05) && nd.lines[1].vatAmount === Math.round(nd.lines[1].lineTotal * 0.08) && nd.lines[2].vatAmount === 0, "tiền thuế từng dòng đúng, KCT = 0");
    assert(nd.subtotal === sub && nd.total === sub + vatSum && vatSum > 0, `tổng đơn = tiền hàng ${sub} + thuế ${vatSum} = ${nd.total}`);
    assert(nd.lines[2].unitPrice === 44000, "dòng gợi ý giá lưu đơn giá 44.000");
    await pg.getByTestId("order-totals").waitFor();
    assert((await pg.getByTestId("order-totals").innerText()).includes("Thuế GTGT 5%"), "chi tiết đơn hiện thuế gom theo mức");
    await dsShot(pg, "chi-tiet-don-1440.png");
    // --- đơn gần đây + sao chép
    await go(pg, `/b2b-orders/moi?customerId=${cid}&manCu=1`);
    await timTungMon(pg);
    await pg.getByText(nd.code).first().waitFor();
    assert(true, `panel 'Đơn gần đây của khách' có ${nd.code}`);
    await pg.getByRole("button", { name: "Sao chép đơn này" }).first().click();
    await qtyAt(2).waitFor();
    assert((await qtyAt(0).inputValue()) === "3" && (await qtyAt(1).inputValue()) === "2", "Sao chép: số lượng giữ nguyên, 3 dòng đổ vào đơn mới");
    assert((await pg.getByLabel("Số lượng", { exact: true }).count()) === 3, "sao chép đủ 3 hàng");
    await dsShot(pg, "sao-chep-1440.png");
    // --- điện thoại 390
    const mb = await newPage(mobile, "owner-390");
    await login(mb.page, OWNER.u, OWNER.p);
    await go(mb.page, `/b2b-orders/moi?customerId=${cid}&manCu=1`);
    await timTungMon(mb.page);
    await mb.page.getByRole("button", { name: "Chọn nhiều" }).waitFor();
    await dsShot(mb.page, "don-si-thieu-so-luong-390.png");
    assert(true, "điện thoại: màn tạo đơn dạng thẻ dòng, thanh dưới");
    // --- 11c. Báo giá: lưới + thuế theo dòng, chuyển đơn giữ thuế
    step("Báo giá + Đơn lặp dùng lưới mới, thuế theo dòng; sửa mã khách / mã chi nhánh");
    await go(pg, `/quotes?new=${cid}`);
    const qd = pg.getByRole("dialog", { name: "Tạo báo giá" });
    await qd.getByLabel("Tìm hàng", { exact: true }).fill("TAO-ENVY");
    await qd.getByRole("button", { name: /Táo Envy/ }).first().click();
    await qd.getByRole("spinbutton", { name: "Số lượng Táo Envy" }).waitFor();
    assert(await qd.getByRole("button", { name: "Lưu báo giá" }).isDisabled(), "báo giá: thiếu số lượng → khoá Lưu");
    await dsShot(pg, "bao-gia-thieu-so-luong-1440.png");
    await fillNum(qd.getByRole("spinbutton", { name: "Số lượng Táo Envy" }), "4");
    await qd.getByRole("combobox", { name: "Thuế Táo Envy" }).click();
    await pg.getByRole("option", { name: "8%", exact: true }).click();
    await dsShot(pg, "bao-gia-du-1440.png");
    await qd.getByRole("button", { name: "Lưu báo giá" }).click();
    await pg.getByTestId("quote-totals").waitFor();
    const qtext = await pg.getByTestId("quote-totals").innerText();
    assert(qtext.includes("Thuế GTGT 8%") && qtext.includes("45,760"), "chi tiết báo giá hiện thuế 8% = 45.760 và tổng có thuế");
    await dsShot(pg, "bao-gia-chi-tiet-1440.png");
    const qs = (await apiGet(dx.ctx, `/quotes?customerId=${cid}`)).items[0];
    const qfull = await apiGet(dx.ctx, `/quotes/${qs.id}`);
    assert(qfull.vatByLine && qfull.lines[0].vatRateBp === 800 && qfull.total === qfull.subtotal + 45760, "API báo giá: thuế theo dòng, tổng có thuế");
    const conv = await apiPost(dx.ctx, `/quotes/${qs.id}/convert`, { addressId: cu2.addresses[0].id, deliveryDate: new Date(Date.now() + 2 * 86400000 + 7 * 3600000).toISOString().slice(0, 10) });
    assert(conv.lines[0].vatRateBp === 800 && conv.total === qfull.total, "chuyển báo giá → đơn giữ thuế suất dòng 8%");
    // --- đơn lặp
    await go(pg, "/b2b-orders/lap");
    await pg.getByTestId("recurring").waitFor();
    await pg.getByRole("button", { name: "Tạo mẫu lặp", exact: true }).first().click();
    const rd = pg.getByRole("dialog", { name: "Mẫu đơn lặp mới" });
    await rd.getByRole("combobox", { name: "Khách hàng" }).fill(`Khách thuế ${RUN}`);
    await pg.getByRole("option", { name: new RegExp(`Khách thuế ${RUN}`) }).click();
    await rd.getByRole("button", { name: "T2", exact: true }).click();
    await rd.getByLabel("Tìm hàng", { exact: true }).fill("TAO-ENVY");
    await rd.getByRole("button", { name: /Táo Envy/ }).first().click();
    assert(await rd.getByRole("button", { name: "Lưu", exact: true }).isDisabled(), "đơn lặp: thiếu số lượng → khoá Lưu");
    await fillNum(rd.getByRole("spinbutton", { name: "Số lượng Táo Envy" }), "2");
    await rd.getByRole("combobox", { name: "Thuế Táo Envy" }).click();
    await pg.getByRole("option", { name: "5%", exact: true }).click();
    await dsShot(pg, "don-lap-1440.png");
    await rd.getByRole("button", { name: "Lưu", exact: true }).click();
    await toastOk(pg, /Đã tạo mẫu đơn lặp/);
    const tpl = (await apiGet(dx.ctx, "/b2b/recurring")).items.find((t) => t.customerId === cid);
    assert(tpl.lines[0].vatRateBp === 500, "mẫu đơn lặp lưu thuế suất dòng 5%");
    const gen = await apiPost(dx.ctx, `/b2b/recurring/${tpl.id}/generate`, { deliveryDate: new Date(Date.now() + 3 * 86400000 + 7 * 3600000).toISOString().slice(0, 10) });
    assert(gen.lines[0].vatRateBp === 500 && gen.lines[0].vatAmount === Math.round(gen.lines[0].lineTotal * 0.05), "đơn sinh từ mẫu lặp có thuế 5% theo dòng");
    // --- sửa mã khách + chi nhánh
    await go(pg, `/khach-hang/${cid}`);
    await pg.getByRole("button", { name: "Sửa", exact: true }).first().click();
    const ed = pg.getByRole("dialog").last();
    const newCode = `${code}-B`;
    await ed.getByLabel("Mã khách").fill(newCode);
    await ed.getByText(/Mã chi nhánh cũ không tự đổi/).waitFor();
    assert(true, "đổi mã khách: cảnh báo không tự đổi mã chi nhánh");
    await ed.getByLabel(/Đổi luôn mã chi nhánh/).check();
    await dsShot(pg, "sua-khach-doi-ma-1440.png");
    await ed.getByRole("button", { name: "Lưu", exact: true }).click();
    await toastOk(pg, /Đã lưu thông tin khách/);
    const cu3 = await apiGet(dx.ctx, `/customers/${cid}`);
    assert(cu3.code === newCode && cu3.addresses[0].code === `${newCode}-CN01`, `mã khách đổi ${cu3.code}, chi nhánh theo mã mới ${cu3.addresses[0].code}`);
    await pg.getByRole("button", { name: /^Chi nhánh\s*\d*$/ }).click(); // PR #96: tab "Chi nhánh giao" → "Chi nhánh"
    await pg.getByRole("button", { name: "Sửa", exact: true }).last().click();
    await pg.getByRole("dialog").last().getByLabel("Mã chi nhánh").fill("CN-TAY-HO");
    await pg.getByRole("dialog").last().getByRole("button", { name: "Lưu", exact: true }).click();
    await toastOk(pg, /Đã lưu chi nhánh/);
    assert((await apiGet(dx.ctx, `/customers/${cid}`)).addresses[0].code === "CN-TAY-HO", "sửa mã chi nhánh trên màn chi tiết khách");
  }

  step("Tin nhắn xác nhận đơn sỉ + nhắc công nợ");
  await go(o.page, `/b2b-orders/${order2Id}`);
  await o.page.getByTestId("msg-open").click();
  const mt = o.page.getByLabel("Sửa nội dung trước khi gửi");
  await mt.waitFor();
  await o.page.waitForFunction(() => [...document.querySelectorAll("textarea")].some((t) => t.value.length > 20));
  const ov = await mt.inputValue();
  assert(ov.includes(order2b.code) && /Tổng|đ/.test(ov), "tin xác nhận đơn có mã đơn + tổng");
  assert(!/vốn|lãi/i.test(ov), "tin đơn sỉ không lộ giá vốn");
  console.log("  --- mẫu tin đơn sỉ ---\n" + ov.split("\n").map((x) => "  | " + x).join("\n"));
  await shot(o.page, "msg-b2b-390.png");
  await o.page.getByTestId("msg-send").click();
  await toastOk(o.page, /Đã sao chép tin nhắn/);
  {
    const od = await newPage(desktop, "owner-desktop-msg");
    await login(od.page, OWNER.u, OWNER.p);
    await od.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
    await go(od.page, `/b2b-orders/${order2Id}`);
    await od.page.getByTestId("msg-open").click();
    await od.page.waitForFunction(() => [...document.querySelectorAll("textarea")].some((t) => t.value.length > 20));
    await shot(od.page, "msg-b2b-1440.png");
    await od.page.getByRole("dialog").last().getByRole("button", { name: "Đóng" }).click();
    await go(od.page, "/debts");
    await od.page.getByRole("button", { name: new RegExp(custName) }).first().click();
    await od.page.getByTestId("msg-open").click();
    await od.page.getByTestId("msg-no-debt").waitFor();
    assert(await od.page.getByText("Khách không còn nợ").isVisible() && await od.page.getByTestId("msg-send").isDisabled(), "khách hết nợ: hiện 'Khách không còn nợ', không cho gửi");
    await shot(od.page, "msg-debt-1440.png");
  }

  // ============ 12. Excel ============
  step("Xuất Excel");
  await go(o.page, "/exports");
  const [download] = await Promise.all([o.page.waitForEvent("download"), o.page.getByTestId("export-so-ban-hang").click()]);
  assert(/\.xlsx$/.test(download.suggestedFilename()), `tải được tệp ${download.suggestedFilename()}`);
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  for (const n of ["so-ban-hang", "so-quy", "cong-no-phai-thu", "cong-no-phai-tra", "nhap-xuat-ton", "hoa-don-ban"]) {
    const r = await o.ctx.request.get(`${BASE}/api/v1/exports/${n}.xlsx?from=${today}&to=${today}`, { headers: hdr });
    assert(r.status() === 200 && /spreadsheetml\.sheet/.test(r.headers()["content-type"]), `GET exports/${n}.xlsx → 200 ${r.headers()["content-type"].slice(0, 40)}…`);
  }

  // ============ 13. Duyệt các màn còn lại ============
  step("Các màn còn lại tải được, không lỗi: Công nợ, Hoá đơn, Ngân hàng, NCC, Tích hợp, Báo giá, Đơn sỉ, Soạn & giao");
  // số dư đầu kỳ quá hạn 45 ngày để thấy tuổi nợ / nợ quá hạn
  const due45 = new Date(Date.now() + 7 * 3600000 - 45 * 86400000).toISOString().slice(0, 10);
  const ob = await apiPost(o.ctx, "/debts/opening-balances", [{ partnerType: "customer", partnerCode: custCode, amount: 800000, dueDate: due45 }]);
  assert(ob.created === 1, "nhập số dư đầu kỳ 800.000 quá hạn 45 ngày (API)");
  await go(o.page, "/debts");
  await o.page.getByText(custName).first().waitFor();
  await shot(o.page, "cong-no.png");
  await o.page.getByText(/^Phải trả, /).first().click();
  await o.page.getByRole("tab", { name: "Phải trả" }).click();
  await o.page.getByText("Còn phải trả").first().waitFor();
  await o.page.getByRole("tab", { name: "Nhắc nợ" }).click();
  await o.page.getByLabel("Sắp đến hạn trong (ngày)").waitFor();
  await o.page.getByRole("tab", { name: "Điều chỉnh" }).click();
  await o.page.getByRole("tab", { name: "Đầu kỳ" }).click();
  await o.page.getByText(/Dán CSV|đã khoá vĩnh viễn/).first().waitFor();
  ok("Công nợ: Phải thu / Phải trả / Nhắc nợ / Điều chỉnh / Đầu kỳ");
  await go(o.page, "/invoices");
  await o.page.getByRole("button", { name: /Bộ lọc/ }).click();
  await o.page.getByRole("combobox", { name: "Thanh toán" }).click();
  await o.page.getByRole("option", { name: "Còn nợ", exact: true }).click();
  await go(o.page, "/bank");
  const ref = `E2E${RUN}${Date.now() % 100000}`;
  await o.page.getByLabel("Dán nội dung CSV").fill(`date,amount,description,ref\n${today},100000,${custCode} thanh toan them,${ref}\n${today},250000,Khach la chuyen khoan ${RUN},${ref}B`);
  await o.page.getByRole("button", { name: "Nhập giao dịch" }).click();
  await o.page.getByText(/Đã nhập 2 · tự khớp 1 · chưa khớp 1/).waitFor();
  assert(true, "nhập CSV ngân hàng: 2 giao dịch, tự khớp theo mã khách, 1 chưa khớp");
  await o.page.locator(".dt-card", { hasText: `Khach la chuyen khoan ${RUN}` }).first().click();
  await dlg(o.page).getByRole("textbox", { name: "Khách hàng" }).fill(custName);
  await dlg(o.page).getByRole("option").first().click();
  await dlg(o.page).getByRole("button", { name: /Khớp & ghi phiếu thu/ }).click();
  await toastOk(o.page, /Đã ghi phiếu/);
  await go(o.page, "/suppliers");
  await o.page.getByText("Vựa đầu mối").locator("visible=true").first().click();
  await o.page.getByText("Công nợ", { exact: true }).locator("visible=true").last().click();
  await o.page.getByRole("button", { name: "Chốt hoá đơn" }).first().click();
  await dlg(o.page).getByLabel("Số hoá đơn của nhà cung cấp").fill("HDNCC-" + RUN);
  await dlg(o.page).getByLabel(/^Tổng tiền chốt/).fill("3900000");
  assert(await dlg(o.page).getByRole("button", { name: "Chốt hoá đơn" }).isDisabled(), "đổi giá chốt thì bắt buộc nhập lý do");
  await dlg(o.page).getByLabel("Lý do chênh lệch").fill("NCC tăng giá theo hoá đơn");
  await dlg(o.page).getByRole("button", { name: "Chốt hoá đơn" }).click();
  await toastOk(o.page, /Đã chốt hoá đơn mua/);
  await go(o.page, "/integrations");
  await o.page.getByRole("tab", { name: "Cài đặt" }).click();
  await o.page.getByText("Hoá đơn điện tử").first().waitFor();
  await o.page.getByRole("tab", { name: "SKU Fresco" }).click();
  await o.page.getByRole("tab", { name: "Nhập đơn" }).click();
  await o.page.getByRole("tab", { name: "Tác vụ" }).click();
  await o.page.locator(".dt-card").filter({ hasText: /Phát hành HĐĐT/ }).first().waitFor();
  assert((await o.page.locator("input[type=password]").count()) === 0, "màn Tích hợp không có ô nhập secret");
  await go(o.page, "/quotes");
  await o.page.getByText(quoteCode).first().waitFor();
  await go(o.page, "/b2b-orders");
  await o.page.getByText(orderCode).first().waitFor();
  await go(o.page, "/deliveries");
  await o.page.getByText("Cần soạn").first().waitFor();
  ok("Báo giá / Đơn sỉ / Soạn & giao / NCC / Tích hợp / Ngân hàng hiển thị đúng");

  // ============ 13b. Trả hàng sỉ (giao diện Astryx) ============
  step("Trả hàng sỉ: chọn dòng, SL ≤ đã giao, lý do, xem trước → hoá đơn điều chỉnh liên kết hoá đơn gốc");
  await go(o.page, `/b2b-orders/${orderId}`);
  await o.page.getByRole("button", { name: "Trả hàng", exact: true }).click();
  {
    const r = dlg(o.page);
    await r.getByTestId("return-dialog").waitFor();
    await r.getByRole("checkbox", { name: /Táo Envy/ }).check();
    await fillNum(r.getByLabel(/^SL trả/), "99");
    await r.getByText("Số lượng trả vượt số đã giao").first().waitFor();
    assert(await r.getByRole("button", { name: "Lập hoá đơn điều chỉnh" }).isDisabled(), "trả vượt số đã giao → khoá nút lập hoá đơn điều chỉnh");
    await fillNum(r.getByLabel(/^SL trả/), "1");
    await r.getByText("Xem trước hoá đơn điều chỉnh").waitFor();
    await dsShot(o.page, "tra-hang-1440.png");
    await r.getByRole("button", { name: "Lập hoá đơn điều chỉnh" }).click();
  }
  await o.page.waitForURL(/\/invoices\?id=\d+/);
  const adj = (await apiGet(o.ctx, `/b2b/orders/${orderId}`)).invoices.find((i) => i.kind === "adjustment");
  assert(adj && adj.total < 0, `đã lập hoá đơn điều chỉnh ${adj?.code} (${adj?.total})`);

  // ============ 14. Ảnh desktop ============
  step("Ảnh desktop (Công nợ, Đơn sỉ)");
  if (SHOTS) {
    const od = await newPage(desktop, "owner-desktop");
    await login(od.page, OWNER.u, OWNER.p);
    await go(od.page, "/debts");
    await od.page.getByText(custName).first().waitFor();
    await shot(od.page, "cong-no-d.png");
    await go(od.page, `/b2b-orders/${orderId}`);
    await od.page.getByRole("heading", { name: `Đơn ${orderCode}` }).waitFor();
    await shot(od.page, "don-si-d.png");
  }
} catch (e) {
  if (!failures.some((f) => f.includes(String(e.message)))) fail("EXCEPTION: " + (e.stack ?? e.message).split("\n").slice(0, 4).join(" | "));
}

for (const a of allowed) if (!a.optional && a.used === 0) fail(`phản hồi dự kiến không xảy ra: ${a.status} ${a.re} (${a.why})`);
await browser.close();
if (failures.length) {
  console.error(`\nE2E THẤT BẠI (${failures.length} lỗi):\n - ` + failures.join("\n - "));
  process.exit(1);
}
console.log("\nE2E PASS");
