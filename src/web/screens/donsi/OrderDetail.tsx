import { useEffect, useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Selector } from "@astryxdesign/core/Selector";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Send, Printer } from "lucide-react";
import { ApiError, get, post, put } from "../../api";
import { fmtDay, unitLabel } from "../../format";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { openPdf } from "../../download";
import { useAsync } from "../../components/ui";
import { HStack, VStack, Gate, Kpi, KpiRow, StatusBadge, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import ReturnDialog from "./Return";
import { vatLabel, sugLabel } from "../b2b/OrderLines";
import { MoneyBox } from "../../components/money-box";

const vatByRate = (lines: any[]) => {
  const m = new Map<number, number>();
  for (const l of lines) if (l.vatRateBp > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + l.vatAmount);
  return [...m].sort((a, b) => a[0] - b[0]);
};

/** Hộp thoại ở máy tính, ngăn kéo đáy ở điện thoại. `height="hug"`: ngăn kéo cao vừa nội dung (hộp xác nhận ngắn). */
export function Modal({ open, onClose, width = 520, height = "tall", children }: { open: boolean; onClose: () => void; width?: number; height?: "tall" | "hug"; children: React.ReactNode }) {
  const nho = useNarrow();
  return nho ? <BottomSheet isOpen={open} onOpenChange={(o) => !o && onClose()} label="Hộp thoại" height={height} padding={4}>{children}</BottomSheet> : <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={width}>{children}</Dialog>;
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
  const [plOpen, setPlOpen] = useState(false);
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
  const inPhieu = async (withPrice: boolean) => { setBusy(true); try { await openPdf("/b2b/print/delivery-notes", { orderIds: [id], withPrice }, `phieu-giao-${d?.code ?? id}.pdf`); } finally { setBusy(false); } };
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
  const openDel = d?.deliveries?.find((x: any) => ["picking", "ready", "shipping"].includes(x.status));

  return (
    <Trang title={d ? `Đơn ${d.code}` : "Đơn sỉ"} hint={d ? `${d.customerName} · giao ${fmtDay(d.deliveryDate)}${d.deliveryWindow ? " · " + d.deliveryWindow : ""} · ${d.addressLabel ?? ""}${d.priceLists?.length ? " · Bảng giá: " + d.priceLists.map((x: any) => x.name).join(", ") : ""}` : undefined}
      actions={<HStack gap={2} wrap="wrap">{d && ["draft", "new", "confirmed"].includes(d.status) && can("prices.setup") ? <Button label="Đổi bảng giá" variant="secondary" onClick={() => setPlOpen(true)} /> : null}<Button label="Đơn sỉ" variant="ghost" onClick={() => navigate("/b2b-orders")} />{d && <StatusBadge status={d.status} />}</HStack>}
      footer={nho && d && ((["draft", "new", "delivery_failed"].includes(d.status) && can("b2b.write")) || (d.status === "confirmed" && can("b2b.deliver"))) ? (
        <HStack justify="between" align="center" gap={3}>
          <VStack gap={0}><Text type="supporting" size="xsm">Giá trị đơn</Text><Text weight="semibold" hasTabularNumbers>{vnd(d.total)}</Text></VStack>
          {d.status === "confirmed" ? <Button label="Soạn hàng" variant="primary" isDisabled={busy} onClick={pick} /> : <Button label={d.status === "draft" ? "Giữ hàng" : "Giữ hàng lại"} variant="primary" isDisabled={busy} onClick={confirm} />}
        </HStack>) : undefined}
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
            {d.mergedInto && <Banner status="info" title={`Đã gộp vào đơn ${d.mergedInto.code}`} description="Đơn này không còn hiệu lực; hàng và giữ tồn nằm ở đơn gộp." endContent={<Button label="Mở đơn gộp" size="sm" onClick={() => navigate(`/b2b-orders/${d.mergedInto.id}`)} />} />}
            {d.mergedFrom?.length > 0 && <Banner status="info" title={`Gộp từ ${d.mergedFrom.map((x: any) => x.code).join(", ")}`} />}
            {d.status === "draft" && <Banner status="info" title="Đơn nháp" description="Chưa giữ hàng, chưa tính vào hạn mức. Bấm “Giữ hàng” khi khách chốt." />}
            {(blocked || (d.status === "new" && d.credit && (d.credit.overdueCount > 0 || d.credit.available < d.total))) && !blocked && <Banner status="warning" title="Đơn chưa giữ hàng" description={`Khách ${d.credit.overdueCount > 0 ? "đang có nợ quá hạn" : "có thể vượt hạn mức"}: nếu bị chặn, đơn sẽ được gửi chủ duyệt.`} />}
            {blocked && <Banner data-testid="credit-blocked" status="error" title="Đơn bị chặn công nợ" description={`Đã gửi chủ duyệt${blocked.approvalId ? ` — yêu cầu #${blocked.approvalId}` : ""}. Sau khi chủ duyệt, bấm “Giữ hàng lại”.`} />}
            {stockMsg && <Banner status="error" title={stockMsg} description="Nhập thêm hàng rồi bấm “Giữ hàng lại”." />}
            {d.awaitingStock && ["confirmed", "preparing"].includes(d.status) && <Banner status="info" title="Đơn đang chờ hàng về" description="Đã giữ phần có tồn, phần thiếu được gom vào đơn đặt NCC." />}
            {d.status !== "cancelled" && d.lines.some((l: any) => l.unitPrice === 0) && (
              <Banner data-testid="cho-gia" status="warning" title={`Còn ${d.lines.filter((l: any) => l.unitPrice === 0).length} dòng chưa có giá (phiếu 0 đồng)`}
                description={d.status === "completed" ? "Đơn đã giao: điền giá sẽ lập hoá đơn điều chỉnh tăng công nợ cho phần khách đã nhận." : "Điền giá khi đã chốt, không cần ghi tay lên phiếu."}
                endContent={can("sales.price_edit") ? <Button label="Điền giá" size="sm" variant="primary" onClick={() => setMode("price")} /> : undefined} />
            )}
            <KpiRow>
              <Kpi nhan="Giá trị đơn" gia={vnd(d.total)} />
              <Kpi nhan="Công nợ khách" gia={vnd(d.credit.balance)} />
              <Kpi nhan="Quá hạn" gia={vnd(d.credit.overdueAmount)} />
              <Kpi nhan="Còn được nợ" gia={vnd(d.credit.available)} />
            </KpiRow>
            <VStack gap={2} data-testid="order-invoice-info">
              <Heading level={5}>Thông tin xuất hoá đơn</Heading>
              {d.invoiceInfo?.source === "customer" && <Text type="supporting" size="sm">Chưa xuất hoá đơn — thông tin lấy từ hồ sơ khách.</Text>}
              <MetadataList columns={2} label={{ position: "top" }}>
                <MetadataListItem label="Tên công ty">{d.invoiceInfo?.name ?? "—"}</MetadataListItem>
                <MetadataListItem label="Mã số thuế">{d.invoiceInfo?.taxCode ?? "—"}</MetadataListItem>
                <MetadataListItem label="Địa chỉ">{d.invoiceInfo?.address ?? "—"}</MetadataListItem>
                <MetadataListItem label="Email">{d.invoiceInfo?.email ?? "—"}</MetadataListItem>
              </MetadataList>
            </VStack>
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
              {d.status !== "cancelled" && <Button label="In phiếu giao" data-testid="in-phieu-giao" icon={<Printer size={16} />} isDisabled={busy} onClick={() => inPhieu(false)} />}
              {d.status !== "cancelled" && can("prices.view_sell") && <Button label="In phiếu giao có giá" variant="ghost" isDisabled={busy} onClick={() => inPhieu(true)} />}
              {d.status !== "cancelled" && <Button label="Gửi tin Zalo" data-testid="msg-open" icon={<Send size={16} />} onClick={() => setMode("zalo")} />}
              {!nho && ["draft", "new", "delivery_failed"].includes(d.status) && can("b2b.write") && <Button label={d.status === "draft" ? "Giữ hàng" : "Giữ hàng lại"} variant="primary" isDisabled={busy} onClick={confirm} />}
              {!nho && d.status === "confirmed" && can("b2b.deliver") && <Button label="Soạn hàng" variant="primary" isDisabled={busy} onClick={pick} />}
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
      {plOpen && d ? <PriceListDialogB2b d={d} onClose={() => setPlOpen(false)} onDone={() => { setPlOpen(false); o.reload(); }} /> : null}
      {mode === "zalo" && d && <ZaloSheet orderId={id} onClose={() => setMode("")} />}
      {mode === "cancel" && d && <ReasonDialog title={`Huỷ đơn ${d.code}`} confirm="Huỷ đơn & nhả hàng" onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/b2b/orders/${id}/cancel`, { reason }); toast("Đã huỷ đơn", "ok"); setMode(""); o.reload(); }} />}
      {mode === "price" && d && <SetPriceDialog d={d} onClose={() => setMode("")} onDone={() => { setMode(""); o.reload(); }} />}
      {mode === "return" && d && <ReturnDialog d={d} onClose={() => setMode("")} onDone={() => { setMode(""); o.reload(); }} />}
    </Trang>
  );
}

/** Đổi tay bảng giá cho cả đơn sỉ (chủ / người duyệt): tính lại giá các dòng theo bảng chọn, ghi audit ở máy chủ. */
function PriceListDialogB2b({ d, onClose, onDone }: { d: any; onClose: () => void; onDone: () => void }) {
  const [opts, setOpts] = useState<{ id: number; name: string }[]>([]);
  const [sel, setSel] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { get("/price-lists/applicable", { channel: "b2b", customerId: d.customerId }, { silent: true }).then((r: any) => setOpts(r.items ?? [])).catch(() => {}); }, [d.customerId]);
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      await put(`/b2b/orders/${d.id}`, { priceListId: Number(sel), orderDiscount: d.discount || undefined, discountReason: d.discountReason || undefined, lines: d.lines.map((l: any) => ({ productId: l.productId, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp, ...(l.note ? { note: l.note } : {}) })) }, { silent: true });
      toast("Đã đổi bảng giá và tính lại giá các dòng", "ok"); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không đổi được bảng giá", "error"); } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} purpose="form" width={460}>
      <VStack gap={3} padding={4}>
        <Heading level={4}>Đổi bảng giá của đơn {d.code}</Heading>
        <Text type="supporting" size="sm">Giá các dòng được tính lại theo bảng giá chọn (vẫn chặn giá dưới biên). Thao tác được ghi nhật ký.</Text>
        <Selector label="Bảng giá" value={sel} hasClear onChange={(v: string | null) => setSel(v)} options={opts.map((x) => ({ value: String(x.id), label: x.name }))} placeholder="Chọn bảng giá" />
        <HStack gap={2} justify="end"><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Đổi bảng giá" isLoading={busy} isDisabled={!sel} onClick={save} /></HStack>
      </VStack>
    </Dialog>
  );
}

/**
 * Điền giá cho dòng "chờ giá" (0 đồng) — góp ý khách 9/12/2026: sếp điền giá trên máy thay vì ghi tay lên phiếu.
 * Gợi ý sẵn giá lần trước / giá nhập + % lãi khi có. Đơn đã giao: máy chủ lập hoá đơn điều chỉnh tăng công nợ.
 */
function SetPriceDialog({ d, onClose, onDone }: { d: any; onClose: () => void; onDone: () => void }) {
  const zero = d.lines.filter((l: any) => l.unitPrice === 0);
  const done = d.status === "completed";
  const [price, setPrice] = useState<Record<number, number | null>>({});
  const [sug, setSug] = useState<Record<number, any>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    post("/prices/quote-batch", { productIds: [...new Set(zero.map((l: any) => l.productId))], channel: "b2b", customerId: d.customerId }, { silent: true })
      .then((r: any) => {
        const s: Record<number, any> = {};
        const p: Record<number, number | null> = {};
        for (const l of zero) { const it = r.items?.[l.productId]; if (it?.unitPrice) { s[l.id] = it; p[l.id] = it.unitPrice; } }
        setSug(s); setPrice((old) => ({ ...p, ...old }));
      })
      .catch(() => {});
  }, [d.id]);
  const qtyOf = (l: any) => (done ? l.deliveredMilli : l.qtyMilli);
  const filled = zero.filter((l: any) => (price[l.id] ?? 0) > 0);
  const total = filled.reduce((s: number, l: any) => s + Math.round(((price[l.id] ?? 0) * qtyOf(l)) / 1000), 0);
  const save = async () => {
    setBusy(true);
    try {
      const r: any = await post(`/b2b/orders/${d.id}/set-prices`, { lines: filled.map((l: any) => ({ orderLineId: l.id, unitPrice: price[l.id] })) }, { silent: true });
      toast(r.priceAdjustment ? `Đã điền giá, lập hoá đơn điều chỉnh ${r.priceAdjustment.code}` : "Đã điền giá", "ok");
      onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không điền được giá", "error"); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={560} height="hug">
      <VStack gap={3} padding={4}>
        <Heading level={4}>Điền giá cho đơn {d.code}</Heading>
        <Text type="supporting" size="sm">{done ? "Đơn đã giao: hoá đơn gốc giữ nguyên, máy lập hoá đơn điều chỉnh tăng cho phần khách đã nhận (trừ phần đã trả)." : "Giá điền vào thay cho 0 đồng; phiếu in lại sẽ có giá."} Đơn giá theo đơn vị chính của hàng.</Text>
        {zero.map((l: any) => (
          <HStack key={l.id} gap={3} align="end" justify="between" wrap="wrap">
            <VStack gap={0}>
              <Text weight="semibold">{l.productName}</Text>
              <Text type="supporting" size="xsm">{done ? `Đã giao ${l.deliveredMilli / 1000}` : `${l.qty} ${unitLabel(l.unit)}`}{sug[l.id] ? ` · ${sug[l.id].source === "price_list" ? "Theo bảng giá" : sugLabel(sug[l.id])}` : ""}</Text>
            </VStack>
            <MoneyBox label={`Đơn giá ${l.productName}`} isLabelHidden width={160} allowEmpty placeholder="Đơn giá" value={price[l.id] ?? null} onChange={(v: number | null) => setPrice((p) => ({ ...p, [l.id]: v }))} />
          </HStack>
        ))}
        <HStack gap={2} justify="between" align="center" wrap="wrap">
          <Text size="sm">{done ? "Tăng công nợ khoảng" : "Thêm vào đơn"}: <Text weight="semibold" hasTabularNumbers>{vnd(total)}</Text> <Text type="supporting" size="xsm">(chưa thuế)</Text></Text>
          <HStack gap={2}><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button variant="primary" label={`Lưu giá ${filled.length}/${zero.length} dòng`} isLoading={busy} isDisabled={!filled.length} onClick={save} /></HStack>
        </HStack>
      </VStack>
    </Modal>
  );
}
