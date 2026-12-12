// @ts-nocheck — giỏ thử nghiệm dựng tối giản, không đủ kiểu đầy đủ
import { describe, it, expect } from "vitest";
import {
  switchBranch, copyToBranches, setBranchQty, afterSaved, cartsToSave, filledBranches, branchCount,
  overwriteTargets, loadBranches, cleanByBranch, vid, parseVid, mergeLines, gridToLine, clearOtherBranches, linesOf, appendLine,
} from "../src/web/screens/ban-le/si-branches";

const prod = (id: number) => ({ id, name: `SP${id}` }) as any;
const line = (id: number, qty: number, key = `k${id}`) => ({ key, product: prod(id), unit: "kg", qty, discount: 0 }) as any;
const cart = (lines: any[] = [], addr = "A1"): any => ({
  id: "t1", cartId: "c1", lines, discount: 0, note: "", customer: null, sellerId: null, charges: [],
  si: { on: true, addressId: addr, window: "", reason: "", vat: {}, auto: true },
});

describe("si-branches: đổi / cất / chép chi nhánh", () => {
  it("đổi chi nhánh cất giỏ cũ và nạp giỏ mới trống", () => {
    const c = switchBranch(cart([line(1, 1000)]), "A2", "CN02");
    expect(c.lines).toEqual([]);
    expect(c.si.addressId).toBe("A2");
    expect(c.si.byBranch.A1.lines).toHaveLength(1);
    const back = switchBranch(c, "A1", "CN01");
    expect(back.lines).toHaveLength(1);
    expect(back.si.byBranch).toBeUndefined();
  });
  it("giỏ chưa gán chi nhánh: dòng thuộc về chi nhánh vừa chọn", () => {
    const c = switchBranch(cart([line(1, 1000)], ""), "A2", "CN02");
    expect(c.lines).toHaveLength(1);
    expect(c.si.addressId).toBe("A2");
    expect(c.si.byBranch).toBeUndefined();
  });
  it("giỏ trống không để lại mục rỗng", () => {
    const c = switchBranch(switchBranch(cart([]), "A2"), "A3");
    expect(c.si.byBranch).toBeUndefined();
  });
  it("chép sang chi nhánh khác: khoá dòng mới, uuid riêng, đè khi đã có", () => {
    const c = copyToBranches(cart([line(1, 2000)]), [{ id: "A2", label: "CN02" }, { id: "A3" }, { id: "A1" }]);
    expect(Object.keys(c.si.byBranch).sort()).toEqual(["A2", "A3"]);
    expect(c.si.byBranch.A2.lines[0].key).not.toBe("k1");
    expect(c.si.byBranch.A2.uuid).not.toBe(c.si.byBranch.A3.uuid);
    expect(overwriteTargets(c, ["A1", "A2", "A9"])).toEqual(["A2"]);
    const c2 = copyToBranches({ ...c, lines: [line(1, 5000)] }, [{ id: "A2" }]);
    expect(c2.si.byBranch.A2.lines[0].qty).toBe(5000);
  });
  it("setBranchQty: sửa, thêm từ proto, xoá khi 0", () => {
    let c = copyToBranches(cart([line(1, 1000)]), [{ id: "A2" }]);
    c = setBranchQty(c, "A2", "CN02", 1, 3000);
    expect(linesOf(c, "A2")).toBe(1);
    expect(c.si.byBranch.A2.lines[0].qty).toBe(3000);
    c = setBranchQty(c, "A3", "CN03", 1, 500, line(1, 1000));
    expect(c.si.byBranch.A3.lines[0].qty).toBe(500);
    c = setBranchQty(c, "A3", "CN03", 1, 0);
    expect(c.si.byBranch.A3).toBeUndefined();
    c = setBranchQty(c, "A1", "CN01", 1, 7000);
    expect(c.lines[0].qty).toBe(7000);
  });
  it("cartsToSave: một chi nhánh = chính tab; nhiều = giỏ ảo tab::addr", () => {
    const one = cart([line(1, 1000)]);
    expect(cartsToSave(one)).toEqual([one]);
    const list = cartsToSave(copyToBranches(one, [{ id: "A2" }]));
    expect(list.map((x) => x.id)).toEqual([vid("t1", "A1"), vid("t1", "A2")]);
    expect(list.every((x) => !x.si.byBranch)).toBe(true);
    expect(parseVid(list[1].id)).toEqual({ tabId: "t1", addr: "A2" });
    expect(parseVid("t1")).toBeNull();
    expect(cartsToSave(cart([]))).toEqual([]);
  });
  it("dòng số lượng 0 không tính là có hàng", () => {
    const c = copyToBranches(cart([line(1, 1000)]), [{ id: "A2" }]);
    const z = { ...c, lines: [line(1, 0)] };
    expect(branchCount(z)).toBe(1);
    expect(filledBranches(z)).toEqual(["A2"]);
  });
  it("afterSaved: bỏ chi nhánh đã lưu, hết thì đóng tab", () => {
    const c = copyToBranches(cart([line(1, 1000)]), [{ id: "A2" }]);
    const s1 = afterSaved(c, "A1")!;
    expect(s1.si!.addressId).toBe("A2");
    expect(s1.lines).toHaveLength(1);
    expect(s1.si!.byBranch).toBeUndefined();
    expect(afterSaved(s1, "A2")).toBeNull();
    const s2 = afterSaved(c, "A2")!;
    expect(s2.si!.addressId).toBe("A1");
    expect(s2.si!.byBranch).toBeUndefined();
  });
  it("loadBranches: chi nhánh đầu thành đang xem, cất chi nhánh đang xem cũ", () => {
    const c = loadBranches(cart([line(9, 1000)], "A9"), [{ id: "A1", label: "CN01", lines: [line(1, 1000)] }, { id: "A2", label: "CN02", lines: [line(2, 0)] }]);
    expect(c.si!.addressId).toBe("A1");
    expect(Object.keys(c.si!.byBranch!).sort()).toEqual(["A2", "A9"]);
    expect(c.si!.byBranch!.A2.lines[0].qty).toBe(0);
    expect(clearOtherBranches(c).si!.byBranch).toBeUndefined();
  });
  it("cleanByBranch bỏ mục hỏng, giữ mục đúng", () => {
    expect(cleanByBranch(null)).toBeUndefined();
    const ok = { lines: [line(1, 1000), { bad: 1 }], uuid: "u", vat: { k1: 800, x: "a" }, note: "n" };
    const r = cleanByBranch({ A1: ok, A2: { lines: "x" }, A3: null })!;
    expect(Object.keys(r)).toEqual(["A1"]);
    expect(r.A1.lines).toHaveLength(1);
    expect(r.A1.vat).toEqual({ k1: 800 });
  });
  it("gridToLine / mergeLines", () => {
    const g = gridToLine({ product: prod(1), unit: "kg", qty: 2000, unitPrice: 12000, vatRateBp: 500 }, { keepPrice: true, withVat: true });
    expect(g.line.priceOverride).toBe(12000);
    expect(g.vat![1]).toBe(500);
    expect(gridToLine({ product: prod(1), unit: "kg", qty: 1, unitPrice: 5 }).line.priceOverride).toBeUndefined();
    const m = mergeLines([line(1, 1000)], [line(1, 4000), line(2, 1000)]);
    expect(m).toHaveLength(2);
    expect(m[0].qty).toBe(4000);
  });
});

describe("Thêm hàng đã có trong giỏ → dòng mới (góp ý khách 12/12/2026)", () => {
  it("appendLine: bắp cải 1 kg rồi 5 kg → hai dòng riêng, khoá khác nhau", () => {
    const p = { id: 7, name: "Bắp cải", baseUnit: "kg", sellByWeight: true } as any;
    let ls = appendLine([], p, "kg");
    expect(ls).toHaveLength(1);
    expect(ls[0].qty).toBe(1); // hàng cân mặc định 1 kg
    ls = appendLine(ls, p, "kg", 5);
    expect(ls.map((l) => l.qty)).toEqual([1, 5]);
    expect(ls[0].key).not.toBe(ls[1].key);
  });
  it("appendLine: hàng đếm thêm hai lần → hai dòng số lượng 1, không cộng dồn", () => {
    const p = { id: 8, name: "Dứa", baseUnit: "qua", sellByWeight: false } as any;
    const ls = appendLine(appendLine([line(1, 2)], p, "qua"), p, "qua", undefined, "kx");
    expect(ls).toHaveLength(3);
    expect(ls.slice(1).map((l) => [l.product.id, l.qty, l.discount])).toEqual([[8, 1, 0], [8, 1, 0]]);
    expect(ls[2].key).toBe("kx");
  });
  it("setBranchQty: ô lưới là tổng — gõ số mới dồn về dòng đầu, bỏ dòng trùng; 0 bỏ hết", () => {
    const base = cart([line(1, 1, "a"), line(2, 3, "b"), line(1, 5, "c")]);
    const c = setBranchQty(base, "A1", "CN01", 1, 4);
    expect(c.lines.map((l) => [l.key, l.qty])).toEqual([["a", 4], ["b", 3]]);
    expect(setBranchQty(base, "A1", "CN01", 1, 0).lines.map((l) => l.key)).toEqual(["b"]);
  });
});
