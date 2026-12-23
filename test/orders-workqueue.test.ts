// Công việc hôm nay & Tổng hợp sản phẩm (/orders/work-queue, /orders/aggregate-products, /orders/work-queue/advance)
import { beforeAll, describe, expect, it } from "vitest";
import { api } from "./helpers";
import { extractArea, classifyWorkTab } from "../src/worker/routes/order-workqueue";
import { db, newCustomer, newOrder, seedProducts, tomorrow, uuid, V } from "./don-si-fixtures";

beforeAll(async () => {
  await seedProducts();
});

describe("phân loại tab công việc & trích khu vực", () => {
  it("extractArea ưu tiên customers.area → zoneName → quận/huyện từ địa chỉ", () => {
    expect(extractArea("Cầu Giấy", "Nội thành", "Số 1, Tây Hồ, Hà Nội")).toBe("Cầu Giấy");
    expect(extractArea("", "Tây Hồ", "Số 1, Ba Đình, Hà Nội")).toBe("Tây Hồ");
    expect(extractArea(null, null, "Lô C7 C8, Mandarin Garden, Yên Hoà, Cầu Giấy, Hà Nội")).toBe("Cầu Giấy");
    expect(extractArea(null, null, "Một dòng ngắn")).toBeNull();
  });

  it("classifyWorkTab phân đúng 4 tab trạng thái", () => {
    const cutoff = "2026-12-10T00:00:00.000Z";
    expect(classifyWorkTab({ kind: "sale", status: "new" }, cutoff)).toBe("pending");
    expect(classifyWorkTab({ kind: "sale", status: "awaiting_payment" }, cutoff)).toBe("pending");
    expect(classifyWorkTab({ kind: "sale", status: "confirmed" }, cutoff)).toBe("preparing");
    expect(classifyWorkTab({ kind: "sale", status: "preparing" }, cutoff)).toBe("preparing");
    expect(classifyWorkTab({ kind: "sale", status: "shipping" }, cutoff)).toBe("shipping");
    expect(classifyWorkTab({ kind: "sale", status: "delivery_failed" }, cutoff)).toBe("issues");
    expect(classifyWorkTab({ kind: "sale", status: "preparing", weight_adjust_status: "pending_customer" }, cutoff)).toBe("issues");
    expect(classifyWorkTab({ kind: "sale", status: "completed", refund_due: 50_000 }, cutoff)).toBe("issues");
    expect(classifyWorkTab({ kind: "return", status: "completed", created_at: "2026-12-15T00:00:00.000Z" }, cutoff)).toBe("issues");
    expect(classifyWorkTab({ kind: "sale", status: "completed" }, cutoff)).toBeNull();
    expect(classifyWorkTab({ kind: "sale", status: "cancelled" }, cutoff)).toBeNull();
  });
});

describe("API /orders/work-queue, /orders/aggregate-products và /orders/work-queue/advance", () => {
  it("liệt kê đúng 4 tab, lọc Khu vực, tổng hợp sản phẩm kèm tồn kho và chuyển bước 1 bấm", async () => {
    const c1 = await newCustomer({
      name: "Nhà hàng Làng Ta",
      area: "Cầu Giấy",
      addresses: [{ label: "CS Yên Hoà", address: "Lô C7 C8, Mandarin Garden, Yên Hoà, Cầu Giấy, Hà Nội", isDefault: true }],
    }, 0);
    const c2 = await newCustomer({
      name: "Nhà hàng Kobul",
      area: "Tây Hồ",
      addresses: [{ label: "CS Ciputra", address: "LK45-IA20 Ciputra, Phú Thượng, Tây Hồ, Hà Nội", isDefault: true }],
    }, 0);

    // Tạo 2 đơn B2B (tự xác nhận → status = confirmed, thuộc tab Chuẩn bị hàng)
    const o1 = await newOrder(c1.id, c1.addresses[0].id, [
      { productId: 940, unit: "bo", qty: 4 },
      { productId: 941, unit: "kg", qty: 3.5 },
    ]);
    await db().prepare(`UPDATE orders SET delivery_window = '06:00 - 08:00' WHERE id = ?`).bind(o1.id).run();
    const o2 = await newOrder(c2.id, c2.addresses[0].id, [
      { productId: 940, unit: "bo", qty: 6 },
    ]);

    // Tạo 1 đơn nháp rồi đưa về trạng thái new (Chờ xác nhận) chưa giữ hàng
    const oPending = await api("manager", "POST", `${V}/b2b/orders`, {
      customerId: c1.id,
      addressId: c1.addresses[0].id,
      deliveryDate: tomorrow(),
      clientUuid: uuid(),
      draft: true,
      lines: [{ productId: 941, unit: "kg", qty: 2 }],
    });
    expect(oPending.status).toBe(201);
    const pendingId = oPending.body.id as number;
    await db().prepare(`UPDATE orders SET status = 'new', delivery_window = '08:00 - 10:00' WHERE id = ?`).bind(pendingId).run();

    // 1. Kiểm tra work-queue tab preparing & pending + lọc Khu vực
    const prep = await api("owner", "GET", `${V}/orders/work-queue?tab=preparing`);
    expect(prep.status).toBe(200);
    expect(prep.body.counts.preparing).toBeGreaterThanOrEqual(2);
    expect(prep.body.counts.pending).toBeGreaterThanOrEqual(1);
    expect(prep.body.areas).toContain("Cầu Giấy");
    expect(prep.body.areas).toContain("Tây Hồ");
    const row1 = prep.body.items.find((x: any) => x.id === o1.id);
    expect(row1).toMatchObject({
      customerName: "Nhà hàng Làng Ta",
      area: "Cầu Giấy",
      lineCount: 2,
      deliveryWindow: "06:00 - 08:00",
    });
    expect(row1.deliveryAddress).toContain("Mandarin Garden");
    expect(row1.nextAction?.action).toBe("ready_to_ship");

    const onlyCg = await api("owner", "GET", `${V}/orders/work-queue?tab=preparing&area=${encodeURIComponent("Cầu Giấy")}`);
    expect(onlyCg.body.items.some((x: any) => x.id === o1.id)).toBe(true);
    expect(onlyCg.body.items.some((x: any) => x.id === o2.id)).toBe(false);

    // 2. Tổng hợp sản phẩm từ 2 đơn đã chọn
    const agg = await api("owner", "POST", `${V}/orders/aggregate-products`, { orderIds: [o1.id, o2.id] });
    expect(agg.status).toBe(200);
    expect(agg.body.orderCount).toBe(2);
    expect(agg.body.productCount).toBe(2);
    const p940 = agg.body.items.find((x: any) => x.productId === 940);
    const p941 = agg.body.items.find((x: any) => x.productId === 941);
    expect(p940.totalBaseMilli).toBe(10_000); // 4 + 6 bó
    expect(p940.orders).toHaveLength(2);
    expect(p941.totalBaseMilli).toBe(3_500);
    expect(typeof p940.stockOnHandMilli).toBe("number");

    // 3. Chuyển bước 1 bấm: confirm đơn new → preparing, rồi ready_to_ship → shipping
    const advConfirm = await api("manager", "POST", `${V}/orders/work-queue/advance`, { orderIds: [pendingId], action: "confirm" });
    expect(advConfirm.status).toBe(200);
    expect(advConfirm.body.updated).toHaveLength(1);
    expect(advConfirm.body.updated[0].status).toBe("confirmed");

    const advShip = await api("manager", "POST", `${V}/orders/work-queue/advance`, { orderIds: [o1.id, o2.id], action: "ready_to_ship" });
    expect(advShip.status).toBe(200);
    expect(advShip.body.updated).toHaveLength(2);
    expect(advShip.body.failed).toHaveLength(0);

    // Đơn đã chuyển sang tab shipping và có phiếu giao activeDeliveryId
    const shipTab = await api("owner", "GET", `${V}/orders/work-queue?tab=shipping`);
    const shipped1 = shipTab.body.items.find((x: any) => x.id === o1.id);
    expect(shipped1).toBeTruthy();
    expect(shipped1.activeDeliveryId).toBeTruthy();
    expect(shipped1.nextAction?.action).toBe("open_delivery");

    // Xác minh phiếu giao trong DB ở trạng thái shipping
    const delRow = await db().prepare(`SELECT status FROM deliveries WHERE id = ?`).bind(shipped1.activeDeliveryId).first<{ status: string }>();
    expect(delRow?.status).toBe("shipping");
  });
});
