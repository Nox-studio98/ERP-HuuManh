import { useRef, useState } from "react";
import { PinApprovalPanel } from "./ban-le/PinApproval";
import { ApiError, get, items, post } from "../api";
import { Banner, Button, DecInput, Input, MoneyInput, Select, TextArea, useAsync, useDebounced } from "../components/ui";
import { lineName } from "../components/Receipt";
import { toast } from "../components/toast";
import { METHODS, money, qtyText, unitLabel, uuid } from "../format";
import { useAuth, useCan } from "../store";
import { priceOf, type Product } from "./Pos";
import { SkeletonRows } from "../components/skeleton";

/**
 * G9: Sửa chi tiết hoá đơn POS đã lập. Không sửa chứng từ cũ: hệ thống lập phiếu trả toàn bộ đơn cũ (nhập lại đúng lô) + đơn bán mới đã sửa,
 * khoản khách đã trả chuyển sang đơn mới (không ra tiền); chênh lệch thu thêm / hoàn qua két ca đang mở hoặc điều chỉnh công nợ tự động.
 */
const REASON_VI: Record<string, string> = { other_shift: "đơn không thuộc ca đang mở", high_value: "giá trị lớn" };
const QUICK_REASONS = ["Sửa số lượng thực giao", "Cập nhật đơn giá", "Thêm / bớt mặt hàng", "Nhập nhầm thông tin"];
const foldText = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

// Dòng của đơn mới: dòng giữ từ đơn cũ (giữ giá cũ / chờ giá 0đ) hoặc dòng thêm (giá hiện hành / chờ giá 0đ).
// `price` & `basePrice` tính theo ĐÚNG ĐƠN VỊ BÁN của dòng (`unit`, vd ₫/trái hoặc ₫/kg) để khớp hoàn toàn với ô Số lượng (`unit`) và Thành tiền = giá × SL.
type Line = {
  key: string; origId?: number; productId: number; name: string; unit: string; baseUnit: string;
  origQty?: number; origQtyMilli?: number; origDiscount?: number; qty: number; basePrice: number; price: number; origGross?: number; factor: number; origVatBp: number;
};

export function CorrectionForm({ order, onCancel, onDone }: { order: any; onCancel: () => void; onDone: (r: any) => void }) {
  const can = useCan();
  const isOwner = useAuth().user?.role === "owner";
  const canEditPrice = can("sales.price_edit");
  const [lines, setLines] = useState<Line[]>(() => (order.lines ?? []).map((l: any) => {
    const factor = l.factor ?? 1000;
    const q = (l.qtyShown ?? l.qtyMilli) / 1000;
    const basePerUnit = l.unitPrice === 0 ? 0 : (l.priceShown ?? Math.round((l.unitPrice * factor) / 1000));
    const origDiscount = Math.max(0, Number(l.discount ?? 0));
    const origQtyMilli = Number(l.qtyMilli ?? 0);
    const origGross = Math.max(0, Number(l.lineTotal ?? 0) - Number(l.vatAmount ?? 0) + origDiscount);
    return {
      key: `o${l.id}`, origId: l.id, productId: l.productId, name: lineName(l), unit: l.unit, baseUnit: l.baseUnit ?? l.unit,
      origQty: q, origQtyMilli, origDiscount, qty: q, basePrice: basePerUnit, price: basePerUnit, origGross, factor, origVatBp: Number(l.vatRateBp ?? 0),
    };
  }));
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [search, setSearch] = useState(""), [lineFilter, setLineFilter] = useState("");
  const dq = useDebounced(search, 250);
  const prods = useAsync(() => (dq.trim() ? get("/products", { sort: "relevance", q: dq, limit: 6, active: 1 }).then((r) => items<Product>(r)) : Promise.resolve([] as Product[])), [dq]);
  const vatMode = useAsync(() => get("/pos-vat-mode", order.customer?.id ? { customerId: order.customer.id } : undefined, { silent: true }).catch(() => null), [order.customer?.id]);

  const canCredit = !!order.customer;
  const oldTotal = order.total as number;
  const oldCredit = Number(order.credit?.amount ?? 0);
  const oldCreditOs = Number(order.credit?.outstanding ?? 0);
  const oldPaid = Math.max(0, oldTotal - oldCredit);
  const einvBlocked = order.invoice?.einvoiceStatus === "issued" || order.invoice?.einvoiceStatus === "queued";
  const creditPaidAlready = oldCredit > 0 && oldCreditOs < oldCredit;
  const blockedMsg = einvBlocked
    ? "Hoá đơn đã phát hành HĐĐT — không sửa tự động được, hãy lập chứng từ điều chỉnh."
    : creditPaidAlready
      ? `Hoá đơn ghi nợ${order.credit?.invoiceCode ? ` (${order.credit.invoiceCode})` : ""} đã có phiếu thu công nợ — hãy dùng Trả hàng rồi lập đơn mới.`
      : null;

  const [method, setMethod] = useState(() => ((oldTotal === 0 || oldCredit > 0) && canCredit ? "credit" : "cash"));
  const [given, setGiven] = useState(0);
  const [approval, setApproval] = useState<{ id: number; reasons: string[] } | null>(null);
  const uid = useRef(uuid());

  const charges = (order.charges ?? []).reduce((s: number, c: any) => s + c.amount, 0);
  const lineGross = (l: Line) => (l.origId && l.qty === l.origQty && l.price === l.basePrice && l.origGross != null ? l.origGross : Math.round(l.price * l.qty));
  const lineDiscount = (l: Line) => {
    if (!l.origId || !(l.origDiscount && l.origDiscount > 0) || !(l.origQtyMilli && l.origQtyMilli > 0)) return 0;
    const qtyMilli = Math.round(l.qty * l.factor);
    return Math.min(Math.round((l.origDiscount * qtyMilli) / l.origQtyMilli), lineGross(l));
  };
  const lineTotal = (l: Line) => lineGross(l) - lineDiscount(l);
  const lineVatBp = (l: Line) => (vatMode.data?.byCustomer ? Number(vatMode.data.bp ?? 0) : l.origVatBp);
  const lineVat = (l: Line) => { const bp = lineVatBp(l); const net = lineTotal(l); return bp > 0 && net > 0 ? Math.round((net * bp) / 10000) : 0; };
  const goodsTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const vatTotal = lines.reduce((s, l) => s + lineVat(l), 0);
  const newTotal = goodsTotal + vatTotal + charges;
  const diff = newTotal - oldTotal;
  const dueAfterCarry = Math.max(0, newTotal - oldPaid);
  const refundDue = Math.max(0, oldPaid - newTotal);
  const effectiveMethod = refundDue > 0 && method === "credit" ? "cash" : method;
  const paid = effectiveMethod === "cash" ? Math.max(given, 0) : dueAfterCarry;
  const change = dueAfterCarry > 0 && effectiveMethod === "cash" ? Math.max(0, paid - dueAfterCarry) : 0;

  // Dòng chờ giá (basePrice === 0): được phép giữ 0đ để sửa SL / thêm bớt hàng, hoặc nhập giá mới nếu có quyền sales.price_edit.
  // Dòng đã có giá (basePrice > 0): chủ cửa hàng (owner) được sửa tăng/giảm; quản lý chỉ được giảm so với giá gốc.
  const linePriceValid = (l: Line) => (l.basePrice === 0 ? l.price === 0 || (l.price > 0 && canEditPrice) : l.price > 0 && (isOwner || l.price <= l.basePrice));
  const badLine = lines.find((l) => !(l.qty > 0) || !linePriceValid(l));
  const blocker = (() => {
    if (blockedMsg) return blockedMsg;
    if (lines.length === 0) return "Đơn mới cần có ít nhất 1 mặt hàng.";
    if (badLine) {
      if (!(badLine.qty > 0)) return `Dòng "${badLine.name}": số lượng phải lớn hơn 0 (hoặc bấm Bỏ).`;
      if (badLine.basePrice === 0 && badLine.price > 0 && !canEditPrice) return `Dòng "${badLine.name}": cần quyền Sửa giá bán để nhập đơn giá mới.`;
      if (badLine.basePrice > 0 && badLine.price <= 0) return `Dòng "${badLine.name}": đơn giá phải lớn hơn 0.`;
      if (badLine.basePrice > 0 && badLine.price > badLine.basePrice && !isOwner) return `Dòng "${badLine.name}": đơn giá không được cao hơn giá gốc (${money(badLine.basePrice)}).`;
    }
    if (reason.trim().length < 3) return "Chọn nhanh hoặc nhập lý do sửa hoá đơn (ít nhất 3 ký tự) để xác nhận.";
    if (dueAfterCarry > 0 && effectiveMethod !== "credit" && paid < dueAfterCarry) {
      return `Nhập số tiền khách đưa tối thiểu ${money(dueAfterCarry)}${canCredit ? " hoặc chọn Ghi nợ (công nợ)" : ""}.`;
    }
    return null;
  })();
  const valid = !blocker;
  const onlyMissingReason = !blockedMsg && lines.length > 0 && !badLine && reason.trim().length < 3 && (dueAfterCarry <= 0 || effectiveMethod === "credit" || paid >= dueAfterCarry);

  const patch = (key: string, p: Partial<Line>) => setLines((a) => a.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const add = (p: Product) => {
    setLines((a) => [...a, { key: `n${p.id}-${a.length}`, productId: p.id, name: p.name, unit: p.baseUnit, baseUnit: p.baseUnit, qty: 1, basePrice: priceOf(p), price: priceOf(p), factor: 1000, origVatBp: 0 }]);
    setSearch("");
  };

  const priceHint = (l: Line) => {
    if (l.basePrice === 0) {
      if (l.price > 0) return canEditPrice ? "Điền đơn giá mới cho dòng chờ giá" : "Cần quyền Sửa giá bán để nhập đơn giá mới";
      return "Để 0đ để giữ chờ giá, hoặc nhập đơn giá mới";
    }
    if (l.price > l.basePrice) return isOwner ? "Đã tăng so với giá gốc" : "Không được cao hơn giá gốc";
    if (l.price === 0) return "Giá phải lớn hơn 0";
    if (l.price < l.basePrice) return "Đã giảm";
    return undefined;
  };

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const r = await post(`/orders/${order.id}/correct`, {
        clientUuid: uid.current, reason: reason.trim(),
        lines: lines.map((l) => ({
          productId: l.productId,
          unit: l.unit,
          qty: l.qty,
          ...(l.origId ? { originalLineId: l.origId } : {}),
          ...(l.basePrice === 0 && l.price === 0
            ? { unitPrice: 0 }
            : l.price !== l.basePrice || (l.factor !== 1000 && l.qty !== l.origQty)
              ? { unitPricePerUnit: l.price }
              : {}),
        })),
        refundMethod: refundDue > 0 ? effectiveMethod : "cash",
        payments: dueAfterCarry > 0 && effectiveMethod !== "credit" ? [{ method: effectiveMethod, amount: effectiveMethod === "cash" ? paid : dueAfterCarry }] : [],
        ...(dueAfterCarry > 0 && effectiveMethod === "credit" ? { credit: true } : {}),
        ...(approval ? { approvalId: approval.id } : {}),
      });
      toast("Đã sửa hoá đơn", "ok"); onDone(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === "approval_required") setApproval({ id: e.details?.approvalId, reasons: e.details?.reasons ?? [] });
      else if (e instanceof ApiError && e.code === "approval_invalid") { setApproval(null); uid.current = uuid(); }
    } finally { setBusy(false); }
  };

  const payOptions = dueAfterCarry > 0 && canCredit ? ["credit", "cash", "transfer", "qr", "card"] : ["cash", "transfer", "qr", "card"];
  const fq = foldText(lineFilter.trim());
  const visibleLines = fq ? lines.filter((l) => foldText(l.name).includes(fq)) : lines;
  const changedCount = lines.filter((l) => !l.origId || l.qty !== l.origQty || l.price !== l.basePrice).length;

  return (
    <div className="stack" data-testid="order-correction">
      <Banner tone="info">
        Cập nhật trực tiếp đơn <b>{order.code}</b> — <b>giữ nguyên mã đơn{order.credit?.invoiceCode ? `, mã hoá đơn ${order.credit.invoiceCode}` : ""} và ngày giao gốc</b>.
        Tồn kho tự ghi nhận phần chênh lệch tăng/giảm và lưu lịch sử chỉnh sửa để đối chiếu.
        {(order.noPriceLines ?? 0) > 0 && <> Với dòng <b>Chờ giá (0đ)</b>, bạn có thể để 0đ khi sửa số lượng/thêm hàng, hoặc nhập đơn giá mới ngay tại đây.</>}
      </Banner>
      {blockedMsg && <Banner tone="danger">{blockedMsg}</Banner>}
      <div className="ex-step">
        <span className="ex-n">1</span>
        <b>Nội dung đơn mới ({lines.length} dòng{changedCount > 0 ? ` · đã sửa ${changedCount}` : ""})</b>
      </div>
      {lines.length >= 6 && (
        <Input label="Lọc nhanh mặt hàng trong đơn" type="search" value={lineFilter} onChange={(e) => setLineFilter(e.target.value)} placeholder={`Tìm trong ${lines.length} mặt hàng…`} data-testid="oc-line-filter" />
      )}
      {visibleLines.length === 0 && fq ? (
        <div className="muted small">Không có mặt hàng nào khớp “{lineFilter}”.</div>
      ) : visibleLines.map((l) => {
        const isChanged = !l.origId || l.qty !== l.origQty || l.price !== l.basePrice;
        return (
          <div key={l.key} className={"oc-line" + (isChanged ? " changed" : "")} data-testid="oc-line">
            <div className="row between wrap">
              <div style={{ minWidth: 0 }}>
                <b>{l.name}</b>{isChanged && <span className="oc-badge">Đã sửa</span>}
                <div className="oc-tag">
                  {l.basePrice === 0
                    ? (l.origId ? "Dòng chờ giá (0đ) — giữ 0đ hoặc nhập giá mới" : "Hàng thêm chưa có giá — giữ 0đ (chờ giá) hoặc nhập giá")
                    : `${l.origId ? "Dòng của đơn cũ — giữ giá cũ" : "Hàng thêm — giá hiện hành"} · ${money(l.basePrice)}/${unitLabel(l.unit)}`}
                  {l.unit !== l.baseUnit && ` · quy đổi 1 ${unitLabel(l.unit)} = ${qtyText(l.factor, l.baseUnit)}`}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setLines((a) => a.filter((x) => x.key !== l.key))} aria-label={`Bỏ ${l.name}`}>Bỏ</Button>
            </div>
            <div className="qr-grid">
              <DecInput label={`Số lượng (${unitLabel(l.unit)})`} value={l.qty} onChange={(n) => patch(l.key, { qty: n })} />
              <MoneyInput label={`Đơn giá (₫/${unitLabel(l.unit)})`} value={l.price} onChange={(n) => patch(l.key, { price: n })} hint={priceHint(l)} />
            </div>
            <div className="small muted">
              Thành tiền <span className="money">{money(lineTotal(l))}</span>
              {lineDiscount(l) > 0 && <> · đã trừ giảm giá dòng <span className="money">-{money(lineDiscount(l))}</span></>}
            </div>
          </div>
        );
      })}
      <Input label="Thêm hàng" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên hoặc mã…" />
      {dq.trim() && (prods.loading ? <SkeletonRows rows={3} height={52} label="Đang tìm hàng" /> : (
        <div className="ex-results">
          {(prods.data ?? []).length === 0 ? <div className="muted small">Không tìm thấy hàng phù hợp.</div> : (prods.data ?? []).map((p) => (
            <button key={p.id} type="button" className="ex-pick" onClick={() => add(p)}>
              <span className="n">{p.name}</span><span className="muted small">{priceOf(p) ? `${money(priceOf(p))}/${unitLabel(p.baseUnit)}` : "Chưa có giá"}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="stack" style={{ gap: 6 }}>
        <div className="oc-chips" role="group" aria-label="Chọn nhanh lý do sửa hoá đơn">
          {QUICK_REASONS.map((qr) => (
            <button key={qr} type="button" className={"oc-chip" + (reason.trim() === qr ? " active" : "")} onClick={() => setReason(qr)} data-testid="oc-quick-reason">
              {qr}
            </button>
          ))}
        </div>
        <TextArea label="Lý do sửa hoá đơn (bắt buộc)" value={reason} maxLength={300} placeholder="Ví dụ: Khách đặt 1kg, giao thực tế 1.2kg…" onChange={(e) => setReason(e.target.value)} data-testid="oc-reason" />
      </div>

      <div className="ex-step"><span className="ex-n">2</span><b>Chênh lệch</b></div>
      <div className="totals ex-sum">
        <div><span className="muted">{oldCredit > 0 ? "Đơn cũ (đang ghi nợ)" : "Đơn cũ đã thu"}</span><span className="money">{money(oldTotal)}</span></div>
        {oldCredit > 0 && oldPaid > 0 && <div><span className="muted">Trong đó đã thu / đang nợ</span><span className="money">{money(oldPaid)} / {money(oldCredit)}</span></div>}
        {vatTotal > 0 && <div><span className="muted">Thuế GTGT (đơn mới)</span><span className="money">{money(vatTotal)}</span></div>}
        {charges > 0 && <div><span className="muted">Thu khác (mang sang)</span><span className="money">{money(charges)}</span></div>}
        <div><span className="muted">Đơn mới</span><span className="money">{money(newTotal)}</span></div>
        {oldCredit > 0 && effectiveMethod === "credit" && dueAfterCarry > 0 ? (
          <div className="grand">
            <span>Công nợ mới ({diff > 0 ? `tăng ${money(diff)}` : diff < 0 ? `giảm ${money(-diff)}` : "không đổi"})</span>
            <span className="money">{money(dueAfterCarry)}</span>
          </div>
        ) : (
          <div className="grand">
            <span>{dueAfterCarry > 0 ? "Khách trả thêm" : refundDue > 0 ? "Hoàn lại khách" : "Không chênh lệch"}</span>
            <span className="money">{money(dueAfterCarry > 0 ? dueAfterCarry : refundDue)}</span>
          </div>
        )}
      </div>
      {(dueAfterCarry > 0 || refundDue > 0) && (
        <Select label={dueAfterCarry > 0 ? (oldCredit > 0 ? "Hình thức ghi nhận đơn mới" : "Khách thanh toán bằng") : "Hoàn tiền bằng"} value={effectiveMethod} onChange={(e) => setMethod(e.target.value)} data-testid="oc-method">
          {payOptions.map((m) => <option key={m} value={m}>{m === "credit" ? "Ghi nợ (công nợ)" : METHODS[m]}</option>)}
        </Select>
      )}
      {dueAfterCarry > 0 && effectiveMethod === "cash" && <MoneyInput label="Khách đưa (₫)" value={given} onChange={setGiven} hint={change > 0 ? `Thối lại ${money(change)}` : given && given < dueAfterCarry ? `Còn thiếu ${money(dueAfterCarry - given)}` : `Cần thu ${money(dueAfterCarry)}`} />}
      <div className="hint">
        {isOwner
          ? "Chủ cửa hàng có thể sửa số lượng, thêm/bớt mặt hàng và điều chỉnh tăng hoặc giảm đơn giá. Nếu không thu/hoàn tiền mặt thì không cần mở ca."
          : lines.some((l) => l.basePrice === 0)
            ? "Dòng chờ giá (0đ) có thể giữ 0đ hoặc nhập giá mới; dòng đã có giá không được cao hơn giá gốc. Nếu không thu/hoàn tiền mặt thì không cần mở ca."
            : "Giá không được cao hơn giá gốc của dòng. Nếu ghi nợ hoặc chuyển khoản (không thu/hoàn tiền mặt) thì không cần mở ca."}
      </div>
      {approval && <Banner tone="info">Cần quản lý duyệt ({approval.reasons.map((r) => REASON_VI[r] ?? r).join(", ")}). Đã gửi yêu cầu #{approval.id}; khi được duyệt, bấm “Xác nhận sửa hoá đơn” lại.</Banner>}
      {approval?.id && <PinApprovalPanel approvalId={approval.id} onApproved={() => void submit()} />}

      <div className="oc-foot" data-testid="oc-foot">
        {blocker && (
          <div className="oc-blocker" role="status" data-testid="oc-blocker">
            <span>{blocker}</span>
            {onlyMissingReason && (
              <div className="oc-chips" style={{ marginTop: 6 }}>
                {QUICK_REASONS.slice(0, 2).map((qr) => (
                  <button key={qr} type="button" className="oc-chip" onClick={() => setReason(qr)} data-testid="oc-foot-quick-reason">
                    + {qr}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="row between small muted">
          <span>Tổng mới ({lines.length} dòng)</span>
          <b className="money" style={{ color: "var(--text)" }}>{money(newTotal)}</b>
        </div>
        <div className="row">
          <Button variant="ghost" onClick={onCancel}>Quay lại</Button>
          <Button className="grow" loading={busy} disabled={!valid} data-testid="oc-submit" onClick={submit}>Xác nhận sửa hoá đơn</Button>
        </div>
      </div>
    </div>
  );
}
