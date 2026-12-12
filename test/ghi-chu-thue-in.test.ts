// Mẫu in: dưới ô tổng ghi rõ thuế suất đã gồm trong tổng; phiếu giao hàng in thêm dòng Thuế GTGT theo từng mức
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS, totalVatNote } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));

describe("ghi chú thuế dưới ô tổng", () => {
  it("không ghi thuế suất; chỉ ghi khi có tiền thuế; theo tên dòng tổng", () => {
    expect(totalVatNote(6300)).toBe("(Tổng cộng đã bao gồm thuế GTGT)");
    expect(totalVatNote(6300, "Tổng thanh toán")).toBe("(Tổng thanh toán đã bao gồm thuế GTGT)");
    expect(totalVatNote(0)).toBeNull();
  });
});

describe("phiếu giao hàng có thuế", () => {
  let orderId = 0;
  beforeAll(async () => {
    await seedProducts();
    await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
    await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
    const c = await newCustomer({}, 1);
    const o = await newOrder(c.id, c.addresses[0].id, [
      { productId: 940, unit: "bo", qty: 3, vatRateBp: 500 } as any,
      { productId: 941, unit: "kg", qty: 2, vatRateBp: 800 } as any,
    ]);
    orderId = o.id;
  });

  it("đơn có thuế 5% và 8% vẫn in ra một trang PDF (một dòng Thuế GTGT + ghi chú)", async () => {
    const token = await login("manager");
    const r = await app.request(`${V}/b2b/print/delivery-notes`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ orderIds: [orderId], withPrice: true }) }, testEnv);
    expect(r.status).toBe(200);
    expect((await PDFDocument.load(new Uint8Array(await r.arrayBuffer()))).getPageCount()).toBe(1);
  });
});
