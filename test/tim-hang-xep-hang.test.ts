import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase } from "./helpers";
import { matchScore, rankByMatch } from "../src/worker/lib/search-rank";

const V = "/api/v1";
beforeAll(seedBase);

describe("Tìm hàng xếp theo độ khớp (sort=relevance)", () => {
  it("matchScore: trùng hẳn < bắt đầu bằng < đầu một chữ < chứa", () => {
    expect(matchScore("củ cải", "Củ Cải")).toBe(0);
    expect(matchScore("củ cải", "Củ Cải Đỏ")).toBe(1);
    expect(matchScore("củ cải", "Dưa Củ Cải")).toBe(2);
    expect(matchScore("cải", "Bắpcải")).toBe(3);
    expect(matchScore("CC-01", "Gì đó", "cc-01")).toBe(0);
  });

  it("rankByMatch: tên trùng hẳn lên đầu, rồi tên ngắn hơn", () => {
    const rows = [
      { id: 1, name: "Củ Cải Đỏ" }, { id: 2, name: "Củ Cải Gọt" }, { id: 3, name: "Củ Cải Khô" },
      { id: 4, name: "Củ cải ta" }, { id: 5, name: "Củ Cải" }, { id: 6, name: "Dưa Củ Cải" },
    ];
    expect(rankByMatch("củ cải", rows).map((r) => r.id)).toEqual([5, 1, 4, 2, 3, 6]);
  });

  it("API: sort=relevance đưa hàng trùng tên lên đầu, không phân trang; mặc định vẫn theo id", async () => {
    const tag = `XH${Date.now() % 100000}`;
    for (const n of [`${tag} Đỏ`, `Dưa ${tag}`, `${tag} Gọt`, tag]) {
      const r = await api("manager", "POST", `${V}/products`, { sku: `${n.replace(/\s/g, "-")}`, name: n, baseUnit: "kg", sellByWeight: true });
      expect(r.status).toBe(201);
    }
    const rel = await api("manager", "GET", `${V}/products?q=${encodeURIComponent(tag)}&sort=relevance&limit=3`);
    expect(rel.body.items.map((p: any) => p.name)).toEqual([tag, `${tag} Đỏ`, `${tag} Gọt`]);
    expect(rel.body.nextCursor).toBeNull();
    const byId = await api("manager", "GET", `${V}/products?q=${encodeURIComponent(tag)}&limit=3`);
    expect(byId.body.items.map((p: any) => p.name)).toEqual([`${tag} Đỏ`, `Dưa ${tag}`, `${tag} Gọt`]);
    expect(byId.body.nextCursor).not.toBeNull();
  });
});
