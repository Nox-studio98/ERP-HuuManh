// N7 + N10: huỷ hoá đơn có xem trước hậu quả, và huỷ hàng loạt.
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { post } from "../../api";
import { useAsync } from "../../components/ui";
import { get } from "../../api";
import { toast } from "../../components/toast";
import { METHODS, money, qtyText } from "../../format";
import { Dlg } from "./kit";

export function VoidDialog({ order, isOpen, setOpen, onDone }: { order: { id: number; code: string }; isOpen: boolean; setOpen: (v: boolean) => void; onDone: () => void }) {
  const pv = useAsync(() => (isOpen ? get(`/orders/${order.id}/void-preview`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [isOpen, order.id]);
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const p = pv.data;
  const run = async () => { setBusy(true); try { await post(`/orders/${order.id}/void`, { reason }); toast("Đã huỷ đơn", "ok"); setOpen(false); onDone(); } catch {} finally { setBusy(false); } };
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title={`Huỷ hoá đơn ${order.code}`} subtitle="Xem trước hậu quả trước khi huỷ" width={600}
      footer={<><Button label="Quay lại" onClick={() => setOpen(false)} /><Button label={`Huỷ đơn ${order.code}`} variant="destructive" isLoading={busy} isDisabled={reason.trim().length < 3 || !p?.voidable} onClick={run} /></>}>
      {pv.loading ? <Skeleton height={120} /> : !p ? <Banner status="error" title="Không tải được xem trước" /> : !p.voidable ? <Banner status="error" title={p.blocker?.message ?? "Không huỷ được đơn này"} /> : (
        <VStack gap={3} data-testid="void-preview">
          <Card variant="muted" padding={3}>
            <VStack gap={1}>
              <Text type="label">Kho</Text>
              {p.stock.length ? p.stock.map((s: any, i: number) => <Text key={i} type="supporting">Nhập lại {qtyText(s.qtyMilli)} {s.productName} vào lô {s.lotCode}</Text>) : <Text type="supporting" color="secondary">Không có hàng cần nhập lại.</Text>}
            </VStack>
          </Card>
          <Card variant="muted" padding={3}>
            <VStack gap={1}>
              <Text type="label">Tiền</Text>
              <Text type="supporting">Hoàn tiền mặt {money(p.money.cash.amount)}{p.money.cash.amount > 0 ? (p.money.cash.shiftKind === "current" ? ` — trừ vào két ca đang mở #${p.money.cash.currentShiftId}` : ` — trừ vào két ca #${p.money.cash.shiftId}`) : ""}</Text>
              {p.money.manualRefund.map((m: any) => <Text key={m.method} type="supporting">{METHODS[m.method] ?? m.method} {money(m.amount)}: hệ thống chỉ đánh dấu đã hoàn — cửa hàng tự hoàn lại cho khách.</Text>)}
              {p.debt ? <Text type="supporting">Đơn còn ghi nợ: phát hành hoá đơn điều chỉnh giảm {money(p.debt.amount)}.</Text> : null}
            </VStack>
          </Card>
          <Text type="supporting" color="secondary">Phiếu thu đã lập là bất biến nên không có tuỳ chọn "giữ phiếu thu".</Text>
        </VStack>
      )}
      <TextInput label="Lý do huỷ (bắt buộc)" value={reason} onChange={setReason} />
    </Dlg>
  );
}

export function BulkVoidDialog({ ids, isOpen, setOpen, onDone }: { ids: number[]; isOpen: boolean; setOpen: (v: boolean) => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [res, setRes] = useState<any>(null);
  const run = async () => { setBusy(true); try { setRes(await post("/orders/void/bulk", { ids, reason })); onDone(); } catch {} finally { setBusy(false); } };
  return (
    <Dlg isOpen={isOpen} setOpen={(v) => { setOpen(v); if (!v) setRes(null); }} title={`Huỷ ${ids.length} hoá đơn`} subtitle="Mỗi đơn huỷ riêng; đơn không huỷ được sẽ báo lý do"
      footer={res ? <Button label="Xong" variant="primary" onClick={() => { setOpen(false); setRes(null); }} /> : <><Button label="Quay lại" onClick={() => setOpen(false)} /><Button label="Huỷ hàng loạt" variant="destructive" isLoading={busy} isDisabled={reason.trim().length < 3 || ids.length > 50} onClick={run} /></>}>
      {ids.length > 50 ? <Banner status="warning" title="Tối đa 50 đơn mỗi lần" /> : null}
      {res ? (
        <VStack gap={2} data-testid="bulk-void-result">
          <Banner status={res.failed ? "warning" : "success"} title={`Đã huỷ ${res.ok}/${res.requested} đơn`} />
          {res.results.filter((r: any) => !r.ok).map((r: any) => <HStack key={r.id} gap={2}><Text type="supporting">Đơn #{r.id}:</Text><Text type="supporting" color="secondary">{r.error}</Text></HStack>)}
        </VStack>
      ) : <TextInput label="Lý do chung (bắt buộc)" value={reason} onChange={setReason} />}
    </Dlg>
  );
}
