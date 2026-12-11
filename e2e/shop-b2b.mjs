// E2E cổng khách sỉ trên website: tạo khách sỉ (ERP) → đăng ký tài khoản shop → yêu cầu liên kết → chủ duyệt/liên kết (ERP)
// → shop hiện giá sỉ → đặt nhanh → đơn xuất hiện ở ERP /b2b/orders → đơn lớn vẫn đặt được (bỏ hạn mức công nợ 11/12/2026).
// Chạy (DB mới): xem docs/SECOPS.md mục e2e; ERP :8794 và shop :8795 đều phục vụ bản BUILD (npm run build && npm run build:shop).
//   SHOP=http://localhost:8795 ERP=http://localhost:8794 node e2e/shop-b2b.mjs
// Biến môi trường: SHOP, ERP, OWNER_USER / OWNER_PASS.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOP = process.env.SHOP ?? "http://localhost:8795";
const ERP = process.env.ERP ?? "http://localhost:8794";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };

const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }
const digits = (s) => parseInt(String(s).replace(/[^\d]/g, ""), 10);

// 4xx/5xx được CHỦ ĐÍCH mong đợi (mỗi lần khai báo cho phép đúng một phản hồi)
const allowed = [];
const allow = (status, re, why) => allowed.push({ status, re, why, used: 0 });
function watch(page, who) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource/.test(t)) return; // đã kiểm ở bộ nghe response
    fail(`[${who}] console.error: ${t}`);
  });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() < 400 || !u.pathname.startsWith("/api/")) return;
    const hit = allowed.find((a) => a.status === r.status() && a.re.test(u.pathname) && a.used === 0);
    if (hit) { hit.used++; return; }
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}

let erpToken = "";
async function erp(method, path, body) {
  const r = await fetch(ERP + "/api/v1" + path, {
    method,
    headers: { Authorization: "Bearer " + erpToken, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`ERP ${method} ${path} → ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

const browser = await chromium.launch();
let exitCode = 0;
let page;
try {
  step("Dựng dữ liệu qua ERP: tồn kho, giá sỉ, khách sỉ (địa chỉ + người nhận)");
  const lr = await fetch(ERP + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "hm-erp" }, body: JSON.stringify({ username: OWNER.u, password: OWNER.p }) });
  if (!lr.ok) throw new Error("Không đăng nhập được ERP: " + lr.status);
  erpToken = (await lr.json()).token;

  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await erp("POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const pid of [6, 1]) await erp("POST", `/stock-docs/${doc.id}/lines`, { productId: pid, unit: "kg", qty: 80, unitCost: 40000, expiresAt: exp });
  await erp("POST", `/stock-docs/${doc.id}/post`, {});
  const SI_PRICE = { 6: 91000 + (Date.now() % 7) * 1000, 1: 120000 }; // giá sỉ cấp 1 (bảng giá 3), khác hẳn giá online
  await erp("POST", "/prices/bulk", { priceListId: 3, items: Object.entries(SI_PRICE).map(([productId, unitPrice]) => ({ productId: Number(productId), unitPrice })), note: "e2e shop-b2b giá sỉ" });
  ok(`nhập kho + đặt giá sỉ cam=${SI_PRICE[6]} táo=${SI_PRICE[1]}`);

  const cust = await erp("POST", "/customers", {
    name: `Quán Cà Phê E2E ${RUN}`, type: "b2b", taxCode: "03" + String(Date.now()).slice(-8), phone: "0281234567",
    customerGroupId: 3, paymentTermsDays: 7,
    contacts: [{ name: "Chị Lan (người nhận)", phone: "0908111222", isReceiver: true }],
    addresses: [{ label: "Quán chính", address: "15 Nguyễn Huệ, Quận 1, TP.HCM", isDefault: true }],
  });
  const custId = cust.id;
  assert(custId > 0, `đã tạo khách sỉ #${custId}`);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  watch(page, "khách-sỉ");

  step("Đăng ký tài khoản shop → đăng nhập");
  const email = `b2b.e2e.${RUN}@example.com`;
  const PW = "MatKhau-Si-2026";
  await page.goto(SHOP + "/dang-ky");
  await page.getByLabel("Họ và tên").fill("Nguyễn Thị Lan");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Số điện thoại").fill("0908" + String(Math.floor(100000 + Math.random() * 899999)));
  await page.getByLabel("Mật khẩu", { exact: true }).fill(PW);
  await page.getByRole("button", { name: "Đăng ký" }).click();
  await page.getByText("Kiểm tra email của bạn").waitFor();
  await page.getByRole("link", { name: "Đăng nhập" }).first().click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(PW);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.getByRole("heading", { name: /Xin chào, Nguyễn Thị Lan/ }).waitFor();
  ok("đã đăng nhập tài khoản bán lẻ");

  step("Gửi yêu cầu liên kết khách sỉ (trang /si)");
  await page.goto(SHOP + "/si");
  await page.getByRole("heading", { name: "Đăng ký tài khoản mua sỉ" }).waitFor();
  await page.getByLabel("Tên công ty / cửa hàng").fill(`Quán Cà Phê E2E ${RUN}`);
  await page.getByLabel("Mã số thuế").fill("0312345678");
  await page.getByRole("button", { name: "Gửi yêu cầu" }).click();
  await page.getByText("đang chờ cửa hàng duyệt").waitFor();
  ok("yêu cầu ở trạng thái chờ duyệt");

  step("Chủ cửa hàng liên kết tài khoản với khách sỉ trong ERP (/shop-accounts/:id/b2b-link)");
  const acc = (await erp("GET", `/shop-accounts?q=${encodeURIComponent(email)}`)).items.find((a) => a.email === email);
  assert(acc && acc.b2bStatus === "pending", "ERP thấy yêu cầu liên kết đang chờ");
  const lk = await erp("POST", `/shop-accounts/${acc.id}/b2b-link`, { customerId: custId });
  assert(lk.kind === "b2b" && lk.b2bStatus === "approved", "liên kết thành công (kind=b2b, approved)");

  step("Shop hiện bảng đặt nhanh với giá sỉ + công nợ");
  await page.goto(SHOP + "/si");
  await page.getByRole("table").waitFor();
  const row = (name) => page.getByRole("row").filter({ hasText: name }).first();
  const priceCell = (name) => row(name).getByRole("cell").filter({ hasText: /\/ (kg|trai|bo|goi)/ }).first();
  const camPrice = digits((await priceCell("Cam Mỹ").innerText()).match(/[\d.]+/)[0]); // số đầu tiên (giá), sau đó có thể là "+ GTGT x%"
  assert(camPrice === SI_PRICE[6], `giá sỉ hiển thị ${camPrice} = bảng giá sỉ ${SI_PRICE[6]}`);
  const online = (await (await fetch(SHOP + "/api/products/cam-my")).json()).price;
  assert(online !== camPrice, `giá sỉ (${camPrice}) khác giá online (${online})`);
  const cred = await page.locator("[data-testid=credit]").innerText();
  assert(/Dư nợ hiện tại/.test(cred) && !/[Hh]ạn mức/.test(cred), "thẻ công nợ: dư nợ, không còn hạn mức");

  step("Đặt nhanh 2 kg cam → đơn sỉ tạo thành công");
  // Thuế GTGT theo dòng (sau PR #32): khách phải thấy Tổng tiền hàng + Thuế + Tổng thanh toán TRƯỚC khi đặt, khớp số máy chủ ghi nợ
  const vatBp = Number((await priceCell("Cam Mỹ").innerText()).match(/GTGT\s*([\d.,]+)%/)?.[1].replace(",", ".") ?? 0) * 100;
  const sub = 2 * SI_PRICE[6];
  const vat = vatBp > 0 ? Math.round((sub * vatBp) / 10000) : 0;
  const expTotal = sub + vat;
  await page.getByLabel(/^Số lượng Cam Mỹ/).fill("2");
  const totalsTxt = await page.locator("[data-testid=b2b-totals]").innerText();
  assert(digits(await page.locator("[data-testid=b2b-subtotal]").innerText()) === sub, `màn đặt: Tổng tiền hàng = ${sub}`);
  assert(digits(await page.locator("[data-testid=b2b-total]").innerText()) === expTotal, `màn đặt: Tổng thanh toán = ${expTotal} (tiền hàng ${sub} + thuế ${vat}, thuế suất ${vatBp / 100}%)`);
  assert(vatBp === 0 || /Thuế GTGT/.test(totalsTxt), "màn đặt hiện dòng Thuế GTGT theo mức");
  await page.getByRole("button", { name: "Đặt hàng sỉ" }).click();
  const okBox = page.getByRole("status").filter({ hasText: /Đã tạo đơn/ }).first();
  await okBox.waitFor();
  const code = (await okBox.innerText()).match(/[A-Z]{2,4}-\d{8}-\d{4}/)?.[0];
  assert(!!code, `đơn sỉ ${code}`);

  step("Đơn xuất hiện ở ERP /b2b/orders");
  const list = (await erp("GET", `/b2b/orders?customerId=${custId}`)).items;
  const mine = list.find((o) => o.code === code);
  assert(mine, `ERP có đơn ${code} của khách #${custId}`);
  assert(mine.total === expTotal, `tổng đơn ERP ${mine.total} = tiền hàng ${sub} + thuế ${vat}`);
  assert(okBox && digits((await okBox.innerText()).match(/tổng thanh toán\s*([\d.]+)/i)?.[1] ?? "") === expTotal, "thông báo đặt thành công nêu đúng tổng thanh toán có thuế");
  await page.goto(SHOP + `/tai-khoan/don-hang/${encodeURIComponent(code)}`);
  const grand = page.getByText(/^Tổng (cộng|tạm tính|thanh toán)$/).locator("xpath=following-sibling::*[1]");
  await grand.waitFor();
  const tt = await page.locator("body").innerText();
  assert(digits(await grand.innerText()) === expTotal, "lịch sử đơn: Tổng thanh toán khớp số ERP ghi nợ");
  assert(vat === 0 || /Tổng tiền hàng/.test(tt) && /Thuế GTGT/.test(tt), "lịch sử đơn hiện Tổng tiền hàng + Thuế GTGT");
  await page.goto(SHOP + "/si");
  await page.getByRole("table").waitFor();

  step("Đơn lớn (30 kg táo ≈ 3.600.000) vẫn đặt được, không còn chặn công nợ");
  await page.getByLabel(/^Số lượng Táo Envy/).fill("30");
  const big = page.waitForResponse((r) => /\/api\/b2b\/orders$/.test(r.url()) && r.request().method() === "POST");
  await page.getByRole("button", { name: "Đặt hàng sỉ" }).click();
  assert((await big).status() === 201, "đặt đơn lớn → 201 (không còn 409 credit_blocked)");
  await page.getByRole("status").filter({ hasText: /Đã tạo đơn/ }).first().waitFor();
  assert(!(await page.getByText(/bị chặn do công nợ/).count()), "không có thông báo chặn do công nợ");
  const others = (await erp("GET", `/b2b/orders?customerId=${custId}`)).items.filter((o) => o.id !== mine.id && o.status !== "cancelled");
  assert(others.length === 1 && others[0].status === "confirmed", "đơn lớn đã xác nhận, giữ hàng ngay");

  if (process.env.SHOT_DIR) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(process.env.SHOT_DIR, { recursive: true });
    const state = await ctx.storageState();
    for (const [tag, vp, mob] of [["pc", { width: 1440, height: 900 }, false], ["mobile", { width: 390, height: 844 }, true]]) {
      const c2 = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mob, hasTouch: mob, storageState: state, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
      const p2 = await c2.newPage();
      await p2.goto(SHOP + "/si");
      await p2.getByRole("table").waitFor();
      await p2.getByLabel(/^Số lượng Cam Mỹ/).fill("2");
      await p2.getByLabel(/^Số lượng Táo Envy/).fill("1");
      await p2.locator("[data-testid=b2b-totals]").scrollIntoViewIfNeeded();
      await p2.waitForTimeout(400);
      await p2.screenshot({ path: `${process.env.SHOT_DIR}/si-${tag}.png` });
      await p2.goto(SHOP + `/tai-khoan/don-hang/${encodeURIComponent(code)}`);
      await p2.getByText("Giao hàng", { exact: true }).first().waitFor();
      await p2.waitForTimeout(400);
      await p2.screenshot({ path: `${process.env.SHOT_DIR}/si-don-${tag}.png` });
      await c2.close();
    }
  }
  await page.close();
} catch (e) {
  exitCode = 1;
  console.error("\nLỖI:", e.message);
  if (page) await page.screenshot({ path: "/tmp/shop-b2b-fail.png" }).catch(() => {});
} finally {
  await browser.close();
}
const unused = allowed.filter((a) => a.used === 0);
for (const a of unused) fail(`phản hồi mong đợi không xuất hiện: ${a.status} ${a.re} (${a.why})`);
if (failures.length || exitCode) {
  console.error(`\n✗ ${failures.length} lỗi:\n  - ` + failures.join("\n  - "));
  process.exit(1);
}
console.log("\n✓ E2E shop B2B đạt");
