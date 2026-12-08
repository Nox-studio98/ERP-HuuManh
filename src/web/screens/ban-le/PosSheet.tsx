// POS "Nhập theo bảng": mọi hàng đang bán trong một bảng (GET /pos/price-sheet), giá theo bảng giá quầy, gõ số lượng từng dòng.
// Gõ > 0 → dòng vào giỏ (đơn vị chính); sửa về 0 → bỏ khỏi giỏ. Thanh toán, KM, duyệt giảm giá, sửa giá tay đi đúng luồng của giỏ.
// Dùng cho máy tính (PosDesk, panel thanh toán bên phải) và điện thoại (Pos.tsx, `nho`: danh sách có ô số lượng).
// Hiệu năng (1000–3000 dòng): dòng memo + handler ổn định, vẽ dần 100 dòng một; lọc tên / nhóm / "chỉ hàng đã nhập" chạy trên toàn bộ.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";
import { focusNextField } from "../../components/ui";
import { SkeletonRows } from "../../components/skeleton";
import { GroupFilter, OnlyEnteredToggle, foldOf, groupsOf, useProgressive } from "../../components/sheet-tools";
import { money, parseDec, qtyText, unitLabel } from "../../format";
import type { Line, Product } from "../Pos";
import { PriceInput } from "./price-edit";
import { allowNegativeNow, overStockText } from "../../store";

/** Một dòng của GET /pos/price-sheet (không có giá vốn). `quote`: giá theo khách / bảng giá chọn tay (nếu có gửi). */
export type SheetProduct = Product & { groupId: number | null; groupName: string | null; kind: "goods" | "service"; quote?: number | null };
export type PosSheetData = { truncated: boolean; items: SheetProduct[] };

const vnd = (n: number) => money(n).replace(/\s?₫$/, "");
const QTY_SEL = ".pos-sheet input[data-sheet-qty]";

type RowProps = {
  p: SheetProduct; no: number; nho: boolean; qty: number; lineKey: string | null; price: number; edited: boolean; over: boolean;
  canEdit: boolean; onQty: (p: Product, qty: number) => void; onPrice: (key: string, perUnit: number | null) => void; onLast: () => void;
};

/** Ô số lượng của bảng: gõ số (hàng cân: số lẻ), Enter xuống ô dòng dưới (dòng cuối: về ô tìm). */
function SheetQty({ p, qty, onQty, onLast }: { p: SheetProduct; qty: number; onQty: (p: Product, qty: number) => void; onLast: () => void }) {
  const decimal = !!p.sellByWeight;
  const show = (n: number) => (n > 0 ? String(n).replace(".", ",") : "");
  const [txt, setTxt] = useState(show(qty));
  useEffect(() => { if (parseDec(txt) !== qty) setTxt(show(qty)); }, [qty]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input className="pos-sheet-qty" data-sheet-qty={p.id} aria-label={`Số lượng ${p.name}`} inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" placeholder="0" value={txt}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); focusNextField(e.currentTarget, [...document.querySelectorAll<HTMLInputElement>(QTY_SEL)], onLast); } }}
      onChange={(e) => {
        const raw = decimal ? e.target.value.replace(/[^\d.,]/g, "") : e.target.value.replace(/\D/g, "");
        setTxt(raw);
        const v = parseDec(raw);
        onQty(p, decimal ? Math.max(0, Math.round(v * 1000) / 1000) : Math.max(0, Math.floor(v)));
      }} />
  );
}

/** Một dòng — memo: gõ một ô chỉ vẽ lại đúng dòng đó. */
const SheetRow = memo(function SheetRow({ p, no, nho, qty, lineKey, price, edited, over, canEdit, onQty, onPrice, onLast }: RowProps) {
  const has = qty > 0;
  const service = p.kind === "service";
  const stock = service ? "dịch vụ" : p.availableMilli != null ? qtyText(p.availableMilli, p.baseUnit) : "—";
  const priceEl = canEdit && lineKey
    ? <PriceInput value={price} edited={edited} label={`Đơn giá ${p.name}`} onCommit={(n) => onPrice(lineKey, n)} />
    : price > 0 ? <span className="num">{vnd(price)}</span> : <span className="pos-sheet-noprice">Chưa có giá</span>;
  if (nho)
    return (
      <li className={"pos-sheet-card" + (has ? " has" : "")}>
        <span className="pos-sheet-name"><b>{p.name}</b><span className="pos-sheet-meta">{p.sku} · {price > 0 ? `${vnd(price)}/${unitLabel(p.baseUnit)}` : "Chưa có giá"} · {service ? "dịch vụ" : `tồn ${stock}`}{over ? <span className="pos-sheet-warn"> · {overStockText(allowNegativeNow())}</span> : null}</span></span>
        <span className="pos-sheet-in"><SheetQty p={p} qty={qty} onQty={onQty} onLast={onLast} /><span className="pos-sheet-unit">{unitLabel(p.baseUnit)}</span></span>
      </li>
    );
  return (
    <div role="row" className={"pos-sheet-row" + (has ? " has" : "")}>
      <span className="pos-sheet-no">{no}</span>
      <span className="pos-sheet-name"><b>{p.name}</b><span className="pos-sheet-meta">{p.sku}{p.groupName ? ` · ${p.groupName}` : ""}</span></span>
      <span className="pos-sheet-u">{unitLabel(p.baseUnit)}</span>
      <span className="pos-sheet-price">{priceEl}{edited ? <small className="pk-edited">sửa tay</small> : null}</span>
      <span className={"pos-sheet-stock num" + (over ? " over" : "")}>{stock}{over ? <small title={overStockText(allowNegativeNow())}> {allowNegativeNow() ? "vượt tồn · ghi âm" : "vượt tồn"}</small> : null}</span>
      <span className="pos-sheet-q"><SheetQty p={p} qty={qty} onQty={onQty} onLast={onLast} /></span>
    </div>
  );
});

type Props = {
  data: PosSheetData | null | undefined; loading: boolean; nho?: boolean;
  /** Dòng giỏ đang hiển thị (đã áp giá khách / giá sửa tay). */
  lines: Line[];
  unitPrice: (p: Product, unit: string) => number; factor: (p: Product, unit: string) => number;
  /** Đặt số lượng hàng trong giỏ (đơn vị chính): > 0 thêm/sửa dòng, 0 bỏ dòng. Phải ổn định (useCallback). */
  onQty: (p: Product, qty: number) => void;
  /** Sửa giá tay (sales.price_edit) — cùng hàm với giỏ. */
  price: { canEdit: boolean; onSet: (key: string, perUnit: number | null) => void };
  /** Enter ở ô số lượng dòng cuối. */
  onLast?: () => void;
};

export function PosSheet({ data, loading, nho = false, lines, unitPrice, factor, onQty, price, onLast }: Props) {
  const [filter, setFilter] = useState("");
  const [group, setGroup] = useState("");
  const [only, setOnly] = useState(false);
  const items = data?.items ?? [];
  // handler ổn định cho dòng memo (hàm của màn cha đổi mỗi lần vẽ)
  const live = useRef({ onSet: price.onSet, onLast }); live.current = { onSet: price.onSet, onLast };
  const onPrice = useCallback((key: string, n: number | null) => live.current.onSet(key, n), []);
  const last = useCallback(() => live.current.onLast?.(), []);
  // dòng giỏ theo hàng, đơn vị chính (dòng bảng luôn ở đơn vị chính)
  const byId = useMemo(() => {
    const m = new Map<number, Line>();
    for (const l of lines) if (l.unit === l.product.baseUnit && !m.has(l.product.id)) m.set(l.product.id, l);
    return m;
  }, [lines]);
  const inCart = useMemo(() => new Set(lines.filter((l) => l.qty > 0).map((l) => l.product.id)), [lines]);
  const entered = inCart.size;
  const groups = useMemo(() => groupsOf(items, (p) => p), [items]);
  const shown = useMemo(() => {
    const f = foldOf(filter.trim());
    const g = group === "" ? null : Number(group);
    return items.filter((p) => (!only || inCart.has(p.id)) && (g == null || (p.groupId ?? 0) === g) && (!f || foldOf(`${p.name} ${p.sku ?? ""} ${p.barcode ?? ""}`).includes(f)));
  }, [items, filter, group, only, only ? inCart : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const { count, more } = useProgressive(shown.length, `${filter}|${group}|${only}|${items.length}`);
  const vis = shown.length > count ? shown.slice(0, count) : shown;
  const row = (p: SheetProduct, i: number) => {
    const l = byId.get(p.id);
    const up = l ? unitPrice(l.product, l.unit) : p.quote ?? (typeof p.price === "number" ? p.price : 0);
    const over = !!l && l.product.availableMilli != null && l.qty * factor(l.product, l.unit) > l.product.availableMilli;
    return <SheetRow key={p.id} p={p} no={i + 1} nho={nho} qty={l?.qty ?? 0} lineKey={l?.key ?? null} price={up} edited={l?.priceOverride != null} over={over} canEdit={price.canEdit} onQty={onQty} onPrice={onPrice} onLast={last} />;
  };
  const tools = (
    <div className="pos-sheet-tools">
      <span className="pos-sheet-filter"><TextInput label="Lọc hàng trong bảng" isLabelHidden startIcon="search" size="sm" value={filter} onChange={setFilter} placeholder="Lọc tên / mã trong bảng…" hasClear width="100%" /></span>
      <GroupFilter groups={groups} value={group} onChange={setGroup} width={nho ? "100%" : 190} />
      <OnlyEnteredToggle count={entered} isPressed={only} onChange={setOnly} />
      <span className="pos-sheet-count" aria-live="polite">Đã nhập <b>{entered}</b>/{items.length} hàng{data?.truncated ? " · bảng bị cắt, dùng ô tìm cho hàng còn lại" : ""}</span>
    </div>
  );
  const empty = loading && !items.length
    ? <SkeletonRows rows={10} cols={4} height={36} label="Đang tải bảng hàng" />
    : !items.length
      ? <p className="pos-sheet-empty">Chưa có hàng đang bán.</p>
      : !shown.length
        ? <p className="pos-sheet-empty">{only && !entered ? "Chưa nhập số lượng cho hàng nào. Bấm “Chỉ hiện hàng đã nhập” lần nữa để hiện lại toàn bộ bảng." : "Không có hàng khớp bộ lọc."}</p>
        : null;
  return (
    <section className={"pos-sheet" + (nho ? " nho" : "")} aria-label="Nhập theo bảng" data-testid="pos-sheet">
      {tools}
      {empty ?? (nho ? (
        <ul className="pos-sheet-cards" aria-label="Bảng hàng">{vis.map(row)}{more("li")}</ul>
      ) : (
        <div className="pos-sheet-table" role="table" aria-label="Bảng hàng">
          <div className="pos-sheet-row head" role="row"><span>#</span><span>Hàng hoá</span><span>Đơn vị</span><span className="r">Đơn giá</span><span className="r">Tồn khả dụng</span><span className="c">Số lượng</span></div>
          <div className="pos-sheet-rows">{vis.map(row)}{more("div")}</div>
        </div>
      ))}
    </section>
  );
}
