// E2E nhóm Hàng hoá / Giá / Kho (đối chiếu KiotViet, giao diện Astryx). Chạy trên DB MỚI:
//   AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-hh 9663
//   BASE=http://localhost:9663 SHOTS=1 OUT=<thư mục ảnh> node e2e/hang-hoa.mjs
// Biến: BASE, OWNER_USER / OWNER_PASS, SHOTS=0 bỏ chụp ảnh, OUT thư mục ảnh (mặc định docs/screenshots).
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8787";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(OUT, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };

const browser = await chromium.launch();
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", acceptDownloads: true };
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common };
const ctx = await browser.newContext(desktop);
const page = await ctx.newPage();
page.setDefaultTimeout(9000);
const allowed = [];
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`console.error: ${m.text()}`); });
page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
page.on("response", (r) => {
  const u = new URL(r.url());
  if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
  if (r.status() === 401 && /auth\/me$/.test(u.pathname)) return;
  const i = allowed.findIndex((a) => a.status === r.status() && a.re.test(u.pathname));
  if (i >= 0) { allowed.splice(i, 1); return; }
  fail(`${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
});
const allow = (status, re) => allowed.push({ status, re });
const api = async (method, path, body) => {
  const r = await ctx.request.fetch(BASE + "/api/v1" + path, { method, headers: hdr, data: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status(), body: t ? JSON.parse(t) : null };
};
const must = async (method, path, body) => { const r = await api(method, path, body); if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const go = async (path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
const goProducts = async () => { await go("/products"); await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill(RUN_TAG); await page.getByText(/Hiển thị \d+ hàng/).waitFor(); await page.waitForTimeout(500); };
const shot = async (name, p = page) => {
  if (!SHOTS) return;
  await p.locator(".toast").first().waitFor({ state: "detached", timeout: 7000 }).catch(() => {});
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(OUT, `hh-${name}.png`) });
};
const toastOk = (re) => page.locator(".toast").filter({ hasText: re }).first().waitFor();
const tab = (v) => page.locator(`[data-tab-value="${v}"]`);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const RUN_TAG = `HH-${RUN}`;
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString();

try {
  step("Đăng nhập chủ + dựng dữ liệu mẫu (rau củ quả: nhóm 2 cấp, lô, giá, bán, dịch vụ)");
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  const gRau = await must("POST", "/product-groups", { name: `Rau ăn lá ${RUN}` });
  const gCai = await must("POST", "/product-groups", { name: `Rau cải ${RUN}`, parentId: gRau.id });
  const gCu = await must("POST", "/product-groups", { name: `Củ quả ${RUN}` });
  const sup = await must("POST", "/suppliers", { name: `Vựa Đà Lạt ${RUN}` });
  const SP = [
    // [tên, nhóm, đơn vị, giá bán, giá vốn, SL (kg), HSD (ngày), xuất xứ, bán/ngày (kg)]
    ["Rau muống", gCai.id, "kg", 28000, 17000, 22, 2, "Củ Chi", 9],
    ["Cải ngọt", gCai.id, "kg", 32000, 20000, 30, 3, "Đà Lạt", 6],
    ["Xà lách búp", gRau.id, "kg", 45000, 29000, 12, 1, "Đà Lạt", 5],
    ["Cà chua", gCu.id, "kg", 36000, 22000, 40, 6, "Lâm Đồng", 4],
    ["Cà rốt", gCu.id, "kg", 30000, 18000, 55, 14, "Đà Lạt", 3],
    ["Khoai tây", gCu.id, "kg", 34000, 21000, 80, 30, "Đà Lạt", 2],
    ["Bí đỏ", gCu.id, "kg", 26000, 15000, 3, 10, "Long An", 1],
    ["Nấm rơm", gRau.id, "kg", 90000, 61000, 6, 2, "Long An", 2],
  ];
  const made = [];
  for (const [name, groupId, baseUnit, price, cost, q, hsd, origin, perDay] of SP) {
    const p = await must("POST", "/products", { sku: `HH-${RUN}-${made.length + 1}`, name, groupId, baseUnit, sellByWeight: true, origin, minStockMilli: 10000, shelfLifeDays: hsd });
    made.push({ ...p, name, price, cost, q, hsd, perDay });
  }
  const rc = await must("POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: sup.id, supplierRef: `NCC-${RUN}` });
  for (const p of made) await must("POST", `/stock-docs/${rc.id}/lines`, { productId: p.id, unit: "kg", qty: p.q, unitCost: p.cost, expiresAt: iso(p.hsd) });
  await must("POST", `/stock-docs/${rc.id}/post`);
  await must("POST", "/prices/bulk", { priceListId: 1, items: made.map((p) => ({ productId: p.id, unitPrice: p.price })), overrideMargin: true, note: "giá mẫu E2E" });
  // doanh số 14 ngày gần nhất (stock_moves 'sale') để tính "còn bán được": đi qua phiếu xuất dùng? Không có API trực tiếp → bán thật qua POS
  const shift = await api("POST", "/shifts/open", { openingCash: 500000 });
  if (shift.status < 300) {
    for (const p of made.slice(0, 5)) {
      const sub = p.price * p.perDay;
      const totalWithVat = sub + Math.round((sub * 500) / 10000);
      const r = await api("POST", "/pos/orders", { clientUuid: crypto.randomUUID(), lines: [{ productId: p.id, unit: "kg", qty: p.perDay }], payments: [{ method: "cash", amount: totalWithVat + 1000 }] });
      if (r.status >= 300) console.log("  (bán mẫu lỗi " + r.status + ")");
    }
  }
  const prods = Object.fromEntries(made.map((p) => [p.name, p]));
  ok(`đã dựng ${made.length} mặt hàng + 1 phiếu nhập + doanh số mẫu`);

  step("Danh sách hàng hoá: lọc trái, KPI, còn bán được, tìm kiếm");
  await goProducts();
  await page.locator("#main").getByRole("heading", { name: "Hàng hoá", level: 1 }).waitFor();
  await page.getByText("Rau muống").first().waitFor();
  await page.getByText("Bộ lọc").first().waitFor();
  ok("danh sách + cột lọc trái hiển thị");
  await shot("m1-danh-sach-1440");
  const r1 = await api("GET", `/products?q=${encodeURIComponent("Rau muống")}`);
  assert(r1.body.items.find((i) => i.sku === `HH-${RUN}-1`)?.daysCover != null, "API trả daysCover cho hàng có doanh số");
  await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill("Cải ngọt");
  await page.getByText("Cải ngọt").first().waitFor();
  assert(await page.getByText("Rau muống").count() === 0, "tìm kiếm thu hẹp danh sách");
  await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill("");
  await page.getByText("Rau muống").first().waitFor();
  await page.getByText("Dưới tồn tối thiểu").first().click();
  await page.getByText(`HH-${RUN}-7`).first().waitFor(); // Bí đỏ (hàng mẫu seed-rau cũng có tên trùng: định danh theo mã hàng của bộ test)
  assert(await page.getByText(`HH-${RUN}-6`).count() === 0, "KPI 'Dưới tồn tối thiểu' lọc đúng (Bí đỏ 3 kg)");
  await page.getByRole("button", { name: "Xoá lọc" }).first().click();
  await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill(RUN_TAG);
  await page.getByText(/Hiển thị \d+ hàng/).waitFor(); await page.waitForTimeout(500);

  step("Xem nhanh một hàng: 4 tab (Thông tin / Tồn kho / Lô – HSD / Thẻ kho)");
  await page.getByRole("button", { name: "Rau muống", exact: true }).click();
  await page.getByText("Mã vạch", { exact: true }).waitFor();
  ok("panel xem nhanh mở, tab Thông tin");
  await shot("m2-xem-nhanh-thong-tin-1440");
  await tab("stock").click();
  await page.getByText("Tổng khả dụng").waitFor();
  await tab("lots").click();
  await page.getByText(/HML\d+/).first().waitFor();
  await shot("m2-xem-nhanh-lo-hsd-1440");
  await tab("card").click();
  await page.getByText("Tồn đầu").waitFor();
  ok("tab Tồn kho, Lô – HSD, Thẻ kho có dữ liệu thật");
  await page.keyboard.press("Escape");

  step("Thêm Dịch vụ (phí giao hàng) rồi ngừng bán, xoá");
  await page.getByRole("button", { name: "Thêm mới" }).click();
  await page.getByRole("menuitem", { name: "Dịch vụ" }).click();
  await shot("m4-form-dich-vu-1440");
  await page.getByLabel("Tên dịch vụ (bắt buộc)").fill(`Phí giao hàng ${RUN}`);
  await page.getByRole("textbox", { name: "Giá bán (₫)" }).fill("15000");
  await page.getByRole("textbox", { name: "Giá bán (₫)" }).blur();
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await toastOk(/Đã lưu dịch vụ/);
  const sv = (await api("GET", `/products?q=${encodeURIComponent("Phí giao hàng " + RUN)}`)).body.items[0];
  assert(sv && sv.kind === "service" && sv.price === 15000, "dịch vụ được tạo kèm giá bán 15.000");
  await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill(`Phí giao hàng ${RUN}`);
  await page.getByRole("button", { name: `Phí giao hàng ${RUN}`, exact: true }).click();
  await page.getByRole("button", { name: "Thêm thao tác" }).click();
  await page.getByRole("menuitem", { name: "Ngừng bán" }).click();
  await shot("m6-ngung-ban-1440");
  await page.getByRole("button", { name: "Ngừng bán", exact: true }).last().click();
  await toastOk(/Đã ngừng bán/);
  assert((await api("GET", `/products/${sv.id}`)).body.active === false, "dịch vụ đã ngừng bán");
  await must("POST", `/products/${sv.id}/activate`);
  await go("/products");
  await page.getByRole("textbox", { name: "Tìm hàng hoá" }).fill(`Phí giao hàng ${RUN}`);
  await page.getByRole("button", { name: `Phí giao hàng ${RUN}`, exact: true }).click();
  await page.getByRole("button", { name: "Thêm thao tác" }).click();
  await page.getByRole("menuitem", { name: "Xoá" }).click();
  await page.getByRole("button", { name: "Xoá hàng" }).click();
  await toastOk(/Đã xoá hàng/);
  assert((await api("GET", `/products/${sv.id}`)).status === 404, "hàng chưa có chứng từ xoá được");

  step("Danh mục đơn vị: thêm đơn vị mới ngay trong form hàng hoá, thêm dòng quy đổi, màn quản lý đơn vị");
  await goProducts();
  await page.getByRole("button", { name: "Thêm mới" }).click();
  await page.getByRole("menuitem", { name: "Hàng hoá" }).click();
  await page.getByLabel("Tên hàng (bắt buộc)").fill(`Hàng đơn vị ${RUN}`);
  await page.getByRole("combobox", { name: "Đơn vị chính" }).click();
  await page.getByRole("option", { name: "+ Thêm đơn vị mới…" }).click();
  const nu = page.getByRole("dialog", { name: "Thêm đơn vị mới" });
  await nu.getByLabel("Tên hiển thị").fill(`Bịch ${RUN}`);
  const code = (await nu.getByLabel("Mã đơn vị").inputValue());
  assert(/^bich_[a-z0-9]+$/.test(code), `mã đơn vị tự sinh không dấu: ${code}`);
  await nu.getByRole("button", { name: "Thêm đơn vị", exact: true }).click();
  await toastOk(/Đã thêm đơn vị/);
  await nu.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Thêm đơn vị", exact: true }).click(); // dòng quy đổi
  await page.getByRole("spinbutton", { name: /^1 .* = \? / }).fill("5");
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await toastOk(/Đã lưu hàng hoá/);
  const pu = (await api("GET", `/products?q=${encodeURIComponent("Hàng đơn vị " + RUN)}`)).body.items[0];
  assert(pu && pu.baseUnit === code, "hàng lưu với đơn vị chính vừa tạo");
  assert((pu.units ?? []).length >= 2, "hàng có thêm dòng đơn vị quy đổi");
  const catalog = (await api("GET", "/units")).body.items;
  assert(catalog.some((u) => u.code === code && u.name === `Bịch ${RUN}` && u.usedCount >= 1), "danh mục /units có đơn vị mới, đếm số chỗ đang dùng");
  assert((await api("DELETE", `/units/${code}`)).status >= 404, "không có đường xoá đơn vị");
  await goProducts();
  await page.getByRole("button", { name: "Đơn vị tính" }).click();
  await page.getByText(`Mã: ${code}`).first().waitFor();
  ok("màn quản lý đơn vị liệt kê đơn vị mới");
  await page.keyboard.press("Escape");

  step("Chọn nhiều + thao tác hàng loạt (đổi nhóm), nhóm hàng, xuất file, in tem");
  await goProducts();
  await page.getByText("Rau muống").first().waitFor();
  // hàng mẫu seed-rau trùng tên: chọn theo dòng có mã hàng của bộ test (Cà chua = -4, Cà rốt = -5)
  await page.getByRole("row").filter({ hasText: `HH-${RUN}-4` }).getByRole("checkbox").check();
  await page.getByRole("row").filter({ hasText: `HH-${RUN}-5` }).getByRole("checkbox").check();
  await page.getByText("Đã chọn 2 hàng").waitFor();
  await shot("m7-chon-nhieu-1440");
  await page.getByRole("button", { name: "Đổi nhóm" }).click();
  await page.locator("button[aria-haspopup=listbox]").last().click();
  await page.getByRole("option", { name: new RegExp(`Rau ăn lá ${RUN}$`) }).first().click();
  await page.getByRole("button", { name: "Đổi nhóm", exact: true }).last().click();
  await toastOk(/Đã đổi nhóm/);
  const cc = (await api("GET", `/products?q=${encodeURIComponent("Cà chua")}`)).body.items.find((i) => i.sku === `HH-${RUN}-4`);
  assert(cc.groupId === gRau.id, "Cà chua đã chuyển sang nhóm mới");
  await page.getByRole("button", { name: "Quản lý nhóm" }).click();
  await shot("m5-nhom-hang-1440");
  await page.getByRole("button", { name: "Thêm nhóm" }).click();
  await page.getByLabel("Tên nhóm").fill(`Nấm ${RUN}`);
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await toastOk(/Đã lưu nhóm hàng/);
  await page.getByRole("button", { name: "Đóng" }).last().click();
  // xuất file
  await page.getByRole("button", { name: "Xuất file" }).first().click();
  await shot("m10-xuat-file-1440");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Xuất file", exact: true }).last().click()]);
  assert(/hang-hoa/.test(dl.suggestedFilename()), `tải được file xuất ${dl.suggestedFilename()}`);
  await page.keyboard.press("Escape");
  // in tem
  await page.getByRole("button", { name: /In tem Rau muống/ }).click();
  await page.getByText("Xem trước").waitFor();
  await page.locator(".label-sheet .label-card").first().waitFor({ state: "attached" }); // khối in (ẩn trên màn hình)
  await page.getByRole("button", { name: /^In \d+ tem/ }).waitFor();
  await shot("m8-in-tem-1440");
  await page.getByRole("radio", { name: "Tem cân" }).click().catch(() => page.getByText("Tem cân").click());
  await page.getByText(/kg ·/).first().waitFor();
  ok("tem cân hiện khối lượng + thành tiền");
  await page.keyboard.press("Escape");

  step("Phân tích một hàng + kế hoạch đặt NCC");
  await page.getByRole("button", { name: "Rau muống", exact: true }).click();
  await page.getByRole("button", { name: "Phân tích" }).click();
  await page.getByText("Số lượng bán theo ngày").waitFor();
  await shot("m11-phan-tich-1440");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  step("Giá: Thiết lập giá (bảng giá công thức, khung giờ, thêm hàng, sửa ô), Rà soát giá");
  const sub = await must("POST", "/price-lists", { name: `Sỉ -10% ${RUN}`, channel: "b2b", kind: "group", priority: 5, customerGroupId: 2, baseListId: 1, formulaPctBp: -1000, roundTo: 1000, roundMode: "down", autoFollow: true, fillMissing: true });
  await must("POST", `/price-lists/${sub.id}/apply-formula`, {});
  await go("/prices");
  await page.locator("#main").getByRole("heading", { name: "Thiết lập giá", level: 1 }).waitFor();
  await page.getByText(/Hiển thị \d+ - \d+ trên tổng số \d+ mã hàng/).waitFor();
  await shot("m12-thiet-lap-gia-1440");
  // tạo bảng giá giờ vàng bằng FormWizardDialog: Bước 1 Theo giờ + Bước 2 Công thức Giá chung − 30% + Bước 3 Phạm vi & Lưu
  await page.getByRole("button", { name: "Bảng giá", exact: true }).first().click();
  const gd = page.getByRole("dialog").last();
  await gd.getByLabel("Tên bảng giá").fill(`Giờ vàng ${RUN}`);
  await gd.getByText("Khung thời gian áp dụng").click();
  await gd.getByRole("radio", { name: "Theo giờ" }).click();
  await gd.getByRole("button", { name: "Thứ 2", exact: true }).click();
  await gd.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await gd.getByRole("combobox", { name: "Nền công thức" }).click();
  await page.getByRole("option", { name: /^Giá chung/ }).first().click();
  await gd.getByRole("radio", { name: "−" }).click();
  await gd.getByRole("spinbutton", { name: "Số cộng trừ" }).fill("30");
  await gd.getByRole("spinbutton", { name: "Số cộng trừ" }).blur();
  await shot("m13-hop-thoai-bang-gia-1440");
  await gd.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await gd.getByRole("button", { name: "Lưu", exact: true }).click();
  await toastOk(/Đã tạo bảng giá/);
  const gv = (await api("GET", "/price-lists")).body.items.find((x) => x.name === `Giờ vàng ${RUN}`);
  assert(gv && gv.formulaPctBp === -3000 && gv.formulaUnit === "pct" && gv.baseListId === 1 && gv.schedule?.weekdays?.[0] === 1 && gv.schedule.windows?.length === 1, "bảng giá giờ vàng lưu đủ công thức + khung giờ + thứ");
  // thêm một hàng bằng nút +, sửa ô giá của bảng thường
  await page.getByLabel("Tìm theo mã, tên hàng").fill("Cà rốt");
  const regrid = page.waitForResponse((r) => r.url().includes("/price-setup/grid") && r.request().method() === "GET");
  await page.getByRole("button", { name: new RegExp(`^Thêm Cà rốt vào Giờ vàng ${RUN}`) }).click();
  await regrid; // lưới tải lại sau khi thêm hàng; chờ xong kẻo dữ liệu về muộn làm ô giá vừa gõ bị dựng lại (gõ nối vào số cũ)
  await page.getByRole("textbox", { name: new RegExp(`^Giờ vàng ${RUN} — Cà rốt`) }).first().waitFor();
  ok("nút + thêm hàng vào bảng giá, giá tự tính theo công thức");
  await shot("m13-thiet-lap-gia-bang-gio-vang-1440");
  const cin = page.getByRole("textbox", { name: /^Giá chung — Cà rốt/ }).first();
  const resp = page.waitForResponse((r) => r.url().includes("/price-setup/cells") && r.request().method() === "POST");
  await cin.fill("45000"); // gõ nhanh ngay sau khi vào ô: phải thay hết số cũ, không nối
  await cin.blur();
  const sent = await resp;
  assert(sent.status() === 201 && sent.request().postDataJSON().items[0].unitPrice === 45000, "gõ đè giá vào ô đã có giá (25.000 → 45.000) ghi đúng 45.000, không nối vào số cũ");
  await page.getByRole("button", { name: /^Đặt giá Cà rốt.* theo công thức/ }).first().click();
  await page.getByText("Đặt giá theo công thức", { exact: true }).first().waitFor();
  ok("popover công thức tại ô mở được");
  await shot("m13-cong-thuc-tai-o-1440");
  await page.keyboard.press("Escape");
  await tab("compare").click();
  await page.getByText("Giá vốn BQ").first().waitFor();
  await shot("m12-ra-soat-1440");
  await page.getByText("Giá ≤ giá vốn", { exact: true }).click();
  await page.getByText(/Không có giá nào chạm vốn|Rau|Cà/).first().waitFor();
  ok("tab Rà soát giá ≤ vốn");
  // N11 chặn biên tối thiểu
  const blocked = await api("POST", "/prices/bulk", { priceListId: 1, items: [{ productId: prods["Cà rốt"].id, unitPrice: 18000 }] });
  assert(blocked.status === 422 && blocked.body.error.code === "below_min_margin", "giá ≤ vốn bị chặn bởi biên tối thiểu");

  step("Kho: Lô – HSD, Hao hụt, gộp phiếu kiểm kê, ảnh chứng từ huỷ");
  await go("/inventory");
  await tab("expiry").click();
  await page.getByText("Còn ≤ 2 ngày").waitFor();
  await page.getByText(/HML\d+/).first().waitFor();
  await shot("m14-lo-hsd-1440");
  const d1 = await must("POST", "/stock-docs", { type: "count", locationId: 1 });
  const d2 = await must("POST", "/stock-docs", { type: "count", locationId: 1 });
  const lot = (await api("GET", `/stock/lots?productId=${prods["Cà chua"].id}`)).body.items[0];
  await must("POST", `/stock-docs/${d1.id}/lines`, { lotId: lot.id, countedQty: 39, unit: "kg" });
  await must("POST", `/stock-docs/${d2.id}/lines`, { lotId: lot.id, countedQty: 38.5, unit: "kg" });
  await go("/inventory");
  await tab("docs").click();
  await page.getByRole("row", { name: new RegExp(d1.code) }).getByRole("checkbox").check();
  await page.getByRole("row", { name: new RegExp(d2.code) }).getByRole("checkbox").check();
  await page.getByRole("button", { name: /Gộp 2 phiếu/ }).waitFor();
  await shot("m15-gop-kiem-ke-1440");
  await page.getByRole("button", { name: /Gộp 2 phiếu/ }).click();
  await page.getByText(/Đã tạo phiếu KK/).waitFor();
  await page.getByText(/được đếm ở nhiều phiếu/).waitFor();
  ok("gộp phiếu: lô đếm ở nhiều phiếu không cộng dồn, có cảnh báo");
  await page.getByRole("button", { name: "Xong" }).click();
  // phiếu huỷ lớn cần ảnh
  const wd = await must("POST", "/stock-docs", { type: "waste", locationId: 1 });
  const lotRm = (await api("GET", `/stock/lots?productId=${prods["Cà rốt"].id}`)).body.items[0];
  await must("POST", `/stock-docs/${wd.id}/lines`, { lotId: lotRm.id, qty: 30, unit: "kg", reason: "heo" });
  await go(`/inventory?open=${wd.id}`);
  await page.getByRole("heading", { name: "Ảnh chứng từ" }).waitFor();
  await shot("m18-xuat-huy-1440");
  allow(422, /stock-docs\/\d+\/post$/);
  await page.getByRole("button", { name: "Ghi sổ" }).click();
  await page.locator(".toast").filter({ hasText: /ảnh chứng từ/ }).first().waitFor();
  ok("ghi sổ huỷ giá trị lớn bị chặn đến khi có ảnh");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "huy.png", mimeType: "image/png", buffer: png });
  await page.locator('img[alt="Ảnh chứng từ"]').first().waitFor();
  ok("ảnh chứng từ đã đính kèm");
  await go("/inventory");
  await tab("waste").click();
  await page.getByText(/Chưa có hao hụt trong kỳ|Tổng hao hụt/).first().waitFor();
  await shot("m18-bao-cao-hao-hut-1440");

  step("Nhập Excel hàng hoá: cảnh báo 'Có thể trùng', chọn cột ghi đè");
  await go("/import?kind=products");
  const csv = "Mã hàng,Tên hàng,Đơn vị chính,Xuất xứ\r\n" + `NEW-${RUN},Rau muong,kg,Củ Chi\r\n`;
  await page.locator('[data-testid="imp-file"]').setInputFiles({ name: "hh.csv", mimeType: "text/csv", buffer: Buffer.from("﻿" + csv) });
  await page.getByText("Có thể trùng").first().waitFor();
  await shot("m9-nhap-excel-1440");
  ok("dòng tên gần giống 'Rau muống' được cảnh báo Có thể trùng");

  if (SHOTS) {
    step("Ảnh điện thoại 390px");
    const mctx = await browser.newContext(mobile);
    const mp = await mctx.newPage();
    mp.setDefaultTimeout(9000);
    await mp.goto(BASE + "/");
    await mp.getByLabel("Tên đăng nhập").fill(OWNER.u);
    await mp.getByLabel("Mật khẩu").fill(OWNER.p);
    await mp.getByRole("button", { name: "Đăng nhập" }).click();
    await mp.locator("#main").waitFor();
    const mgo = async (path) => { await mp.goto(BASE + path); await mp.locator("#main").waitFor(); await mp.waitForTimeout(700); };
    await mgo("/products"); await mp.getByText("Rau muống").first().waitFor(); await shot("m1-danh-sach-390", mp);
    await mp.getByText("Rau muống").first().click(); await mp.getByText("Mã vạch", { exact: true }).waitFor(); await shot("m2-xem-nhanh-390", mp);
    await mgo("/products"); await mp.getByRole("button", { name: "Bộ lọc" }).click(); await mp.waitForTimeout(500); await shot("m1-bo-loc-390", mp);
    await mgo("/prices"); await mp.getByText(/trên tổng số/).waitFor(); await shot("m12-thiet-lap-gia-390", mp);
    await mgo("/inventory?tab=expiry"); await mp.getByText("Còn ≤ 2 ngày").waitFor(); await shot("m14-lo-hsd-390", mp);
    await mgo("/import?kind=products"); await shot("m9-nhap-excel-390", mp);
    await mctx.close();
  }
} catch (e) {
  fail("EXCEPTION: " + String(e.message).split("\n").slice(0, 3).join(" | "));
  if (SHOTS) await page.screenshot({ path: join(OUT, "hh-LOI.png") }).catch(() => {});
}
await browser.close();
if (failures.length) { console.error(`\nE2E THẤT BẠI (${failures.length} lỗi):`); failures.forEach((f) => console.error(" - " + f)); process.exit(1); }
console.log("\nE2E PASS");
