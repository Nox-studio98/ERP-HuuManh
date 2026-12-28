// E2E Báo giá: bố cục Tạo báo giá (không lệch EmptyState/Ghi chú), hiệu lực từ ngày → đến ngày,
// nhập từ file (mẫu kèm hàng & giá khách + tự lọc dòng trống SL), đơn vị phụ (Trứng Gà Quả 3,000đ & Dứa Chín trái 20,000đ),
// kiểm tra sửa giá tay theo đơn vị phụ, kiểm tra văn bản PDF thật bằng pdftotext, sửa hiệu lực cập nhật lại PDF và tin nhắn Zalo.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8873";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const RUN = Date.now().toString(36).slice(-5);

const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) {
  if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); }
  ok(m);
}

const browser = await chromium.launch();
const tmpDir = mkdtempSync(join(tmpdir(), "hm-quote-e2e-"));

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
  page.on("pageerror", (e) => fail(`[${w}x${h}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${w}x${h}] console.error: ${m.text()}`);
  });
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}

/** Tìm FormDialog theo tiêu đề (Astryx DialogHeader render heading bên trong dialog). */
const dialogByTitle = (page, title) =>
  page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: title }) }).last();

/** Điền Astryx DateInput trên desktop (commit bằng Enter + Tab để đóng lịch). */
async function setDate(scope, label, ymd) {
  const inp = scope.getByLabel(label);
  await inp.fill(ymd);
  await inp.press("Enter");
  await inp.press("Tab");
}

/** Nhập số vào Astryx MoneyBox có định dạng dấu phẩy. */
async function typeNum(page, loc, v) {
  await loc.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(String(v));
  await page.keyboard.press("Tab");
}

function pdfText(buf) {
  const p = join(tmpDir, `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.pdf`);
  writeFileSync(p, buf);
  try {
    return execFileSync("pdftotext", ["-layout", p, "-"], { encoding: "utf8" });
  } catch (e) {
    console.warn("  ! pdftotext không khả dụng:", e.message);
    return null;
  }
}

try {
  const { ctx, page } = await openAt(1440, 900, false);
  const call = async (m, p, data) => {
    const r = await ctx.request[m](BASE + "/api/v1" + p, { headers: hdr, data });
    if (!r.ok()) throw new Error(`${m.toUpperCase()} ${p} ${r.status()} ${await r.text()}`);
    return r.json();
  };

  step("1. Tạo dữ liệu giống production: khách công ty + Trứng Gà (Quả, 0.57kg), Dứa Chín (trái, 1.1kg), Cà rốt (kg, 25k)");
  const groups = (await call("get", "/customer-groups")).items;
  const grp = groups.find((g) => g.code !== "le") ?? groups[0];
  const cust = await call("post", "/customers", {
    name: `Niêu quán E2E ${RUN}`,
    taxType: "company",
    taxCode: `01099${Math.floor(10000 + Math.random() * 89999)}`,
    customerGroupId: grp.id,
    paymentTermsDays: 15,
    addresses: [{ label: "Cơ sở 1", address: "14 ngõ 34 Hoàng Cầu", isDefault: true }],
  });
  const pGroups = (await call("get", "/product-groups")).items ?? [];
  const pGroupId = pGroups[0]?.id ?? null;

  const pEgg = await call("post", "/products", {
    sku: `TG-E2E-${RUN}`,
    name: `Trứng Gà E2E ${RUN}`,
    baseUnit: "kg",
    sellByWeight: true,
    groupId: pGroupId,
    units: [{ unit: "Quả", factorMilli: 570 }],
  });

  const pPine = await call("post", "/products", {
    sku: `DC-E2E-${RUN}`,
    name: `Dứa Chín E2E ${RUN}`,
    baseUnit: "kg",
    sellByWeight: true,
    groupId: pGroupId,
    units: [{ unit: "trai", factorMilli: 1100 }],
  });

  const pCarrot = await call("post", "/products", {
    sku: `CR-E2E-${RUN}`,
    name: `Cà rốt E2E ${RUN}`,
    baseUnit: "kg",
    sellByWeight: true,
    groupId: pGroupId,
  });

  // Giá chung: Trứng Gà & Dứa Chín để 0đ (giống prod), Cà rốt 25,000đ/kg
  const lists = (await call("get", "/price-lists")).items;
  const baseList = lists.find((l) => l.kind === "base") ?? lists[0];
  await call("post", "/price-setup/cells", {
    priceListId: baseList.id,
    items: [
      { productId: pEgg.id, unitPrice: 0 },
      { productId: pPine.id, unitPrice: 0 },
      { productId: pCarrot.id, unitPrice: 25_000 },
    ],
    note: "Seed giá E2E báo giá",
  });
  ok(`đã tạo khách ${cust.code} + 3 sản phẩm (Trứng Gà Quả=570, Dứa Chín trai=1100, Cà rốt 25k)`);

  step("2. Mở Tạo báo giá: kiểm tra bố cục EmptyState & Ghi chú không bị lệch mép trái và chọn hiệu lực từ ngày → đến ngày");
  await page.goto(`${BASE}/quotes?new=${cust.id}`);
  const dlg = dialogByTitle(page, "Tạo báo giá");
  await dlg.waitFor();
  await dlg.getByText("Chưa có hàng", { exact: true }).waitFor();

  const layout = await dlg.evaluate((el) => {
    const dr = el.getBoundingClientRect();
    const ta = el.querySelector("textarea");
    const tr = ta ? ta.getBoundingClientRect() : null;
    const emptyEl = [...el.querySelectorAll("*")].find((n) => n.textContent?.trim() === "Chưa có hàng");
    const er = emptyEl ? emptyEl.getBoundingClientRect() : null;
    return {
      dialogLeft: dr.left,
      dialogRight: dr.right,
      emptyLeft: er?.left ?? -1,
      noteLeft: tr?.left ?? -1,
      noteRight: tr?.right ?? -1,
      noteWidth: tr?.width ?? 0,
      overflow: el.scrollWidth - el.clientWidth,
    };
  });
  assert(layout.emptyLeft >= layout.dialogLeft + 12, `EmptyState không dính mép trái (emptyLeft=${Math.round(layout.emptyLeft)}, dialogLeft=${Math.round(layout.dialogLeft)})`);
  assert(layout.noteWidth > 600 && layout.noteLeft >= layout.dialogLeft + 12 && layout.noteRight <= layout.dialogRight - 10, `ô Ghi chú full-width căn thẳng hàng (width=${Math.round(layout.noteWidth)})`);
  assert(layout.overflow <= 2, `hộp thoại Tạo báo giá không tràn ngang (overflow=${layout.overflow}px)`);

  // Đặt hiệu lực từ ngày 2027-01-01 đến 2027-01-31
  await setDate(dlg, "Hiệu lực từ ngày", "2027-01-01");
  await setDate(dlg, "Hiệu lực đến ngày", "2027-01-31");
  await dlg.getByText(/01\/01\/2027 → 31\/01\/2027/).waitFor();
  ok("chọn hiệu lực từ 01/01/2027 → 31/01/2027");

  step("3. Mở Nhập từ file: tải mẫu hàng & giá khách (.xlsx), nạp file CSV có Nhóm hàng + dòng trống SL + Trứng Gà Quả 3,000đ + Dứa Chín trái 20,000đ");
  await dlg.getByTestId("quote-import-open").click();
  const impDlg = dialogByTitle(page, "Nhập hàng vào báo giá từ file");
  await impDlg.waitFor();

  const tplHref = await impDlg.getByTestId("quote-import-tpl-customer").getAttribute("href");
  assert(tplHref && tplHref.includes(`customerId=${cust.id}`), `nút tải mẫu theo khách có customerId=${cust.id}`);
  const tplRes = await ctx.request.get(BASE + tplHref, { headers: hdr });
  assert(tplRes.status() === 200, "GET mẫu Excel điền sẵn hàng & giá khách → 200");
  const tplBuf = await tplRes.body();
  assert(tplBuf[0] === 0x50 && tplBuf[1] === 0x4b, "file mẫu khách trả về là .xlsx hợp lệ (PK header)");

  // Tạo file CSV giống bảng mẫu tải về (có cột Nhóm hàng, 1 dòng để trống SL để kiểm tự lọc)
  const csvPath = join(tmpDir, "bao-gia-e2e.csv");
  const csvContent =
    "\uFEFF" +
    [
      "Mã hàng,Tên hàng,Nhóm hàng,Số lượng,Đơn vị,Đơn giá,Ghi chú",
      `${pEgg.sku},${pEgg.name},Rau củ,1,Quả,3000,Trứng ta`,
      `${pPine.sku},${pPine.name},Rau củ,1,trai,20000,Dứa chín`,
      `${pCarrot.sku},${pCarrot.name},Rau củ,10,kg,25000,`,
      `SKIP-ROW-${RUN},Món bỏ qua,Rau củ,,kg,143000,`,
    ].join("\r\n");
  writeFileSync(csvPath, csvContent, "utf8");

  await impDlg.getByTestId("quote-import-file").setInputFiles(csvPath);
  await impDlg.getByText(/Đã tự động bỏ qua 1 dòng để trống Số lượng/).waitFor();
  ok("tự động bỏ qua dòng để trống Số lượng từ bảng mẫu danh mục");
  await impDlg.getByText("3,000").first().waitFor();
  await impDlg.getByText("20,000").first().waitFor();
  const commitBtn = impDlg.getByTestId("quote-import-commit");
  await commitBtn.waitFor();
  assert((await commitBtn.innerText()).includes("Thêm 3 dòng vào báo giá"), "nút xác nhận đúng 3 dòng sẵn sàng");
  await commitBtn.click();
  await impDlg.waitFor({ state: "detached" });

  // Kiểm tra ngay trên form Tạo báo giá: ô đơn giá hiện ĐÚNG theo đơn vị bán (3,000đ/Quả, 20,000đ/trái), sửa tay cập nhật chính xác
  const eggPriceBox = dlg.getByRole("textbox", { name: `Đơn giá ${pEgg.name}` });
  const pinePriceBox = dlg.getByRole("textbox", { name: `Đơn giá ${pPine.name}` });
  await eggPriceBox.waitFor();
  assert((await eggPriceBox.inputValue()) === "3,000", `ô đơn giá Trứng Gà hiện đúng 3,000 đ/Quả (got "${await eggPriceBox.inputValue()}")`);
  assert((await pinePriceBox.inputValue()) === "20,000", `ô đơn giá Dứa Chín hiện đúng 20,000 đ/trái (got "${await pinePriceBox.inputValue()}")`);

  // Tổng = 3,000 + 20,000 + 250,000 = 273,000 đ (KHÔNG phải 271,710 hay 273,710!)
  await dlg.getByText(/Tổng có thuế 273,000/).waitFor();
  ok("form Tạo báo giá tính tổng chính xác 273,000 đ (Trứng Gà 3,000 + Dứa Chín 20,000 + Cà rốt 250,000)");

  // Sửa tay giá Trứng Gà → 3,500 rồi trả lại 3,000 để xác nhận nhập tay theo đơn vị phụ không bị lệch
  await typeNum(page, eggPriceBox, 3500);
  await dlg.getByText(/Tổng có thuế 273,500/).waitFor();
  await typeNum(page, eggPriceBox, 3000);
  await dlg.getByText(/Tổng có thuế 273,000/).waitFor();
  ok("sửa tay đơn giá Trứng Gà theo Quả (3,500 → 3,000) tính tổng chính xác");

  await dlg.getByLabel("Ghi chú").fill("Báo giá tháng 1 giao sáng 6h");
  await dlg.getByRole("button", { name: "Lưu báo giá", exact: true }).click();

  step("4. Chi tiết báo giá + xuất PDF thật (pdftotext) kiểm tra Trứng Gà 3,000, Dứa Chín 20,000 và Hiệu lực từ/đến");
  const detDlg = dialogByTitle(page, /^Báo giá BG-/);
  await detDlg.waitFor();
  await detDlg.getByText(/hiệu lực 01\/01\/2027 đến 31\/01\/2027/).waitFor();
  const totalsText = await detDlg.getByTestId("quote-totals").innerText();
  assert(totalsText.includes("273,000"), `chi tiết báo giá hiện tổng 273,000 (${totalsText.replace(/\n/g, " | ")})`);
  assert(!totalsText.includes("710"), "tổng tiền hàng KHÔNG bị lẻ 710đ");

  const pdfHref = await detDlg.getByRole("link", { name: "Mở PDF báo giá" }).getAttribute("href");
  const pdfRes1 = await ctx.request.get(BASE + pdfHref, { headers: hdr });
  assert(pdfRes1.status() === 200, `GET ${pdfHref} → 200`);
  const pdfBuf1 = await pdfRes1.body();
  assert(pdfBuf1.subarray(0, 5).toString() === "%PDF-", "PDF 1 có header %PDF-");
  const txt1 = pdfText(pdfBuf1);
  if (txt1 != null) {
    assert(txt1.includes("01/01/2027") && txt1.includes("31/01/2027"), "PDF 1 chứa đúng hiệu lực 01/01/2027 và 31/01/2027");
    assert(txt1.includes("Hiệu lực từ"), "PDF 1 có nhãn 'Hiệu lực từ'");
    assert(txt1.includes("3,000") && txt1.includes("20,000") && txt1.includes("273,000"), "PDF 1 hiển thị đúng Trứng Gà 3,000, Dứa Chín 20,000 và tổng 273,000");
    assert(!txt1.includes("1,710"), "PDF 1 KHÔNG chứa giá sai 1,710");
    assert(!txt1.includes("22,000"), "PDF 1 KHÔNG chứa giá sai 22,000");
  }

  step("5. Bấm 'Sửa hiệu lực' đổi sang 01/02/2027 → 28/02/2027, kiểm tra PDF tự dựng lại & tin nhắn Zalo");
  await detDlg.getByRole("button", { name: "Sửa hiệu lực" }).click();
  const valDlg = dialogByTitle(page, "Sửa hiệu lực báo giá");
  await valDlg.waitFor();
  await setDate(valDlg, "Hiệu lực từ ngày", "2027-02-01");
  await setDate(valDlg, "Hiệu lực đến ngày", "2027-02-28");
  await valDlg.getByLabel("Lý do (bắt buộc)").fill("Chuyển sang báo giá tháng 2");
  await valDlg.getByRole("button", { name: "Lưu hiệu lực" }).click();
  await valDlg.waitFor({ state: "detached" });

  await detDlg.getByText(/hiệu lực 01\/02\/2027 đến 28\/02\/2027/).waitFor();
  ok("Chi tiết báo giá cập nhật ngay hiệu lực 01/02/2027 đến 28/02/2027");

  const pdfRes2 = await ctx.request.get(BASE + pdfHref, { headers: hdr });
  assert(pdfRes2.status() === 200, "tải lại PDF sau khi sửa hiệu lực → 200");
  const txt2 = pdfText(await pdfRes2.body());
  if (txt2 != null) {
    assert(txt2.includes("01/02/2027") && txt2.includes("28/02/2027"), "PDF 2 tự cập nhật đúng 01/02/2027 và 28/02/2027 (không bị cache cũ)");
  }

  // Tin nhắn Zalo: hiện đủ khoảng hiệu lực + đơn giá theo Quả
  await detDlg.getByTestId("msg-open").click();
  await page.getByTestId("msg-text").waitFor();
  await page.waitForFunction(() => (document.querySelector("[data-testid=msg-text]")?.value?.length ?? 0) > 20);
  const msgTxt = await page.getByTestId("msg-text").inputValue();
  assert(msgTxt.includes("01/02/2027") && msgTxt.includes("28/02/2027"), "tin nhắn Zalo có cả ngày bắt đầu và hết hiệu lực mới");
  assert(msgTxt.includes("3,000 đ/Quả") || msgTxt.includes("3,000 ₫/Quả"), "tin nhắn Zalo hiện đúng 3,000 ₫/Quả cho Trứng Gà");
  await ctx.close();

  step("6. Mobile 390×844: mở Tạo báo giá kiểm tra không tràn ngang");
  const m = await openAt(390, 844, true);
  await m.page.goto(`${BASE}/quotes?new=${cust.id}`);
  const mDlg = dialogByTitle(m.page, "Tạo báo giá");
  await mDlg.waitFor();
  await mDlg.getByLabel("Hiệu lực từ ngày").waitFor();
  await mDlg.getByLabel("Hiệu lực đến ngày").waitFor();
  await mDlg.getByTestId("quote-import-open").waitFor();
  const mOverflow = await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert(mOverflow <= 2, `mobile 390px không tràn ngang (overflow=${mOverflow}px)`);
  await m.ctx.close();

  console.log("\n=== HOÀN TẤT E2E BÁO GIÁ (HIỆU LỰC, NHẬP FILE, ĐƠN VỊ PHỤ, PDF) ===");
} finally {
  await browser.close();
  rmSync(tmpDir, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`\nCÓ ${failures.length} LỖI:\n - ` + failures.join("\n - "));
  process.exit(1);
}
