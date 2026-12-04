import { memo, useMemo } from "react";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { fmtDay, unitLabel, num } from "../../../format";
import { q3 } from "../../b2b/kit";
import { enterXuong, n3 } from "./LinesGrid";
import { lineNet, shortMilli, type FLine } from "./model";
import PriceCell from "./PriceCell";
import { SkeletonRows } from "../../../components/skeleton";

/** Thông tin phụ của dòng bảng (từ GET /b2b/customers/:id/order-sheet). */
export type SheetMeta = { rank: number | null; orders: number; lastPrice: number | null; lastDate: string | null; lastUnit: string | null };

/** Bỏ dấu tiếng Việt để lọc "rau cai" khớp "Rau cải". */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

type RowProps = {
  line: FLine; no: number; nho: boolean;
  rank: number | null; lastPrice: number | null; lastDate: string | null;
  onQty: (key: string, qty: number) => void; onUnit: (key: string, unit: string) => void;
  canEditPrice: boolean; canCost: boolean; onPrice: (key: string, unitPrice: number) => void;
};

/**
 * Một dòng của bảng nhập. memo + handler ổn định (nhận `key` dòng) → gõ số lượng chỉ vẽ lại đúng dòng đó, không vẽ lại cả bảng.
 */
const SheetRow = memo(function SheetRow({ line: l, no, nho, rank, lastPrice, lastDate, onQty, onUnit, canEditPrice, canCost, onPrice }: RowProps) {
  const has = l.qty > 0;
  const multiUnit = (l.product.units?.length ?? 0) > 0;
  const sh = shortMilli(l);
  const bits: string[] = [];
  if (rank) bits.push(`hay đặt #${rank}`);
  if (lastPrice != null) bits.push(`lần trước ${n3(lastPrice)}${lastDate ? ` (${fmtDay(lastDate).slice(0, 5)})` : ""}`);
  if (l.product.kind !== "service" && l.product.availableMilli != null) bits.push(`tồn ${q3(l.product.availableMilli / 1000)} ${unitLabel(l.product.baseUnit)}`);
  if (sh > 0) bits.push(`thiếu ${q3(sh / 1000)} — chờ hàng về`);
  const qty = (
    <span data-ds-qty data-ds-key={l.key}>
      <NumberInput label="Số lượng" isLabelHidden size={nho ? "md" : "sm"} hasClear formatValue={num} value={l.qty || undefined} min={0} step={0.5} placeholder="0"
        onChange={(v: number | null) => onQty(l.key, v || 0)} onKeyDown={enterXuong} width={nho ? 84 : 76} />
    </span>
  );
  const unit = multiUnit
    ? <Selector label={`Đơn vị ${l.product.name}`} isLabelHidden size="sm" value={l.unit} onChange={(v) => onUnit(l.key, v)} options={[l.product.baseUnit, ...(l.product.units ?? []).map((u) => u.unit)].filter((u, i, a) => a.indexOf(u) === i).map((u) => ({ value: u, label: unitLabel(u) }))} width={76} />
    : <Text type="supporting" size="sm">{unitLabel(l.unit)}</Text>;
  const priceEl = <PriceCell line={l} lastPrice={lastPrice} canEdit={canEditPrice} canCost={canCost} nho={nho} onPrice={(n) => onPrice(l.key, n)} />;
  if (nho)
    return (
      <li className={"ds-srow" + (has ? " has" : "")}>
        <span className="ds-srow-name"><b>{l.product.name}</b>{bits.length ? <span className={"ds-meta" + (sh > 0 ? " warn" : "")}>{bits.join(" · ")}</span> : null}</span>
        <span className="ds-srow-qty">{qty}{multiUnit ? unit : null}</span>
        <span className="ds-srow-calc">{multiUnit ? "" : unitLabel(l.unit) + " "}× {priceEl}</span>
        <b className="ds-amt">{has ? n3(lineNet(l)) : "—"}</b>
      </li>
    );
  return (
    <div role="row" className={"ds-row ds-sgrid" + (has ? " has" : "")}>
      <span className="ds-no">{no}</span>
      <span className="ds-name">
        <span><b>{l.product.name}</b>{l.product.sku ? <span className="ds-sku"> {l.product.sku}</span> : null}</span>
        {bits.length ? <span className={"ds-meta" + (sh > 0 ? " warn" : "")}>{bits.join(" · ")}</span> : null}
      </span>
      <span className="ds-qty">{qty}{unit}</span>
      <span className="ds-price r">{priceEl}</span>
      <b className="ds-amt r">{has ? n3(lineNet(l)) : "—"}</b>
    </div>
  );
});

type Props = {
  lines: FLine[]; meta: Map<number, SheetMeta>; nho: boolean; loading: boolean;
  filter: string; onFilter: (v: string) => void; onlyEntered: boolean; onOnlyEntered: (v: boolean) => void;
  onQty: (key: string, qty: number) => void; onUnit: (key: string, unit: string) => void;
  /** sales.price_edit / prices.view_cost; onPrice: handler ổn định theo khoá dòng (0 = theo bảng giá sỉ). */
  canEditPrice?: boolean; canCost?: boolean; onPrice: (key: string, unitPrice: number) => void;
};

/**
 * "Nhập theo bảng": mọi mặt hàng khách hay đặt + hàng trong bảng giá của khách, giá điền sẵn — chỉ gõ số lượng, Enter xuống dòng.
 * Dòng số lượng 0 tự bỏ khi lưu. Lọc tên tại chỗ (không gọi máy chủ), "Chỉ hiện dòng đã nhập" để rà lại trước khi lưu.
 */
export default function SheetGrid({ lines, meta, nho, loading, filter, onFilter, onlyEntered, onOnlyEntered, onQty, onUnit, canEditPrice = false, canCost = false, onPrice }: Props) {
  const entered = useMemo(() => lines.filter((l) => l.qty > 0).length, [lines]);
  const shown = useMemo(() => {
    const f = fold(filter.trim());
    return lines.filter((l) => (!onlyEntered || l.qty > 0) && (!f || fold(`${l.product.name} ${l.product.sku ?? ""}`).includes(f)));
  }, [lines, filter, onlyEntered]);
  const tools = (
    <div className="ds-sheet-tools">
      <span className="ds-sheet-filter"><TextInput label="Lọc hàng trong bảng" isLabelHidden startIcon="search" size="sm" value={filter} onChange={onFilter} placeholder="Lọc tên / mã trong bảng…" hasClear width="100%" /></span>
      <Switch label="Chỉ hiện dòng đã nhập" size="sm" value={onlyEntered} onChange={onOnlyEntered} />
      <span className="ds-sheet-count" aria-live="polite">Đã nhập <b>{entered}</b>/{lines.length} dòng</span>
    </div>
  );
  const empty = loading && !lines.length
    ? <SkeletonRows rows={6} cols={4} height={36} label="Đang tải bảng hàng của khách" />
    : !lines.length
      ? <p className="ds-empty">Khách chưa có hàng hay đặt và chưa có bảng giá riêng. Gõ tên hàng ở ô tìm phía trên (F2) để thêm vào bảng.</p>
      : !shown.length
        ? <p className="ds-empty">{onlyEntered && !entered ? "Chưa nhập số lượng dòng nào." : "Không có dòng khớp bộ lọc."}</p>
        : null;
  return (
    <div className="ds-sheet">
      {tools}
      {empty ?? (nho ? (
        <ul className="ds-scards" aria-label="Bảng hàng của khách">
          {shown.map((l, i) => { const m = meta.get(l.product.id); return <SheetRow key={l.key} line={l} no={i + 1} nho rank={m?.rank ?? null} lastPrice={m?.lastPrice ?? null} lastDate={m?.lastDate ?? null} onQty={onQty} onUnit={onUnit} canEditPrice={canEditPrice} canCost={canCost} onPrice={onPrice} />; })}
        </ul>
      ) : (
        <div className="ds-lines" role="table" aria-label="Bảng hàng của khách">
          <div className="ds-th ds-sgrid" role="row"><span>#</span><span>Hàng hoá</span><span className="c">Số lượng · ĐVT</span><span className="r">Đơn giá</span><span className="r">Thành tiền</span></div>
          <div className="ds-rows">
            {shown.map((l, i) => { const m = meta.get(l.product.id); return <SheetRow key={l.key} line={l} no={i + 1} nho={false} rank={m?.rank ?? null} lastPrice={m?.lastPrice ?? null} lastDate={m?.lastDate ?? null} onQty={onQty} onUnit={onUnit} canEditPrice={canEditPrice} canCost={canCost} onPrice={onPrice} />; })}
          </div>
        </div>
      ))}
    </div>
  );
}
