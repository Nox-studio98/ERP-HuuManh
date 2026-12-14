// E2E "gaps 2": đơn lặp, quản trị bảng giá, phiếu thu/chi công nợ, sửa hợp đồng, loại nghỉ cấu hình, chọn người phụ trách khách.
// Chạy: BASE=http://localhost:8796 node e2e/gaps2.mjs   (SHOTS=0 để bỏ chụp ảnh)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8796";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let n = 0;
const step = (t) => console.log(`\n[${String(++n).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }
const addDays = (d, k) => new Date(Date.parse(d + "T00:00:00Z") + k * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

const browser = await chromium.launch();
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const ctx = await browser.newContext(mobile);
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`console.error: ${m.text()}`); });
page.on("response", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/") && r.status() >= 400 && !(r.status() === 401 && /auth\/me$/.test(u.pathname))) fail(`${r.request().method()} ${u.pathname} → ${r.status()}`); });
const apiGet = async (p) => { const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr }); if (!r.ok()) throw new Error(`GET ${p} ${r.status()}`); return r.json(); };
const apiPost = async (p, data) => { const r = await ctx.request.post(BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`POST ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const fillNum = async (loc, v) => { await loc.fill(v); await loc.press("Tab"); };
const toastOk = (re) => page.locator(".toast, [role=status], [role=alert]").filter({ hasText: re }).first().waitFor();
const shot = async (name) => { if (!SHOTS) return; await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); await page.waitForTimeout(450); await page.screenshot({ path: join(DIR, name) }); };
const go = async (p) => { await page.goto(BASE + p); await page.locator("#main").waitFor(); };
const dlg = () => page.getByRole("dialog").last();
const btn = (scope, name) => scope.getByRole("button", { name, exact: true });

try {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();

  // dữ liệu nền: khách sỉ + nhập hàng để đơn lặp có tồn (chạy độc lập trên DB mới khi po.allow_short_confirm = 0)
  const cName = `Quán lặp ${RUN}`;
  const cust = await apiPost("/customers", { name: cName, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 7, contacts: [{ name: "Chị Lan", phone: "0900000009", isReceiver: true }], addresses: [{ label: "Quán chính", address: "12 Nguyễn Huệ, Q1", isDefault: true }] });
  {
    const rc = await apiPost("/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
    await apiPost(`/stock-docs/${rc.id}/lines`, { productId: 1, unit: "kg", qty: 20, unitCost: 100000, expiresAt: addDays(TODAY, 20) });
    await apiPost(`/stock-docs/${rc.id}/post`, {});
  }

  step("Chọn người phụ trách khách sỉ từ /users/assignable (quản lý không có users.manage)");
  const mgrU = "ql" + RUN;
  const mgr = await apiPost("/users", { username: mgrU, fullName: `Quản lý ${RUN}`, role: "manager", tempPassword: "QuanLy-Tam-2026" });
  await go("/khach-hang?type=b2b");
  await page.getByRole("button", { name: "Thêm khách" }).first().click();
  const d1 = dlg();
  await d1.getByLabel("Tên khách hàng").fill(`Khách phụ trách ${RUN}`);
  await d1.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await d1.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await d1.getByText(/^Thông tin cá nhân/).click();
  const ownerSel = d1.getByRole("combobox", { name: /^Nhân viên phụ trách/ });
  await ownerSel.waitFor();
  await ownerSel.click();
  const opts = await page.getByRole("option").allInnerTexts();
  assert(opts.some((t) => t.includes(`Quản lý ${RUN}`)) && opts.some((t) => t.includes("(tôi)")), "danh sách phụ trách gồm chủ (tôi) và quản lý mới");
  await shot("gaps2-customer-owner.png");
  await page.getByRole("option", { name: new RegExp(`Quản lý ${RUN}`) }).click();
  await page.keyboard.press("Escape");
  ok("form có bộ chọn người phụ trách");

  step("Đơn lặp: tạo mẫu, bật/tắt, tạo đơn ngay");
  await go("/b2b-orders/lap");
  await page.getByTestId("recurring").waitFor();
  await page.getByRole("button", { name: "Tạo mẫu lặp", exact: true }).first().click();
  const d2 = page.getByRole("dialog", { name: "Mẫu đơn lặp mới" });
  await d2.getByRole("combobox", { name: "Khách hàng" }).fill(cName);
  await page.getByRole("option", { name: new RegExp(cName) }).click();
  await d2.getByRole("button", { name: "T2", exact: true }).click();
  await d2.getByRole("button", { name: "T5", exact: true }).click();
  await d2.getByLabel("Tìm hàng", { exact: true }).fill("TAO-ENVY");
  await d2.getByRole("button", { name: /Táo Envy/ }).first().click();
  await fillNum(d2.getByRole("spinbutton", { name: "Số lượng Táo Envy" }), "1");
  await shot("gaps2-recurring-form.png");
  await btn(d2, "Lưu").click();
  await toastOk(/Đã tạo mẫu đơn lặp/);
  const rec = page.getByTestId("recurring");
  const card = () => rec.locator("div", { hasText: cName }).filter({ has: page.getByRole("button", { name: "Tạo đơn ngay" }) }).last();
  await rec.getByText("T2, T5", { exact: false }).first().waitFor();
  await shot("gaps2-recurring-list.png");
  const tpl = (await apiGet("/b2b/recurring")).items.find((t) => t.customerName === cName);
  assert(tpl && tpl.weekdays.join() === "1,4" && tpl.active && tpl.lines[0].productName, "mẫu đã lưu: T2,T5, đang chạy, có tên hàng");
  // sửa: thêm T7
  await btn(card(), "Sửa").click();
  await dlg().getByRole("button", { name: "T7", exact: true }).click();
  await btn(dlg(), "Lưu").click();
  await toastOk(/Đã lưu mẫu đơn lặp/);
  await rec.getByText("T2, T5, T7", { exact: false }).first().waitFor();
  ok("sửa mẫu: thêm T7");
  // tắt → nút tạo ngay bị khoá
  await card().getByRole("switch", { name: `Bật ${cName}` }).click();
  await toastOk(/Đã tắt mẫu đơn lặp/);
  assert(await btn(card(), "Tạo đơn ngay").isDisabled(), "mẫu tắt thì không tạo đơn ngay được");
  await card().getByRole("switch", { name: `Bật ${cName}` }).click();
  await toastOk(/Đã bật mẫu đơn lặp/);
  await btn(card(), "Tạo đơn ngay").click();
  await dlg().getByLabel("Ngày giao").fill(addDays(TODAY, 3));
  await shot("gaps2-recurring-generate.png");
  await btn(dlg(), "Tạo đơn").click();
  await toastOk(/Đã tạo đơn/);
  const ords = (await apiGet(`/b2b/orders?customerId=${cust.id}&limit=10`)).items;
  assert(ords.length === 1 && ords[0].deliveryDate.slice(0, 10) === addDays(TODAY, 3), "đơn sinh từ mẫu cho đúng ngày giao");

  step("Thiết lập giá: tạo bảng giá (phạm vi nhóm khách + kênh sỉ, ưu tiên), sửa, chuyển Chưa áp dụng");
  await go("/prices");
  await page.getByRole("button", { name: "Bảng giá", exact: true }).first().click();
  const d3 = dlg();
  await d3.getByLabel("Tên bảng giá").fill(`Sỉ E2E ${RUN}`);
  await btn(d3, "Tiếp tục").click();
  await btn(d3, "Tiếp tục").click();
  await d3.getByRole("radio", { name: "Nhóm khách hàng cụ thể" }).click();
  await d3.getByRole("combobox", { name: "Nhóm khách hàng" }).click();
  await page.getByRole("option").first().click();
  await d3.getByRole("radio", { name: "Kênh bán cụ thể" }).click();
  await d3.getByRole("combobox", { name: "Kênh bán" }).click();
  await page.getByRole("option", { name: "Sỉ", exact: true }).click();
  await d3.getByRole("combobox", { name: "Loại bảng giá" }).click();
  await page.getByRole("option", { name: "Theo nhóm khách" }).click();
  await d3.getByRole("spinbutton", { name: "Ưu tiên (số lớn thắng)" }).fill("40");
  await d3.getByRole("spinbutton", { name: "Ưu tiên (số lớn thắng)" }).blur();
  await shot("gaps2-pricelist-form.png");
  await btn(d3, "Lưu").click();
  await toastOk(/Đã tạo bảng giá/);
  await page.getByRole("button", { name: `Sửa bảng giá Sỉ E2E ${RUN}` }).first().click(); // bảng mới được chọn sẵn trong lưới
  const d4 = dlg();
  await btn(d4, "Tiếp tục").click();
  await btn(d4, "Tiếp tục").click();
  await d4.getByRole("spinbutton", { name: "Ưu tiên (số lớn thắng)" }).fill("55");
  await d4.getByRole("spinbutton", { name: "Ưu tiên (số lớn thắng)" }).blur();
  await btn(d4, "Quay lại").click();
  await btn(d4, "Quay lại").click();
  await d4.getByRole("radio", { name: "Chưa áp dụng" }).click();
  await btn(d4, "Lưu").click();
  await toastOk(/Đã lưu bảng giá/);
  const pl = (await apiGet("/price-lists")).items.find((x) => x.name === `Sỉ E2E ${RUN}`);
  assert(pl && pl.priority === 55 && pl.active === false && pl.channel === "b2b" && pl.kind === "group" && pl.customerGroupId, "bảng giá đã sửa: ưu tiên 55, chưa áp dụng, nhóm khách gắn");
  // Điện thoại: danh sách bảng giá chỉ là các nút sửa (không hiện chấm trạng thái) → mở lại để kiểm UI hiện "Chưa áp dụng"
  await page.getByRole("button", { name: `Sửa bảng giá Sỉ E2E ${RUN}` }).first().click();
  { const d5 = dlg();
    assert(await d5.getByRole("radio", { name: "Chưa áp dụng" }).isChecked(), "mở lại bảng giá: trạng thái Chưa áp dụng");
    await page.keyboard.press("Escape"); await page.getByRole("dialog").waitFor({ state: "hidden" }); }
  await shot("gaps2-pricelists.png");

  step("Công nợ → Phiếu thu/chi: lọc và đảo phiếu");
  const pay = await apiPost("/debts/payments", { direction: "in", partnerType: "customer", partnerId: cust.id, fundId: 1, amount: 150000, method: "cash" });
  await go("/debts?view=khac");
  await page.getByRole("tab", { name: "Phiếu thu/chi" }).click();
  await page.getByTestId("all-payments").waitFor();
  // giao diện mới: bộ lọc phụ gập sau nút "Bộ lọc" (điện thoại), khoảng ngày chọn bằng nút "Tuỳ chọn"
  await page.getByTestId("all-payments").getByRole("button", { name: /^Bộ lọc/ }).click();
  await page.getByTestId("all-payments").getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
  await page.getByLabel("Loại phiếu").selectOption("in");
  await page.locator("select").filter({ has: page.locator("option[value=customer]") }).first().selectOption("customer");
  await page.getByLabel("Từ ngày").fill(TODAY);
  await page.getByLabel("Đến ngày").fill(TODAY);
  await page.getByTestId("all-payments").getByText(pay.payment.code).locator("visible=true").first().waitFor();
  await shot("gaps2-debt-payments.png");
  await page.getByLabel("Loại phiếu").selectOption("out");
  await page.getByText("Không có phiếu nào khớp bộ lọc").waitFor();
  ok("lọc chi: không còn phiếu thu");
  await page.getByLabel("Loại phiếu").selectOption("in");
  await page.getByTestId("all-payments").getByRole("button", { name: "Đảo phiếu" }).locator("visible=true").first().click();
  await dlg().getByLabel("Lý do").fill("Nhập nhầm khách");
  await dlg().getByRole("button", { name: /Đảo phiếu/ }).last().click();
  await toastOk(/Đã đảo phiếu/);
  const pays = (await apiGet(`/debts/payments?partnerId=${cust.id}&partnerType=customer`)).items;
  assert(pays.some((p) => p.id === pay.payment.id && p.status === "reversed"), "phiếu đã đảo (status reversed)");

  step("Nhân sự: loại nghỉ cấu hình + sửa hợp đồng + form xin nghỉ của NV đọc từ API");
  const stU = "nv" + RUN;
  const emp = await apiPost("/employees", { fullName: `NV Lặp ${RUN}`, position: "Bán hàng", storeId: 1, hireDate: "2026-01-01", payType: "monthly", baseSalary: 7000000, createUser: { username: stU, role: "staff" } });
  await apiPost(`/employees/${emp.id}/contracts`, { type: "Thử việc", startDate: "2026-01-01", salary: 6000000 });
  await go("/hr/employees");
  await btn(page, "Loại nghỉ phép").click();
  const d5 = dlg();
  await btn(d5, "+ Loại nghỉ mới").click();
  await d5.getByLabel("Mã (chữ thường, không dấu, vd: cuoi)").fill("cuoi" + RUN.replace(/[^a-z0-9]/g, ""));
  await d5.getByLabel("Tên hiển thị").fill("Nghỉ cưới");
  await d5.getByLabel("Trừ vào số dư phép năm").uncheck();
  await btn(d5, "Lưu").click();
  await toastOk(/Đã lưu loại nghỉ/);
  await d5.getByText("Nghỉ cưới").waitFor();
  await shot("gaps2-leave-types.png");
  await page.keyboard.press("Escape");
  await page.getByText(`NV Lặp ${RUN}`).locator("visible=true").first().click();
  await page.getByRole("button", { name: /Sửa hợp đồng Thử việc/ }).click();
  const d6 = dlg();
  await d6.getByLabel("Loại hợp đồng").fill("Chính thức 12 tháng");
  await d6.getByLabel("Lương theo hợp đồng (₫)").fill("8000000");
  await shot("gaps2-contract-edit.png");
  await btn(d6, "Lưu hợp đồng").click();
  await toastOk(/Đã lưu hợp đồng/);
  const ct = (await apiGet(`/employees/${emp.id}`)).contracts[0];
  assert(ct.type === "Chính thức 12 tháng" && ct.salary === 8000000, "hợp đồng đã sửa (loại + lương)");

  // NV mới mở tab xin nghỉ: thấy loại nghỉ mới từ API
  const ctx2 = await browser.newContext(mobile);
  const p2 = await ctx2.newPage();
  p2.setDefaultTimeout(10000);
  const u = emp.tempPassword;
  await p2.goto(BASE + "/");
  await p2.getByLabel("Tên đăng nhập").fill(stU);
  await p2.getByLabel("Mật khẩu").fill(u);
  await p2.getByRole("button", { name: "Đăng nhập" }).click();
  await p2.getByLabel("Mật khẩu hiện tại").fill(u);
  await p2.getByLabel("Mật khẩu mới", { exact: true }).fill("NhanVien-Moi-2026x");
  await p2.getByLabel("Nhập lại mật khẩu mới").fill("NhanVien-Moi-2026x");
  await p2.getByRole("button", { name: "Đổi mật khẩu" }).click();
  await p2.locator("#main").waitFor();
  await p2.getByRole("tab", { name: "Xin nghỉ phép" }).click();
  await p2.getByLabel("Loại nghỉ").locator("option", { hasText: "Nghỉ cưới" }).waitFor({ state: "attached" }); // danh sách tải từ API sau khi mở tab
  const types = await p2.getByLabel("Loại nghỉ").locator("option").allInnerTexts();
  assert(types.includes("Nghỉ cưới") && types.includes("Phép năm"), "form xin nghỉ của NV có loại nghỉ mới từ API: " + types.join(", "));
  if (SHOTS) { await p2.waitForTimeout(400); await p2.screenshot({ path: join(DIR, "gaps2-me-leave.png") }); }
  await ctx2.close();
} catch (e) {
  if (!String(e.message).startsWith("assert:")) fail("LỖI: " + (e.stack ?? e.message));
} finally {
  await browser.close();
}
console.log(failures.length ? `\n✗ ${failures.length} lỗi:\n${failures.map((f) => " - " + f).join("\n")}` : "\n✓ E2E gaps2: tất cả đạt");
process.exit(failures.length ? 1 : 0);
