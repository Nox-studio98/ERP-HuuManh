// E2E Nhập đơn hàng loạt — nguồn ẢNH BẢNG (AI đọc ảnh hàng × chi nhánh, AI được GIẢ bằng AI_MOCK).
// Dựng DB + server với AI giả (chỉ dùng được khi APP_ENV=dev, xem scripts/e2e-db.sh):
//   npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e2e-ocr 8911
// Chạy:  BASE=http://localhost:8911 SHOT_DIR=<thư mục ảnh> node e2e/bulk-image.mjs   (SHOTS=0 để bỏ chụp ảnh)
// Ảnh bảng được dựng bằng Playwright (HTML bảng 5 hàng × 3 chi nhánh, ô có số tô xanh) rồi chụp thành PNG; AI giả trả bảng cố định
// (src/worker/services/bulk-image-mock.ts) gồm 1 dòng lệch TỔNG (Bí xanh) và 1 ô tô màu máy "không đọc được" (Khoai tây).
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8911";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const allowed = [];
/** Lỗi API dự kiến (ca bị chặn có chủ đích): cho phép đúng số lần. */
const allowN = (status, re, times = 1) => allowed.push({ status, re, times, used: 0 });
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (r.status() === 401 && /\/api\/auth\/me$/.test(u.pathname)) return;
    const a = allowed.find((x) => x.status === r.status() && x.re.test(u.pathname) && x.used < x.times);
    if (a) { a.used++; return; }
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) { const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(10000); watch(page, who); return { ctx, page }; }
const shot = async (page, name, full = false) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  if (full) {
    // thanh bên là position:fixed nên không dùng fullPage: nới chiều cao khung nhìn cho vừa cả trang
    const vp = page.viewportSize();
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: Math.min(Math.max(h, vp.height), 2600) });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(DIR, name) });
    await page.setViewportSize(vp);
    return;
  }
  await page.screenshot({ path: join(DIR, name) });
};

const RUN = Date.now().toString(36).slice(-5);
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const apiGet = async (ctx, path) => { const r = await ctx.request.get(BASE + "/api/v1" + path, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${path} ${r.status()}`); return r.json(); };
const apiPost = async (ctx, path, data) => { const r = await ctx.request.post(BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
async function login(page) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}

// ---- dựng ảnh bảng giả lập: tên hàng / ĐVT / TỔNG + 3 chi nhánh; ô có số tô xanh (như Excel khách gửi) ----
const BR = ["Xã Đàn", "Láng Hạ", "Nguyễn Khang"];
const TABLE = [
  ["Cà chua", "kg", "6", ["2", "1,5", "2,5"]],
  ["Dưa leo", "kg", "5", ["2", "", "3"]],
  ["Bí xanh", "kg", "8", ["3", "3", "1"]],      // cộng 7 ≠ TỔNG 8
  ["Khoai tây", "kg", "9", ["4", "2", "3"]],    // AI giả không đọc được ô giữa
  ["Hành lá", "kg", "3", ["1", "1", "1"]],
];
async function renderTable(browser) {
  const ctx = await browser.newContext({ viewport: { width: 760, height: 260 }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage();
  const cell = (t, o = "") => `<td style="${o}">${t}</td>`;
  const rows = TABLE.map(([n, u, t, q]) => `<tr>${cell(n, "text-align:left")}${cell(u)}${cell(t)}${q.map((x) => cell(x, x ? "background:#c6efce" : "")).join("")}</tr>`).join("");
  await pg.setContent(`<style>
    body{margin:0;background:#fff;font:14px Arial,sans-serif}
    table{border-collapse:collapse;table-layout:fixed;width:700px}
    td,th{border:1px solid #cdcdcd;height:30px;padding:0 6px;text-align:center;overflow:hidden;white-space:nowrap}
    th{background:#f3f3f3;font-weight:700}
  </style><table id="t"><colgroup><col style="width:130px"><col style="width:130px"><col style="width:80px"><col style="width:120px"><col style="width:120px"><col style="width:120px"></colgroup>
  <tr><th>TÊN NVL</th><th>ĐVT GỌI HÀNG</th><th>TỔNG SL</th>${BR.map((b) => `<th>${b}</th>`).join("")}</tr>${rows}</table>`);
  const buf = await pg.locator("#t").screenshot({ type: "png" });
  await ctx.close();
  return buf;
}

const d_poll = async (fn) => { for (let i = 0; i < 20; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 500)); } };
const stateOf = async (page) => ({
  review: await page.getByTestId("bs-desk").getByRole("button", { name: /^Cần xem:/ }).count(),
  barDisabled: await page.getByRole("region", { name: "Tóm tắt đơn" }).getByRole("button", { name: /^Mở \d+ tab chi nhánh/ }).isDisabled(),
});

try {
  const png = await renderTable(browser);
  step("Chủ đăng nhập, dựng dữ liệu (5 sản phẩm + tên khách gọi, khách 3 chi nhánh, tồn kho)");
  const d = await newPage(desktop, "desktop");
  await login(d.page);
  // Từ 9/12 tối (PR #110) đơn sỉ ưu tiên giá gợi ý (giá nhập × % lãi) hơn Giá chung; bộ này kiểm tiền hàng theo bảng giá → tắt công tắc
  { const r = await d.ctx.request.put(BASE + "/api/v1/settings", { headers: hdr, data: { settings: { "b2b.suggest_before_general": "0" } } }); assert(r.ok(), "tắt 'ưu tiên giá gợi ý hơn Giá chung' cho bộ này"); }
  const mk = async (name, price) => {
    const p = await apiPost(d.ctx, "/products", { sku: "OCR-" + Math.random().toString(36).slice(2, 8).toUpperCase(), name, baseUnit: "kg", sellByWeight: true, units: [] });
    await apiPost(d.ctx, "/prices/bulk", { priceListId: 1, items: [{ productId: p.id, unitPrice: price }] });
    return p;
  };
  // sản phẩm dùng lại giữa các lần chạy (tên khách gọi "cà chua"… chỉ được trỏ tới MỘT sản phẩm, nếu không sẽ phải chọn)
  const prods = {};
  const fresh = [];
  for (const [n, price] of [["Cà chua", 30000], ["Dưa leo", 25000], ["Bí xanh", 20000], ["Khoai tây", 35000], ["Hành lá", 60000]]) {
    const found = (await apiGet(d.ctx, `/products?q=${encodeURIComponent(n + " OCR")}&limit=5`)).items.find((x) => x.name === `${n} OCR`);
    if (found) { prods[n] = found; continue; }
    prods[n] = await mk(`${n} OCR`, price); fresh.push(prods[n]);
    await apiPost(d.ctx, "/bulk-import/dictionary", { productId: prods[n].id, alias: n.toLowerCase() });
  }
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await apiPost(d.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const p of Object.values(prods)) await apiPost(d.ctx, `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: "kg", qty: 100, unitCost: 10000, expiresAt: exp });
  await apiPost(d.ctx, `/stock-docs/${doc.id}/post`, {});
  const mkCust = (name) => apiPost(d.ctx, "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Chị Lan", phone: "0909123456", isReceiver: true }],
    addresses: [{ label: "Xã Đàn", address: "1 Phố A", isDefault: true }, { label: "Láng Hạ", address: "2 Phố B" }, { label: "Nguyễn Khang", address: "3 Phố C" }],
  });
  const name = `Chuỗi Ảnh Bảng E2E ${RUN}`;
  const cu = await mkCust(name);
  const status = await apiGet(d.ctx, "/bulk-import/image-status");
  assert(status.aiConfigured === true && status.usedToday >= 0, "máy chủ E2E có AI (giả): image-status.aiConfigured");

  const pick = async (page, nm) => {
    await page.getByPlaceholder("Gõ tên, mã hoặc SĐT khách…").fill(RUN);
    await page.getByRole("option", { name: new RegExp(nm) }).click();
  };
  const bar = (page) => page.getByRole("region", { name: "Tóm tắt đơn" });

  step("Màn thật (1440): chọn khách → nguồn Ảnh bảng → bước tải ảnh (4 bước)");
  await go(d.page, "/b2b-orders/bulk");
  await pick(d.page, name);
  await d.page.getByRole("button", { name: "Ảnh bảng" }).click();
  await d.page.getByText("Kéo ảnh bảng vào đây").waitFor();
  assert((await d.page.locator(".bk-steps .bk-step").count()) === 4, "nguồn Ảnh bảng có thanh 4 bước");
  assert((await d.page.locator('.bk-steps .bk-step[aria-current="step"]').innerText()).includes("Tải ảnh"), "đang ở bước Tải ảnh");
  await shot(d.page, "a-desktop-tai-anh.png");
  await d.page.getByRole("button", { name: "Tin nhắn Zalo" }).click();
  assert((await d.page.locator(".bk-steps .bk-step").count()) === 3, "nguồn khác vẫn 3 bước");
  await d.page.getByRole("button", { name: "Ảnh bảng" }).click();

  step("Tải ảnh → trình duyệt dò lưới (3 cột chi nhánh, 5 dòng) → Đọc ảnh");
  await d.page.locator('input[type="file"]').setInputFiles({ name: "bang.png", mimeType: "image/png", buffer: png });
  await d.page.getByText("Chỉnh vạch cột").waitFor();
  await d.page.getByText("3 cột chi nhánh").waitFor();
  await d.page.getByText("5 dòng dữ liệu").waitFor();
  assert(true, "dò được 3 cột chi nhánh và 5 dòng dữ liệu");
  await shot(d.page, "b-desktop-chinh-vach.png");
  const readResp = d.page.waitForResponse((r) => r.url().endsWith("/bulk-import/read-image"));
  await d.page.getByRole("button", { name: /^Đọc ảnh/ }).click();
  assert((await readResp).status() === 200, "POST /bulk-import/read-image → 200");
  await d.page.getByText("Bảng đọc từ ảnh").waitFor();
  const desk = d.page.getByTestId("bs-desk");
  await desk.getByTestId("bs-col").first().waitFor();

  step("Duyệt: dòng lệch TỔNG và ô máy điền theo TỔNG đều 'cần xem'; nút Mở tab chi nhánh khoá");
  await d.page.getByRole("button", { name: /Cần xem: Bí xanh, Xã Đàn/ }).waitFor();
  let s = await stateOf(d.page);
  assert(s.review === 4, `4 ô 'cần xem' (3 ô Bí xanh lệch TỔNG + 1 ô Khoai tây điền theo TỔNG) — thấy ${s.review}`);
  assert(s.barDisabled, "còn ô cần xem → nút Mở tab chi nhánh khoá");
  assert((await d.page.getByText("Không còn ô cần xem").count()) === 0, "không báo 'Không còn ô cần xem'");
  assert((await desk.getByRole("row").filter({ hasText: "Cà chua" }).getByRole("button", { name: /^Cần xem:/ }).count()) === 0, "dòng khớp TỔNG (Cà chua) không bị đánh dấu");
  await d.page.getByTestId("bs").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await d.page.evaluate(() => window.scrollBy(0, -120));
  await shot(d.page, "c-desktop-duyet-can-xem.png");

  step("Sửa Bí xanh: mở ô, thấy ảnh + số gợi ý theo TỔNG, chọn → dòng khớp TỔNG; vẫn khoá vì còn Khoai tây");
  await d.page.getByRole("button", { name: /Cần xem: Bí xanh, Xã Đàn/ }).click();
  const dlg = d.page.getByRole("dialog");
  await dlg.getByTestId("rv-suggest").waitFor();
  assert((await dlg.getByTestId("rv-machine").innerText()).startsWith("3"), "khung duyệt hiện số máy đọc (3)");
  assert((await dlg.getByTestId("rv-suggest").innerText()).startsWith("4"), "gợi ý theo TỔNG = 4");
  assert((await dlg.locator("canvas").count()) === 2, "có mảnh ảnh đúng ô + phần tên hàng/TỔNG");
  await shot(d.page, "d-desktop-khung-duyet-o.png");
  await dlg.getByTestId("rv-pick-suggest").click();
  await d.page.getByRole("button", { name: /Cần xem: Bí xanh/ }).first().waitFor({ state: "detached" });
  s = await stateOf(d.page);
  assert(s.review === 1 && s.barDisabled, "còn 1 ô (Khoai tây) → vẫn khoá");

  step("Xác nhận ô Khoai tây (máy điền 2 theo TỔNG) → hết việc → nút Mở tab chi nhánh mở");
  await d.page.getByRole("button", { name: /Cần xem: Khoai tây, Láng Hạ/ }).click();
  const dlg2 = d.page.getByRole("dialog");
  assert((await dlg2.getByTestId("rv-machine").innerText()).includes("không đọc được"), "máy không đọc được ô này");
  await dlg2.getByTestId("rv-pick-suggest").click();
  await d.page.getByText("Không còn ô cần xem").waitFor();
  const createBtn = bar(d.page).getByRole("button", { name: /^Mở \d+ tab chi nhánh/ });
  await d.page.waitForFunction(() => !/≥/.test([...document.querySelectorAll('[data-testid="bs-foot"]')].map((e) => e.textContent).join(" ") ?? ""));
  assert(await createBtn.isEnabled(), "đã duyệt hết → nút Mở tab chi nhánh bật");
  await shot(d.page, "e-desktop-san-sang.png");

  step("Mở 3 tab chi nhánh (Xã Đàn · Láng Hạ · Nguyễn Khang) trong màn Tạo đơn sỉ");
  await createBtn.click();
  await d.page.waitForURL(/\/b2b-orders\/moi\?from=bulk/);
  const tab = (b) => d.page.getByRole("tab", { name: new RegExp("^" + b) });
  await tab(BR[2]).waitFor();
  await d.page.getByLabel("Số lượng", { exact: true }).first().waitFor();
  assert((await d.page.getByRole("tab").count()) === 3, "3 tab, mỗi chi nhánh một tab");
  assert(/5 hàng/.test(await tab(BR[0]).innerText()) && /4 hàng/.test(await tab(BR[1]).innerText()) && /5 hàng/.test(await tab(BR[2]).innerText()), "tab ghi số hàng: Xã Đàn 5, Láng Hạ 4 (Dưa leo trống), Nguyễn Khang 5");
  assert(await d.page.getByText(/đã tách thành 3 đơn theo chi nhánh/).isVisible(), "dải \"Từ ảnh bảng … đã tách thành 3 đơn theo chi nhánh\"");
  assert(await d.page.getByRole("button", { name: "Xem ảnh gốc" }).isVisible(), "có nút Xem ảnh gốc");
  const saveAll = d.page.getByRole("button", { name: /^Lưu tất cả \(3 chi nhánh\)/ });
  assert(await saveAll.isVisible(), "nút LƯU TẤT CẢ (3 CHI NHÁNH)");
  await shot(d.page, "g-desktop-3-tab.png");

  step("Một tab bị chặn (Láng Hạ: chiết khấu cả đơn vượt tiền hàng) → không lưu đơn nào, nhảy đúng tab, báo rõ chi nhánh");
  await tab(BR[1]).click();
  await d.page.getByRole("textbox", { name: "Chiết khấu cả đơn (₫)" }).fill("5000000");
  await d.page.getByRole("textbox", { name: "Chiết khấu cả đơn (₫)" }).blur();
  await d.page.getByLabel("Lý do chiết khấu").fill("Khách quen lâu năm");
  await tab(BR[0]).click();
  allowN(422, /\/b2b\/orders\/batch$/);
  const blockedResp = d.page.waitForResponse((r) => r.url().endsWith("/b2b/orders/batch"));
  await saveAll.click();
  const br = await blockedResp;
  assert(br.status() === 422 && (await br.json()).error.details.addressId === cu.addresses.find((a) => a.label === BR[1]).id, "máy chủ chặn cả lô, lỗi kèm đúng chi nhánh Láng Hạ");
  await d.page.getByRole("alert").filter({ hasText: /Chiết khấu/ }).first().waitFor();
  assert((await tab(BR[1]).getAttribute("aria-selected")) === "true", "màn nhảy sang đúng tab Láng Hạ");
  assert(/lỗi/.test(await tab(BR[1]).innerText()), "tab Láng Hạ gắn nhãn lỗi");
  assert(await d.page.getByText(new RegExp(`Chưa lưu đơn nào — ${BR[1]}`)).first().isVisible(), "thông báo nói rõ: chưa lưu đơn nào — Láng Hạ: …");
  assert((await d.page.getByRole("tab").count()) === 3, "cả 3 tab vẫn còn để sửa");
  assert((await apiGet(d.ctx, `/bulk-import/batches?customerId=${cu.id}`)).items.length === 0, "chưa có lô / đơn nào được tạo");
  await shot(d.page, "h-desktop-tab-bi-chan.png");

  step("Sửa tab Láng Hạ (bỏ chiết khấu) → Lưu tất cả → một lô 3 đơn, đúng chi nhánh, tổng đúng theo số đã duyệt");
  await d.page.getByRole("textbox", { name: "Chiết khấu cả đơn (₫)" }).fill("");
  await d.page.getByRole("textbox", { name: "Chiết khấu cả đơn (₫)" }).blur();
  await saveAll.click();
  await d.page.waitForURL(/\/b2b-orders\/bulk\?tab=batches&open=LO-/);
  const batches = (await apiGet(d.ctx, `/bulk-import/batches?customerId=${cu.id}`)).items;
  assert(batches.length === 1 && batches[0].orderCount === 3 && batches[0].source === "image", "có 1 lô 3 đơn, nguồn 'image'");
  const det = await apiGet(d.ctx, `/bulk-import/batches/${batches[0].id}`);
  const expect = 30000 * 6 + 25000 * 5 + 20000 * 8 + 35000 * 9 + 60000 * 3;
  // Tổng đơn gồm thuế GTGT theo dòng (migration 0054): so tiền hàng chưa thuế với bảng giá, tổng lô = tổng các đơn
  const dets = await Promise.all(det.orders.map((o) => apiGet(d.ctx, `/b2b/orders/${o.id}`)));
  const goods = dets.reduce((s, o) => s + o.subtotal, 0);
  assert(goods === expect, `tiền hàng của lô = ${goods} (mong ${expect}: Bí xanh 8, Khoai tây 9 sau khi duyệt)`);
  assert(det.liveTotal === dets.reduce((s, o) => s + o.total, 0) && det.liveTotal >= goods, `tổng lô = tổng các đơn (đã gồm thuế): ${det.liveTotal}`);
  const byBranch = Object.fromEntries(dets.map((o) => [cu.addresses.find((a) => a.id === o.addressId)?.label, o]));
  assert(BR.every((b) => byBranch[b]), `3 đơn đúng 3 chi nhánh: ${dets.map((o) => o.addressLabel ?? o.addressId).join(", ")}`);
  assert(byBranch[BR[0]].subtotal === 390000 && byBranch[BR[1]].subtotal === 235000 && byBranch[BR[2]].subtotal === 335000, `tiền hàng từng chi nhánh: ${BR.map((b) => byBranch[b].subtotal).join(" / ")} (mong 390.000 / 235.000 / 335.000)`);
  assert(byBranch[BR[1]].lines.length === 4 && !byBranch[BR[1]].lines.some((l) => l.productId === prods["Dưa leo"].id), "đơn Láng Hạ 4 dòng, không có Dưa leo (ô trống)");
  assert(dets.every((o) => (o.discount ?? 0) === 0 && o.status === "confirmed"), "không còn chiết khấu sai, cả 3 đơn đã giữ hàng");
  await d.page.getByRole("button", { name: "Lô đã nhập" }).waitFor();
  await d.page.getByText(`Lô ${batches[0].id}`).first().waitFor();
  await shot(d.page, "f-desktop-lo-da-nhap.png");
  assert((await apiGet(d.ctx, "/bulk-import/image-status")).usedToday >= 1, "đã tính 1 lần đọc ảnh vào hạn mức ngày");

  step("Điện thoại 390: tải ảnh → chỉnh vạch → duyệt (cần xem) → xong, không tràn ngang, thanh dưới trong khung nhìn");
  const cu2 = await mkCust(`Chuỗi Ảnh Bảng M ${RUN}`);
  const m = await newPage(mobile, "mobile");
  await login(m.page);
  await go(m.page, "/b2b-orders/bulk");
  await pick(m.page, `Chuỗi Ảnh Bảng M ${RUN}`);
  await m.page.getByRole("button", { name: "Ảnh bảng" }).click();
  await m.page.getByText("Kéo ảnh bảng vào đây").waitFor();
  await m.page.locator(".bk-steps").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await m.page.evaluate(() => window.scrollBy(0, -80));
  await shot(m.page, "a-mobile-tai-anh.png");
  await m.page.locator('input[type="file"]').setInputFiles({ name: "bang.png", mimeType: "image/png", buffer: png });
  await m.page.getByText("Chỉnh vạch cột").waitFor();
  await m.page.getByText("5 dòng dữ liệu").waitFor();
  await m.page.locator(".bk-steps").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await m.page.evaluate(() => window.scrollBy(0, -80));
  await shot(m.page, "b-mobile-chinh-vach.png");
  { const r = await m.page.getByRole("region", { name: "Đọc ảnh" }).boundingBox();
    const vh = m.page.viewportSize().height;
    assert(r && r.y >= 0 && r.y + r.height <= vh + 1, `điện thoại: thanh "Đọc ảnh" dính đáy, nằm trong khung nhìn (y=${r && Math.round(r.y)}, h=${r && Math.round(r.height)}, vh=${vh})`); }
  await m.page.getByRole("button", { name: /^Đọc ảnh/ }).click();
  await m.page.getByText("Bảng đọc từ ảnh").waitFor();
  await m.page.getByTestId("bs-chips").waitFor();
  assert((await bar(m.page).count()) === 1, "thanh dưới hiện");
  await m.page.getByTestId("bs-mob").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await m.page.evaluate(() => window.scrollBy(0, -120));
  await shot(m.page, "c-mobile-duyet-can-xem.png");
  const sw = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
  const bb = await bar(m.page).boundingBox();
  assert(!!bb && bb.y + bb.height <= 844, "thanh dưới dính đáy nằm trong khung nhìn");
  await m.page.getByRole("button", { name: /Cần xem: Bí xanh/ }).first().click();
  await m.page.getByRole("dialog").getByTestId("rv-suggest").waitFor();
  await shot(m.page, "d-mobile-khung-duyet-o.png");
  await m.page.getByRole("dialog").getByTestId("rv-pick-suggest").click();
  await m.page.getByTestId("bs-chips").getByRole("button", { name: /Láng Hạ/ }).click();
  await m.page.getByRole("button", { name: /Cần xem: Khoai tây/ }).first().click();
  await m.page.getByRole("dialog").getByTestId("rv-pick-suggest").click();
  await m.page.getByText("Không còn ô cần xem").waitFor();
  const mb = bar(m.page).getByRole("button", { name: /^Mở \d+ tab chi nhánh/ });
  await mb.waitFor();
  await d_poll(async () => await mb.isEnabled());
  assert(await mb.isEnabled(), "điện thoại: duyệt xong → nút Mở tab chi nhánh bật");
  await shot(m.page, "e-mobile-san-sang.png");
  assert(cu2.id > 0, "khách thứ hai (không tạo lô để khỏi trùng)");
} catch (e) {
  fail("Lỗi: " + e.message);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nE2E bulk-image: đạt.");
