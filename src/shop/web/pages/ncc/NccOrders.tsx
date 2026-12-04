import { useState, type FormEvent } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Check, ChevronLeft, Download } from "lucide-react";
import { ApiError, errMsg } from "../../lib/api";
import { fmtDate, fmtDateTime, money, num, parseDec, todayVN } from "../../lib/format";
import { nccApi, qtyKg, STATUS_LABEL, type NccLine, type NccOrder, type NccOrderDetail } from "../../lib/ncc";
import { usePageMeta } from "../../lib/router";
import { announce } from "../../lib/store";
import { Empty, ErrorBox, MoneyRow, s, useAsync, useMobile } from "../../kit";
import { Notice } from "../../kit-more";
import { DateField, ResponsiveTable } from "../../kit-table";
import { SkList, SkOrder } from "../../kit-skeleton";

const TONE: Record<string, "warning" | "info" | "success" | "error" | "neutral"> = { sent: "warning", supplier_proposed: "info", confirmed: "info", partially_received: "info", received: "success", rejected: "error", cancelled: "error", closed: "neutral" };
const Status = ({ st }: { st: string }) => <Badge variant={TONE[st] ?? "neutral"} label={STATUS_LABEL[st] ?? st} />;

const FILTERS: { v: string; t: string }[] = [
  { v: "", t: "Tất cả" },
  { v: "sent", t: "Chờ bạn xác nhận" },
  { v: "supplier_proposed", t: "Đã đề xuất" },
  { v: "confirmed,partially_received", t: "Chờ giao" },
  { v: "received", t: "Đã giao đủ" },
  { v: "rejected,cancelled,closed", t: "Đã đóng / huỷ" },
];

interface ListRes { items: NccOrder[]; nextCursor: string | null; counts: Record<string, number>; summary: { awaitingYou: number; proposed: number; confirmed: number; overdue: number; openValue: number } }

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "orange" | "red" | "green" }) {
  return <Card padding={4} variant={tone}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">{label}</Text><Text type="large" weight="bold" hasTabularNumbers>{value}</Text></VStack></Card>;
}

export function NccOrdersPage() {
  usePageMeta("Đơn đặt hàng");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState<NccOrder[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (from) qs.set("from", from);
  if (to) qs.set("to", to);
  if (q.trim()) qs.set("q", q.trim());
  const key = qs.toString();
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await nccApi<ListRes>(`/orders?${key}`);
    setExtra([]); setCursor(r.nextCursor);
    return r;
  }, [key]);
  const loadMore = async () => {
    if (!cursor) return;
    setMore(true);
    try {
      const r = await nccApi<ListRes>(`/orders?${key}${key ? "&" : ""}cursor=${cursor}`);
      setExtra((e) => [...e, ...r.items]); setCursor(r.nextCursor);
    } finally { setMore(false); }
  };
  const rows = [...(data?.items ?? []), ...extra];
  const sum = data?.summary;
  const dirty = !!(status || from || to || q.trim());
  const late = (o: NccOrder) => (o.overdue ? <Badge variant="error" label="Trễ hẹn" /> : null);
  return (
    <VStack gap={5}>
      <VStack gap={1}><Heading level={1}>Đơn đặt hàng</Heading><Text color="secondary">Các đơn Rau Huy Hùng đã gửi cho bạn. Xác nhận, đề xuất sửa hoặc từ chối ngay trên đây.</Text></VStack>
      {sum && (
        <Grid columns={{ minWidth: 200, max: 5 }} gap={4}>
          <Kpi label="Chờ bạn xác nhận" value={String(sum.awaitingYou)} tone={sum.awaitingYou ? "orange" : undefined} />
          <Kpi label="Đã đề xuất, chờ cửa hàng" value={String(sum.proposed)} />
          <Kpi label="Đã xác nhận, chờ giao" value={String(sum.confirmed)} />
          <Kpi label="Trễ hẹn giao" value={String(sum.overdue)} tone={sum.overdue ? "red" : undefined} />
          <Kpi label="Giá trị đơn đang mở" value={money(sum.openValue)} />
        </Grid>
      )}
      <VStack gap={3}>
        <SegmentedControl label="Lọc theo trạng thái" size="sm" value={status} onChange={setStatus}>
          {FILTERS.map((f) => <SegmentedControlItem key={f.v || "all"} value={f.v} label={`${f.t}${f.v === "sent" && sum?.awaitingYou ? ` (${sum.awaitingYou})` : ""}`} />)}
        </SegmentedControl>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Mã đơn" type="search" placeholder="PO-…" value={q} onChange={setQ} />
          <DateField label="Gửi từ ngày" value={from} max={to || undefined} onChange={setFrom} />
          <DateField label="Đến ngày" value={to} min={from || undefined} onChange={setTo} />
          {dirty && <Button label="Xoá lọc" variant="ghost" onClick={() => { setStatus(""); setFrom(""); setTo(""); setQ(""); }} />}
        </HStack>
      </VStack>
      {loading && !data ? <SkList rows={5} label="Đang tải đơn đặt hàng" /> : error || !data ? <ErrorBox error={error} onRetry={reload} /> : !rows.length ? (
        <Empty title={dirty ? "Không có đơn nào khớp bộ lọc" : "Chưa có đơn đặt hàng"}>{dirty ? "Thử bỏ bớt bộ lọc." : "Khi Rau Huy Hùng gửi đơn đặt hàng, đơn sẽ hiện ở đây."}</Empty>
      ) : (
        <>
          <ResponsiveTable<NccOrder> testId="ncc-orders" data={rows} idKey="id"
            columns={[
              { key: "c", header: "Mã đơn", width: 190, renderCell: (o) => <Link href={`/ncc/don/${o.id}`}>{o.code}</Link> },
              { key: "s", header: "Ngày gửi", renderCell: (o) => <Text hasTabularNumbers>{fmtDateTime(o.sentAt)}</Text> },
              { key: "e", header: "Giao dự kiến", renderCell: (o) => o.expectedDate ? <HStack gap={2} vAlign="center"><Text hasTabularNumbers>{fmtDate(o.expectedDate)}</Text>{late(o)}</HStack> : <Text color="secondary">Chưa hẹn</Text> },
              { key: "l", header: "Số dòng", align: "end", renderCell: (o) => <Text hasTabularNumbers>{o.lineCount}</Text> },
              { key: "t", header: "Giá trị", align: "end", renderCell: (o) => <Text weight="semibold" hasTabularNumbers>{money(o.total)}</Text> },
              { key: "st", header: "Trạng thái", width: 210, renderCell: (o) => <Status st={o.status} /> },
              { key: "a", header: "", align: "end", renderCell: (o) => <Button label={o.awaitingYou ? `Xử lý đơn ${o.code}` : `Xem đơn ${o.code}`} size="sm" variant={o.awaitingYou ? "primary" : "secondary"} href={`/ncc/don/${o.id}`}>{o.awaitingYou ? "Xử lý" : "Xem"}</Button> },
            ]}
            mobileRow={(o) => (
              <VStack gap={2}>
                <HStack hAlign="between" vAlign="start" gap={2}><VStack gap={0}><Link href={`/ncc/don/${o.id}`}>{o.code}</Link><Text type="supporting" size="sm" color="secondary">Gửi {fmtDateTime(o.sentAt)}</Text></VStack><Status st={o.status} /></HStack>
                <HStack gap={2} vAlign="center" wrap="wrap"><Text type="supporting" size="sm" color="secondary">{o.expectedDate ? `Giao ${fmtDate(o.expectedDate)}` : "Chưa hẹn giao"} · {o.lineCount} dòng</Text>{late(o)}</HStack>
                <HStack hAlign="between" vAlign="center"><Text weight="bold" hasTabularNumbers>{money(o.total)}</Text><Button label={o.awaitingYou ? `Xử lý đơn ${o.code}` : `Xem đơn ${o.code}`} size="sm" variant={o.awaitingYou ? "primary" : "secondary"} href={`/ncc/don/${o.id}`}>{o.awaitingYou ? "Xử lý" : "Xem"}</Button></HStack>
              </VStack>
            )} />
          {cursor && <HStack hAlign="center"><Button label="Xem thêm đơn" variant="secondary" isLoading={more} onClick={loadMore} /></HStack>}
        </>
      )}
    </VStack>
  );
}

/* ---------------------------------------------------------------- chi tiết */

type Action = "confirm" | "propose" | "reject" | null;

export function NccOrderDetailPage({ id }: { id: number }) {
  const mobile = useMobile();
  const { data: o, error, loading, reload } = useAsync(() => nccApi<NccOrderDetail>(`/orders/${id}`), [id]);
  usePageMeta(o ? `Đơn ${o.code}` : "Đơn đặt hàng");
  const [action, setAction] = useState<Action>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  if (loading && !o) return <SkOrder />;
  if (error || !o) {
    const nf = error instanceof ApiError && error.status === 404;
    return nf ? <Empty title="Không tìm thấy đơn đặt hàng" actions={<Button label="Về danh sách đơn" variant="primary" href="/ncc" />}>Đơn không tồn tại hoặc chưa được gửi cho bạn.</Empty> : <ErrorBox error={error} onRetry={reload} />;
  }
  const proposedView = o.status === "supplier_proposed";
  const confirmed = ["confirmed", "partially_received", "received", "closed"].includes(o.status) && o.lines.some((l) => l.confirmedQtyMilli != null);
  const showRecv = confirmed || o.status === "partially_received";
  const done = () => { setAction(null); reload(); };
  const onConflict = (msg: string) => { setAction(null); setConflict(msg); reload(); };
  const cols = [
    { key: "n", header: "Mặt hàng", renderCell: (l: NccLine) => <VStack gap={0}><Text weight="semibold">{l.productName}</Text>{l.supplierNote && <Text type="supporting" size="sm" color="secondary">Ghi chú của bạn: {l.supplierNote}</Text>}</VStack> },
    { key: "q", header: "Số lượng đặt", align: "end" as const, renderCell: (l: NccLine) => <VStack gap={0} hAlign="end" align="end"><Text hasTabularNumbers>{qtyKg(l.qtyMilli, l.baseUnit)}</Text>{l.orderUnit !== l.baseUnit && <Text type="supporting" size="sm" color="secondary">({num(l.orderQty)} {l.orderUnit})</Text>}</VStack> },
    { key: "p", header: "Đơn giá", align: "end" as const, renderCell: (l: NccLine) => l.unitCost == null ? <Text color="secondary">Chưa có giá</Text> : <Text hasTabularNumbers>{money(l.unitCost)} / {l.baseUnit}</Text> },
    ...(proposedView ? [{ key: "pr", header: "Bạn đề xuất", align: "end" as const, renderCell: (l: NccLine) => <VStack gap={0} hAlign="end" align="end"><Text hasTabularNumbers>{l.proposedQtyMilli != null ? qtyKg(l.proposedQtyMilli, l.baseUnit) : "—"}</Text>{l.proposedUnitCost != null && <Text type="supporting" size="sm" color="secondary">{money(l.proposedUnitCost)} / {l.baseUnit}</Text>}</VStack> }] : []),
    ...(confirmed ? [{ key: "cf", header: "Đã chốt", align: "end" as const, renderCell: (l: NccLine) => <VStack gap={0} hAlign="end" align="end"><Text hasTabularNumbers>{l.confirmedQtyMilli != null ? qtyKg(l.confirmedQtyMilli, l.baseUnit) : "—"}</Text>{l.confirmedUnitCost != null && <Text type="supporting" size="sm" color="secondary">{money(l.confirmedUnitCost)} / {l.baseUnit}</Text>}</VStack> }] : []),
    ...(showRecv ? [{ key: "rc", header: "Đã nhận", align: "end" as const, renderCell: (l: NccLine) => <VStack gap={0} hAlign="end" align="end"><Text hasTabularNumbers>{qtyKg(l.receivedMilli, l.baseUnit)}</Text>{l.remainingMilli > 0 && <Text type="supporting" size="sm" color="secondary">còn {qtyKg(l.remainingMilli, l.baseUnit)}</Text>}</VStack> }] : []),
    { key: "t", header: "Thành tiền", align: "end" as const, renderCell: (l: NccLine) => <Text weight="semibold" hasTabularNumbers>{l.lineTotal == null ? "—" : money(l.lineTotal)}</Text> },
  ];
  return (
    <VStack gap={5}>
      <HStack><Button label="Tất cả đơn đặt hàng" variant="ghost" size="sm" icon={<Icon icon={ChevronLeft} />} href="/ncc" /></HStack>
      <HStack hAlign="between" vAlign="start" gap={4} wrap="wrap">
        <VStack gap={2}>
          <Heading level={1}>{o.code}</Heading>
          <HStack gap={2} vAlign="center" wrap="wrap"><Status st={o.status} />{o.overdue && <Badge variant="error" label="Trễ hẹn giao" />}<Text type="supporting" size="sm" color="secondary">Gửi {fmtDateTime(o.sentAt)}</Text></HStack>
        </VStack>
        <Link href={`/api/ncc/orders/${o.id}/pdf`} download data-testid="ncc-pdf" isStandalone><HStack gap={2} vAlign="center"><Icon icon={Download} size="sm" />Tải PDF</HStack></Link>
      </HStack>

      {conflict && <Notice kind="warn">{conflict}</Notice>}
      {o.canRespond && (
        <Card padding={5} variant="orange">
          <VStack gap={3}>
            <Heading level={2}>Đơn này đang chờ bạn phản hồi</Heading>
            <Text color="secondary">Xác nhận nếu giao đủ theo số lượng và giá trên đơn. Nếu cần đổi số lượng, giá hoặc ngày giao, hãy gửi đề xuất để cửa hàng xem.</Text>
            {o.storeReply && <Notice kind="warn" title="Cửa hàng không chấp nhận đề xuất trước">{o.storeReply}</Notice>}
            <HStack gap={3} wrap="wrap">
              <Button label="Xác nhận đơn" variant="primary" size="lg" icon={<Icon icon={Check} />} onClick={() => setAction("confirm")} data-testid="act-confirm" />
              <Button label="Đề xuất sửa" variant="secondary" size="lg" onClick={() => setAction("propose")} data-testid="act-propose" />
              <Button label="Từ chối" variant="destructive" size="lg" onClick={() => setAction("reject")} data-testid="act-reject" />
            </HStack>
          </VStack>
        </Card>
      )}
      {proposedView && <Notice kind="info">Bạn đã gửi đề xuất sửa{o.proposedExpectedDate ? ` (giao ${fmtDate(o.proposedExpectedDate)})` : ""}. Đơn đang chờ cửa hàng chấp nhận hoặc từ chối.</Notice>}
      {o.status === "confirmed" && <Notice kind="ok">Đã xác nhận{o.expectedDate ? `, giao dự kiến ${fmtDate(o.expectedDate)}` : ""}. Cửa hàng sẽ nhận hàng và ghi hoá đơn mua khi hàng về.</Notice>}

      <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
        <VStack gap={5}>
          <VStack gap={3}>
            <Heading level={2}>Mặt hàng</Heading>
            <ResponsiveTable<NccLine> testId="ncc-lines" data={o.lines} idKey="id" columns={cols}
              mobileRow={(l) => (
                <VStack gap={2}>
                  <Text weight="semibold">{l.productName}</Text>
                  {l.supplierNote && <Text type="supporting" size="sm" color="secondary">Ghi chú của bạn: {l.supplierNote}</Text>}
                  <MoneyRow label="Đặt" value={`${qtyKg(l.qtyMilli, l.baseUnit)}${l.unitCost == null ? "" : ` × ${money(l.unitCost)}`}`} />
                  {proposedView && <MoneyRow label="Bạn đề xuất" value={`${l.proposedQtyMilli != null ? qtyKg(l.proposedQtyMilli, l.baseUnit) : "—"}${l.proposedUnitCost != null ? ` × ${money(l.proposedUnitCost)}` : ""}`} />}
                  {confirmed && <MoneyRow label="Đã chốt" value={`${l.confirmedQtyMilli != null ? qtyKg(l.confirmedQtyMilli, l.baseUnit) : "—"}${l.confirmedUnitCost != null ? ` × ${money(l.confirmedUnitCost)}` : ""}`} />}
                  {showRecv && <MoneyRow label="Đã nhận" value={`${qtyKg(l.receivedMilli, l.baseUnit)}${l.remainingMilli > 0 ? ` (còn ${qtyKg(l.remainingMilli, l.baseUnit)})` : ""}`} />}
                  <MoneyRow label="Thành tiền" value={l.lineTotal == null ? "—" : money(l.lineTotal)} strong />
                </VStack>
              )} />
            <Card variant="muted" padding={3}><MoneyRow label="Tổng giá trị đơn" value={money(o.total)} strong /></Card>
          </VStack>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={3}>Diễn biến</Heading>
              {o.history.length ? (
                <Stepper activeStep={o.history.length - 1} orientation="vertical" label="Diễn biến đơn">
                  {o.history.map((h, i) => <Step key={i} step={i} label={h.label} description={[h.note && `“${h.note}”`, fmtDateTime(h.at)].filter(Boolean).join(" · ")} />)}
                </Stepper>
              ) : <Text color="secondary">Chưa có diễn biến.</Text>}
            </VStack>
          </Card>
        </VStack>
        <VStack gap={5}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={3}>Thông tin đơn</Heading>
              <MetadataList columns="single" label={{ position: "top" }}>
                <MetadataListItem label="Ngày gửi">{fmtDateTime(o.sentAt)}</MetadataListItem>
                <MetadataListItem label="Giao dự kiến">{o.expectedDate ? fmtDate(o.expectedDate) : "Chưa xác nhận"}</MetadataListItem>
                {o.proposedExpectedDate ? <MetadataListItem label="Bạn đề xuất giao">{fmtDate(o.proposedExpectedDate)}</MetadataListItem> : null}
                {o.note ? <MetadataListItem label="Ghi chú của cửa hàng">{o.note}</MetadataListItem> : null}
                {o.supplierNote ? <MetadataListItem label="Ghi chú của bạn">{o.supplierNote}</MetadataListItem> : null}
              </MetadataList>
            </VStack>
          </Card>
          {o.bills.length > 0 && (
            <Card padding={5}>
              <VStack gap={3}>
                <Heading level={3}>Hoá đơn mua đã ghi nhận</Heading>
                {o.bills.map((b, i) => (
                  <VStack key={b.code} gap={2}>
                    {i > 0 && <Divider />}
                    <HStack hAlign="between" vAlign="center" gap={2}>
                      <VStack gap={0}><HStack gap={2} vAlign="center"><Text weight="semibold">{b.code}</Text>{b.provisional && <Badge variant="warning" label="Tạm tính" />}</HStack><Text type="supporting" size="sm" color="secondary">{fmtDate(b.issueDate)}</Text></VStack>
                      <Text weight="bold" hasTabularNumbers>{money(b.total)}</Text>
                    </HStack>
                  </VStack>
                ))}
                <Link href="/ncc/cong-no" isStandalone>Xem công nợ</Link>
              </VStack>
            </Card>
          )}
        </VStack>
      </Grid>

      {action === "confirm" && <ConfirmModal o={o} onClose={() => setAction(null)} onDone={() => { announce("Đã xác nhận đơn"); done(); }} onConflict={onConflict} />}
      {action === "propose" && <ProposeModal o={o} onClose={() => setAction(null)} onDone={() => { announce("Đã gửi đề xuất"); done(); }} onConflict={onConflict} />}
      {action === "reject" && <RejectModal o={o} onClose={() => setAction(null)} onDone={() => { announce("Đã từ chối đơn"); done(); }} onConflict={onConflict} />}
    </VStack>
  );
}

/* ---------------------------------------------------------------- phản hồi */

interface ModalProps { o: NccOrderDetail; onClose: () => void; onDone: () => void; onConflict: (m: string) => void }

async function respond(o: NccOrderDetail, body: Record<string, unknown>, onConflict: (m: string) => void): Promise<boolean> {
  try {
    await nccApi(`/orders/${o.id}/respond`, { body: { ...body, version: o.version } });
    return true;
  } catch (e) {
    if (e instanceof ApiError && (e.code === "version_conflict" || e.code === "invalid_status")) { onConflict("Đơn vừa được cửa hàng thay đổi nên chưa gửi được phản hồi của bạn. Đã tải lại đơn, vui lòng xem và thử lại."); return false; }
    throw e;
  }
}

function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={wide ? 640 : 460} purpose="form">
      <VStack gap={4}><Heading level={2}>{title}</Heading>{children}</VStack>
    </Dialog>
  );
}

function ConfirmModal({ o, onClose, onDone, onConflict }: ModalProps) {
  const [date, setDate] = useState(o.expectedDate ?? "");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setErr(null); setBusy(true);
    try { if (await respond(o, { action: "confirm", expectedDate: date || null, note: note.trim() || null }, onConflict)) onDone(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Xác nhận đơn ${o.code}`} onClose={onClose}>
      <form onSubmit={submit}>
        <VStack gap={4}>
          <Text>Bạn đồng ý giao đủ <b>{o.lines.length} mặt hàng</b> với tổng giá trị <b>{money(o.total)}</b>.</Text>
          <DateField label="Ngày giao dự kiến (không bắt buộc)" value={date} min={todayVN()} onChange={setDate} />
          <TextArea label="Ghi chú cho cửa hàng" rows={2} maxLength={500} value={note} onChange={setNote} />
          {err && <Notice kind="err">{err}</Notice>}
          <HStack gap={2} hAlign="end"><Button label="Đóng" variant="ghost" onClick={onClose} /><Button type="submit" label={busy ? "Đang gửi…" : "Xác nhận đơn"} variant="primary" isLoading={busy} /></HStack>
        </VStack>
      </form>
    </Modal>
  );
}

function ProposeModal({ o, onClose, onDone, onConflict }: ModalProps) {
  const [rows, setRows] = useState(() => o.lines.map((l) => ({ id: l.id, qty: String(l.qtyMilli / 1000).replace(".", ","), cost: l.unitCost == null ? "" : String(l.unitCost), note: "" })));
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: "qty" | "cost" | "note", v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setErr(null);
    const lines: { lineId: number; qtyMilli?: number; unitCost?: number; note?: string }[] = [];
    for (let i = 0; i < o.lines.length; i++) {
      const l = o.lines[i], r = rows[i];
      const q = parseDec(r.qty);
      if (!Number.isFinite(q) || q < 0) { setErr(`Số lượng của "${l.productName}" chưa hợp lệ.`); return; }
      const qtyMilli = Math.round(q * 1000);
      const cost = r.cost.trim() === "" ? null : Math.round(Number(r.cost.replace(/[.\s]/g, "")));
      if (cost != null && (!Number.isFinite(cost) || cost < 0)) { setErr(`Giá của "${l.productName}" chưa hợp lệ.`); return; }
      const item: { lineId: number; qtyMilli?: number; unitCost?: number; note?: string } = { lineId: l.id };
      if (qtyMilli !== l.qtyMilli) item.qtyMilli = qtyMilli;
      if (cost != null && cost !== l.unitCost) item.unitCost = cost;
      if (r.note.trim()) item.note = r.note.trim();
      if (item.qtyMilli != null || item.unitCost != null || item.note) lines.push(item);
    }
    if (!lines.length && !date) { setErr("Hãy đổi ít nhất một số lượng, giá, ngày giao hoặc ghi chú dòng rồi gửi đề xuất."); return; }
    setBusy(true);
    try { if (await respond(o, { action: "propose", expectedDate: date || null, note: note.trim() || null, lines }, onConflict)) onDone(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Đề xuất sửa đơn ${o.code}`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <VStack gap={4}>
          <Text type="supporting" size="sm" color="secondary">Chỉ đổi những dòng cần sửa. Dòng giữ nguyên sẽ được coi là bạn đồng ý. Số lượng và giá tính theo đơn vị chính (kg…). Điền 0 nếu không giao được mặt hàng đó.</Text>
          {o.lines.map((l, i) => (
            <Card key={l.id} variant="muted" padding={4}>
              <VStack gap={3}>
                <VStack gap={0}><Text weight="semibold">{l.productName}</Text><Text type="supporting" size="sm" color="secondary">Đặt {qtyKg(l.qtyMilli, l.baseUnit)} · {l.unitCost == null ? "chưa có giá" : `${money(l.unitCost)} / ${l.baseUnit}`}</Text></VStack>
                <Grid columns={2} gap={3}>
                  <TextInput label={`Số lượng (${l.baseUnit})`} inputMode="decimal" value={rows[i].qty} onChange={(v) => set(i, "qty", v)} />
                  <TextInput label={`Giá (₫ / ${l.baseUnit})`} inputMode="numeric" value={rows[i].cost} onChange={(v) => set(i, "cost", v)} />
                </Grid>
                <TextInput label="Ghi chú dòng (không bắt buộc)" value={rows[i].note} onChange={(v) => set(i, "note", v)} />
              </VStack>
            </Card>
          ))}
          <DateField label="Ngày giao đề xuất" value={date} min={todayVN()} onChange={setDate} />
          <TextArea label="Lời nhắn cho cửa hàng" rows={2} maxLength={500} value={note} onChange={setNote} />
          {err && <Notice kind="err">{err}</Notice>}
          <HStack gap={2} hAlign="end"><Button label="Đóng" variant="ghost" onClick={onClose} /><Button type="submit" label={busy ? "Đang gửi…" : "Gửi đề xuất"} variant="primary" isLoading={busy} /></HStack>
        </VStack>
      </form>
    </Modal>
  );
}

function RejectModal({ o, onClose, onDone, onConflict }: ModalProps) {
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setErr(null);
    if (note.trim().length < 3) { setErr("Vui lòng ghi lý do từ chối (ít nhất 3 ký tự)."); return; }
    setBusy(true);
    try { if (await respond(o, { action: "reject", note: note.trim() }, onConflict)) onDone(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Từ chối đơn ${o.code}`} onClose={onClose}>
      <form onSubmit={submit}>
        <VStack gap={4}>
          <Text>Cửa hàng sẽ biết bạn không nhận đơn này và tìm nhà cung cấp khác. Thao tác không hoàn tác được.</Text>
          <TextArea label="Lý do từ chối" rows={3} maxLength={500} value={note} onChange={setNote} status={err ? { type: "error", message: err } : undefined} />
          <HStack gap={2} hAlign="end"><Button label="Đóng" variant="ghost" onClick={onClose} /><Button type="submit" label={busy ? "Đang gửi…" : "Từ chối đơn"} variant="destructive" isLoading={busy} /></HStack>
        </VStack>
      </form>
    </Modal>
  );
}
