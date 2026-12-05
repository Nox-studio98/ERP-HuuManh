/**
 * Ô chọn tìm trên máy chủ (không tải "tất cả" một lần — máy chủ chỉ trả tối đa 200 dòng/lần nên hàng/NCC/khách thứ 201 trở đi
 * sẽ không tìm thấy). Dựng trên Astryx `Typeahead`: gõ → chờ 300 ms → gọi API tìm, mũi tên lên/xuống + Enter để chọn.
 *
 *  - `ProductPicker`: tìm hàng theo tên / mã / mã vạch (`/products?sort=relevance&q=`), hiện mã · đơn vị · giá (nếu được xem).
 *    Enter khi kết quả chưa về (máy quét mã vạch gõ rất nhanh) → tra đúng mã vạch / SKU.
 *    `clearOnSelect`: kiểu ô "thêm dòng" — chọn xong ô trống lại để gõ tiếp.
 *  - `SupplierPicker`, `CustomerPicker`: giá trị là id dạng chuỗi ("" = chưa chọn / tất cả).
 *
 * Giá trị đang chọn luôn hiển thị được kể cả khi không nằm trong kết quả tìm gần nhất: nếu chưa có trong bộ nhớ đệm thì tải theo id
 * (`?ids=`). Xem docs/UI-KIT.md mục "Ô chọn tìm trên máy chủ".
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Typeahead, TypeaheadItem, type SearchableItem, type SearchSource } from "@astryxdesign/core/Typeahead";
import { get, items, onMutate } from "../api";
import { money } from "../format";
import { SkeletonRows } from "./skeleton";

export const PICKER_DEBOUNCE_MS = 300;
const PAGE = 20;

// ---------------------------------------------------------------- kiểu dữ liệu
export type ProductLite = {
  id: number; sku: string; name: string; baseUnit: string; barcode?: string | null; groupId?: number | null; kind?: "goods" | "service";
  sellByWeight?: boolean | number; active?: boolean; units?: { unit: string; factorMilli: number; barcode?: string | null }[];
  availableMilli?: number; price?: number | null; avgCost?: number | null;
};
export type SupplierLite = { id: number; code: string; name: string; phone?: string | null; taxCode?: string | null; active?: boolean; kind?: string };
export type CustomerLite = { id: number; code: string; name: string; phone?: string | null; taxCode?: string | null; active?: boolean; groupName?: string | null };

// ---------------------------------------------------------------- bộ nhớ đệm theo id (dùng chung cả phiên)
const prodCache = new Map<number, ProductLite>();
const supCache = new Map<number, SupplierLite>();
const custCache = new Map<number, CustomerLite>();
const remember = <T extends { id: number }>(m: Map<number, T>, list: T[]) => { for (const x of list) m.set(x.id, x); return list; };
/** Xoá đệm hàng hoá (gọi sau khi sửa / tạo hàng để tên, đơn vị mới hiện đúng). */
export const forgetProducts = () => prodCache.clear();
onMutate((path) => {
  if (path.startsWith("/products") || path.startsWith("/bulk")) prodCache.clear();
  if (path.startsWith("/suppliers")) supCache.clear();
  if (path.startsWith("/customers")) custCache.clear();
});

/**
 * Tải theo id có gom lô: mọi yêu cầu trong ~10 ms được gộp thành MỘT lệnh `?ids=` (≤ 100 id/lệnh),
 * nên một bảng nhiều dòng (mỗi dòng một ô chọn) không bắn N lệnh. Id đã có trong đệm trả ngay.
 */
function batchedById<T extends { id: number }>(cache: Map<number, T>, loadChunk: (chunk: number[]) => Promise<T[]>) {
  let queue = new Set<number>();
  let waiters: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pick = (ids: number[]) => new Map(ids.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)!]));
  const flush = async () => {
    const ids = [...queue];
    const w = waiters;
    queue = new Set(); waiters = []; timer = null;
    try { for (let i = 0; i < ids.length; i += 100) remember(cache, await loadChunk(ids.slice(i, i + 100))); }
    catch { /* lỗi mạng: trả phần đã có */ }
    finally { for (const f of w) f(); }
  };
  return (ids: number[]) => new Promise<Map<number, T>>((resolve) => {
    const miss = ids.filter((id) => id > 0 && !cache.has(id));
    if (!miss.length) return resolve(pick(ids));
    for (const id of miss) queue.add(id);
    waiters.push(() => resolve(pick(ids)));
    timer ??= setTimeout(() => void flush(), 10);
  });
}

// ---------------------------------------------------------------- API tìm
const isCode = (q: string) => /^[0-9A-Za-z._-]{4,}$/.test(q) && !/\s/.test(q);
const exactCode = (p: ProductLite, q: string) => p.sku === q || p.barcode === q || !!p.units?.some((u) => u.barcode === q);

export async function searchProducts(q: string, opt: { activeOnly?: boolean; kind?: "goods" | "service"; limit?: number } = {}) {
  const r = await get("/products", { q: q.trim(), sort: "relevance", limit: opt.limit ?? PAGE, active: opt.activeOnly === false ? undefined : 1, kind: opt.kind }, { silent: true });
  const list = remember(prodCache, items<ProductLite>(r));
  // mã quét / gõ đúng SKU → đưa lên đầu (Enter chọn ngay)
  const t = q.trim();
  return [...list.filter((p) => exactCode(p, t)), ...list.filter((p) => !exactCode(p, t))];
}
/** Tra đúng mã vạch / SKU (máy quét gõ nhanh rồi Enter trước khi kết quả tìm kịp về). */
export async function findProductByCode(code: string, opt: { activeOnly?: boolean; kind?: "goods" | "service" } = {}) {
  const r = await get("/products", { q: code.trim(), searchIn: "sku,barcode", limit: 5, active: opt.activeOnly === false ? undefined : 1, kind: opt.kind }, { silent: true });
  const list = remember(prodCache, items<ProductLite>(r));
  return list.find((p) => exactCode(p, code.trim())) ?? null;
}
export const productsByIds = batchedById(prodCache, (chunk) => get("/products", { ids: chunk.join(","), limit: 100 }, { silent: true }).then((r) => items<ProductLite>(r)));
export const searchSuppliers = (q: string, activeOnly = true) =>
  get("/suppliers", { q: q.trim() || undefined, activeOnly: activeOnly ? 1 : undefined, limit: PAGE }, { silent: true }).then((r) => remember(supCache, items<SupplierLite>(r)));
export const suppliersByIds = batchedById(supCache, (chunk) => get("/suppliers", { ids: chunk.join(","), limit: 100 }, { silent: true }).then((r) => items<SupplierLite>(r)));
export const searchCustomers = (q: string) =>
  get("/customers", { q: q.trim() || undefined, status: "active", sort: "name", limit: PAGE }, { silent: true }).then((r) => remember(custCache, items<CustomerLite>(r)));
export const customersByIds = batchedById(custCache, (chunk) => get("/customers", { ids: chunk.join(","), status: "all", limit: 100 }, { silent: true }).then((r) => items<CustomerLite>(r)));

/** Hàng hoá theo danh sách id (tên, đơn vị của các dòng đã có trên chứng từ). Tải theo lô 100, có đệm. */
export function useProductsByIds(ids: number[]) {
  const key = [...new Set(ids)].sort((a, b) => a - b).join(",");
  const [map, setMap] = useState<Map<number, ProductLite>>(() => new Map());
  useEffect(() => {
    let live = true;
    if (!key) { setMap(new Map()); return; }
    productsByIds(key.split(",").map(Number)).then((m) => { if (live) setMap(m); }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return map;
}

// ---------------------------------------------------------------- khung chung
type Item<T> = SearchableItem<T>;
type CommonProps = {
  label: string;
  isLabelHidden?: boolean;
  placeholder?: string;
  description?: string;
  size?: "sm" | "md" | "lg";
  width?: number | string;
  containerClassName?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  hasAutoFocus?: boolean;
  hasClear?: boolean;
};

function RemotePicker<T extends { id: number }>({
  common, value, held, search, bootstrap, toItem, describe, onPick, clearOnSelect, onEnterPending, emptyText,
}: {
  common: CommonProps;
  /** id đang chọn (null = chưa chọn) */
  value: number | null;
  /** bản ghi đang chọn (từ đệm hoặc tải theo id) */
  held: T | null;
  search: (q: string) => Promise<T[]>;
  bootstrap?: () => Promise<T[]>;
  toItem: (x: T) => Item<T>;
  describe: (x: T) => string | undefined;
  onPick: (x: T | null) => void;
  clearOnSelect?: boolean;
  /** Enter khi kết quả cho truy vấn hiện tại chưa về: trả về bản ghi để chọn ngay (null = để Typeahead tự xử lý). */
  onEnterPending?: (q: string) => Promise<T | null>;
  emptyText: string;
}) {
  const [remount, setRemount] = useState(0);
  const query = useRef("");
  const answered = useRef<string | null>(null);
  const source = useMemo<SearchSource<Item<T>>>(() => ({
    search: async (q: string) => { const list = await search(q); answered.current = q; return list.map(toItem); },
    bootstrap: async () => (bootstrap ? (await bootstrap()).map(toItem) : []),
  }), [search, bootstrap]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = clearOnSelect ? null : value && held && held.id === value ? toItem(held) : value ? { id: String(value), label: "Đang tải…" } as Item<T> : null;
  const onKeyDown = async (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter" || !onEnterPending) return;
    const q = query.current.trim();
    if (!q || answered.current === query.current) return;
    e.preventDefault();
    const hit = await onEnterPending(q);
    if (hit) { onPick(hit); setRemount((n) => n + 1); }
  };
  return (
    <Typeahead<Item<T>>
      key={remount}
      label={common.label}
      isLabelHidden={common.isLabelHidden}
      placeholder={common.placeholder}
      description={common.description}
      size={common.size}
      width={common.width ?? "100%"}
      containerClassName={common.containerClassName}
      isDisabled={common.isDisabled}
      isRequired={common.isRequired}
      hasAutoFocus={common.hasAutoFocus || remount > 0}
      hasClear={common.hasClear ?? true}
      hasEntriesOnFocus={!!bootstrap}
      minQueryLength={1}
      debounceMs={PICKER_DEBOUNCE_MS}
      maxMenuItems={PAGE}
      searchSource={source}
      value={shown}
      onChangeQuery={(q) => { query.current = q; }}
      onChange={(it) => onPick(it?.auxiliaryData ?? null)}
      onKeyDown={(e) => void onKeyDown(e)}
      emptySearchText={emptyText}
      renderItem={(it) => <TypeaheadItem item={it} description={it.auxiliaryData ? describe(it.auxiliaryData) : undefined} />}
      menu={{ role: "listbox", render: ({ listbox, isBusy }) => <>{isBusy ? <SkeletonRows rows={3} height={28} label="Đang tìm" /> : null}{listbox}</> }}
    />
  );
}

/** Giữ bản ghi đang chọn: lấy từ đệm, thiếu thì tải theo id. */
function useHeld<T extends { id: number }>(id: number | null, cache: Map<number, T>, load: (ids: number[]) => Promise<Map<number, T>>, fallback?: T | null) {
  const [held, setHeld] = useState<T | null>(() => (id ? cache.get(id) ?? (fallback?.id === id ? fallback : null) : null));
  useEffect(() => {
    if (!id) { setHeld(null); return; }
    if (fallback && fallback.id === id) { cache.set(id, fallback); setHeld(fallback); return; }
    const c = cache.get(id);
    if (c) { setHeld(c); return; }
    let live = true;
    load([id]).then((m) => { if (live) setHeld(m.get(id) ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [id, fallback]); // eslint-disable-line react-hooks/exhaustive-deps
  return held;
}

const unitText = (p: ProductLite) => {
  const extra = (p.units ?? []).filter((u) => u.unit !== p.baseUnit).map((u) => u.unit);
  return `ĐVT ${p.baseUnit}${extra.length ? ` (+${extra.join(", ")})` : ""}`;
};

// ---------------------------------------------------------------- hàng hoá
export function ProductPicker({
  value = null, selected, onChange, activeOnly = true, kind, filter, clearOnSelect, showPrice = true, ...common
}: CommonProps & {
  /** id hàng đang chọn (bỏ trống ở chế độ `clearOnSelect`) */
  value?: number | null;
  /** bản ghi hàng đang chọn nếu đã có sẵn (đỡ một lần tải theo id) */
  selected?: ProductLite | null;
  onChange: (p: ProductLite | null) => void;
  /** chỉ hàng đang bán (mặc định có) */
  activeOnly?: boolean;
  kind?: "goods" | "service";
  /** lọc thêm phía máy khách trên kết quả tìm */
  filter?: (p: ProductLite) => boolean;
  /** ô "thêm dòng": chọn xong để trống lại */
  clearOnSelect?: boolean;
  showPrice?: boolean;
}) {
  const held = useHeld(clearOnSelect ? null : value, prodCache, productsByIds, selected);
  const search = useMemo(() => async (q: string) => (await searchProducts(q, { activeOnly, kind })).filter((p) => !filter || filter(p)), [activeOnly, kind, filter]);
  return (
    <RemotePicker<ProductLite>
      common={{ placeholder: "Tìm theo tên, mã hoặc mã vạch", ...common }}
      value={value}
      held={held}
      search={search}
      clearOnSelect={clearOnSelect}
      toItem={(p) => ({ id: String(p.id), label: p.name, auxiliaryData: p })}
      describe={(p) => [p.sku, unitText(p), showPrice && p.price != null ? `${money(p.price)}/${p.baseUnit}` : null, p.active === false ? "ngừng bán" : null].filter(Boolean).join(" · ")}
      onPick={onChange}
      onEnterPending={async (q) => {
        if (isCode(q)) { const hit = await findProductByCode(q, { activeOnly, kind }).catch(() => null); if (hit && (!filter || filter(hit))) return hit; }
        const list = await search(q).catch(() => [] as ProductLite[]);
        return list[0] ?? null;
      }}
      emptyText="Không tìm thấy hàng phù hợp"
    />
  );
}

// ---------------------------------------------------------------- nhà cung cấp
export function SupplierPicker({ value, onChange, activeOnly = true, ...common }: CommonProps & {
  /** id NCC dạng chuỗi, "" = chưa chọn */
  value: string;
  onChange: (id: string, s: SupplierLite | null) => void;
  /** chỉ NCC đang giao dịch (mặc định có); bộ lọc danh sách nên đặt false để lọc cả NCC đã ngừng */
  activeOnly?: boolean;
}) {
  const id = Number(value) || null;
  const held = useHeld(id, supCache, suppliersByIds);
  const search = useMemo(() => (q: string) => searchSuppliers(q, activeOnly), [activeOnly]);
  const boot = useMemo(() => () => searchSuppliers("", activeOnly), [activeOnly]);
  return (
    <RemotePicker<SupplierLite>
      common={{ placeholder: "Tìm NCC theo tên, mã, SĐT, MST", ...common }}
      value={id}
      held={held}
      search={search}
      bootstrap={boot}
      toItem={(s) => ({ id: String(s.id), label: s.name, auxiliaryData: s })}
      describe={(s) => [s.code, s.phone, s.taxCode ? `MST ${s.taxCode}` : null, s.active === false ? "ngừng giao dịch" : null].filter(Boolean).join(" · ")}
      onPick={(s) => onChange(s ? String(s.id) : "", s)}
      emptyText="Không tìm thấy nhà cung cấp"
    />
  );
}

// ---------------------------------------------------------------- khách hàng
export function CustomerPicker({ value, onChange, ...common }: CommonProps & {
  /** id khách dạng chuỗi, "" = chưa chọn / tất cả */
  value: string;
  onChange: (id: string, c: CustomerLite | null) => void;
}) {
  const id = Number(value) || null;
  const held = useHeld(id, custCache, customersByIds);
  return (
    <RemotePicker<CustomerLite>
      common={{ placeholder: "Tìm khách theo tên, mã, SĐT, MST", ...common }}
      value={id}
      held={held}
      search={searchCustomers}
      bootstrap={bootCustomers}
      toItem={(c) => ({ id: String(c.id), label: c.name, auxiliaryData: c })}
      describe={(c) => [c.code, c.phone, c.taxCode ? `MST ${c.taxCode}` : null].filter(Boolean).join(" · ")}
      onPick={(c) => onChange(c ? String(c.id) : "", c)}
      emptyText="Không tìm thấy khách hàng"
    />
  );
}
const bootCustomers = () => searchCustomers("");
