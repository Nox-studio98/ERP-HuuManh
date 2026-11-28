import { describe, expect, it } from "vitest";
import { mapColumns, normName, parseQty, parseSheet, SheetError } from "../src/worker/services/sheet-parse";

const T = (rows: string[][]) => rows.map((r) => r.join("\t")).join("\n");

// bảng mẫu mục 9.1 (ZALO-ORDER.md)
const SAMPLE = T([
  ["TÊN NVL", "ĐVT GỌI HÀNG", "TỔNG SL", "Xã Đàn", "Láng Hạ", "Nguyễn Khang", "Linh Đàm", "Kho Đức Thượng", "Cầu Giấy"],
  ["Bắp cải tím", "kg", "4.5", "0.5", "", "1.5", "1.", "", ""],
  ["Bắp cải trắng", "kg", "30.", "3.", "1.", "3.", "4.", "", ""],
  ["Củ cải trắng", "kg", "140.5", "", "", "", "", "140.", ""],
  ["Nấm kim châm", "gói", "5.", "", "", "1.", "", "", ""],
]);

describe("parseQty", () => {
  it("đọc số kiểu Excel", () => {
    expect(parseQty("30.")).toEqual({ value: 30, bad: false });
    expect(parseQty("1.")).toEqual({ value: 1, bad: false });
    expect(parseQty("0,5").value).toBe(0.5);
    expect(parseQty("0.5").value).toBe(0.5);
    expect(parseQty(" 2 ").value).toBe(2);
    expect(parseQty("1.234,5").value).toBe(1234.5);
    expect(parseQty("1,234.5").value).toBe(1234.5);
  });
  it("ô trống không lỗi, chữ là lỗi", () => {
    expect(parseQty("")).toEqual({ value: null, bad: false });
    expect(parseQty("  ")).toEqual({ value: null, bad: false });
    expect(parseQty("abc").bad).toBe(true);
    expect(parseQty("2kg").bad).toBe(true);
    expect(parseQty(".").bad).toBe(true);
  });
});

describe("parseSheet", () => {
  it("nhận cột Tên/ĐVT/TỔNG theo tên, còn lại là chi nhánh; ô trống = không đặt", () => {
    const r = parseSheet(SAMPLE);
    expect(r.hasHeader).toBe(true);
    expect([r.nameCol, r.unitCol, r.totalCol]).toEqual([0, 1, 2]);
    expect(r.columns.map((c) => c.header)).toEqual(["Xã Đàn", "Láng Hạ", "Nguyễn Khang", "Linh Đàm", "Kho Đức Thượng"]);
    expect(r.rows.map((x) => x.name)).toEqual(["Bắp cải tím", "Bắp cải trắng", "Củ cải trắng", "Nấm kim châm"]);
    expect(r.rows[0].cells).toEqual([0.5, null, 1.5, 1, null]);
    expect(r.rows[0].unit).toBe("kg");
    expect(r.rows[1].cells).toEqual([3, 1, 3, 4, null]);
    expect(r.rows[2].cells).toEqual([null, null, null, null, 140]);
  });

  it("bỏ cột trống cả cột (Cầu Giấy) và nói rõ trong cảnh báo", () => {
    const r = parseSheet(SAMPLE);
    expect(r.columns.some((c) => c.header === "Cầu Giấy")).toBe(false);
    expect(r.droppedEmptyColumns).toEqual(["Cầu Giấy"]);
    expect(r.warnings.some((w) => w.kind === "empty_column")).toBe(true);
  });

  it("TỔNG khách ghi ≠ tổng các cột → cảnh báo, không dùng TỔNG tạo đơn", () => {
    const r = parseSheet(SAMPLE);
    // Bắp cải tím: 0.5+1.5+1 = 3 ≠ 4.5 ; Bắp cải trắng 3+1+3+4 = 11 ≠ 30 ; Củ cải 140 ≠ 140.5 ; Nấm 1 ≠ 5
    expect(r.rows.map((x) => x.totalMismatch)).toEqual([true, true, true, true]);
    expect(r.rows[0]).toMatchObject({ declaredTotal: 4.5, sum: 3 });
    expect(r.warnings.filter((w) => w.kind === "total_mismatch")).toHaveLength(4);
    // số ô vẫn là số trong các cột
    expect(r.rows[1].sum).toBe(11);
  });

  it("TỔNG khớp → không cảnh báo", () => {
    const r = parseSheet(T([["TÊN NVL", "ĐVT", "TỔNG", "A", "B"], ["Hành lá", "kg", "1,5", "0,5", "1"]]));
    expect(r.rows[0].totalMismatch).toBe(false);
    expect(r.warnings).toEqual([]);
  });

  it("không có cột TỔNG: vẫn đọc được", () => {
    const r = parseSheet(T([["Tên hàng", "ĐVT", "Chi nhánh 1", "Chi nhánh 2"], ["Cam", "kg", "2", "3"]]));
    expect(r.totalCol).toBeNull();
    expect(r.rows[0]).toMatchObject({ declaredTotal: null, totalMismatch: false, sum: 5 });
  });

  it("cột kho trung tâm là một cột như mọi cột khác", () => {
    const r = parseSheet(SAMPLE);
    const kho = r.columns.find((c) => c.header === "Kho Đức Thượng")!;
    expect(kho.norm).toBe("khoducthuong");
  });

  it("tiêu đề lạ: coi cột đầu là tên, dòng đầu là tiêu đề, cột 2 chữ ngắn là ĐVT; có cảnh báo", () => {
    const r = parseSheet(T([["Món khách gọi", "Đơn vị gọi", "CN1", "CN2"], ["Cam", "kg", "1", "2"], ["Xoài", "kg", "3", ""]]));
    // "Đơn vị gọi" được nhận là ĐVT (donvi...), "Món khách gọi" không nhận ra → cột đầu
    expect(r.nameCol).toBe(0);
    expect(r.unitCol).toBe(1);
    expect(r.columns.map((c) => c.header)).toEqual(["CN1", "CN2"]);
    expect(r.warnings.some((w) => w.kind === "header_guess")).toBe(true);
    // không có từ khoá nào: dòng đầu là tiêu đề, cột đầu là tên, cột 2 chữ ngắn là ĐVT
    const r2 = parseSheet(T([["Món", "ĐV", "A", "B"], ["Cam", "kg", "1", "2"]]));
    expect(r2.nameCol).toBe(0);
    expect(r2.unitCol).toBe(1);
    expect(r2.columns.map((c) => c.header)).toEqual(["A", "B"]);
    expect(r2.warnings.some((w) => w.kind === "header_guess")).toBe(true);
  });

  it("ô chữ / số âm bị bỏ và cảnh báo; 0 = không đặt", () => {
    const r = parseSheet(T([["TÊN", "ĐVT", "A", "B", "C"], ["Cam", "kg", "abc", "-1", "0"], ["Xoài", "kg", "1", "", ""]]));
    expect(r.rows[0].cells).toEqual([null, null, null]);
    expect(r.warnings.map((w) => w.kind)).toEqual(expect.arrayContaining(["bad_cell", "negative_cell"]));
    expect(r.columns.map((c) => c.header)).toEqual(["A", "B", "C"]);
  });

  it("bỏ dòng 'Tổng cộng' cuối bảng, dòng trống, CRLF, ô bọc nháy", () => {
    const tsv = 'TÊN NVL\tĐVT\tA\tB\r\n"Cam sành"\tkg\t1\t2\r\n\r\nTổng cộng\t\t1\t2\r\n';
    const r = parseSheet(tsv);
    expect(r.rows.map((x) => x.name)).toEqual(["Cam sành"]);
    expect(r.warnings.some((w) => w.kind === "skipped_row")).toBe(true);
  });

  it("cột trùng tên được đánh dấu duplicateOf", () => {
    const r = parseSheet(T([["TÊN", "ĐVT", "Xã Đàn", "xa dan"], ["Cam", "kg", "1", "2"]]));
    expect(r.columns[1].duplicateOf).toBe(r.columns[0].index);
    expect(r.warnings.some((w) => w.kind === "duplicate_column")).toBe(true);
  });

  it("giới hạn 200 hàng × 40 cột, bảng rỗng", () => {
    const big = T([["TÊN", "ĐVT", "A"], ...Array.from({ length: 201 }, (_, i) => [`H${i}`, "kg", "1"])]);
    expect(() => parseSheet(big)).toThrow(SheetError);
    const wide = T([["TÊN", "ĐVT", ...Array.from({ length: 41 }, (_, i) => `C${i}`)], ["Cam", "kg", ...Array.from({ length: 41 }, () => "1")]]);
    expect(() => parseSheet(wide)).toThrow(/tối đa 40 cột/);
    expect(() => parseSheet("  \n\n")).toThrow(/Chưa có dữ liệu/);
    expect(() => parseSheet(T([["TÊN", "ĐVT", "A"], ["Cam", "kg", ""]]))).toThrow(/không tìm thấy cột chi nhánh/i);
    const exact = T([["TÊN", "ĐVT", ...Array.from({ length: 40 }, (_, i) => `C${i}`)], ["Cam", "kg", ...Array.from({ length: 40 }, () => "1")]]);
    expect(parseSheet(exact).columns).toHaveLength(40);
  });
});

describe("mapColumns (ghép cột theo TÊN)", () => {
  const addrs = [{ id: 1, label: "Xã Đàn" }, { id: 2, label: "Láng Hạ" }, { id: 3, label: "Kho Đức Thượng" }, { id: 4, label: "Hương Sen - Linh Đàm" }];
  const cols = (...h: string[]) => h.map((x, i) => ({ index: i + 3, header: x, norm: normName(x), duplicateOf: null as number | null }));

  it("trùng nhãn sau khi bỏ dấu", () => {
    const m = mapColumns(cols("XA DAN", "lang ha", "Kho Đức Thượng"), addrs, []);
    expect(m.map((x) => [x.status, x.addressId])).toEqual([["exact", 1], ["exact", 2], ["exact", 3]]);
  });
  it("bảng nhớ thắng và không phụ thuộc thứ tự cột", () => {
    const saved = [{ columnNorm: "ngkhang", addressId: 2 }, { columnNorm: "caugiay", addressId: null }];
    const a = mapColumns(cols("Ng. Khang", "Xã Đàn", "Cầu Giấy"), addrs, saved);
    const b = mapColumns(cols("Xã Đàn", "Ng. Khang"), addrs, saved);
    expect(a[0]).toMatchObject({ status: "saved", addressId: 2 });
    expect(b[1]).toMatchObject({ status: "saved", addressId: 2 });
    expect(b[0]).toMatchObject({ status: "exact", addressId: 1 });
  });
  it("cột nhớ là 'bỏ cột'", () => {
    const m = mapColumns(cols("Cầu Giấy"), addrs, [{ columnNorm: "caugiay", addressId: null }]);
    expect(m[0].status).toBe("skipped");
  });
  it("chứa duy nhất → đoán; cột mới → chưa ghép kèm gợi ý các địa chỉ còn trống", () => {
    const m = mapColumns(cols("Linh Đàm", "Hoàng Cầu"), addrs, []);
    expect(m[0]).toMatchObject({ status: "guess", addressId: 4 });
    expect(m[1].status).toBe("unmapped");
    expect(m[1].candidates.map((c) => c.id)).toEqual([1, 2, 3]);
  });
  it("hai cột không cùng vào một địa chỉ", () => {
    const c = cols("Xã Đàn", "Xã Đàn 2");
    c[1].duplicateOf = null;
    const m = mapColumns(c, addrs, []);
    expect(m[0].addressId).toBe(1);
    expect(m[1].addressId).not.toBe(1);
  });
  it("cột trùng tên chỉ cột đầu được ghép", () => {
    const c = cols("Xã Đàn", "xa dan");
    c[1].duplicateOf = c[0].index;
    const m = mapColumns(c, addrs, []);
    expect(m[0].status).toBe("exact");
    expect(m[1].status).toBe("unmapped");
  });
});
