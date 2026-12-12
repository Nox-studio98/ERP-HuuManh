// Mẫu in 11/12/2026: số tiền bằng chữ, thông tin đầu phiếu (/print/profile), logo cửa hàng.
import { beforeAll, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { amountInWords } from "../src/worker/lib/doc-so";

beforeAll(seedBase);

const V = "/api/v1";
const db = () => testEnv.DB;
const setSetting = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
// PNG 1x1 hợp lệ
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function upload(role: string, bytes: Uint8Array<ArrayBuffer>, name = "logo.png") {
  const token = await login(role);
  const fd = new FormData();
  fd.append("file", new File([bytes], name));
  return app.request(`${V}/print/logo`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: fd }, testEnv);
}

describe("số tiền bằng chữ", () => {
  it.each([
    [0, "Không đồng"],
    [5, "Năm đồng"],
    [15, "Mười lăm đồng"],
    [21, "Hai mươi mốt đồng"],
    [105, "Một trăm linh năm đồng"],
    [1_300_000, "Một triệu ba trăm nghìn đồng"],
    [1_375_000, "Một triệu ba trăm bảy mươi lăm nghìn đồng"],
    [2_000_000_000, "Hai tỷ đồng"],
  ])("%i", (n, s) => expect(amountInWords(n)).toBe(s));
  it("số âm", () => expect(amountInWords(-50_000)).toMatch(/^Âm năm mươi nghìn đồng$/i));
});

describe("/print/profile + logo", () => {
  it("thu ngân đọc được thông tin đầu phiếu; tài khoản ngân hàng ẩn khi tắt", async () => {
    await setSetting("payment.bank_account", "0071001234567");
    await setSetting("print.footer_note", "Hẹn gặp lại");
    const r = await api("cashier", "GET", `${V}/print/profile`);
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("paper"); // 12/12/2026: mọi mẫu in khổ A4, bỏ giấy nhiệt
    expect(r.body.footer).toBe("Hẹn gặp lại");
    expect(r.body.bank?.account).toBe("0071001234567");
    expect(r.body.hasLogo).toBe(false);
    await setSetting("print.show_bank", "0");
    expect((await api("cashier", "GET", `${V}/print/profile`)).body.bank).toBeFalsy();
  });

  it("chỉ chủ tải logo; chỉ nhận PNG/JPG; tải xong mọi vai trò in được đọc", async () => {
    expect((await upload("cashier", PNG)).status).toBe(403);
    expect((await upload("owner", new Uint8Array(new TextEncoder().encode("<svg/>")), "x.svg")).status).toBe(422);
    const ok = await upload("owner", PNG);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { hasLogo: boolean }).hasLogo).toBe(true);
    const token = await login("cashier");
    const g = await app.request(`${V}/print/logo`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(g.status).toBe(200);
    expect(g.headers.get("content-type")).toBe("image/png");
    const a = await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action = 'print.logo_upload'`).first<{ n: number }>();
    expect(a!.n).toBe(1);
    expect((await api("owner", "DELETE", `${V}/print/logo`)).body.hasLogo).toBe(false);
  });
});
