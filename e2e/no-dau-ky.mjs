// E2E số dư nợ đầu kỳ 2 chiều cho khách hàng (âm = khách nợ cửa hàng, dương = cửa hàng nợ khách / dư có).
// Chạy trên DB mới: bash scripts/e2e-db.sh .wrangler/e-ndk 9702 && BASE=http://localhost:9702 PERSIST=.wrangler/e-ndk node e2e/no-dau-ky.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:9702";
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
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
const dlg = (p) => p.getByRole("dialog").last();
const typeNum = async (page, loc, v) => {
  await loc.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  if (v !== "") await page.keyboard.type(String(v));
  await page.keyboard.press("Tab");
};
const toastOk = (p, re) => p.locator(".toast, [role=status], [role=alert]").filter({ hasText: re }).first().waitFor();

async function open(w, h, mobile, user = OWNER) {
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
  page.on("pageerror", (e) => failures.push("pageerror " + e.message));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(user.u);
  await page.getByLabel("Mật khẩu").fill(user.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}

const { ctx: api, page } = await open(1440, 900, false);
const call = async (m, path, data) => {
  const r = await api.request[m](BASE + "/api/v1" + path, { headers: hdr, data });
  if (!r.ok()) throw new Error(`${m} ${path} ${r.status()} ${await r.text()}`);
  return r.json();
};
const go = async (p, path) => { await p.goto(BASE + path); await p.locator("#main").waitFor(); };
const rnd6 = () => String(Math.floor(100000 + Math.random() * 899999));

try {
  step("1. Tạo khách mới kèm nợ đầu kỳ ÂM (-2,500,000 = khách đang nợ cửa hàng)");
  await go(page, "/khach-hang");
  await page.getByRole("button", { name: "Thêm khách" }).first().click();
  const negName = `Khách Nợ Đầu Kỳ ${RUN}`;
  {
    const x = dlg(page);
    await x.getByLabel("Tên khách hàng").fill(negName);
    await x.getByLabel("Số điện thoại").fill("0961" + rnd6());
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "-2500000");
    await x.getByText(/Khách đang nợ cửa hàng 2[.,]500[.,]000/).first().waitFor();
    await x.getByText("Hạn thanh toán", { exact: true }).first().waitFor();
    assert(true, "nhập -2,500,000 hiện đúng chú thích khách nợ & ô hạn thanh toán");
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await x.getByText(/Khách nợ cửa hàng 2[.,]500[.,]000/).first().waitFor();
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã tạo khách KH-\d{4}/);
  const negCust = (await call("get", `/customers?q=${encodeURIComponent(negName)}`)).items[0];
  assert(negCust && negCust.debt.balance === 2_500_000, `API: tạo khách ${negCust.code} nợ đầu kỳ 2,500,000₫`);

  await go(page, `/khach-hang/${negCust.id}`);
  await page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await page.getByText("Đầu kỳ", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Sửa", exact: true }).last().waitFor();
  await page.getByRole("radio", { name: "Sổ nợ", exact: true }).or(page.locator("#main").getByText("Sổ nợ", { exact: true })).first().click();
  await page.getByText("Nợ đầu kỳ (Khách nợ)").first().waitFor();
  assert(true, "hồ sơ khách hiển thị huy hiệu Đầu kỳ + Sổ nợ Nợ đầu kỳ (Khách nợ)");

  step("2. Tạo khách mới kèm số dư đầu kỳ DƯƠNG (+800,000 = cửa hàng nợ khách / dư có) và hoàn tiền 300,000");
  await go(page, "/khach-hang");
  await page.getByRole("button", { name: "Thêm khách" }).first().click();
  const posName = `Khách Dư Có Đầu Kỳ ${RUN}`;
  {
    const x = dlg(page);
    await x.getByLabel("Tên khách hàng").fill(posName);
    await x.getByLabel("Số điện thoại").fill("0962" + rnd6());
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "800000");
    await x.getByText(/Cửa hàng đang nợ khách \(dư có\) 800[.,]000/).first().waitFor();
    assert((await x.getByText("Hạn thanh toán", { exact: true }).count()) === 0, "nhập dương (+800,000) hiện đúng chú thích dư có & không hiện Hạn thanh toán");
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã tạo khách KH-\d{4}/);
  const posCust = (await call("get", `/customers?q=${encodeURIComponent(posName)}`)).items[0];
  assert(posCust && posCust.debt.balance === -800_000, `API: tạo khách ${posCust.code} dư có đầu kỳ 800,000₫`);

  // Kiểm tra danh sách /khach-hang hiện badge Dư có
  await page.getByPlaceholder("Tìm theo mã, tên, SĐT, MST").fill(posName);
  await page.getByText(/Dư có 800[.,]000/).first().waitFor();
  assert(true, "danh sách /khach-hang hiển thị huy hiệu Dư có 800,000₫");

  // Mở hồ sơ khách dư có → thấy KPI + Banner xanh + hoàn tiền 300,000
  await go(page, `/khach-hang/${posCust.id}`);
  await page.getByText("Cửa hàng nợ khách", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await page.getByText(/Cửa hàng đang nợ khách \(Dư có\): 800[.,]000/).first().waitFor();
  await page.getByText("Dư có đầu kỳ", { exact: true }).first().waitFor();
  assert(true, "tab Công nợ hiển thị Banner Cửa hàng đang nợ khách & chứng từ Dư có đầu kỳ");

  await page.getByRole("button", { name: "Hoàn tiền", exact: true }).first().click();
  {
    const x = dlg(page);
    await typeNum(page, x.getByLabel(/^Số tiền hoàn/), "300000");
    await x.getByRole("button", { name: "Lưu phiếu hoàn tiền" }).click();
  }
  await toastOk(page, /Đã hoàn/);
  const posAfter = await call("get", `/customers/${posCust.id}`);
  assert(posAfter.debt.balance === -500_000 && posAfter.openingDebts.entries[0].editable === false, "sau hoàn 300k: còn dư có 500k & chứng từ đầu kỳ tự khoá sửa/huỷ");

  step("3. Cập nhật cho khách đã có sẵn qua hộp thoại Sửa thông tin khách (thêm âm → đổi dấu sang dương → huỷ về 0)");
  const exist = await call("post", "/customers", { name: `Khách Có Sẵn ${RUN}`, phone: "0963" + rnd6() });
  await go(page, `/khach-hang/${exist.id}`);

  // 3a. Thêm -1,000,000 qua Sửa khách (Bước 2 Công nợ đầu kỳ)
  await page.getByRole("button", { name: "Sửa", exact: true }).first().click();
  {
    const x = dlg(page);
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "-1000000");
    await x.getByText(/Khách đang nợ cửa hàng 1[.,]000[.,]000/).first().waitFor();
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã lưu thông tin khách/);
  await page.getByText(/1[.,]000[.,]000/).first().waitFor();
  assert((await call("get", `/customers/${exist.id}`)).debt.balance === 1_000_000, "Sửa khách có sẵn: thêm nợ đầu kỳ -1,000,000 thành công");

  // 3b. Đổi dấu sang +600,000 qua Sửa khách
  await page.getByRole("button", { name: "Sửa", exact: true }).first().click();
  {
    const x = dlg(page);
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await x.getByText(/Đầu kỳ/).first().waitFor();
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "600000");
    await x.getByText(/Cửa hàng đang nợ khách \(dư có\) 600[.,]000/).first().waitFor();
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã lưu thông tin khách/);
  await page.getByText(/600[.,]000/).first().waitFor();
  assert((await call("get", `/customers/${exist.id}`)).debt.balance === -600_000, "Sửa khách có sẵn: đổi chiều âm → dương (+600,000) thành công");

  // 3c. Xoá về trống + nhập lý do để huỷ khoản đầu kỳ
  await page.getByRole("button", { name: "Sửa", exact: true }).first().click();
  {
    const x = dlg(page);
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await x.getByText(/Đầu kỳ/).first().waitFor();
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "");
    await x.getByLabel(/^Lý do huỷ số dư đầu kỳ/).fill("Nhập nhầm số liệu đối soát");
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã lưu thông tin khách/);
  await page.getByText("0 ₫").first().waitFor();
  assert((await call("get", `/customers/${exist.id}`)).debt.balance === 0, "Sửa khách có sẵn: xoá về 0 kèm lý do huỷ thành công");

  step("4. Nhập & Huỷ trực tiếp từ tab Công nợ (khi khách chưa có nợ)");
  await page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await page.getByRole("button", { name: "Nhập số dư đầu kỳ" }).click();
  {
    const x = dlg(page);
    await typeNum(page, x.getByLabel(/^Số dư nợ đầu kỳ/), "-450000");
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã ghi nhận số dư nợ đầu kỳ/);
  await page.locator("#main table").getByText(/450[.,]000/).first().waitFor();
  assert((await call("get", `/customers/${exist.id}`)).debt.balance === 450_000, "tab Công nợ: thêm nợ đầu kỳ -450,000 thành công");

  await page.locator("#main table").getByRole("button", { name: "Huỷ", exact: true }).first().click();
  {
    const x = dlg(page);
    await x.getByLabel(/^Lý do/).fill("Huỷ thử trên tab công nợ");
    await x.getByRole("button", { name: "Huỷ chứng từ" }).click();
  }
  await toastOk(page, /Đã huỷ chứng từ đầu kỳ/);
  assert((await call("get", `/customers/${exist.id}`)).debt.balance === 0, "tab Công nợ: huỷ chứng từ đầu kỳ thành công");

  step("5. Mobile 390×844 không tràn ngang trên hồ sơ khách có dư có đầu kỳ");
  const m = await open(390, 844, true);
  await go(m.page, `/khach-hang/${posCust.id}`);
  await m.page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await m.page.getByText(/Cửa hàng đang nợ khách/).first().waitFor();
  const ov = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(ov <= 1, `390px hồ sơ khách dư có đầu kỳ không tràn ngang (lệch ${ov})`);
  await m.ctx.close();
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
