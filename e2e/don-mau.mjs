// E2E: đơn mẫu theo khách sỉ + "Theo mẫu" nhiều chi nhánh TRONG MỘT TAB của màn Bán hàng (góp ý khách nhiều chi nhánh).
// Khách 3 chi nhánh → tạo mẫu ở hồ sơ khách (tab "Đơn mẫu") → /pos Đơn sỉ: Theo mẫu, tìm "CN01" + chọn tất cả → 1 tab 3 chi nhánh,
// đổi chi nhánh thấy đúng đơn, quay lại thấy đơn cũ, tải lại không mất, Dạng lưới sửa ô → Lưu tất cả (batch) → kiểm 3 đơn đúng dòng + in phiếu giao.
// Các bước cuối (Lưu thành mẫu từ đơn đang soạn, 390px) vẫn chạy trên màn Đơn sỉ cũ /b2b-orders/moi.
// Dựng DB:  npm run build && bash scripts/e2e-db.sh .wrangler/e-donmau 9871
// Chạy:     BASE=http://localhost:9871 SHOT_DIR=/đường/dẫn/ảnh node e2e/don-mau.mjs   (SHOTS=0 để bỏ chụp ảnh)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9871";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? "/tmp/don-mau-shots";
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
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
    if (r.status() === 401 && /\/api\/auth\/me$/.test(u.pathname)) return;
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}
const browser = await chromium.launch();
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  watch(page, who);
  return { ctx, page };
}
const shot = async (page, name, full = false) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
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
const dlg = (page) => page.getByRole("dialog").last();
/** Ô số lượng của lưới hàng × chi nhánh (aria-label "<hàng> — <chi nhánh>"). */
const cell = (page, prod, br) => page.getByRole("textbox", { name: `${prod} — ${br}`, exact: true });

try {
  step("Dựng dữ liệu: 3 hàng có giá + tồn, khách 3 chi nhánh");
  const d = await newPage(desktop, "desktop");
  await login(d.page, OWNER.u, OWNER.p);
  const mk = async (name, price) => {
    const p = await apiPost(d.ctx, "/products", { sku: "DM-" + Math.random().toString(36).slice(2, 8).toUpperCase(), name, baseUnit: "kg", sellByWeight: true, units: [] });
    await apiPost(d.ctx, "/prices/bulk", { priceListId: 1, items: [{ productId: p.id, unitPrice: price }] });
    return p;
  };
  const A = await mk(`Cải ngọt ${RUN}`, 20000);
  const B = await mk(`Cà chua ${RUN}`, 30000);
  const C = await mk(`Hành lá ${RUN}`, 50000);
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await apiPost(d.ctx, "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const p of [A, B, C]) await apiPost(d.ctx, `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: "kg", qty: 200, unitCost: 10000, expiresAt: exp });
  await apiPost(d.ctx, `/stock-docs/${doc.id}/post`, {});
  const cu = await apiPost(d.ctx, "/customers", {
    name: `Chuỗi bếp Mẫu ${RUN}`, type: "b2b", customerGroupId: 1, creditLimit: 80_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Anh Tùng", phone: "0909111222", isReceiver: true }],
    addresses: [{ label: "Bếp Quận 1", address: "1 Lê Lợi", isDefault: true }, { label: "Bếp Quận 3", address: "3 Võ Văn Tần" }, { label: "Bếp Thủ Đức", address: "9 Võ Văn Ngân" }],
  });
  const brs = cu.addresses;
  assert(brs.every((b) => /-CN0\d$/.test(b.code ?? "")), `chi nhánh có mã ${brs.map((b) => b.code).join(", ")}`);
  const [Q1, Q3, TD] = brs.map((b) => b.label);

  step("Hồ sơ khách → tab Đơn mẫu → Tạo mẫu (3 hàng, Hành lá mặc định 2 kg)");
  await go(d.page, `/khach-hang/${cu.id}`);
  await d.page.getByRole("button", { name: "Đơn mẫu", exact: true }).click();
  await d.page.getByRole("heading", { name: "Chưa có đơn mẫu" }).waitFor();
  await d.page.getByRole("button", { name: "Tạo mẫu" }).click();
  const ed = dlg(d.page);
  await ed.getByLabel("Tên mẫu").fill("Đơn hằng ngày");
  for (const p of [A, B, C]) {
    await ed.getByRole("combobox", { name: "Thêm hàng vào mẫu" }).fill(p.name);
    await d.page.getByRole("option", { name: new RegExp(p.name) }).first().click();
    await ed.getByText(p.name, { exact: true }).waitFor();
  }
  await ed.getByLabel(`Số lượng mặc định ${C.name}`).fill("2");
  await shot(d.page, "01-1440-sua-mau.png");
  await ed.getByRole("button", { name: "Lưu mẫu" }).click();
  await d.page.getByRole("cell", { name: "Đơn hằng ngày" }).first().waitFor();
  const tpls = await apiGet(d.ctx, `/b2b/customers/${cu.id}/templates`);
  assert(tpls.items.length === 1 && tpls.items[0].lineCount === 3, "mẫu đã lưu với 3 hàng");
  await shot(d.page, "02-1440-quan-ly-mau.png");

  step("Bán hàng 1 luồng → Theo mẫu: tìm \"CN01\" + Enter, rồi Chọn tất cả (không cần mở ca)");
  const stripBtn = (code) => d.page.getByTestId("pos-branch-strip").getByRole("tab", { name: new RegExp(code) });
  await apiPost(d.ctx, "/settings", { settings: { "pos.retail_credit_enabled": 1 } }).catch(async () => {
    await d.ctx.request.put(BASE + "/api/v1/settings", { headers: hdr, data: { settings: { "pos.retail_credit_enabled": 1 } } });
  });
  await go(d.page, `/pos?customerId=${cu.id}`);
  await d.page.getByLabel("Tìm sản phẩm").waitFor();
  await d.page.getByTestId("pos-si-mau").click();
  const dm = dlg(d.page);
  await dm.getByText("Đơn hằng ngày", { exact: true }).waitFor();
  await dm.getByRole("textbox", { name: "Tìm chi nhánh" }).fill("cn01");
  await dm.getByRole("checkbox", { name: `${brs[0].code} · ${Q1}` }).waitFor();
  assert((await dm.getByRole("checkbox").count()) === 1, "gõ \"cn01\" chỉ còn chi nhánh CN01");
  await dm.getByRole("textbox", { name: "Tìm chi nhánh" }).press("Enter");
  await dm.getByText("1 chi nhánh đã chọn").waitFor();
  ok("Enter chọn chi nhánh duy nhất khớp");
  await dm.getByRole("button", { name: "Chọn tất cả" }).click();
  await dm.getByText("3 chi nhánh đã chọn").waitFor();
  await shot(d.page, "03-1440-chon-mau-chi-nhanh.png");
  await dm.getByRole("button", { name: "Mở 3 chi nhánh" }).click();
  await dm.waitFor({ state: "detached" });

  step("MỘT tab, 3 chi nhánh: dải chi nhánh + lưới hàng × chi nhánh tự mở");
  await d.page.getByTestId("pos-branch-strip").waitFor();
  assert((await d.page.getByTestId("pos-tabs").getByRole("tab").count()) === 1, "vẫn chỉ MỘT tab hoá đơn (không mở 3 tab)");
  assert((await d.page.getByTestId("pos-branch-strip").getByRole("tab").count()) === 3, "dải có 3 chi nhánh");
  assert((await stripBtn("CN01").getAttribute("aria-selected")) === "true", "chi nhánh đầu (CN01) đang xem");
  await cell(d.page, A.name, Q1).waitFor();
  assert((await cell(d.page, C.name, Q3).inputValue()) === "2", "SL mặc định của mẫu điền sẵn (Hành lá 2)");
  assert((await cell(d.page, A.name, Q1).inputValue()) === "", "hàng không có SL mặc định để trống");
  await shot(d.page, "04-1440-theo-mau-luoi.png");
  // gõ Cải ngọt ở CN01 = 2, rồi về bảng hàng
  await cell(d.page, A.name, Q1).fill("2");
  await d.page.getByTestId("pos-branch-grid").click(); // Về bảng hàng
  await d.page.getByLabel(`Số lượng ${A.name}`).waitFor();

  step("Đổi chi nhánh thấy đúng đơn; quay lại chi nhánh 1 thấy đơn cũ");
  assert((await d.page.getByLabel(`Số lượng ${A.name}`).inputValue()) === "2", "CN01: Cải ngọt = 2");
  await stripBtn("CN02").click();
  assert((await stripBtn("CN02").getAttribute("aria-selected")) === "true", "đang xem CN02");
  assert((await d.page.getByLabel(`Số lượng ${A.name}`).inputValue()) === "0", "CN02: Cải ngọt chưa có số lượng (đơn riêng của chi nhánh)");
  assert((await d.page.getByLabel(`Số lượng ${C.name}`).inputValue()) === "2", "CN02: Hành lá = 2 (mặc định mẫu)");
  const qa = d.page.getByLabel(`Số lượng ${A.name}`);
  await qa.fill("3,5"); await qa.press("Tab");
  await shot(d.page, "05-1440-doi-chi-nhanh.png");
  await stripBtn("CN01").click();
  assert((await d.page.getByLabel(`Số lượng ${A.name}`).inputValue()) === "2", "quay lại CN01 vẫn thấy đơn cũ (Cải ngọt 2)");
  await d.page.reload(); await d.page.locator("#main").waitFor();
  await d.page.getByTestId("pos-branch-strip").waitFor();
  await stripBtn("CN02").click();
  const sauTai = await d.page.getByLabel(`Số lượng ${A.name}`).inputValue();
  assert(sauTai === "3.5" || sauTai === "3,5", `tải lại trang: đơn các chi nhánh không mất (CN02 Cải ngọt 3.5, thấy "${sauTai}")`);

  step("Dạng lưới sửa trực tiếp: gõ bằng bàn phím, để trống vài ô");
  await d.page.getByTestId("pos-branch-grid").click(); // Dạng lưới
  await cell(d.page, A.name, Q1).waitFor();
  assert((await cell(d.page, A.name, Q3).inputValue()) === "3.5" || (await cell(d.page, A.name, Q3).inputValue()) === "3,5", "lưới thấy Cải ngọt CN02 = 3,5");
  await cell(d.page, B.name, Q1).fill("1");
  await cell(d.page, B.name, TD).fill("4");
  await cell(d.page, C.name, TD).fill(""); // Thủ Đức không lấy hành
  await cell(d.page, A.name, Q1).click();
  await d.page.keyboard.press("Enter"); // xuống Cà chua cùng cột
  assert(await cell(d.page, B.name, Q1).evaluate((el) => el === document.activeElement), "Enter đưa con trỏ xuống dòng dưới cùng cột");
  await shot(d.page, "06-1440-luoi-hang-chi-nhanh.png");
  assert(/Chốt 3 chi nhánh/.test(await d.page.getByTestId("pos-batch-box").innerText()), "panel hiện tổng cả 3 chi nhánh");

  step("Hoàn tất & ghi nợ tất cả (3 chi nhánh) → 1 bước qua POST /pos/orders/batch; kiểm 3 hoá đơn + in A4 hàng loạt");
  await d.page.getByTestId("pos-batch-pay").click();
  const resDlg = d.page.getByTestId("pos-batch-result");
  await resDlg.waitFor();
  await shot(d.page, "07-1440-sau-chot-tat-ca.png");
  const list = (await apiGet(d.ctx, `/orders?customerId=${cu.id}&kind=sale&limit=10`)).items;
  assert(list.length === 3 && list.every((x) => x.status === "completed"), "tạo đúng 3 hoá đơn hoàn tất ngay 1 bước");
  const want = { [brs[0].id]: { [A.id]: 2, [B.id]: 1, [C.id]: 2 }, [brs[1].id]: { [A.id]: 3.5, [C.id]: 2 }, [brs[2].id]: { [B.id]: 4 } };
  for (const o of list) {
    const full = await apiGet(d.ctx, `/orders/${o.id}`);
    const got = Object.fromEntries(full.lines.map((l) => [l.product_id ?? l.productId, (l.qty_milli ?? l.qtyMilli) / 1000]));
    const aid = full.address?.id ?? full.address_id;
    const exp = want[aid];
    assert(JSON.stringify(Object.keys(got).sort()) === JSON.stringify(Object.keys(exp).sort()) && Object.entries(exp).every(([k, v]) => Math.abs(got[k] - v) < 1e-9),
      `${full.code} (${full.address?.label ?? aid}): ${JSON.stringify(got)}`);
  }
  const pdf = d.page.waitForResponse((r) => r.url().includes("/orders/print"));
  await d.page.getByTestId("pos-batch-print").click();
  const pr = await pdf;
  assert(pr.status() === 200 && (pr.headers()["content-type"] ?? "").includes("pdf"), "In tất cả 3 hoá đơn A4 trả PDF");
  await d.page.getByRole("button", { name: "Đơn mới" }).click();
  assert((await d.page.getByTestId("pos-branch-strip").count()) === 0, "chốt xong: giỏ đã đóng, không còn dải chi nhánh");
  const left = await d.page.evaluate(() => localStorage.getItem("hm_pos_tabs"));
  assert(!/byBranch/.test(left ?? ""), "localStorage không còn đơn chi nhánh nào chờ lưu");

  step("Lưu thành mẫu từ đơn đang soạn (chế độ tìm từng món)");
  await go(d.page, `/b2b-orders/moi?customerId=${cu.id}&manCu=1`);
  { // bảng hàng của khách tải xong mới tự chuyển "Nhập theo bảng" → chờ rồi mới chuyển (như b2b.mjs)
    const bang = d.page.getByRole("radio", { name: "Nhập theo bảng" }), tim = d.page.getByRole("radio", { name: "Tìm từng món" });
    await tim.waitFor();
    for (let i = 0; i < 30 && !(await bang.isChecked()); i++) await d.page.waitForTimeout(200);
    if (!(await tim.isChecked())) await tim.click();
    for (let i = 0; i < 25 && !(await tim.isChecked()); i++) await d.page.waitForTimeout(200);
  }
  await d.page.getByLabel("Tìm hàng").first().fill(A.name);
  await d.page.getByRole("option", { name: new RegExp(A.name) }).first().click();
  const q = d.page.locator("[data-ds-qty] input").first();
  await q.click(); await d.page.keyboard.press("Control+A"); await d.page.keyboard.type("5"); await d.page.keyboard.press("Tab");
  await shot(d.page, "06-1440-luu-thanh-mau.png");
  await d.page.getByRole("button", { name: "Lưu thành mẫu" }).click();
  const sm = dlg(d.page);
  await sm.getByLabel("Tên mẫu").fill("Chỉ cải");
  await sm.getByRole("checkbox", { name: /Giữ số lượng/ }).check();
  await sm.getByRole("button", { name: "Lưu mẫu" }).click();
  await d.page.getByText(/Đã lưu mẫu “Chỉ cải”/).waitFor();
  const t2 = (await apiGet(d.ctx, `/b2b/customers/${cu.id}/templates`)).items.find((t) => t.name === "Chỉ cải");
  const t2d = await apiGet(d.ctx, `/b2b/customers/${cu.id}/templates/${t2.id}`);
  assert(t2d.lines.length === 1 && t2d.lines[0].productId === A.id && t2d.lines[0].defaultQty === 5, "mẫu mới có Cải ngọt, SL mặc định 5");

  step("390px: Đặt theo mẫu từ menu Nhập nhanh, lưới cuộn ngang, quản lý mẫu");
  const m = await newPage(mobile, "mobile");
  await login(m.page, OWNER.u, OWNER.p);
  await go(m.page, `/b2b-orders/moi?customerId=${cu.id}&manCu=1`);
  await m.page.getByRole("button", { name: "Nhập nhanh" }).click();
  await m.page.getByRole("button", { name: "Đặt theo mẫu · nhiều chi nhánh" }).click();
  const mm = dlg(m.page);
  await mm.getByRole("radio", { name: /Đơn hằng ngày/ }).check();
  await mm.getByRole("button", { name: "Chọn tất cả" }).click();
  await shot(m.page, "10-390-chon-mau-chi-nhanh.png");
  await mm.getByRole("button", { name: "Mở 3 chi nhánh" }).click();
  await cell(m.page, A.name, Q1).waitFor();
  await cell(m.page, A.name, Q1).fill("1");
  await shot(m.page, "11-390-luoi-hang-chi-nhanh.png");
  const sw = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `trang không tràn ngang (${sw.sw} ≤ ${sw.iw}); lưới tự cuộn trong khung`);
  await go(m.page, `/khach-hang/${cu.id}`);
  await m.page.getByRole("button", { name: "Đơn mẫu", exact: true }).click();
  await m.page.getByText("Đơn hằng ngày").first().waitFor();
  await shot(m.page, "12-390-quan-ly-mau.png", true);
} catch (e) {
  fail("Lỗi: " + e.message);
  if (SHOTS) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(DIR, "loi.png") }).catch(() => {});
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nE2E don-mau: đạt.");
