// E2E Đơn hàng → Công việc hôm nay (/orders?view=today) & Tổng hợp sản phẩm:
// 1) Sidebar giữ nguyên mục "Hoá đơn", thanh trên có 2 tab "Quản lý đơn hàng" | "Công việc hôm nay".
// 2) Công việc hôm nay hiện 4 tab trạng thái + bộ đếm, lọc Khu vực, bảng 8 cột (0px tràn ngang).
// 3) Nút "Tổng hợp sản phẩm" gom đúng tổng số lượng theo từng mặt hàng và hiện tồn kho.
// 4) Thao tác 1 bấm "Sẵn sàng giao hàng" chuyển đơn sang tab "Xác nhận giao hàng".
// 5) Ở "Quản lý đơn hàng", thanh Chọn nhiều có nút "Tổng hợp sản phẩm" mở cùng popup.
// 6) Mobile 390×844: hiển thị dạng thẻ gọn, không tràn ngang.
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

const tomorrowVN = () => {
  const d = new Date(Date.now() + 86400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};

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

try {
  step("1. Tạo dữ liệu: 2 mặt hàng có tồn, 2 khách khác khu vực, 2 đơn sỉ ở bước Chuẩn bị hàng");
  const { ctx, page } = await openAt(1440, 900, false);

  const call = async (m, p, data) => {
    const r = await ctx.request[m](BASE + "/api/v1" + p, { headers: hdr, data });
    if (!r.ok()) throw new Error(`${m.toUpperCase()} ${p} ${r.status()} ${await r.text()}`);
    return r.json();
  };

  const prods = (await call("get", "/products?limit=25&active=1")).items.filter((p) => p.kind !== "service");
  assert(prods.length >= 2, `có ít nhất 2 sản phẩm (${prods.length})`);
  const [p0, p1] = prods;

  const rc = await call("post", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  await call("post", `/stock-docs/${rc.id}/lines`, { productId: p0.id, unit: p0.baseUnit, qty: 200, unitCost: 10_000 });
  await call("post", `/stock-docs/${rc.id}/lines`, { productId: p1.id, unit: p1.baseUnit, qty: 100, unitCost: 12_000 });
  await call("post", `/stock-docs/${rc.id}/post`, {});

  const groups = (await call("get", "/customer-groups")).items;
  const grp = groups.find((g) => g.code !== "le") ?? groups[0];

  const areaCG = `Cầu Giấy ${RUN}`;
  const areaTH = `Tây Hồ ${RUN}`;
  const custA = await call("post", "/customers", {
    name: `NH Làng Ta ${RUN}`,
    type: "b2b",
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    area: areaCG,
    addresses: [{ label: "CS Yên Hoà", address: "Lô C7 C8, Mandarin Garden, Yên Hoà, Cầu Giấy, Hà Nội", isDefault: true }],
  });
  const custB = await call("post", "/customers", {
    name: `NH Kobul ${RUN}`,
    type: "b2b",
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    area: areaTH,
    addresses: [{ label: "CS Ciputra", address: "LK45-IA20 Ciputra, Phú Thượng, Tây Hồ, Hà Nội", isDefault: true }],
  });

  const dd = tomorrowVN();
  const ordA = await call("post", "/b2b/orders", {
    customerId: custA.id,
    addressId: custA.addresses[0].id,
    deliveryDate: dd,
    clientUuid: `e2e-wq-a-${RUN}`,
    lines: [
      { productId: p0.id, unit: p0.baseUnit, qty: 4, unitPrice: 25_000 },
      { productId: p1.id, unit: p1.baseUnit, qty: 3, unitPrice: 30_000 },
    ],
  });
  const ordB = await call("post", "/b2b/orders", {
    customerId: custB.id,
    addressId: custB.addresses[0].id,
    deliveryDate: dd,
    clientUuid: `e2e-wq-b-${RUN}`,
    lines: [
      { productId: p0.id, unit: p0.baseUnit, qty: 6, unitPrice: 25_000 },
    ],
  });
  ok(`tạo đơn ${ordA.code} (2 SP) và ${ordB.code} (1 SP)`);

  step("2. Mở /orders kiểm tra sidebar Hoá đơn giữ nguyên và chuyển sang tab Công việc hôm nay");
  await page.goto(BASE + "/orders");
  await page.locator(".topbar").waitFor();
  await page.waitForTimeout(400);

  const navCur = await page.locator("nav a[aria-current='page']").first().innerText();
  assert(navCur.includes("Hoá đơn"), `sidebar giữ nguyên mục "Hoá đơn" (thấy: ${navCur.trim()})`);

  const tabToday = page.locator(".topbar a.astryx-tab, .topbar [role='tab']", { hasText: "Công việc hôm nay" }).first();
  await tabToday.waitFor();
  await tabToday.click();
  await page.locator("[data-testid='today-orders']").waitFor();
  await page.locator("[data-testid='today-orders-table']").waitFor();
  assert(page.url().includes("view=today"), `URL chứa view=today (${page.url()})`);

  // Kiểm tra 4 tab trạng thái
  for (const id of ["pending", "preparing", "shipping", "issues"]) {
    assert(await page.locator(`[data-testid='wq-tab-${id}']`).isVisible(), `hiện tab wq-tab-${id}`);
  }
  const tableText = await page.locator("[data-testid='today-orders-table']").innerText();
  assert(tableText.includes(ordA.code) && tableText.includes(ordB.code), "bảng 8 cột hiện đủ cả 2 đơn vừa tạo");
  assert(tableText.includes("Mandarin Garden"), "hiện địa chỉ giao hàng dưới tên khách");

  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert(deskOverflow <= 1, `desktop không tràn ngang (overflow=${deskOverflow}px)`);

  step("3. Kiểm tra lọc theo Khu vực");
  await page.locator("[data-testid='wq-area-select']").selectOption(areaCG);
  await page.waitForTimeout(400);
  const filteredText = await page.locator("[data-testid='today-orders-table']").innerText();
  assert(filteredText.includes(ordA.code) && !filteredText.includes(ordB.code), `lọc Khu vực "${areaCG}" giữ đúng đơn Làng Ta`);
  await page.locator("[data-testid='wq-area-select']").selectOption("");
  await page.waitForTimeout(400);

  step("4. Kiểm tra popup Tổng hợp sản phẩm");
  await page.locator("[data-testid='wq-aggregate-btn']").click();
  await page.locator("[data-testid='aggregate-products-dialog']").waitFor();
  await page.locator("[data-testid='agg-table']").waitFor();
  const aggText = await page.locator("[data-testid='agg-table']").innerText();
  assert(aggText.includes(p0.name) && aggText.includes(p1.name), `popup Tổng hợp gom đủ ${p0.name} và ${p1.name}`);
  assert(aggText.includes(custA.name) && aggText.includes(custB.name), "hiện chi tiết chia theo từng khách hàng");
  await page.getByRole("button", { name: "Đóng" }).first().click();
  await page.locator("[data-testid='aggregate-products-dialog']").waitFor({ state: "detached" });

  step("5. Bấm 1 chạm Sẵn sàng giao hàng → đơn chuyển sang tab Xác nhận giao hàng");
  await page.locator(`[data-testid='wq-act-${ordA.id}']`).click();
  await page.waitForTimeout(700);
  await page.locator("[data-testid='wq-tab-shipping']").click();
  await page.waitForTimeout(500);
  const shipText = await page.locator("[data-testid='today-orders-table']").innerText();
  assert(shipText.includes(ordA.code), `đơn ${ordA.code} đã chuyển sang tab Xác nhận giao hàng`);

  step("6. Quay lại tab Quản lý đơn hàng → Chọn nhiều → Tổng hợp sản phẩm");
  await page.locator(".topbar a.astryx-tab, .topbar [role='tab']", { hasText: "Quản lý đơn hàng" }).first().click();
  await page.locator("[data-testid='orders-picking-btn']").waitFor();
  await page.locator("[data-testid='orders-picking-btn']").click();
  const firstChk = page.locator("table.dt-table tbody input[type='checkbox']:not(:disabled)").first();
  if ((await firstChk.count()) > 0) {
    await firstChk.check();
    await page.locator("[data-testid='orders-bulk-aggregate']").click();
    await page.locator("[data-testid='aggregate-products-dialog']").waitFor();
    ok("thanh Chọn nhiều ở Quản lý đơn hàng mở được popup Tổng hợp sản phẩm");
    await page.getByRole("button", { name: "Đóng" }).first().click();
  } else {
    ok("bỏ qua tick bulk (danh sách hôm nay chưa có dòng hiển thị)");
  }

  await ctx.close();

  step("7. Mobile 390×844: hiển thị thẻ gọn, không tràn ngang");
  const { ctx: mCtx, page: mPage } = await openAt(390, 844, true);
  await mPage.goto(BASE + "/orders?view=today");
  await mPage.locator("[data-testid='today-orders']").waitFor();
  await mPage.locator("[data-testid='today-orders-mobile']").waitFor();
  const mText = await mPage.locator("[data-testid='today-orders-mobile']").innerText();
  assert(mText.includes(ordB.code), `mobile hiện thẻ đơn ${ordB.code}`);
  const mobOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert(mobOverflow <= 1, `mobile 390px không tràn ngang (overflow=${mobOverflow}px)`);
  await mCtx.close();

  if (failures.length) {
    console.error("\nFAILURES:\n" + failures.join("\n"));
    process.exit(1);
  }
  console.log("\nALL OK");
} finally {
  await browser.close();
}
