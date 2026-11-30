import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import { call, register, seedShop } from "./shop-helpers";

const B = "/api/v1/cms";
const SITE_KEYS = ["shop.tagline", "shop.zalo", "shop.email", "shop.address", "shop.hours", "shop.legal_name", "shop.tax_code", "shop.legal_line", "shop.facebook_url", "shop.zalo_oa_url"];
const audit = async (action: string) => (await testEnv.DB.prepare(`SELECT COUNT(*) n FROM audit_log WHERE action=?`).bind(action).first<{ n: number }>())!.n;

beforeAll(async () => {
  await seedShop();
});

describe("migration 0056: dữ liệu mặc định", () => {
  it("seed 6 trang tĩnh, 7 khối trang chủ (thứ tự concept, posts tắt) và các khoá settings mới", async () => {
    const pages = await testEnv.DB.prepare(`SELECT slug FROM cms_pages ORDER BY sort`).all<{ slug: string }>();
    expect(pages.results.map((p) => p.slug)).toEqual(["gioi-thieu", "chinh-sach-giao-hang", "doi-tra-hoan-tien", "bao-mat-du-lieu", "thanh-toan", "lien-he"]);
    const blocks = await testEnv.DB.prepare(`SELECT key, enabled FROM cms_home_blocks ORDER BY sort`).all<{ key: string; enabled: number }>();
    expect(blocks.results.map((b) => b.key)).toEqual(["banner", "categories", "deals", "featured", "reorder", "promises", "posts"]);
    expect(blocks.results.find((b) => b.key === "posts")!.enabled).toBe(0);
    const keys = (await testEnv.DB.prepare(`SELECT key FROM settings WHERE key LIKE 'shop.%'`).all<{ key: string }>()).results.map((r) => r.key);
    for (const k of SITE_KEYS) expect(keys).toContain(k);
  });
});

describe("quyền", () => {
  it("thu ngân bị 403 ở mọi route CMS mới; quản lý được", async () => {
    for (const [m, p, body] of [
      ["GET", `${B}/site`], ["PUT", `${B}/site`, {}], ["GET", `${B}/pages`], ["POST", `${B}/pages`, { title: "x", bodyMd: "y" }],
      ["GET", `${B}/home`], ["PUT", `${B}/home/blocks`, { blocks: [] }], ["PUT", `${B}/menu`, { items: [] }], ["GET", `${B}/online-products`],
    ] as [string, string, unknown?][]) {
      expect((await api("cashier", m, p, body)).status, `${m} ${p}`).toBe(403);
    }
    expect((await api("manager", "GET", `${B}/site`)).status).toBe(200);
  });
});

describe("thông tin cửa hàng + /site", () => {
  it("lưu, validate https/email, ghi audit; /site trả đúng", async () => {
    const bad = await api("manager", "PUT", `${B}/site`, { facebookUrl: "http://facebook.com/x" });
    expect(bad.status).toBe(400);
    expect((await api("manager", "PUT", `${B}/site`, { zaloOaUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await api("manager", "PUT", `${B}/site`, { email: "khong-hop-le" })).status).toBe(400);
    expect((await api("manager", "PUT", `${B}/site`, { name: "" })).status).toBe(400);
    expect((await api("manager", "PUT", `${B}/site`, { khongCo: "x" })).status).toBe(422);
    const before = await audit("cms.site_update");
    const ok = await api("manager", "PUT", `${B}/site`, { hotline: "0900 111 222", address: "12 Ngõ Thử, Hà Nội", hours: "6:00 – 21:00", facebookUrl: "https://facebook.com/rauhuyhung", tagline: "Trái cây tươi" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ hotline: "0900 111 222", address: "12 Ngõ Thử, Hà Nội", canEditLegal: false });
    expect(await audit("cms.site_update")).toBe(before + 1);
    // A11-08: trường pháp lý chỉ chủ (settings.manage) đổi; quản lý gửi giá trị đang có thì không sao
    for (const body of [{ taxCode: "0123456789" }, { legalName: "Hộ KD giả" }, { legalLine: "ĐKKD số 1" }]) {
      const r = await api("manager", "PUT", `${B}/site`, body);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe("legal_fields_owner_only");
    }
    expect((await api("manager", "GET", `${B}/site`)).body.taxCode).toBe("");
    expect((await api("manager", "PUT", `${B}/site`, { taxCode: "" })).status).toBe(200);
    const own = await api("owner", "PUT", `${B}/site`, { taxCode: "0123456789", legalName: "Hộ KD Hữu Mạnh" });
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ taxCode: "0123456789", legalName: "Hộ KD Hữu Mạnh", canEditLegal: true });
    expect((await api("manager", "PUT", `${B}/site`, { tagline: "Trái cây tươi", taxCode: "0123456789" })).status).toBe(200); // không đổi MST → được
    const s = await call("GET", "/api/site");
    expect(s.status).toBe(200);
    expect(s.res.headers.get("cache-control")).toContain("max-age");
    expect(s.body).toMatchObject({ hotline: "0900 111 222", address: "12 Ngõ Thử, Hà Nội", hours: "6:00 – 21:00", facebookUrl: "https://facebook.com/rauhuyhung", zaloOaUrl: "", menu: [] });
    expect(s.body.footerPages.map((p: any) => p.slug)).toContain("chinh-sach-giao-hang");
    expect(JSON.stringify(s.body)).not.toMatch(/bank|secret|token/i);
  });
});

describe("trang tĩnh", () => {
  it("slug trùng 409, chuẩn hoá slug, chặn HTML, chỉ published ra website, sitemap có trang", async () => {
    const dup = await api("manager", "POST", `${B}/pages`, { title: "Trùng", slug: "gioi-thieu", bodyMd: "x" });
    expect(dup.status).toBe(409);
    expect((await api("manager", "POST", `${B}/pages`, { title: "H", bodyMd: "<script>alert(1)</script>" })).status).toBe(422);
    const c = await api("manager", "POST", `${B}/pages`, { title: "Câu hỏi thường gặp", slug: "Câu hỏi/Thường gặp!", bodyMd: "# FAQ\n- một", status: "draft", inFooter: true });
    expect(c.status).toBe(201);
    expect(c.body.slug).toBe("cau-hoi-thuong-gap");
    expect(c.body.status).toBe("draft");
    // nháp: website 404, không có trong chân trang và sitemap
    expect((await call("GET", "/api/pages/cau-hoi-thuong-gap")).status).toBe(404);
    expect((await call("GET", "/api/site")).body.footerPages.map((p: any) => p.slug)).not.toContain("cau-hoi-thuong-gap");
    expect((await call("GET", "/sitemap.xml")).text).not.toContain("/trang/cau-hoi-thuong-gap");
    // đăng
    const put = await api("manager", "PUT", `${B}/pages/${c.body.id}`, { title: "Câu hỏi thường gặp", bodyMd: "# FAQ\n- hai", status: "published", inFooter: true });
    expect(put.status).toBe(200);
    expect(put.body.updatedBy).toBe("Test manager");
    const pub = await call("GET", "/api/pages/cau-hoi-thuong-gap");
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ title: "Câu hỏi thường gặp", bodyMd: "# FAQ\n- hai" });
    expect((await call("GET", "/api/site")).body.footerPages.map((p: any) => p.slug)).toContain("cau-hoi-thuong-gap");
    const sm = (await call("GET", "/sitemap.xml")).text;
    expect(sm).toContain("/trang/cau-hoi-thuong-gap");
    expect(sm).toContain("/trang/chinh-sach-giao-hang");
    // sửa trùng slug khi cập nhật
    expect((await api("manager", "PUT", `${B}/pages/${c.body.id}`, { title: "x", slug: "gioi-thieu", bodyMd: "x" })).status).toBe(409);
    // đổi thứ tự
    const list = (await api("manager", "GET", `${B}/pages`)).body.items as any[];
    const ids = list.map((p) => p.id).reverse();
    const ord = await api("manager", "PUT", `${B}/pages/order`, { ids });
    expect(ord.body.items.map((p: any) => p.id)).toEqual(ids);
    expect((await api("manager", "PUT", `${B}/pages/order`, { ids: ids.slice(1) })).status).toBe(422);
    expect(await audit("cms.page_create")).toBeGreaterThan(0);
    expect(await audit("cms.page_update")).toBeGreaterThan(0);
    expect(await audit("cms.page_reorder")).toBe(1);
    // xoá
    expect((await api("manager", "DELETE", `${B}/pages/${c.body.id}`)).status).toBe(200);
    expect((await call("GET", "/api/pages/cau-hoi-thuong-gap")).status).toBe(404);
    expect((await api("manager", "GET", `${B}/pages/${c.body.id}`)).status).toBe(404);
  });
});

describe("khối trang chủ + menu + /home", () => {
  const cur = async () => (await api("manager", "GET", `${B}/home`)).body;
  const payload = (blocks: any[]) => ({ blocks });
  const full = async (mut: (b: any[]) => any[]) => {
    const h = await cur();
    return mut(h.blocks.map((b: any) => ({ key: b.key, enabled: b.enabled, config: b.config })));
  };

  it("đổi thứ tự, tắt khối: /home trả blocks đúng thứ tự, chỉ khối bật; vẫn giữ trường cũ", async () => {
    const before = await audit("cms.home_blocks_update");
    const r = await api("manager", "PUT", `${B}/home/blocks`, payload(await full((b) => {
      const promises = b.find((x) => x.key === "promises");
      const rest = b.filter((x) => x.key !== "promises");
      rest.find((x) => x.key === "featured").enabled = false;
      return [promises, ...rest];
    })));
    expect(r.status).toBe(200);
    expect(r.body.blocks.map((b: any) => b.key)).toEqual(["promises", "banner", "categories", "deals", "featured", "reorder", "posts"]);
    expect(await audit("cms.home_blocks_update")).toBe(before + 1);
    const h = await call("GET", "/api/home");
    expect(h.status).toBe(200);
    expect(h.body.blocks.map((b: any) => b.key)).toEqual(["promises", "banner", "categories", "deals", "reorder"]);
    expect(h.body.banners.length).toBeGreaterThan(0);
    expect(Array.isArray(h.body.featured)).toBe(true);
    expect(Array.isArray(h.body.groups)).toBe(true);
    expect(h.body.blocks[0].data.items).toHaveLength(4);
  });

  it("validate: thiếu/trùng khối 422; >10 sản phẩm 400; sản phẩm không bán online 400; khối posts bật", async () => {
    expect((await api("manager", "PUT", `${B}/home/blocks`, payload([]))).status).toBe(422);
    const dealsWith = async (productIds: number[]) =>
      api("manager", "PUT", `${B}/home/blocks`, payload(await full((b) => b.map((x) => (x.key === "deals" ? { ...x, config: { title: "Giá tốt hôm nay", buttonLabel: "Xem tất cả", productIds } } : x)))));
    const many = Array.from({ length: 11 }, (_, i) => 1000 + i);
    expect((await dealsWith(many)).status).toBe(400);
    const notOnline = await dealsWith([903]); // 903 chưa công bố online
    expect(notOnline.status).toBe(400);
    expect(notOnline.body.error.code).toBe("product_not_online");
    expect((await dealsWith([99999])).status).toBe(400);
    expect((await dealsWith([901, 901])).status).toBe(400);
    const dupBlocks = await full((b) => b);
    dupBlocks[1] = { ...dupBlocks[0] };
    expect((await api("manager", "PUT", `${B}/home/blocks`, payload(dupBlocks))).status).toBe(422);
    const badPromise = await api("manager", "PUT", `${B}/home/blocks`, payload(await full((b) => b.map((x) => (x.key === "promises" ? { ...x, config: { items: [{ title: "a", desc: "b" }] } } : x)))));
    expect(badPromise.status).toBe(422);
  });

  it("Giá tốt hôm nay: chọn sản phẩm theo thứ tự, /home trả sản phẩm kèm giá hiện tại, bỏ sản phẩm ngừng bán", async () => {
    const ok = await api("manager", "PUT", `${B}/home/blocks`, payload(await full((b) => b.map((x) => (x.key === "deals" ? { ...x, config: { title: "Giá tốt hôm nay", buttonLabel: "Xem hết", productIds: [902, 901] } } : x)))));
    expect(ok.status).toBe(200);
    expect(ok.body.dealProducts.map((p: any) => [p.id, p.price])).toEqual([[902, 200000], [901, 50000]]);
    const h = await call("GET", "/api/home");
    const deals = h.body.blocks.find((b: any) => b.key === "deals");
    expect(deals.title).toBe("Giá tốt hôm nay");
    expect(deals.data.buttonLabel).toBe("Xem hết");
    expect(deals.data.products.map((p: any) => [p.id, p.price])).toEqual([[902, 200000], [901, 50000]]);
    expect(JSON.stringify(deals)).not.toContain("unit_cost");
    await testEnv.DB.prepare(`UPDATE products SET published_online=0 WHERE id=902`).run();
    const h2 = await call("GET", "/api/home");
    expect(h2.body.blocks.find((b: any) => b.key === "deals").data.products.map((p: any) => p.id)).toEqual([901]);
    await testEnv.DB.prepare(`UPDATE products SET published_online=1 WHERE id=902`).run();
    const s = await api("manager", "GET", `${B}/online-products?q=cam`);
    expect(s.body.items.map((p: any) => p.id)).toEqual([901]);
  });

  it("menu danh mục: trống = mọi nhóm; có menu thì /site.menu và khối Danh mục dùng tên hiển thị", async () => {
    const empty = await call("GET", "/api/home");
    expect(empty.body.blocks.find((b: any) => b.key === "categories").data.groups.map((g: any) => g.id).sort()).toEqual(empty.body.groups.map((g: any) => g.id).sort());
    expect((await api("manager", "PUT", `${B}/menu`, { items: [{ groupId: 2, label: "A" }, { groupId: 2, label: "B" }] })).status).toBe(422);
    expect((await api("manager", "PUT", `${B}/menu`, { items: [{ groupId: 9999, label: "A" }] })).status).toBe(404);
    const before = await audit("cms.menu_update");
    const r = await api("manager", "PUT", `${B}/menu`, { items: [{ groupId: 2, label: "Cam & Dâu", active: true }, { groupId: 1, label: "Ẩn", active: false }] });
    expect(r.status).toBe(200);
    expect(await audit("cms.menu_update")).toBe(before + 1);
    const site = await call("GET", "/api/site");
    expect(site.body.menu).toEqual([{ groupId: 2, label: "Cam & Dâu" }]);
    const home = await call("GET", "/api/home");
    expect(home.body.blocks.find((b: any) => b.key === "categories").data.groups).toEqual([{ id: 2, name: "Cam & Dâu" }]);
    await api("manager", "PUT", `${B}/menu`, { items: [] });
    expect((await call("GET", "/api/site")).body.menu).toEqual([]);
  });
});

describe("Cache-Control website", () => {
  it("/site và /pages/:slug cache ngắn; mọi route theo phiên / cá nhân vẫn no-store", async () => {
    const cc = (r: { res: Response }) => r.res.headers.get("cache-control") ?? "";
    expect(cc(await call("GET", "/api/site"))).toMatch(/public, max-age=60/);
    expect(cc(await call("GET", "/api/pages/gioi-thieu"))).toMatch(/public, max-age=60/);
    // A11-10: khu vực giao (phí/ngưỡng miễn phí) không được cache 5 phút
    const z = cc(await call("GET", "/api/delivery/zones"));
    expect(z).toMatch(/public/);
    expect(Number(/max-age=(\d+)/.exec(z)?.[1])).toBeLessThanOrEqual(60);
    // lỗi 404 của /pages không được cache công khai
    const nf = await call("GET", "/api/pages/khong-co");
    expect(nf.status).toBe(404);
    expect(cc(nf)).toBe("no-store");
    // route công khai còn lại và route có phiên: no-store
    for (const p of ["/api/home", "/api/products", "/api/posts/mua-cam", "/api/health"]) expect(cc(await call("GET", p)), p).toBe("no-store");
    const s = await register(`cache-${Date.now()}@example.com`);
    for (const p of ["/api/me", "/api/me/addresses", "/api/me/orders"]) {
      const r = await call("GET", p, undefined, { headers: s.headers });
      expect(r.status, p).toBe(200);
      expect(cc(r), p).toBe("no-store");
    }
    expect(cc(await call("GET", "/api/me"))).toBe("no-store"); // chưa đăng nhập (401)
  });
});
