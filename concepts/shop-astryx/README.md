# Concept giao diện website bán hàng bằng Astryx

Bản mẫu để chủ duyệt, **chưa thay code production**. Project độc lập: không dùng chung `package.json`, lockfile hay `src/` của repo. Dữ liệu là dữ liệu giả; không gọi API.

Astryx là design system mã nguồn mở của Meta (React 19 + StyleX), đang **Beta**. Ghim đúng phiên bản `0.7.17` cho `@astryxdesign/core`, `@astryxdesign/cli`, `@astryxdesign/theme-matcha`.

## Cách chạy

```bash
cd concepts/shop-astryx
npm install --legacy-peer-deps     # node_modules không commit
npm run build                      # tsc --noEmit + vite build
npm run preview                    # http://127.0.0.1:8931/
npm run dev                        # chạy dev
```

Mở `#/` để xem mục lục 43 màn theo nhóm A–D. Mỗi màn có URL hash riêng, ví dụ `#/thanh-toan?loi=cod`. Dưới 768px có thanh điều hướng đáy (Trang chủ, Sản phẩm, Giỏ hàng, Tài khoản).

## Map màn hình → template Astryx → component chính

Template lấy bằng `astryx build` / `astryx template <tên>` làm khung; nội dung viết lại bằng component trong gói npm. Không chép ảnh hay nội dung demo của Meta. Cột cuối là trang Astryx đã xem để chọn (ảnh tham khảo lưu cùng thư mục ảnh với tiền tố `ref-`).

| Màn (route hiện tại → concept) | Template Astryx | Component chính | Trang Astryx đã tham khảo |
|---|---|---|---|
| Khung chung `/` | shell-top-nav | `AppShell`, `TopNav`, `TopNavItem`, `MobileNav` (tự sinh dưới 768px) | astryx.atmeta.com/templates/shell-top-nav |
| Trang chủ `/` → `#/trang-chu` | gallery-hero + product-gallery (hero 2 cột thay vì lưới ảnh) | `Card variant=green`, `Grid`, `ClickableCard`, `Badge`, `Heading` | templates/gallery-hero, templates/product-gallery |
| Danh mục `/san-pham` | library (tìm kiếm + bộ lọc + trạng thái trống) | `TextInput`, `Selector`, `Token`, `EmptyState`, `Grid` | templates/library, components/EmptyState |
| Chi tiết sản phẩm `/san-pham/:slug` | product-detail | `SegmentedControl` (chọn khối lượng), `NumberInput` (gram), `Collapsible`, `MetadataList`, `Banner` (hết hàng) | templates/product-detail, components/SegmentedControl, components/NumberInput |
| Giỏ hàng `/gio-hang` | checkout-wizard (bước "Cart") | `Card`, `NumberInput`, `ProgressBar` (ngưỡng miễn phí giao), `Banner`, `EmptyState` | templates/checkout-wizard |
| Thanh toán nhiều bước `/thanh-toan` | checkout-wizard + form-wizard | `Stepper`/`Step`, `FormLayout`, `Selector`, `RadioList`, `SegmentedControl`, `Switch`, `MetadataList` | templates/checkout-wizard, components/Stepper |
| VietQR chờ chuyển khoản (khối `TransferPanel` trong trang `/track`) → `#/dat-hang/vietqr` | payment-form | `Card`, `Banner`, `IconButton` (sao chép), `QrArt` (tự làm) | templates/payment-form |
| Đặt hàng thành công | centered-hero | `Center`, `Icon`, `MetadataList`, `Banner` | templates/centered-hero |
| Theo dõi đơn `/track/:token` | detail-page | `Stepper orientation=vertical` (timeline), `Table`, `Banner` (quyết định chênh cân), `Badge` | templates/detail-page |
| Đăng nhập, đăng ký, quên/đặt lại mật khẩu, xác thực email | login-split (có ảnh minh hoạ bên phải, ẩn dưới 768px) và login-card | `TextInput`, `CheckboxInput` (đồng ý NĐ13), `FormLayout`, `Banner` | templates/login-split, templates/login-card |
| Tài khoản `/tai-khoan/*` | settings-sidebar (đổi sang `TabList` ngang vì chỉ 5 mục) + detail-page | `TabList`/`Tab`, `Table`, `Dialog`, `ProgressBar`, `Avatar`, `MetadataList` | templates/settings-sidebar, templates/detail-page |
| Giỏ quà (danh sách, chi tiết) | product-gallery + product-detail | `ClickableCard`, `List`/`ListItem`, `TextArea` | templates/product-gallery |
| Bài viết, chính sách | documentation | `Heading`, `Text`, `Breadcrumbs`, `Divider` | templates/documentation |
| Liên hệ | contact-form | `FormLayout`, `TextInput`, `TextArea`, `Item` | templates/contact-form |
| 404, lỗi, đang tải | (không có template) | `EmptyState`, `Banner`, `Skeleton`, `Spinner` | components/EmptyState, components/Skeleton |
| Khách sỉ `/si`, đăng ký, đặt nhanh, công nợ | centered-hero + table-page | `Table` + `NumberInput` trong ô, `ProgressBar` (hạn mức), `TabList` | templates/table-page, templates/table-filter |
| Cổng NCC `/ncc` (đăng nhập, danh sách đơn, chi tiết, công nợ, thanh toán) | login-card + table-filter + detail-page | `AppShell`+`TopNav` riêng, `Table`, `Dialog`, `DateInput`, `MetadataList` | templates/login-card, templates/detail-page |

Đã xem nhưng chưa dùng: `Carousel` (nên dùng cho thư viện ảnh sản phẩm khi có ảnh thật), `Drawer`/`BottomSheet` (bộ lọc trên di động nếu bộ lọc nhiều hơn), `Pagination` (khi danh mục quá 24 sản phẩm), `Toast` (báo "đã thêm vào giỏ"). Astryx **không có Rating**: nếu cần đánh giá sao phải tự làm.

## Những chỗ phải tự build (Astryx không có)

- **Ảnh sản phẩm**: dùng lại SVG minh hoạ `FruitArt` của website hiện tại (`src/art.tsx`, copy từ `src/shop/web/lib/art.tsx`). Không có thành phần ảnh sản phẩm có `object-fit`; khung ảnh dùng `AspectRatio`.
- **Mã QR**: `src/qr.tsx` chỉ là hình minh hoạ, không quét được. Bản thật dùng `lib/qr.tsx` hiện có.
- **Thanh điều hướng đáy trên di động**: tự dựng bằng `Stack` + `Link` + StyleX (`position: fixed`). Astryx có `MobileNav` (ngăn kéo) nhưng không có tab bar đáy.
- **Bố cục hai cột 1fr + 380px, dính khi cuộn** (`TwoCol` trong `src/shell.tsx`): `Grid` chỉ chia cột đều.
- **Bảng cuộn ngang trên di động** (`DataTable`): bọc `Table` bằng khung cuộn; riêng bảng nhập số lượng sỉ gộp cột để vừa 390px.
- **Chọn ô khung giờ giao dạng lưới**, **bộ đếm ngược VietQR**, **Turnstile**, **tích điểm áp vào giỏ**: chỉ dựng giao diện tĩnh, logic nghiệp vụ giữ nguyên bản hiện tại.
- Biểu tượng: dùng `@heroicons/react` (theo template); Astryx cũng có biểu tượng ngữ nghĩa theo theme.

## Theme và tuỳ biến

Theme `huyhung` tạo bằng trình sửa theme của Astryx, nền là `matcha`:

```bash
npx astryx experimental theme editor new huyhung --like matcha
npx astryx experimental theme editor set huyhung font "'Be Vietnam Pro', system-ui, sans-serif"
npx astryx experimental theme editor set huyhung accent '#1d7f46'
npx astryx experimental theme editor set huyhung --color-background-body '#f6f7f2' --mode light
npx astryx experimental theme editor set huyhung background-color '#f6f7f2' --on app-shell --mode light
npx astryx theme add huyhung
```

- Nguồn theme: `themes/huyhung/` (cài đặt `huyhung.settings.json`); bản build dùng trong app: `src/themes/huyhung/`, nối vào app qua `src/astryx-themes.js`. Muốn đổi thì chạy lại lệnh `set`, rồi `npm run build`.
- Font **Be Vietnam Pro** nạp bằng `@fontsource/be-vietnam-pro` (có tập ký tự tiếng Việt, tự host, không gọi Google Fonts lúc chạy). Font tiêu đề Playwrite của matcha không có dấu tiếng Việt nên đã thay. `huyhung.fonts.css` vẫn nhập thêm font của matcha (Playwrite, DM Sans, JetBrains Mono) vì theme `extends` matcha: nên dọn khi làm bản thật để bớt tải font.
- Quy ước đã giữ: chỉ dùng component, `Stack/Grid`, token; layout đặc thù viết bằng `stylex.create` với token `var(--...)`. Ngoại lệ: hai file SVG minh hoạ (`art.tsx`, `qr.tsx`) có mã màu cố định.
- Màu trạng thái đã chỉnh để đạt tương phản AA (chữ trên nền đặc ≥ 4,5:1): `danger #b3261e`, `warning #b45f06`, `success #1d7f46` (trùng màu thương hiệu), `info #2f5d8a`, đặt bằng `theme editor set huyhung danger|warning|success|info …`. Badge số giỏ dùng `success` (nền xanh thương hiệu, chữ trắng); nhãn "Còn chỗ", "Sắp đầy" dùng biến thể nhạt `green`, `orange`.
- Logo: `LogoMark` copy từ website hiện tại (biểu tượng quả + chữ "Rau Huy Hùng", dòng "TRÁI CÂY TƯƠI" qua `TopNavHeading subheading`).
- Ảnh minh hoạ: mỗi sản phẩm/danh mục gán loại hình tường minh (`kind` trong `src/data.ts`: tao, le, cherry, cam, buoi, nho-tim, nho-xanh, xoai, thanh-long, sau-rieng, viet-quat), không còn hash theo tên.

## Kích thước bundle (đo ngày 29/11/2026)

| | JS | CSS | Ghi chú |
|---|---|---|---|
| Concept, tải trang chủ (JS ban đầu + CSS) | **gzip 304 kB** (trang Thanh toán: 386 kB) | 435 kB, **gzip 78 kB** | tổng mọi route khoảng 1.507 kB chưa nén |
| Website hiện tại `npm run build:shop` | 359 kB, **gzip 110 kB** (+ NccShell 45 kB, gzip 11 kB) | 37 kB, **gzip 8,5 kB** | |

Sau khi chia route, JS ban đầu của trang chủ concept là **gzip 304 kB** (trước khi chia: 470 kB), vẫn nặng gấp khoảng 2,7 lần website hiện tại (110 kB); CSS nặng gấp 9 lần (77 kB so với 8,5 kB). Nguyên nhân chính: `astryx.css` nạp toàn bộ kiểu của mọi component (434 kB) và các component lớn như `DateInput`, `Calendar`, `Table`. Phần còn lại của JS ban đầu là `AppShell`, `TopNav`, `Card`, `Grid`… dùng ở mọi trang; muốn giảm thêm phải bỏ bớt component nặng khỏi khung chung; CSS không tách được vì là tệp dựng sẵn, đây là rủi ro lớn nhất với website bán hàng ưu tiên tốc độ trên di động (Core Web Vitals).

## Rủi ro khi chuyển production

1. **Astryx đang Beta (0.7.x)**: API có thể đổi giữa các bản; phải ghim chính xác phiên bản và kiểm thử khi nâng cấp.
2. **React 19**: repo đang dùng `react ^19.3.1`, tương thích. Concept cài React 19 cùng dòng.
3. **StyleX**: Astryx dựng sẵn CSS nên chạy được không cần plugin. Plugin chỉ cần cho code StyleX của mình (`@stylexjs/unplugin` với `stylex.vite()`). Website dùng `vite.shop.config.ts` với `@cloudflare/vite-plugin`: cần thử `stylex.vite()` cùng plugin này (chưa thử trong concept vì concept dùng Vite thường). Peer dependency của vài gói lệch phiên bản Vite 8, phải cài với `--legacy-peer-deps` như repo gốc đang làm.
4. **Bundle** nặng hơn nhiều (xem bảng). Cần lazy route, theo dõi LCP, và cân nhắc giữ các trang tĩnh (bài viết, giỏ quà) ở bundle nhẹ.
5. **SSR/SEO**: Astryx chạy được với Next.js, nhưng website hiện tại là SPA thuần trên Workers (HTML rỗng với crawler). Chuyển sang Astryx không tự giải quyết SEO; muốn SEO sản phẩm cần prerender hoặc SSR riêng, không phụ thuộc Astryx.
6. **Công sức chuyển**: ~40 màn cần viết lại logic gắn API (giỏ, VietQR, Turnstile, NĐ13, phiên đăng nhập); concept chỉ là giao diện. Test E2E Playwright hiện có dựa theo class/`data-testid` cũ, phải viết lại selector.
7. **Truy cập (a11y)**: Astryx có nhãn và vai trò chuẩn; vẫn cần kiểm tra tương phản theme tuỳ biến và vùng bấm ≥ 44px trên di động (thanh đáy đặt 56px; nút `size=md` của Astryx khoảng 40px: nên dùng `size=lg` cho thao tác chính trên di động).
8. **Mất dấu nhận diện hiện có**: bản hiện tại có bộ biểu tượng và minh hoạ riêng; concept dùng lại SVG trái cây nhưng logo chỉ là biểu tượng tạm.

## Cấu trúc

```
src/main.tsx, App.tsx      khởi động, hash router, bảng route (43 màn)
src/shell.tsx              khung AppShell/TopNav, tab bar đáy, Container, TwoCol, DataTable, ProductCard
src/pages/*                Home, Catalog, Product, Cart, Checkout, Order (VietQR/thành công/theo dõi),
                           Auth, Account, Static (giỏ quà, bài viết, liên hệ, 404, lỗi, tải), B2b, Ncc, Index
src/data.ts                dữ liệu giả
themes/huyhung, src/themes theme tuỳ biến
```

## Hướng thiết kế "chuyên nghiệp, gọn" (bản chỉnh sau duyệt)

- Thang chữ: H1 32px (24px di động), H2 22px, weight 600, số dùng `tabular-nums`; đặt ở token theme (`--text-heading-*-size`) và hai thành phần `H1`/`H2` trong `src/shell.tsx`.
- Hình khối: `--radius-element` 8px, bo thẻ 12px (qua `border-radius` của part `card`), nút 8px; viền 1px, không đổ bóng.
- Màu: xanh `#1d7f46` chỉ cho nút chính, giá, liên kết, mục đang chọn; nền trắng + viền thay các khối xanh nhạt; nhãn trạng thái là chữ nhật nhỏ.
- Ảnh sản phẩm: minh hoạ phẳng 1:1 nền xám rất nhạt chỉ là **ảnh giữ chỗ**. Bản thật dùng ảnh chụp nền trắng 1200×1200. Banner trang chủ là khối giữ chỗ 1600×600.
- Khung: thanh tiện ích (hotline, giờ đặt, khu vực giao), header logo + ô tìm kiếm + tài khoản + giỏ, hàng danh mục; di động có header 56px và ô tìm kiếm full-width. Footer đủ cột (cửa hàng, chính sách, hỗ trợ, thanh toán, dòng pháp lý giữ chỗ).
- Bảng trên di động chuyển thành danh sách (`DataTable`); tài khoản, khách sỉ, NCC dùng bố cục menu trái (`Dash`) và hàng chỉ số (`Metrics`).
