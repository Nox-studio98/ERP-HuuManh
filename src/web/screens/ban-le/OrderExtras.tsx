// Chi tiết hoá đơn: lịch sử thanh toán (kèm tiền khách đưa), lịch sử giao hàng, QR thu nợ lẻ (dùng mã HDS của hoá đơn nợ).
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { QrImage } from "../../components/QrImage";
import { toast } from "../../components/toast";
import { METHODS, fmtDateTime, money } from "../../format";

function Kv({ k, v }: { k: string; v: string }) {
  return <HStack hAlign="between" gap={3}><Text color="secondary">{k}</Text><Text hasTabularNumbers weight="medium">{v}</Text></HStack>;
}

export const isDeliveryOrder = (d: any) => d.source === "pos" || !!d.receiverName || !!d.carrier;
export type OrderTab = "info" | "pay" | "ship";

/** Thanh 3 tab của chi tiết hoá đơn (BL3): Thông tin / Lịch sử thanh toán / Lịch sử giao hàng (chỉ đơn giao). */
export function OrderTabsBar({ d, tab, onChange }: { d: any; tab: OrderTab; onChange: (t: OrderTab) => void }) {
  return (
    <SegmentedControl label="Chi tiết hoá đơn" size="sm" value={tab} onChange={(v) => onChange(v as OrderTab)}>
      <SegmentedControlItem value="info" label="Thông tin" />
      <SegmentedControlItem value="pay" label="Lịch sử thanh toán" />
      {isDeliveryOrder(d) ? <SegmentedControlItem value="ship" label="Lịch sử giao hàng" /> : null}
    </SegmentedControl>
  );
}

export function OrderExtras({ d, tab }: { d: any; tab: "pay" | "ship" }) {
  const cr = d.credit;
  return (
    <VStack gap={3} data-testid="order-extras">
      {tab === "pay" ? (
        <VStack gap={2}>
          {(d.payments ?? []).length === 0 ? <Text color="secondary">Chưa có khoản thanh toán.</Text> : (d.payments as any[]).map((p) => (
            <Card key={p.id} variant="muted" padding={3}>
              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <HStack gap={2} vAlign="center"><Text weight="medium">{METHODS[p.method] ?? p.method}</Text>{p.status !== "confirmed" ? <Badge variant="warning" label={p.status === "refunded" ? "Đã hoàn" : p.status} /> : null}</HStack>
                  <Text weight="semibold" hasTabularNumbers>{money(p.amount)}</Text>
                </HStack>
                <Text type="supporting" color="secondary">{fmtDateTime(p.createdAt)}{p.ref ? ` · ${p.ref}` : ""}</Text>
                {p.tendered != null && p.tendered > p.amount ? <Text type="supporting" color="secondary">Khách đưa {money(p.tendered)} · thối {money(p.tendered - p.amount)}</Text> : null}
              </VStack>
            </Card>
          ))}
          {cr && cr.outstanding > 0 ? (
            <Card variant="muted" padding={3}>
              <VStack gap={2} data-testid="order-debt-qr">
                <Kv k={`Còn nợ (${cr.invoiceCode})`} v={money(cr.outstanding)} />
                <Text type="supporting" color="secondary">Hạn thanh toán {cr.dueDate}. Thu tay ở nút "Thu nợ" của màn Bán hàng, hoặc cho khách quét mã bên dưới (tự gạch nợ khi tiền về).</Text>
                {cr.qrPayload ? (
                  <HStack gap={4} vAlign="center" wrap="wrap">
                    <QrImage value={cr.qrPayload} size={160} label={`Mã VietQR thu nợ ${money(cr.outstanding)}`} />
                    <VStack gap={2}>
                      <Text weight="semibold">{cr.payCode}</Text>
                      <Button label="Sao chép nội dung" size="sm" onClick={() => { void navigator.clipboard?.writeText(String(cr.payCode)); toast("Đã sao chép mã thanh toán", "ok"); }} />
                    </VStack>
                  </HStack>
                ) : <Text type="supporting" color="secondary">Chưa bật SePay nên chưa có mã QR — thu tiền tay.</Text>}
              </VStack>
            </Card>
          ) : null}
        </VStack>
      ) : (
        <VStack gap={2}>
          <Kv k="Người nhận" v={d.receiverName ?? "—"} />
          <Kv k="Điện thoại" v={d.receiverPhone ?? "—"} />
          <Kv k="Địa chỉ" v={d.shipAddress ?? "—"} />
          {d.carrier ? <Kv k="Xe ngoài" v={`${d.carrier}${d.carrierTrackingNo ? ` · ${d.carrierTrackingNo}` : ""}`} /> : null}
          <Kv k="Trạng thái" v={d.status} />
        </VStack>
      )}
    </VStack>
  );
}
