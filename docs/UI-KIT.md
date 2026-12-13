# UI kit — màn hình danh sách chuẩn (desktop + mobile)

Dành cho agent áp dụng bộ kit vào các màn còn lại. **Mẫu tham chiếu: `src/web/screens/Orders.tsx`** (đọc file này trước, copy cấu trúc).
Giữ nguyên ngôn ngữ thị giác hiện có (xanh thương hiệu, `Card`, `Badge`, `Segmented`…). Mobile (390px) phải hoạt động như cũ.

## Khung ứng dụng (≥1024px) — `src/web/App.tsx`, `components/shell.tsx`
- Nội dung `.main` rộng tối đa 1600px, **căn trái** (không còn căn giữa 1200px).
- **Tiêu đề màn hình nằm ở thanh trên cùng** (lấy từ `label` trong `NAV`). Trong nội dung **không viết `<h1>`** — dùng `PageHeader` (phụ đề + nút bên phải).
- Thanh trên: tên cửa hàng, chỉ báo ca, tìm nhanh `Ctrl+K`, chuông thông báo (`GET /notifications`), menu người dùng (đổi mật khẩu, đăng xuất).
- Sidebar: nhóm gập được (nhớ trong `localStorage`: `hm_nav_closed`, `hm_nav_fav`, `hm_sb_collapsed`), ghim mục (ngôi sao), thu gọn còn icon.
- Thêm màn mới: thêm 1 dòng vào mảng `NAV` (path, label, group, perms, icon, el). Màn tự có mặt trong sidebar và Ctrl+K.
- Nhóm **Bán hàng** gộp bán lẻ + bán sỉ (8/12/2026). Màn Bán hàng có thanh chế độ dùng chung `ModeButtons` (`screens/ban-le/PosDesk.tsx`): ⚡ Bán nhanh · Bán thường · Bán giao hàng · Đơn sỉ. Màn khác muốn mở thẳng chế độ thì dùng URL: `/pos?mode=si` (Đơn sỉ, kèm `customerId` / `from=pos` như `/b2b-orders/moi`), `/pos?mode=le` (ép bán lẻ — dùng cho nút "Mở ca", "Bán hàng" ở các màn khác). `/pos` trơn = chế độ chọn gần nhất (`localStorage hm_pos_view`).
- Deep-link: `navigate("/orders?q=ABC")` / `?open=ID`; shell **remount** màn khi query đổi (key theo `location.search`), màn chỉ cần đọc `new URLSearchParams(location.search)` ở state khởi tạo. Đổi query không thêm lịch sử: `setQuery({ q: "x" })` (`router.ts`).

## Thành phần (`src/web/components/list.tsx`, `ui.tsx`)
| Component | Props chính | Ghi chú |
|---|---|---|
| `PageHeader` | `subtitle?`, `actions?`, `title?` | Không lặp tiêu đề của thanh trên; `title` chỉ cho màn con. |
| `FilterBar` | `children` (ngày + tìm kiếm), `advanced?` (các ô chọn), `dirty?`, `onReset?`, `activeCount?` | `advanced` gập sau nút "Bộ lọc" trên mobile, hiện sẵn trên desktop. |
| `DateRangeFilter` | `value: DateRange`, `onChange`, `presets?` | Preset Hôm nay / Hôm qua / 7 ngày / Tháng này / Tháng trước / Tuỳ chọn. `rangeOf("today")` tạo giá trị khởi tạo; `from`/`to` là `YYYY-MM-DD` giờ VN (gồm cả hai đầu). |
| `SearchInput` | `value`, `onSearch(v)`, `placeholder?`, `delay=350`, `label?` | Debounce nội bộ; Enter tìm ngay. |
| `FilterSelect` | `label`, `value`, `onChange`, `options:{v,label}[]`, `allLabel?` | Giá trị rỗng = "Tất cả". |
| `KpiRow` | `items: {label,value,sub?,tone?,delta?,onClick?}[]`, `cols?` | `deltaPct(cur, prev)` tính % so kỳ trước. |
| `DataTable` (ui.tsx) | cũ + `emptyState?`, `defaultSort?`, `selectedKey?`, `hasMore/loadingMore/onLoadMore?`, `pageSize?`, `footer?` | Tương thích ngược. Cột: `sort: (r)=>giá trị` ⇒ bấm tiêu đề để sắp xếp (client), `num` ⇒ căn phải + số tabular, `hideBelow: 1024\|1280\|1440` ⇒ ẩn cột khi hẹp (mobile vẫn dùng thẻ). Tiêu đề cột dính khi cuộn, hàng hover. |
| `useColumnPrefs` / `ColumnsMenu` (list.tsx) | mới | Nút "Cột" bật/tắt cột của bảng, nhớ theo thiết bị (`localStorage` `hm.cols.<key>`), có "Mặc định"; cột `title` luôn hiện. Dùng: `const cp = useColumnPrefs("orders", cols); <DataTable cols={cp.cols} />` + `{cp.menu}`. Không đổi DataTable. |
| `usePagedList(path, query, deps)` | trả `{rows, loading, loadingMore, hasMore, loadMore, reload, extra, error}` | Dùng API `{items,nextCursor,...extra}`; `extra` = phần còn lại (vd. `summary`). Đổi `deps` ⇒ tải lại trang đầu. |
| `ExportButton` | `filename`, `rows`, `columns:{label,value}[]`, `disabled?` | Xuất CSV (UTF-8 BOM, mở Excel được, chống CSV-injection như server — `src/web/csv.ts`). Không có thư viện xlsx trong package.json nên chỉ CSV. Xuất số thật, không kèm "₫". |
| `EmptyState` (ui.tsx) | `title`, `hint?`, `action?` | `action` là ReactNode ⇒ đặt hàng nút (vd. "Bán hàng", "Xem hôm qua", "Xoá lọc"). |
| `SplitLayout` + `DetailPanel` | `<SplitLayout open panel={<DetailPanel title onClose>…</DetailPanel>}>danh sách</SplitLayout>` | ≥1280px: panel chi tiết bên phải, danh sách vẫn hiện; nhỏ hơn: `DetailPanel` tự rơi về `Sheet`. `useWide()` cho logic riêng. |
| Trạng thái tải (`components/skeleton.tsx`) | xem mục "Trạng thái tải" bên dưới | `DataTable loading`, `KpiRow loading`, `DetailPanel loading` là prop tuỳ chọn (không đổi hành vi cũ). |

## Trạng thái tải (skeleton) — `src/web/components/skeleton.tsx`
Không dùng vòng xoay (`Spinner`) hay chữ "Đang tải…" cho **nội dung** đang tải. Dùng khung xương (Astryx `Skeleton`) đúng hình nội dung thật để trang không nhảy khi dữ liệu về. Ảnh: `docs/screenshots/skeleton-*.png` (script `e2e/skeleton-shots.mjs` giữ các yêu cầu `/api/**` để chụp).

| Tình huống | Dùng |
|---|---|
| Bảng `DataTable` tải lần đầu (chưa có dòng) | `<DataTable loading={list.loading} … />` → hàng tiêu đề thật + dòng giả (máy tính), thẻ giả (điện thoại). **Không** hiện "Chưa có dữ liệu" khi đang tải. `skeletonRows` đổi số dòng giả. |
| Tải lại / đổi bộ lọc khi **đã có dữ liệu** | Giữ dữ liệu cũ + thanh mảnh chạy trên mép bảng: tự có khi `DataTable loading` và `rows` khác rỗng. Khối khác: `<LoadingBar />` đặt trong khung có lớp `sk-host` (hoặc `.rpt-main` của báo cáo) — thanh nằm đè, không đẩy bố cục. Mẫu: `if (r.loading && !r.data) return <SkeletonPage …/>; … {r.loading && <LoadingBar />}`. |
| Hàng KPI | `<KpiRow loading={list.loading && !sum} items={…} />` → giữ nhãn thật, con số thành khung xương (có dòng phụ nếu KPI có `sub`/`delta`). |
| Panel chi tiết | `<DetailPanel loading title … />` hoặc `SkeletonDetail` (cặp nhãn/giá trị) trong Sheet/MScreen. |
| Cả màn (Suspense, màn báo cáo, màn tải một lần) | `SkeletonPage` (`header`, `kpis`, `chart`, `rows`, `cols`). Suspense cấp ứng dụng ở `App.tsx` dùng `SkeletonPage`. |
| Danh sách thẻ / việc chờ duyệt | `SkeletonRows` (`rows`, `height`, `cols`), `SkeletonCardGrid` (lưới `.card-grid`), `SkeletonCard` (`lines`, `rowHeight`, `bare`). |
| Lưới sản phẩm POS | `SkeletonTiles` (`className="pgrid"`, hoặc `inline` để đặt thẳng vào `.pk-grid`). |
| Ô chọn đang tải danh sách (người bán, quỹ) | `SkeletonField`. Phụ đề/số đếm nhỏ: `SkeletonLine` (thay chữ "Đang tải…"). Đoạn văn: `SkeletonText`. |
| Ô tìm kiếm (gõ → tìm) | `SkeletonRows rows={3}` — **không** giữ kết quả cũ (bấm nhầm kết quả cũ là sai nghiệp vụ). |

**Giữ `Spinner`** (vòng xoay) chỉ cho: nút đang xử lý (`Button loading` / Astryx `isLoading`), chờ khách chuyển khoản (QR SePay ở `ban-le/Checkout.tsx`, `khach-hang/dialogs.tsx`), xử lý tác vụ không biết thời gian (AI đọc ảnh `b2b/bulk/ImageMode.tsx`, kiểm tra file), và màn kiểm tra phiên đăng nhập trước khi có khung ứng dụng (`App.tsx`). Chữ trên nút ("Đang lưu…", "Đang tải…" của nút Xem thêm) giữ nguyên.

Khả năng tiếp cận: mỗi khối ngoài cùng có `role="status"`, `aria-busy="true"`, `aria-label` (mặc định "Đang tải", truyền `label` cụ thể hơn khi có ích); các khối `Skeleton` bên trong là `aria-hidden`. Astryx tự tắt nhịp nháy khi người dùng bật giảm chuyển động (`app.css` nâng độ đậm cho dễ thấy). Nhịp nháy chỉ bắt đầu sau ~1 giây nên tải nhanh không bị chớp.

Các kit cũ giữ tên/props nhưng dựng trên bộ chung: `Gate` (donsi), `LoadingBody` (giao-dich), `LoadingRows` (khach-hang), `Loading` (d4).

**Website** (`src/shop/web/kit-skeleton.tsx`, chỉ dùng component Astryx + token theme shop): `SkProductGrid`/`SkProductCard` (lưới sản phẩm, cùng khung `ProductCard`), `SkHomePage`, `SkProductPage`, `SkList` (đơn hàng, sổ địa chỉ, cổng NCC), `SkListPage`, `SkOrder` (theo dõi đơn), `SkFormPage` (thanh toán, đặt sỉ), `SkArticle` (trang nội dung, bài viết), `SkPage` (Suspense). `Loading` (lá + chữ) chỉ còn cho bước xác minh ngắn (xác minh email, kiểm tra liên kết đặt mật khẩu NCC).

## Bảng nhập số lượng ("Nhập theo bảng") — `src/web/components/sheet-tools.tsx`
Màn có **toàn bộ hàng đang bán** trong một bảng, người dùng gõ số lượng từng dòng (đơn sỉ `donsi/order/SheetGrid.tsx`, POS `ban-le/PosSheet.tsx`). Ảnh: `docs/screenshots/bang-hang-*.png` (script `e2e/bang-hang-shots.mjs`).

| Thành phần | Props | Ghi chú |
|---|---|---|
| `OnlyEnteredToggle` | `count`, `isPressed`, `onChange`, `size?` | Nút Astryx `ToggleButton` "Chỉ hiện hàng đã nhập (n)" (`aria-pressed`). `n` = số dòng số lượng > 0. Đặt cạnh ô lọc tên; bấm lần nữa hiện lại tất cả. Đang bật mà chưa nhập dòng nào → màn tự hiện thông báo trống ("Chưa nhập số lượng cho hàng nào…"), không để bảng trắng. |
| `GroupFilter` | `groups`, `value` ("" = tất cả), `onChange`, `width?` | Astryx `Selector` "Nhóm hàng", lọc tại chỗ (không gọi máy chủ). Ẩn khi chỉ có một nhóm. `groupsOf(rows, get)` dựng danh sách nhóm từ dòng (id 0 = "Chưa phân nhóm"). |
| `useProgressive(total, resetKey, atLeast?)` | trả `{ count, more(tag) }` | Vẽ dần 100 dòng một; `more("div" \| "li")` đặt cuối danh sách: tự thêm khi cuộn gần tới (IntersectionObserver theo khung cuộn gần nhất), vẫn có nút "Hiện thêm…" để bấm. Lọc/tìm luôn chạy trên **toàn bộ** dữ liệu; `resetKey` đổi (lọc) → về trang đầu. `atLeast`: vẽ tới dòng cần đưa con trỏ tới. |
| `fold` / `foldOf` | chuỗi | Bỏ dấu tiếng Việt ("rau cai" khớp "Rau cải"); `foldOf` có bộ nhớ đệm cho bảng hàng nghìn dòng. |

Quy tắc hiệu năng (1000–3000 dòng): mỗi dòng `React.memo`, handler ổn định (`useCallback` theo khoá dòng / ref tới hàm mới nhất), props của dòng là giá trị nguyên thuỷ → gõ một ô chỉ vẽ lại đúng dòng đó. Đang tải lần đầu: `SkeletonRows`. Dòng số lượng 0 tự bỏ khi lưu / thanh toán (đơn sỉ `linesToSave`; POS: số lượng 0 = bỏ dòng khỏi giỏ).

## Mẫu một màn danh sách
```tsx
export default function Foo() {
  const [range, setRange] = useState<DateRange>(() => rangeOf("today"));
  const [q, setQ] = useState(""), [status, setStatus] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const list = usePagedList<Row>("/foo", { from: range.from, to: range.to, q, status, limit: 50 }, [range.from, range.to, q, status]);
  const sum = list.extra?.summary;
  return (
    <div className="stack">
      <PageHeader subtitle="…" actions={<ExportButton filename="foo" rows={list.rows} columns={[{ label: "Mã", value: (r) => r.code }]} />} />
      <FilterBar dirty={!!(q || status)} onReset={() => { setQ(""); setStatus(""); }}
        advanced={<FilterSelect label="Trạng thái" value={status} onChange={setStatus} options={…} />}>
        <DateRangeFilter value={range} onChange={setRange} />
        <SearchInput value={q} onSearch={setQ} placeholder="Mã, tên…" />
      </FilterBar>
      <KpiRow loading={list.loading && !sum} items={[{ label: "Số phiếu", value: sum?.count ?? "—" }]} />
      <SplitLayout open={sel != null} panel={sel != null ? <DetailPanel title="Phiếu #…" onClose={() => setSel(null)}>…</DetailPanel> : null}>
        <DataTable loading={list.loading} rows={list.rows} rowKey={(r) => r.id} onRowClick={(r) => setSel(r.id)} selectedKey={sel}
          hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={list.loadMore}
          emptyState={<EmptyState title="Chưa có …" action={<Button>…</Button>} />}
          cols={[{ key: "code", label: "Mã", title: true, sort: (r) => r.code, render: (r) => <b className="nw">{r.code}</b> },
                 { key: "total", label: "Tổng", num: true, sort: (r) => r.total, render: (r) => money(r.total) }]} />
      </SplitLayout>
    </div>
  );
}
```
Quy tắc: bộ lọc nặng/tổng hợp tính **ở server** trên toàn bộ kết quả (như `summary` của `GET /orders`), không tính từ trang đang tải; sắp xếp client chỉ áp lên các dòng đã tải. Tiền: `money()`; ngày giờ: `format.ts` (giờ VN). Phản hồi API được `camelize` tự động.

## Backend
- `GET /orders`: `from`/`to` (YYYY-MM-DD giờ VN, tối đa 366 ngày; `day` cũ vẫn dùng được), `channel`, `status`, `kind` (`return`), `cashierId`, `method`, `q` (mã đơn / tên khách / người nhận; **SĐT chỉ tìm được khi có `customers.view_pii`**), `cursor`, `limit`. Trả `items` (có `customerName`, `customerPhone` đã che, `cashierName`, `methods[]`), `nextCursor`, `summary`. `GET /orders/cashiers` cho ô lọc thu ngân.
- `GET /dashboard`: một lần gọi cho "Tổng quan"; mỗi khối chỉ có khi vai trò có quyền (giá vốn/lãi gộp cần `prices.view_cost` **và** `reports.view`; không bao giờ có lương).
- `GET /me/*` của tài khoản không có hồ sơ nhân viên: `404 employee_not_linked` (UI hiện thẻ giải thích thay vì lỗi mạng).
- `GET /api/auth/me` có thêm `storeName`.

## Việc còn lại cho các màn khác (gợi ý thứ tự)
Đơn sỉ, Đơn online, Khách sỉ, Hoá đơn, Công nợ, Thu chi, Kho/Chứng từ, Hàng hoá, Nhân viên, Bảng công… Mỗi màn: thay tiêu đề trong nội dung bằng `PageHeader`, thêm `FilterBar` + `KpiRow` nếu có số tổng, nâng `DataTable` (sort/hideBelow/phân trang), đổi `Sheet` chi tiết sang `DetailPanel`, thêm `ExportButton`, `emptyState` có nút. Cập nhật e2e chỉ khi giao diện cố ý đổi.

## Ô chọn tìm trên máy chủ (`src/web/components/pickers.tsx`)

Máy chủ trả tối đa 200 dòng/lần, nên **không** tải "tất cả" hàng / NCC / khách để lọc tại chỗ. Dùng:

- `ProductPicker` — tìm `/products?sort=relevance&q=` (chờ 300 ms), hiện mã · đơn vị · giá (nếu được xem); Enter khi kết quả chưa về → tra đúng SKU / mã vạch. `clearOnSelect` cho ô "thêm dòng".
- `SupplierPicker`, `CustomerPicker` — giá trị là id dạng chuỗi (`""` = chưa chọn / tất cả); bấm vào hiện sẵn 20 mục đầu.
- Giá trị đang chọn luôn hiện đúng tên: thiếu trong đệm thì tải theo `?ids=` (gom lô ≤ 100 id/lệnh). `useProductsByIds(ids)` lấy tên các dòng đã có trên chứng từ.
- Bản đồ đơn vị (`useUnitMap`) lấy từ `GET /products/units` (mọi hàng, không giá), một promise dùng chung cả phiên, tự xoá khi sửa hàng.

## Ô nhập tiền (`src/web/components/money-box.tsx`)
Mọi ô nhập TIỀN (₫) dùng `MoneyBox` (bọc Astryx `TextInput`) thay cho `NumberInput`: chia nhóm bằng dấu phẩy ngay khi gõ (1300000 → 1,300,000), giữ đúng vị trí con trỏ (hàm thuần `reformat` ở `src/web/money-caret.ts`, có test `test/money-box.test.ts`), Backspace/Delete cạnh dấu phẩy xoá luôn chữ số. Props chính: `value`, `onChange(n)`, `min`/`max` (max kẹp khi gõ, min kẹp khi rời ô), `allowNegative`, `allowEmpty` (ô trống ↔ `null`). Với `<input>` tự viết trong dòng lặp dùng `MoneyRawInput`; trong form `ui.tsx` dùng `MoneyInput`. `onChange` chạy từng phím: nếu việc chốt giá trị có tác dụng phụ (gọi API, hỏi xác nhận) thì giữ giá trị nháp ở state và chốt trong `onBlur` (xem `hh/PriceSetup.tsx`, `ban-le/MobileCart.tsx`). Ô số lượng, %, ngày, điểm vẫn dùng `NumberInput`.

## Giỏ Bán hàng — Đơn sỉ (`src/web/screens/ban-le/`, 9/12/2026)
Bán lẻ và đơn sỉ dùng **một giỏ**; Đơn sỉ là trạng thái `Cart.si` của tab giỏ (xem `docs/GOP-Y-KHACH-8-12.md`).

- `SiSwitch` (`SiPanel.tsx`) — công tắc "Thu tiền ngay | Đơn sỉ (giao sau)", props `sw: { on, locked, lockedWhy?, onChange }`. Đặt đầu panel phải (máy tính) / đầu giỏ (điện thoại).
- `SiPanel` — panel phải khi ở Đơn sỉ: khách, chi nhánh, ngày giao, khung giờ, công nợ, tổng, nút lưu. Lấy dữ liệu từ hook `useSiOrder` (dùng chung máy tính + điện thoại; không gọi API trực tiếp trong thành phần).
- `BranchStrip` — dải nút chi nhánh: `items` (`{ id, code, label, lines, total }`), `activeId`, `onPick`, `onCopy(targets)`, `overwrite(ids)` (danh sách sẽ bị ghi đè để hỏi lại), `gridOn`/`onGrid`, `compact` (điện thoại). Lấy props từ `useSiBranches({ cart, order, setCart }).strip`. Chỉ hiện khi khách có ≥ 2 chi nhánh.
- `SiTools` — thanh "Nhập nhanh" trên bảng hàng: Theo mẫu, Ảnh · Zalo · Excel, Báo giá / đơn cũ.
- `MobileSiSheet` — bottom sheet "Đơn sỉ" (390px), chân nút dính đáy.
- Thuế GTGT ở giỏ (10/12/2026): đầu cột "Thuế GTGT" là ô chọn `.pk-vatall` (`VatAll` trong `PosDesk.tsx`) — chọn một mức là áp cho mọi dòng. Thu tiền ngay mặc định 0%, thuế **cộng thêm**; số tiền tính bằng hàm thuần `posVat` (`pos-vat.ts`, test `test/pos-vat.test.ts`) — phải khớp máy chủ `POST /pos/orders`.
- Hoá đơn in bán lẻ: `components/Receipt.tsx` (khổ A4, tờ `A4Sheet`; 13/12/2026 rút gọn: mã phiếu & ngày dưới tiêu đề, bỏ Thu ngân/Người bán, ghi chú đơn giá chưa gồm thuế, khối Thanh toán và khối CÒN NỢ/QR). Giữ `data-testid` `receipt`, `receipt-code`, `receipt-line`, `receipt-total`, `receipt-charge` / `receipt-vat` / `receipt-total-note` vì E2E đọc.
- Logic nhiều chi nhánh là **hàm thuần** trong `si-branches.ts` (đổi chi nhánh, chép, lưới, gom để lưu) — thêm hành vi mới thì viết ở đây kèm test `test/si-branches.test.ts`, không nhét vào thành phần.

## Mẫu in (`src/web/components/print-kit.tsx`, 11/12/2026; 12/12/2026: chỉ còn khổ A4, bỏ giấy nhiệt 80/58mm)
- Thông tin đầu phiếu: `usePrintProfile()` / `loadPrintProfile()` (GET `/print/profile`, có cache; gọi `invalidatePrintProfile()` sau khi lưu Cài đặt).
- A4 kiểu A: `A4Sheet` (tờ A4 xem trước trên màn hình + khối in), `A4Head`, `Party`, `A4Lines` (bảng hàng kẻ ô STT | Tên hàng | ĐVT | SL | Đơn giá | Thuế | Thành tiền), `TotTable` (bảng tổng), bảng class `pk-table`, `Words` (số tiền bằng chữ), `PayBlock` + `BankLines` (QR + số tài khoản), `Signatures`, `A4Foot`. Cửa sổ in riêng: `printA4Window({...})` (HTML đã escape).
- In bằng `printPaper(el?)` / `printElement(el)` (chép khối vào `#pk-print-root`, đặt `@page { size: A4 }`); không tự viết `@page`.
- Báo cáo in A4: `PrintDoc` (nút `PrintButtons` = một nút "In") + `PrintButtons` + `usePrintDoc` trong `report-print.tsx`. PDF máy chủ: `PdfWriter` trong `src/worker/services/pdf-kit.ts`.
