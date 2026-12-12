import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Chạy migrations trước mỗi file test (idempotent).
await applyD1Migrations((env as any).DB, (env as any).TEST_MIGRATIONS);

// Thuế GTGT theo loại khách (migration 0098, góp ý khách 12/12/2026) mặc định BẬT ở production. Bộ test viết trước đó kiểm thuế
// theo dòng / theo mặt hàng → mặc định tắt cho mọi file test; test/thue-theo-khach.test.ts tự bật lại.
await (env as any).DB.prepare(`UPDATE settings SET value = '0' WHERE key IN ('b2b.vat_by_customer', 'pos.vat_by_customer')`).run();
