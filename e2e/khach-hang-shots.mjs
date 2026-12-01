// Seed khách lẻ/sỉ + nhóm, chụp các màn nhóm Khách hàng ở 1440×900 và 390×844 (DPR 2). Chạy trên DB mới:
//   bash scripts/e2e-db.sh .wrangler/e-kh 9701 && BASE=http://localhost:9701 PERSIST=.wrangler/e-kh node e2e/khach-hang-shots.mjs
// HAS_BRANCH=1 khi đã có migration hoá đơn theo chi nhánh (nhóm đơn sỉ) để seed address_id.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9701", PERSIST = process.env.PERSIST ?? ".wrangler/e-kh";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.SHOT_DIR ?? "/tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/impl-shots/khach-hang";
mkdirSync(DIR, { recursive: true });
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
let bad = 0;
const sql = (s) => { const f = join(ROOT, ".wrangler", "kh-shots.sql"); mkdirSync(join(ROOT, ".wrangler"), { recursive: true }); writeFileSync(f, s.join(";\n") + ";\n"); try { execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", PERSIST, `--file=${f}`], { cwd: ROOT, stdio: "pipe" }); } catch (e) { console.error(String(e.stdout) + String(e.stderr)); throw e; } };
const browser = await chromium.launch();
async function open(w, h, mobile) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: Number(process.env.DPR ?? (mobile ? 2 : 1)), isMobile: !!mobile, hasTouch: !!mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => { console.error("pageerror", e.message); bad++; });
  page.on("response", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/") && r.status() >= 400 && !/\/auth\/me$|by-branch$/.test(u.pathname)) console.error("  http", r.status(), u.pathname); });
  await page.goto(BASE + "/"); await page.getByLabel("Tên đăng nhập").fill(OWNER.u); await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor();
  return { ctx, page };
}
const { ctx: api } = await open(1440, 900);
const call = async (m, path, data) => { const r = await api.request[m](BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`${m} ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const groups = (await call("get", "/customer-groups")).items;
const g = (code) => groups.find((x) => x.code === code)?.id;
const si1 = g("si_1"), si2 = g("si_2"), le = g("le");
const ts = Date.now().toString().slice(-6);
// ---- khách sỉ: công ty mẹ + 3 chi nhánh
const sen = await call("post", "/customers", {
  type: "b2b", name: "Nhà hàng Sen Hồ Tây", taxCode: "0108765432", phone: "0243719" + ts.slice(0, 4), email: "ketoan@senhotay.example", billingAddress: "18 Thuỵ Khuê, Tây Hồ, Hà Nội",
  customerGroupId: si1, creditLimit: 30_000_000, paymentTermsDays: 15, creditReason: "Khách lớn, chủ duyệt",
  contacts: [{ name: "Chị Phạm Thu Trang", phone: "0912220111", role: "Nhận hàng", isReceiver: true }, { name: "Anh Đỗ Văn Hải", phone: "0983411222", role: "Nhận hàng", isReceiver: true }, { name: "Chị Ngô Thị Lệ", phone: "0905330333", role: "Nhận hàng", isReceiver: true }],
  addresses: [{ label: "Sen Hồ Tây (cơ sở chính)", address: "18 Thuỵ Khuê, Tây Hồ, Hà Nội", receiverContactIndex: 0, isDefault: true }, { label: "Sen Cầu Giấy", address: "52 Trần Thái Tông, Cầu Giấy, Hà Nội", receiverContactIndex: 1 }, { label: "Sen Ba Đình", address: "7 Liễu Giai, Ba Đình, Hà Nội", receiverContactIndex: 2 }],
});
const mkSi = (name, tax, lim, terms, grp) => call("post", "/customers", { type: "b2b", name, taxCode: tax, phone: "0243" + String(Math.floor(100000 + Math.random() * 899999)), customerGroupId: grp, creditLimit: lim, paymentTermsDays: terms, creditReason: "Thiết lập ban đầu", contacts: [{ name: "Người nhận " + name.slice(0, 8), phone: "09" + String(Math.floor(10000000 + Math.random() * 89999999)), isReceiver: true }], addresses: [{ label: "Cơ sở chính", address: "Hà Nội", receiverContactIndex: 0, isDefault: true }] });
const bien = await mkSi("Nhà hàng Hải Sản Biển Xanh", "0101234567", 20_000_000, 15, si1);
const ban = await mkSi("Quán cà phê Ban Mai", "0109876543", 8_000_000, 7, si2);
const hoa = await mkSi("Bếp ăn Trường MN Hoa Sen", "0105551234", 10_000_000, 30, si2);
// ---- khách lẻ
const mkLe = (name, phone, extra = {}) => call("post", "/customers", { type: "retail", name, phone, ...extra });
const huong = await mkLe("Nguyễn Thị Hương", "0912345678", { birthday: "1988-05-14", gender: "female", area: "Hoàn Kiếm", address: "21 Hàng Bài, Hoàn Kiếm, Hà Nội", email: "huong.nt@mail.vn", marketingConsent: { source: "store" } });
const bao = await mkLe("Trần Quốc Bảo", "0987654321", { area: "Ba Đình" });
const ha = await mkLe("Lê Thu Hà", "0903112233", { area: "Tây Hồ", birthday: "03-21" });
const tuan = await mkLe("Đặng Minh Tuấn", "0966220330", { area: "Cầu Giấy" });
const lan = await mkLe("Vũ Ngọc Lan", "0934778899", { area: "Hai Bà Trưng" });
const moi = await mkLe("Phạm Quỳnh Anh", "0913090909", { area: "Hoàn Kiếm" });
const trung = await mkLe("Nguyen Thi Huong", "0912345678").catch(() => null); // trùng SĐT → 409, bỏ qua
const lonely = await mkLe("Hoàng Thị Mai", "0977505505");
// ---- dữ liệu bán hàng / công nợ bằng SQL
const iso = (d) => new Date(Date.now() - d * 86400000).toISOString();
const ymd = (d) => iso(d).slice(0, 10);
const brs = (await call("get", `/customers/${sen.id}`)).addresses;
const HB = process.env.HAS_BRANCH === "1";
const orders = [], inv = [], lines = [];
let oid = 96000, iid = 96000;
const addOrder = (cust, code, ch, total, daysAgo, addr) => { orders.push(`INSERT INTO orders(id, code, channel, kind, store_id, customer_id, status, total, paid_total, created_at, completed_at${addr ? ", address_id" : ""}) VALUES (${++oid},'${code}','${ch}','sale',1,${cust},'completed',${total},${total},'${iso(daysAgo)}','${iso(daysAgo)}'${addr ? "," + addr : ""})`); return oid; };
const addInv = (cust, code, total, issue, due, order, addr) => inv.push(`INSERT INTO invoices(id, code, customer_id, order_id, issue_date, due_date, subtotal, total${HB && addr ? ", address_id" : ""}) VALUES (${++iid},'${code}',${cust},${order ?? "NULL"},'${ymd(issue)}','${ymd(due)}',${total},${total}${HB && addr ? "," + addr : ""})`);
const pr = (await call("get", "/products?limit=3")).items;
for (const [d, amt, n] of [[8, 4200000, 1], [20, 6100000, 2], [34, 3800000, 3], [52, 5200000, 4], [70, 4100000, 5], [96, 3300000, 6]]) { const o = addOrder(sen.id, `SO-S${n}`, "b2b", amt, d, brs[n % 3].id); if (pr[0]) lines.push(`INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, line_total) VALUES (${o},${pr[n % pr.length].id},'kg',${10000 + n * 1500},${Math.round(amt / (10 + n * 1.5))},${amt})`); }
const o104 = addOrder(sen.id, "SO-HD104", "b2b", 2140000, 30, brs[1].id), o123 = addOrder(sen.id, "SO-HD123", "b2b", 1480000, 8, brs[0].id), o131 = addOrder(sen.id, "SO-HD131", "b2b", 1000000, 3, brs[0].id), o127 = addOrder(sen.id, "SO-HD127", "b2b", 1595000, 6, brs[2].id);
addInv(sen.id, "HD000104", 2140000, 30, 15, o104, brs[1].id); addInv(sen.id, "HD000123", 1480000, 8, -7, o123, brs[0].id); addInv(sen.id, "HD000131", 1000000, 3, -12, o131, brs[0].id); addInv(sen.id, "HD000127", 1595000, 6, -9, o127, brs[2].id);
const ob = addOrder(bien.id, "SO-BX1", "b2b", 18450000, 40, null); addInv(bien.id, "HD000099", 18450000, 40, 12, ob, null);
const oh = addOrder(hoa.id, "SO-HS1", "b2b", 4120000, 5, null); addInv(hoa.id, "HD000140", 4120000, 5, -10, oh, null);
addOrder(ban.id, "SO-BM1", "b2b", 38950000, 2, null);
// khách lẻ: đơn + điểm + nợ lẻ
for (const [c, tot, d, n] of [[huong.id, 1500000, 2, 1], [huong.id, 900000, 15, 2], [huong.id, 2300000, 40, 3], [huong.id, 1800000, 70, 4], [huong.id, 640000, 100, 5], [bao.id, 480000, 5, 6], [bao.id, 520000, 25, 7], [bao.id, 320000, 50, 8], [ha.id, 6200000, 1, 9], [ha.id, 4800000, 20, 10], [ha.id, 7100000, 45, 11], [lan.id, 2900000, 10, 12], [tuan.id, 410000, 60, 13]]) addOrder(c, `SO-L${n}`, n % 3 ? "pos" : "online", tot, d);
const oBao = addOrder(bao.id, "SO-LBAO", "pos", 320000, 3); addInv(bao.id, "HD000128", 320000, 3, -4, oBao, null);
const pts = [[huong.id, 842], [ha.id, 2310], [lan.id, 405], [bao.id, 96], [tuan.id, 41]];
const stm = [...orders, ...lines, ...inv,
  ...pts.flatMap(([c, p]) => [`INSERT INTO loyalty_ledger(customer_id, kind, points, note, created_by) VALUES (${c},'earn',${p},'Tích điểm đơn hàng',1)`, `UPDATE customers SET points = ${p} WHERE id = ${c}`]),
  `UPDATE customers SET credit_limit = 1000000, payment_terms_days = 7 WHERE id = ${bao.id}`,
  `UPDATE customers SET active = 0 WHERE id = ${lonely.id}`];
sql(stm);
// nhóm tự động
await call("post", "/customer-groups?applyNow=1", { name: "VIP chi tiêu cao", appliesTo: "retail", updateMode: "add_remove", priority: 10, discountBp: 500, rule: { all: [{ field: "spend", op: "gte", value: 10_000_000 }], windowDays: 365 } });
const tt = groups.find((x) => x.code === "than_thiet");
const ttBody = { name: "Khách thân thiết", appliesTo: "retail", updateMode: "add_remove", priority: 5, discountBp: 300, rule: { all: [{ field: "spend", op: "gte", value: 5_000_000 }], windowDays: 365 } };
if (tt) await call("put", `/customer-groups/${tt.id}?applyNow=1`, ttBody); else await call("post", "/customer-groups?applyNow=1", ttBody);
// khách trùng + ẩn danh
await call("post", "/customers", { type: "retail", name: "Nguyen Thi Huong (website)", phone: "0912345679" });
sql([`UPDATE customers SET phone = '0912345678' WHERE name = 'Nguyen Thi Huong (website)'`]);
const anon = await mkLe("Khách tạm", "0988111222"); const v = (await call("get", `/customers/${anon.id}`)).version;
await call("put", `/retail-customers/${anon.id}/active`.replace("put", "post")).catch(() => {});
await api.request.post(BASE + `/api/v1/retail-customers/${anon.id}/active`, { headers: hdr, data: { active: false, version: v } });
const v2 = (await call("get", `/customers/${anon.id}`)).version;
await call("post", `/customers/${anon.id}/anonymize`, { version: v2, reason: "Khách yêu cầu xoá dữ liệu" });
console.log("seed xong:", { sen: sen.id, huong: huong.id, bao: bao.id, anon: anon.id, moi: moi.id });

const shots = [
  ["danh-sach", "/khach-hang", null],
  ["danh-sach-chi-tiet-le", `/khach-hang?open=${huong.id}`, null],
  ["danh-sach-chi-tiet-si", `/khach-hang?type=b2b&open=${sen.id}`, null],
  ["chi-tiet-le", `/khach-hang/${huong.id}`, null],
  ["chi-tiet-le-diem", `/khach-hang/${huong.id}?tab=points`, null],
  ["chi-tiet-le-no", `/khach-hang/${bao.id}?tab=debt`, null],
  ["chi-tiet-le-web", `/khach-hang/${moi.id}?tab=web`, null],
  ["chi-tiet-le-phan-tich", `/khach-hang/${huong.id}?tab=analysis`, null],
  ["chi-tiet-le-an-danh", `/khach-hang/${anon.id}`, null],
  ["chi-tiet-si", `/khach-hang/${sen.id}`, null],
  ["chi-tiet-si-lich-su", `/khach-hang/${sen.id}?tab=history`, null],
  ["cong-no-si", `/khach-hang/${sen.id}?tab=debt`, null],
  ["chi-tiet-si-chi-nhanh", `/khach-hang/${sen.id}?tab=branches`, null],
  ["chi-tiet-si-gia", `/khach-hang/${sen.id}?tab=prices`, null],
  ["chi-tiet-si-phan-tich", `/khach-hang/${sen.id}?tab=analysis`, null],
  ["nhom-danh-sach", "/customer-groups", null],
  ["gop-trung", "/khach-hang/gop-trung", null],
];
for (const [tag, w, h, mobile] of [["1440", 1440, 900, false], ["390", 390, 844, true]]) {
  const { page } = await open(w, h, mobile);
  for (const [name, path] of shots) {
    await page.goto(BASE + path); await page.locator("#main").waitFor(); await page.waitForTimeout(1300);
    await page.screenshot({ path: join(DIR, `khach-hang-${name}-${tag}.png`) });
  }
  // nhóm chi tiết
  const gs = (await call("get", "/customer-groups")).items; const vip = gs.find((x) => x.name === "VIP chi tiêu cao");
  await page.goto(BASE + `/customer-groups/${vip.id}`); await page.locator("#main").waitFor(); await page.waitForTimeout(1300);
  await page.screenshot({ path: join(DIR, `khach-hang-nhom-chi-tiet-${tag}.png`) });
  // hộp thoại
  await page.goto(BASE + "/khach-hang"); await page.locator("#main").waitFor(); await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Thêm khách" }).first().click(); await page.waitForTimeout(900);
  await page.screenshot({ path: join(DIR, `khach-hang-them-khach-le-${tag}.png`) });
  await page.getByRole("radio", { name: "Khách sỉ" }).click().catch(() => page.getByText("Khách sỉ").first().click()); await page.waitForTimeout(700);
  await page.screenshot({ path: join(DIR, `khach-hang-them-khach-si-${tag}.png`) });
  await page.keyboard.press("Escape");
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
