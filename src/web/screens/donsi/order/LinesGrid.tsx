import { useState, type KeyboardEvent } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { fmtDay, unitLabel, num, NUM_LOCALE } from "../../../format";
import { gridPrice, VAT_OPTIONS } from "../../b2b/OrderLines";
import { q3 } from "../../b2b/kit";
import { focusNextField } from "../../../components/ui";
import { lineNet, shortMilli, type FLine } from "./model";
import PriceCell from "./PriceCell";
import { allowNegativeNow } from "../../../store";

export const n3 = (n: number) => new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 0 }).format(Math.round(n));

type Last = { unitPrice: number; date: string } | undefined;
type Props = {
  lines: FLine[]; last: Record<string, Last>; nho: boolean; onSet: (i: number, p: Partial<FLine>) => void; onRemove: (i: number) => void;
  /** sales.price_edit: sửa giá tay ở ô đơn giá; prices.view_cost: hiện giá nhập trong khung gợi ý. */
  canEditPrice?: boolean; canCost?: boolean;
};

/** Dòng thông tin dưới tên hàng: tồn, giá lần trước, cảnh báo thiếu tồn / cần xem. Trả về chuỗi + có cảnh báo không. */
function meta(l: FLine, last: Last) {
  const bits: string[] = [];
  let warn = false;
  if (l.product.kind === "service") bits.push("Dịch vụ · không lô");
  else if (l.product.availableMilli != null) {
    bits.push(`Tồn ${q3(l.product.availableMilli / 1000)} ${unitLabel(l.product.baseUnit)}`);
    const sh = shortMilli(l);
    if (sh > 0) { bits.push(`thiếu ${q3(sh / 1000)} ${unitLabel(l.product.baseUnit)} — ${allowNegativeNow() ? "vượt tồn, giao vẫn được (sẽ ghi tồn âm)" : "chờ hàng về"}`); warn = true; }
  }
  if (last) {
    const g = gridPrice(l);
    const lech = !!g && Math.abs(g - last.unitPrice) / last.unitPrice > 0.15;
    bits.push(`lần trước ${n3(last.unitPrice)} (${fmtDay(last.date).slice(0, 5)})${lech ? " · lệch >15%" : ""}`);
    if (lech) warn = true;
  }
  if (l.review) { bits.push("cần xem: tên hàng khớp gần đúng"); warn = true; }
  return { text: bits.join(" · "), warn };
}

const unitCtl = (l: FLine, onSet: Props["onSet"], i: number) =>
  (l.product.units?.length ?? 0) > 0
    ? <Selector label="Đơn vị" isLabelHidden size="sm" value={l.unit} onChange={(v) => onSet(i, { unit: v })} options={[l.product.baseUnit, ...(l.product.units ?? []).map((u) => u.unit)].map((u) => ({ value: u, label: unitLabel(u) }))} width={76} />
    : <Text type="supporting" size="sm">{unitLabel(l.unit)}</Text>;

/**
 * Enter ở ô số lượng → xuống ô số lượng dòng dưới; dòng cuối thì quay về ô tìm hàng để thêm tiếp.
 * Ô số lượng nằm trong phần tử có `data-ds-qty` (bảng máy tính và thẻ điện thoại đều dùng).
 */
export function enterXuong(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
  e.preventDefault();
  const o = [...document.querySelectorAll<HTMLInputElement>("[data-ds-qty] input")];
  focusNextField(e.currentTarget, o, () => document.querySelector<HTMLInputElement>("input[aria-label='Tìm hàng']")?.focus());
}

export default function LinesGrid({ lines, last, nho, onSet, onRemove, canEditPrice = false, canCost = false }: Props) {
  if (!lines.length) return <p className="ds-empty">Chưa có hàng. Gõ mã hoặc tên hàng ở ô tìm phía trên (F2), hoặc bấm “Khách hay đặt”.</p>;

  if (nho) return <LineCards lines={lines} last={last} onSet={onSet} onRemove={onRemove} canEditPrice={canEditPrice} canCost={canCost} />;

  return (
    <div className="ds-lines" role="table" aria-label="Các dòng hàng">
      <div className="ds-th ds-grid" role="row">
        <span>#</span><span /><span>Hàng hoá</span><span className="c">Số lượng · ĐVT</span><span className="r">Đơn giá</span><span className="r">CK %</span><span className="c">Thuế</span><span className="r">Thành tiền</span>
      </div>
      <div className="ds-rows">
        {lines.map((l, i) => {
          const m = meta(l, last[String(l.product.id)]);
          return (
            <div key={l.key} role="row" className={"ds-row" + (l.review ? " is-review" : "")}>
              <div className="ds-grid">
                <span className="ds-no">{i + 1}</span>
                <IconButton label="Xoá dòng" size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => onRemove(i)} />
                <span className="ds-name">
                  <span><b>{l.product.name}</b>{l.product.sku ? <span className="ds-sku"> {l.product.sku}</span> : null}</span>
                  {m.text ? <span className={"ds-meta" + (m.warn ? " warn" : "")}>{m.text}</span> : null}
                </span>
                <span className="ds-qty">
                  <span data-ds-qty data-ds-key={l.key}><NumberInput label="Số lượng" isLabelHidden size="sm" hasClear formatValue={num} value={l.qty || undefined} min={0} step={0.5} onChange={(v: number | null) => onSet(i, { qty: v || 0 })} onKeyDown={enterXuong} width={88} /></span>
                  {unitCtl(l, onSet, i)}
                </span>
                <span className="ds-price r"><PriceCell line={l} lastPrice={last[String(l.product.id)]?.unitPrice} canEdit={canEditPrice} canCost={canCost} onPrice={(n) => onSet(i, { unitPrice: n })} /></span>
                <span className="r"><NumberInput label="Chiết khấu %" isLabelHidden size="sm" hasClear formatValue={num} value={l.disc / 100 || undefined} min={0} max={100} step={0.5} onChange={(v: number | null) => onSet(i, { disc: Math.round((v || 0) * 100) })} placeholder="—" width={72} /></span>
                <span className="c"><Selector label="Thuế" isLabelHidden size="sm" value={String(l.vatRateBp)} onChange={(v) => onSet(i, { vatRateBp: Number(v) })} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} width={80} /></span>
                <b className="ds-amt r">{n3(lineNet(l))}</b>
              </div>
              <div className="ds-note">
                <TextInput label="Ghi chú dòng" isLabelHidden size="sm" value={l.note} onChange={(v) => onSet(i, { note: v })} placeholder="Ghi chú (chín vừa, chọn quả to…)" width="100%" />
                {l.review ? <Button label="Đã xem" size="sm" onClick={() => onSet(i, { review: false })} /> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Điện thoại (DonSiMobile.dc.html): mỗi dòng một thẻ — tên + thành tiền; ô số lượng + "kg × giá · VAT";
 * dòng phụ ghi chú / CK / tồn, cảnh báo thiếu tồn màu cam. Nút ⋯ mở phần sửa CK, thuế, ghi chú, xoá dòng.
 */
function LineCards({ lines, last, onSet, onRemove, canEditPrice = false, canCost = false }: Omit<Props, "nho">) {
  const [mo, setMo] = useState<Record<string, boolean>>({});
  return (
    <ul className="ds-cards" aria-label="Các dòng hàng">
      {lines.map((l, i) => {
        const m = meta(l, last[String(l.product.id)]);
        const open = !!mo[l.key];
        const multiUnit = (l.product.units?.length ?? 0) > 0;
        const vat = VAT_OPTIONS.find((o) => o.v === l.vatRateBp)?.label;
        const phu = [l.note ? `Ghi chú: ${l.note}` : "", l.disc ? `CK ${q3(l.disc / 100)}%` : ""].filter(Boolean).join(" · ");
        return (
          <li key={l.key} className={l.review ? "is-review" : undefined}>
            <header><b>{l.product.name}</b><b className="ds-amt">{n3(lineNet(l))}</b></header>
            <div className="ds-card-qty">
              <span data-ds-qty data-ds-key={l.key}><NumberInput label="Số lượng" isLabelHidden hasClear formatValue={num} value={l.qty || undefined} min={0} step={0.5} onChange={(v: number | null) => onSet(i, { qty: v || 0 })} onKeyDown={enterXuong} width={88} /></span>
              {multiUnit ? unitCtl(l, onSet, i) : null}
              <span className="calc x">{multiUnit ? "" : unitLabel(l.unit) + " "}×</span>
              <PriceCell nho line={l} lastPrice={last[String(l.product.id)]?.unitPrice} canEdit={canEditPrice} canCost={canCost} onPrice={(n) => onSet(i, { unitPrice: n })} />
              <span className="calc">{vat ? `VAT ${vat}` : ""}</span>
              <IconButton label={open ? `Đóng sửa dòng ${l.product.name}` : `Sửa dòng ${l.product.name}`} variant="ghost" icon={<MoreHorizontal size={18} />} onClick={() => setMo((x) => ({ ...x, [l.key]: !open }))} />
            </div>
            {phu ? <span className="ds-card-sub">{phu}</span> : null}
            {m.text ? <span className={"ds-card-sub" + (m.warn ? " warn" : "")}>{m.text}</span> : null}
            {open ? (
              <>
                <div className="ds-card-tools">
                  <NumberInput label="Chiết khấu %" size="sm" hasClear formatValue={num} value={l.disc / 100 || undefined} min={0} max={100} step={0.5} onChange={(v: number | null) => onSet(i, { disc: Math.round((v || 0) * 100) })} width={96} />
                  <Selector label="Thuế" size="sm" value={String(l.vatRateBp)} onChange={(v) => onSet(i, { vatRateBp: Number(v) })} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} width={96} />
                  <Button label="Xoá dòng" size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => onRemove(i)} />
                </div>
                <TextInput label="Ghi chú dòng" isLabelHidden size="sm" value={l.note} onChange={(v) => onSet(i, { note: v })} placeholder="Ghi chú (chín vừa, chọn quả to…)" width="100%" />
              </>
            ) : null}
            {l.review ? <Button label="Đã xem dòng này" size="sm" onClick={() => onSet(i, { review: false })} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
