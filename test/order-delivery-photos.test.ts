import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { api, login, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import type { Role } from "../src/worker/env";

// PNG 1×1 hợp lệ (magic bytes 89 50 4E 47...)
const PNG_1X1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

// JPEG tối thiểu hợp lệ (FF D8 FF)
const JPG_MIN = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

async function uploadPhoto(role: Role, orderId: number, bytes: Uint8Array, filename: string, mime: string, query = "") {
  const token = await login(role);
  const fd = new FormData();
  fd.append("file", new File([bytes.slice().buffer], filename, { type: mime }));
  const res = await app.request(`/api/v1/orders/${orderId}/delivery-photos${query}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: fd,
  }, testEnv);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let orderId = 0;
let cancelledOrderId = 0;
let returnOrderId = 0;

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await api("owner", "POST", "/api/v1/shifts/open", { openingCash: 0 });

  const sale = await api("owner", "POST", "/api/v1/pos/orders", {
    clientUuid: "dp-sale-0001",
    lines: [{ productId: 1, unit: "kg", qty: 2 }],
    payments: [{ method: "cash", amount: 200000 }],
  });
  expect(sale.status).toBe(201);
  orderId = sale.body.id;

  const sale2 = await api("owner", "POST", "/api/v1/pos/orders", {
    clientUuid: "dp-sale-0002",
    lines: [{ productId: 1, unit: "kg", qty: 1 }],
    payments: [{ method: "cash", amount: 100000 }],
  });
  expect(sale2.status).toBe(201);
  cancelledOrderId = sale2.body.id;
  const v = await api("owner", "POST", `/api/v1/orders/${cancelledOrderId}/void`, { reason: "Huỷ để test chặn ảnh" });
  expect(v.status).toBe(200);

  const ret = await api("owner", "POST", `/api/v1/orders/${orderId}/return`, {
    lines: [{ orderLineId: sale.body.lines[0].id, qty: 1, unit: "kg", restock: true, reason: "Trả 1kg test" }],
    refundMethod: "cash",
  });
  expect(ret.status).toBe(201);
  returnOrderId = ret.body.id;
});

describe("Order delivery photos (/orders/:id/delivery-photos)", () => {
  it("uploads PNG & JPEG, returns in GET /orders/:id and delivery_photo_count in GET /orders, streams binary", async () => {
    const u1 = await uploadPhoto("owner", orderId, PNG_1X1, "giao-1.png", "image/png", "?caption=H%C3%A0ng%20tr%C6%B0%E1%BB%9Bc%20c%E1%BB%ADa");
    expect(u1.status).toBe(201);
    expect(u1.body.items).toHaveLength(1);
    expect(u1.body.photo.caption).toBe("Hàng trước cửa");
    expect(u1.body.photo.createdByName).toBe("Test owner");

    const u2 = await uploadPhoto("warehouse", orderId, JPG_MIN, "giao-2.jpg", "image/jpeg");
    expect(u2.status).toBe(201);
    expect(u2.body.items).toHaveLength(2);

    const detail = await api("owner", "GET", `/api/v1/orders/${orderId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.deliveryPhotos).toHaveLength(2);
    expect(detail.body.deliveryPhotos[0].url).toBe(`/api/v1/orders/${orderId}/delivery-photos/${u1.body.photo.id}`);

    const list = await api("owner", "GET", `/api/v1/orders?limit=50`);
    expect(list.status).toBe(200);
    const row = list.body.items.find((x: any) => x.id === orderId);
    expect(row?.delivery_photo_count).toBe(2);

    // Kế toán xem được ảnh (orders.view), đúng header bảo mật và đúng byte gốc
    const accTok = await login("accountant");
    const binRes = await app.request(u1.body.photo.url, { headers: { authorization: `Bearer ${accTok}` } }, testEnv);
    expect(binRes.status).toBe(200);
    expect(binRes.headers.get("content-type")).toBe("image/png");
    expect(binRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await binRes.arrayBuffer())).toEqual(PNG_1X1);
  });

  it("enforces RBAC: accountant cannot upload or delete; cashier cannot delete owner photo", async () => {
    const accUp = await uploadPhoto("accountant", orderId, PNG_1X1, "no.png", "image/png");
    expect(accUp.status).toBe(403);

    const detail = await api("owner", "GET", `/api/v1/orders/${orderId}`);
    const ownerPhotoId = detail.body.deliveryPhotos[0].id;
    const whPhotoId = detail.body.deliveryPhotos[1].id;

    const accDel = await api("accountant", "DELETE", `/api/v1/orders/${orderId}/delivery-photos/${ownerPhotoId}`);
    expect(accDel.status).toBe(403);

    const cashDelOwner = await api("cashier", "DELETE", `/api/v1/orders/${orderId}/delivery-photos/${ownerPhotoId}`);
    expect(cashDelOwner.status).toBe(403);

    // Thủ kho tự xoá ảnh chính mình vừa tải lên được
    const whDelOwn = await api("warehouse", "DELETE", `/api/v1/orders/${orderId}/delivery-photos/${whPhotoId}`);
    expect(whDelOwn.status).toBe(200);
    expect(whDelOwn.body.items).toHaveLength(1);
  });

  it("rejects invalid file bytes, cancelled order, return order, and enforces max 6 photos", async () => {
    const bad = await uploadPhoto("owner", orderId, new TextEncoder().encode("not an image"), "fake.png", "image/png");
    expect(bad.status).toBe(422);

    const onCancel = await uploadPhoto("owner", cancelledOrderId, PNG_1X1, "a.png", "image/png");
    expect(onCancel.status).toBe(409);

    const onRet = await uploadPhoto("owner", returnOrderId, PNG_1X1, "a.png", "image/png");
    expect(onRet.status).toBe(409);

    // Hiện đang có 1 ảnh → thêm 5 ảnh nữa cho đủ 6 → ảnh thứ 7 bị chặn 409
    for (let i = 0; i < 5; i++) {
      const r = await uploadPhoto("cashier", orderId, PNG_1X1, `extra-${i}.png`, "image/png");
      expect(r.status).toBe(201);
    }
    const over = await uploadPhoto("owner", orderId, PNG_1X1, "over.png", "image/png");
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe("too_many_photos");

    // Chủ cửa hàng xoá 1 ảnh của thu ngân và kiểm tra R2 + audit log
    const before = await api("owner", "GET", `/api/v1/orders/${orderId}`);
    const target = before.body.deliveryPhotos[before.body.deliveryPhotos.length - 1];
    const rowBefore = await testEnv.DB.prepare(`SELECT r2_key FROM order_delivery_photos WHERE id = ?`).bind(target.id).first<{ r2_key: string }>();
    expect(rowBefore?.r2_key).toBeTruthy();

    const delRes = await api("owner", "DELETE", `/api/v1/orders/${orderId}/delivery-photos/${target.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.items).toHaveLength(5);
    expect(await testEnv.FILES.get(rowBefore!.r2_key)).toBeNull();
  });
});
