import type { ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Copy, Plus } from "lucide-react";
import { fmtDay } from "../../../format";
import { navigate } from "../../../router";
import { n3 } from "./LinesGrid";
import type { Tab } from "./model";
import { CustomerPicker, type CustomerLite } from "../../../components/pickers";
import { branchShort } from "./templates";

const vnd0 = n3;

/** Ô chọn chi nhánh: "CN01 · tên" (mã ngắn để vừa ô hẹp, mã đầy đủ ở dòng mô tả), tìm được theo mã; chi nhánh ngừng chỉ hiện khi đang chọn. */
const branchOptions = (addrs: any[], cur: string) =>
  addrs.filter((a) => a.active !== false || String(a.id) === cur).map((a) => ({
    value: String(a.id), label: a.code ? `${branchShort(a.code)} · ${a.label}` : a.label, ...(a.code ? { description: a.code } : {}),
  }));

/** Thẻ khách mẹ + chi nhánh giao + ngày + khung giờ + bảng giá (chỉ đọc) + ghi chú in của chi nhánh. */
export function DeliveryCard(p: {
  t: Tab; cust: any | null; addrs: any[]; wins: string[]; priceList: string | null; busyEdit: boolean;
  onSet: (x: Partial<Tab>) => void; onPickCustomer?: (c: CustomerLite | null) => void; compact?: boolean;
}) {
  const { t, cust, addrs, wins, priceList } = p;
  const addr = addrs.find((a) => String(a.id) === t.addressId);
  return (
    <section className="ds-card ds-deliv" aria-label="Khách và giao hàng">
      <CustomerPicker label="Khách mẹ" value={t.customerId} onChange={(v, c) => { p.onPickCustomer?.(c); p.onSet({ customerId: v, addressId: "" }); }} placeholder="Tìm khách theo tên, mã, SĐT, MST" isDisabled={p.busyEdit} />
      {cust ? <span className="ds-chip"><b>{cust.name}</b><span>{cust.code} · khách mẹ</span></span> : null}
      <div className="ds-form2">
        <Selector label="Chi nhánh giao" value={t.addressId} onChange={(v) => p.onSet({ addressId: v })} options={branchOptions(addrs, t.addressId)} hasSearch={addrs.length > 5} searchPlaceholder="Mã (CN01) hoặc tên" emptySearchText="Không có chi nhánh khớp" placeholder="Chọn chi nhánh" width="100%" />
        <DateInput label="Ngày giao" value={t.date as any} format={(v: string) => fmtDay(v)} width="100%" onChange={(v: any) => v && p.onSet({ date: v })} />
        <Selector label="Khung giờ" value={t.window} onChange={(v) => p.onSet({ window: v })} options={[{ value: "", label: "Không chọn" }, ...wins.map((w) => ({ value: w, label: w }))]} width="100%" />
        <span className="ds-ro"><span className="ds-ro-l">Bảng giá <span className="ds-ro-note">· chủ đổi</span></span><span className="ds-ro-v" title="Chỉ chủ cửa hàng đổi bảng giá (ở chi tiết đơn)"><span className="ds-ro-t">{priceList ?? "Tự động theo nhóm khách"}</span></span></span>
      </div>
      {addr?.printNote ? <Text type="supporting" size="xsm">Ghi chú in chi nhánh: {addr.printNote}</Text> : null}
    </section>
  );
}

/** Công nợ công ty mẹ: thanh hạn mức (đang nợ / + đơn này / còn lại), cảnh báo quá hạn. `soDon` > 1 = cộng cả các tab cùng khách. */
export function CreditCard({ cp, soDon, canCollect, customerId }: { cp: any; soDon: number; canCollect: boolean; customerId: string }) {
  if (!cp) return <section className="ds-card ds-credit"><b>Công nợ công ty mẹ</b><Text type="supporting" size="sm">Chọn khách để xem công nợ và hạn mức.</Text></section>;
  const lim: number = cp.creditLimit || 0;
  const debt = (cp.balance ?? 0) + (cp.openOrders ?? 0);
  const add = cp.thisOrder ?? 0;
  const pctDebt = lim > 0 ? Math.min(100, (debt / lim) * 100) : 0;
  const pctAdd = lim > 0 ? Math.min(100 - pctDebt, (add / lim) * 100) : 0;
  const vuot = cp.overBy > 0 || cp.overdueCount > 0;
  const left = lim - cp.projected;
  const addLabel = soDon > 1 ? `+ ${soDon} đơn ${vnd0(add)}` : `+ đơn này ${vnd0(add)}`;
  return (
    <section className={"ds-card ds-credit" + (vuot ? " is-bad" : pctDebt + pctAdd > 85 ? " is-warn" : "")} aria-label="Công nợ công ty mẹ">
      <b>Công nợ công ty mẹ</b>
      {lim > 0 ? (
        <span className="ds-meter" role="img" aria-label={`Đã dùng ${Math.round(pctDebt + pctAdd)}% hạn mức`}>
          <span className="debt" style={{ width: `${pctDebt}%` }} /><span className="add" style={{ width: `${pctAdd}%` }} />
        </span>
      ) : null}
      <span className="ds-kv"><span>Đang nợ {vnd0(debt)}</span><span className="warn">{addLabel}</span></span>
      <span className="ds-kv muted"><span>{lim > 0 ? `Hạn mức chung ${vnd0(lim)}` : "Chưa đặt hạn mức"}</span>{lim > 0 ? <span>{left >= 0 ? `Còn ${vnd0(left)}` : `Vượt ${vnd0(-left)}`}</span> : null}</span>
      <span className={"ds-credit-msg" + (vuot ? " bad" : "")}>
        {cp.overBy > 0 ? `Vượt hạn mức ${vnd0(cp.overBy)}: lưu sẽ bị chặn, cần thu bớt nợ hoặc chủ duyệt.`
          : cp.overdueCount > 0 ? `Có ${cp.overdueCount} hoá đơn quá hạn (${vnd0(cp.overdueAmount)}): lưu sẽ cần chủ duyệt.`
          : soDon > 1 ? `Cả ${soDon} đơn vẫn trong hạn mức chung · không có hoá đơn quá hạn` : "Trong hạn mức · không có hoá đơn quá hạn"}
      </span>
      {vuot && cp.branches?.length ? <Text type="supporting" size="xsm">Theo chi nhánh: {cp.branches.map((b: any) => `${b.code ?? b.label} ${vnd0(b.outstanding)}${b.overdue ? ` (quá hạn ${vnd0(b.overdue)})` : ""}`).join(" · ")}</Text> : null}
      {vuot && canCollect ? <Button label="Thu bớt nợ bằng QR" size="sm" onClick={() => navigate(`/debts?customer=${customerId}&qr=1`)} /> : null}
    </section>
  );
}

/** "Khách hay đặt (90 ngày)" bấm + thêm; "Đơn gần đây" bấm sao chép. */
export function FrequentCard({ freq, recent, hasCustomer, onAdd }: { freq: any[]; recent: any[]; hasCustomer: boolean; onAdd: (f: any) => void }) {
  return (
    <section className="ds-card ds-freq" aria-label="Khách hay đặt">
      <b>Khách hay đặt (90 ngày)</b>
      {!hasCustomer ? <Text type="supporting" size="sm">Chọn khách để xem hàng khách hay đặt.</Text> : !freq.length ? <Text type="supporting" size="sm">Chưa có lịch sử đặt hàng.</Text> : (
        <ul className="ds-freq-list">
          {freq.map((f: any) => (
            <li key={f.productId}>
              <button type="button" className="ds-freq-btn" onClick={() => onAdd(f)}>
                <span><Plus size={13} aria-hidden="true" /> {f.name}</span>
                <span className="muted">{f.lastPrice ? `lần trước ${n3(f.lastPrice)}/${f.lastUnit ?? f.baseUnit}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {recent.length ? (
        <>
          <b className="ds-sub">Đơn gần đây</b>
          <ul className="ds-freq-list">
            {recent.map((d: any) => (
              <li key={d.id}>
                <button type="button" className="ds-freq-btn" aria-label="Sao chép đơn này" title={`Sao chép đơn ${d.code}`} onClick={() => navigate(`/b2b-orders/moi?copy=${d.id}`)}>
                  <span><Copy size={13} aria-hidden="true" /> {d.code} · {d.addressLabel ?? ""} · {fmtDay(d.deliveryDate).slice(0, 5)}</span><span className="muted">{vnd0(d.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** Tổng + nút lưu. `multi` = nhiều tab: "Lưu tab này" + "LƯU TẤT CẢ (N CHI NHÁNH)". */
export function TotalsCard(p: {
  goods: number; vat: number; total: number; discount: number; allTotal?: number; n: number; allLabel: string; busy: boolean; edit: boolean; draftOk: boolean; isDraftOrder: boolean;
  multi: boolean; onDraft: () => void; onSave: () => void; onSaveAll: () => void; onCancel: () => void; nho: boolean;
}) {
  return (
    <section className="ds-card ds-totals" aria-label="Tổng đơn">
      <span className="ds-kv"><span>Tiền hàng (trước thuế)</span><span>{n3(p.goods)}</span></span>
      {p.discount > 0 ? <span className="ds-kv"><span>Đã trừ chiết khấu</span><span>{n3(p.discount)}</span></span> : null}
      <span className="ds-kv"><span>Thuế GTGT</span><span>{n3(p.vat)}</span></span>
      <span className="ds-kv big"><b>Tổng cộng</b><b className="ds-total">{n3(p.total)}</b></span>
      {p.multi && p.allTotal != null ? <span className="ds-kv muted"><span>Tổng cả {p.n} đơn</span><span>{n3(p.allTotal)}</span></span> : null}
      <div className="ds-actions">
        {p.multi ? (
          <>
            <Button label="Lưu tab này" size="lg" onClick={p.onSave} isDisabled={p.busy} width="100%" />
            <span className="ds-save"><Button label={p.allLabel.replace(/ (chi nhánh|đơn)\)$/, ")")} aria-label={p.allLabel} size="lg" variant="primary" onClick={p.onSaveAll} isDisabled={p.busy} width="100%" /></span>
          </>
        ) : (
          <>
            {p.draftOk && <Button label="Lưu nháp" size="lg" onClick={p.onDraft} isDisabled={p.busy} width="100%" />}
            <span className="ds-save"><Button label={(p.edit && !p.isDraftOrder ? "Lưu thay đổi" : "Lưu và giữ hàng") + (p.nho ? "" : " (F9)")} size="lg" variant="primary" onClick={p.onSave} isDisabled={p.busy} width="100%" /></span>
          </>
        )}
      </div>
      <div className="ds-actions-sub">
        {p.multi && p.draftOk ? <Button label="Lưu nháp tab này" size="sm" variant="ghost" onClick={p.onDraft} isDisabled={p.busy} /> : null}
        <Button label="Huỷ" size="sm" variant="ghost" onClick={p.onCancel} />
      </div>
    </section>
  );
}

export const Panel = ({ children }: { children: ReactNode }) => <aside className="ds-right">{children}</aside>;
export { Banner };
