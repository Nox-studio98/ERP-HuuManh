import { beforeAll, describe, expect, it } from "vitest";
import { seedBase, testEnv } from "./helpers";
import { DEFAULT_RULES, levenshtein, matchNames, normName } from "../src/worker/services/name-match";

const db = () => testEnv.DB;
let custA = 0, custB = 0;

beforeAll(async () => {
  await seedBase();
  const d = db();
  const P = (id: number, name: string, unit = "kg", extra = "") =>
    d.prepare(`INSERT INTO products(id, sku, name, base_unit${extra ? ", active, merged_into" : ""}) VALUES (?,?,?,?${extra ? ",0,951" : ""})`).bind(id, `NM-${id}`, name, unit);
  await d.batch([
    P(951, "Bắp cải"), P(952, "Hành khô tím bóc"), P(953, "Sả cây"), P(954, "Rau muống"),
    P(955, "Táo Envy NZ"), P(956, "Táo Gala"), P(957, "Táo xanh Mỹ"), P(958, "Đậu phụ", "bia"), P(961, "Đậu xanh"),
    P(960, "Dưa leo"),
    P(959, "Chuối tiêu cũ", "kg", "merged"),
    d.prepare(`INSERT INTO product_aliases(product_id, alias_norm, alias) VALUES (952,'hanh boc tau','hành bóc tàu'),(953,'xa','xả'),(958,'dau','đậu'),(961,'dau','đậu'),(959,'chuoi tieu','chuối tiêu')`),
    d.prepare(`INSERT INTO customers(id, code, name, type, customer_group_id, active) VALUES (951,'NM-A','Quán A','b2b',2,1),(952,'NM-B','Quán B','b2b',2,1)`),
  ]);
  custA = 951; custB = 952;
  await d.prepare(`INSERT INTO customer_product_aliases(customer_id, alias_norm, alias, product_id, unit, uses, last_used_at) VALUES (951,'tao','Táo',956,NULL,3,?),(951,'chuoi','Chuối',959,NULL,1,?)`).bind(new Date().toISOString(), new Date().toISOString()).run();
});

const m1 = async (name: string, customerId: number | null = null, rules = DEFAULT_RULES) => (await matchNames(db(), customerId, [name], rules))[0];

describe("normName / levenshtein", () => {
  it("bỏ dấu, hạ chữ thường, gộp khoảng trắng", () => {
    expect(normName("  Hành   BÓC-tàu ")).toBe("hanh boc tau");
    expect(normName("Đậu phụ")).toBe("dau phu");
  });
  it("khoảng cách sửa chữ", () => {
    expect(levenshtein("bap cai", "bap cay")).toBe(1);
    expect(levenshtein("abc", "")).toBe(3);
  });
});

describe("matchNames — quy tắc tự hiểu", () => {
  it("đảo thứ tự từ: cải bắp = bắp cải", async () => {
    const r = await m1("cải bắp");
    expect(r).toMatchObject({ status: "ok", via: "rule", productId: 951 });
    expect(r.reason).toContain("Đảo thứ tự");
  });
  it("bỏ dấu + hoa thường", async () => {
    expect(await m1("BAP CAI")).toMatchObject({ status: "ok", via: "rule", productId: 951 });
    expect(await m1("sa cay")).toMatchObject({ status: "ok", productId: 953 });
  });
  it("bỏ từ chung ở đầu: 'muống' = 'Rau muống', 'rau bắp cải' = 'Bắp cải'", async () => {
    expect(await m1("muống")).toMatchObject({ status: "ok", via: "rule", productId: 954 });
    expect(await m1("rau bắp cải")).toMatchObject({ status: "ok", productId: 951 });
  });
  it("tắt quy tắc đảo từ → không còn ok (chỉ còn đoán)", async () => {
    const r = await m1("cải bắp", null, { ...DEFAULT_RULES, reorder: false });
    expect(r.status).not.toBe("ok");
  });
  it("tắt quy tắc bỏ dấu → 'bap cai' không còn ok", async () => {
    const r = await m1("bap cai", null, { ...DEFAULT_RULES, accent: false });
    expect(r.status).not.toBe("ok");
    expect((await m1("Bắp Cải", null, { ...DEFAULT_RULES, accent: false })).status).toBe("ok");
  });
});

describe("matchNames — từ điển và tên riêng theo khách", () => {
  it("'hành bóc tàu' khớp nhờ từ điển", async () => {
    expect(await m1("hành bóc tàu")).toMatchObject({ status: "ok", via: "alias", productId: 952 });
    expect(await m1("Xả")).toMatchObject({ status: "ok", via: "alias", productId: 953 });
  });
  it("tên có trong từ điển của nhiều sản phẩm → choose", async () => {
    const r = await m1("đậu");
    expect(r.status).toBe("choose");
    expect(r.candidates.map((c) => c.productId).sort()).toEqual([958, 961]);
  });
  it("tên riêng của khách ưu tiên hơn tên chung", async () => {
    const withCust = await m1("táo", custA);
    expect(withCust).toMatchObject({ status: "ok", via: "customer_alias", productId: 956, productName: "Táo Gala" });
    const other = await m1("táo", custB);
    expect(other.status).toBe("choose");
    expect(other.candidates.length).toBeLessThanOrEqual(3);
    expect((await m1("táo", null)).status).toBe("choose");
  });
  it("tên riêng của khách này không áp cho khách khác", async () => {
    expect((await m1("xả", custB)).via).toBe("alias");
  });
});

describe("matchNames — so gần đúng", () => {
  it("sai chính tả nhẹ chỉ gợi ý, không bao giờ tự ok", async () => {
    for (const n of ["bap cay", "bap cauu", "sa cai", "dua lao"]) {
      const r = await m1(n);
      expect(r.status, n).not.toBe("ok");
    }
    const r = await m1("bap cay");
    expect(["guess", "choose"]).toContain(r.status);
    expect(r.candidates[0].productId).toBe(951);
  });
  it("tắt quy tắc sai chính tả → 'bap cay' không còn gợi ý", async () => {
    const r = await m1("bap cay", null, { ...DEFAULT_RULES, typo: false });
    expect(r.candidates.find((c) => c.productId === 951)).toBeUndefined();
  });
  it("tên ngắn (< 4 ký tự) không dùng sai chính tả", async () => {
    expect((await m1("dua")).status).not.toBe("ok");
    expect((await m1("lao")).status).toBe("missing");
  });
  it("nhiều kết quả gần nhau → choose với tối đa 3 gợi ý", async () => {
    const r = await m1("tao", null);
    expect(r.status).toBe("choose");
    expect(r.candidates).toHaveLength(3);
    expect(r.candidates.every((c) => c.score >= 50)).toBe(true);
  });
  it("một kết quả rõ ràng → guess", async () => {
    const r = await m1("hanh kho tim");
    expect(r).toMatchObject({ status: "guess", via: "fuzzy", productId: 952 });
  });
  it("không có gì gần giống → missing", async () => {
    const r = await m1("xoài cát hòa lộc");
    expect(r.status).toBe("missing");
    expect(r.candidates).toEqual([]);
    expect((await m1("")).status).toBe("missing");
  });
});

describe("matchNames — sản phẩm đã gộp/ngừng bán", () => {
  it("không khớp sản phẩm đã gộp mã (kể cả qua từ điển và tên riêng của khách)", async () => {
    for (const cid of [null, custA]) {
      const r = await m1("chuối tiêu", cid);
      expect(r.status).toBe("missing");
      expect((await m1("chuối", cid)).productId).toBeUndefined();
    }
    expect((await m1("Chuối tiêu cũ")).status).toBe("missing");
  });
  it("sản phẩm ngừng bán không khớp", async () => {
    await db().prepare(`UPDATE products SET active = 0 WHERE id = 960`).run();
    expect((await m1("dưa leo")).status).toBe("missing");
    await db().prepare(`UPDATE products SET active = 1 WHERE id = 960`).run();
    expect((await m1("dưa leo")).productId).toBe(960);
  });
});

describe("matchNames — nhiều tên một lần", () => {
  it("trả đúng thứ tự đầu vào", async () => {
    const r = await matchNames(db(), custA, ["xả", "táo", "xyz"]);
    expect(r.map((x) => [x.input, x.status])).toEqual([["xả", "ok"], ["táo", "ok"], ["xyz", "missing"]]);
  });
});
