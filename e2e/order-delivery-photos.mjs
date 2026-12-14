// E2E Ảnh giao hàng trong Chi tiết Đơn hàng (/orders):
// 1) Tạo đơn thật -> mở chi tiết đơn -> thêm 2 ảnh giao hàng (dưới hàng nút thao tác)
// 2) Đóng & tải lại /orders -> thấy badge "Ảnh (2)" trên dòng đơn -> mở lại chi tiết thấy đủ 2 ảnh
// 3) Mở Lightbox xem phóng to, chuyển ảnh, xoá 1 ảnh -> kiểm tra Mobile 390×844 không tràn ngang.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const OUT = process.env.OUT ?? "";
if (OUT) mkdirSync(OUT, { recursive: true });

const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const failures = [];
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) {
  if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); }
  ok(m);
}

// Tạo 2 file PNG hợp lệ (ảnh thật 320×240 vẽ bằng canvas trong trình duyệt để ảnh chụp sắc nét)
async function makeSamplePng(page, bg, title, sub) {
  const b64 = await page.evaluate(({ bg, title, sub }) => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 480;
    const g = c.getContext("2d");
    g.fillStyle = bg; g.fillRect(0, 0, 640, 480);
    g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(36, 36, 568, 408);
    g.fillStyle = "#4ade80"; g.font = "bold 28px sans-serif"; g.fillText(title, 64, 210);
    g.fillStyle = "#f1f5f9"; g.font = "22px sans-serif"; g.fillText(sub, 64, 260);
    return c.toDataURL("image/png").split(",")[1];
  }, { bg, title, sub });
  return Buffer.from(b64, "base64");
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
  page.setDefaultTimeout(12000);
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
  step("1. Tạo đơn bán thật và mở chi tiết trên màn Hoá đơn (/orders)");
  const { ctx, page } = await openAt(1440, 900, false);

  const apiPost = async (p, data) => {
    const r = await ctx.request.post(BASE + "/api/v1" + p, { headers: hdr, data });
    if (!r.ok()) throw new Error(`POST ${p} ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const apiGet = async (p) => {
    const r = await ctx.request.get(BASE + "/api/v1" + p, { headers: hdr });
    if (!r.ok()) throw new Error(`GET ${p} ${r.status()} ${await r.text()}`);
    return r.json();
  };

  // Nhập tồn + tạo 1 đơn bán thanh toán chuyển khoản (không cần mở ca)
  const prods = (await apiGet("/products?limit=20&active=1")).items.filter((p) => p.kind !== "service" && (p.price ?? 0) > 0);
  const p0 = prods[0];
  const rc = await apiPost("/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  await apiPost(`/stock-docs/${rc.id}/lines`, { productId: p0.id, unit: p0.baseUnit, qty: 30, unitCost: Math.max(10000, Math.round((p0.price ?? 22000) * 0.65)) });
  await apiPost(`/stock-docs/${rc.id}/post`, {});

  const cust = await apiPost("/customers", {
    name: "Nhà hàng VƯỜN BIA",
    type: "b2b",
    taxType: "company",
    taxCode: "0109988776",
    phone: "0988776655",
    addresses: [{ label: "Địa chỉ giao hàng", address: "540 đường láng", isDefault: true }],
  });
  await apiPost("/shifts/open", { openingCash: 0 });
  const totalEst = Math.round((p0.price ?? 22000) * 5);
  const order = await apiPost("/pos/orders", {
    clientUuid: "e2e-dp-" + Date.now(),
    customerId: cust.id,
    addressId: cust.addresses?.[0]?.id,
    lines: [{ productId: p0.id, unit: p0.baseUnit, qty: 5 }],
    payments: [{ method: "cash", amount: Math.max(totalEst * 2, 1_000_000) }],
  });
  ok(`đã tạo đơn ${order.code} (id=${order.id})`);

  const tmpDir = tmpdir();
  const img1 = join(tmpDir, "tmp-delivery-1.png");
  const img2 = join(tmpDir, "tmp-delivery-2.png");
  writeFileSync(img1, await makeSamplePng(page, "#1b4332", `GIAO HÀNG · ${order.code}`, "Sọt rau củ giao trước cửa Nhà hàng VƯỜN BIA"));
  writeFileSync(img2, await makeSamplePng(page, "#1e3a5f", `PHIẾU KÝ NHẬN · ${order.code}`, "Khách kiểm đủ số lượng & ký xác nhận"));

  await page.goto(BASE + `/orders?open=${order.id}`);
  await page.getByTestId("order-delivery-photos").waitFor();
  await page.getByText("0/6", { exact: true }).waitFor();
  ok("thấy mục Ảnh giao hàng (0/6) ngay dưới hàng nút thao tác");

  // Kiểm tra vị trí Ảnh giao hàng nằm DƯỚI nút Huỷ đơn
  const voidBox = await page.getByRole("button", { name: "Huỷ đơn" }).boundingBox();
  const dpBox = await page.getByTestId("order-delivery-photos").boundingBox();
  assert(voidBox && dpBox && dpBox.y >= voidBox.y + voidBox.height - 2, "Ảnh giao hàng nằm đúng phía dưới hàng nút thao tác");

  step("2. Tải lên 2 ảnh giao hàng cùng lúc -> kiểm tra thumbnail & badge trên dòng bảng");
  await page.getByTestId("delivery-photo-input").setInputFiles([img1, img2]);
  await page.getByTestId("delivery-photos-grid").waitFor();
  await page.getByText("2/6", { exact: true }).waitFor();
  await page.getByTestId("order-photo-badge").filter({ hasText: "Ảnh (2)" }).first().waitFor();
  ok("tải 2 ảnh thành công, badge Ảnh (2) hiện ngay trên bảng Hoá đơn");
  await page.getByTestId("order-delivery-photos").scrollIntoViewIfNeeded();
  await shot(page, "01-orders-delivery-photos-1440.png");

  step("3. Tải lại trang /orders và mở lại chi tiết đơn -> vẫn xem được đủ 2 ảnh thật");
  await page.goto(BASE + "/orders");
  await page.getByTestId("order-photo-badge").filter({ hasText: "Ảnh (2)" }).first().waitFor();
  await page.getByText(order.code, { exact: true }).first().click();
  await page.getByTestId("delivery-photos-grid").waitFor();
  const loadedCount = await page.getByTestId("delivery-photos-grid").locator("img").evaluateAll(
    (imgs) => imgs.filter((img) => img.complete && img.naturalWidth > 0).length
  );
  assert(loadedCount === 2, `mở lại chi tiết đơn tải đúng 2/2 ảnh thật (loaded=${loadedCount})`);

  step("4. Bấm ảnh mở Lightbox phóng to -> chuyển ảnh Sau -> xoá 1 ảnh");
  await page.getByTestId("delivery-photos-grid").locator("img").first().click();
  await page.getByTestId("delivery-photo-lightbox").waitFor();
  await page.getByText(`Ảnh giao hàng (1/2) · ${order.code}`).waitFor();
  await shot(page, "02-delivery-photo-lightbox-1440.png");

  await page.getByRole("button", { name: "Sau", exact: true }).click();
  await page.getByText(`Ảnh giao hàng (2/2) · ${order.code}`).waitFor();
  ok("chuyển ảnh trong Lightbox (1/2 -> 2/2) mượt");

  await page.getByRole("button", { name: "Xoá ảnh", exact: true }).click();
  await page.getByTestId("confirm-dialog").getByRole("button", { name: "Xoá ảnh", exact: true }).click();
  await page.getByText(`Ảnh giao hàng (1/1) · ${order.code}`).waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("1/6", { exact: true }).waitFor();
  ok("xoá 1 ảnh thành công, còn lại 1/6");
  await ctx.close();

  step("5. Mobile 390×844: mở chi tiết đơn thấy Ảnh giao hàng, nút Chụp ảnh / Chọn từ máy, 0px tràn ngang");
  const { ctx: mctx, page: mp } = await openAt(390, 844, true);
  await mp.goto(BASE + `/orders?open=${order.id}`);
  await mp.getByTestId("order-delivery-photos").waitFor();
  await mp.getByTestId("delivery-photos-grid").waitFor();
  await mp.getByRole("button", { name: "Chụp ảnh" }).waitFor();
  await mp.getByRole("button", { name: "Chọn từ máy" }).waitFor();
  const ov = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(ov <= 1, `Mobile 390×844 chi tiết đơn có Ảnh giao hàng không tràn ngang (lệch ${ov}px)`);
  await mp.getByTestId("order-delivery-photos").scrollIntoViewIfNeeded();
  await shot(mp, "03-orders-delivery-photos-390.png");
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
