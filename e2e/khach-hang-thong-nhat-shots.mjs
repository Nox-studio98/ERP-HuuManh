// Ảnh PR 4a "Bỏ phân biệt lẻ/sỉ": danh sách một loại, biểu mẫu thống nhất, hồ sơ chung, xoá khách (có lịch sử → Ngừng / Ẩn danh), 1440 và 390.
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-pr4a 9961
// Chạy:     BASE=http://localhost:9961 node e2e/khach-hang-thong-nhat-shots.mjs   (SHOT_DIR mặc định docs/screenshots)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9961";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(DIR, { recursive: true });
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
async function newPage(w, h, mobile = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`console.error: ${m.text()}`); });
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const api = async (ctx, method, path, data) => {
  const r = await ctx.request.fetch(BASE + "/api/v1" + path, { method, headers: hdr, data });
  if (!r.ok()) throw new Error(`${method} ${path} ${r.status()} ${await r.text()}`);
  return r.json();
};
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); await page.waitForTimeout(900); };
const shot = async (page, name) => {
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(DIR, name) });
  console.log("  ảnh " + name);
};
const noOverflow = async (page, what) => {
  const sw = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `${what}: không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
};

try {
  const d = await newPage(1440, 900);
  // ---- dữ liệu: khách chỉ có tên + SĐT, khách có MST + chi nhánh, khách có hạn mức ----
  const run = String(Date.now()).slice(-5);
  const quan = await api(d.ctx, "POST", "/customers", {
    name: "Chuỗi Bếp Ăn Hoà Bình", phone: `09${run}1234`.slice(0, 10), taxCode: `0309${run}87`.slice(0, 10), billingAddress: "88 Láng Hạ, Đống Đa, Hà Nội", email: "ketoan@bephoabinh.vn",
    creditLimit: 30_000_000, paymentTermsDays: 15, honorific: "anh",
    contacts: [{ name: "Chị Hạnh kế toán", phone: "0912000111", role: "Kế toán" }, { name: "Anh Tùng thủ kho", phone: "0912000222", isReceiver: true }],
    addresses: [{ label: "Bếp trung tâm Láng", address: "88 Láng Hạ, Đống Đa", isDefault: true, receiverContactIndex: 1 }, { label: "Bếp Cầu Giấy", address: "12 Trần Thái Tông, Cầu Giấy", receiverContactIndex: 1 }],
  });
  const mai = await api(d.ctx, "POST", "/customers", { name: "Chị Mai Hàng Bông", phone: `08${run}5678`.slice(0, 10), birthday: "1988-04-12", gender: "female", area: "Hoàn Kiếm" });
  const nham = await api(d.ctx, "POST", "/customers", { name: "Khách tạo nhầm", phone: `07${run}0000`.slice(0, 10) });
  assert(/^KH-/.test(quan.code) && /^KH-/.test(mai.code), `khách mới mang mã KH- (${quan.code}, ${mai.code})`);
  // khách có lịch sử để thử xoá: cộng điểm (sổ điểm là lịch sử, không xoá được)
  await api(d.ctx, "POST", `/customers/${mai.id}/loyalty/adjust`, { points: 120, note: "Điểm đầu kỳ chuyển từ sổ tay" });
  const top = mai;

  // ---- danh sách 1440 ----
  await go(d.page, "/khach-hang");
  await d.page.getByText("Đặc điểm").first().waitFor();
  assert((await d.page.getByText("Loại khách", { exact: true }).count()) === 0, "không còn bộ lọc Loại khách");
  await shot(d.page, "khach-hang-list-1440.png");
  await noOverflow(d.page, "danh sách 1440");
  await d.page.locator("#main").getByText("Có mã số thuế", { exact: true }).nth(1).click();
  await d.page.getByText(quan.code, { exact: true }).waitFor();
  assert(/mst=1/.test(d.page.url()), "lọc Có MST ghi vào URL");
  await d.page.locator("#main").getByText("Có mã số thuế", { exact: true }).nth(1).click();

  // ---- biểu mẫu 1440 ----
  await d.page.getByRole("button", { name: "Thêm khách hàng" }).first().click();
  {
    const x = d.page.getByRole("dialog");
    await x.getByLabel("Tên khách hàng").fill("Nhà hàng Sen Hồ Tây");
    await x.getByLabel("Số điện thoại").fill("0988123456");
    await x.getByText(/Thông tin thêm/).click();
    await x.getByLabel("Mã số thuế").fill("0101234567");
    await x.getByRole("button", { name: "Thêm chi nhánh" }).click();
    await x.getByLabel("Địa chỉ giao").fill("5 Lạc Long Quân, Tây Hồ");
    await x.getByLabel("Người nhận hàng").fill("Chị Lan");
    assert(await x.getByRole("button", { name: "Lưu", exact: true }).isEnabled(), "chỉ cần tên → Lưu bật");
    await shot(d.page, "khach-hang-form-1440.png");
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await d.page.waitForURL(/\/khach-hang\/\d+$/);
  ok("tạo khách có MST + chi nhánh → mở hồ sơ");

  // ---- hồ sơ 1440 ----
  await go(d.page, `/khach-hang/${quan.id}`);
  await d.page.getByRole("heading", { name: quan.name }).waitFor();
  const tabText = (await d.page.locator("#main").innerText()).replace(/\s+/g, " ");
  for (const t of ["Thông tin", "Chi nhánh", "Bảng giá", "Công nợ", "Điểm", "Lịch sử đơn"]) assert(tabText.includes(t), `hồ sơ có tab ${t}`);
  await shot(d.page, "khach-hang-detail-1440.png");
  await noOverflow(d.page, "hồ sơ 1440");
  await go(d.page, `/khach-hang/${mai.id}?tab=branches`);
  await d.page.getByRole("heading", { name: "Chưa có chi nhánh / địa chỉ giao" }).waitFor();
  ok("khách chỉ có tên + SĐT cũng có mục Chi nhánh");

  // ---- xoá: khách chưa có lịch sử → xoá được ----
  await go(d.page, `/khach-hang/${nham.id}`);
  await d.page.getByRole("button", { name: "Xoá khách hàng" }).click();
  await d.page.getByRole("dialog").getByRole("button", { name: "Xoá khách hàng" }).click();
  await d.page.waitForURL(/\/khach-hang$/);
  const gone = await d.ctx.request.fetch(BASE + `/api/v1/customers/${nham.id}`, { headers: hdr });
  assert(gone.status() === 404, "khách chưa có lịch sử đã bị xoá hẳn");
  // ---- xoá: khách có lịch sử → hai lựa chọn ----
  await go(d.page, `/khach-hang/${top.id}`);
  await d.page.getByRole("button", { name: "Xoá khách hàng" }).click();
  await d.page.getByRole("dialog").getByRole("button", { name: "Xoá khách hàng" }).click();
  await d.page.getByText("Không xoá được khách này").waitFor();
  assert(await d.page.getByRole("dialog").getByRole("button", { name: "Ngừng hoạt động" }).count() === 1, "có lịch sử → gợi ý Ngừng hoạt động");
  await shot(d.page, "khach-hang-xoa-1440.png");
  await d.ctx.close();

  // ---- 390 ----
  const m = await newPage(390, 844, true);
  await go(m.page, "/khach-hang");
  await m.page.getByRole("button", { name: /Có MST/ }).waitFor();
  await shot(m.page, "khach-hang-list-390.png");
  await noOverflow(m.page, "danh sách 390");
  await m.page.getByRole("button", { name: "Thêm khách hàng" }).last().click();
  {
    const x = m.page.getByRole("dialog");
    await x.getByLabel("Tên khách hàng").fill("Cô Hương chợ Hôm");
    await x.getByLabel("Số điện thoại").fill("0977111222");
    await x.getByText(/Thông tin thêm/).click();
    await m.page.waitForTimeout(400);
    await shot(m.page, "khach-hang-form-390.png");
    await m.page.keyboard.press("Escape");
  }
  await go(m.page, `/khach-hang/${quan.id}`);
  await m.page.getByRole("heading", { name: quan.name }).waitFor();
  await shot(m.page, "khach-hang-detail-390.png");
  await noOverflow(m.page, "hồ sơ 390");
  await go(m.page, `/khach-hang/${top.id}`);
  await m.page.getByRole("button", { name: "Thao tác khác" }).click(); // điện thoại: thao tác phụ gom vào menu
  await m.page.getByRole("menuitem", { name: "Xoá khách hàng" }).click();
  await m.page.getByRole("dialog").getByRole("button", { name: "Xoá khách hàng" }).click();
  await m.page.getByText("Không xoá được khách này").waitFor();
  await shot(m.page, "khach-hang-xoa-390.png");
  await m.ctx.close();
} catch (e) {
  fail(String(e?.stack ?? e));
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong");
