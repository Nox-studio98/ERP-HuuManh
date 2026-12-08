import { memo, useMemo } from "react";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { fmtDay, unitLabel, num } from "../../../format";
import { q3 } from "../../b2b/kit";
import { enterXuong, n3 } from "./LinesGrid";
import { lineNet, shortMilli, type FLine } from "./model";
import PriceCell from "./PriceCell";
import { allowNegativeNow } from "../../../store";
import { SkeletonRows } from "../../../components/skeleton";
import { GroupFilter, OnlyEnteredToggle, foldOf, groupsOf, useProgressive } from "../../../components/sheet-tools";

/** Thông tin phụ của dòng bảng (từ GET /b2b/customers/:id/order-sheet). */
export type SheetMeta = { rank: number | null; orders: number; lastPrice: number | null; lastDate: string | null; lastUnit: string | null; groupId: number | null; groupName: string | null };

export { fold } from "../../../components/sheet-tools";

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
  if (sh > 0) bits.push(`thiếu ${q3(sh / 1000)} — ${allowNegativeNow() ? "giao vẫn được, sẽ ghi tồn âm" : "chờ hàng về"}`);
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
  /** Lọc nhóm hàng ("" = tất cả, "0" = chưa phân nhóm) — lọc tại chỗ. */
  group: string; onGroup: (v: string) => void;
  /** Khoá dòng cần vẽ ra (đưa con trỏ tới dòng nằm ngoài phần đang hiển thị dần). */
  reveal?: string | null;
  onQty: (key: string, qty: number) => void; onUnit: (key: string, unit: string) => void;
  /** sales.price_edit / prices.view_cost; onPrice: handler ổn định theo khoá dòng (0 = theo bảng giá sỉ). */
  canEditPrice?: boolean; canCost?: boolean; onPrice: (key: string, unitPrice: number) => void;
};

/**
 * "Nhập theo bảng": toàn bộ hàng đang bán (hàng khách hay đặt lên đầu, rồi theo nhóm, tên), giá điền sẵn theo khách — chỉ gõ số lượng, Enter xuống dòng.
 * Dòng số lượng 0 tự bỏ khi lưu. Lọc tên + nhóm tại chỗ (không gọi máy chủ), nút "Chỉ hiện hàng đã nhập (n)" để rà lại trước khi lưu.
 * Bảng dài (1000–3000 dòng): dòng memo + handler ổn định, vẽ dần 100 dòng một (lọc vẫn chạy trên toàn bộ).
 */
export default function SheetGrid({ lines, meta, nho, loading, filter, onFilter, onlyEntered, onOnlyEntered, group, onGroup, reveal, onQty, onUnit, canEditPrice = false, canCost = false, onPrice }: Props) {
  const entered = useMemo(() => lines.reduce((n, l) => n + (l.qty > 0 ? 1 : 0), 0), [lines]);
  const groups = useMemo(() => groupsOf(lines, (l) => meta.get(l.product.id) ?? { groupId: null, groupName: null }), [lines.length, meta]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const f = foldOf(filter.trim());
    const g = group === "" ? null : Number(group);
    return lines.filter((l) => (!onlyEntered || l.qty > 0) && (g == null || (meta.get(l.product.id)?.groupId ?? 0) === g) && (!f || foldOf(`${l.product.name} ${l.product.sku ?? ""}`).includes(f)));
  }, [lines, filter, onlyEntered, group, meta]);
  const at = reveal ? shown.findIndex((l) => l.key === reveal) : -1;
  const { count, more } = useProgressive(shown.length, `${filter}|${onlyEntered}|${group}|${lines.length === 0}`, at + 20);
  const tools = (
    <div className="ds-sheet-tools">
      <span className="ds-sheet-filter"><TextInput label="Lọc hàng trong bảng" isLabelHidden startIcon="search" size="sm" value={filter} onChange={onFilter} placeholder="Lọc tên / mã trong bảng…" hasClear width="100%" /></span>
      <GroupFilter groups={groups} value={group} onChange={onGroup} width={nho ? "100%" : 190} />
      <OnlyEnteredToggle count={entered} isPressed={onlyEntered} onChange={onOnlyEntered} />
      <span className="ds-sheet-count" aria-live="polite">Đã nhập <b>{entered}</b>/{lines.length} dòng</span>
    </div>
  );
  const empty = loading && !lines.length
    ? <SkeletonRows rows={8} cols={4} height={36} label="Đang tải bảng hàng" />
    : !lines.length
      ? <p className="ds-empty">Chưa có hàng đang bán. Gõ tên hàng ở ô tìm phía trên (F2) để thêm vào đơn.</p>
      : !shown.length
        ? <p className="ds-empty">{onlyEntered && !entered ? "Chưa nhập số lượng cho hàng nào. Bấm “Chỉ hiện hàng đã nhập” lần nữa để hiện lại toàn bộ bảng." : "Không có dòng khớp bộ lọc."}</p>
        : null;
  const vis = shown.length > count ? shown.slice(0, count) : shown;
  return (
    <div className="ds-sheet">
      {tools}
      {empty ?? (nho ? (
        <ul className="ds-scards" aria-label="Bảng hàng">
          {vis.map((l, i) => { const m = meta.get(l.product.id); return <SheetRow key={l.key} line={l} no={i + 1} nho rank={m?.rank ?? null} lastPrice={m?.lastPrice ?? null} lastDate={m?.lastDate ?? null} onQty={onQty} onUnit={onUnit} canEditPrice={canEditPrice} canCost={canCost} onPrice={onPrice} />; })}
          {more("li")}
        </ul>
      ) : (
        <div className="ds-lines" role="table" aria-label="Bảng hàng">
          <div className="ds-th ds-sgrid" role="row"><span>#</span><span>Hàng hoá</span><span className="c">Số lượng · ĐVT</span><span className="r">Đơn giá</span><span className="r">Thành tiền</span></div>
          <div className="ds-rows">
            {vis.map((l, i) => { const m = meta.get(l.product.id); return <SheetRow key={l.key} line={l} no={i + 1} nho={false} rank={m?.rank ?? null} lastPrice={m?.lastPrice ?? null} lastDate={m?.lastDate ?? null} onQty={onQty} onUnit={onUnit} canEditPrice={canEditPrice} canCost={canCost} onPrice={onPrice} />; })}
            {more("div")}
          </div>
        </div>
      ))}
    </div>
  );
}
