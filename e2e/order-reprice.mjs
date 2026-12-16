// E2E Cập nhật giá đơn cũ theo Bảng giá khách hàng:
// 1) Chọn nhiều hoá đơn của 2 khách khác nhau trên /orders -> Wizard nhảy thẳng Bước 2 (Xem trước) ->
//    bỏ tick / tick lại -> Xác nhận cập nhật -> Bước 3 hiện mã DCG-... & In lại PDF (200) ->
//    Thấy badge "Đã chỉnh giá" & khối Lịch sử cập nhật giá trong Chi tiết đơn.
// 2) Từ Hồ sơ khách (/khach-hang/:id -> tab Bảng giá): cập nhật giá riêng -> bấm "Cập nhật giá đơn cũ" ->
//    Bước 1 (chọn ngày) -> Bước 2 -> Bước 3 hoàn tất.
// 3) Mobile 390×844: mở hộp thoại Cập nhật giá từ Hồ sơ khách, kiểm tra 0px tràn ngang.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const OUT = process.env.OUT ?? "";
if (OUT) mkdirSync(OUT, { recursive: true });

const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) {
  if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); }
  ok(m);
}

const browser = await chromium.launch();

async function openAt(w, h, mobile) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    serviceWorkers: "block",
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => failures.push(`[${w}x${h}] pageerror: ${e.message}`));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}

const shot = async (page, name) => {
  if (!OUT) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, name) });
  ok(`saved ${name}`);
};

try {
  step("1. Tạo dữ liệu thật: 1 sản phẩm có tồn, 1 bảng giá nhóm, 2 khách sỉ, 2 đơn công nợ rồi hạ giá trên bảng giá");
  const { ctx, page } = await openAt(1440, 900, false);

  const call = async (m, p, data) => {
    const r = await ctx.request[m](BASE + "/api/v1" + p, { headers: hdr, data });
    if (!r.ok()) throw new Error(`${m.toUpperCase()} ${p} ${r.status()} ${await r.text()}`);
    return r.json();
  };

  const prods = (await call("get", "/products?limit=25&active=1")).items.filter((p) => p.kind !== "service");
  const p0 = prods[0];
  assert(!!p0, `chọn sản phẩm ${p0?.name}`);

  // Nhập tồn với giá vốn thấp (10.000đ) để các mức giá thử nghiệm luôn vượt biên lãi
  const rc = await call("post", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  await call("post", `/stock-docs/${rc.id}/lines`, { productId: p0.id, unit: p0.baseUnit, qty: 100, unitCost: 10_000 });
  await call("post", `/stock-docs/${rc.id}/post`, {});

  const groups = (await call("get", "/customer-groups")).items;
  const grp = groups.find((g) => g.code !== "le") ?? groups[0];
  assert(!!grp, `dùng nhóm khách ${grp?.name}`);

  // Tạo bảng giá nhóm mới (ưu tiên cao) và đặt giá ban đầu 80.000đ
  const plGrp = await call("post", "/price-lists", {
    name: `BG Nhóm E2E ${RUN}`,
    channel: "all",
    kind: "group",
    customerGroupId: grp.id,
    priority: 95,
  });
  await call("post", "/price-setup/cells", {
    priceListId: plGrp.id,
    items: [{ productId: p0.id, unitPrice: 80_000 }],
    note: "Giá đầu E2E",
  });

  // Khách A (dùng bảng giá nhóm) + Khách B (có bảng giá riêng 90.000đ)
  const custA = await call("post", "/customers", {
    name: `NH Reprice A ${RUN}`,
    type: "b2b",
    taxType: "company",
    taxCode: `01088${Math.floor(10000 + Math.random() * 89999)}`,
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    addresses: [{ label: "CN A1", address: "15 Láng Hạ", isDefault: true }],
  });
  const custB = await call("post", "/customers", {
    name: `NH Reprice B ${RUN}`,
    type: "b2b",
    taxType: "company",
    taxCode: `01077${Math.floor(10000 + Math.random() * 89999)}`,
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    addresses: [{ label: "CN B1", address: "88 Cầu Giấy", isDefault: true }],
  });
  await call("put", `/customers/${custB.id}/prices`, {
    items: [{ productId: p0.id, unitPrice: 90_000 }],
    note: "Giá riêng đầu E2E",
  });

  // Tạo 2 đơn ghi nợ (taxType=company => 0% VAT => tổng đơn chính xác 100%)
  const ordA = await call("post", "/pos/orders", {
    clientUuid: `e2e-rpr-a-${RUN}`,
    customerId: custA.id,
    addressId: custA.addresses?.[0]?.id,
    lines: [{ productId: p0.id, unit: p0.baseUnit, qty: 2 }],
    payments: [],
    credit: { amount: 160_000 },
  });
  const ordB = await call("post", "/pos/orders", {
    clientUuid: `e2e-rpr-b-${RUN}`,
    customerId: custB.id,
    addressId: custB.addresses?.[0]?.id,
    lines: [{ productId: p0.id, unit: p0.baseUnit, qty: 3 }],
    payments: [],
    credit: { amount: 270_000 },
  });
  ok(`đã tạo đơn ${ordA.code} (160k) và ${ordB.code} (270k)`);

  // Hạ giá trên bảng giá nhóm (80k -> 65k) và bảng giá riêng khách B (90k -> 70k)
  await call("post", "/price-setup/cells", {
    priceListId: plGrp.id,
    items: [{ productId: p0.id, unitPrice: 65_000 }],
    note: "Hạ giá nhóm E2E",
  });
  await call("put", `/customers/${custB.id}/prices`, {
    items: [{ productId: p0.id, unitPrice: 70_000 }],
    note: "Hạ giá riêng E2E",
  });
  ok("đã cập nhật giá mới: nhóm 80k→65k (-30k), khách B riêng 90k→70k (-60k)");

  step("2. Luồng A (/orders): Chọn nhiều 2 đơn của 2 khách -> Cập nhật theo bảng giá -> Xác nhận -> In lại PDF");
  await page.goto(BASE + "/orders");
  await page.getByText(ordA.code, { exact: true }).first().waitFor();
  await page.getByTestId("orders-picking-btn").click();
  await page.getByLabel(`Chọn đơn ${ordA.code}`).first().check();
  await page.getByLabel(`Chọn đơn ${ordB.code}`).first().check();
  await page.getByTestId("orders-bulk-reprice").click();

  // Wizard nhảy thẳng Bước 2 (Xem trước thay đổi)
  const dlg = page.getByRole("dialog").last();
  await dlg.getByTestId("reprice-step-2").waitFor();
  await dlg.getByTestId("reprice-kpi-count").filter({ hasText: "2 / 2 đơn" }).waitFor();
  await dlg.getByText(custA.name).first().waitFor();
  await dlg.getByText(custB.name).first().waitFor();
  ok("Wizard nhảy thẳng Bước 2 và hiển thị đúng cả 2 khách & 2/2 đơn");
  await shot(page, "01-reprice-bulk-preview-1440.png");

  // Bỏ tick 1 đơn rồi tick lại để kiểm tra tương tác
  await dlg.getByTestId(`reprice-order-row-${ordA.id}`).getByRole("checkbox").first().click();
  await dlg.getByTestId("reprice-kpi-count").filter({ hasText: "1 / 2 đơn" }).waitFor();
  await dlg.getByTestId(`reprice-order-row-${ordA.id}`).getByRole("checkbox").first().click();
  await dlg.getByTestId("reprice-kpi-count").filter({ hasText: "2 / 2 đơn" }).waitFor();
  ok("bỏ tick và tick lại hoá đơn tính lại KPI tức thì");

  // Xác nhận cập nhật
  await dlg.getByRole("button", { name: /Xác nhận cập nhật \(2 đơn\)/ }).click();
  await dlg.getByTestId("reprice-step-3").waitFor();
  const dcgCount = await dlg.getByTestId("reprice-dcg-code").count();
  assert(dcgCount === 2, `Bước 3 hiển thị đủ 2 mã đợt DCG cho 2 khách (count=${dcgCount})`);
  await shot(page, "02-reprice-step3-done-1440.png");

  // Bấm "In lại 2 hoá đơn A4 (PDF)" và chặn phản hồi /api/v1/orders/print kiểm tra HTTP 200
  const [printResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/orders/print") && r.request().method() === "POST"),
    dlg.getByRole("button", { name: /In lại 2 hoá đơn A4/ }).click(),
  ]);
  assert(printResp.status() === 200, `In lại hoá đơn A4 trả về HTTP ${printResp.status()} (PDF)`);
  await dlg.getByRole("button", { name: "Đóng", exact: true }).last().click();

  // Tải lại /orders -> kiểm tra badge "Đã chỉnh giá" & khối lịch sử trong Chi tiết đơn
  await page.goto(BASE + "/orders");
  await page.getByTestId("order-repriced-badge").first().waitFor();
  await page.getByText(ordA.code, { exact: true }).first().click();
  await page.getByTestId("order-price-adjustments-box").waitFor();
  await page.getByTestId("order-price-adjustments-box").getByText(/DCG-\d{8}-\d{4}/).first().waitFor();
  ok("danh sách hiện badge Đã chỉnh giá và Chi tiết đơn hiện lịch sử DCG đầy đủ");
  await shot(page, "03-order-detail-history-1440.png");

  step("3. Luồng B (/khach-hang/:id -> tab Bảng giá): đổi giá riêng khách B (70k -> 60k) -> bấm Cập nhật giá đơn cũ");
  await call("put", `/customers/${custB.id}/prices`, {
    items: [{ productId: p0.id, unitPrice: 60_000 }],
    note: "Hạ giá lần 2 cho khách B",
  });
  await page.goto(BASE + `/khach-hang/${custB.id}`);
  const tabPrices = page.getByRole("button", { name: "Bảng giá", exact: true }).or(page.getByRole("tab", { name: "Bảng giá", exact: true })).first();
  await tabPrices.scrollIntoViewIfNeeded();
  await tabPrices.click();
  await page.getByTestId("cust-reprice-prices-btn").click();

  const cdlg = page.getByRole("dialog").last();
  await cdlg.getByTestId("reprice-step-1").waitFor();
  await cdlg.getByRole("button", { name: "Xem trước thay đổi", exact: true }).click();
  await cdlg.getByTestId("reprice-step-2").waitFor();
  await cdlg.getByTestId("reprice-kpi-count").filter({ hasText: "1 / 1 đơn" }).waitFor();
  await cdlg.getByRole("button", { name: /Xác nhận cập nhật \(1 đơn\)/ }).click();
  await cdlg.getByTestId("reprice-step-3").waitFor();
  await cdlg.getByTestId("reprice-dcg-code").first().waitFor();
  ok("Luồng từ Hồ sơ khách (Bước 1 -> 2 -> 3) cập nhật thành công");
  await ctx.close();

  step("4. Mobile 390×844: mở Wizard từ Hồ sơ khách -> kiểm tra 0px tràn ngang");
  const { ctx: mctx, page: mp } = await openAt(390, 844, true);
  await mp.goto(BASE + `/khach-hang/${custB.id}`);
  const mTabPrices = mp.getByRole("button", { name: "Bảng giá", exact: true }).or(mp.getByRole("tab", { name: "Bảng giá", exact: true })).first();
  await mTabPrices.scrollIntoViewIfNeeded();
  await mTabPrices.click();
  await mp.getByTestId("cust-reprice-prices-btn").click();
  const mdlg = mp.getByRole("dialog").last();
  await mdlg.getByTestId("reprice-step-1").waitFor();
  const ov = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(ov <= 1, `Mobile 390×844 Wizard Cập nhật giá không tràn ngang (lệch ${ov}px)`);
  await shot(mp, "04-reprice-wizard-mobile-390.png");
  await mctx.close();
} catch (e) {
  console.error("EXCEPTION:", e.message);
  if (!failures.length) failures.push("EXCEPTION " + e.message);
}

await browser.close();
if (failures.length) {
  console.error("\nKẾT QUẢ: " + failures.length + " lỗi\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("\nKẾT QUẢ: ĐẠT");
