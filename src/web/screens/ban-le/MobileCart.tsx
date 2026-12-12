// P2: giỏ hàng trên điện thoại theo bản thiết kế KiotViet (docs/wip/thiet-ke-kiotviet/Mobile.dc.html): thẻ khách + bảng giá,
// giỏ dạng thẻ (−/ô khối lượng/+, "kg × giá"), dải khuyến mãi, chân cố định (Tổng tiền hàng, Giảm giá · KM, Khách cần trả,
// Giao hàng + THANH TOÁN). Chỉ khác phần hiển thị so với giỏ máy tính: dữ liệu, tính tiền và hành động (sửa dòng, gắn khách,
// thu khác, thanh toán, giao hàng) đều do màn Pos truyền xuống — không nhân đôi nghiệp vụ. Kiểu dáng: lớp `pm-*` trong pos-desk.css.
import { siVatLabel } from "./pos-vat";
import { vatRateText } from "../../../worker/lib/customer-vat";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Scale } from "lucide-react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { QtyStepper } from "../../components/ui";
import { MoneyBox } from "../../components/money-box";
import { money, unitLabel, NUM_LOCALE } from "../../format";
import { MoneyField } from "./kit";
import { numVi } from "./mobile-kit";
import { PromoPickDialog, hintText, type PromoEligible, type PromoHint } from "./PromoPanel";
import { PriceHintLine, hintItems, vnd0, type PriceHint } from "./price-edit";
import { allowNegativeNow } from "../../store";
import { VAT_OPTIONS, vatLabel } from "../b2b/OrderLines";
import { SiSwitch, type SiApi, type SiSwitchApi } from "./SiPanel";
import { MobileSiSheet } from "./MobileSiSheet";

export type MCartLine = { key: string; product: any; unit: string; qty: number; discount: number; note?: string; tareId?: number; discountReason?: string; priceOverride?: number };
/** Sửa giá tay (sales.price_edit) + dòng gợi ý giá. onSet nhận giá theo đơn vị đang chọn (null = về giá bảng giá). */
type PriceCtl = { canEdit: boolean; hints: Record<string, PriceHint>; onSet: (key: string, perUnit: number | null) => void; factor: (l: MCartLine) => number };
type Tare = { enabled: boolean; items: { id: number; name: string; tareMilli: number }[] };

export type MobileCartProps = {
  lines: MCartLine[];
  /** đơn giá theo đơn vị của dòng */ unitPrice: (l: MCartLine) => number;
  /** tiền hàng của dòng sau khi trừ bì, trước giảm giá */ gross: (l: MCartLine) => number;
  overStock: (l: MCartLine) => boolean;
  /** dòng vừa thêm (hàng cân): tô xanh nhạt như bản thiết kế */ activeKey?: string | null;
  tare?: Tare | null;
  customer: { id: number; name: string; phone?: string | null } | null;
  onPickCustomer: () => void; onClearCustomer: () => void;
  sellers: { id: number; name: string }[] | null; sellerValue: string; onSeller: (id: number) => void;
  /** Bảng giá áp dụng được (chọn tay); null = chỉ ghi tên bảng giá đang áp */ priceLists?: { items: { id: number; name: string }[]; current: { id: number; name: string } | null; value: number | null } | null; onPriceList?: (id: number | null) => void;
  priceListName?: string | null;
  discount: number; onDiscount: (n: number) => void;
  charges: { key: string; name: string; amount: number }[]; onAddCharge: () => void; onRemoveCharge: (key: string) => void;
  promo?: { eligible?: PromoEligible[]; hints?: PromoHint[]; pickedId: number | null; onPick: (id: number | null) => void };
  subtotal: number; promoRows: { description: string; amount: number }[]; total: number;
  /** Thu tiền ngay: thuế GTGT cộng thêm (khoá theo loại khách thì có nhãn mức, 12/12/2026) */ vat?: { total: number; label: string } | null;
  patchLine: (key: string, p: Partial<MCartLine>) => void; removeLine: (key: string) => void; onWeigh: (key: string) => void;
  price?: PriceCtl;
  onBack: () => void; onClear: () => void; onPay: () => void; onDelivery: () => void;
  /** Công tắc "Thu tiền ngay | Đơn sỉ (giao sau)" (có khi có quyền b2b.write) và, khi đang ở Đơn sỉ, `api` = trạng thái + hook useSiOrder của giỏ.
   *  Ở Đơn sỉ: giá theo khách, mỗi dòng có thuế, nút chính thành "Lưu đơn sỉ" mở bottom sheet "Đơn sỉ" thay cho màn thanh toán. */
  si?: { sw?: SiSwitchApi; api?: SiApi; note: string; onNote: (v: string) => void };
  /** CHỖ cho dải chi nhánh (BranchStrip, nhiều chi nhánh trong một tab) — hiện trên đầu danh sách dòng khi ở Đơn sỉ */ branchStrip?: ReactNode;
};

/** Số tiền trong thẻ giỏ và chân: dạng "653,800" như bản thiết kế (không kèm ₫). */
const vnd = (n: number) => (Math.round(n) || 0).toLocaleString(NUM_LOCALE);

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const IcUser = () => <Svg><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Svg>;
const IcGift = () => <Svg size={16}><path d="M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></Svg>;

/** Dải khuyến mãi trong thẻ giỏ: KM đang áp, tối đa 2 gợi ý "mua thêm…", nút chọn KM khi có ≥ 2 KM đủ điều kiện. */
function MPromoStrip({ promo, applied }: { promo?: MobileCartProps["promo"]; applied: { description: string; amount: number }[] }) {
  const [pick, setPick] = useState(false);
  const eligible = promo?.eligible ?? [], hs = (promo?.hints ?? []).slice(0, 2);
  const canPick = !!promo && (eligible.length > 1 || promo.pickedId != null);
  if (!applied.length && !hs.length && !canPick) return null;
  return (
    <div className="pm-promo" data-testid="pos-promo-panel">
      {applied.map((d, i) => <div key={i} className="pm-promo-row" data-testid="pos-cart-promo"><IcGift /><span>{d.description} (−{money(d.amount)})</span></div>)}
      {hs.map((h) => <div key={h.promotionId} className="pm-promo-row" data-testid="pos-promo-hint"><IcGift /><span>{hintText(h)}</span></div>)}
      {canPick && (
        <div className="pm-promo-row"><span className="pm-grow">{promo!.pickedId != null ? "Đang chọn khuyến mãi tay" : `${eligible.length} khuyến mãi đủ điều kiện`}</span>
          <button type="button" className="pm-link" data-testid="pos-promo-pick" onClick={() => setPick(true)}>{promo!.pickedId != null ? "Đổi" : "Chọn khuyến mãi"}</button></div>
      )}
      {pick && <PromoPickDialog eligible={eligible} pickedId={promo!.pickedId} onPick={promo!.onPick} onClose={() => setPick(false)} />}
    </div>
  );
}

export function MobileCart(p: MobileCartProps) {
  const [editKey, setEditKey] = useState<string | null>(null);
  const [siOpen, setSiOpen] = useState(false);
  const cur = p.lines.find((l) => l.key === editKey) ?? null;
  const count = p.lines.length;
  const sa = p.si?.api ?? null; // có = đang ở Đơn sỉ
  useEffect(() => { if (editKey && !cur) setEditKey(null); }, [editKey, cur]);
  useEffect(() => { if (!sa || !count) setSiOpen(false); }, [!!sa, count]); // eslint-disable-line
  const vatOf = (key: string) => sa?.order.lines.find((x) => x.key === key)?.vatRateBp ?? 0;
  const lineTotal = (l: MCartLine) => (sa?.order.rowNet.get(l.key) ?? Math.round(p.gross(l)) - l.discount);
  const promoSum = p.promoRows.reduce((s, d) => s + d.amount, 0);
  const off = p.discount + promoSum;
  const chargeSum = p.charges.reduce((s, c) => s + c.amount, 0);
  const plName = p.priceLists?.items.find((x) => x.id === p.priceLists?.value)?.name ?? p.priceLists?.current?.name ?? p.priceListName ?? "Bảng giá chung";
  return (
    <div className="pm-cart" data-testid="m-cart">
      {p.si?.sw ? <div className="pm-card pm-siswitch"><SiSwitch sw={p.si.sw} /></div> : null}
      <div className="pm-card pm-cust" data-testid="pos-customer">
        <button type="button" className={"pm-custbtn" + (p.customer ? " has" : "")} onClick={p.onPickCustomer} aria-label={p.customer ? `Đổi khách ${p.customer.name}` : "Gắn khách hàng"}>
          <IcUser />
          <span className="pm-custtext"><b>{p.customer ? p.customer.name : "Khách lẻ"}</b><small>{p.customer ? (p.customer.phone ?? "Đã gắn khách") : "Chạm để gắn khách"}</small></span>
        </button>
        {p.customer ? <button type="button" className="pm-x" aria-label="Bỏ khách" onClick={p.onClearCustomer}>×</button> : null}
        {sa ? <span className="pm-pl-t" data-testid="m-si-pricelist">{sa.order.priceListName ?? "Giá theo khách"}</span> : p.priceLists ? (
          <label className="pm-pl"><span className="pm-sr">Bảng giá</span>
            <select data-testid="pos-pricelist" aria-label="Bảng giá" value={String(p.priceLists.value ?? "")} onChange={(e) => p.onPriceList?.(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{`Tự động${p.priceLists.current ? ` (${p.priceLists.current.name})` : ""}`}</option>
              {p.priceLists.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        ) : <span className="pm-pl-t">{plName}</span>}
      </div>

      <div className="pm-card pm-linescard">
        {sa && p.branchStrip ? <div className="pm-sibranch" data-testid="m-branch-strip">{p.branchStrip}</div> : null}
        {!count ? (
          <div className="pm-empty"><b>Giỏ hàng trống</b><span>Gõ tên hàng ở ô tìm hoặc quét mã để thêm.</span></div>
        ) : (
          <div className="pm-lines" data-testid="m-cart-lines">
            {p.lines.map((l) => {
              const up = p.unitPrice(l), byWeight = !!l.product.sellByWeight || !!sa; // Đơn sỉ: cho số lẻ
              const sub = [sa ? `thuế ${vatLabel(vatOf(l.key))}` : "", l.discount ? `giảm ${money(l.discount)}` : "", l.note?.trim() ?? ""].filter(Boolean).join(" · ");
              return (
                <div key={l.key} className={"pm-line" + (l.key === p.activeKey ? " on" : "")}>
                  <div className="pm-line-top">
                    <button type="button" className="pm-name" aria-label={`Sửa ${l.product.name}`} onClick={() => setEditKey(l.key)}>
                      <b>{l.product.name}</b>{p.overStock(l) ? <span className="pm-warn">{allowNegativeNow() ? "Vượt tồn · ghi âm" : "Vượt tồn"}</span> : null}
                    </button>
                    <b className="num">{vnd(lineTotal(l))}</b>
                  </div>
                  <div className="pm-line-ctl">
                    <QtyStepper label={`Số lượng ${l.product.name}`} qtyKey={l.key} value={l.qty} min={byWeight ? 0.001 : 1} step={byWeight ? 0.1 : 1} decimal={byWeight}
                      onChange={(n) => p.patchLine(l.key, { qty: byWeight ? Math.round(n * 1000) / 1000 : Math.max(1, Math.round(n)) })} />
                    <span className="pm-up">{unitLabel(l.unit)} × {vnd(up)}{l.priceOverride != null ? <em className="pm-edited"> · sửa tay</em> : null}</span>
                  </div>
                  {sub ? <div className="pm-line-sub">{sub}</div> : null}
                </div>
              );
            })}
          </div>
        )}
        {sa ? null : <MPromoStrip promo={count ? p.promo : undefined} applied={p.promoRows} />}
        <div className="pm-tools">
          <button type="button" className="pm-link" onClick={p.onBack}>+ Thêm hàng</button>
          {count > 0 ? <button type="button" className="pm-link muted" onClick={p.onClear}>Xoá giỏ</button> : null}
        </div>
      </div>

      {count > 0 && !sa ? (
        <div className="pm-card pm-more">
          {p.sellers && p.sellers.length > 0 ? (
            <label className="pm-field"><span>Người bán</span>
              <select data-testid="pos-seller" value={p.sellerValue} onChange={(e) => e.target.value && p.onSeller(Number(e.target.value))}>
                {p.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          ) : null}
          <MoneyField label="Giảm giá cả đơn (₫)" value={p.discount} onChange={p.onDiscount} width="100%" />
          <div data-testid="pos-charges" className="pm-charges">
            {p.charges.map((c) => (
              <div key={c.key} className="pm-sumline" data-testid="pos-charge-row">
                <span>{c.name} <button type="button" className="pm-x" aria-label={`Bỏ ${c.name}`} onClick={() => p.onRemoveCharge(c.key)}>×</button></span>
                <span className="num">+{money(c.amount)}</span>
              </div>
            ))}
            <button type="button" className="pm-link" data-testid="pos-add-charge" onClick={p.onAddCharge}>+ Thu khác (phí đóng gói…)</button>
          </div>
        </div>
      ) : null}

      <div className="pm-foot" data-testid="m-cart-totals">
        {sa ? (
          <>
            <div className="pm-sumline"><span>Tiền hàng ({count}, trước thuế)</span><span className="num">{vnd(sa.order.totals.goods)}</span></div>
            <div className="pm-sumline"><span>{siVatLabel(sa.order.lines)}</span><span className="num">{vnd(sa.order.totals.vat)}</span></div>
            <div className="pm-sumline big"><b>Tổng cộng</b><b className="pm-grand num" data-testid="m-cart-total">{vnd(sa.order.totals.total)}</b></div>
            <div className="pm-actions">
              <button type="button" className="pm-btn solid" data-testid="m-si-open" disabled={count <= 0} onClick={() => setSiOpen(true)}>Lưu đơn sỉ</button>
            </div>
          </>
        ) : (
          <>
            <div className="pm-sumline"><span>Tổng tiền hàng ({count})</span><span className="num">{vnd(p.subtotal)}</span></div>
            {off > 0 ? <div className="pm-sumline"><span>Giảm giá · KM</span><span className="num">−{vnd(off)}</span></div> : null}
            {p.vat && (p.vat.total > 0 || p.vat.label !== "Thuế GTGT") ? <div className="pm-sumline" data-testid="m-cart-vat"><span>{p.vat.label}</span><span className="num">+{vnd(p.vat.total)}</span></div> : null}
            {chargeSum > 0 ? <div className="pm-sumline"><span>Thu khác</span><span className="num">+{vnd(chargeSum)}</span></div> : null}
            <div className="pm-sumline big"><b>Khách cần trả</b><b className="pm-grand num" data-testid="m-cart-total">{vnd(p.total)}</b></div>
            <div className="pm-actions">
              <span data-testid="pos-delivery-wrap" className="pm-act-ghost"><button type="button" className="pm-btn ghost" data-testid="pos-delivery" disabled={count <= 0} onClick={p.onDelivery}>Giao hàng</button></span>
              <button type="button" className="pm-btn solid" disabled={p.total <= 0} onClick={p.onPay}>Thanh toán</button>
            </div>
          </>
        )}
      </div>

      {siOpen && sa && p.si ? <MobileSiSheet a={sa} customer={p.customer} discount={p.discount} onDiscount={p.onDiscount} note={p.si.note} onNote={p.si.onNote} lineCount={count} onPickCustomer={() => { setSiOpen(false); p.onPickCustomer(); }} onClose={() => setSiOpen(false)} /> : null}

      <BottomSheet isOpen={!!cur} onOpenChange={(v) => { if (!v) setEditKey(null); }} label="Sửa dòng hàng" height="hug">
        {cur ? <LineEditor key={cur.key} l={cur} up={p.unitPrice(cur)} gross={Math.round(p.gross(cur))} tare={p.tare} patch={(x) => p.patchLine(cur.key, x)} price={p.price}
          vatLocked={sa && sa.order.lines.find((x) => x.key === cur.key)?.vatLocked ? vatOf(cur.key) : undefined}
          vat={sa && !sa.order.lines.find((x) => x.key === cur.key)?.vatLocked ? { bp: vatOf(cur.key), onChange: (bp) => sa.setVat(cur.key, bp) } : undefined}
          onRemove={() => { p.removeLine(cur.key); setEditKey(null); }} onWeigh={() => { const k = cur.key; setEditKey(null); p.onWeigh(k); }} onClose={() => setEditKey(null)} /> : null}
      </BottomSheet>
    </div>
  );
}

/** Nội dung BottomSheet sửa một dòng: số lượng, đơn vị, giảm giá (₫ hoặc %) + lý do, ghi chú, bì. Mọi thay đổi áp vào giỏ ngay. */
function LineEditor({ l, up, gross, tare, patch, price, vatLocked, vat, onRemove, onWeigh, onClose }: { l: MCartLine; up: number; gross: number; tare?: Tare | null; patch: (p: Partial<MCartLine>) => void; price?: PriceCtl; /** Đơn sỉ: thuế GTGT của dòng — khoá theo loại khách (12/12/2026), chỉ hiển thị */ vatLocked?: number; vat?: { bp: number; onChange: (bp: number) => void }; onRemove: () => void; onWeigh: () => void; onClose: () => void }) {
  const byWeight = !!l.product.sellByWeight, dec = byWeight || vatLocked != null || !!vat; // thuế chỉ có khi Đơn sỉ → cho số lẻ
  const opts: string[] = [l.product.baseUnit, ...(l.product.units ?? []).map((u: any) => u.unit).filter((u: string) => u !== l.product.baseUnit)];
  const [mode, setMode] = useState<"vnd" | "pct">(l.discount > 0 ? "vnd" : "pct");
  const [val, setVal] = useState(l.discount);
  const amount = mode === "pct" ? Math.floor((gross * Math.min(100, Math.max(0, val))) / 100) : Math.min(gross, Math.max(0, val));
  const setDisc = (m: "vnd" | "pct", v: number, why = l.discountReason) => {
    const a = m === "pct" ? Math.floor((gross * Math.min(100, Math.max(0, v))) / 100) : Math.min(gross, Math.max(0, v));
    patch({ discount: a, discountReason: a > 0 ? why : undefined });
  };
  return (
    <VStack gap={3} data-testid="m-line-editor">
      <VStack gap={0}>
        <Heading level={3}>{l.product.name}</Heading>
        <Text type="supporting" color="secondary">{money(up)}/{unitLabel(l.unit)}</Text>
      </VStack>
      {price ? <PriceRow l={l} up={up} price={price} /> : null}
      <Grid columns={2} gap={3}>
        <NumberInput label={`Số lượng (${unitLabel(l.unit)})`} value={l.qty} min={dec ? 0.001 : 1} step={dec ? 0.1 : 1} isIntegerOnly={!dec} formatValue={numVi} onChange={(n) => patch({ qty: dec ? Math.round(n * 1000) / 1000 : Math.round(n) })} />
        {opts.length > 1
          ? <Selector label="Đơn vị" value={l.unit} onChange={(v) => v && patch({ unit: v })} options={opts.map((u) => ({ value: u, label: unitLabel(u) }))} />
          : price?.canEdit ? null : <TextInput label="Đơn giá" value={`${money(up)}/${unitLabel(l.unit)}`} onChange={() => {}} isReadOnly />}
      </Grid>
      <HStack gap={2} vAlign="end">
        {mode === "pct"
          ? <NumberInput label="Giảm giá (%)" min={0} max={100} isIntegerOnly value={val} units="%"
              onChange={(n) => { const v = n || 0; setVal(v); setDisc(mode, v); }} width={160} />
          : <MoneyBox label="Giảm giá (₫)" min={0} max={gross} value={val}
              onChange={(v) => { setVal(v); setDisc(mode, v); }} width={160} />}
        <SegmentedControl label="Kiểu giảm" value={mode} onChange={(v) => { const m = v as "vnd" | "pct"; setMode(m); setVal(0); setDisc(m, 0); }}>
          <SegmentedControlItem value="vnd" label="₫" />
          <SegmentedControlItem value="pct" label="%" />
        </SegmentedControl>
      </HStack>
      {l.discount > 0 ? (
        <VStack gap={2}>
          <HStack hAlign="between"><Text color="secondary">Quy ra</Text><Text weight="semibold" hasTabularNumbers>−{money(amount)}</Text></HStack>
          <TextInput label="Lý do giảm giá" value={l.discountReason ?? ""} onChange={(v) => patch({ discountReason: v || undefined })} placeholder="Khách quen, hàng dập…" />
        </VStack>
      ) : null}
      {vat ? (
        <div data-testid="m-line-vat">
          <Selector label="Thuế GTGT" value={String(vat.bp)} onChange={(v) => v != null && vat.onChange(Number(v))} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} />
        </div>
      ) : null}
      {vatLocked != null ? (
        <Text type="supporting" color="secondary" data-testid="m-line-vat">Thuế GTGT {vatRateText(vatLocked)} — theo loại khách (đổi ở hồ sơ khách)</Text>
      ) : null}
      <TextInput label="Ghi chú dòng" value={l.note ?? ""} onChange={(v) => patch({ note: v.slice(0, 200) })} placeholder="vd chọn quả chín" />
      {tare?.enabled && byWeight ? (
        <Selector label="Trừ bì" value={l.tareId ? String(l.tareId) : ""} onChange={(v) => patch({ tareId: v ? Number(v) : undefined })}
          options={[{ value: "", label: "Không trừ bì" }, ...tare.items.map((t) => ({ value: String(t.id), label: `${t.name} (−${t.tareMilli} g)` }))]} />
      ) : null}
      {byWeight ? <Button label="Cân ký (bàn phím số, trừ bì)" icon={<Icon icon={Scale} />} data-testid="pos-weigh" width="100%" onClick={onWeigh} /> : null}
      <HStack gap={2}>
        <Button label="Xoá dòng" variant="destructive" width="100%" onClick={onRemove} />
        <Button label="Xong" variant="primary" width="100%" onClick={onClose} />
      </HStack>
    </VStack>
  );
}

/** Đơn giá trong thẻ sửa dòng: ô sửa giá (người có sales.price_edit) + dòng gợi ý "Bảng giá · Lần trước · Gợi ý từ giá nhập". */
function PriceRow({ l, up, price }: { l: MCartLine; up: number; price: PriceCtl }) {
  // Gõ giá giữ ở ô nháp, chốt khi rời ô (ô trống = về bảng giá) để không đổi giá giữa chừng khi đang gõ.
  const [draft, setDraft] = useState(up);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(up); }, [up]);
  const items = hintItems((l.product.listPrice as number | undefined) ?? up, price.hints[String(l.product.id)], price.factor(l));
  const edited = l.priceOverride != null;
  return (
    <VStack gap={1} data-testid="m-price-row">
      {price.canEdit
        ? <MoneyBox label={`Đơn giá (₫/${unitLabel(l.unit)})`} value={draft} max={10_000_000_000}
            description={edited ? "Đã sửa tay — chọn “Bảng giá” để về giá cũ" : undefined}
            status={edited ? { type: "warning" } : undefined} onChange={setDraft}
            onFocus={() => { focused.current = true; }}
            onBlur={() => { focused.current = false; if (draft !== up) price.onSet(l.key, draft > 0 ? Math.round(draft) : null); }} />
        : null}
      <PriceHintLine items={items} current={up} canEdit={price.canEdit} onUse={(n) => price.onSet(l.key, n)} className="pm-hint" testId="pos-price-hint" />
    </VStack>
  );
}

/** Điện thoại: vừa chạm hàng cân ở màn chọn hàng → mở sẵn bảng gõ khối lượng của dòng vừa vào giỏ (không thêm bước). */
export function QuickWeightSheet({ l, up, onQty, onRemove, onClose }: { l: MCartLine; up: number; onQty: (n: number) => void; onRemove: () => void; onClose: () => void }) {
  return (
    <BottomSheet isOpen onOpenChange={(v) => { if (!v) onClose(); }} label={`Khối lượng ${l.product.name}`} height="hug">
      <VStack gap={3} data-testid="m-weight-quick">
        <VStack gap={0}>
          <Heading level={3}>{l.product.name}</Heading>
          <Text type="supporting" color="secondary">{up > 0 ? `${money(up)}/${unitLabel(l.unit)}` : "Chưa có giá"}</Text>
        </VStack>
        <NumberInput label={`Số lượng (${unitLabel(l.unit)})`} value={l.qty} min={0.001} step={0.1} hasAutoFocus formatValue={numVi} onChange={(n) => onQty(Math.round(n * 1000) / 1000)} onEnter={onClose} />
        <HStack hAlign="between"><Text color="secondary">Thành tiền</Text><Text weight="semibold" hasTabularNumbers>{money(Math.round(l.qty * up) - l.discount)}</Text></HStack>
        <HStack gap={2}>
          <Button label="Xoá dòng" variant="destructive" width="100%" onClick={onRemove} />
          <Button label="Xong" variant="primary" width="100%" onClick={onClose} />
        </HStack>
      </VStack>
    </BottomSheet>
  );
}
