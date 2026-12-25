// P5: chi tiết hoá đơn trên điện thoại (Astryx): thông tin, dòng hàng, tổng tiền, thanh toán; menu ⋯ và chia sẻ Zalo bằng ảnh.
// Chỉ phần hiển thị — hành động (trả hàng, huỷ, điều chỉnh…) là các hàm do OrderDetail truyền xuống, cùng nghiệp vụ với máy tính.
import { useState } from "react";
import { Copy, Download, Link2, MessageCircle, MoreVertical, Printer } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { Item } from "@astryxdesign/core/Item";
import { Text } from "@astryxdesign/core/Text";
import { lineName, receiptText } from "../../components/Receipt";
import { toast } from "../../components/toast";
import { CHANNELS, METHODS, ORDER_STATUS, fmtDateTime, money, qtyText } from "../../format";
import { downloadReceiptImage, shareReceiptImage } from "../../lib/receipt-image";
import { OrderExtras, OrderTabsBar, type OrderTab } from "./OrderExtras";
import { OrderDeliveryPhotos } from "../../components/OrderDeliveryPhotos";
import { MScreen } from "./mobile-kit";

export type OrderActions = {
  onReceipt?: () => void; onCopy?: () => void; onMeta?: () => void; onReturn?: () => void; onExchange?: () => void; onCorrect?: () => void; onVoid?: () => void;
  onSetPrices?: () => void; onCollectDebt?: () => void; onIssueInvoice?: () => void;
  ops?: { label: string; onClick: () => void };
};

export const statusVariant = (o: any): "success" | "error" | "warning" | "info" | "neutral" =>
  o.status === "completed" ? "success" : o.status === "cancelled" ? "error" : o.status === "returned" ? "warning" : o.status === "delivery_failed" ? "error" : "info";
export const statusLabel = (o: any) => (o.kind === "return" ? "Trả hàng" : ORDER_STATUS[o.status] ?? o.status);

const Kv = ({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: "accent" }) => (
  <HStack hAlign="between" vAlign="center" gap={3}>
    <Text type={strong ? "label" : "body"} color={strong ? "primary" : "secondary"}>{k}</Text>
    <Text type={strong ? "large" : "body"} weight={strong ? "semibold" : "medium"} color={tone === "accent" ? "accent" : "primary"} hasTabularNumbers>{v}</Text>
  </HStack>
);

export function MobileOrderView({ d, tab, onTab, onBack, onOpen, onPhotosChanged, actions }: { d: any; tab: OrderTab; onTab: (t: OrderTab) => void; onBack: () => void; onOpen: (id: number) => void; onPhotosChanged?: () => void; actions: OrderActions }) {
  const [share, setShare] = useState(false);
  const a = actions;
  const names: Record<number, string> | undefined = undefined;
  const hasMenu = !!(a.ops || a.onSetPrices || a.onCollectDebt || a.onIssueInvoice || a.onReturn || a.onExchange || a.onCorrect || a.onMeta || a.onCopy || a.onVoid);
  const copyText = async () => { try { await navigator.clipboard.writeText(receiptText(d, names)); toast("Đã sao chép nội dung hoá đơn", "ok"); } catch { toast("Không sao chép được", "error"); } setShare(false); };
  const copyLink = async () => { try { await navigator.clipboard.writeText(`${location.origin}/orders?open=${d.id}`); toast("Đã sao chép liên kết (chỉ người đăng nhập của cửa hàng mở được)", "ok"); } catch { toast("Không sao chép được", "error"); } setShare(false); };
  const sign = d.kind === "return" ? "-" : "";
  const paid = (d.payments ?? []).filter((p: any) => p.status === "confirmed" && p.method !== "credit");
  return (
    <MScreen testId="m-order" onBack={onBack} backLabel="Về danh sách hoá đơn"
      title={<HStack gap={2} vAlign="center"><Heading level={3}>{d.code}</Heading><Badge label={statusLabel(d)} variant={statusVariant(d)} /></HStack>}
      right={hasMenu ? (
        <span data-testid="m-order-menu">
          <DropdownMenu button={{ label: "Thao tác", variant: "ghost", isIconOnly: true, icon: <Icon icon={MoreVertical} /> }} hasChevron={false} alignment="end">
            {a.ops ? <DropdownMenuItem label={a.ops.label} onClick={a.ops.onClick} /> : null}
            {a.onSetPrices ? <DropdownMenuItem label="Điền giá (dòng 0đ)" onClick={a.onSetPrices} /> : null}
            {a.onCollectDebt ? <DropdownMenuItem label="Thu nợ" onClick={a.onCollectDebt} /> : null}
            {a.onIssueInvoice ? <DropdownMenuItem label="Xuất HĐĐT" onClick={a.onIssueInvoice} /> : null}
            {a.onReturn ? <DropdownMenuItem label="Trả hàng" onClick={a.onReturn} /> : null}
            {a.onExchange ? <DropdownMenuItem label="Đổi hàng" onClick={a.onExchange} /> : null}
            {a.onReceipt ? <DropdownMenuItem label="In" onClick={a.onReceipt} /> : null}
            <DropdownMenuItem label="Chia sẻ" onClick={() => setShare(true)} />
            {a.onCopy ? <DropdownMenuItem label="Sao chép sang hoá đơn mới" onClick={a.onCopy} /> : null}
            {a.onMeta ? <DropdownMenuItem label="Sửa thông tin" onClick={a.onMeta} /> : null}
            {a.onCorrect ? <DropdownMenuItem label="Điều chỉnh" onClick={a.onCorrect} /> : null}
            {a.onVoid ? <DropdownMenuDivider /> : null}
            {a.onVoid ? <DropdownMenuItem label="Huỷ hoá đơn" variant="destructive" onClick={a.onVoid} /> : null}
          </DropdownMenu>
        </span>
      ) : undefined}
      footer={<HStack gap={2}>
        {a.onReceipt ? <Button label="In" icon={<Icon icon={Printer} />} width="100%" onClick={a.onReceipt} /> : null}
        <Button label="Chia sẻ Zalo" variant="primary" icon={<Icon icon={MessageCircle} />} width="100%" data-testid="m-order-share" onClick={() => setShare(true)} />
      </HStack>}>
      {d.voidReason ? <Banner status="error" title={`Đã huỷ: ${d.voidReason}`} /> : null}
      {d.correction ? <Banner status="info" title={d.correction.role === "replacement" ? "Đơn này thay thế đơn đã sửa" : "Đơn đã được sửa — đơn thay thế"} endContent={<Button label={d.correction.linkedCode} size="sm" onClick={() => onOpen(d.correction.linkedId)} />} /> : null}
      {d.kind === "return" && !d.originalOrderId ? <Banner status="info" title="Trả hàng nhanh (không có hoá đơn gốc)" description={d.note || undefined} /> : null}
      {d.exchange ? <Banner status="info" title={`${d.exchange.role === "new_sale" ? "Đơn đổi hàng từ đơn" : "Phiếu trả của lần đổi hàng, đơn mới:"} ${d.exchange.linkedCode}`} /> : null}
      <Card variant="muted" padding={3}>
        <VStack gap={1}>
          <Text weight="semibold">{d.customerName ?? "Khách lẻ"}{d.customerPhone ? ` · ${d.customerPhone}` : ""}</Text>
          {d.address?.label ? <Text type="supporting" color="secondary">Chi nhánh: {d.address.label}{d.address.address ? ` — ${d.address.address}` : ""}</Text> : null}
          <Text type="supporting" color="secondary">{fmtDateTime(d.createdAt)} · {d.sourceName ?? CHANNELS[d.channel] ?? d.channel} · Người bán {d.sellerName ?? d.cashierName ?? "—"}</Text>
          {d.sellerId && d.sellerId !== d.createdBy && d.cashierName ? <Text type="supporting" color="secondary">Thu ngân {d.cashierName}</Text> : null}
          {d.invoice?.einvoiceStatus === "issued" ? <Badge label={`HĐĐT ${d.invoice.einvoiceNo ?? d.invoice.code}`} variant="success" /> : d.invoice?.einvoiceStatus === "queued" ? <Badge label="Đang xuất HĐĐT" variant="info" /> : null}
          {d.noPriceLines > 0 ? <Badge label={`${d.noPriceLines} dòng chờ giá (0đ)`} variant="warning" /> : null}
          {d.note ? <Text type="supporting" color="secondary">Ghi chú: {d.note}</Text> : null}
        </VStack>
      </Card>
      <OrderTabsBar d={d} tab={tab} onChange={onTab} />
      {tab !== "info" ? <OrderExtras d={d} tab={tab} /> : (
        <>
          <VStack gap={0} data-testid="m-order-lines">
            {(d.lines ?? []).map((l: any) => (
              <Item key={l.id} label={lineName(l)} description={`${qtyText(l.qtyShown, l.unit)} × ${money(l.priceShown)}${l.discount ? ` · giảm ${money(l.discount)}` : ""}${l.note ? ` · ${l.note}` : ""}`}
                endContent={<Text weight="semibold" hasTabularNumbers>{money(l.lineTotal)}</Text>} />
            ))}
          </VStack>
          <Divider />
          <VStack gap={2}>
            {d.discount ? <Kv k="Giảm giá" v={`-${money(d.discount)}`} /> : null}
            {(d.charges ?? []).map((c: any) => <Kv key={c.id ?? c.name} k={c.name} v={`+${money(c.amount)}`} />)}
            <Kv strong k={d.kind === "return" ? "Tổng hoàn" : "Khách cần trả"} v={`${sign}${money(d.total)}`} tone="accent" />
            {paid.map((p: any) => <Kv key={p.id} k={`Đã trả (${METHODS[p.method] ?? p.method})`} v={money(p.amount)} />)}
            {Number(d.invoice?.outstanding ?? d.credit?.outstanding ?? 0) > 0 ? <Kv k="Còn nợ" v={money(Number(d.invoice?.outstanding ?? d.credit?.outstanding ?? 0))} tone="accent" /> : null}
          </VStack>
          {d.kind === "sale" && (d.correctionHistory?.length ?? 0) > 0 ? (
            <Card data-testid="order-correction-history">
              <VStack gap={2}>
                <Text weight="semibold">Lịch sử sửa hoá đơn ({d.correctionHistory.length} lần)</Text>
                {d.correctionHistory.map((h: any) => (
                  <VStack key={h.id} gap={0}>
                    <HStack hAlign="between" gap={2}>
                      <Text type="supporting" color="secondary">{h.actorName ?? "Nhân viên"} · {fmtDateTime(h.at)}</Text>
                      {h.oldTotal != null && h.newTotal != null ? <Text type="supporting" weight="semibold" hasTabularNumbers>{money(h.oldTotal)} → {money(h.newTotal)}</Text> : null}
                    </HStack>
                    {h.reason ? <Text type="supporting" color="secondary">{h.reason}</Text> : null}
                  </VStack>
                ))}
              </VStack>
            </Card>
          ) : null}
          {d.kind === "sale" ? (
            <OrderDeliveryPhotos
              mobile
              orderId={d.id}
              orderCode={d.code}
              orderStatus={d.status}
              photos={d.deliveryPhotos ?? []}
              onChanged={() => onPhotosChanged?.()}
            />
          ) : null}
        </>
      )}
      <BottomSheet isOpen={share} onOpenChange={setShare} label="Chia sẻ hoá đơn" height="hug">
        <VStack gap={1} data-testid="m-share-sheet">
          <Heading level={3}>Chia sẻ {d.code}</Heading>
          <Item label="Gửi ảnh hoá đơn (Zalo…)" description="Chọn Zalo trong hộp chia sẻ của máy" startContent={<Icon icon={MessageCircle} />} onClick={() => { setShare(false); void shareReceiptImage(d, names); }} />
          <Item label="Tải ảnh hoá đơn" startContent={<Icon icon={Download} />} onClick={() => { setShare(false); void downloadReceiptImage(d, names); }} />
          <Item label="Sao chép nội dung" startContent={<Icon icon={Copy} />} onClick={copyText} />
          <Item label="Sao chép liên kết nội bộ" description="Chỉ người đã đăng nhập mở được" startContent={<Icon icon={Link2} />} onClick={copyLink} />
          {a.onReceipt ? <Item label="In hoá đơn" startContent={<Icon icon={Printer} />} onClick={() => { setShare(false); a.onReceipt!(); }} /> : null}
        </VStack>
      </BottomSheet>
    </MScreen>
  );
}
