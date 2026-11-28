import { describe, expect, it } from "vitest";
import { parseChat } from "../src/worker/services/chat-parse";

const one = (t: string) => parseChat(t).lines[0];

describe("parseChat — tin nhắn mẫu trong ZALO-ORDER mục 1", () => {
  const msg = `Bún : 1,5kg
Đậu : 6 bìa
Trứng gà : 40 quả
Hành ta bóc : 1kg
Xả : 1kg
Bạc hà : 3 lạng
Muống : 1 mớ
Táo : 2kg`;
  const r = parseChat(msg);
  it("đọc đủ 8 dòng, không có ghi chú đơn", () => {
    expect(r.lines).toHaveLength(8);
    expect(r.orderNote).toBe("");
    expect(r.lines.every((l) => l.status === "parsed")).toBe(true);
  });
  it("tên, số lượng, đơn vị", () => {
    expect(r.lines.map((l) => [l.name, l.qty, l.unit])).toEqual([
      ["Bún", 1.5, "kg"], ["Đậu", 6, "bia"], ["Trứng gà", 40, "qua"], ["Hành ta bóc", 1, "kg"],
      ["Xả", 1, "kg"], ["Bạc hà", 3, "lang"], ["Muống", 1, "mo"], ["Táo", 2, "kg"],
    ]);
  });
});

describe("parseChat — các dạng dòng", () => {
  it("Tên SL đvt / Tên - SL / Tên x SL / SL đvt Tên", () => {
    expect(one("Bún 1,5kg")).toMatchObject({ name: "Bún", qty: 1.5, unit: "kg" });
    expect(one("Trứng - 40 quả")).toMatchObject({ name: "Trứng", qty: 40, unit: "qua" });
    expect(one("Chanh x 2kg")).toMatchObject({ name: "Chanh", qty: 2, unit: "kg" });
    expect(one("2kg táo")).toMatchObject({ name: "táo", qty: 2, unit: "kg" });
    expect(one("3 lạng bạc hà")).toMatchObject({ name: "bạc hà", qty: 3, unit: "lang" });
    expect(one("40 quả trứng gà")).toMatchObject({ name: "trứng gà", qty: 40, unit: "qua" });
  });
  it("số thập phân , . và rưỡi / nửa", () => {
    expect(one("Bún : 1.5kg").qty).toBe(1.5);
    expect(one("Bún : 1,5 kg").qty).toBe(1.5);
    expect(one("Táo : 1 rưỡi")).toMatchObject({ qty: 1.5, unit: null });
    expect(one("Táo 1 ký rưỡi")).toMatchObject({ qty: 1.5, unit: "kg" });
    expect(one("Táo nửa ký")).toMatchObject({ name: "Táo", qty: 0.5, unit: "kg" });
    expect(one("nửa ký táo")).toMatchObject({ name: "táo", qty: 0.5, unit: "kg" });
  });
  it("đơn vị: ký/kí/cân = kg, gam, chục, trái", () => {
    expect(one("Cam 3 ký").unit).toBe("kg");
    expect(one("Cam 3 kí").unit).toBe("kg");
    expect(one("Cam 3 cân").unit).toBe("kg");
    expect(one("Gừng 500g")).toMatchObject({ qty: 500, unit: "g" });
    expect(one("Gừng 500 gam").unit).toBe("g");
    expect(one("2 chục trứng")).toMatchObject({ name: "trứng", qty: 2, unit: "chuc" });
    expect(one("Dưa hấu 3 trái")).toMatchObject({ qty: 3, unit: "qua" });
  });
  it("không ghi đơn vị → unit null", () => {
    expect(one("Táo : 2")).toMatchObject({ name: "Táo", qty: 2, unit: null });
  });
  it("đơn vị không nuốt chữ đầu của tên (2 gừng ≠ 2g + ừng)", () => {
    expect(one("2 gừng")).toMatchObject({ name: "gừng", qty: 2, unit: null });
  });
  it("ngoặc → ghi chú dòng", () => {
    expect(one("Táo : 2kg (loại to)")).toMatchObject({ name: "Táo", qty: 2, unit: "kg", note: "loại to" });
  });
});

describe("parseChat — chào hỏi, ký tự đầu dòng, dòng lỗi", () => {
  it("câu chào/dặn → ghi chú đơn, hàng vẫn đọc", () => {
    const r = parseChat("Chị ơi\nBún : 2kg\nCảm ơn chị\nMai giao sớm nhé");
    expect(r.lines).toHaveLength(1);
    expect(r.orderNote).toBe("Chị ơi; Cảm ơn chị; Mai giao sớm nhé");
  });
  it("gạch đầu dòng, số thứ tự, emoji", () => {
    const r = parseChat("- Bún : 1kg\n• Đậu : 6 bìa\n1. Muống : 1 mớ\n2) Xả 1kg\n🥬 Rau cải 2kg\n3️⃣ Táo 2kg");
    expect(r.lines.map((l) => [l.name, l.qty, l.unit])).toEqual([
      ["Bún", 1, "kg"], ["Đậu", 6, "bia"], ["Muống", 1, "mo"], ["Xả", 1, "kg"], ["Rau cải", 2, "kg"], ["Táo", 2, "kg"],
    ]);
  });
  it("ổi không bị tưởng là lời chào", () => {
    expect(one("Ổi 2kg")).toMatchObject({ name: "Ổi", qty: 2, unit: "kg" });
  });
  it("dòng không có số lượng → unparsed để sửa tay", () => {
    const r = parseChat("Táo\nBún : 1kg");
    expect(r.lines[0]).toMatchObject({ status: "unparsed", qty: null, name: "Táo" });
    expect(r.lines[1].status).toBe("parsed");
  });
  it("bỏ dòng trống và \\r", () => {
    expect(parseChat("\r\n\r\nBún 1kg\r\n\r\n").lines).toHaveLength(1);
  });
  it("dấu chấm cuối dòng / kiểu Excel '30.'", () => {
    expect(one("Bắp cải 30.").qty).toBe(30);
    expect(one("Táo 2kg.").qty).toBe(2);
  });
});
