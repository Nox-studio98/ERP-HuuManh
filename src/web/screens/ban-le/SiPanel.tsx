// Panel phải của màn Bán hàng (máy tính) khi công tắc ở "Đơn sỉ (giao sau)": thay phần thanh toán bằng giao hàng + hạn mức + giữ hàng.
// Logic nằm ở useSiOrder.ts; ở đây chỉ vẽ. Dùng lại các lớp pk-* của PosDesk (pos-desk.css) để cùng phong cách với panel thu tiền.
import type { ReactNode } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { fmtDay, money } from "../../format";
import { MoneyRawInput } from "../../components/money-box";
import { n3 } from "../donsi/order/LinesGrid";
import { BranchPick, type Cust } from "./Checkout";
import type { SiOrder, SiState } from "./useSiOrder";
import type { BranchesApi } from "./useSiBranches";
import type { Cart } from "../Pos";

/** Phần "công tắc" của DeskApi: chỉ có khi người dùng có quyền b2b.write. `locked` = chỉ có quyền sỉ (không bán lẻ) → luôn ở Đơn sỉ. */
export type SiSwitchApi = { on: boolean; locked: boolean; /** lý do khoá (hiện khi rê / đọc) */ lockedWhy?: string; onChange: (on: boolean) => void };
/** Phần Đơn sỉ của DeskApi (có khi công tắc đang ở Đơn sỉ). */
export type SiApi = {
  si: SiState; patch: (p: Partial<SiState>) => void; order: SiOrder;
  /** số tab giỏ sỉ KHÁC (có hàng) */ others: Cart[];
  /** số đơn sẽ ghi khi bấm "Lưu tất cả": chi nhánh có hàng của tab này + các tab sỉ khác */ allCount: number;
  /** nhiều chi nhánh trong tab (dải, chép, lưới) */ br: BranchesApi;
  /** công cụ nhập nhanh (Theo mẫu, Ảnh · Zalo · Excel, Báo giá) */ tools: ReactNode;
  onSave: (draft: boolean) => void; onSaveAll: () => void;
  setVat: (key: string, bp: number) => void;
  /** áp một thuế suất cho mọi dòng của chi nhánh đang mở */ setVatAll: (bp: number) => void;
};

export function SiSwitch({ sw }: { sw: SiSwitchApi }) {
  return (
    <div className="pk-siswitch" data-testid="pos-si-switch">
      <SegmentedControl label="Cách bán" size="sm" layout="fill" value={sw.on ? "si" : "now"} onChange={(v) => sw.onChange(v === "si")}
        isDisabled={sw.locked} {...(sw.locked ? { disabledMessage: sw.lockedWhy ?? "Chỉ lập được đơn sỉ" } : {})}>
        <SegmentedControlItem value="now" label="Thu tiền ngay" />
        <SegmentedControlItem value="si" label="Đơn sỉ (giao sau)" />
      </SegmentedControl>
    </div>
  );
}

const pct = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(100, (n / d) * 100)) : 0);

export function SiPanel({ sw, a, customer, discount, onDiscount, onPickCustomer, onNewCustomer, onClearCustomer, sellerName, lineCount }: {
  sw: SiSwitchApi; a: SiApi; customer: Cust | null; discount: number; onDiscount: (n: number) => void;
  onPickCustomer: () => void; onNewCustomer: () => void; onClearCustomer: () => void; sellerName: string; lineCount: number;
}) {
  const { si, patch, order } = a;
  const { totals, credit: cp, branches } = order;
  const cust = customer;
  const needBranch = !!cust && branches.length > 1 && !si.addressId;
  const editing = !!si.orderId;
  const multi = a.allCount >= 2;
  const nBr = a.br.count;
  const branch = branches.find((b) => String(b.id) === si.addressId);
  const hasDisc = discount > 0 || order.lines.some((l) => l.disc > 0);
  const lim: number = cp?.creditLimit || 0;
  const debt = (cp?.balance ?? 0) + (cp?.openOrders ?? 0);
  const add = cp?.thisOrder ?? 0;
  const left = cp ? lim - cp.projected : 0;
  const pDebt = pct(debt, lim), pAdd = Math.min(100 - pDebt, pct(add, lim));
  const bad = order.over;
  const hint = order.error || (order.problem && cust && lineCount > 0 && !needBranch && !multi ? order.problem : "");
  const blocked = !!order.problem || order.busy;
  return (
    <aside className="pk-panel pk-si" data-testid="pos-si-panel" aria-label="Đơn sỉ">
      <SiSwitch sw={sw} />
      <div className="pk-who"><span>Người lập: <b>{sellerName}</b></span><span className="pk-sitag">Giữ hàng · giao sau</span></div>

      <div className="pk-cust" data-testid="pos-customer">
        <button type="button" className={"pk-custbtn" + (cust ? " has" : "")} aria-label={cust ? "Đổi khách" : "Gắn khách hàng"} disabled={editing} title={editing ? "Đơn đang sửa không đổi được khách" : undefined} onClick={onPickCustomer}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          {cust ? <><b title={cust.name}>{cust.name}</b>{cust.phone ? <span className="pk-cust-ph">{cust.phone}</span> : null}</> : <span className="ph">Chọn khách sỉ (F4)</span>}
        </button>
        {cust && !editing && <button type="button" className="pk-ibtn dark" aria-label="Bỏ khách" onClick={onClearCustomer}>×</button>}
        {!editing && <button type="button" className="pk-ibtn box" aria-label="Thêm khách mới" title="Thêm khách mới" onClick={onNewCustomer}>+</button>}
      </div>
      {cust && order.cust && (
        <div className="pk-chips">
          {order.cust.code ? <span className="pk-pill ok">{order.cust.code}{order.cust.groupName ? ` · ${order.cust.groupName}` : ""}</span> : null}
          {branches.length > 0 && <span className="pk-pill">{branches.length} chi nhánh</span>}
        </div>
      )}

      <div className="pk-sums">
        {!cust ? <div className="pk-hint" data-testid="pos-si-need-customer">Chọn khách sỉ để lấy giá theo khách, chi nhánh giao và hạn mức nợ.</div> : (
          <>
            {branches.length > 1 ? (
              <BranchPick branches={branches} value={si.addressId ? Number(si.addressId) : null} placeholder="Chọn chi nhánh giao"
                onChange={(id) => { if (id) a.br.pick(String(id)); }} plain />
            ) : branches.length === 1 ? (
              <div className="pk-line" data-testid="pos-branch"><span>Chi nhánh giao</span><b className="pk-trunc">{branches[0].code ? `${branches[0].code} · ` : ""}{branches[0].label}</b></div>
            ) : order.branchesLoading ? <div className="pk-hint">Đang tải chi nhánh của khách…</div>
              : <div className="pk-hint err">Không lấy được chi nhánh của khách. Mở hồ sơ khách để thêm địa chỉ giao.</div>}
            {needBranch && <div className="pk-hint err" role="alert" data-testid="pos-si-need-branch">Khách có {branches.length} chi nhánh — chọn chi nhánh giao trước khi lưu.</div>}
            {branch && (branch as any).printNote ? <div className="pk-hint">Ghi chú in: {(branch as any).printNote}</div> : null}
            <div className="pk-line"><label htmlFor="pk-si-date">Ngày giao</label>
              <span className="pk-si-date" id="pk-si-date" data-testid="pos-si-date"><DateInput label="Ngày giao" isLabelHidden value={si.date as any} format={(v: string) => fmtDay(v)} width="100%" onChange={(v: any) => v && patch({ date: v })} /></span></div>
            <div className="pk-line"><label htmlFor="pk-si-win">Khung giờ</label>
              <select id="pk-si-win" className="pk-select" data-testid="pos-si-window" value={si.window} onChange={(e) => patch({ window: e.target.value })}>
                <option value="">Không chọn</option>{order.windows.map((w) => <option key={w} value={w}>{w}</option>)}
              </select></div>
            <div className="pk-line"><span>Bảng giá</span><b className="pk-trunc" title="Chỉ chủ cửa hàng đổi bảng giá ở chi tiết đơn" data-testid="pos-si-pricelist">{order.priceListName ?? "Theo nhóm khách"}</b></div>
          </>
        )}
      </div>

      {cust && (
        <div className={"pk-credit-card" + (bad ? " is-bad" : "")} data-testid="pos-si-credit" aria-label="Công nợ và hạn mức">
          {cp ? (
            <>
              <div className="pk-line"><b>Công nợ công ty mẹ</b>{lim > 0 ? <span className={"pk-dim" + (bad ? " err" : "")}>{left >= 0 ? `còn ${n3(left)}` : `vượt ${n3(-left)}`}</span> : null}</div>
              {lim > 0 && <span className="pk-meter" role="img" aria-label={`Đã dùng ${Math.round(pDebt + pAdd)}% hạn mức`}><span className="debt" style={{ width: `${pDebt}%` }} /><span className="add" style={{ width: `${pAdd}%` }} /></span>}
              <div className="pk-line sub"><span>Đang nợ {n3(debt)}</span><span>{order.soDon > 1 ? `+ ${order.soDon} đơn ${n3(add)}` : `+ đơn này ${n3(add)}`}</span></div>
              <div className="pk-line sub"><span>{lim > 0 ? `Hạn mức chung ${n3(lim)}` : "Chưa đặt hạn mức"}</span></div>
              <div className={"pk-hint" + (bad ? " err" : " acc")}>
                {cp.overBy > 0 ? `Vượt hạn mức ${n3(cp.overBy)}: đơn vẫn lưu nhưng chưa giữ hàng, chờ chủ duyệt.`
                  : cp.overdueCount > 0 ? `Có ${cp.overdueCount} hoá đơn quá hạn (${n3(cp.overdueAmount)}): lưu sẽ cần chủ duyệt.` : "Trong hạn mức · không có hoá đơn quá hạn"}
              </div>
            </>
          ) : <div className="pk-hint">Đang xem công nợ và hạn mức…</div>}
        </div>
      )}
      {order.dup.length > 0 && (
        <Banner status="warning" title={`Chi nhánh này đã có đơn giao ${fmtDay(si.date)}`} description={order.dup.map((d: any) => `${d.code} (${d.lines} dòng, ${d.minutesAgo} phút trước)`).join("; ")} />
      )}

      <div className="pk-sifoot">
      <div className="pk-sums">
        <div className="pk-line"><span>Tiền hàng (trước thuế) <span className="pk-dim">({lineCount} dòng{order.kg ? ` · ${n3(order.kg)} kg` : ""})</span></span><b className="num" data-testid="pos-subtotal">{n3(totals.goods)}</b></div>
        <div className="pk-line"><label htmlFor="pk-disc">Chiết khấu cả đơn (F8)</label>
          <MoneyRawInput id="pk-disc" data-pos-discount className="pk-uline" aria-label="Chiết khấu cả đơn (₫)" placeholder="0" value={discount} onValue={onDiscount} /></div>
        {hasDisc && (
          <div className="pk-line"><label htmlFor="pk-si-reason">Lý do chiết khấu</label>
            <input id="pk-si-reason" className="pk-uline wide" data-testid="pos-si-reason" maxLength={200} placeholder="Bắt buộc khi có chiết khấu" value={si.reason} onChange={(e) => patch({ reason: e.target.value })} /></div>
        )}
        {totals.discount > 0 && <div className="pk-line sub"><span>Đã trừ chiết khấu</span><span className="num acc">−{n3(totals.discount)}</span></div>}
        <div className="pk-line"><span>Thuế GTGT</span><b className="num" data-testid="pos-si-vat">{n3(totals.vat)}</b></div>
        <div className="pk-line big"><b>{nBr >= 2 || multi ? "Chi nhánh này" : "Tổng cộng"}</b><b className="grand num" data-testid="pos-total">{n3(totals.total)}</b></div>
        {nBr >= 2 && <div className="pk-line big" data-testid="pos-si-grand-line"><b>Tất cả {nBr} chi nhánh</b><b className="grand num" data-testid="pos-si-grand">{n3(order.grand)}</b></div>}
      </div>

      {hint && <div className="pk-hint err" role="alert" data-testid="pos-si-problem">{hint}</div>}
      {multi && (
        <button type="button" className="pk-btn solid all" data-testid="pos-si-save-all" data-si-primary disabled={order.busy} onClick={a.onSaveAll}>
          {order.busy ? "Đang lưu…" : `Lưu tất cả (${a.allCount} ${a.others.length ? "đơn" : "chi nhánh"}) (F9)`}
        </button>
      )}
      <div className="pk-actions">
        <button type="button" className="pk-btn ghost" data-testid="pos-si-draft" disabled={blocked || (editing && si.orderStatus !== "draft")} onClick={() => a.onSave(true)}>Lưu nháp</button>
        <button type="button" className={"pk-btn " + (multi ? "ghost" : "solid")} data-testid="pos-si-save" {...(multi ? {} : { "data-si-primary": true })} disabled={blocked} onClick={() => a.onSave(false)}>
          {order.busy ? "Đang lưu…" : multi ? (nBr >= 2 ? "Lưu chi nhánh này" : "Lưu đơn này") : editing && si.orderStatus !== "draft" ? "Lưu thay đổi (F9)" : "Lưu & giữ hàng (F9)"}
        </button>
      </div>
      </div>
    </aside>
  );
}
