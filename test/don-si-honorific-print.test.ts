// Ngôn xưng theo khách trong mẫu tin Zalo + ghi chú/tiêu đề in theo chi nhánh (phiếu soạn, phiếu giao, PDF hoá đơn)
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import { TEMPLATE_DEFS, TEMPLATE_VARS, renderTemplate } from "../src/worker/services/message-templates";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { db, deliver, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
beforeAll(async () => {
  await seedProducts();
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
});
const render = (template: string, orderId: number) => api("manager", "POST", `${V}/b2b/message-templates/render`, { template, orderId });

describe("ngôn xưng theo khách", () => {
  it("cả 10 mẫu có {xung_ho}; không có biến giá vốn/lãi", () => {
    expect(TEMPLATE_DEFS).toHaveLength(10);
    for (const t of TEMPLATE_DEFS) expect(t.text, t.id).toContain("{xung_ho}");
    expect(TEMPLATE_VARS.map((v) => v.name).join(",")).not.toMatch(/gia_von|loi_nhuan|lai_gop|noi_bo/);
  });

  it("mặc định 'quý khách'; khách chọn 'anh'/'chị' thì mọi mẫu dùng đúng; đứng đầu câu viết hoa", async () => {
    const def = await newCustomer();
    const anh = await newCustomer({ honorific: "anh" });
    expect(anh.id).toBeTruthy();
    expect((await api("manager", "GET", `${V}/customers/${anh.id}`)).body.honorific).toBe("anh");
    expect((await api("manager", "GET", `${V}/customers/${def.id}`)).body.honorific).toBeNull();
    const o1 = await newOrder(def.id, def.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }]);
    const o2 = await newOrder(anh.id, anh.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }]);
    const a = (await render("order_confirm", o1.id)).body.text as string;
    const b = (await render("order_confirm", o2.id)).body.text as string;
    expect(a).toContain("Cảm ơn quý khách đã đặt hàng");
    expect(b).toContain("Cảm ơn anh đã đặt hàng");
    expect(b).not.toContain("quý khách");
    expect((await render("preparing", o1.id)).body.text).toContain(". Quý khách cần đổi gì");
    expect((await render("preparing", o2.id)).body.text).toContain(". Anh cần đổi gì");
    for (const t of TEMPLATE_DEFS) {
      const r = await render(t.id, o2.id);
      expect(r.status, t.id).toBe(200);
      expect(r.body.text, t.id).toMatch(/[Aa]nh/);
      expect(r.body.text, t.id).not.toContain("{");
    }
    // đổi ngôn xưng sau khi tạo
    const cur = (await api("manager", "GET", `${V}/customers/${def.id}`)).body;
    expect((await api("manager", "PUT", `${V}/customers/${def.id}`, { version: cur.version, honorific: "chị" })).status).toBe(200);
    expect((await render("thanks", o1.id)).body.text).toContain("Hẹn chị đơn kế tiếp");
    const clear = (await api("manager", "GET", `${V}/customers/${def.id}`)).body;
    await api("manager", "PUT", `${V}/customers/${def.id}`, { version: clear.version, honorific: "" });
    expect((await render("thanks", o1.id)).body.text).toContain("Hẹn quý khách đơn kế tiếp");
  });

  it("renderTemplate: viết hoa đầu câu và đầu dòng, giữa câu giữ nguyên", () => {
    expect(renderTemplate("{xung_ho} ơi. Cảm ơn {xung_ho}.\n{xung_ho} nhé", { xung_ho: "chị" })).toBe("Chị ơi. Cảm ơn chị.\nChị nhé");
  });
});

describe("mẫu in theo chi nhánh", () => {
  it("ghi chú in có trên chi tiết đơn, phiếu soạn gộp và PDF hoá đơn (bản chụp lúc lập)", async () => {
    const c = await newCustomer({ addresses: [
      { label: "CN Cổng sau", address: "9 Phố Hàng", isDefault: true, printTitle: "NHÀ HÀNG SEN - BẾP", printNote: "Giao cổng sau, gặp bếp trưởng" },
      { label: "CN Thường", address: "10 Phố Hàng" },
    ] }, 0);
    const [a1, a2] = c.addresses as any[];
    expect(a1.printNote).toBe("Giao cổng sau, gặp bếp trưởng");
    const o = await newOrder(c.id, a1.id, [{ productId: 940, unit: "bo", qty: 3 }]);
    const o2 = await newOrder(c.id, a2.id, [{ productId: 940, unit: "bo", qty: 2 }]);
    const det = (await api("manager", "GET", `${V}/b2b/orders/${o.id}`)).body;
    expect(det).toMatchObject({ addressPrintTitle: "NHÀ HÀNG SEN - BẾP", addressPrintNote: "Giao cổng sau, gặp bếp trưởng" });
    expect((await api("manager", "GET", `${V}/b2b/orders/${o2.id}`)).body.addressPrintNote).toBeNull();
    const pl = (await api("manager", "GET", `${V}/b2b/pick-list?date=${det.deliveryDate}`)).body;
    const entries = pl.items.flatMap((i: any) => i.orders).filter((x: any) => x.orderId === o.id);
    expect(entries[0]).toMatchObject({ printTitle: "NHÀ HÀNG SEN - BẾP", printNote: "Giao cổng sau, gặp bếp trưởng" });

    const { invId } = await deliver(o.id);
    expect(await db().prepare(`SELECT print_title t, print_note n FROM invoices WHERE id = ?`).bind(invId).first()).toEqual({ t: "NHÀ HÀNG SEN - BẾP", n: "Giao cổng sau, gặp bếp trưởng" });
    // đổi ghi chú chi nhánh sau đó không làm đổi hoá đơn đã lập
    expect((await api("manager", "PUT", `${V}/customers/${c.id}/addresses/${a1.id}`, { printNote: "Giao cổng trước" })).status).toBe(200);
    expect((await db().prepare(`SELECT print_note n FROM invoices WHERE id = ?`).bind(invId).first<any>())!.n).toBe("Giao cổng sau, gặp bếp trưởng");
    const token = await login("owner");
    const res = await app.request(`${V}/invoices/${invId}/pdf`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(res.status).toBe(200);
    expect((await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))).getPageCount()).toBe(1);
  });
});
