import { useEffect, useState } from "react";
import { ApiError, get, items, post } from "../../api";
import { Badge, Banner, Button, Card, DataTable, DecInput, EmptyState, Input, Segmented, Select, Sheet, TextArea, useAsync } from "../../components/ui";
import { DateRangeFilter, ExportButton, FilterBar, FilterSelect, KpiRow, PageHeader, rangeOf, type DateRange } from "../../components/list";
import { toast } from "../../components/toast";
import { confirmDialog } from "../../components/confirm";
import { fmtDateTime, todayVN } from "../../format";
import { navigate } from "../../router";
import { Confirm, CORR_TYPE, KIND, PUNCH_METHOD, PUNCH_STATUS, REQ_STATUS, days10, dmy, errCode, hm, reqTone, useLeaveTypes } from "./kit";
import { SkeletonCardGrid } from "../../components/skeleton";

type Tab = "punches" | "corr" | "leave" | "ot" | "dev" | "alerts" | "log";

/** Màn Duyệt chấm công cũ; cũng được Bảng chấm công mở trong Sheet (`onChange` báo để tải lại số việc chờ). */
export default function Attendance({ onChange }: { onChange?: () => void } = {}) {
  const [tab, setTab] = useState<Tab>("punches");
  const counts = useAsync(async () => {
    const q = (p: string, k: any = { status: "pending", limit: 100 }) => get(p, k, { silent: true }).then((r) => items<any>(r).length).catch(() => 0);
    const [punches, corr, leave, ot, dev, alerts] = await Promise.all([q("/attendance/punches"), q("/attendance/corrections"), q("/leave-requests"), q("/overtime-requests"), q("/devices/requests", { status: "pending" }),
      get<any>("/attendance/alerts", { status: "open", limit: 1 }, { silent: true }).then((r) => Number(r?.openCount ?? 0)).catch(() => 0)]);
    return { punches, corr, leave, ot, dev, alerts };
  }, []);
  const c = counts.data;
  const reload = () => { counts.reload(); onChange?.(); };
  const lab = (t: string, n?: number) => (n ? `${t} (${n})` : t);
  return (
    <div className="stack">
      <PageHeader subtitle="Duyệt chấm công, bổ sung công, nghỉ phép, tăng ca và thiết bị" actions={<Button variant="soft" size="sm" onClick={() => navigate("/hr/qr")}>Mở màn hình QR cửa hàng</Button>} />
      <KpiRow loading={counts.loading && !c} items={[
        { label: "Chấm công cần xem", value: c?.punches ?? "—", tone: c?.punches ? "warn" : undefined, onClick: () => setTab("punches") },
        { label: "Bổ sung công", value: c?.corr ?? "—", tone: c?.corr ? "warn" : undefined, onClick: () => setTab("corr") },
        { label: "Nghỉ phép chờ duyệt", value: c?.leave ?? "—", tone: c?.leave ? "warn" : undefined, onClick: () => setTab("leave") },
        { label: "Tăng ca / thiết bị", value: c ? `${c.ot} / ${c.dev}` : "—", tone: c && (c.ot || c.dev) ? "warn" : undefined, onClick: () => setTab(c?.ot ? "ot" : "dev") },
      ]} />
      <div className="row wrap between">
        <Segmented fit wrap value={tab} onChange={setTab} options={[
          { v: "punches", label: lab("Chấm công chờ duyệt", c?.punches) }, { v: "corr", label: lab("Bổ sung công", c?.corr) }, { v: "leave", label: lab("Nghỉ phép", c?.leave) },
          { v: "ot", label: lab("Tăng ca", c?.ot) }, { v: "dev", label: lab("Thiết bị", c?.dev) }, { v: "alerts", label: lab("Cảnh báo", c?.alerts) }, { v: "log", label: "Nhật ký" }]} />
      </div>
      {tab === "punches" && <Punches onChange={reload} />}
      {tab === "corr" && <Corrections onChange={reload} />}
      {tab === "leave" && <Leaves onChange={reload} />}
      {tab === "ot" && <Overtime onChange={reload} />}
      {tab === "dev" && <Devices onChange={reload} />}
      {tab === "alerts" && <Alerts onChange={reload} />}
      {tab === "log" && <Log />}
    </div>
  );
}

/** Nút duyệt / từ chối (từ chối hỏi ghi chú) */
export function Decide({ onDecide, approveLabel = "Duyệt", disabled }: { onDecide: (d: "approved" | "rejected", note?: string) => Promise<any>; approveLabel?: string; disabled?: boolean }) {
  const [rej, setRej] = useState(false), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const run = async (d: "approved" | "rejected", n?: string) => { setBusy(true); try { await onDecide(d, n); setRej(false); } catch { /* toast */ } finally { setBusy(false); } };
  return (
    <>
      <div className="row"><Button size="sm" loading={busy} disabled={disabled} onClick={() => run("approved")}>{approveLabel}</Button><Button size="sm" variant="ghost" onClick={() => setRej(true)}>Từ chối</Button></div>
      {rej && <Confirm title="Từ chối yêu cầu" danger confirmLabel="Từ chối" busy={busy} onClose={() => setRej(false)} onConfirm={() => run("rejected", note.trim() || undefined)}><TextArea label="Lý do (không bắt buộc)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Confirm>}
    </>
  );
}
/* ---------- chọn nhiều + duyệt hàng loạt (POST /attendance/bulk-decide) ---------- */
type BulkKind = "punch" | "correction" | "leave" | "overtime";
const BULK_NOUN: Record<BulkKind, string> = { punch: "lần chấm công", correction: "yêu cầu bổ sung công", leave: "đơn nghỉ", overtime: "yêu cầu tăng ca" };
/**
 * Chọn nhiều mục trong một tab rồi duyệt / từ chối một lần. Mục đã xử lý (lẻ hoặc hàng loạt) bỏ khỏi danh sách ngay tại chỗ, không tải lại.
 * Máy chủ duyệt từng mục đúng như duyệt lẻ; mục lỗi (kỳ đã chốt, vượt phép, tự duyệt mình…) giữ lại và được báo.
 */
function useBulk(kind: BulkKind, onChange: () => void, approveWord = "Duyệt") {
  const [gone, setGone] = useState<Set<number>>(() => new Set());
  const [pick, setPick] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const hide = (ids: number[]) => {
    setGone((g) => { const n = new Set(g); ids.forEach((i) => n.add(i)); return n; });
    setPick((p) => { const n = new Set(p); ids.forEach((i) => n.delete(i)); return n; });
  };
  const toggle = (id: number) => setPick((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async (decision: "approved" | "rejected") => {
    const ids = [...pick];
    const word = decision === "approved" ? approveWord : "Từ chối";
    if (!ids.length || !(await confirmDialog({ title: `${word} ${ids.length} ${BULK_NOUN[kind]}?`, message: decision === "approved" ? "Mỗi mục được xử lý như khi duyệt từng mục; mục nào không duyệt được sẽ giữ lại." : "Nhân viên sẽ thấy yêu cầu bị từ chối.", confirmLabel: `${word} ${ids.length} mục`, danger: decision === "rejected" }))) return;
    setBusy(true);
    try {
      const r: any = await post("/attendance/bulk-decide", { items: ids.map((id) => ({ kind, id })), decision });
      const ok = (r.results ?? []).filter((x: any) => x.ok).map((x: any) => x.id as number);
      const bad = (r.results ?? []).filter((x: any) => !x.ok);
      hide(ok);
      if (ok.length) toast(`Đã ${word.toLowerCase()} ${ok.length} ${BULK_NOUN[kind]}`, "ok");
      if (bad.length) toast(`${bad.length} mục chưa xử lý được: ${bad[0].message}`, "error");
      onChange();
    } catch { /* toast */ } finally { setBusy(false); }
  };
  /** Ô chọn trên thẻ */
  const box = (id: number, label: string, disabled?: boolean) => (
    <label className="att-pick" title={disabled ? "Mục này cần xử lý riêng" : undefined}>
      <input type="checkbox" checked={pick.has(id)} disabled={disabled} onChange={() => toggle(id)} aria-label={`Chọn ${label}`} />
    </label>
  );
  /** Thanh chọn tất cả + nút duyệt hàng loạt (chỉ hiện khi có từ 2 mục chọn được) */
  const bar = (selectable: number[]) => {
    if (selectable.length < 2) return null;
    const all = selectable.every((i) => pick.has(i));
    const n = [...pick].filter((i) => selectable.includes(i)).length;
    return (
      <div className="att-bulk" data-testid="att-bulk">
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={all} onChange={() => setPick(all ? new Set() : new Set(selectable))} /> <b>{n ? `Đã chọn ${n}` : `Chọn tất cả (${selectable.length})`}</b></label>
        <span className="grow" />
        <Button size="sm" variant="ghost" disabled={!n || busy} onClick={() => run("rejected")}>Từ chối{n ? ` ${n}` : ""}</Button>
        <Button size="sm" loading={busy} disabled={!n} onClick={() => run("approved")}>{approveWord} {n || ""} mục đã chọn</Button>
      </div>
    );
  };
  return { gone, hide, box, bar };
}
const Empty = ({ t }: { t: string }) => <Card className="grid-full"><div className="muted">{t}</div></Card>;

const ALERT_KIND: Record<string, string> = { late_no_checkin: "Chưa vào ca", open_in_2300: "Quên chấm ra", multi_device: "Nhiều thiết bị", far_punch: "Chấm xa cửa hàng", offline_unverified: "Chấm offline chưa xác thực" };

/** C-11: danh sách cảnh báo chấm công (cron ghi) — lọc ngày/loại, đánh dấu đã xem. */
function Alerts({ onChange }: { onChange: () => void }) {
  const [kind, setKind] = useState(""), [status, setStatus] = useState("open"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const l = useAsync(() => get("/attendance/alerts", { status, ...(kind ? { kind } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), limit: 100 }).then((r) => items<any>(r)), [kind, status, from, to]);
  const ack = async (id: number) => { try { await post(`/attendance/alerts/${id}/ack`, {}); toast("Đã đánh dấu đã xem", "ok"); l.reload(); onChange(); } catch { /* toast */ } };
  return (
    <div className="stack" data-testid="hr-alerts">
      <div className="row wrap">
        <Segmented fit value={status} onChange={setStatus} options={[{ v: "open", label: "Chưa xem" }, { v: "acked", label: "Đã xem" }, { v: "all", label: "Tất cả" }]} />
        <Select label="Loại" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Tất cả loại</option>{Object.entries(ALERT_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Input label="Từ ngày" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="Đến ngày" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {l.loading && !l.data ? <SkeletonCardGrid /> : (
        <div className="card-grid">
          {!(l.data ?? []).length && <Empty t="Không có cảnh báo nào." />}
          {l.data!.map((a) => (
            <Card key={a.id}>
              <div className="stack" style={{ gap: 6 }}>
                <div className="row between"><b>{ALERT_KIND[a.kind] ?? a.kind}</b><Badge tone={a.acked ? "info" : "warn"}>{a.acked ? "Đã xem" : "Mới"}</Badge></div>
                <div>{a.message}</div>
                <div className="small muted">{fmtDateTime(a.at)}{a.acked ? ` · ${a.ackedByName ?? ""}${a.ackNote ? `: ${a.ackNote}` : ""}` : ""}</div>
                {!a.acked && <div><Button size="sm" variant="soft" onClick={() => ack(a.id)}>Đánh dấu đã xem</Button></div>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function Punches({ onChange }: { onChange: () => void }) {
  // chờ duyệt (giờ máy không hợp lý) + chấm offline đã tính công ngay nhưng cần xem lại (reviewFlag)
  const l = useAsync(async () => {
    const [a, b] = await Promise.all([get("/attendance/punches", { status: "pending", limit: 100 }), get("/attendance/punches", { reviewFlag: 1, limit: 100 })]);
    return [...items<any>(a), ...items<any>(b)];
  }, []);
  const bk = useBulk("punch", onChange, "Xác nhận");
  if (l.loading && !l.data) return <SkeletonCardGrid />;
  const list = (l.data ?? []).filter((p) => !bk.gone.has(p.id));
  return (
    <div className="stack" data-testid="pending-punches">
      <div className="hint">Chấm công offline (mất mạng) được tính công theo giờ máy nhân viên nếu hợp lý và hiện ở đây để quản lý xem lại; bạn có thể xác nhận hoặc từ chối (từ chối sẽ không tính công).</div>
      {bk.bar(list.map((p) => p.id))}
      <div className="card-grid">
      {!list.length && <Empty t="Không có lần chấm công nào cần xem lại." />}
      {list.map((p) => (
        <Card key={p.id}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row between"><span className="row">{list.length > 1 && bk.box(p.id, `${p.employeeName} ${KIND[p.kind]}`)}<b>{p.employeeName} · {KIND[p.kind]}</b></span><span className="row">{p.reviewFlag && <Badge tone="info">Đã tính công</Badge>}<Badge tone="warn">{PUNCH_METHOD[p.method] ?? p.method}</Badge></span></div>
            <div className="small">Giờ máy khách: {fmtDateTime(p.clientAt)} · giờ nhận: {fmtDateTime(p.serverAt)}{p.reviewFlag ? ` · tính công theo ${fmtDateTime(p.effectiveAt)}` : ""}</div>
            {p.note && p.method === "offline" && <div className="small" style={{ color: "var(--warn, #b45309)" }}>{p.note}</div>}
            {p.distanceM != null && <div className="small muted">Cách cửa hàng {p.distanceM} m{p.accuracyM != null ? `, sai số GPS ${Math.round(p.accuracyM)} m` : ""}</div>}
            <Decide onDecide={async (d, note) => { await post(`/attendance/punches/${p.id}/decide`, { decision: d, note }); toast(d === "approved" ? "Đã xác nhận" : "Đã từ chối", "ok"); bk.hide([p.id]); onChange(); }} approveLabel="Xác nhận" />
          </div>
        </Card>
      ))}
      </div>
    </div>
  );
}

function Corrections({ onChange }: { onChange: () => void }) {
  const l = useAsync(() => get("/attendance/corrections", { status: "pending", limit: 100 }).then((r) => items<any>(r)), []);
  const bk = useBulk("correction", onChange);
  if (l.loading && !l.data) return <SkeletonCardGrid />;
  const list = (l.data ?? []).filter((r) => !bk.gone.has(r.id));
  return (
    <div className="stack" data-testid="pending-corrections">
      {bk.bar(list.filter((r) => r.kind && r.requestedAt).map((r) => r.id))}
      <div className="card-grid">
      {!list.length && <Empty t="Không có yêu cầu bổ sung công nào chờ duyệt." />}
      {list.map((r) => {
        const incomplete = !r.kind || !r.requestedAt;
        return (
          <Card key={r.id}>
            <div className="stack" style={{ gap: 6 }}>
              <div className="row between"><span className="row">{list.length > 1 && bk.box(r.id, r.employeeName, incomplete)}<b>{r.employeeName}</b></span><Badge tone="warn">{CORR_TYPE[r.type] ?? r.type}</Badge></div>
              <div className="small">Ngày {dmy(r.workDate)} · đề nghị {r.kind ? KIND[r.kind] : "?"} lúc {r.requestedAt ? fmtDateTime(r.requestedAt) : "—"}</div>
              <div className="small muted">Lý do: {r.reason}</div>
              {incomplete && <div className="small" style={{ color: "var(--danger)" }}>Yêu cầu thiếu loại vào/ra hoặc giờ — chỉ có thể từ chối và nhờ nhân viên gửi lại.</div>}
              <Decide disabled={incomplete} onDecide={async (d, note) => { await post(`/attendance/corrections/${r.id}/decide`, { decision: d, note }); toast(d === "approved" ? "Đã duyệt, đã tạo bản ghi chấm công" : "Đã từ chối", "ok"); bk.hide([r.id]); onChange(); }} />
            </div>
          </Card>
        );
      })}
      </div>
    </div>
  );
}

function Leaves({ onChange }: { onChange: () => void }) {
  const lt = useLeaveTypes(true);
  const l = useAsync(() => get("/leave-requests", { status: "pending", limit: 100 }).then((r) => items<any>(r)), []);
  const [over, setOver] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [exReason, setExReason] = useState("");
  const bk = useBulk("leave", onChange);
  if (l.loading && !l.data) return <SkeletonCardGrid />;
  const list = (l.data ?? []).filter((r) => !bk.gone.has(r.id));
  const done = (t: string, id: number) => { toast(t, "ok"); bk.hide([id]); onChange(); };
  return (
    <div className="stack" data-testid="pending-leaves">
      {bk.bar(list.filter((r) => !r.overBalance).map((r) => r.id))}
      <div className="card-grid">
      {!list.length && <Empty t="Không có đơn nghỉ nào chờ duyệt." />}
      {list.map((r) => (
        <Card key={r.id}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row between"><span className="row">{list.length > 1 && bk.box(r.id, r.employeeName, r.overBalance)}<b>{r.employeeName}</b></span><span className="row">{r.overBalance && <Badge tone="danger">Vượt số dư phép</Badge>}<Badge>{lt.label(r.leaveTypeCode)}</Badge></span></div>
            <div className="small">{dmy(r.fromDate)}{r.toDate !== r.fromDate ? ` – ${dmy(r.toDate)}` : ""} · {days10(r.daysX10)} ngày{r.halfDay ? " (nửa ngày)" : ""}</div>
            {r.reason && <div className="small muted">Lý do: {r.reason}</div>}
            {r.overBalance && <div className="small" style={{ color: "var(--danger)" }}>Đơn vượt số ngày phép còn lại. Duyệt sẽ là ngoại lệ và được ghi vào nhật ký.</div>}
            <Decide approveLabel={r.overBalance ? "Duyệt ngoại lệ…" : "Duyệt"} onDecide={async (d, note) => {
              if (d === "approved" && r.overBalance) { setOver(r); return; }
              try { await post(`/leave-requests/${r.id}/decide`, { decision: d, note }, { silent: true }); done(d === "approved" ? "Đã duyệt đơn nghỉ" : "Đã từ chối", r.id); }
              catch (e) { if (e instanceof ApiError && e.code === "over_balance") { setExReason(""); setOver(r); } else { toast((e as Error).message, "error"); throw e; } }
            }} />
          </div>
        </Card>
      ))}
      </div>
      {over && (
        <Confirm title="Duyệt vượt số dư phép" confirmLabel="Duyệt ngoại lệ" busy={busy} disabled={exReason.trim().length < 3} onClose={() => setOver(null)}
          onConfirm={async () => { setBusy(true); try { await post(`/leave-requests/${over.id}/decide`, { decision: "approved", allowOverBalance: true, exceptionReason: exReason.trim() }); const id = over.id; setOver(null); done("Đã duyệt ngoại lệ", id); } catch { /* toast */ } finally { setBusy(false); } }}>
          <Banner><b>{over.employeeName}</b> xin nghỉ {days10(over.daysX10)} ngày, vượt số dư phép năm còn lại. Bạn xác nhận duyệt ngoại lệ?</Banner>
          <TextArea label="Lý do ngoại lệ (bắt buộc)" rows={2} value={exReason} onChange={(e) => setExReason(e.target.value)} />
        </Confirm>
      )}
    </div>
  );
}

function Overtime({ onChange }: { onChange: () => void }) {
  const l = useAsync(() => get("/overtime-requests", { status: "pending" }).then((r) => items<any>(r)), []);
  const emps = useAsync(() => get("/employees", { status: "active", limit: 200 }).then((r) => items<any>(r)), []);
  const [add, setAdd] = useState(false);
  const bk = useBulk("overtime", onChange);
  if (l.loading && !l.data) return <SkeletonCardGrid />;
  const list = (l.data ?? []).filter((r) => !bk.gone.has(r.id));
  return (
    <div className="stack" data-testid="pending-ot">
      <div className="row between"><div className="hint">Chỉ phần tăng ca đã duyệt mới được tính lương.</div><Button size="sm" variant="soft" onClick={() => setAdd(true)}>+ Ghi nhận tăng ca</Button></div>
      {bk.bar(list.map((r) => r.id))}
      <div className="card-grid">
      {!list.length && <Empty t="Không có yêu cầu tăng ca nào chờ duyệt." />}
      {list.map((r) => (
        <Card key={r.id}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row between"><span className="row">{list.length > 1 && bk.box(r.id, r.employeeName)}<b>{r.employeeName}</b></span><Badge tone="warn">{hm(r.minutes)} tăng ca</Badge></div>
            <div className="small">Ngày {dmy(r.workDate)}{r.reason ? ` · ${r.reason}` : ""}</div>
            <Decide onDecide={async (d, note) => { await post(`/overtime-requests/${r.id}/decide`, { decision: d, note }); toast(d === "approved" ? "Đã duyệt tăng ca" : "Đã từ chối", "ok"); bk.hide([r.id]); onChange(); }} />
          </div>
        </Card>
      ))}
      </div>
      {add && <OtForm emps={emps.data ?? []} onClose={() => setAdd(false)} onSaved={() => { setAdd(false); toast("Đã ghi nhận tăng ca", "ok"); }} />}
    </div>
  );
}
function OtForm({ emps, onClose, onSaved }: { emps: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ employeeId: emps[0]?.id ?? 0, workDate: todayVN(), hours: 1, reason: "" }), [busy, setBusy] = useState(false);
  useEffect(() => { setF((p) => (p.employeeId || !emps.length ? p : { ...p, employeeId: emps[0].id })); }, [emps]); // danh sách NV tải sau khi mở form
  return (
    <Sheet open onClose={onClose} title="Ghi nhận tăng ca (đã xác nhận)" footer={<Button block loading={busy} disabled={!f.employeeId || f.hours <= 0} onClick={async () => {
      setBusy(true); try { await post("/overtime-requests", { employeeId: Number(f.employeeId), workDate: f.workDate, minutes: Math.round(f.hours * 60), reason: f.reason.trim() || undefined }); onSaved(); } catch { /* toast */ } finally { setBusy(false); }
    }}>Ghi nhận</Button>}>
      <div className="stack">
        <Select label="Nhân viên" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: Number(e.target.value) })}>{emps.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}</Select>
        <Input label="Ngày" type="date" value={f.workDate} onChange={(e) => setF({ ...f, workDate: e.target.value })} />
        <DecInput label="Số giờ" value={f.hours} onChange={(n) => setF({ ...f, hours: n })} />
        <Input label="Lý do" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
    </Sheet>
  );
}

function Devices({ onChange }: { onChange: () => void }) {
  const l = useAsync(() => get("/devices/requests", { status: "pending" }).then((r) => items<any>(r)), []);
  if (l.loading && !l.data) return <SkeletonCardGrid />;
  return (
    <div className="stack" data-testid="pending-devices">
      <div className="hint">Mỗi nhân viên chỉ chấm công trên một điện thoại đã đăng ký. Duyệt thiết bị mới sẽ thu hồi thiết bị cũ.</div>
      <div className="card-grid">
      {!(l.data ?? []).length && <Empty t="Không có yêu cầu đổi thiết bị nào." />}
      {l.data!.map((r) => (
        <Card key={r.id}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row between"><b>{r.fullName}</b><span className="muted small">{r.username}</span></div>
            <div className="small muted truncate">{r.label || "Thiết bị không rõ"} · gửi {fmtDateTime(r.createdAt)}</div>
            <Decide approveLabel="Cho phép thiết bị" onDecide={async (d, note) => { await post(`/devices/requests/${r.id}/decide`, { decision: d, note }); toast(d === "approved" ? "Đã duyệt thiết bị" : "Đã từ chối", "ok"); l.reload(); onChange(); }} />
          </div>
        </Card>
      ))}
      </div>
    </div>
  );
}

function Log() {
  const [range, setRange] = useState<DateRange>(() => rangeOf("7d"));
  const [emp, setEmp] = useState(""), [status, setStatus] = useState("");
  const emps = useAsync(() => get("/employees", { limit: 200 }).then((r) => items<any>(r)), []);
  const l = useAsync(() => get("/attendance/punches", { employeeId: emp, from: range.from, to: range.to, status, limit: 200 }).then((r) => items<any>(r)), [emp, range.from, range.to, status]);
  const rows = l.data ?? [];
  return (
    <div className="stack">
      <FilterBar dirty={!!(emp || status)} onReset={() => { setEmp(""); setStatus(""); }} activeCount={[emp, status].filter(Boolean).length} advanced={<>
        <FilterSelect label="Nhân viên" value={emp} onChange={setEmp} options={(emps.data ?? []).map((e) => ({ v: String(e.id), label: e.fullName }))} />
        <FilterSelect label="Trạng thái" value={status} onChange={setStatus} options={Object.entries(PUNCH_STATUS).map(([v, label]) => ({ v, label }))} />
      </>}>
        <DateRangeFilter value={range} onChange={setRange} presets={["today", "yesterday", "7d", "month", "lastMonth", "custom"]} />
        <span style={{ marginLeft: "auto" }}><ExportButton filename={`cham-cong-${range.from}_${range.to}`} rows={rows} columns={[{ label: "Giờ máy chủ", value: (r: any) => fmtDateTime(r.serverAt) }, { label: "Nhân viên", value: (r: any) => r.employeeName }, { label: "Loại", value: (r: any) => KIND[r.kind] }, { label: "Cách chấm", value: (r: any) => PUNCH_METHOD[r.method] ?? r.method }, { label: "Khoảng cách (m)", value: (r: any) => r.distanceM }, { label: "Trạng thái", value: (r: any) => PUNCH_STATUS[r.status] ?? r.status }, { label: "Ghi chú", value: (r: any) => r.note }]} /></span>
      </FilterBar>
      {(
        <DataTable<any> loading={l.loading} rows={rows} rowKey={(r) => r.id} pageSize={50} footer={`${rows.length} lần chấm công`}
          emptyState={<EmptyState title="Không có lần chấm công trong bộ lọc" action={<Button variant="ghost" onClick={() => setRange(rangeOf("month"))}>Xem tháng này</Button>} />}
          cols={[
            { key: "t", label: "Giờ máy chủ", sort: (r) => r.serverAt, render: (r) => <span className="nw">{fmtDateTime(r.serverAt)}</span> },
            { key: "e", label: "Nhân viên", title: true, sort: (r) => r.employeeName, render: (r) => <b>{r.employeeName}</b> },
            { key: "k", label: "Loại", render: (r) => KIND[r.kind] },
            { key: "m", label: "Cách chấm", render: (r) => PUNCH_METHOD[r.method] ?? r.method },
            { key: "d", label: "Khoảng cách", hideMobile: true, num: true, sort: (r) => r.distanceM, render: (r) => (r.distanceM != null ? `${r.distanceM} m` : "—") },
            { key: "s", label: "Trạng thái", render: (r) => <Badge tone={r.status === "accepted" ? "ok" : r.status === "pending" ? "warn" : "danger"}>{PUNCH_STATUS[r.status] ?? r.status}</Badge> },
            { key: "n", label: "Ghi chú", hideMobile: true, render: (r) => r.note ?? "" },
          ]} />
      )}
    </div>
  );
}
