// Điện thoại (≤ 768px): bottom sheet "Đơn sỉ" thay cho màn thanh toán khi công tắc ở "Đơn sỉ (giao sau)" (kế hoạch gom giỏ, mục 5).
// Cùng dữ liệu và cùng hành động với panel máy tính (SiPanel.tsx): toàn bộ logic ở useSiOrder.ts, ở đây chỉ vẽ.
// Chân sheet dính đáy: dòng báo lý do chưa lưu được + "Lưu nháp" / "Lưu & giữ hàng". Gặp credit_blocked: Pos.tsx dựng hộp Blocked (donsi/order/Blocked.tsx).
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Banner } from "@astryxdesign/core/Banner";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/Stack";
import { fmtDay } from "../../format";
import { n3 } from "../donsi/order/LinesGrid";
import { MoneyField } from "./kit";
import type { SiApi } from "./SiPanel";

const pct = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(100, (n / d) * 100)) : 0);

export function MobileSiSheet({ a, customer, discount, onDiscount, note, onNote, lineCount, onPickCustomer, onClose }: {
  a: SiApi; customer: { id: number; name: string } | null; discount: number; onDiscount: (n: number) => void; note: string; onNote: (v: string) => void;
  lineCount: number; onPickCustomer: () => void; onClose: () => void;
}) {
  const { si, patch, order } = a;
  const { totals, credit: cp, branches } = order;
  const needBranch = !!customer && branches.length > 1 && !si.addressId;
  const branch: any = branches.find((b) => String(b.id) === si.addressId);
  const hasDisc = discount > 0 || order.lines.some((l) => l.disc > 0);
  const lim: number = cp?.creditLimit || 0;
  const debt = (cp?.balance ?? 0) + (cp?.openOrders ?? 0);
  const add = cp?.thisOrder ?? 0;
  const left = cp ? lim - cp.projected : 0;
  const pDebt = pct(debt, lim), pAdd = Math.min(100 - pDebt, pct(add, lim));
  const bad = order.over;
  const hint = order.error || (order.problem && customer && lineCount > 0 && !needBranch ? order.problem : "");
  const blocked = !!order.problem || order.busy;
  return (
    <BottomSheet isOpen onOpenChange={(v) => { if (!v) onClose(); }} label="Đơn sỉ" height="tall" padding={0}>
      <div className="pm-si" data-testid="m-si-sheet">
        <div className="pm-si-body">
          <VStack gap={0}>
            <Heading level={3}>Đơn sỉ</Heading>
            <Text type="supporting" color="secondary">{customer ? `${customer.name} · ` : ""}{lineCount} dòng · giữ hàng, giao sau</Text>
          </VStack>

          {!customer ? (
            <div className="pm-si-note" data-testid="pos-si-need-customer">
              Chọn khách sỉ để lấy giá theo khách, chi nhánh giao và hạn mức nợ.
              <button type="button" className="pm-link" onClick={onPickCustomer}>Chọn khách</button>
            </div>
          ) : (
            <>
              {branches.length > 1 ? (
                <div data-testid="pos-branch">
                  <Selector label="Chi nhánh giao" placeholder="Chọn chi nhánh giao" value={si.addressId || undefined} isRequired
                    status={needBranch ? { type: "error" } : undefined}
                    options={branches.map((b) => ({ value: String(b.id), label: `${b.code ? `${b.code} · ` : ""}${b.label}` }))}
                    onChange={(v) => { if (v) a.br.pick(v); }} />
                </div>
              ) : branches.length === 1 ? (
                <div className="pm-si-row" data-testid="pos-branch"><span>Chi nhánh giao</span><b>{branches[0].code ? `${branches[0].code} · ` : ""}{branches[0].label}</b></div>
              ) : order.branchesLoading ? <div className="pm-si-note">Đang tải chi nhánh của khách…</div>
                : <div className="pm-si-note err">Không lấy được chi nhánh của khách. Mở hồ sơ khách để thêm địa chỉ giao.</div>}
              {needBranch && <div className="pm-si-note err" role="alert" data-testid="pos-si-need-branch">Khách có {branches.length} chi nhánh — chọn chi nhánh giao trước khi lưu.</div>}
              {branch?.printNote ? <div className="pm-si-note">Ghi chú in: {branch.printNote}</div> : null}
              <div data-testid="pos-si-date">
                <DateInput label="Ngày giao" value={si.date as any} format={(v: string) => fmtDay(v)} width="100%" onChange={(v: any) => v && patch({ date: v })} />
              </div>
              <div data-testid="pos-si-window">
                <Selector label="Khung giờ" value={si.window} options={[{ value: "", label: "Không chọn" }, ...order.windows.map((w) => ({ value: w, label: w }))]} onChange={(v) => patch({ window: v ?? "" })} />
              </div>
              <div className="pm-si-row"><span>Bảng giá</span><b data-testid="pos-si-pricelist">{order.priceListName ?? "Theo nhóm khách"}</b></div>

              <div className={"pm-si-credit" + (bad ? " is-bad" : "")} data-testid="pos-si-credit" aria-label="Công nợ và hạn mức">
                {cp ? (
                  <>
                    <div className="pm-si-row"><b>Công nợ công ty mẹ</b>{lim > 0 ? <span className={bad ? "err" : ""}>{left >= 0 ? `còn ${n3(left)}` : `vượt ${n3(-left)}`}</span> : null}</div>
                    {lim > 0 && <span className="pm-si-meter" role="img" aria-label={`Đã dùng ${Math.round(pDebt + pAdd)}% hạn mức`}><span className="debt" style={{ width: `${pDebt}%` }} /><span className="add" style={{ width: `${pAdd}%` }} /></span>}
                    <div className="pm-si-row sub"><span>Đang nợ {n3(debt)}</span><span>{order.soDon > 1 ? `+ ${order.soDon} đơn ${n3(add)}` : `+ đơn này ${n3(add)}`}</span></div>
                    <div className="pm-si-row sub"><span>{lim > 0 ? `Hạn mức chung ${n3(lim)}` : "Chưa đặt hạn mức"}</span></div>
                    <div className={"pm-si-msg" + (bad ? " err" : "")}>
                      {cp.overBy > 0 ? `Vượt hạn mức ${n3(cp.overBy)}: đơn vẫn lưu nhưng chưa giữ hàng, chờ chủ duyệt.`
                        : cp.overdueCount > 0 ? `Có ${cp.overdueCount} hoá đơn quá hạn (${n3(cp.overdueAmount)}): lưu sẽ cần chủ duyệt.` : "Trong hạn mức · không có hoá đơn quá hạn"}
                    </div>
                  </>
                ) : <div className="pm-si-note">Đang xem công nợ và hạn mức…</div>}
              </div>
              {order.dup.length > 0 && (
                <Banner status="warning" title={`Chi nhánh này đã có đơn giao ${fmtDay(si.date)}`} description={order.dup.map((d: any) => `${d.code} (${d.lines} dòng, ${d.minutesAgo} phút trước)`).join("; ")} />
              )}
            </>
          )}

          <MoneyField label="Chiết khấu cả đơn (₫)" value={discount} onChange={onDiscount} width="100%" />
          {hasDisc && (
            <div data-testid="pos-si-reason">
              <TextInput label="Lý do chiết khấu" value={si.reason} onChange={(v) => patch({ reason: v.slice(0, 200) })} placeholder="Bắt buộc khi có chiết khấu" />
            </div>
          )}
          <TextInput label="Ghi chú đơn" isOptional value={note} onChange={(v) => onNote(v.slice(0, 500))} placeholder="vd giao trước 6h, gọi trước khi tới" />

          <div className="pm-si-sums">
            <div className="pm-si-row"><span>Tiền hàng (trước thuế){order.kg ? ` · ${n3(order.kg)} kg` : ""}</span><b className="num" data-testid="pos-subtotal">{n3(totals.goods)}</b></div>
            {totals.discount > 0 && <div className="pm-si-row sub"><span>Đã trừ chiết khấu</span><span className="num">−{n3(totals.discount)}</span></div>}
            <div className="pm-si-row"><span>Thuế GTGT</span><b className="num" data-testid="pos-si-vat">{n3(totals.vat)}</b></div>
            <div className="pm-si-row big"><b>Tổng cộng</b><b className="pm-grand num" data-testid="pos-total">{n3(totals.total)}</b></div>
          </div>
        </div>

        <div className="pm-si-foot">
          {hint && <div className="pm-si-msg err" role="alert" data-testid="pos-si-problem">{hint}</div>}
          {a.allCount >= 2 && <button type="button" className="pm-btn solid" style={{ width: "100%", minHeight: "2.75rem", flex: "none", marginBottom: "var(--spacing-2)" }} data-testid="pos-si-save-all" data-si-primary disabled={order.busy} onClick={a.onSaveAll}>{order.busy ? "Đang lưu…" : `Lưu tất cả (${a.allCount} ${a.others.length ? "đơn" : "chi nhánh"})`}</button>}
          <div className="pm-actions">
            <button type="button" className="pm-btn ghost" data-testid="pos-si-draft" disabled={blocked} onClick={() => a.onSave(true)}>Lưu nháp</button>
            <button type="button" className={"pm-btn " + (a.allCount >= 2 ? "ghost" : "solid")} data-testid="pos-si-save" disabled={blocked} onClick={() => a.onSave(false)}>{order.busy ? "Đang lưu…" : a.allCount >= 2 ? "Lưu chi nhánh này" : "Lưu & giữ hàng"}</button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
