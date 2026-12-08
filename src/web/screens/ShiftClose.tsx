import { Fragment, useEffect, useRef, useState } from "react";
import { PageHeader } from "../components/list";
import { ApiError, get, post } from "../api";
import { Badge, Banner, Button, Card, DataTable, MoneyInput, TextArea, useAsync } from "../components/ui";
import { CHANNELS, METHODS, fmtDateTime, fmtTime, money, qtyText } from "../format";
import { toast } from "../components/toast";
import { navigate } from "../router";
import { syncQueue, useQueue } from "../offline";
import { PAY_LABEL, PayTable, payTotals, type PayRow } from "../components/pay-breakdown";
import { PrintButtons, usePrintDoc } from "../components/report-print";
import { ShiftHandoverDoc } from "../components/shift-detail";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DENOMS, denomsTotal, type Denoms } from "./ban-le/kit";
import { CashMoveDialog } from "./ban-le/CashMoveDialog";
import { MobileShiftClose } from "./ban-le/MobileShift";
import { useMobile } from "./ban-le/mobile-kit";
import { SkeletonPage } from "../components/skeleton";
import { MoneyBox } from "../components/money-box";

/** Báo cáo cuối ca (backend salesSummary): byChannel[{channel,orders,revenue}], byMethod[{method,amount}], topProducts[{productId,name,qtyMilli,revenue}] */
type Row = { label: string; value: number; extra?: string };
const rowsOf = (x: any, labelKey: string): Row[] => (Array.isArray(x) ? x.map((r) => ({ label: String(r[labelKey] ?? "—"), value: r.revenue ?? r.amount ?? 0, extra: r.qtyMilli != null ? qtyText(r.qtyMilli) : r.orders != null ? `${r.orders} đơn` : undefined })) : []);

export default function ShiftClose() {
  const mobile = useMobile(); // ≤ 768px: màn chốt ca riêng (P6); cùng dữ liệu và hành động
  const queue = useQueue(); // A-09: còn đơn offline chưa đồng bộ thì chưa được chốt ca
  const cur = useAsync(async () => { try { const r = await get("/shifts/current", undefined, { silent: true }); return r?.shift ?? (r?.id ? r : null); } catch { return null; } }, []);
  const [counted, setCounted] = useState(0), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const [report, setReport] = useState<any>(null);
  // N8: đếm theo mệnh giá, giữ lại két, nộp phần còn lại về quỹ; N9: thu/chi két
  const [byDenom, setByDenom] = useState(true), [denoms, setDenoms] = useState<Denoms>({}), [keep, setKeep] = useState<number | null>(null), [fundId, setFundId] = useState(""), [moveOpen, setMoveOpen] = useState(false);
  const funds = useAsync(async () => { try { return (await get("/shifts/deposit-funds", undefined, { silent: true })).items as { id: number; name: string }[]; } catch { return []; } }, []);
  const [srvExpected, setSrvExpected] = useState<number | undefined>();
  // Tổng kết theo hình thức thanh toán ngay trên màn chốt ca để đối chiếu máy POS thẻ / sao kê chuyển khoản
  const sum = useAsync(async () => (cur.data?.id ? get(`/shifts/${cur.data.id}/summary`, undefined, { silent: true }).catch(() => null) : null), [cur.data?.id]);
  const { paper, print } = usePrintDoc();
  // F9 = chốt ca (máy bàn); ref luôn trỏ tới hàm chốt của lần vẽ mới nhất, null khi chưa được phép chốt
  const closeRef = useRef<null | (() => void)>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "F9" && closeRef.current) { e.preventDefault(); closeRef.current(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  closeRef.current = null;
  if (cur.loading) return <SkeletonPage header={false} kpis={4} rows={0} chart />;
  const s = cur.data;
  if (report) return <Summary r={report} />;
  if (!s) return <NoShift />;
  const expected: number | undefined = srvExpected;
  const diff = expected != null ? counted - expected : undefined;
  const needReason = diff !== undefined ? diff !== 0 : false;
  const keptCash = keep == null ? counted : Math.min(keep, counted);
  const deposit = counted - keptCash;
  const close = async () => {
    setBusy(true);
    try {
      const r = await post(`/shifts/${s.id}/close`, { countedCash: counted, ...(reason ? { diffReason: reason } : {}), ...(byDenom ? { denoms: Object.fromEntries(Object.entries(denoms).filter(([, n]) => n > 0)) } : {}), ...(keptCash < counted ? { keptCash, depositFundId: Number(fundId) } : {}) }, { silent: true });
      toast("Đã chốt ca", "ok"); setReport(r); window.dispatchEvent(new Event("hm:shift"));
    } catch (e) {
      if (e instanceof ApiError) {
        // Server tự tính tiền dự kiến; nếu lệch mà chưa có lý do → 422 diff_reason_required kèm expectedCash.
        if (e.code === "diff_reason_required") { setSrvExpected(e.details?.expectedCash); toast("Có chênh lệch tiền mặt — vui lòng nhập lý do rồi chốt lại.", "error"); }
        else toast(e.message, "error");
      }
    } finally { setBusy(false); }
  };
  if (mobile) {
    const exp = expected ?? sum.data?.cashFormula?.expected; // điện thoại: hiện chênh lệch ngay khi đếm (số dự kiến của máy chủ ở /shifts/:id/summary)
    const needR = exp != null ? counted !== exp : needReason;
    return (
      <>
        <MobileShiftClose shift={s} expected={exp} formula={sum.data?.cashFormula} byPayment={sum.data?.byPayment} counted={counted} onCounted={setCounted} byDenom={byDenom}
          onByDenom={(v) => { setByDenom(v); if (v) setCounted(denomsTotal(denoms)); }} denoms={denoms} onDenoms={(d) => { setDenoms(d); setCounted(denomsTotal(d)); }}
          keptCash={keptCash} onKeep={setKeep} deposit={deposit} fundId={fundId} onFund={setFundId} funds={funds.data ?? []} reason={reason} onReason={setReason} needReason={needR}
          queueCount={queue.length} onSync={() => syncQueue(true)} onMove={() => setMoveOpen(true)} busy={busy} onBack={() => navigate("/pos?mode=le")}
          canClose={!(queue.length > 0 || (needR && reason.trim().length < 3) || (deposit > 0 && !fundId))} onClose={close} />
        <CashMoveDialog shiftId={s.id} isOpen={moveOpen} setOpen={setMoveOpen} onDone={() => sum.reload()} />
      </>
    );
  }
  const exp = expected ?? sum.data?.cashFormula?.expected;
  const f = sum.data?.cashFormula;
  const vouchers: any[] = sum.data?.vouchers?.items ?? [];
  const pays: PayRow[] = (sum.data?.byPayment ?? []).filter((r: PayRow) => r.sold || r.refunded || r.net);
  const dDiff = exp != null ? counted - exp : undefined;
  const reasonNeeded = dDiff !== undefined ? dDiff !== 0 : needReason;
  const canClose = !(queue.length > 0 || (reasonNeeded && reason.trim().length < 3) || (deposit > 0 && !fundId));
  closeRef.current = canClose && !busy ? close : null;
  const setMode = (v: boolean) => { setByDenom(v); setCounted(v ? denomsTotal(denoms) : counted); };
  return (
    <div className="sc-wrap">
      {queue.length > 0 && (
        <Banner tone="danger">
          Còn {queue.length} đơn bán offline chưa đồng bộ — phải đồng bộ xong mới chốt ca, nếu không tiền mặt của các đơn này sẽ lệch.{" "}
          <Button size="sm" variant="soft" onClick={() => syncQueue(true)}>Đồng bộ ngay</Button>
        </Banner>
      )}
      <div className="sc-grid">
        <section className="card flat sc-col" aria-labelledby="sc-info">
          <div>
            <h2 id="sc-info" className="sc-h">Ca #{s.id}{sum.data?.shift?.cashierName ? ` · ${sum.data.shift.cashierName}` : ""}</h2>
            <div className="muted small">Mở {fmtTime(s.openedAt)} · két đầu ca {money(s.openingCash)}{sum.data ? ` · ${sum.data.sales.saleCount} hoá đơn` : ""}</div>
          </div>
          <div className="sc-sec">
            <h3 className="sc-h3">Bán theo hình thức thanh toán</h3>
            {pays.length === 0 ? <div className="muted small">Chưa có đơn bán trong ca.</div> : pays.map((r) => (
              <div key={r.method} className="sc-line"><span>{PAY_LABEL[r.method] ?? r.method}{r.method === "credit" ? <span className="muted small"> (chưa thu)</span> : null}</span><b className="num">{money(r.net)}</b></div>
            ))}
            {pays.length > 0 && <div className="sc-line sc-total"><span>Tổng thu tiền</span><b className="num">{money(payTotals(pays).net)}</b></div>}
          </div>
          <div className="sc-sec">
            <div className="row between"><h3 className="sc-h3">Thu / chi két trong ca</h3><Button size="sm" variant="ghost" aria-label="Thu / chi két trong ca" onClick={() => setMoveOpen(true)}>+ Lập phiếu</Button></div>
            {vouchers.length === 0 ? <div className="muted small">Chưa có phiếu thu / chi.</div> : vouchers.map((v) => (
              <div key={v.code + v.direction} className="sc-line"><span>{v.direction === "in" ? "Thu" : "Chi"} · {v.category}</span><b className={"num " + (v.direction === "in" ? "sc-in" : "sc-out")}>{v.direction === "in" ? "+" : "−"}{money(v.amount)}</b></div>
            ))}
          </div>
          {f && (
            <div className="sc-sec">
              <h3 className="sc-h3">Tiền mặt trong két</h3>
              <div className="sc-line"><span className="muted">Tiền đầu ca</span><span className="num">{money(f.opening ?? s.openingCash)}</span></div>
              <div className="sc-line"><span className="muted">+ Thu tiền mặt bán hàng</span><span className="num">{money(f.cashSold)}</span></div>
              {f.cashRefunded > 0 && <div className="sc-line"><span className="muted">− Hoàn tiền mặt trả hàng</span><span className="num">{money(f.cashRefunded)}</span></div>}
              {f.deposits !== 0 && <div className="sc-line"><span className="muted">± Cọc đặt trước</span><span className="num">{money(f.deposits)}</span></div>}
              <div className="sc-line" data-testid="shift-debt-collected"><span className="muted">+ Thu nợ khách lẻ bằng tiền mặt</span><span className="num">{money(f.debtCollected ?? 0)}</span></div>
              {f.voidRefunds > 0 && <div className="sc-line"><span className="muted">− Hoàn tiền mặt khi huỷ đơn</span><span className="num">{money(f.voidRefunds)}</span></div>}
            </div>
          )}
        </section>

        <section className="card flat sc-col" aria-labelledby="sc-count">
          <div className="row between wrap">
            <h2 id="sc-count" className="sc-h">{byDenom ? "Đếm theo mệnh giá" : "Tiền mặt kiểm đếm"}</h2>
            <button type="button" className="linkbtn" onClick={() => setMode(!byDenom)}>{byDenom ? "Nhập tổng tiền thay vì đếm" : "Đếm theo mệnh giá"}</button>
          </div>
          {byDenom ? (
            <div className="sc-denoms" role="group" aria-label="Bảng kê mệnh giá">
              <span className="muted small">Mệnh giá</span><span className="muted small">Số tờ</span><span className="muted small right">Thành tiền</span>
              {DENOMS.map((d) => {
                const n = denoms[String(d)] ?? 0;
                return (
                  <Fragment key={d}>
                    <b className="num">{money(d).replace(/\s*₫/, "")}</b>
                    <NumberInput label={`Số tờ ${money(d)}`} isLabelHidden size="sm" min={0} max={100000} isIntegerOnly value={n}
                      onChange={(v) => { const nd = { ...denoms, [String(d)]: Math.max(0, v || 0) }; setDenoms(nd); setCounted(denomsTotal(nd)); }} />
                    <span className={"num right" + (n ? "" : " muted")}>{n ? money(d * n) : "—"}</span>
                  </Fragment>
                );
              })}
            </div>
          ) : (
            <MoneyInput label="Tiền mặt kiểm đếm thực tế (₫)" value={counted} onChange={setCounted} hint="Đếm toàn bộ tiền mặt trong két rồi nhập tổng." />
          )}
          <div className="sc-line sc-total sc-big"><span>Tổng kiểm đếm</span><b className="num" data-testid="denoms-total">{money(counted)}</b></div>
        </section>

        <section className="card flat sc-col" aria-labelledby="sc-sum">
          <h2 id="sc-sum" className="sc-h">Tổng kết cuối ca</h2>
          <div className="sc-line"><span>Tiền mặt dự kiến</span><b className="num">{exp != null ? money(exp) : "Tính khi chốt"}</b></div>
          <div className="sc-line"><span>Kiểm đếm thực tế</span><b className="num">{money(counted)}</b></div>
          {dDiff !== undefined && (
            <div className={"sc-diff " + (dDiff === 0 ? "ok" : "warn")} role="status">
              <span>{dDiff === 0 ? "Khớp, không chênh lệch" : `Chênh lệch (${dDiff > 0 ? "thừa" : "thiếu"})`}</span>
              <b className="num">{dDiff === 0 ? money(0) : (dDiff > 0 ? "+" : "−") + money(Math.abs(dDiff))}</b>
            </div>
          )}
          <TextArea label={reasonNeeded ? "Lý do chênh lệch (bắt buộc khi lệch)" : "Lý do chênh lệch (nếu có)"} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
          <MoneyBox label="Giữ lại trong két cho ca sau (₫)" min={0} max={counted} value={keptCash} onChange={(n) => setKeep(Math.max(0, n || 0))} />
          <div className="sc-line"><span>Nộp về quỹ{deposit > 0 && fundId ? <span className="muted"> ({(funds.data ?? []).find((x) => String(x.id) === fundId)?.name})</span> : null}</span><b className="num sc-in">{money(deposit)}</b></div>
          {deposit > 0 && (
            <div data-testid="deposit-block">
              <Selector label="Quỹ nhận tiền nộp" value={fundId} onChange={(v) => setFundId(String(v ?? ""))} options={(funds.data ?? []).map((x) => ({ value: String(x.id), label: x.name }))} />
              <div className="hint">Ghi cặp phiếu chuyển quỹ cùng lúc chốt ca.</div>
            </div>
          )}
          <div className="sc-actions">
            <Button variant="soft" size="lg" disabled={!sum.data} onClick={() => print("a4")}>In báo cáo ca</Button>
            <Button size="lg" loading={busy} disabled={!canClose} onClick={close} aria-keyshortcuts="F9" aria-label="Chốt ca" title="Phím tắt F9">Chốt ca (F9)</Button>
          </div>
          <div className="hint">Phím tắt F9 để chốt ca. Hệ thống tự tính tiền dự kiến từ các đơn tiền mặt; lệch thì cần ghi lý do.</div>
        </section>
      </div>
      <CashMoveDialog shiftId={s.id} isOpen={moveOpen} setOpen={setMoveOpen} onDone={() => sum.reload()} />
      {sum.data && <ShiftHandoverDoc s={sum.data} paper={paper} />}
    </div>
  );
}

function NoShift() {
  const last = useAsync(async () => { try { return (await get("/shifts/last", undefined, { silent: true }))?.shift ?? null; } catch { return null; } }, []);
  const l = last.data;
  return (
    <div className="hero-panel" style={{ maxWidth: 760 }}>
      <Card>
        <div className="stack" style={{ padding: "var(--s-3)" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Hiện không có ca nào đang mở</h2>
            <div className="muted">Mở ca ở màn Bán hàng để bắt đầu bán; khi kết thúc quay lại đây để chốt ca và đối chiếu tiền mặt.</div>
          </div>
          <div className="row wrap"><Button onClick={() => navigate("/pos?mode=le")}>Mở ca bán hàng</Button><Button variant="ghost" onClick={() => navigate("/orders")}>Xem đơn hàng</Button></div>
          {last.loading ? null : l && (
            <div className="stack">
              <hr style={{ border: 0, borderTop: "1px solid var(--border)", width: "100%" }} />
              <div className="muted small">Ca gần nhất — #{l.id} · chốt lúc {fmtDateTime(l.closedAt)}</div>
              <div className="kpis">
                <div className="kpi"><div className="l">Doanh thu</div><div className="v">{money(l.revenue)}</div><div className="s small muted">{l.orderCount} đơn</div></div>
                <div className="kpi"><div className="l">Kiểm đếm</div><div className="v">{money(l.countedCash)}</div><div className="s small muted">dự kiến {money(l.expectedCash)}</div></div>
                <div className="kpi"><div className="l">Chênh lệch</div><div className="v" style={{ color: l.diffCash ? "var(--warn)" : undefined }}>{money(l.diffCash ?? 0)}</div></div>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

function Summary({ r }: { r: any }) {
  const { paper, print } = usePrintDoc();
  const hand = useAsync(async () => (r.shift?.id ? get(`/shifts/${r.shift.id}/summary`, undefined, { silent: true }).catch(() => null) : null), [r.shift?.id]);
  const sh = r.shift ?? r;
  const rep = r.report ?? {};
  const ch = rowsOf(rep.byChannel, "channel"), pm = rowsOf(rep.byMethod, "method"), top = rowsOf(rep.topProducts, "name");
  const diff = sh.diffCash;
  return (
    <div className="stack">
      <PageHeader subtitle="Tổng kết cuối ca" actions={<><PrintButtons print={print} disabled={!hand.data} /><Button onClick={() => navigate("/pos?mode=le")}>Xong</Button></>} />
      <div className="kpis">
        <div className="kpi"><div className="l">Dự kiến</div><div className="v">{money(sh.expectedCash)}</div></div>
        <div className="kpi"><div className="l">Kiểm đếm</div><div className="v">{money(sh.countedCash)}</div></div>
        <div className="kpi"><div className="l">Chênh lệch</div><div className="v" style={{ color: diff ? "var(--warn)" : undefined }}>{money(diff ?? 0)}</div></div>
        <div className="kpi"><div className="l">Doanh thu</div><div className="v">{money(rep.revenue ?? 0)}</div></div>
      </div>
      <div className="grid3" style={{ alignItems: "start" }}>
        <Card title="Theo kênh"><DataTable rows={ch} rowKey={(x) => x.label} cols={[{ key: "l", label: "Kênh", render: (x) => <>{CHANNELS[x.label] ?? x.label} {x.extra && <Badge>{x.extra}</Badge>}</> }, { key: "v", label: "Doanh thu", right: true, render: (x) => money(x.value) }]} /></Card>
        <Card title="Theo hình thức TT">{hand.data ? <PayTable rows={hand.data.byPayment} /> : <DataTable rows={pm} rowKey={(x) => x.label} cols={[{ key: "l", label: "Hình thức", render: (x) => METHODS[x.label] ?? x.label }, { key: "v", label: "Số tiền", right: true, render: (x) => money(x.value) }]} />}</Card>
        <Card title="Top 10 bán chạy"><DataTable rows={top} rowKey={(x) => x.label} cols={[{ key: "l", label: "Hàng", render: (x) => <>{x.label} {x.extra && <Badge>{x.extra}</Badge>}</> }, { key: "v", label: "Doanh thu", right: true, render: (x) => money(x.value) }]} /></Card>
      </div>
      {hand.data && <ShiftHandoverDoc s={hand.data} paper={paper} />}
      <div className="hint">Phiếu bàn giao ca có thể in lại bất cứ lúc nào ở Lịch sử ca.</div>
    </div>
  );
}
export { fmtTime };
