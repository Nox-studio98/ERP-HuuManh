// E2E: nhập đơn hàng loạt — nguồn "Dán từ Excel" trong màn thật /b2b-orders/bulk (nhiều chi nhánh):
// dán bảng → bộ khớp tên tự điền / gợi ý / tạo nhanh → ghép 1 cột mới → tạo 3 đơn → "Xem lô" → huỷ lô → lần 2 tự khớp.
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
const shot = async (page, name, full = false) => { // mặc định chụp theo viewport để thanh dưới dính đáy đúng chỗ
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(DIR, name), fullPage: full });
};
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiGet = async (ctx, path) => { const r = await ctx.request.get(BASE + "/api/v1" + path, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${path} ${r.status()}`); return r.json(); };
const apiPost = async (ctx, path, data) => { const r = await ctx.request.post(BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}

const TSV = [
  ["TÊN NVL", "ĐVT GỌI HÀNG", "TỔNG SL", "Xã Đàn", "Láng Hạ", "Ng. Khang", "Cầu Giấy"],
  ["Cam khách gọi", "kg", "2", "1.", "0,5", "", ""],   // tên trong từ điển → tự khớp (ok); TỔNG 2 ≠ 1,5 → lệch
  ["Táo", "kg", "10", "5.", "3.", "2.", ""],           // hai loại Táo → cần chọn
  ["Nho khách gọi", "kg", "6", "", "2.", "4.", ""],    // chưa có sản phẩm → tạo nhanh
].map((r) => r.join("\t")).join("\n");

try {
  step("Chủ đăng nhập, dựng dữ liệu (sản phẩm có tên khách gọi, khách nhiều chi nhánh, tồn kho)");
  const d = await newPage(desktop, "desktop");
  await login(d.page, OWNER.u, OWNER.p);
  // Từ 9/12 tối (PR #110) đơn sỉ ưu tiên giá gợi ý (giá nhập × % lãi) hơn Giá chung; bộ này kiểm tiền hàng theo bảng giá → tắt công tắc
  { const r = await d.ctx.request.put(BASE + "/api/v1/settings", { headers: hdr, data: { settings: { "b2b.suggest_before_general": "0" } } }); assert(r.ok(), "tắt 'ưu tiên giá gợi ý hơn Giá chung' cho bộ này"); }
  const mk = async (name, price) => {
    const p = await apiPost(d.ctx, "/products", { sku: "E2E-" + Math.random().toString(36).slice(2, 8).toUpperCase(), name, baseUnit: "kg", sellByWeight: true, units: [] });
    await apiPost(d.ctx, "/prices/bulk", { priceListId: 1, items: [{ productId: p.id, unitPrice: price }] });
    return p;
  };
  const cam = await mk(`Cam Sành ${RUN}`, 40000);
  const gala = await mk(`Táo Gala ${RUN}`, 90000);
  const envy = await mk(`Táo Envy ${RUN}`, 135000);
  await apiPost(d.ctx, "/bulk-import/dictionary", { productId: cam.id, alias: "cam khách gọi" });
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const receive = async (ps) => {
    const doc = await apiPost(d.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
    for (const p of ps) await apiPost(d.ctx, `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: "kg", qty: 100, unitCost: 10000, expiresAt: exp });
    await apiPost(d.ctx, `/stock-docs/${doc.id}/post`, {});
  };
  await receive([cam, gala, envy]);
  const name = `Chuỗi Hương Sen E2E ${RUN}`;
  const cu = await apiPost(d.ctx, "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Chị Lan", phone: "0909123456", isReceiver: true }],
    addresses: [{ label: "Xã Đàn", address: "1 Xã Đàn", isDefault: true }, { label: "Láng Hạ", address: "2 Láng Hạ" }, { label: "Nguyễn Khang", address: "3 Nguyễn Khang" }],
  });
  ok(`khách ${cu.code} có 3 chi nhánh; "cam khách gọi" nằm trong từ điển`);
  const addr = Object.fromEntries(cu.addresses.map((a) => [a.label, a.id]));
  const pickCustomer = async (page) => {
    await page.getByPlaceholder("Gõ tên, mã hoặc SĐT khách…").fill(RUN);
    await page.getByRole("option", { name: new RegExp(name) }).click();
  };
  const bar = (page) => page.getByRole("region", { name: "Tóm tắt đơn" });

  step("Màn thật /b2b-orders/bulk (1440): chọn khách → nguồn Dán từ Excel → dán bảng → đọc");
  await go(d.page, "/b2b-orders");
  await d.page.getByRole("button", { name: "Nhập hàng loạt" }).click();
  await d.page.getByRole("menuitem", { name: "Từ file Excel / bảng dán" }).click();
  await d.page.waitForURL(/\/b2b-orders\/bulk(\?|$)/);
  await pickCustomer(d.page);
  await d.page.getByRole("button", { name: "Ảnh bảng" }).click();
  await d.page.getByText("Kéo ảnh bảng vào đây").waitFor({ timeout: 8000 }).catch(() => {}); // chờ trạng thái AI tải xong
  assert(await d.page.getByText("Kéo ảnh bảng vào đây").isVisible(), "nguồn \"Ảnh bảng\" hiện vùng tải ảnh");
  await d.page.getByRole("button", { name: "Dán từ Excel" }).click();
  await d.page.getByLabel("Bảng dán từ Excel").fill(TSV);
  await shot(d.page, "01-desktop-dan-bang.png");
  assert((await bar(d.page).count()) === 0, "chưa đọc bảng → chưa có thanh dưới");
  await d.page.getByRole("button", { name: "Đọc bảng" }).click();
  const desk = d.page.getByTestId("bs-desk");
  await desk.getByTestId("bs-col").first().waitFor();
  assert((await desk.getByTestId("bs-col").count()) === 3, "lưới có 3 cột chi nhánh (Cầu Giấy trống cả cột đã bỏ)");
  assert((await d.page.getByText("Cột “Cầu Giấy” trống cả cột").count()) > 0, "báo cột Cầu Giấy đã bỏ qua");
  assert((await desk.locator('[data-testid="bs-total"][data-bad="1"]').count()) === 1, "một ô TỔNG lệch tô đỏ (Cam)");
  assert((await desk.locator('[data-testid="bs-col"][data-warn="1"]').count()) === 1, "một cột chưa ghép tô vàng (Ng. Khang)");

  step("Bộ khớp tên: Cam (từ điển) tự điền; Táo cần chọn; Nho chưa có SP");
  const camRow = desk.getByRole("row").filter({ hasText: "Cam khách gọi" });
  await camRow.getByText(`Cam Sành ${RUN}`).waitFor();
  assert((await camRow.getByRole("button", { name: "Chọn sản phẩm" }).count()) === 0, "Cam tự khớp nhờ từ điển — không phải chọn");
  const taoRow = desk.getByRole("row").filter({ hasText: "Táo" }).first();
  await taoRow.getByTestId("bs-choices").waitFor();
  assert((await taoRow.getByTestId("bs-choices").getByRole("button").filter({ hasText: "Táo Gala" }).count()) === 1, "Táo hiện gợi ý Táo Gala / Táo Envy");
  const nhoRow = desk.getByRole("row").filter({ hasText: "Nho khách gọi" });
  await nhoRow.getByText("Chưa có SP").waitFor();
  const createBtn = bar(d.page).getByRole("button", { name: /^Mở \d+ chi nhánh ở Bán hàng/ });
  assert(await createBtn.isDisabled(), "còn việc cần xử lý → nút Tạo ở thanh dưới dính đáy đang tắt");
  assert((await d.page.getByTestId("bs-bar").count()) === 0, "không còn thanh dưới riêng của SheetMode");
  await shot(d.page, "02-desktop-khop-ten-can-xu-ly.png");

  step("Chọn Táo Gala (gợi ý), tạo nhanh Nho, ghép cột Ng. Khang → Nguyễn Khang");
  await taoRow.getByTestId("bs-choices").getByRole("button").filter({ hasText: `Táo Gala ${RUN}` }).click();
  await desk.getByRole("row").filter({ hasText: `Táo Gala ${RUN}` }).waitFor();
  await nhoRow.getByRole("button", { name: "Tạo nhanh" }).click();
  const qp = d.page.getByTestId("quick-product");
  await qp.getByLabel("Tên chuẩn").fill(`Nho đen ${RUN}`);
  await qp.getByLabel(/^Giá sỉ/).fill("50000");
  await qp.getByLabel(/^Giá sỉ/).blur();
  await shot(d.page, "03-desktop-tao-nhanh-sp.png");
  await qp.getByRole("button", { name: "Tạo & chọn" }).click();
  await desk.getByRole("row").filter({ hasText: `Nho đen ${RUN}` }).waitFor();
  const nho = (await apiGet(d.ctx, `/products?q=${encodeURIComponent("Nho đen " + RUN)}&limit=5`)).items[0];
  assert(!!nho, "sản phẩm Nho vừa tạo nhanh có trong danh mục");
  await receive([nho]);
  assert((await desk.locator('[data-testid="bs-row"][data-need="1"]').count()) === 0, "mọi hàng đã có sản phẩm");
  await desk.getByRole("combobox", { name: "Chi nhánh giao cho cột Ng. Khang" }).click();
  await d.page.getByRole("option", { name: "Nguyễn Khang" }).click();
  await d.page.getByTestId("bs-brl").getByText("Nguyễn Khang").waitFor();
  await d.page.waitForFunction(() => !/≥/.test([...document.querySelectorAll('[data-testid="bs-foot"]')].map((e) => e.textContent).join(" ") ?? ""));
  assert(await createBtn.isEnabled(), "đủ điều kiện → nút Tạo đơn bật");
  assert(/Mở 3 chi nhánh ở Bán hàng/.test(await createBtn.innerText()), "nút ghi 'Mở 3 chi nhánh ở Bán hàng'");
  assert(await d.page.getByRole("checkbox", { name: /^Nhớ cho khách này/ }).isChecked(), "tick \"Nhớ cho khách này\" mặc định bật");
  await shot(d.page, "04-desktop-san-sang.png");

  step("Mở 3 chi nhánh ở màn Bán hàng 1 luồng → kiểm dải chi nhánh → Hoàn tất & ghi nợ tất cả");
  await createBtn.click();
  await d.page.waitForURL(/\/pos(\?|$)/);
  const strip = d.page.getByTestId("pos-branch-strip");
  await strip.waitFor();
  const brTabs = strip.getByRole("tab");
  assert((await brTabs.count()) === 3, "3 tab chi nhánh trên dải chi nhánh");
  const tabNames = (await brTabs.allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
  assert(["Xã Đàn", "Láng Hạ", "Nguyễn Khang"].every((n) => tabNames.some((t) => t.includes(n))), `dải chi nhánh ghi đủ 3 chi nhánh: ${tabNames.join(" | ")}`);
  await d.page.getByTestId("pos-batch-box").waitFor();
  await d.page.waitForFunction(() => {
    const t = document.querySelector('[data-testid="pos-batch-total"]')?.textContent ?? "";
    const n = Number(t.replace(/\D/g, ""));
    return n > 0;
  });
  await shot(d.page, "05-desktop-3-chi-nhanh-ban-hang.png");
  const batchWait = d.page.waitForResponse((r) => r.url().endsWith("/pos/orders/batch") && r.request().method() === "POST");
  await d.page.getByTestId("pos-batch-pay").click();
  const batchResp = await batchWait;
  assert(batchResp.status() === 201, "POST /pos/orders/batch → 201");
  const batchJson = await batchResp.json();
  await d.page.getByTestId("pos-batch-result").waitFor();
  assert(batchJson.orders.length === 3, "chốt 1 lượt tạo đủ 3 hoá đơn");
  const dets = await Promise.all(batchJson.orders.map((o) => apiGet(d.ctx, `/orders/${o.id}`)));
  assert(dets.every((o) => o.status === "completed"), "3 hoá đơn đã hoàn tất ngay 1 bước");
  assert(new Set(dets.map((o) => o.address_id)).size === 3, "mỗi chi nhánh một hoá đơn");
  const expectTotal = 40000 * 1.5 + 90000 * 10 + 50000 * 6; // Cam 1,5kg, Táo 10kg, Nho 6kg (cộng các cột)
  const goods = dets.reduce((s, o) => s + o.subtotal, 0);
  assert(goods === expectTotal, `tiền hàng của lô tính ở server theo bảng giá: ${goods} = ${expectTotal}`);
  assert(batchJson.total === dets.reduce((s, o) => s + o.total, 0) && batchJson.total >= goods, `tổng lô = tổng các hoá đơn (đã gồm thuế): ${batchJson.total}`);
  const cmap = await apiGet(d.ctx, `/bulk-import/column-map?customerId=${cu.id}`);
  assert(cmap.items.some((x) => x.columnNorm === "ngkhang" && x.addressId === addr["Nguyễn Khang"]), "bảng nhớ có cột 'Ng. Khang' → Nguyễn Khang");
  const al = (await apiGet(d.ctx, `/bulk-import/customer-aliases?customerId=${cu.id}`)).items.map((a) => a.aliasNorm).sort();
  assert(al.join() === "nho khach goi,tao", `nhớ tên riêng của khách theo lựa chọn của nhân viên: ${al.join()}`);
  const um = (await apiGet(d.ctx, "/bulk-import/unmatched")).items.map((u) => u.nameNorm);
  assert(um.includes("nho khach goi") && um.includes("tao") && !um.includes("cam khach goi"), `gom tên chưa nhận ra (Cam đã khớp nên không có): ${um.join(", ")}`);
  await d.page.getByRole("button", { name: "Đơn mới" }).click();

  // Kiểm thêm API lô đơn sỉ cũ (/b2b/orders/batch) + thẻ Lô đã nhập & Huỷ cả lô
  const tomorrow = new Date(Date.now() + 7 * 3600e3 + 86400e3).toISOString().slice(0, 10);
  await apiPost(d.ctx, "/b2b/orders/batch", {
    customerId: cu.id, deliveryDate: tomorrow, source: "sheet", clientUuid: "e2e-b2b-" + RUN,
    orders: [
      { addressId: addr["Xã Đàn"], lines: [{ productId: cam.id, unit: "kg", qty: 1 }] },
      { addressId: addr["Láng Hạ"], lines: [{ productId: gala.id, unit: "kg", qty: 1 }] },
    ],
  });
  const batches = (await apiGet(d.ctx, `/bulk-import/batches?customerId=${cu.id}`)).items;
  assert(batches.length === 1 && batches[0].orderCount === 2 && batches[0].status === "created", "API lô cũ: có 1 lô 2 đơn");
  {
    const again = await d.ctx.request.post(BASE + "/api/v1/b2b/orders/batch", { headers: hdr, data: { customerId: cu.id, deliveryDate: tomorrow, source: "sheet", clientUuid: "e2e-dup-" + RUN, orders: [{ addressId: addr["Xã Đàn"], lines: [{ productId: cam.id, unit: "kg", qty: 1 }] }] } });
    const j = await again.json();
    assert(again.status() === 409 && j.error.code === "duplicate_batch", "tạo lô cùng khách + ngày giao → 409 duplicate_batch (client hỏi xem / tạo mới)");
  }

  step("Thẻ Lô đã nhập: mở lô → huỷ cả lô");
  await go(d.page, `/b2b-orders/bulk?tab=batches&open=${batches[0].id}&customerId=${cu.id}`);
  await d.page.getByRole("button", { name: "Lô đã nhập" }).waitFor();
  await d.page.getByText(`Lô ${batches[0].id}`).first().waitFor();
  assert(!(await bar(d.page).count()), "sang thẻ khác → không còn thanh dưới của nhập đơn");
  await shot(d.page, "06-desktop-lo-da-nhap.png");
  await d.page.getByRole("button", { name: "Huỷ cả lô" }).click();
  const dlg = d.page.getByRole("dialog").last();
  await dlg.getByLabel("Lý do").fill("Khách báo đổi ngày giao");
  await dlg.getByRole("button", { name: "Huỷ cả lô" }).click();
  await d.page.getByText("Đã huỷ cả lô").first().waitFor();
  const after = await apiGet(d.ctx, `/bulk-import/batches/${batches[0].id}`);
  assert(after.status === "cancelled" && after.orders.every((o) => o.status === "cancelled"), "API: lô và các đơn đã huỷ");
  await d.page.keyboard.press("Escape");
  await d.page.getByRole("dialog").waitFor({ state: "detached" });
  await d.page.getByRole("button", { name: "Xem mọi khách" }).click();
  await shot(d.page, "07-desktop-lo-da-huy.png");

  step("Thẻ Mẫu bảng khách: xem ghép cột đã nhớ");
  await d.page.getByRole("button", { name: "Mẫu bảng khách" }).click();
  await d.page.getByText("Tên cột khách ghi").waitFor();
  await d.page.getByText("Ng. Khang").first().waitFor();
  await shot(d.page, "08-desktop-mau-bang.png");

  step("Lần 2 cùng khách: dán lại → mọi hàng tự khớp (tên riêng của khách), cột Ng. Khang tự ghép");
  await d.page.getByRole("button", { name: "Nhập đơn" }).click();
  await d.page.getByRole("button", { name: "Dán từ Excel" }).click();
  await d.page.getByLabel("Bảng dán từ Excel").fill(TSV);
  await d.page.getByRole("button", { name: "Đọc bảng" }).click();
  await d.page.getByTestId("bs-desk").getByTestId("bs-col").first().waitFor();
  await d.page.getByTestId("bs-desk").getByRole("row").filter({ hasText: `Nho đen ${RUN}` }).waitFor();
  assert((await d.page.getByTestId("bs-desk").getByRole("row").filter({ hasText: `Táo Gala ${RUN}` }).count()) === 1, "Táo tự khớp Táo Gala nhờ tên riêng đã nhớ");
  assert((await d.page.locator('[data-testid="bs-desk"] [data-testid="bs-row"][data-need="1"]').count()) === 0 && (await d.page.locator('[data-testid="bs-desk"] [data-testid="bs-choices"]').count()) === 0, "không còn hàng nào phải chọn");
  assert((await d.page.locator('[data-testid="bs-desk"] [data-testid="bs-col"][data-warn="1"]').count()) === 0, "không còn cột chưa ghép (đã nhớ)");
  assert(await createBtn.isEnabled(), "lần 2: Tạo đơn bấm được ngay");
  await shot(d.page, "09-desktop-lan-2-tu-khop.png");

  step("Điện thoại 390 (iPhone 13): dán bảng → khớp tên → xem theo từng chi nhánh, thanh dưới dính đáy");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await go(m.page, "/b2b-orders/bulk");
  await pickCustomer(m.page);
  await m.page.getByRole("button", { name: "Dán từ Excel" }).click();
  await m.page.getByLabel("Bảng dán từ Excel").fill(TSV.replace("Ng. Khang", "Ng. Khang 2").replace("Táo\t", "Cam Xoàn\t"));
  await shot(m.page, "10-mobile-dan-bang.png");
  await m.page.getByRole("button", { name: "Đọc bảng" }).click();
  await m.page.getByTestId("bs-chips").waitFor();
  assert(await m.page.getByTestId("bs-desk").isHidden(), "390px không hiện lưới nhiều cột");
  await m.page.getByText(/hàng đã khớp sản phẩm/).waitFor();
  await shot(m.page, "11-mobile-theo-chi-nhanh.png");
  await m.page.locator('[data-testid="bs-chips"] button[data-warn="1"]').first().click();
  await shot(m.page, "12-mobile-cot-chua-ghep.png");
  const sw = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
  const bb = await bar(m.page).boundingBox();
  assert(!!bb && bb.y + bb.height <= 844, `thanh dưới dính đáy nằm trong khung nhìn (đáy thanh = ${bb && Math.round(bb.y + bb.height)}, cao ${bb && Math.round(bb.height)})`);
  await m.page.getByRole("button", { name: "Lô đã nhập" }).click();
  await m.page.getByTestId("batch-cards").getByText(batches[0].id).first().waitFor();
  await shot(m.page, "13-mobile-lo-da-nhap.png");
  await m.page.getByRole("button", { name: "Mẫu bảng khách" }).click();
  await m.page.getByText("Tên cột khách ghi").first().waitFor().catch(() => {});
  await shot(m.page, "14-mobile-mau-bang.png");
} catch (e) {
  fail("Lỗi: " + e.message);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nE2E bulk-batch: đạt.");
