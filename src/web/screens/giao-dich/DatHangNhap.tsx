// M4 Đặt hàng nhập (PO): danh sách + chi tiết (hàng đặt, phiếu nhập & hoá đơn mua, đặt cọc, lịch sử) + tạo/sửa nháp + phản hồi NCC + nhận hàng + sao chép; tab Phần thiếu.
import { useEffect, useMemo, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Plus, Trash2, Copy, Printer, Wallet, PackageCheck, Send, X } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { downloadFile } from "../../download";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { loadCatalog, type Prod } from "./catalog";
import NhanHangPo from "./NhanHangPo";
import { MessageSheet } from "../../components/MessageSheet";
import { poMessage } from "../../lib/message-templates";
import { Check as Chk, Col, dmy, FilterGroup, ListScreen, Money, Note, Pick, useCompact, vnd } from "./kit";

type Row = Record<string, any>;
export const PO_STATUS: Record<string, [string, "success" | "warning" | "error" | "neutral" | "info"]> = {
  draft: ["Nháp", "neutral"], pending_approval: ["Chờ chủ duyệt", "warning"], sent: ["Đã gửi, chờ NCC", "warning"], supplier_proposed: ["NCC đề xuất sửa", "warning"], confirmed: ["NCC đã xác nhận", "info"],
  partially_received: ["Nhận một phần", "info"], received: ["Đã nhận đủ", "success"], rejected: ["NCC từ chối", "error"], cancelled: ["Đã huỷ", "neutral"], closed: ["Đã đóng", "neutral"],
};
const PoBadge = ({ s }: { s: string }) => <Badge variant={PO_STATUS[s]?.[1] ?? "neutral"} label={PO_STATUS[s]?.[0] ?? s} />;
const HISTORY: Record<string, string> = {
  "po.create": "Tạo PO", "po.update": "Sửa PO nháp", "po.approve": "Duyệt & gửi NCC", "po.request_approval": "Gửi chủ duyệt", "po.approval_rejected": "Chủ từ chối duyệt", "po.cancel": "Huỷ PO", "po.close": "Đóng PO",
  "po.supplier_confirm": "NCC xác nhận", "po.supplier_propose": "NCC đề xuất sửa", "po.supplier_reject": "NCC từ chối", "po.proposal_accept": "Chấp nhận đề xuất", "po.proposal_reject": "Từ chối đề xuất", "po.receive": "Nhận hàng", "po.deposit": "Đặt cọc", "po.cutoff_now.create": "Chốt ngay từ phần thiếu", "po.cutoff.create": "Chốt đêm tạo PO", "po.recalc.cancel": "Huỷ do tính lại phần thiếu", "po.cutoff.update": "Chốt đêm cập nhật PO", "po.cutoff_now.update": "Chốt ngay cập nhật PO", "po.recalc.create": "Tính lại tạo PO", "po.recalc.update": "Tính lại cập nhật PO",
};
const q3 = (m: number) => (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
const ymdVn = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- hộp thoại lý do / phản hồi NCC / cọc
export function ReasonDialog({ title, confirm, danger, onClose, onSubmit, hint }: { title: string; confirm: string; danger?: boolean; hint?: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={460} purpose="form">
      <DialogHeader title={title} onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        {hint ? <Banner status="info" title={hint} /> : null}
        <TextArea label="Lý do" value={reason} onChange={setReason} rows={3} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label={confirm} variant={danger ? "destructive" : "primary"} isLoading={busy} isDisabled={reason.trim().length < 3} onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); } catch { /* toast */ } finally { setBusy(false); } }} /></HStack>
      </VStack>
    </Dialog>
  );
}

function RespondDialog({ po, onClose, onDone }: { po: Row; onClose: () => void; onDone: () => void }) {
  const costVisible = useCan()("prices.view_cost");
  const [action, setAction] = useState("confirm");
  const [date, setDate] = useState<string | undefined>(po.expectedDate ?? undefined);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries(po.lines.map((l: Row) => [l.id, l.qtyMilli / 1000])));
  const [cost, setCost] = useState<Record<number, number>>(() => Object.fromEntries(po.lines.map((l: Row) => [l.id, l.unitCost ?? 0])));
  const [busy, setBusy] = useState(false);
  const changed = (l: Row) => Math.round((qty[l.id] ?? 0) * 1000) !== l.qtyMilli || (costVisible && (cost[l.id] ?? 0) !== (l.unitCost ?? 0));
  const valid = action === "reject" ? note.trim().length >= 3 : action === "propose" ? (date !== (po.expectedDate ?? undefined) || po.lines.some(changed)) : true;
  const submit = async () => {
    setBusy(true);
    try {
      const lines = action === "propose" ? po.lines.filter(changed).map((l: Row) => ({ lineId: l.id, qtyMilli: Math.round((qty[l.id] ?? 0) * 1000), ...(costVisible ? { unitCost: cost[l.id] ?? 0 } : {}) })) : undefined;
      await post(`/purchase-orders/${po.id}/supplier-response`, { action, version: po.version, expectedDate: date || null, note: note.trim() || null, ...(lines ? { lines } : {}) }, { silent: true });
      toast(action === "confirm" ? "Đã ghi nhận NCC xác nhận" : action === "propose" ? "Đã ghi nhận đề xuất của NCC" : "Đã ghi nhận NCC từ chối", "ok"); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không ghi nhận được", "error"); } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={560} purpose="form">
      <DialogHeader title={`NCC phản hồi ${po.code}`} onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        <Banner status="info" title="Dùng khi NCC trả lời qua điện thoại / Zalo. Khi NCC dùng cổng, phản hồi tự vào đây." />
        <SegmentedControl label="Phản hồi" value={action} onChange={setAction} size="sm"><SegmentedControlItem value="confirm" label="Xác nhận đủ" /><SegmentedControlItem value="propose" label="Đề xuất sửa" /><SegmentedControlItem value="reject" label="Từ chối" /></SegmentedControl>
        {action !== "reject" ? <DateInput label="Ngày giao" value={date as any} onChange={setDate} hasClear /> : null}
        {action === "propose" ? po.lines.map((l: Row) => (
          <HStack key={l.id} gap={2} vAlign="end" wrap="wrap"><StackItem size="fill"><Text weight="semibold">{l.productName}</Text><Note>đặt {q3(l.qtyMilli)} {l.baseUnit}</Note></StackItem>
            <NumberInput label="SL NCC giao" size="sm" step={0.5} value={qty[l.id] ?? 0} onChange={(v) => setQty((x) => ({ ...x, [l.id]: v }))} />
            {costVisible ? <NumberInput label="Giá" size="sm" isIntegerOnly value={cost[l.id] ?? 0} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => setCost((x) => ({ ...x, [l.id]: v }))} /> : null}</HStack>
        )) : null}
        <TextArea label={action === "reject" ? "Lý do NCC từ chối" : "Ghi chú của NCC"} value={note} onChange={setNote} rows={2} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label="Ghi nhận" variant="primary" isLoading={busy} isDisabled={!valid} onClick={() => void submit()} /></HStack>
      </VStack>
    </Dialog>
  );
}

function DepositDialog({ po, deposited, onClose, onDone }: { po: Row; deposited: number; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(Math.max(po.total - deposited, 0));
  const [method, setMethod] = useState("cash");
  const [fund, setFund] = useState("");
  const [funds, setFunds] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get("/purchase-funds", undefined, { silent: true }).then((r) => { const l = items<Row>(r); setFunds(l); setFund(String(l[0]?.id ?? "")); }).catch(() => {}); }, []);
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={440} purpose="form">
      <DialogHeader title={`Đặt cọc ${po.code}`} subtitle={`Giá trị PO ${vnd(po.total)} · đã cọc ${vnd(deposited)}`} onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        <Banner status="info" title="Tiền cọc ghi phiếu chi trả trước; khi nhận hàng tự gạch vào hoá đơn mua." />
        <NumberInput label="Số tiền cọc" isIntegerOnly min={1} value={amount} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setAmount} units="₫" />
        <Pick label="Hình thức" value={method} onChange={(v) => setMethod(v || "cash")} options={[{ value: "cash", label: "Tiền mặt" }, { value: "transfer", label: "Chuyển khoản" }]} />
        <Pick label="Quỹ" value={fund} onChange={setFund} options={funds.map((f) => ({ value: String(f.id), label: f.name }))} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label="Ghi phiếu chi cọc" variant="primary" isLoading={busy} isDisabled={!fund || amount <= 0} onClick={async () => {
          setBusy(true); try { await post(`/purchase-orders/${po.id}/deposit`, { amount, method, fundId: Number(fund) }); toast("Đã ghi tiền cọc", "ok"); onDone(); } catch { /* toast */ } finally { setBusy(false); }
        }} /></HStack>
      </VStack>
    </Dialog>
  );
}

// ---------------------------------------------------------------- tạo / sửa PO nháp
type FLine = { key: string; productId: number; name: string; baseUnit: string; units: { unit: string; factorMilli: number }[]; unit: string; qty: number; unitCost: number | null };
export function PoEditor({ po, preset, onClose, onSaved }: { po?: Row; preset?: { supplierId: number; lines: FLine[] }; onClose: () => void; onSaved: (id: number) => void }) {
  const costVisible = useCan()("prices.view_cost");
  const [supplierId, setSupplierId] = useState<string>(po ? String(po.supplierId) : preset ? String(preset.supplierId) : "");
  const [sups, setSups] = useState<Row[]>([]);
  const [catalog, setCatalog] = useState<Prod[]>([]);
  const [q, setQ] = useState("");
  const [date, setDate] = useState<string | undefined>(po?.expectedDate ?? undefined);
  const [note, setNote] = useState<string>(po?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<FLine[]>(() => po ? po.lines.map((l: Row) => ({ key: String(l.id), productId: l.productId, name: l.productName, baseUnit: l.baseUnit, units: [], unit: l.orderUnit, qty: l.orderQty, unitCost: l.unitCost })) : preset?.lines ?? []);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); loadCatalog().then((c) => setCatalog(c.products)).catch(() => {}); }, []);
  const sug = q.trim() ? catalog.filter((p) => (p.name + " " + p.sku).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : [];
  const set = (k: string, patch: Partial<FLine>) => setLines((x) => x.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const add = (p: Prod) => { setQ(""); if (lines.some((l) => l.productId === p.id)) return toast("Mặt hàng đã có trong PO", "error"); setLines((x) => [...x, { key: `n${p.id}`, productId: p.id, name: p.name, baseUnit: p.baseUnit, units: p.units ?? [], unit: p.baseUnit, qty: 1, unitCost: null }]); };
  const total = useMemo(() => lines.reduce((s, l) => { const f = l.unit === l.baseUnit ? 1000 : l.units.find((u) => u.unit === l.unit)?.factorMilli ?? 1000; return s + (l.unitCost == null ? 0 : Math.round((Math.round(l.qty * f) * l.unitCost) / 1000)); }, 0), [lines]);
  const save = async () => {
    setBusy(true);
    try {
      const payload = lines.map((l) => ({ productId: l.productId, qty: l.qty, unit: l.unit, ...(costVisible && l.unitCost != null ? { unitCost: l.unitCost } : {}) }));
      if (po) { await put(`/purchase-orders/${po.id}`, { version: po.version, expectedDate: date || null, note: note.trim() || null, lines: payload }); toast("Đã lưu PO nháp", "ok"); onSaved(po.id); }
      else { const r = await post("/purchase-orders", { supplierId: Number(supplierId), expectedDate: date || null, note: note.trim() || null, lines: payload }); toast(`Đã tạo ${r.code}`, "ok"); onSaved(r.id); }
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={720} purpose="form">
      <DialogHeader title={po ? `Sửa ${po.code}` : "Tạo đơn đặt NCC"} onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        {po ? <Text weight="semibold">{po.supplierName}</Text> : <Pick label="Nhà cung cấp" hasSearch value={supplierId} onChange={setSupplierId} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} placeholder="Chọn nhà cung cấp" />}
        <DateInput label="Ngày giao dự kiến" value={date as any} onChange={setDate} hasClear />
        <TextInput label="Thêm mặt hàng" placeholder="Gõ tên hoặc mã hàng" value={q} onChange={setQ} hasClear />
        {sug.length ? <VStack gap={1}>{sug.map((p) => <Button key={p.id} variant="ghost" size="sm" label={`${p.name} · ${p.sku}`} onClick={() => add(p)} />)}</VStack> : null}
        {lines.map((l) => (
          <HStack key={l.key} gap={2} vAlign="end" wrap="wrap">
            <StackItem size="fill"><Text weight="semibold">{l.name}</Text></StackItem>
            <NumberInput label="Số lượng" size="sm" step={0.5} min={0} value={l.qty} onChange={(v) => set(l.key, { qty: v })} />
            <Pick label="Đơn vị" size="sm" value={l.unit} onChange={(v) => set(l.key, { unit: v || l.baseUnit })} options={[l.baseUnit, ...l.units.map((u) => u.unit).filter((u) => u !== l.baseUnit)].map((u) => ({ value: u, label: u }))} />
            {costVisible ? <NumberInput label={`Giá / ${l.baseUnit}`} size="sm" isIntegerOnly value={l.unitCost ?? 0} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => set(l.key, { unitCost: v || null })} /> : null}
            <IconButton label={`Bỏ ${l.name}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} />
          </HStack>))}
        {costVisible && lines.length ? <HStack><StackItem size="fill"><Text weight="semibold">Tạm tính</Text></StackItem><Text weight="semibold" hasTabularNumbers>{vnd(total)}</Text></HStack> : null}
        <TextArea label="Ghi chú" value={note} onChange={setNote} rows={2} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label={po ? "Lưu" : "Tạo PO nháp"} variant="primary" isLoading={busy} isDisabled={(!po && !supplierId) || !lines.length || lines.some((l) => !(l.qty > 0))} onClick={() => void save()} /></HStack>
      </VStack>
    </Dialog>
  );
}

// ---------------------------------------------------------------- chi tiết PO
type Mode = "msg" | "" | "edit" | "respond" | "reject_proposal" | "cancel" | "close" | "receive" | "deposit";
function PoDetail({ r, reload }: { r: Row; reload: () => void }) {
  const can = useCan();
  const costVisible = can("prices.view_cost");
  const [po, setPo] = useState<any>(null);
  const [deps, setDeps] = useState<Row[]>([]);
  const [mode, setMode] = useState<Mode>("");
  const [busy, setBusy] = useState("");
  const load = () => {
    get(`/purchase-orders/${r.id}`).then(setPo).catch(() => setPo(false));
    if (can("debt.view")) get(`/purchase-orders/${r.id}/deposits`, undefined, { silent: true }).then((x) => setDeps(items<Row>(x))).catch(() => {});
  };
  useEffect(load, [r.id]); // eslint-disable-line
  if (po == null) return <VStack padding={3}><Note>Đang tải chi tiết…</Note></VStack>;
  if (po === false) return <VStack padding={3}><Banner status="error" title="Không tải được PO" /></VStack>;
  const done = () => { setMode(""); load(); reload(); };
  const call = async (path: string, body: unknown, ok: string) => {
    setBusy(path);
    try { const x = await post(`/purchase-orders/${r.id}/${path}`, body); toast(x?.result === "pending_approval" ? "Đã gửi chủ duyệt (PO vượt ngưỡng)" : ok, "ok"); done(); } catch { /* toast */ } finally { setBusy(""); }
  };
  const canApprove = can("purchasing.approve");
  const deposited = deps.reduce((s, d) => s + d.amount, 0);
  return (
    <VStack gap={3} padding={3}>
      {po.status === "pending_approval" ? <Banner status="info" title="PO vượt ngưỡng duyệt của quản lý — đang chờ chủ duyệt." /> : null}
      {po.status === "supplier_proposed" ? <Banner status="warning" title={`NCC đề xuất sửa${po.supplierNote ? `: “${po.supplierNote}”` : ""}`} description="Xem cột NCC đề xuất rồi chấp nhận hoặc từ chối." /> : null}
      {po.status === "rejected" ? <Banner status="error" title={`NCC từ chối: ${po.rejectReason}`} /> : null}
      <MetadataList columns={3} label={{ position: "top" }}>
        <MetadataListItem label="Nhà cung cấp">{po.supplierName}{po.supplierPhone ? ` · ${po.supplierPhone}` : ""}</MetadataListItem>
        <MetadataListItem label="Giao dự kiến">{po.expectedDate ? dmy(po.expectedDate) : "chưa có"}{po.proposedExpectedDate ? ` · NCC đề xuất ${dmy(po.proposedExpectedDate)}` : ""}</MetadataListItem>
        <MetadataListItem label="Nguồn">{po.source === "nightly" ? `Chốt đêm ${dmy(po.cutoffDay)}` : "Tạo tay"} · {po.createdByName ?? ""}</MetadataListItem>
        {po.note ? <MetadataListItem label="Ghi chú">{po.note}</MetadataListItem> : null}
        {deposited ? <MetadataListItem label="Đã đặt cọc">{vnd(deposited)}</MetadataListItem> : null}
      </MetadataList>
      <Table<Row> data={po.lines} idKey="id" density="compact" dividers="rows" verticalAlign="middle" columns={[
        { key: "n", header: "Hàng", width: proportional(2, { minWidth: 130 }), renderCell: (l) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{l.productName}</Text>{l.sources?.length ? <Note>phủ {l.sources.map((s: Row) => s.orderCode).join(", ")}</Note> : null}</VStack> },
        { key: "q", header: "Đặt", width: pixel(110), align: "end", renderCell: (l) => <Text hasTabularNumbers>{q3(l.qtyMilli)} {l.baseUnit}</Text> },
        { key: "c", header: "Chốt / NCC đề xuất", width: pixel(150), align: "end", renderCell: (l) => l.proposedQtyMilli != null && po.status === "supplier_proposed" ? <Badge variant="warning" label={`NCC ${q3(l.proposedQtyMilli)}`} /> : <Text hasTabularNumbers>{l.confirmedQtyMilli != null ? q3(l.confirmedQtyMilli) : "—"}</Text> },
        { key: "r", header: "Đã nhận", width: pixel(100), align: "end", renderCell: (l) => <Text hasTabularNumbers>{q3(l.receivedMilli)}</Text> },
        ...(costVisible ? [{ key: "g", header: "Giá đặt", width: pixel(110), align: "end" as const, renderCell: (l: Row) => l.unitCost == null ? <Badge variant="warning" label="Chưa có giá" /> : <Money n={l.unitCost} /> }] : []),
      ]} />
      {costVisible ? <HStack><StackItem size="fill"><Text weight="semibold">Tổng cộng</Text></StackItem><Money n={po.total} bold /></HStack> : null}
      {po.stockDocs.length || po.bills.length ? <VStack gap={1}><Text type="label" weight="semibold">Phiếu nhập & hoá đơn mua</Text>
        {po.stockDocs.map((x: Row) => <Text key={x.id} size="sm">Phiếu nhập {x.code} · {dmy(x.postedAt)}{costVisible && x.totalAmount != null ? ` · ${vnd(x.totalAmount)}` : ""}</Text>)}
        {po.bills.map((b: Row) => <HStack key={b.id} gap={2}><Text size="sm">Hoá đơn mua {b.code} · {vnd(b.total)}</Text><Badge variant={b.provisional ? "warning" : "success"} label={b.provisional ? "Tạm tính" : "Đã chốt"} /></HStack>)}</VStack> : null}
      <VStack gap={1}><Text type="label" weight="semibold">Lịch sử</Text>{po.history.map((h: Row, i: number) => <Text key={i} size="sm" color="secondary">{dmy(h.at)} · {HISTORY[h.action] ?? h.action} · {h.by ?? "Hệ thống"}{h.reason ? ` · ${h.reason}` : ""}</Text>)}</VStack>
      <HStack gap={2} wrap="wrap">
        <Button label="Gửi tin nhắn" data-testid="msg-open" variant="secondary" size="sm" onClick={() => setMode("msg")} />
        <Button label="PDF" icon={<Icon icon={Printer} />} variant="secondary" size="sm" onClick={() => void downloadFile(`/purchase-orders/${r.id}/pdf`, {}, `${po.code}.pdf`)} />
        {po.status === "draft" && can("purchasing.write") ? <Button label="Sửa nháp" variant="secondary" size="sm" onClick={() => setMode("edit")} /> : null}
        {(po.status === "draft" || po.status === "pending_approval") && canApprove && (po.status === "draft" || can("purchasing.approve_high")) ? <Button label="Duyệt & gửi NCC" icon={<Icon icon={Send} />} variant="primary" size="sm" isLoading={busy === "approve"} onClick={() => void call("approve", { version: po.version }, "Đã duyệt và gửi NCC")} /> : null}
        {po.status === "sent" && canApprove ? <Button label="Ghi nhận NCC phản hồi" variant="primary" size="sm" onClick={() => setMode("respond")} /> : null}
        {po.status === "supplier_proposed" && canApprove ? <><Button label="Chấp nhận đề xuất" variant="primary" size="sm" isLoading={busy === "proposal/accept"} onClick={() => void call("proposal/accept", { version: po.version }, "Đã chấp nhận đề xuất của NCC")} /><Button label="Từ chối đề xuất" variant="secondary" size="sm" onClick={() => setMode("reject_proposal")} /></> : null}
        {["confirmed", "partially_received"].includes(po.status) && can("purchasing.write") && can("inventory.write") ? <Button label="Nhận hàng" icon={<Icon icon={PackageCheck} />} variant="primary" size="sm" onClick={() => setMode("receive")} /> : null}
        {["sent", "supplier_proposed", "confirmed", "partially_received"].includes(po.status) && can("purchasing.approve") && can("debt.write") ? <Button label="Đặt cọc" icon={<Icon icon={Wallet} />} variant="secondary" size="sm" onClick={() => setMode("deposit")} /> : null}
        {po.status === "partially_received" && canApprove ? <Button label="Đóng PO (thiếu hàng)" variant="secondary" size="sm" onClick={() => setMode("close")} /> : null}
        {can("purchasing.write") ? <Button label="Sao chép" icon={<Icon icon={Copy} />} variant="ghost" size="sm" onClick={async () => { try { const c = await post(`/purchase-orders/${r.id}/copy`); toast("Đã tạo PO nháp từ bản sao", "ok"); reload(); navigate(`/purchase-orders?open=${c.id}`); } catch { /* toast */ } }} /> : null}
        {["draft", "pending_approval", "sent", "supplier_proposed", "confirmed"].includes(po.status) && (po.status === "draft" ? can("purchasing.write") : canApprove) ? <Button label="Huỷ PO" icon={<Icon icon={X} />} variant="destructive" size="sm" onClick={() => setMode("cancel")} /> : null}
      </HStack>
      {mode === "msg" ? <MessageSheet open onClose={() => setMode("")} title={`Gửi tin nhắn — ${po.code}`} shareTitle={`Đặt hàng ${po.code}`} toggle={costVisible ? { label: "Kèm giá nhập" } : undefined} build={(shop, on) => poMessage(po, { allowCost: costVisible, withPrice: on, shop })} /> : null}
      {mode === "edit" ? <PoEditor po={po} onClose={() => setMode("")} onSaved={done} /> : null}
      {mode === "respond" ? <RespondDialog po={po} onClose={() => setMode("")} onDone={done} /> : null}
      {mode === "deposit" ? <DepositDialog po={po} deposited={deposited} onClose={() => setMode("")} onDone={done} /> : null}
      {mode === "receive" ? <NhanHangPo poId={r.id} onClose={() => setMode("")} onDone={() => { load(); reload(); }} /> : null}
      {mode === "reject_proposal" ? <ReasonDialog title="Từ chối đề xuất của NCC" confirm="Từ chối đề xuất" onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/purchase-orders/${r.id}/proposal/reject`, { version: po.version, reason }); toast("Đã từ chối đề xuất", "ok"); done(); }} /> : null}
      {mode === "cancel" ? <ReasonDialog title={`Huỷ ${po.code}`} confirm="Huỷ PO" danger onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/purchase-orders/${r.id}/cancel`, { reason, version: po.version }); toast("Đã huỷ PO", "ok"); done(); }} /> : null}
      {mode === "close" ? <ReasonDialog title={`Đóng ${po.code}`} confirm="Đóng PO" hint="Phần chưa về sẽ được tính lại ở lần chốt đêm kế tiếp." onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/purchase-orders/${r.id}/close`, { reason, version: po.version }); toast("Đã đóng PO", "ok"); done(); }} /> : null}
    </VStack>
  );
}

// ---------------------------------------------------------------- trang
export default function DatHangNhap() {
  const can = useCan();
  const [tab, setTab] = useState(new URLSearchParams(location.search).get("tab") === "short" ? "short" : "po");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");
  const [rev, setRev] = useState(0);
  const run = async (what: "cutoff-now" | "recalculate") => {
    setBusy(what);
    try {
      const r = await post(`/purchase-orders/${what}`, {});
      const n = r.created.length + r.updated.length;
      toast(n ? `Đã tạo ${r.created.length} PO nháp, cập nhật ${r.updated.length}` : "Không có phần thiếu mới để gom", n ? "ok" : "info"); setRev((x) => x + 1);
    } catch { /* toast */ } finally { setBusy(""); }
  };
  const actions = can("purchasing.write") ? (
    <>
      <Button label="Chốt ngay" variant="secondary" isLoading={busy === "cutoff-now"} onClick={() => void run("cutoff-now")} />
      <Button label="Tính lại" variant="secondary" isLoading={busy === "recalculate"} onClick={() => void run("recalculate")} />
      <Button label="Tạo PO" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setCreating(true)} />
    </>
  ) : undefined;
  return (
    <>
      {tab === "po" ? <PoList key={`po${rev}`} tab={tab} onTab={setTab} actions={actions} onCreate={() => setCreating(true)} /> : <Shortages key={`sh${rev}`} tab={tab} onTab={setTab} actions={actions} />}
      {creating ? <PoEditor onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); setTab("po"); setRev((x) => x + 1); navigate(`/purchase-orders?open=${id}`); }} /> : null}
    </>
  );
}

const TABS = [{ value: "po", label: "Đơn đặt NCC" }, { value: "short", label: "Phần thiếu" }];

function PoList({ tab, onTab, actions, onCreate }: { tab: string; onTab: (v: string) => void; actions: React.ReactNode; onCreate: () => void }) {
  const can = useCan();
  const costVisible = can("prices.view_cost");
  const compact = useCompact();
  const [q, setQ] = useState("");
  const [stat, setStat] = useState<Record<string, boolean>>({});
  const [late, setLate] = useState(false);
  const status = Object.keys(stat).filter((k) => stat[k]).join(",");
  const list = usePagedList<Row>("/purchase-orders", { status, q, limit: 50 }, [status, q]);
  const sum = list.extra?.summary;
  const rows = late ? list.rows.filter((r) => r.overdue) : list.rows;
  const open = Number(new URLSearchParams(location.search).get("open")) || 0;
  const cols: Col<Row>[] = [
    { key: "c", header: "Mã PO", width: 160, render: (r) => <Text weight="semibold">{r.code}</Text> },
    { key: "s", header: "Nhà cung cấp", fill: 2, render: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
    { key: "st", header: "Trạng thái", width: 170, render: (r) => <HStack gap={1}><PoBadge s={r.status} />{r.overdue ? <Badge variant="error" label="Trễ hẹn" /> : null}</HStack> },
    { key: "o", header: "Nguồn", width: 130, off: true, render: (r) => <Text>{r.source === "nightly" ? `Chốt đêm ${dmy(r.cutoffDay)}` : "Tạo tay"}</Text> },
    { key: "l", header: "Dòng", width: 70, align: "end", off: true, render: (r) => <Text hasTabularNumbers>{r.lineCount}</Text> },
    { key: "d", header: "Giao dự kiến", width: 110, render: (r) => <Text>{r.expectedDate ? dmy(r.expectedDate) : "—"}</Text> },
    ...(costVisible ? [{ key: "t", header: "Tổng tiền", width: 130, align: "end" as const, render: (r: Row) => <Money n={r.total} bold /> }] : []),
  ];
  void compact; void open;
  return (
    <ListScreen<Row>
      title="Đơn đặt NCC" note="Gom phần thiếu của đơn sỉ / online thành đơn đặt hàng theo từng nhà cung cấp; NCC xác nhận qua cổng hoặc cửa hàng ghi nhận hộ."
      actions={actions} tabs={TABS} tab={tab} onTab={onTab}
      kpis={sum ? [
        { label: "Nháp chờ duyệt", value: String((sum.draft ?? 0) + (sum.pendingApproval ?? 0)), sub: sum.pendingApproval ? `${sum.pendingApproval} chờ chủ duyệt` : undefined, onClick: () => setStat({ draft: true, pending_approval: true }) },
        { label: "Chờ NCC xác nhận", value: String(sum.awaitingSupplier), onClick: () => setStat({ sent: true }) },
        { label: "NCC đề xuất sửa", value: String(sum.supplierProposed), onClick: () => setStat({ supplier_proposed: true }) },
        { label: "Trễ hẹn giao", value: String(sum.overdue), isActive: late, onClick: () => setLate((v) => !v) },
        { label: "Chờ nhận hàng", value: String(sum.receivable), sub: sum.openValue ? `${vnd(sum.openValue)} đang mở` : undefined, onClick: () => setStat({ confirmed: true, partially_received: true }) },
      ] : undefined}
      filters={<>
        <FilterGroup title="Trạng thái">{Object.entries(PO_STATUS).map(([k, [l]]) => <Chk key={k} label={l} on={!!stat[k]} onChange={(v) => setStat((s) => ({ ...s, [k]: v }))} />)}</FilterGroup>
        <FilterGroup title="Giao hàng"><Chk label="Chỉ đơn trễ hẹn giao" on={late} onChange={setLate} /></FilterGroup>
      </>}
      searchPh="Tìm theo mã PO hoặc nhà cung cấp" search={q} onSearch={setQ}
      cols={cols} rows={rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
      detail={(r, reload) => <PoDetail r={r} reload={() => { reload(); list.reload(); }} />}
      card={(r) => ({ title: r.supplierName, desc: `${r.code} · giao ${r.expectedDate ? dmy(r.expectedDate) : "chưa có"}`, end: <PoBadge s={r.status} /> })}
      fabLabel="+ Tạo PO" onFab={onCreate}
      empty={{ title: "Chưa có đơn đặt NCC", description: "Sau giờ chốt đêm, phần thiếu của đơn sỉ / online tự gom thành PO nháp theo từng nhà cung cấp.", action: can("purchasing.write") ? "+ Tạo PO" : undefined }} />
  );
}

function Shortages({ tab, onTab, actions }: { tab: string; onTab: (v: string) => void; actions: React.ReactNode }) {
  const [d, setD] = useState<any>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState(false);
  const load = () => { setErr(false); get("/purchase-orders/shortages").then(setD).catch(() => setErr(true)); };
  useEffect(load, []);
  const rows: Row[] = (d?.items ?? []).filter((x: Row) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase()));
  const CH: Record<string, string> = { b2b: "Đơn sỉ", online: "Online", social: "Mạng xã hội", fresco: "Fresco" };
  const cols: Col<Row>[] = [
    { key: "n", header: "Mặt hàng", fill: 2, render: (r) => <Text weight="semibold" maxLines={1}>{r.name}</Text> },
    { key: "t", header: "Thiếu tổng", width: 130, align: "end", render: (r) => <Text hasTabularNumbers>{q3(r.totalMilli)} {r.baseUnit}</Text> },
    { key: "s", header: "Nhà cung cấp", width: 200, render: (r) => r.noSupplier ? <Badge variant="error" label="Chưa có NCC" /> : <Text maxLines={1}>{r.supplier.supplierName}</Text> },
    { key: "c", header: "Phủ bởi PO", width: 150, render: (r) => r.uncoveredMilli > 0 ? <Badge variant="warning" label={`Chưa phủ ${q3(r.uncoveredMilli)}`} /> : <Badge variant="success" label="Đã có PO" /> },
  ];
  return (
    <ListScreen<Row>
      title="Phần thiếu" note={d?.cutoff ? `Chốt đêm lúc ${d.cutoff.time} (giờ VN); ngày chốt hiện tại ${dmy(d.cutoff.windowDay)}. Bấm Chốt ngay nếu đã nhập xong sớm.` : undefined}
      actions={actions} tabs={TABS} tab={tab} onTab={onTab}
      kpis={d ? [{ label: "Mặt hàng đang thiếu", value: String(d.items.length) }, { label: "Dòng đơn đang chờ hàng", value: String(d.summary?.lines ?? 0) }, { label: "Chưa có PO phủ", value: String(d.items.filter((x: Row) => x.uncoveredMilli > 0).length) }, { label: "Thiếu chưa có NCC", value: String(d.noSupplier?.length ?? 0) }] : undefined}
      extraTop={d?.noSupplier?.length ? <Banner status="error" title="Có mặt hàng thiếu chưa có nhà cung cấp" description={`${d.noSupplier.map((x: Row) => x.name).join(", ")} — gắn NCC cho sản phẩm ở màn Gợi ý đặt hàng rồi bấm Tính lại.`} /> : undefined}
      filters={<Note>Phần thiếu là số lượng đơn sỉ / online đang chờ hàng, gom theo mặt hàng.</Note>}
      searchPh="Tìm mặt hàng" search={q} onSearch={setQ}
      cols={cols} rows={rows} idKey="productId" loading={!d && !err} error={err} onRetry={load}
      detail={(p) => (
        <VStack gap={2} padding={3}>{p.lines.map((l: Row) => (
          <HStack key={l.shortageId} gap={2} vAlign="center" wrap="wrap"><StackItem size="fill"><Text size="sm">{l.orderCode} · {l.customerName ?? CH[l.channel]} · {CH[l.channel] ?? l.channel}{l.needBy ? ` · giao ${dmy(l.needBy)}` : ""}</Text></StackItem>
            {l.overdue ? <Badge variant="error" label="Quá hạn giao" /> : null}<Text size="sm" weight="semibold" hasTabularNumbers>{q3(l.qtyMilli)} {p.baseUnit}</Text>
            {l.po.map((x: Row) => <Button key={x.id} label={x.code} variant="ghost" size="sm" onClick={() => navigate(`/purchase-orders?open=${x.id}`)} />)}</HStack>))}</VStack>)}
      card={(r) => ({ title: r.name, desc: `Thiếu ${q3(r.totalMilli)} ${r.baseUnit} · ${r.noSupplier ? "chưa có NCC" : r.supplier.supplierName}`, end: r.uncoveredMilli > 0 ? <Badge variant="warning" label="Chưa phủ" /> : <Badge variant="success" label="Có PO" /> })}
      empty={{ title: "Không có phần thiếu", description: "Đơn sỉ / online thiếu hàng khi xác nhận sẽ hiện ở đây cho tới khi hàng về." }} />
  );
}
