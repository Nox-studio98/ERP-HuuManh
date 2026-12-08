import { describe, expect, it } from "vitest";
import { reformat, moneyText } from "../src/web/money-caret";

describe("money-caret.reformat", () => {
  it("gõ thêm chữ số: nhóm lại và con trỏ ở cuối", () => {
    expect(reformat("1234", 4)).toMatchObject({ text: "1,234", caret: 5 });
    expect(reformat("1,2345", 6)).toMatchObject({ text: "12,345", caret: 6 });
  });
  it("gõ giữa số: con trỏ giữ đúng số chữ số phía trước", () => {
    expect(reformat("1,3500,000", 4)).toMatchObject({ text: "13,500,000", caret: 4 });
    expect(reformat("1,3,00,000", 4)).toMatchObject({ text: "1,300,000", caret: 3 });
  });
  it("xoá giữa số", () => {
    expect(reformat("1,00,000", 3)).toMatchObject({ text: "100,000", caret: 2 });
    expect(reformat("", 0)).toMatchObject({ text: "", caret: 0 });
  });
  it("bỏ ký tự lạ và số 0 đầu", () => {
    expect(reformat("12a3", 3)).toMatchObject({ text: "123", caret: 2 });
    expect(reformat("0012", 3)).toMatchObject({ text: "12", caret: 1 });
    expect(reformat("1.500.000", 9)).toMatchObject({ text: "1,500,000", caret: 9 });
  });
  it("tối đa 12 chữ số", () => {
    expect(reformat("1234567890123", 13).digits).toHaveLength(12);
  });
  it("số âm chỉ khi cho phép", () => {
    expect(reformat("-5000", 5, { allowNegative: true })).toMatchObject({ text: "-5,000", caret: 6, negative: true });
    expect(reformat("-5000", 5)).toMatchObject({ text: "5,000", negative: false });
    expect(reformat("-", 1, { allowNegative: true })).toMatchObject({ text: "-", caret: 1 });
  });
  it("moneyText", () => {
    expect(moneyText(0)).toBe("");
    expect(moneyText(1300000)).toBe("1,300,000");
    expect(moneyText(-2500)).toBe("-2,500");
    expect(moneyText(0, true)).toBe("0");
  });
});
