// PR E — Đơn sỉ: bảng hàng của khách tải muộn không được đổi tab / dòng của đơn sao chép, báo giá, đơn lặp (lỗi E2E b2b "sao chép đủ 3 hàng").
import { describe, expect, it } from "vitest";
import { applySheet, mergeSheet } from "../src/web/screens/donsi/order/sheet-merge";
import type { FLine, Tab } from "../src/web/screens/donsi/order/model";

const line = (id: number, qty: number, extra: Partial<FLine> = {}): FLine =>
  ({ key: `k${id}`, product: { id, name: `Hàng ${id}`, baseUnit: "kg" }, unit: "kg", qty, unitPrice: 10_000, vatRateBp: 0, disc: 0, note: "", ...extra }) as unknown as FLine;
const tab = (over: Partial<Tab>): Tab => ({ key: "t", customerId: "7", addressId: "1", date: "2026-12-07", window: "", note: "", discount: 0, discountReason: "", lines: [], uuid: "u", ...over });
const sheet = [1, 2, 3, 4, 5].map((productId) => ({ productId, name: `Hàng ${productId}`, baseUnit: "kg", units: [], unitPrice: 12_000, priceSource: "customer", vatRateBp: 0 }));

describe("applySheet (trộn bảng hàng của khách)", () => {
  it("tab mới chưa chọn cách nhập → 'Nhập theo bảng', trộn đủ hàng của bảng", () => {
    const r = applySheet(tab({}), "7", sheet);
    expect(r.mode).toBe("bang");
    expect(r.sheetFor).toBe("7");
    expect(r.lines.map((l) => l.product.id)).toEqual([1, 2, 3, 4, 5]);
    expect(r.lines.every((l) => l.qty === 0 && l.fromSheet)).toBe(true);
  });

  it("đơn sao chép (Tìm từng món, đã chốt) → giữ nguyên cách nhập và ĐÚNG 3 dòng nguồn, số lượng không đổi", () => {
    const src = [line(2, 3000), line(9, 2000), line(4, 1500)];
    const t = tab({ mode: "tim", modePicked: true, lines: src });
    const r = applySheet(t, "7", sheet);
    expect(r.mode).toBe("tim");
    expect(r.lines).toHaveLength(3);
    expect(r.lines.map((l) => [l.product.id, l.qty])).toEqual([[2, 3000], [9, 2000], [4, 1500]]);
    expect(r.sheetFor).toBe("7");
    // tải lại bảng lần nữa: không đổi gì
    expect(applySheet(r, "7", sheet)).toBe(r);
  });

  it("đã chọn 'Nhập theo bảng' sẵn: dòng nguồn giữ nguyên số lượng, chỉ thêm hàng còn thiếu", () => {
    const r = applySheet(tab({ mode: "bang", modePicked: true, lines: [line(2, 3000)] }), "7", sheet);
    expect(r.mode).toBe("bang");
    expect(r.lines.find((l) => l.product.id === 2)!.qty).toBe(3000);
    expect(r.lines.filter((l) => l.product.id === 2)).toHaveLength(1);
    expect(r.lines).toHaveLength(5);
  });

  it("bảng của khách khác không đụng tới tab; đổi khách bỏ dòng bảng cũ chưa nhập", () => {
    const t = tab({ customerId: "8" });
    expect(applySheet(t, "7", sheet)).toBe(t);
    const old = mergeSheet(tab({}), sheet.slice(0, 2)); // sheetFor = 7
    const moved = { ...old, customerId: "8", lines: [...old.lines, line(9, 1000)] };
    const r = applySheet(moved, "8", sheet.slice(3));
    expect(r.lines.map((l) => l.product.id)).toEqual([9, 4, 5]);
  });
});
