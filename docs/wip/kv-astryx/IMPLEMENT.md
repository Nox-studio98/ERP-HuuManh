# Triển khai concept Astryx + đối chiếu KiotViet (chủ đã duyệt 30/11/2026)

Chủ đã duyệt concept: https://claude.ai/artifact/CosUmesLEicpiPM6p2ADGx và TẤT CẢ câu hỏi chốt theo cột "Đề xuất" trong
/tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/concept-gallery/questions.json
(gồm cả các mục "đề xuất, chờ duyệt" trong concept → LÀM). Hoãn: KH8 (nhập khách từ KiotViet), W4 (ảnh thật).

## Nguồn
- Repo: Nox-studio98/ERP-HuuManh, bản gốc /home/user/ERP-HuuManh (KHÔNG làm trực tiếp trong đó). Đọc CLAUDE.md, docs/BAN-GIAO.md mục 4 (E2E), docs/UI-KIT.md.
- Đặc tả nhóm: /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/canvas-bh/gap-<nhom>.md (đối chiếu, edge case, đề xuất nghiệp vụ, danh sách màn).
- Concept là CODE ASTRYX THẬT, port thẳng được: ERP /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/ax-erp/src/pages/<nhom>/* (khung src/frame/ErpFrame.tsx, theme themes/rauhuyhung); website …/scratchpad/ax-shop/src/** (theme themes/rauhuyhungshop). Ảnh concept: …/scratchpad/ax-shots/<nhom>/ (website: shop-final/). Dữ liệu mẫu trong concept phải thay bằng API thật.
- Astryx: chạy `npx astryx …` trong worktree (đọc AGENTS.md mà nền móng sinh ra); `npx astryx component <Tên>` trước khi dùng; không <div>/<span>/className/style/hex/px tự viết trong màn mới.

## Nền móng (nhánh `claude/astryx-nen`, do agent "nền móng" làm, gộp TRƯỚC)
Cài @astryxdesign/core + cli (cùng phiên bản 0.7.17, ghim chính xác), @stylexjs/stylex, @stylexjs/unplugin + unplugin, @fontsource/be-vietnam-pro, @fontsource-variable/fraunces (nếu concept website dùng), lucide-react; theme `rauhuyhung` (ERP) và `rauhuyhungshop` (website) chép từ dự án concept; bọc <Theme> + InternationalizationProvider vi-VN; khung ERP chuyển sang AppShell/SideNav Astryx (menu như ErpFrame concept, giữ đúng quyền requirePerm/useCan và route hiện có, thêm route /khach-hang). Các agent module: làm phần SERVER trước (Giai đoạn A); khi nhận tin "nền móng đã gộp" thì `git merge origin/main` rồi làm giao diện (Giai đoạn B). Nếu sau 3 giờ chưa có tin, merge `origin/claude/astryx-nen` vào nhánh mình để làm tiếp.

## Phân công (không làm phần của nhóm khác; cần thứ của nhóm khác thì theo hợp đồng dưới đây)
| Nhóm | Nhánh | Phạm vi | Migration | Id seed cố định | Cổng E2E |
|---|---|---|---|---|---|
| nền móng | claude/astryx-nen | xem trên | — | — | 9601–9619 |
| ban-le | claude/kv-ban-le | POS, Hoá đơn bán lẻ, huỷ/điều chỉnh/trả, QR thu nợ lẻ, ca & két, sổ quỹ | 0057–0059 | 910–919 | 9621–9639 |
| don-si | claude/kv-don-si | Đơn sỉ, báo giá, đơn lặp, nhập hàng loạt (ảnh/Zalo/Excel), soạn & giao, hoá đơn sỉ, công nợ công ty mẹ theo chi nhánh, thu nợ QR nhiều HĐ, trả hàng sỉ, mẫu tin Zalo | 0060–0064 | 920–929 | 9641–9659 |
| hang-hoa | claude/kv-hang-hoa | Hàng hoá, nhóm 2 cấp, dịch vụ, giá/bảng giá, in tem, nhập/xuất Excel hàng, Lô–HSD, kiểm kê, chuyển kho, xuất huỷ/hao hụt, màn Kho (trừ nhập hàng) | 0065–0069 | 930–939 | 9661–9679 |
| giao-dich | claude/kv-giao-dich | Nhập hàng (phiếu nhập, chi phí nhập, trả NCC ngay), đặt hàng nhập, trả hàng nhập, hoá đơn đầu vào, mua dịch vụ, VAT nhập, NCC (danh sách/chi tiết/công nợ/thanh toán), cổng NCC | 0070–0074 | 940–949 | 9681–9699 |
| khach-hang | claude/kv-khach-hang | Màn Khách hàng gộp /khach-hang (chuyển hướng /retail-customers, /customers), chi tiết lẻ/sỉ, nhóm khách, gộp trùng, phân tích, thu nợ/điều chỉnh khách lẻ, nhập/xuất | 0075–0079 | 950–959 | 9701–9719 |
| website | claude/web-astryx | Viết lại src/shop/web theo concept website (ax-shop) + cổng /ncc theo concept giao-dich, giữ nguyên API/luồng, sửa E2E website | 0080–0081 (nếu cần) | 960–969 | 9721–9739 |

Hợp đồng chéo:
- Công nợ khách sỉ theo chi nhánh: don-si làm `invoices.address_id` + API `GET /api/v1/debts/customers/:id/by-branch` → `{ branches:[{addressId,code,label,outstanding,overdue,invoices:n}], unassigned:{…}, total, creditLimit, openOrders }`; khach-hang dùng API này (khi chưa có thì gọi qua lớp mỏng có fallback ẩn khối).
- Thu nợ nhiều hoá đơn bằng một QR: don-si làm server (SePay đối soát theo mã thu gom); khach-hang và ban-le chỉ gọi.
- Settings mới: khai báo trong settings-registry.ts; nếu thêm NHÓM tham số thì ghi rõ trong PR để main sửa số nhóm e2e/settings.mjs khi gộp.
- App.tsx/menu: chỉ nền móng đổi khung; nhóm khác chỉ thêm/sửa đúng dòng route của mình.

## Quy tắc bắt buộc (của chủ)
- Mỗi nhóm một git worktree riêng từ origin/main: `git -C /home/user/ERP-HuuManh worktree add -b <nhánh> /home/user/wt-<nhom> origin/main`; node_modules: sau khi nền móng gộp thì `npm ci --legacy-peer-deps` trong worktree của mình (không symlink sang bản khác vì phụ thuộc mới); trước đó symlink /home/user/ERP-HuuManh/node_modules được. Chép .dev.vars từ /home/user/ERP-HuuManh.
- KHÔNG git stash. KHÔNG pkill chung "wrangler dev"; chỉ dùng cổng của mình, kiểm cổng trống trước, dừng bằng PID của tiến trình `wrangler … --port <cổng>` (cha wrangler tự bật lại workerd nếu chỉ fuser -k), thư mục .wrangler mới mỗi lần, xoá khi xong.
- Quy ước CLAUDE.md: tiền nguyên VND, số lượng milli; ghi nhiều dòng trong MỘT db.batch + auditStmt; assertStmt/onceStmt; requirePerm + zod; assertPeriodOpen; bảng bất biến; migration chỉ thêm file mới trong dải của mình; không lộ giá vốn/lương; không bí mật trong code.
- Trước khi báo xong: `npx tsc --noEmit` sạch, `npx vitest run` toàn bộ đạt (thêm test cho mọi quy tắc nghiệp vụ mới), E2E liên quan đạt trên DB mới (smoke trước b2b; d4 DB riêng), sửa E2E bị ảnh hưởng bởi giao diện mới (không bỏ kiểm tra nghiệp vụ). Chụp ảnh viewport 1440×900 và 390×844 (DPR2) MỌI màn đã làm, TỰ XEM từng ảnh, so với ảnh concept; lưu ở /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/impl-shots/<nhom>/.
- Commit tiếng Việt, mỗi commit kết thúc 2 dòng:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Se2aKBN8qAPhnvmthcReMt
- Push nhánh; mở PR NHÁP vào main bằng `gh api -X POST repos/Nox-studio98/ERP-HuuManh/pulls -f title=… -f head=<nhánh> -f base=main -F draft=true -F body=@<file>` (thân PR tiếng Việt: Tóm tắt / Kiểm tra / Còn lại, kết thúc bằng hai dòng "🤖 Generated with [Claude Code](https://claude.com/claude-code)" và "https://claude.ai/code/session_01Se2aKBN8qAPhnvmthcReMt"). KHÔNG gộp.
- Việc lớn: chia nhiều commit nhỏ theo màn/luồng; có thể mở PR sớm khi xong Giai đoạn A rồi đẩy tiếp.
- Báo lại bằng SendMessage tới "main" khi: (1) xong Giai đoạn A, (2) xong toàn bộ — kèm số PR, danh sách màn/luồng đã làm, migration, kết quả tsc/vitest/E2E, thư mục ảnh, phần chưa làm và lý do.

## Bổ sung của chủ cho WEBSITE (30/11)
Cửa hàng chủ yếu bán RAU CỦ QUẢ, trái cây rất ít. Website giữ bố cục concept nhưng đổi định vị và danh mục:
- Câu chữ: "Rau củ quả tươi mỗi ngày…" thay cho "Trái cây tươi…" (hero, tiêu đề trang, meta description/og, placeholder tìm kiếm "Tìm rau, củ, quả…", chân trang, email/tin nhắn nếu có chữ "trái cây" làm định vị).
- Danh mục/menu mặc định gợi ý: Rau ăn lá · Rau gia vị · Củ · Quả (bí, cà, ớt, dưa…) · Nấm · Trái cây (ít). Danh mục thật vẫn lấy từ nhóm hàng/CMS menu (không ghi cứng); chỉ đổi seed/mẫu, placeholder, biểu tượng nhóm (lucide: Leaf, Carrot, Sprout…) và câu chữ.
- Dữ liệu mẫu/seed demo và concept: rau cải, rau muống, xà lách, cà chua, cà rốt, khoai tây, bí đỏ, nấm…; vẫn giữ vài trái cây. Đơn vị: kg và bó/gói/củ (đã có đơn vị trong products).
- Cam kết giữ (cân đúng ký, đổi trả, giao đúng khung giờ), đổi "Hàng về mỗi sáng" → "Rau về mỗi sáng".
- Không đổi nghiệp vụ.

## TIN NỀN MÓNG (30/11)
Nền móng đã có trên origin/claude/astryx-nen (PR nháp #39), chưa gộp main. Bắt đầu Giai đoạn B: `git fetch origin && git merge origin/claude/astryx-nen` vào nhánh của bạn, rồi `npm ci --legacy-peer-deps` trong worktree (node_modules thật, không symlink). Khi #39 gộp main thì merge origin/main.
Thay đổi E2E: `main#main` → `#main`; điện thoại không còn `.tabbar` (dùng nút "Mở điều hướng" mở ngăn kéo); menu máy tính dùng getByRole("navigation", {name:"Điều hướng"}), không còn `.sidebar`.
