import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Send, Printer } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { fmtDay, unitLabel } from "../../format";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { HStack, VStack, Gate, Kpi, KpiRow, StatusBadge, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import { vatLabel } from "../b2b/OrderLines";

const vatByRate = (lines: any[]) => {
  const m = new Map<number, number>();
  for (const l of lines) if (l.vatRateBp > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + l.vatAmount);
  return [...m].sort((a, b) => a[0] - b[0]);
};

export function Modal({ open, onClose, width = 520, children }: { open: boolean; onClose: () => void; width?: number; children: React.ReactNode }) {
  const nho = useNarrow();
  return nho ? <BottomSheet isOpen={open} onOpenChange={(o) => !o && onClose()} label="Hộp thoại" height="tall" padding={4}>{children}</BottomSheet> : <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={width}>{children}</Dialog>;
}

function ReasonDialog({ title, confirm, onClose, onSubmit }: { title: string; confirm: string; onClose: () => void; onSubmit: (r: string) => Promise<void> }) {
  const [r, setR] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} width={440}>
      <VStack gap={3}>
        <Heading level={4}>{title}</Heading>
        <TextInput label="Lý do" value={r} onChange={setR} />
        <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label={confirm} variant="primary" isDisabled={busy || r.trim().length < 3} onClick={async () => { setBusy(true); try { await onSubmit(r.trim()); } catch { /* đã báo lỗi */ } finally { setBusy(false); } }} /></HStack>
      </VStack>
    </Modal>
  );
}

export default function OrderDetail({ id }: { id: number }) {
  const can = useCan();
  const nho = useNarrow();
  const o = useAsync(() => get(`/b2b/orders/${id}`), [id]);
  const hist = useAsync(() => get(`/b2b/orders/${id}/history`, undefined, { silent: true }).catch(() => ({ items: [] })), [id]);
  const [mode, setMode] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<any>(null);
  const [stockMsg, setStockMsg] = useState("");
  const d: any = o.data;
  const confirm = async () => {
    setBusy(true); setBlocked(null); setStockMsg("");
    try { await post(`/b2b/orders/${id}/confirm`, {}, { silent: true }); toast("Đã giữ hàng", "ok"); o.reload(); }
    catch (e) {
      if (e instanceof ApiError && e.code === "credit_blocked") setBlocked(e.details);
      else if (e instanceof ApiError && e.code === "insufficient_stock") setStockMsg(e.message);
      else toast((e as Error).message, "error");
    } finally { setBusy(false); }
  };
  const pick = async () => { setBusy(true); try { const r: any = await post(`/b2b/orders/${id}/pick`); navigate(`/deliveries/${r.deliveryId}`); } catch { /* đã báo */ } finally { setBusy(false); } };

  const cols: TableColumn<any>[] = [
    { key: "n", header: "Hàng", width: proportional(3, { minWidth: 180 }), renderCell: (l) => <VStack gap={0}><Text weight="semibold">{l.productName}</Text>{l.note ? <Text type="supporting" size="xsm">{l.note}</Text> : null}</VStack> },
    { key: "q", header: "Số lượng", align: "end", width: pixel(110), renderCell: (l) => <Text hasTabularNumbers>{l.qty} {unitLabel(l.unit)}</Text> },
    { key: "p", header: "Đơn giá", align: "end", width: pixel(110), renderCell: (l) => <Tien v={vnd(l.unitPrice)} /> },
    { key: "r", header: "Giữ tồn", width: pixel(120), renderCell: (l) => { const r = l.qtyMilli ? l.reservedMilli / l.qtyMilli : 0; return r >= 1 ? <Badge variant="success" label="Đã giữ đủ" /> : r > 0 ? <Badge variant="warning" label={`Giữ ${Math.round(r * 100)}%`} /> : <Badge variant="neutral" label="Chưa giữ" />; } },
    ...(d?.vatByLine ? [{ key: "v", header: "Thuế", width: pixel(150), renderCell: (l: any) => <Text hasTabularNumbers>{vatLabel(l.vatRateBp)}{l.vatAmount ? ` · ${vnd(l.vatAmount)}` : ""}</Text> }] : []),
    ...(d?.lines?.some((l: any) => l.discount) ? [{ key: "ck", header: "Chiết khấu", align: "end" as const, width: pixel(100), renderCell: (l: any) => <Tien v={l.discount ? vnd(l.discount) : "—"} /> }] : []),
    { key: "t", header: "Thành tiền", align: "end", width: pixel(120), renderCell: (l) => <Tien v={vnd(l.lineTotal)} bold /> },
  ];
  const openDel = d?.deliveries?.find((x: any) => ["picking", "ready", "shipping"].includes(x.status));

  return (
    <Trang title={d ? `Đơn ${d.code}` : "Đơn sỉ"} hint={d ? `${d.customerName} · giao ${fmtDay(d.deliveryDate)}${d.deliveryWindow ? " · " + d.deliveryWindow : ""} · ${d.addressLabel ?? ""}` : undefined}
      actions={<HStack gap={2} wrap="wrap"><Button label="Đơn sỉ" variant="ghost" onClick={() => navigate("/b2b-orders")} />{d && <StatusBadge status={d.status} />}</HStack>}
      phai={d ? (
        <VStack gap={4}>
          <VStack gap={2}><Heading level={5}>Công nợ công ty mẹ</Heading>
            <Text size="sm">Dư nợ {vnd(d.credit.balance)} · quá hạn {vnd(d.credit.overdueAmount)}</Text>
            <Text size="sm">Hạn mức {vnd(d.credit.creditLimit)} · còn được nợ {vnd(d.credit.available)}</Text>
            <Button label="Xem công nợ theo chi nhánh" size="sm" onClick={() => navigate(`/debts?customer=${d.customerId}`)} />
          </VStack>
          <VStack gap={2}><Heading level={5}>Lịch sử</Heading>
            {((hist.data as any)?.items ?? []).length ? (
              <VStack gap={1}>{(hist.data as any).items.slice(0, 8).map((x: any) => <VStack key={x.id} gap={0}><Text size="sm" weight="semibold">{x.action}</Text><Text type="supporting" size="xsm">{new Date(x.at).toLocaleString("vi-VN")} · {x.userName ?? "Hệ thống"}</Text></VStack>)}</VStack>
            ) : <Text type="supporting" size="xsm">Chưa có lịch sử.</Text>}
          </VStack>
        </VStack>) : undefined}>
      <Gate loading={o.loading} error={!!o.err && !d} onRetry={o.reload}>
        {d && (
          <VStack gap={4}>
            {d.status === "draft" && <Banner status="info" title="Đơn nháp" description="Chưa giữ hàng, chưa tính vào hạn mức. Bấm “Giữ hàng” khi khách chốt." />}
            {(blocked || (d.status === "new" && d.credit && (d.credit.overdueCount > 0 || d.credit.available < d.total))) && !blocked && <Banner status="warning" title="Đơn chưa giữ hàng" description={`Khách ${d.credit.overdueCount > 0 ? "đang có nợ quá hạn" : "có thể vượt hạn mức"}: nếu bị chặn, đơn sẽ được gửi chủ duyệt.`} />}
            {blocked && <Banner data-testid="credit-blocked" status="error" title="Đơn bị chặn công nợ" description={`Đã gửi chủ duyệt${blocked.approvalId ? ` — yêu cầu #${blocked.approvalId}` : ""}. Sau khi chủ duyệt, bấm “Giữ hàng lại”.`} />}
            {stockMsg && <Banner status="error" title={stockMsg} description="Nhập thêm hàng rồi bấm “Giữ hàng lại”." />}
            {d.awaitingStock && ["confirmed", "preparing"].includes(d.status) && <Banner status="info" title="Đơn đang chờ hàng về" description="Đã giữ phần có tồn, phần thiếu được gom vào đơn đặt NCC." />}
            <KpiRow>
              <Kpi nhan="Giá trị đơn" gia={vnd(d.total)} />
              <Kpi nhan="Công nợ khách" gia={vnd(d.credit.balance)} />
              <Kpi nhan="Quá hạn" gia={vnd(d.credit.overdueAmount)} />
              <Kpi nhan="Còn được nợ" gia={vnd(d.credit.available)} />
            </KpiRow>
            <VStack gap={2}>
              <Heading level={5}>Hàng đặt</Heading>
              <BangDT data={d.lines} columns={cols} idKey="id" />
              <VStack gap={0.5} align="end" data-testid="order-totals">
                <Text size="sm">Tổng tiền hàng: <Text hasTabularNumbers weight="semibold">{vnd(d.subtotal)}</Text></Text>
                {vatByRate(d.lines).map(([bp, v]) => <Text key={bp} size="sm">Thuế GTGT {bp / 100}%: {vnd(v)}</Text>)}
                {d.discount ? <Text size="sm">Chiết khấu: {vnd(d.discount)}{d.discountReason ? ` (${d.discountReason})` : ""}</Text> : null}
                <Text weight="semibold">Tổng thanh toán: {vnd(d.total)}</Text>
              </VStack>
            </VStack>
            {d.note && <Text type="supporting" size="sm">Ghi chú: {d.note}</Text>}
            <HStack gap={2} wrap="wrap">
              {d.status !== "cancelled" && <Button label="Gửi tin Zalo" data-testid="msg-open" icon={<Send size={16} />} onClick={() => setMode("zalo")} />}
              {["draft", "new", "delivery_failed"].includes(d.status) && can("b2b.write") && <Button label={d.status === "draft" ? "Giữ hàng" : "Giữ hàng lại"} variant="primary" isDisabled={busy} onClick={confirm} />}
              {d.status === "confirmed" && can("b2b.deliver") && <Button label="Soạn hàng" variant="primary" isDisabled={busy} onClick={pick} />}
              {openDel && <Button label={`Mở phiếu giao ${openDel.code}`} onClick={() => navigate(`/deliveries/${openDel.id}`)} />}
              {["draft", "new", "confirmed"].includes(d.status) && can("b2b.write") && <Button label="Sửa đơn" onClick={() => navigate(`/b2b-orders/${id}/sua`)} />}
              {can("b2b.write") && <Button label="Sao chép đơn" variant="ghost" onClick={() => navigate(`/b2b-orders/moi?copy=${id}`)} />}
              {d.status === "completed" && d.invoiceId && can("b2b.write") && <Button label="Trả hàng" variant="ghost" onClick={() => setMode("return")} />}
              {["draft", "new", "confirmed", "preparing", "delivery_failed"].includes(d.status) && can("b2b.write") && <Button label="Huỷ đơn" variant="ghost" onClick={() => setMode("cancel")} />}
            </HStack>
            {d.deliveries.length > 0 && (
              <VStack gap={2}><Heading level={5}>Phiếu giao</Heading>
                <BangDT idKey="id" hasHover data={d.deliveries} columns={[
                  { key: "code", header: "Mã", renderCell: (x: any) => <Button label={x.code} variant="ghost" size="sm" onClick={() => navigate(`/deliveries/${x.id}`)} /> },
                  { key: "status", header: "Trạng thái", renderCell: (x: any) => <Text>{x.status}</Text> },
                  { key: "receiverName", header: "Người nhận", renderCell: (x: any) => <Text>{x.receiverName ?? "—"}</Text> },
                ]} /></VStack>
            )}
            {d.invoices.length > 0 && (
              <VStack gap={2}><Heading level={5}>Hoá đơn</Heading>
                <BangDT idKey="id" hasHover data={d.invoices} columns={[
                  { key: "code", header: "Số HĐ", renderCell: (x: any) => <Button label={x.code} variant="ghost" size="sm" onClick={() => navigate(`/invoices?id=${x.id}`)} /> },
                  { key: "kind", header: "Loại", renderCell: (x: any) => <Text>{x.kind === "adjustment" ? "Điều chỉnh" : "Bán hàng"}</Text> },
                  { key: "dueDate", header: "Hạn", renderCell: (x: any) => <Text>{fmtDay(x.dueDate)}</Text> },
                  { key: "total", header: "Tổng", align: "end", renderCell: (x: any) => <Tien v={vnd(x.total)} /> },
                ]} /></VStack>
            )}
          </VStack>
        )}
      </Gate>
      {mode === "zalo" && d && <ZaloSheet orderId={id} onClose={() => setMode("")} />}
      {mode === "cancel" && d && <ReasonDialog title={`Huỷ đơn ${d.code}`} confirm="Huỷ đơn & nhả hàng" onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/b2b/orders/${id}/cancel`, { reason }); toast("Đã huỷ đơn", "ok"); setMode(""); o.reload(); }} />}
      {mode === "return" && d && <ReturnDialog d={d} onClose={() => setMode("")} onDone={() => { setMode(""); o.reload(); }} />}
    </Trang>
  );
}

/** Trả hàng sỉ: chọn dòng, nhập lại kho hay huỷ (hao hụt), cách hoàn tiền, xem trước thuế. */
function ReturnDialog({ d, onClose, onDone }: { d: any; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState("debt");
  const [busy, setBusy] = useState(false);
  const chosen = d.lines.filter((l: any) => (q[l.id] ?? 0) > 0);
  const delivered = (l: any) => (l.qtyMilli > 0 ? (l.deliveredMilli * l.qty) / l.qtyMilli : 0);
  const amount = (l: any) => { const dl = delivered(l); const f = dl ? (q[l.id] ?? 0) / dl : 0; return Math.round(l.lineTotal * f); };
  const goods = chosen.reduce((s: number, l: any) => s + amount(l), 0);
  const vat = chosen.reduce((s: number, l: any) => s + (l.vatRateBp > 0 ? Math.round((amount(l) * l.vatRateBp) / 10000) : 0), 0);
  const go = async () => {
    setBusy(true);
    try {
      const r: any = await post(`/b2b/orders/${d.id}/returns`, { lines: chosen.map((l: any) => ({ orderLineId: l.id, qty: q[l.id], unit: l.unit, restock, reason: reason.trim() })), refund: { mode } }, { silent: true });
      toast(`Đã lập hoá đơn điều chỉnh ${r.invoice.code} (${vnd(r.invoice.total)})${r.refund?.status === "failed" ? ". Hoàn tiền chưa thực hiện được, hoàn ở màn Công nợ" : ""}`, "ok");
      onDone();
    } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={620}>
      <VStack gap={3}>
        <Heading level={4}>Trả hàng sau hoá đơn</Heading>
        <Banner status="info" title="Hoá đơn gốc không bị sửa" description="Hệ thống lập hoá đơn điều chỉnh âm. Quá số ngày cho phép: cần quyền duyệt và không nhập lại kho." />
        {d.lines.map((l: any) => (
          <HStack key={l.id} justify="between" align="center" wrap="wrap" gap={2}>
            <VStack gap={0}><Text weight="semibold">{l.productName}</Text><Text type="supporting" size="xsm">Đã giao {Math.round(delivered(l) * 1000) / 1000} {unitLabel(l.unit)}</Text></VStack>
            <NumberInput label={`Trả (${unitLabel(l.unit)})`} size="sm" value={q[l.id] || undefined} min={0} max={delivered(l)} step={0.5} onChange={(v: number) => setQ({ ...q, [l.id]: Math.min(v || 0, delivered(l)) })} width={150} />
          </HStack>
        ))}
        <Switch label="Nhập lại kho đúng lô gốc (tắt = huỷ / hao hụt)" value={restock} onChange={setRestock} />
        <TextInput label="Lý do trả" value={reason} onChange={setReason} />
        <SegmentedControl label="Cách hoàn" value={mode} onChange={setMode} size="sm">
          <SegmentedControlItem value="debt" label="Trừ vào công nợ" /><SegmentedControlItem value="keep_credit" label="Giữ số dư có" /><SegmentedControlItem value="cash" label="Hoàn tiền mặt" /><SegmentedControlItem value="transfer" label="Hoàn chuyển khoản" />
        </SegmentedControl>
        {chosen.length > 0 && <Card variant="muted" padding={3}><VStack gap={0.5}><Text size="sm">Tiền hàng trả: {vnd(goods)}</Text><Text size="sm">Thuế hoàn: {vnd(vat)}</Text><Text weight="semibold">Giảm công nợ / số dư có: {vnd(goods + vat)}</Text></VStack></Card>}
        <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label="Lập hoá đơn điều chỉnh" variant="primary" isDisabled={busy || !chosen.length || reason.trim().length < 2} onClick={go} /></HStack>
      </VStack>
    </Modal>
  );
}
