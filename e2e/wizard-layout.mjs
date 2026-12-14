// E2E kiểm tra bố cục, giãn cách, căn hàng, chống cắt chữ và responsive của toàn bộ FormWizardDialog
// trên 1440×900, 768×1024 và 390×844. Khi đặt OUT=... sẽ lưu ảnh chụp để đối chiếu trực quan.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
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

const go = async (page, path) => {
  await page.goto(BASE + path);
  await page.locator("#main").waitFor();
  await page.waitForTimeout(500);
};

const shot = async (page, name) => {
  if (!OUT) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, name) });
  ok(`saved ${name}`);
};

const typeNum = async (page, loc, v) => {
  await loc.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  if (v !== "") await page.keyboard.type(String(v));
  await page.keyboard.press("Tab");
};

// Kiểm tra Stepper ngang trên desktop không bị cắt chữ (...) hay vỡ dòng "Tùy\nchọn"
async function checkDesktopStepper(dialog, name) {
  const info = await dialog.evaluate((el) => {
    const items = [...el.querySelectorAll("ol li")];
    const rects = items.map((li) => {
      const r = li.getBoundingClientRect();
      const text = (li.textContent || "").trim().replace(/\s+/g, " ");
      // Kiểm tra mọi span/div con có bị ellipsis overflow hay không
      const clipped = [...li.querySelectorAll("*")].some((ch) => {
        const cs = getComputedStyle(ch);
        return (cs.overflowX === "hidden" || cs.textOverflow === "ellipsis") && ch.scrollWidth > ch.clientWidth + 2;
      });
      return { text, top: Math.round(r.top), height: Math.round(r.height), clipped };
    });
    const tops = rects.map((x) => x.top);
    const maxTopDiff = tops.length ? Math.max(...tops) - Math.min(...tops) : 0;
    const dlgOverflow = el.scrollWidth - el.clientWidth;
    return { count: items.length, rects, maxTopDiff, dlgOverflow };
  });
  assert(info.count >= 2, `${name}: tìm thấy ${info.count} bước trên Stepper`);
  assert(info.dlgOverflow <= 2, `${name}: hộp thoại không tràn ngang (lệch ${info.dlgOverflow}px)`);
  assert(info.maxTopDiff <= 4, `${name}: các bước Stepper thẳng hàng ngang (lệch top ${info.maxTopDiff}px)`);
  for (const r of info.rects) {
    assert(!r.clipped, `${name}: bước "${r.text}" không bị cắt chữ (...)`);
    assert(!/Tùy chọn/i.test(r.text), `${name}: bước "${r.text}" không kèm nhãn "• Tùy chọn" gây vỡ dòng`);
    assert(r.height <= 64, `${name}: bước "${r.text}" gọn 1 dòng (cao ${r.height}px)`);
  }
}

// Kiểm tra 2 ô nhập liệu cạnh nhau trên cùng 1 hàng có mép trên trùng nhau (±3px)
async function checkRowAligned(dialog, labelA, labelB, desc) {
  const a = await dialog.getByLabel(labelA).first().boundingBox();
  const b = await dialog.getByLabel(labelB).first().boundingBox();
  assert(a && b, `${desc}: tìm thấy cả 2 ô "${labelA}" và "${labelB}"`);
  const diff = Math.abs(a.y - b.y);
  assert(diff <= 3, `${desc}: "${labelA}" và "${labelB}" thẳng hàng ngang (lệch ${diff.toFixed(1)}px)`);
}

try {
  step("1. Desktop 1440×900: Thêm khách hàng (Bước 1, 2, 3) — căn hàng, không cắt chữ, không chạm chân");
  const { ctx, page } = await openAt(1440, 900, false);

  // Dựng 1 khách có công nợ để test Thu tiền & Sửa khách
  const custRes = await ctx.request.post(BASE + "/api/v1/customers", {
    headers: hdr,
    data: {
      name: "Quán Ốc Thuỷ",
      type: "b2b",
      paymentTermsDays: 7,
      phone: "0988112233",
      addresses: [{ label: "CN Trần Phú", address: "85 Trần Phú, Hà Đông", isDefault: true }],
      openingDebt: { amount: -2500000, dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), note: "Nợ đầu kỳ" },
    },
  });
  const cust = await custRes.json();

  await go(page, "/khach-hang");
  await page.getByRole("button", { name: "Thêm khách" }).first().click();
  const d1 = page.getByRole("dialog").last();
  await d1.waitFor();
  await checkDesktopStepper(d1, "Thêm khách hàng");
  await checkRowAligned(d1, "Tên khách hàng", "Số điện thoại", "Thêm khách Hàng 1");
  await checkRowAligned(d1, "Nhóm khách", "Loại khách (thuế)", "Thêm khách Hàng 2");
  await checkRowAligned(d1, "Mã số thuế", "Email", "Thêm khách Hàng 3");

  // Kiểm tra ô cuối (Mã số thuế) không bị cắt sát mép footer
  const lastInput = await d1.getByLabel("Mã số thuế").first().boundingBox();
  const nextBtn = await d1.getByRole("button", { name: "Tiếp tục", exact: true }).boundingBox();
  assert(lastInput && nextBtn && nextBtn.y - (lastInput.y + lastInput.height) >= 16,
    `Thêm khách B1: ô cuối cách chân hộp thoại thoáng (${lastInput && nextBtn ? Math.round(nextBtn.y - (lastInput.y + lastInput.height)) : 0}px)`);
  await shot(page, "01-them-khach-b1-1440.png");

  // Bước 2: Công nợ
  await d1.getByLabel("Tên khách hàng").fill("Quán Bún Chả Hàng Mành");
  await d1.getByLabel("Số điện thoại").fill("0912345678");
  await d1.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await d1.getByLabel(/^Số dư nợ đầu kỳ/).waitFor();
  await typeNum(page, d1.getByLabel(/^Số dư nợ đầu kỳ/), "-1850000");
  await d1.getByText(/Khách đang nợ cửa hàng 1[.,]850[.,]000/).first().waitFor();
  await checkRowAligned(d1, /^Số dư nợ đầu kỳ/, "Ngày chốt nợ", "Thêm khách B2 Hàng 1");
  await checkRowAligned(d1, "Kỳ hạn thanh toán", "Địa chỉ xuất hoá đơn", "Thêm khách B2 Hàng 3");
  await shot(page, "02-them-khach-b2-1440.png");

  // Bước 3: Chi nhánh
  await d1.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await d1.getByRole("button", { name: "Thêm chi nhánh" }).click();
  await d1.getByLabel("Địa chỉ giao").fill("12 Hàng Mành, Hoàn Kiếm");
  await shot(page, "03-them-khach-b3-1440.png");
  await page.keyboard.press("Escape");

  step("2. Desktop 1440×900: Sửa khách & Thu tiền công nợ");
  await go(page, `/khach-hang/${cust.id}`);
  await page.getByRole("button", { name: "Sửa", exact: true }).click();
  const dEdit = page.getByRole("dialog").last();
  await dEdit.waitFor();
  await checkDesktopStepper(dEdit, "Sửa thông tin khách");
  await checkRowAligned(dEdit, "Tên khách hàng", "Số điện thoại", "Sửa khách Hàng 1");
  await checkRowAligned(dEdit, "Nhóm khách", "Loại khách (thuế)", "Sửa khách Hàng 2");
  await checkRowAligned(dEdit, "Mã số thuế", "Email", "Sửa khách Hàng 3");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Thu tiền", exact: true }).first().click();
  const dPay = page.getByRole("dialog").last();
  await dPay.waitFor();
  await checkDesktopStepper(dPay, "Thu tiền công nợ");
  await checkRowAligned(dPay, "Số tiền thu", "Vào quỹ", "Thu tiền Hàng 1");
  await shot(page, "04-thu-tien-1440.png");
  await page.keyboard.press("Escape");

  step("3. Desktop 1440×900: Nhóm khách hàng & Bảng giá");
  await go(page, "/customer-groups");
  await page.getByRole("button", { name: "Nhóm khách hàng", exact: true }).click();
  const dGrp = page.getByRole("dialog").last();
  await dGrp.waitFor();
  await checkDesktopStepper(dGrp, "Nhóm khách hàng");
  await checkRowAligned(dGrp, "Giảm giá mặc định", "Ưu tiên", "Nhóm khách Hàng 2");
  await shot(page, "05-nhom-khach-1440.png");
  await page.keyboard.press("Escape");

  await go(page, "/prices");
  await page.getByRole("button", { name: "Bảng giá", exact: true }).first().click();
  const dPl = page.getByRole("dialog").last();
  await dPl.waitFor();
  await checkDesktopStepper(dPl, "Tạo bảng giá");
  await shot(page, "06-bang-gia-1440.png");
  await page.keyboard.press("Escape");
  await ctx.close();

  step("4. Tablet 768×1024 & Mobile 390×844: toàn màn hình, Stepper gọn, 0px tràn ngang");
  for (const [w, h, mobile, file] of [
    [768, 1024, false, "07-them-khach-768.png"],
    [390, 844, true, "08-them-khach-390.png"],
  ]) {
    const { ctx: c2, page: p2 } = await openAt(w, h, mobile);
    await go(p2, "/khach-hang");
    await p2.getByRole("button", { name: "Thêm khách" }).first().click();
    const dm = p2.getByRole("dialog").last();
    await dm.waitFor();
    const ov = await p2.evaluate(() => {
      const dlg = document.querySelector("[role=dialog], dialog[open]");
      return {
        pageOv: document.documentElement.scrollWidth - window.innerWidth,
        dlgOv: dlg ? dlg.scrollWidth - dlg.clientWidth : 0,
      };
    });
    assert(ov.pageOv <= 1, `${w}×${h} trang không tràn ngang (lệch ${ov.pageOv}px)`);
    assert(ov.dlgOv <= 1, `${w}×${h} hộp thoại không tràn ngang (lệch ${ov.dlgOv}px)`);
    await shot(p2, file);
    await c2.close();
  }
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
