import { useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Card } from "@astryxdesign/core/Card";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Send, Copy, Undo2, FileText, Pencil, Truck } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { fmtDay, unitLabel } from "../../format";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { HStack, VStack, Gate, Kpi, KpiRow, StatusBadge, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import ReturnDialog from "./Return";
import { vatLabel } from "../b2b/OrderLines";

const vatByRate = (lines: any[]) => {
  const m = new Map<number, number>();
  for (const l of lines) if (l.vatRateBp > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + l.vatAmount);
  return [...m].sort((a, b) => a[0] - b[0]);
};

const HOAT_DONG: Record<string, string> = {
  "b2b_order.create": "Tạo đơn", "b2b_order.update": "Sửa đơn", "b2b_order.confirm": "Xác nhận, giữ lô", "b2b_order.cancel": "Huỷ đơn", "b2b_order.merge": "Gộp đơn", "b2b_order.return": "Trả hàng",
  "approval.request": "Gửi chủ duyệt", "approval.approved": "Chủ đã duyệt", "approval.rejected": "Chủ từ chối", "delivery.pick": "Soạn hàng", "delivery.scan": "Quét lô khi soạn", "delivery.ready": "Soạn xong, chờ giao",
  "delivery.ship": "Xuất giao", "delivery.confirm": "Giao & lập hoá đơn", "delivery.fail": "Giao thất bại",
};
const GIAO_TT: Record<string, { label: string; variant: "neutral" | "info" | "success" | "warning" | "error" }> = {
  picking: { label: "Đang soạn", variant: "warning" }, ready: { label: "Chờ giao", variant: "info" }, shipping: { label: "Đang giao", variant: "warning" }, delivered: { label: "Đã giao", variant: "success" }, completed: { label: "Đã giao", variant: "success" }, failed: { label: "Giao thất bại", variant: "error" },
};
const gioVN = (at: string) => {
  const t = new Date(/Z|\+/.test(at) ? at : at.replace(" ", "T") + "Z");
  if (Number.isNaN(t.getTime())) return at;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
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
    { key: "r", header: "Giữ tồn", width: pixel(120), renderCell: (l) => { if (l.isService) return <Badge variant="neutral" label="Dịch vụ" />; const r = l.qtyMilli ? l.reservedMilli / l.qtyMilli : 0; return r >= 1 ? <Badge variant="success" label="Đã giữ đủ" /> : r > 0 ? <Badge variant="warning" label={`Giữ ${Math.round(r * 100)}%`} /> : <Badge variant="neutral" label="Chưa giữ" />; } },
    ...(d?.vatByLine ? [{ key: "v", header: "Thuế", width: pixel(150), renderCell: (l: any) => <Text hasTabularNumbers>{vatLabel(l.vatRateBp)}{l.vatAmount ? ` · ${vnd(l.vatAmount)}` : ""}</Text> }] : []),
    ...(d?.lines?.some((l: any) => l.discount) ? [{ key: "ck", header: "Chiết khấu", align: "end" as const, width: pixel(100), renderCell: (l: any) => <Tien v={l.discount ? vnd(l.discount) : "—"} /> }] : []),
    { key: "t", header: "Thành tiền", align: "end", width: pixel(120), renderCell: (l) => <Tien v={vnd(l.lineTotal)} bold /> },
  ];
  const menu: any[] = d ? [
    ...(["draft", "new", "confirmed"].includes(d.status) && can("b2b.write") ? [{ label: "Sửa đơn", icon: <Pencil size={16} />, onClick: () => navigate(`/b2b-orders/${id}/sua`) }] : []),
    ...(can("b2b.write") ? [{ label: "Sao chép đơn", icon: <Copy size={16} />, onClick: () => navigate(`/b2b-orders/moi?copy=${id}`) }] : []),
    ...(d.status === "completed" && d.invoiceId && can("b2b.write") ? [{ label: "Trả hàng", icon: <Undo2 size={16} />, onClick: () => setMode("return") }] : []),
    ...(d.invoiceId ? [{ label: "Xem hoá đơn", icon: <FileText size={16} />, onClick: () => navigate(`/invoices?id=${d.invoiceId}`) }] : []),
    ...(["draft", "new", "confirmed", "preparing", "delivery_failed"].includes(d.status) && can("b2b.write") ? [{ type: "divider" }, { label: "Huỷ đơn", variant: "destructive", onClick: () => setMode("cancel") }] : []),
  ] : [];
  const openDel = d?.deliveries?.find((x: any) => ["picking", "ready", "shipping"].includes(x.status));

  return (
    <Trang title={d ? `Đơn ${d.code}` : "Đơn sỉ"} hint={undefined}
      actions={d ? (
        <HStack gap={2} wrap="wrap" align="center">
          {d.status !== "cancelled" && <Button label="Gửi tin Zalo" data-testid="msg-open" icon={<Send size={16} />} onClick={() => setMode("zalo")} />}
          {menu.length > 0 && <DropdownMenu button={{ label: "Khác" }} items={menu} />}
          {!nho && ["draft", "new", "delivery_failed"].includes(d.status) && can("b2b.write") && <Button label={d.status === "draft" ? "Giữ hàng" : "Giữ hàng lại"} variant="primary" isDisabled={busy} onClick={confirm} />}
          {!nho && d.status === "confirmed" && can("b2b.deliver") && <Button label="Soạn hàng" variant="primary" icon={<Truck size={16} />} isDisabled={busy} onClick={pick} />}
        </HStack>) : undefined}
      footer={nho && d && ((["draft", "new", "delivery_failed"].includes(d.status) && can("b2b.write")) || (d.status === "confirmed" && can("b2b.deliver"))) ? (
        <HStack justify="between" align="center" gap={3}>
          <VStack gap={0}><Text type="supporting" size="xsm">Giá trị đơn</Text><Text weight="semibold" hasTabularNumbers>{vnd(d.total)}</Text></VStack>
          {d.status === "confirmed" ? <Button label="Soạn hàng" variant="primary" isDisabled={busy} onClick={pick} /> : <Button label={d.status === "draft" ? "Giữ hàng" : "Giữ hàng lại"} variant="primary" isDisabled={busy} onClick={confirm} />}
        </HStack>) : undefined}
      phai={d ? (
        <VStack gap={5}>
          <VStack gap={2}><Heading level={5}>Phiếu giao & hoá đơn</Heading>
            {d.deliveries.map((x: any) => { const t = GIAO_TT[x.status] ?? { label: x.status, variant: "neutral" as const }; return (
              <Card key={x.id} padding={3}><VStack gap={1}>
                <HStack justify="between" align="center"><Text weight="semibold">{x.code}</Text><Badge variant={t.variant} label={t.label} /></HStack>
                <Text type="supporting" size="xsm">{x.receiverName ? `Người nhận ${x.receiverName}` : "Chưa có người nhận"}</Text>
                <HStack><Button label={["picking", "ready", "shipping"].includes(x.status) ? "Mở phiếu" : "Xem phiếu"} size="sm" onClick={() => navigate(`/deliveries/${x.id}`)} /></HStack>
              </VStack></Card>); })}
            {d.invoices.map((x: any) => (
              <Card key={x.id} padding={3}><VStack gap={1}>
                <HStack justify="between" align="center"><Text weight="semibold">{x.code}</Text><Text size="sm" hasTabularNumbers>{vnd(x.total)}</Text></HStack>
                <Text type="supporting" size="xsm">{x.kind === "adjustment" ? "Hoá đơn điều chỉnh" : "Hoá đơn bán hàng"} · hạn {fmtDay(x.dueDate)}</Text>
                <HStack><Button label="Xem hoá đơn" size="sm" onClick={() => navigate(`/invoices?id=${x.id}`)} /></HStack>
              </VStack></Card>))}
            {!d.deliveries.length && !d.invoices.length && <Card padding={3}><Text type="supporting" size="xsm">Chưa có phiếu giao. Hoá đơn lập khi giao xong.</Text></Card>}
          </VStack>
          <VStack gap={2}><Heading level={5}>Công nợ công ty mẹ</Heading>
            <HStack justify="between"><Text size="sm">Dư nợ chung</Text><Text size="sm" weight="semibold" hasTabularNumbers>{vnd(d.credit.balance)}</Text></HStack>
            <HStack justify="between"><Text size="sm">Quá hạn</Text><Text size="sm" hasTabularNumbers>{vnd(d.credit.overdueAmount)}</Text></HStack>
            {d.credit.creditLimit > 0 && <ProgressBar label="Hạn mức đã dùng" value={Math.max(0, Math.min(100, Math.round((d.credit.balance / d.credit.creditLimit) * 100)))} hasValueLabel variant={d.credit.balance > d.credit.creditLimit * 0.9 ? "error" : "success"} />}
            <Text type="supporting" size="xsm">Hạn mức chung {vnd(d.credit.creditLimit)} · còn được nợ {vnd(d.credit.available)}</Text>
            <HStack><Button label="Xem công nợ theo chi nhánh" size="sm" onClick={() => navigate(`/debts?customer=${d.customerId}`)} /></HStack>
          </VStack>
          <VStack gap={2}><Heading level={5}>Lịch sử đơn</Heading>
            {((hist.data as any)?.items ?? []).length ? (
              <Stepper activeStep={0} orientation="vertical" density="compact" label="Lịch sử đơn">
                {(hist.data as any).items.slice(0, 10).map((x: any, i: number) => <Step key={x.id} step={i} label={HOAT_DONG[x.action] ?? x.action} description={`${gioVN(x.at)} · ${x.userName ?? "Hệ thống"}`} />)}
              </Stepper>
            ) : <Text type="supporting" size="xsm">Chưa có lịch sử.</Text>}
          </VStack>
        </VStack>) : undefined}>
      <Gate loading={o.loading} error={!!o.err && !d} onRetry={o.reload}>
        {d && (
          <VStack gap={4}>
            <HStack gap={3} align="center" wrap="wrap"><StatusBadge status={d.status} /><Text>{d.customerName} · <Text weight="semibold">{d.addressLabel ?? "—"}</Text> · giao {fmtDay(d.deliveryDate)}{d.deliveryWindow ? `, ${d.deliveryWindow}` : ""}</Text></HStack>
            {d.status === "cancelled" && <Banner status="info" title="Đơn đã huỷ" description="Hàng đã giữ được trả về kho; đơn không còn tính vào công nợ hoặc hạn mức." />}
            {d.mergedInto && <Banner status="info" title={`Đã gộp vào đơn ${d.mergedInto.code}`} description="Đơn này không còn hiệu lực; hàng và giữ tồn nằm ở đơn gộp." endContent={<Button label="Mở đơn gộp" size="sm" onClick={() => navigate(`/b2b-orders/${d.mergedInto.id}`)} />} />}
            {d.mergedFrom?.length > 0 && <Banner status="info" title={`Gộp từ ${d.mergedFrom.map((x: any) => x.code).join(", ")}`} />}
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
            {openDel && <HStack><Button label={`Mở phiếu giao ${openDel.code}`} onClick={() => navigate(`/deliveries/${openDel.id}`)} /></HStack>}
          </VStack>
        )}
      </Gate>
      {mode === "zalo" && d && <ZaloSheet orderId={id} onClose={() => setMode("")} />}
      {mode === "cancel" && d && <ReasonDialog title={`Huỷ đơn ${d.code}`} confirm="Huỷ đơn & nhả hàng" onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/b2b/orders/${id}/cancel`, { reason }); toast("Đã huỷ đơn", "ok"); setMode(""); o.reload(); }} />}
      {mode === "return" && d && <ReturnDialog d={d} onClose={() => setMode("")} onDone={() => { setMode(""); o.reload(); }} />}
    </Trang>
  );
}
