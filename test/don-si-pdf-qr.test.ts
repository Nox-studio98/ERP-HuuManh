// PDF hoá đơn sỉ: in QR VietQR thật khi còn nợ, không in khi đã thu đủ / không bật SePay
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS, invoicePayQr } from "../src/worker/services/pdf";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { crc16ccitt } from "../src/shop/worker/lib/vietqr";
import { db, deliver, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const setSetting = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
const pdf = async (iid: number) => {
  const token = await login("owner");
  const r = await app.request(`${V}/invoices/${iid}/pdf`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
  return { status: r.status, buf: new Uint8Array(await r.arrayBuffer()) };
};

beforeAll(async () => {
  await seedProducts();
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
});

describe("QR trên PDF hoá đơn sỉ", () => {
  it("còn nợ: có QR đúng số còn nợ + mã thanh toán; thu đủ: không có", async () => {
    await setSetting("sepay.enabled", "1");
    await setSetting("payment.bank_account", "0123456789");
    await setSetting("payment.bank_bin", "970436");
    const c = await newCustomer();
    const o = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 10 }]);
    const { invId } = await deliver(o.id); // 50.000đ, ghi nợ hết
    const q = await invoicePayQr(testEnv, invId);
    expect(q).toBeTruthy();
    const info = await api("owner", "GET", `${V}/sepay/invoices/${invId}/pay-info`);
    expect(q!.payload).toBe(info.body.qrPayload); // đúng mã mà SePay đang khớp
    expect(q!.payload).toContain("540550000"); // số tiền 50.000
    expect(q!.payload).toContain(info.body.code);
    expect(q!.payload.slice(-4)).toBe(crc16ccitt(q!.payload.slice(0, -4)));
    const withQr = await pdf(invId);
    expect(withQr.status).toBe(200);
    expect((await PDFDocument.load(withQr.buf)).getPageCount()).toBe(1);

    // trả một phần → QR theo số còn nợ mới
    const pay = await api("accountant", "POST", `${V}/debts/payments`, { direction: "in", partnerType: "customer", partnerId: c.id, amount: 20_000, method: "cash", fundId: 1, allocations: [{ invoiceId: invId, amount: 20_000 }] });
    expect(pay.status).toBe(201);
    expect((await invoicePayQr(testEnv, invId))!.payload).toContain("540530000");

    // hoá đơn đã thu đủ khi giao → không QR
    const o2 = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 4 }]);
    const d2 = await deliver(o2.id, 20_000);
    expect(await invoicePayQr(testEnv, d2.invId)).toBeUndefined();
    const noQr = await pdf(d2.invId);
    expect(noQr.status).toBe(200);
    expect(noQr.buf.length).toBeLessThan(withQr.buf.length); // không có khối QR
  });

  it("tắt SePay hoặc chưa có tài khoản nhận → không QR, PDF vẫn ra", async () => {
    const c = await newCustomer();
    const o = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 3 }]);
    const { invId } = await deliver(o.id);
    await setSetting("sepay.enabled", "0");
    expect(await invoicePayQr(testEnv, invId)).toBeUndefined();
    expect((await pdf(invId)).status).toBe(200);
    await setSetting("sepay.enabled", "1");
    await setSetting("payment.bank_account", "");
    expect(await invoicePayQr(testEnv, invId)).toBeUndefined();
  });
});
