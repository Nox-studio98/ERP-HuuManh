// In hàng loạt: phiếu giao hàng nhiều đơn / hoá đơn nhiều cái → MỘT PDF, mỗi chứng từ một trang trở đi
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { deliver, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const post = async (role: string, path: string, body: unknown) => {
  const token = await login(role);
  const r = await app.request(`${V}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }, testEnv);
  const ct = r.headers.get("content-type") ?? "";
  const buf = ct.includes("pdf") ? new Uint8Array(await r.arrayBuffer()) : null;
  const json = buf ? null : await r.json().catch(() => null);
  return { status: r.status, type: ct, headers: r.headers, buf, json: json as any };
};
const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();

let orders: number[] = [];
let invoices: number[] = [];

beforeAll(async () => {
  await seedProducts();
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
  // 2 khách, mỗi khách 2 chi nhánh → 4 đơn; giao 2 đơn để có hoá đơn
  const a = await newCustomer({}, 2);
  const b = await newCustomer({}, 2);
  for (const [c, ad] of [[a, 0], [a, 1], [b, 0], [b, 1]] as const) {
    const o = await newOrder(c.id, c.addresses[ad].id, [{ productId: 940, unit: "bo", qty: 3 + ad }, { productId: 941, unit: "kg", qty: 2 }]);
    orders.push(o.id);
  }
  invoices.push((await deliver(orders[0])).invId, (await deliver(orders[2])).invId);
});

describe("in phiếu giao hàng hàng loạt", () => {
  it("N đơn → một PDF N trang, đúng content-type", async () => {
    const r = await post("manager", "/b2b/print/delivery-notes", { orderIds: orders, withPrice: true });
    expect(r.status).toBe(200);
    expect(r.type).toContain("application/pdf");
    expect(r.headers.get("x-print-count")).toBe("4");
    expect(await pages(r.buf!)).toBe(4);
    const one = await post("manager", "/b2b/print/delivery-notes", { orderIds: [orders[1]] });
    expect(await pages(one.buf!)).toBe(1);
  });

  it("đơn nhiều dòng → nhiều trang; tổng số trang cộng dồn", async () => {
    const c = await newCustomer({}, 1);
    const many = await newOrder(c.id, c.addresses[0].id, Array.from({ length: 60 }, () => ({ productId: 940, unit: "bo", qty: 1 })));
    const r = await post("manager", "/b2b/print/delivery-notes", { orderIds: [orders[0], many.id] });
    expect(r.status).toBe(200);
    expect(await pages(r.buf!)).toBeGreaterThanOrEqual(3);
  });

  it("id lặp / không tồn tại được bỏ qua; không có đơn hợp lệ → 404", async () => {
    const r = await post("manager", "/b2b/print/delivery-notes", { orderIds: [orders[0], orders[0], 999999] });
    expect(r.status).toBe(200);
    expect(await pages(r.buf!)).toBe(1);
    expect(r.headers.get("x-print-skipped")).toBe("1");
    expect((await post("manager", "/b2b/print/delivery-notes", { orderIds: [999999] })).status).toBe(404);
  });

  it("validate: rỗng, quá 100, sai kiểu → 400/422", async () => {
    for (const body of [{ orderIds: [] }, { orderIds: Array.from({ length: 101 }, (_, i) => i + 1) }, { orderIds: ["x"] }, {}]) {
      const r = await post("manager", "/b2b/print/delivery-notes", body);
      expect([400, 422]).toContain(r.status);
    }
  });

  it("quyền: thu ngân không in được; thủ kho in được nhưng không có giá dù đòi", async () => {
    expect((await post("cashier", "/b2b/print/delivery-notes", { orderIds: orders })).status).toBe(403);
    const withPrice = await post("owner", "/b2b/print/delivery-notes", { orderIds: orders, withPrice: true });
    const noPrice = await post("owner", "/b2b/print/delivery-notes", { orderIds: orders, withPrice: false });
    const wh = await post("warehouse", "/b2b/print/delivery-notes", { orderIds: orders, withPrice: true });
    expect(wh.status).toBe(200);
    expect(withPrice.buf!.length).toBeGreaterThan(noPrice.buf!.length); // có thêm cột giá + tổng
    expect(wh.buf!.length).toBe(noPrice.buf!.length); // thủ kho không có prices.view_sell → ép không giá
  });
});

describe("in hoá đơn hàng loạt", () => {
  it("N hoá đơn → một PDF N trang", async () => {
    const r = await post("accountant", "/invoices/print", { invoiceIds: invoices });
    expect(r.status).toBe(200);
    expect(r.type).toContain("application/pdf");
    expect(await pages(r.buf!)).toBe(2);
  });

  it("hoá đơn đã huỷ / không tồn tại bị bỏ qua; không còn gì → 404; thu ngân 403", async () => {
    const r = await post("owner", "/invoices/print", { invoiceIds: [invoices[0], 999999] });
    expect(r.status).toBe(200);
    expect(await pages(r.buf!)).toBe(1);
    expect(r.headers.get("x-print-skipped")).toBe("1");
    expect((await post("owner", "/invoices/print", { invoiceIds: [999999] })).status).toBe(404);
    expect((await post("cashier", "/invoices/print", { invoiceIds: invoices })).status).toBe(403);
    expect((await post("owner", "/invoices/print", { invoiceIds: Array.from({ length: 101 }, (_, i) => i + 1) })).status).toBeGreaterThanOrEqual(400);
  });
});
