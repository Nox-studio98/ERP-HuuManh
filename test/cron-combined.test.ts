import { beforeAll, describe, expect, it } from "vitest";
import { seedBase, testEnv } from "./helpers";
import { COMBINED_CRON, runScheduled } from "../src/worker/scheduled";

beforeAll(seedBase);

const at = (iso: string) => ({ cron: COMBINED_CRON, scheduledTime: Date.parse(iso), noRetry() {} }) as unknown as ScheduledController;
const draftOld = async (id: number, uuid: string) =>
  testEnv.DB.prepare(`INSERT INTO orders(id, code, client_uuid, channel, store_id, status, created_at) VALUES (?,?,?,'pos',1,'draft',?)`)
    .bind(id, "DR-" + id, uuid, new Date(Date.now() - 30 * 60_000).toISOString()).run();
const status = async (id: number) => (await testEnv.DB.prepare(`SELECT status FROM orders WHERE id=?`).bind(id).first<{ status: string }>())!.status;

describe("một cron cho gói Free — tự chia việc theo giờ", () => {
  it("phút :05 chỉ chạy việc 5 phút (không dọn nháp của nhịp 30 phút)", async () => {
    await draftOld(9981, "uuid-combined-05-0001");
    await runScheduled(at("2026-11-29T03:05:00Z"), testEnv);
    expect(await status(9981)).toBe("draft");
  });
  it("phút :30 chạy thêm việc 30 phút", async () => {
    await runScheduled(at("2026-11-29T03:30:00Z"), testEnv);
    expect(await status(9981)).toBe("cancelled");
  });
  it("17:00 UTC (00:00 VN) chạy việc hằng ngày: lô quá hạn chuyển expired", async () => {
    const db = testEnv.DB;
    await db.prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (99881,'CRON-SP','Hàng thử cron','kg')`).run();
    await db.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (99881,'LOT-CRON-1',99881,1,'1999-12-01T00:00:00.000Z','2000-01-01T00:00:00.000Z',1000,1000,1000)`).run();
    const lot = await db.prepare(`SELECT id FROM lots WHERE expires_at='2000-01-01T00:00:00.000Z'`).first<{ id: number }>();
    await runScheduled(at("2026-11-29T17:00:00Z"), testEnv);
    expect(lot).toBeTruthy();
    expect((await db.prepare(`SELECT status FROM lots WHERE id=?`).bind(lot!.id).first<{ status: string }>())!.status).toBe("expired");
  });
});
