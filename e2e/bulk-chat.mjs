// E2E Nhập đơn hàng loạt — chế độ TIN NHẮN CHAT + thẻ Quy chuẩn tên gọi.
// Dựng DB:  npm run build && bash scripts/e2e-db.sh .wrangler/e-bchat 9311
// Chạy:     BASE=http://localhost:9311 SHOT_DIR=<thư mục ảnh> node e2e/bulk-chat.mjs   (SHOTS=0 để bỏ chụp ảnh)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9311";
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
const desktop = { viewport: { width: 1440, height: 900 }, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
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
const noOverflow = async (page, what) => {
  const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(w.sw <= w.iw + 1, `${what}: không tràn ngang (${w.sw} ≤ ${w.iw})`);
};
const CUST = "Quán Bún Chả Hàng Mành";
const MSG = "Chị ơi\nBún : 1,5kg\nĐậu : 6 bìa\nXả : 1kg\nTáo : 2kg\nBạc hà : 3 lạng\nCải chip : 3kg\nRau ngọt : 1 bó\nMai giao sớm nhé";
const pickCustomer = async (page) => {
  await page.getByPlaceholder("Gõ tên, mã hoặc SĐT khách…").fill("Hàng Mành");
  await page.getByRole("option", { name: new RegExp(CUST) }).click();
};

try {
  step("Chủ đăng nhập (1440x900) + dữ liệu mẫu qua API");
  const o = await newPage(desktop, "owner");
  await login(o.page);
  const mk = async (name, baseUnit, price) => {
    const p = await apiPost(o.ctx, "/products", { sku: "E2E-" + Math.random().toString(36).slice(2, 8).toUpperCase(), name, baseUnit, sellByWeight: baseUnit === "kg", units: [] });
    await apiPost(o.ctx, "/prices/bulk", { priceListId: 1, items: [{ productId: p.id, unitPrice: price }] });
    return p;
  };
  const bun = await mk("Bún tươi", "kg", 18000);
  const dau = await mk("Đậu phụ", "bia", 5000);
  const sa = await mk("Sả cây", "kg", 25000);
  const gala = await mk("Táo Gala", "kg", 90000);
  const bacha = await mk("Bạc hà", "kg", 40000);
  await apiPost(o.ctx, "/bulk-import/dictionary", { productId: sa.id, alias: "xả" });
  const cu = await apiPost(o.ctx, "/customers", { name: CUST, type: "b2b", customerGroupId: 3, creditLimit: 50_000_000, paymentTermsDays: 15, contacts: [{ name: "Chị Mành", phone: "0909000111", isReceiver: true }], addresses: [{ label: "Quán", address: "1 Lê Lợi", isDefault: true }] });
  ok(`khách ${cu.code}, 5 sản phẩm, từ điển "xả"`);

  step("Màn Đơn sỉ → nút \"Nhập hàng loạt\" → khung màn có 4 thẻ");
  await go(o.page, "/b2b-orders");
  await o.page.getByRole("button", { name: "Nhập hàng loạt" }).click();
  await o.page.getByRole("menuitem", { name: "Từ tin nhắn Zalo" }).click();
  await o.page.waitForURL(/\/b2b-orders\/bulk(\?|$)/);
  for (const t of ["Nhập đơn", "Quy chuẩn tên gọi", "Mẫu bảng khách", "Lô đã nhập"]) await o.page.getByRole("button", { name: new RegExp("^" + t) }).waitFor();
  ok("4 thẻ: Nhập đơn · Quy chuẩn tên gọi · Mẫu bảng khách · Lô đã nhập");
  await o.page.getByText("Chọn khách sỉ để bắt đầu").waitFor();
  await pickCustomer(o.page);
  await o.page.getByRole("button", { name: "Dán từ Excel" }).click();
  await o.page.getByLabel("Bảng dán từ Excel").waitFor();
  ok("nguồn \"Dán từ Excel\" là ô dán bảng nhiều chi nhánh (SheetMode)");
  await o.page.getByRole("button", { name: "Ảnh bảng" }).click();
  assert(await o.page.getByText("Kéo ảnh bảng vào đây").isVisible(), "nguồn \"Ảnh bảng\" hiện vùng tải ảnh");
  await o.page.getByRole("button", { name: "Tin nhắn Zalo" }).click();
  await shot(o.page, "01-khung-man-1440.png");

  step("Dán tin nhắn → đọc → xử lý dòng \"Táo\" (chọn) và \"Cải chip\" (tạo nhanh SP)");
  await o.page.getByLabel("Tin nhắn của khách").fill(MSG);
  await o.page.getByRole("button", { name: "Đọc tin nhắn" }).click();
  await o.page.getByTestId("bk-summary").waitFor();
  const sum = await o.page.getByTestId("bk-summary").innerText();
  assert(/^7 dòng/.test(sum), `đọc được 7 dòng hàng, câu chào đi vào ghi chú (${sum})`);
  assert((await o.page.getByLabel("Ghi chú đơn").inputValue()).includes("Mai giao sớm nhé"), "câu chào/dặn nằm ở ghi chú đơn");
  const bar = o.page.getByRole("region", { name: "Tóm tắt đơn" });
  assert(await bar.getByRole("button", { name: "Tạo đơn" }).isDisabled(), "còn dòng cần xử lý → nút Tạo đơn bị khoá");
  const xa = o.page.getByRole("row").filter({ hasText: "Xả : 1kg" });
  await xa.getByText("Sả cây").first().waitFor();
  ok("\"Xả\" tự khớp nhờ từ điển → Sả cây");
  await shot(o.page, "02-doc-tin-nhan-1440.png", true);
  const dauRow = o.page.getByRole("row").filter({ hasText: "Đậu : 6 bìa" });
  await dauRow.getByRole("button", { name: "Đậu phụ" }).click();
  await dauRow.getByText("30,000").first().waitFor();
  ok("\"Đậu\" cần chọn (Đậu phụ / Dâu tây…) → chọn Đậu phụ: 6 bìa × 5.000 = 30.000");
  const tao = o.page.getByRole("row").filter({ hasText: "Táo : 2kg" });
  await tao.getByRole("button", { name: "Táo Gala" }).click();
  await tao.getByText("180,000").first().waitFor();
  ok("chọn Táo Gala → 2kg × 90.000 = 180.000");
  const chip = o.page.getByRole("row").filter({ hasText: "Cải chip : 3kg" });
  await chip.getByRole("button", { name: /Tạo nhanh|\+ Tạo SP/ }).click(); // "Tạo nhanh …" (thiếu SP) hoặc "+ Tạo SP …" (có gợi ý gần giống)
  const qp = o.page.getByTestId("quick-product");
  await qp.getByLabel("Tên chuẩn").fill("Cải chíp");
  await qp.getByLabel(/^Giá sỉ/).fill("12000");
  await qp.getByLabel(/^Giá sỉ/).blur();
  await shot(o.page, "03-tao-nhanh-sp-1440.png");
  await qp.getByRole("button", { name: "Tạo & chọn" }).click();
  await chip.getByText("36,000").first().waitFor();
  ok("tạo nhanh SP \"Cải chíp\" giá 12.000 → 3kg = 36.000");
  // Rau ngọt: chưa có SP, bỏ dòng (sẽ vào "Tên chưa nhận ra")
  await o.page.getByRole("row").filter({ hasText: "Rau ngọt : 1 bó" }).getByRole("button", { name: "Bỏ dòng" }).click();
  await bar.getByText("Xong").waitFor();
  ok("hết việc → thanh dưới báo \"Xong\"");
  await shot(o.page, "04-san-sang-tao-don-1440.png", true);
  await bar.getByRole("button", { name: "Tạo đơn" }).click();
  await o.page.waitForURL(/\/orders\?open=\d+/);
  const oid = Number(new URL(o.page.url()).searchParams.get("open"));
  const od = await apiGet(o.ctx, `/orders/${oid}`);
  assert(od.lines.length === 6 && od.note?.includes("Mai giao"), `hoá đơn tạo qua luồng bán 1 bước: ${od.code}, 6 dòng, có ghi chú`);
  const tong = od.lines.reduce((s, l) => s + l.line_total - (l.vat_amount ?? 0), 0);
  assert(tong === 27000 + 30000 + 25000 + 180000 + 12000 + 36000 && od.subtotal === tong, `tiền hàng đúng bảng giá (${tong}), tổng gồm thuế = ${od.total}`);

  step("Tên riêng theo khách đã nhớ; tên chưa nhận ra đã gom");
  const al = (await apiGet(o.ctx, `/bulk-import/customer-aliases?customerId=${cu.id}`)).items.map((a) => a.aliasNorm).sort();
  assert(al.join() === "cai chip,dau,tao", `nhớ tên riêng: ${al.join()}`);
  const um = (await apiGet(o.ctx, "/bulk-import/unmatched")).items.map((u) => u.nameNorm);
  assert(um.includes("rau ngot") && um.includes("cai chip") && um.includes("tao"), `gom tên chưa nhận ra: ${um.join(", ")}`);

  step("Lần 2 cùng khách: dán lại → tự khớp, không còn gì phải chọn");
  await go(o.page, "/b2b-orders/bulk");
  await pickCustomer(o.page);
  await o.page.getByLabel("Tin nhắn của khách").fill("Táo : 2kg\nCải chip : 1kg");
  await o.page.getByRole("button", { name: "Đọc tin nhắn" }).click();
  await o.page.getByTestId("bk-summary").waitFor();
  assert(/^2 dòng · 2 khớp$/.test(await o.page.getByTestId("bk-summary").innerText()), "2 dòng · 2 khớp (tên riêng theo khách)");
  const bar2 = o.page.getByRole("region", { name: "Tóm tắt đơn" });
  assert(await bar2.getByRole("button", { name: "Tạo đơn" }).isEnabled(), "không còn dòng cần xử lý → Tạo đơn bấm được");
  await o.page.getByRole("row").filter({ hasText: "Táo : 2kg" }).getByText("tên riêng của khách").waitFor();
  await shot(o.page, "05-lan-2-tu-khop-1440.png");

  step("Thẻ Quy chuẩn tên gọi: ghép tên chưa nhận ra, từ điển, thử nhận dạng, quy tắc");
  await o.page.getByRole("button", { name: /^Quy chuẩn tên gọi/ }).click();
  const item = o.page.getByTestId("unmatched-item").filter({ hasText: "rau ngot" }).or(o.page.getByTestId("unmatched-item").filter({ hasText: "Rau ngọt" })).first();
  await item.waitFor();
  await shot(o.page, "06-quy-chuan-chua-nhan-ra-1440.png", true);
  const pre = (await apiGet(o.ctx, "/bulk-import/summary")).unmatched;
  await item.getByRole("button", { name: /Ghép vào SP|Khác|Chọn/ }).click();
  await o.page.getByLabel("Tìm hàng", { exact: true }).fill("Bún");
  await o.page.getByRole("button", { name: "Chọn Bún tươi" }).first().click().catch(async () => { await o.page.getByText("Bún tươi").first().click(); });
  await o.page.waitForTimeout(600);
  const post = (await apiGet(o.ctx, "/bulk-import/summary")).unmatched;
  assert(post === pre - 1, `ghép "Rau ngọt" vào Bún tươi → số tên chờ ${pre} → ${post}`);
  const m = await apiPost(o.ctx, "/bulk-import/match", { names: ["rau ngọt"] });
  assert(m.items[0].status === "ok" && m.items[0].via === "alias", "tên đã ghép vào từ điển chung");
  await o.page.getByRole("radio", { name: /^Từ điển/ }).click();
  await o.page.getByTestId("dict-item").first().waitFor();
  await o.page.getByRole("textbox", { name: "Tìm trong từ điển" }).fill("sả");
  await o.page.getByTestId("dict-item").filter({ hasText: "Sả cây" }).getByText("xả").first().waitFor();
  ok("từ điển hiện chip \"xả\" cho Sả cây");
  await o.page.getByTestId("dict-item").filter({ hasText: "Sả cây" }).getByRole("button", { name: "+ thêm" }).click();
  await o.page.getByLabel("Tên gọi mới").fill("sả tươi");
  await o.page.getByRole("button", { name: "Thêm", exact: true }).click();
  await o.page.getByTestId("dict-item").filter({ hasText: "Sả cây" }).getByText("sả tươi").waitFor();
  ok("thêm tên gọi \"sả tươi\" bằng chip + thêm");
  await o.page.getByRole("textbox", { name: "Tìm trong từ điển" }).fill("");
  await o.page.getByLabel("Gõ một dòng khách nhắn").fill("cải bắp 3 kí");
  await o.page.getByTestId("try-result").getByText(/Chưa nhận ra|Cần chọn|Bắp/).first().waitFor();
  await o.page.getByLabel("Gõ một dòng khách nhắn").fill("xả 3 lạng");
  await o.page.getByTestId("try-result").getByText(/Sả cây · 0\.3 kg/).waitFor();
  ok("Thử nhận dạng: \"xả 3 lạng\" → Sả cây · 0,3 kg, kèm lý do khớp");
  const sw = o.page.getByRole("switch", { name: "Đảo thứ tự từ" });
  assert(await sw.isChecked(), "4 công tắc quy tắc tự hiểu, đang bật");
  await sw.uncheck();
  await o.page.waitForTimeout(500);
  assert((await apiGet(o.ctx, "/bulk-import/rules")).reorder === false, "tắt \"Đảo thứ tự từ\" lưu được");
  await sw.check();
  await o.page.getByRole("radio", { name: /^Tên riêng theo khách/ }).click();
  await o.page.getByText("“Táo”").first().waitFor();
  await shot(o.page, "07-quy-chuan-ten-rieng-1440.png", true);
  await o.page.getByRole("button", { name: "Dùng chung" }).first().click();
  await o.page.waitForTimeout(500);
  ok("nâng tên riêng lên dùng chung");
  await o.page.getByRole("radio", { name: /^Từ điển/ }).click();
  await shot(o.page, "08-quy-chuan-tu-dien-1440.png", true);

  step("Điện thoại 390px (iPhone 13): khung màn, đọc tin nhắn, thẻ Quy chuẩn — không tràn ngang");
  const mb = await newPage(mobile, "mobile");
  await login(mb.page);
  await go(mb.page, "/b2b-orders/bulk");
  await pickCustomer(mb.page);
  await mb.page.getByLabel("Tin nhắn của khách").fill(MSG.replace("Xả", "Xã"));
  await mb.page.getByRole("button", { name: "Đọc tin nhắn" }).click();
  await mb.page.getByTestId("bk-summary").waitFor();
  await noOverflow(mb.page, "màn nhập đơn (di động)");
  await shot(mb.page, "10-di-dong-nhap-don.png", true);
  await mb.page.evaluate(() => window.scrollTo(0, 0));
  await shot(mb.page, "11-di-dong-dau-trang.png");
  await mb.page.evaluate(() => window.scrollTo(0, 700));
  await shot(mb.page, "11b-di-dong-giua-trang-thanh-dinh-day.png");
  await mb.page.getByRole("button", { name: /^Quy chuẩn tên gọi/ }).click();
  await mb.page.getByTestId("naming-tab").waitFor();
  await noOverflow(mb.page, "thẻ Quy chuẩn (di động)");
  await shot(mb.page, "12-di-dong-quy-chuan.png", true);
  await mb.page.getByRole("radio", { name: /^Từ điển/ }).click();
  await mb.page.getByTestId("dict-item").first().waitFor();
  await noOverflow(mb.page, "từ điển (di động)");
  await shot(mb.page, "13-di-dong-tu-dien.png", true);
  await mb.page.getByRole("radio", { name: /^Tên riêng theo khách/ }).click();
  await noOverflow(mb.page, "tên riêng theo khách (di động)");
  await shot(mb.page, "14-di-dong-ten-rieng.png", true);
} catch (e) {
  fail("DỪNG: " + e.message);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi:\n- ` + failures.join("\n- ")); process.exit(1); }
console.log("\nE2E bulk-chat: TẤT CẢ ĐẠT");
