// Mẫu in A4 mới (23/12/2026): tổng số lượng trộn đơn vị, tagline cửa hàng, bố cục 3 khối + sang trang 2 + ẩn thời gian in.
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS, fmtQty, sumQtyMilli } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { db, deliver, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const setSetting = (k: string, v: string) =>
  db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
const postPdf = async (role: string, path: string, body: unknown) => {
  const token = await login(role);
  const r = await app.request(
    `${V}${path}`,
    { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) },
    testEnv,
  );
  return { status: r.status, type: r.headers.get("content-type") ?? "", buf: new Uint8Array(await r.arrayBuffer()) };
};
const isPdf = (b: Uint8Array) => new TextDecoder("latin1").decode(b.slice(0, 5)) === "%PDF-";
const pageCount = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();

beforeAll(async () => {
  await seedProducts();
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
});

describe("mẫu in A4 mới — tính tổng số lượng & profile", () => {
  it("cộng tổng số lượng kể cả khi trộn nhiều đơn vị (kg, quả, mớ)", () => {
    const sample = [
      { qtyMilli: 10_000 },
      { qtyMilli: 5_000 },
      { qtyMilli: 500 },
      { qtyMilli: 2_000 },
      { qtyMilli: 1_000 },
      { qtyMilli: 2_000 },
      { qtyMilli: 3_000 },
      { qtyMilli: 500 },
      { qtyMilli: 100 },
      { qtyMilli: 300 },
      { qtyMilli: 1_500 },
      { qtyMilli: 10_000 },
      { qtyMilli: 500 },
      { qtyMilli: 500 },
      { qtyMilli: 1_500 },
      { qtyMilli: 2_000 },
      { qtyMilli: 1_000 },
      { qtyMilli: 2_000 },
      { qtyMilli: 2_000 },
      { qtyMilli: 500 },
    ];
    expect(sumQtyMilli(sample)).toBe(45_900);
    expect(fmtQty(sumQtyMilli(sample)!)).toBe("45.9");
    expect(sumQtyMilli([{ qtyMilli: null }])).toBeNull();
    expect(sumQtyMilli([])).toBeNull();
  });

  it("/print/profile trả về khẩu hiệu cửa hàng (shop.tagline) để in đầu phiếu", async () => {
    await setSetting("shop.tagline", "Chuyên kinh doanh rau củ quả các loại.");
    const r = await api("cashier", "GET", `${V}/print/profile`);
    expect(r.status).toBe(200);
    expect(r.body.tagline).toBe("Chuyên kinh doanh rau củ quả các loại.");
    await setSetting("shop.tagline", "");
    expect((await api("cashier", "GET", `${V}/print/profile`)).body.tagline).toBeNull();
  });

  it("/print/profile ưu tiên SĐT chủ cửa hàng (print.owner_phone) và fallback về shop.hotline", async () => {
    await setSetting("shop.hotline", "0900 111 222");
    await setSetting("print.owner_phone", "");
    expect((await api("cashier", "GET", `${V}/print/profile`)).body.phone).toBe("0900 111 222");

    const upd = await api("owner", "PUT", `${V}/settings`, { settings: { "print.owner_phone": "0989 139 830 - 0987 765 418" } });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);
    expect((await api("cashier", "GET", `${V}/print/profile`)).body.phone).toBe("0989 139 830 - 0987 765 418");

    // Xoá print.owner_phone → tự quay lại dùng shop.hotline
    const clr = await api("owner", "PUT", `${V}/settings`, { settings: { "print.owner_phone": "" } });
    expect(clr.status).toBe(200);
    expect((await api("cashier", "GET", `${V}/print/profile`)).body.phone).toBe("0900 111 222");
    await setSetting("shop.hotline", "");
  });
});

describe("mẫu in A4 mới — PDF hoá đơn, phiếu giao và tràn trang 2", () => {
  it("hoá đơn bán hàng, in hàng loạt /orders/print và phiếu giao (1 trang & tràn sang trang 2)", async () => {
    await setSetting("shop.tagline", "Chuyên kinh doanh rau củ quả các loại.");
    await setSetting("print.owner_phone", "0989 139 830 - 0987 765 418");
    const c = await newCustomer({ addresses: [{ label: "CS1", address: "23 Nguyễn Đình Chiểu", isDefault: true, printNote: "Giao trước 6h sáng" }] }, 0);
    const shortOrder = await newOrder(c.id, c.addresses[0].id, [
      { productId: 940, unit: "bo", qty: 2 },
      { productId: 941, unit: "kg", qty: 1.5 },
    ]);
    const longOrder = await newOrder(
      c.id,
      c.addresses[0].id,
      Array.from({ length: 35 }, (_, i) => ({ productId: i % 2 === 0 ? 940 : 941, unit: i % 2 === 0 ? "bo" : "kg", qty: i % 2 === 0 ? 2 : 1.5 })),
    );

    const { invId } = await deliver(shortOrder.id);
    const token = await login("owner");
    const invRes = await app.request(`${V}/invoices/${invId}/pdf`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(invRes.status).toBe(200);
    const invBuf = new Uint8Array(await invRes.arrayBuffer());
    expect(isPdf(invBuf)).toBe(true);
    expect(await pageCount(invBuf)).toBe(1);

    // In hoá đơn từ /orders/print: 1 đơn ngắn = 1 trang, đơn 35 dòng tràn sang ≥ 2 trang
    const oneOrd = await postPdf("owner", "/orders/print", { orderIds: [shortOrder.id] });
    expect(oneOrd.status).toBe(200);
    expect(isPdf(oneOrd.buf)).toBe(true);
    expect(await pageCount(oneOrd.buf)).toBe(1);

    const longOrd = await postPdf("owner", "/orders/print", { orderIds: [longOrder.id] });
    expect(longOrd.status).toBe(200);
    expect(isPdf(longOrd.buf)).toBe(true);
    expect(await pageCount(longOrd.buf)).toBeGreaterThanOrEqual(2);

    // Phiếu giao hàng 35 dòng: tràn sang ≥ 2 trang cho cả bản có giá & không giá
    const delWithPrice = await postPdf("owner", "/b2b/print/delivery-notes", { orderIds: [longOrder.id], withPrice: true });
    const delNoPrice = await postPdf("owner", "/b2b/print/delivery-notes", { orderIds: [longOrder.id], withPrice: false });
    expect(delWithPrice.status).toBe(200);
    expect(delNoPrice.status).toBe(200);
    expect(await pageCount(delWithPrice.buf)).toBeGreaterThanOrEqual(2);
    expect(await pageCount(delNoPrice.buf)).toBeGreaterThanOrEqual(2);
    expect(delWithPrice.buf.length).toBeGreaterThan(delNoPrice.buf.length);
  });
});
