// E2E khách sỉ: đơn sỉ có dòng Dịch vụ, nút "Tạo đơn" ở chi tiết khách (/khach-hang/:id → /b2b-orders/moi?customerId=…),
// tab Công nợ theo chi nhánh + QR thu nợ (API thật của bán sỉ: by-branch, collect-requests).
// Chạy trên DB MỚI:  bash scripts/e2e-db.sh .wrangler/e-ks 9732 && BASE=http://localhost:9732 SHOTS=0 node e2e/khach-si.mjs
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
const noOverflow = async (page, what) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(w <= 390, `390px: ${what} không tràn ngang (scrollWidth=${w})`);
};
/** Trên điện thoại giỏ nằm ở màn riêng: bấm "Xem giỏ" nếu có. Trên PC giỏ luôn hiện. */
const showCart = async (page) => {
  const b = page.getByRole("button", { name: /^Xem giỏ/ });
  if (await b.isVisible().catch(() => false)) await b.click();
  await page.locator(".pos-cart .grand, [data-testid=m-cart-total]").first().waitFor();
};
const tabBadge = async (page, i) => {
  const n = page.getByTestId(`pos-tab-${i}`).locator(".pos-tab-n");
  return (await n.count()) ? parseInt(await n.innerText(), 10) : 0;
};
const tabCount = (page) => page.locator('[data-testid^="pos-tab-"]:not([data-testid="pos-tab-add"])').count();
const addProduct = (page, name) => page.getByRole("button", { name: `Thêm ${name}`, exact: true }).click();
const digits = (s) => parseInt(String(s).replace(/\D/g, ""), 10);
async function payCash(page) {
  await page.getByRole("button", { name: /^Thanh toán/ }).click();
  const sheet = page.getByRole("dialog", { name: "Thanh toán" });
  await sheet.getByRole("button", { name: /^Hoàn tất/ }).click();
  const rcpt = page.getByRole("dialog", { name: "Hoá đơn" });
  await rcpt.getByText("HOÁ ĐƠN BÁN HÀNG").waitFor();
  const code = (await rcpt.locator(".receipt .l", { hasText: "Số" }).first().innerText()).replace(/Số\s*/, "").trim();
  await rcpt.getByRole("button", { name: "Đơn mới" }).click();
  return code;
}
const findOrder = async (ctx, code) => {
  const list = (await apiGet(ctx, "/orders?limit=100")).items;
  const o = list.find((x) => x.code === code);
  if (!o) throw new Error("không thấy đơn " + code);
  return apiGet(ctx, "/orders/" + o.id);
};



const dlg = (page) => page.getByRole("dialog").last();
const fillNum = async (loc, v) => { await loc.fill(v); await loc.press("Tab"); };
const vnd = (n) => n.toLocaleString("en-US");

try {
  step("Chuẩn bị (API): kho Táo Envy, hàng Dịch vụ + giá, khách sỉ 2 chi nhánh, bật SePay + tài khoản nhận tiền");
  const o = await newPage(desktop, "owner");
  await login(o.page, OWNER.u, OWNER.p);
  const doc = await apiPost(o.ctx, "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await apiPost(o.ctx, `/stock-docs/${doc.id}/lines`, { productId: 1, unit: "kg", qty: 100, unitCost: 100000, expiresAt: exp });
  await apiPost(o.ctx, `/stock-docs/${doc.id}/post`);
  const SVC = `Phí giao tận nơi ${RUN}`, SKU = `PGT-${RUN}`;
  const svc = await apiPost(o.ctx, "/products", { sku: SKU, name: SVC, baseUnit: "lan", kind: "service", sellByWeight: false });
  const lists = (await apiGet(o.ctx, "/price-lists")).items ?? [];
  for (const l of lists) await apiPost(o.ctx, "/prices/bulk", { priceListId: l.id, items: [{ productId: svc.id, unitPrice: 30000 }], overrideMargin: true, note: "E2E dịch vụ" }).catch(() => {});
  await apiSend(o.ctx, "PUT", "/settings", { settings: { "sepay.enabled": 1, "payment.bank_account": "0123456789", "payment.bank_account_name": "HUU MANH", "payment.bank_bin": "970436" } });
  const groups = (await apiGet(o.ctx, "/customer-groups")).items;
  const cust = await apiPost(o.ctx, "/customers", {
    type: "b2b", name: `Chuỗi Quán Xanh ${RUN}`, customerGroupId: groups.find((g) => g.code === "si_1").id, creditLimit: 50_000_000, paymentTermsDays: 15, creditReason: "E2E",
    contacts: [{ name: "Chị Lan", isReceiver: true }],
    addresses: [{ label: "Quán Q1", address: "1 Lê Lợi, Q1", receiverContactIndex: 0, isDefault: true }, { label: "Quán Q3", address: "3 Võ Văn Tần, Q3", receiverContactIndex: 0 }],
  });
  const cd = await apiGet(o.ctx, `/customers/${cust.id}`);
  const [a1, a2] = cd.addresses.map((a) => a.id);
  assert(cd.addresses.length === 2, `khách ${cd.code} có 2 chi nhánh`);

  step("Chi tiết khách sỉ → nút \"Tạo đơn\" → /pos?mode=si&customerId=… (đúng khách, không về route cũ)");
  await go(o.page, `/khach-hang/${cust.id}`);
  await o.page.getByRole("button", { name: "Tạo đơn sỉ", exact: true }).first().click();
  await o.page.waitForURL(new RegExp(`/pos\\?mode=si&customerId=${cust.id}$`));
  await o.page.getByTestId("pos-desk").waitFor();
  await o.page.getByText(`Chuỗi Quán Xanh ${RUN}`).filter({ visible: true }).first().waitFor();
  ok("giỏ Bán hàng mở ở Đơn sỉ, đúng khách");
  // Các bước dưới kiểm dòng Dịch vụ trên màn đơn sỉ cũ (vẫn dùng cho sao chép đơn / nhập hàng loạt) — `manCu=1` để không bị chuyển về /pos
  await go(o.page, `/b2b-orders/moi?customerId=${cust.id}&manCu=1`);
  await timTungMon(o.page);
  await o.page.getByRole("button", { name: "Chọn nhiều" }).waitFor();
  await o.page.getByText(`Chuỗi Quán Xanh ${RUN}`).filter({ visible: true }).first().waitFor();
  ok("form đơn sỉ (màn cũ) mở sẵn đúng khách");

  step("Đơn sỉ có dòng Dịch vụ: nhập hàng + dịch vụ trên giao diện, lưu và giữ hàng");
  await o.page.getByLabel("Tìm hàng").first().fill("TAO-ENVY");
  await o.page.getByRole("button", { name: /Táo Envy · TAO-ENVY/ }).first().click();
  await o.page.getByLabel("Tìm hàng").first().fill(SKU);
  await o.page.getByRole("button", { name: new RegExp(`${SVC} · ${SKU}`) }).first().click();
  await o.page.getByText("Dịch vụ", { exact: false }).first().waitFor();
  const qty = o.page.getByLabel("Số lượng", { exact: true });
  await fillNum(qty.nth(0), "10");
  await fillNum(qty.nth(1), "2");
  await shot(o.page, "khach-si-don-dich-vu.png");
  await o.page.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
  await o.page.waitForURL(/\/b2b-orders\/\d+$/);
  const orderId = Number(o.page.url().match(/b2b-orders\/(\d+)/)[1]);
  const od = await apiGet(o.ctx, `/b2b/orders/${orderId}`);
  const gl = od.lines.find((l) => l.productId === 1), sl = od.lines.find((l) => l.productId === svc.id);
  assert(od.status === "confirmed" && od.addressId === a1, "đơn đã xác nhận, giao chi nhánh mặc định");
  assert(gl.reservedMilli === 10000 && sl.reservedMilli === 0 && sl.isService === true && sl.shortMilli === 0, "chỉ giữ tồn dòng hàng; dịch vụ không giữ, không thiếu");
  assert(od.subtotal === 10 * (gl.unitPrice) + 60000, `tạm tính ${vnd(od.subtotal)} = 10 kg × ${vnd(gl.unitPrice)} + 2 × 30.000`);

  step("Soạn & giao (API thật): dịch vụ tự đủ, chỉ hàng có lô; hoá đơn có cả dòng dịch vụ");
  const pick = await apiPost(o.ctx, `/b2b/orders/${orderId}/pick`);
  const dl = pick.lines.find((l) => l.productId === svc.id);
  assert(dl && dl.isService === true && (dl.lots ?? []).length === 0, "phiếu giao: dòng dịch vụ không có lô");
  const delivery = await apiGet(o.ctx, `/deliveries/${pick.deliveryId}`);
  const lotCodes = [...new Set(JSON.stringify(delivery).match(/HML\d+/g) ?? [])];
  assert(lotCodes.length > 0, `phiếu soạn có lô giữ: ${lotCodes.join(", ")}`);
  for (const code of lotCodes) await apiPost(o.ctx, `/deliveries/${pick.deliveryId}/scan`, { code });
  await apiPost(o.ctx, `/deliveries/${pick.deliveryId}/ready`, {});
  await apiPost(o.ctx, `/deliveries/${pick.deliveryId}/ship`, {});
  const done = await apiPost(o.ctx, `/deliveries/${pick.deliveryId}/confirm`, { receiverName: "Chị Lan", lines: od.lines.map((l) => ({ orderLineId: l.id, deliveredQty: l.qty })) });
  assert(done.invoice && done.invoice.total >= od.subtotal, `hoá đơn ${done.invoice?.code} tổng ${vnd(done.invoice?.total ?? 0)} gồm dịch vụ`);

  step("Đơn chỉ-dịch-vụ cho chi nhánh Q3 (giao + ghi nợ) để có nợ ở 2 chi nhánh");
  const o2 = await apiPost(o.ctx, "/b2b/orders", { customerId: cust.id, addressId: a2, deliveryDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), clientUuid: `ks-${RUN}`, lines: [{ productId: svc.id, unit: "lan", qty: 7 }] });
  assert(o2.status === "confirmed", "đơn chỉ dịch vụ xác nhận được");
  const pick2 = await apiPost(o.ctx, `/b2b/orders/${o2.id}/pick`);
  await apiPost(o.ctx, `/deliveries/${pick2.deliveryId}/ready`, {});
  await apiPost(o.ctx, `/deliveries/${pick2.deliveryId}/ship`, {});
  const done2 = await apiPost(o.ctx, `/deliveries/${pick2.deliveryId}/confirm`, { receiverName: "Anh Tùng", lines: o2.lines.map((l) => ({ orderLineId: l.id, deliveredQty: l.qty })) });
  assert(done2.invoice.total >= 210000, `hoá đơn Q3 = ${vnd(done2.invoice.total)}`);

  step("API công nợ theo chi nhánh trả đúng (không 404) rồi tab Công nợ hiện bảng chi nhánh");
  const br = await apiGet(o.ctx, `/debts/customers/${cust.id}/by-branch`);
  const b1 = br.branches.find((b) => b.addressId === a1), b2 = br.branches.find((b) => b.addressId === a2);
  assert(b1.outstanding === done.invoice.total && b2.outstanding === done2.invoice.total && br.total === b1.outstanding + b2.outstanding, `dư nợ Q1 ${vnd(b1.outstanding)} + Q3 ${vnd(b2.outstanding)} = ${vnd(br.total)}`);
  await go(o.page, `/khach-hang/${cust.id}`);
  await o.page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await o.page.getByRole("radio", { name: "Theo chi nhánh" }).waitFor();
  await o.page.getByText("Tổng của khách").waitFor(); // PR #96: dòng tổng đổi tên (bỏ khái niệm công ty mẹ)
  assert(await o.page.getByText(vnd(b2.outstanding), { exact: false }).first().isVisible(), "bảng theo chi nhánh hiện dư nợ chi nhánh Q3");
  assert((await o.page.getByText(/Quán Q1/).count()) > 0 && (await o.page.getByText(/Quán Q3/).count()) > 0, "hiện cả hai chi nhánh");
  await shot(o.page, "khach-si-cong-no-chi-nhanh.png");

  step("Tạo QR thu nợ (API thật) → mã VietQR + mã thanh toán + đúng số tiền");
  await o.page.getByRole("button", { name: "Tạo QR", exact: true }).first().click();
  const q = dlg(o.page);
  await q.getByRole("heading", { name: "Thu nợ qua mã QR" }).waitFor();
  await q.getByRole("button", { name: "Tạo mã QR", exact: true }).click();
  await q.getByText("Nội dung chuyển khoản").waitFor();
  const payCode = (await q.getByText(/^[A-Z]{2,5}\d{8}$/).first().innerText()).trim();
  assert(!!payCode, `hiện mã chuyển khoản ${payCode}`);
  assert(await q.locator("svg, img, canvas").first().isVisible(), "có hình mã QR");
  assert((await q.innerText()).replace(/\D/g, "").includes(String(br.total)), `số tiền QR = tổng nợ ${vnd(br.total)}`);
  await shot(o.page, "khach-si-qr-thu-no.png");
  await q.getByRole("button", { name: "Huỷ mã" }).click();
  await q.getByText(/Đã huỷ|huỷ/i).first().waitFor();
  ok("huỷ mã QR được");
  await q.getByRole("button", { name: "Đóng", exact: true }).last().click();

  step("QR chỉ một chi nhánh (Q3)");
  await o.page.getByRole("button", { name: "Tạo QR", exact: true }).first().click();
  {
    const x = dlg(o.page);
    await x.getByRole("combobox", { name: /Chỉ chi nhánh/ }).click();
    await o.page.getByRole("option", { name: /Quán Q3/ }).click();
    await x.getByRole("button", { name: "Tạo mã QR", exact: true }).click();
    await x.getByText("Nội dung chuyển khoản").waitFor();
    assert((await x.innerText()).replace(/\D/g, "").includes(String(b2.outstanding)), `số tiền QR chi nhánh Q3 = ${vnd(b2.outstanding)}`);
    await x.getByRole("button", { name: "Huỷ mã" }).click();
    await x.getByRole("button", { name: "Đóng", exact: true }).last().click();
  }

  step("[390] Chi tiết khách sỉ: nút Tạo đơn + tab Công nợ không tràn ngang");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await go(m.page, `/khach-hang/${cust.id}`);
  await m.page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await m.page.getByText("Tổng của khách").waitFor();
  await noOverflow(m.page, "tab Công nợ khách sỉ");
  await shot(m.page, "khach-si-cong-no-390.png");
} catch (e) {
  if (!/^assert:/.test(e.message)) fail("EXCEPTION: " + (e.stack ?? e.message));
}

await browser.close();
for (const a of allowed) if (a.used === 0) fail(`phản hồi ${a.status} chủ đích (${a.why}) không xảy ra`);
console.log("\n" + (failures.length ? `THẤT BẠI: ${failures.length} lỗi\n` + failures.map((f) => " - " + f).join("\n") : "TẤT CẢ ĐẠT (bộ khach-si)"));
process.exit(failures.length ? 1 : 0);
