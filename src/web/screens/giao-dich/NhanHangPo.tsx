// M15 Nhận hàng theo PO: chọn PO chờ nhận → bảng dòng (còn phải nhận, thực nhận, HSD, đơn giá) → ghi sổ; hiện đơn đang chờ hàng được giữ; đánh dấu phiếu báo giao đã nhận.
import { useEffect, useState } from "react";
import { Layout, LayoutContent, LayoutFooter, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List } from "@astryxdesign/core/List";
import { Item } from "@astryxdesign/core/Item";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { ApiError, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { dmy, Note, useCompact, vnd } from "./kit";
import { SkeletonDetail, SkeletonRows } from "../../components/skeleton";
import { NUM_LOCALE } from "../../format";

type Row = Record<string, any>;
const qty = (m: number) => (m / 1000).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 3 });

export default function NhanHangPo({ poId, onClose, onDone }: { poId?: number; onClose: () => void; onDone?: () => void }) {
  const [pick, setPick] = useState<number | null>(poId ?? null);
  const compact = useCompact();
  const title = pick ? "Nhận hàng theo PO" : "Chọn PO cần nhận hàng";
  const body = pick == null ? <PickPo onPick={setPick} /> : <ReceiveForm id={pick} onBack={poId ? undefined : () => setPick(null)} onClose={onClose} onDone={onDone} />;
  // Điện thoại: hộp thoại toàn màn hình, vùng cuộn + chân dính (nút Ghi sổ luôn thấy)
  if (compact) return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} variant="fullscreen" purpose="form" padding={0}>
      <VStack padding={3}><DialogHeader title={title} onOpenChange={(o) => { if (!o) onClose(); }} /></VStack>
      <StackItem size="fill">{pick == null ? <VStack padding={3}>{body}</VStack> : body}</StackItem>
    </Dialog>
  );
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={760} purpose="form">
      <DialogHeader title={title} onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack padding={4} gap={3}>{body}</VStack>
    </Dialog>
  );
}

function PickPo({ onPick }: { onPick: (id: number) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => { get("/purchase-orders", { receivable: 1, limit: 100 }).then((r) => setRows(items<Row>(r))).catch(() => setRows([])); }, []);
  if (!rows) return <SkeletonRows rows={4} height={44} />;
  if (!rows.length) return <EmptyState title="Chưa có PO nào chờ nhận hàng" description="PO cần được gửi NCC và NCC xác nhận (hoặc cửa hàng ghi nhận hộ) trước khi nhận hàng." />;
  return (
    <List hasDividers>
      {rows.map((r) => (
        <Item key={r.id} label={`${r.code} · ${r.supplierName}`} description={`${r.lineCount} dòng · giao dự kiến ${r.expectedDate ? dmy(r.expectedDate) : "chưa có"}${r.overdue ? " · trễ hẹn" : ""}`}
          endContent={<Badge variant={r.status === "partially_received" ? "info" : "success"} label={r.status === "partially_received" ? "Đã nhận một phần" : "NCC đã xác nhận"} />} onClick={() => onPick(r.id)} />
      ))}
    </List>
  );
}

function ReceiveForm({ id, onBack, onClose, onDone }: { id: number; onBack?: () => void; onClose: () => void; onDone?: () => void }) {
  const can = useCan();
  const compact = useCompact();
  const costVisible = can("prices.view_cost");
  const [po, setPo] = useState<any>(null);
  const [qtyIn, setQtyIn] = useState<Record<number, number>>({});
  const [exp, setExp] = useState<Record<number, string | undefined>>({});
  const [cost, setCost] = useState<Record<number, number>>({});
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [deliveries, setDeliveries] = useState<Row[]>([]);
  useEffect(() => {
    get(`/purchase-orders/${id}`).then(setPo).catch(() => setPo(false));
    get("/supplier-submissions", undefined, { silent: true }).then((r) => setDeliveries((r.deliveries ?? []).filter((d: Row) => d.poId === id))).catch(() => {});
  }, [id]);
  if (po == null) return <SkeletonDetail title pairs={6} />;
  if (po === false) return <EmptyState title="Không tìm thấy PO" />;
  if (res) {
    const r = res.result;
    return (
      <VStack gap={3} padding={compact ? 3 : 0}>
        <Banner status="success" title={`Đã nhận hàng theo ${po.code}`} description={`Phiếu nhập ${r.stockDoc?.code}${r.bill ? ` · hoá đơn mua ${r.bill.code}${r.bill.is_provisional ? " (tạm tính, chờ số hoá đơn NCC)" : ""}` : ""}`} />
        {r.filledShortages?.length ? (
          <Card padding={3} variant="muted"><VStack gap={2}><Text weight="semibold">Đã giữ hàng cho đơn đang chờ</Text>
            {r.filledShortages.map((f: Row, i: number) => <HStack key={i} gap={2}><StackItem size="fill"><Text size="sm">{f.orderCode} · {f.productName}</Text></StackItem><Text size="sm" hasTabularNumbers>{qty(f.qtyMilli)}</Text>{f.done ? <Badge variant="success" label="Đã đủ hàng" /> : null}</HStack>)}
          </VStack></Card>
        ) : <Note>Không có đơn nào đang chờ hàng này — hàng nhập vào tồn bán lẻ.</Note>}
        <HStack gap={2}><Button label="Mở PO" variant="primary" onClick={() => { onClose(); navigate(`/purchase-orders?open=${id}`); }} /><Button label="Đóng" variant="ghost" onClick={onClose} /></HStack>
      </VStack>
    );
  }
  const lines: Row[] = po.lines.filter((l: Row) => l.remainingMilli > 0);
  const val = (l: Row) => qtyIn[l.id] ?? l.remainingMilli / 1000;
  const chosen = lines.filter((l) => val(l) > 0);
  const over = lines.some((l) => Math.round(val(l) * 1000) > l.remainingMilli);
  const costOf = (l: Row) => cost[l.id] ?? l.confirmedUnitCost ?? l.unitCost ?? null;
  const missingCost = costVisible && chosen.some((l) => costOf(l) == null);
  const total = chosen.reduce((s, l) => s + Math.round(val(l) * (costOf(l) ?? 0)), 0);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await post(`/purchase-orders/${id}/receive`, {
        version: po.version, supplierRef: ref.trim() || null, note: note.trim() || null,
        lines: chosen.map((l) => ({ poLineId: l.id, qtyMilli: Math.round(val(l) * 1000), ...(exp[l.id] ? { expiresAt: new Date(`${exp[l.id]}T23:59:00+07:00`).toISOString() } : {}), ...(cost[l.id] != null ? { unitCost: cost[l.id] } : {}) })),
        // phiếu báo giao của NCC đánh dấu "đã nhận" ngay trong cùng lần ghi sổ
        ...(deliveries.length ? { deliveryCodes: deliveries.map((d) => String(d.code)) } : {}),
      }, { silent: true });
      toast("Đã nhận hàng và ghi sổ", "ok"); setRes(r); onDone?.();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không ghi sổ được", "error"); } finally { setBusy(false); }
  };
  const lineCols = [
    { key: "n", header: "Hàng", width: proportional(2, { minWidth: 130 }), renderCell: (l: Row) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{l.productName}</Text><Note>chốt {qty(l.targetMilli)} {l.baseUnit}</Note></VStack> },
    { key: "r", header: "Còn phải nhận", width: pixel(112), align: "end" as const, renderCell: (l: Row) => <Text hasTabularNumbers>{qty(l.remainingMilli)}</Text> },
    { key: "q", header: "Thực nhận", width: pixel(124), align: "end" as const, renderCell: (l: Row) => <NumberInput label="Thực nhận" isLabelHidden size="sm" min={0} step={0.5} value={val(l)} onChange={(v) => setQtyIn((x) => ({ ...x, [l.id]: v }))} status={Math.round(val(l) * 1000) > l.remainingMilli ? { type: "error", message: "Vượt phần còn lại của PO" } : undefined} /> },
    { key: "h", header: "Hạn dùng", width: pixel(150), renderCell: (l: Row) => <DateInput label="Hạn dùng" isLabelHidden size="sm" value={exp[l.id] as any} onChange={(v) => setExp((x) => ({ ...x, [l.id]: v }))} hasClear /> },
    ...(costVisible ? [{ key: "g", header: "Đơn giá", width: pixel(124), align: "end" as const, renderCell: (l: Row) => <NumberInput label="Đơn giá" isLabelHidden size="sm" isIntegerOnly value={costOf(l) ?? 0} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => setCost((x) => ({ ...x, [l.id]: v }))} /> }] : []),
  ];
  const form = (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap={compact ? "wrap" : "nowrap"}><StackItem size="fill"><VStack gap={0}><Text weight="semibold">{po.code} · {po.supplierName}</Text><Note>Giao dự kiến {po.expectedDate ? dmy(po.expectedDate) : "chưa có"}</Note></VStack></StackItem>{onBack ? <Button label="Chọn PO khác" variant="ghost" size="sm" onClick={onBack} /> : null}</HStack>
      {!can("inventory.write") ? <Banner status="error" title="Cần quyền nhập kho để ghi sổ." /> : null}
      {deliveries.length ? <Banner status="info" title="NCC đã báo giao hàng" description={deliveries.map((d) => `${dmy(d.eta)}${d.vehicle ? ` · xe ${d.vehicle}` : ""}${d.driverPhone ? ` · ${d.driverPhone}` : ""}`).join("; ")} /> : null}
      {compact ? (
        <VStack gap={2}>{lines.map((l) => (
          <Card key={l.id} padding={3} variant="muted"><VStack gap={2}><Text weight="semibold">{l.productName}</Text><Note>Còn phải nhận {qty(l.remainingMilli)} / chốt {qty(l.targetMilli)} {l.baseUnit}</Note>
            <HStack gap={2}><NumberInput label="Thực nhận" size="sm" min={0} step={0.5} value={val(l)} onChange={(v) => setQtyIn((x) => ({ ...x, [l.id]: v }))} />{costVisible ? <NumberInput label="Đơn giá" size="sm" isIntegerOnly value={costOf(l) ?? 0} onChange={(v) => setCost((x) => ({ ...x, [l.id]: v }))} /> : null}</HStack>
            <DateInput label="Hạn dùng (tuỳ chọn)" size="sm" value={exp[l.id] as any} onChange={(v) => setExp((x) => ({ ...x, [l.id]: v }))} hasClear />
          </VStack></Card>))}</VStack>
      ) : <Table<Row> data={lines} idKey="id" columns={lineCols as any} density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>PO đã nhận đủ.</Note>} />}
      <VStack gap={2}><TextInput label="Số hoá đơn NCC (nếu có)" value={ref} onChange={setRef} description="Chưa có số: hoá đơn mua ghi tạm tính." /><TextInput label="Ghi chú" value={note} onChange={setNote} /></VStack>
      <Note>Hàng hỏng / trả lại NCC: ghi sổ đúng số hàng tốt, phần hỏng dùng “Trả hàng NCC”. Hàng về tự giữ cho đơn sỉ / online đang chờ, ưu tiên ngày giao sớm.</Note>
    </VStack>
  );
  const actionRow = (
    <HStack gap={2} justify="end" vAlign="center">{costVisible && chosen.length ? <Text weight="semibold" hasTabularNumbers>{vnd(total)}</Text> : null}
      <Button label="Ghi sổ nhận hàng" variant="primary" isLoading={busy} isDisabled={!chosen.length || over || missingCost || !can("inventory.write")} onClick={() => void submit()} /></HStack>
  );
  if (compact) return <Layout height="fill" padding={0} content={<LayoutContent padding={3} label="Dòng nhận hàng">{form}</LayoutContent>} footer={<LayoutFooter hasDivider label="Ghi sổ nhận hàng"><VStack padding={3}>{actionRow}</VStack></LayoutFooter>} />;
  return <VStack gap={3}>{form}{actionRow}</VStack>;
}
