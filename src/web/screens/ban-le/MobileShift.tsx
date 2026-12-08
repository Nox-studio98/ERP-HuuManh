// P6: mở ca / đóng ca trên điện thoại (Astryx): đếm tiền theo mệnh giá bằng nút −/+ (stepper), tổng và chênh lệch hiện ngay.
// Chỉ phần hiển thị — trạng thái và hành động (mở ca, chốt ca, thu/chi két) do màn Pos (OpenShift) và ShiftClose truyền xuống.
import { Minus, Plus } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Item } from "@astryxdesign/core/Item";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Heading } from "@astryxdesign/core/Heading";
import { fmtDate, fmtDateTime, money, NUM_LOCALE } from "../../format";
import { PAY_LABEL, payTotals, type PayRow } from "../../components/pay-breakdown";
import { DENOMS, MoneyField, denomsTotal, type Denoms } from "./kit";
import { MScreen } from "./mobile-kit";
import { SkeletonLine } from "../../components/skeleton";
import { MoneyBox } from "../../components/money-box";

const nf = new Intl.NumberFormat(NUM_LOCALE);

/** Đếm tiền theo mệnh giá: mỗi mệnh giá một dòng, nút − / + và ô số tờ; thành tiền từng dòng bên dưới nhãn. */
export function DenomStepper({ value, onChange }: { value: Denoms; onChange: (d: Denoms) => void }) {
  const set = (d: number, n: number) => onChange({ ...value, [String(d)]: Math.min(100000, Math.max(0, Math.round(n) || 0)) });
  return (
    <VStack gap={0} data-testid="denom-stepper">
      {DENOMS.map((d) => {
        const n = value[String(d)] ?? 0;
        return (
          <Item key={d} label={`${nf.format(d)} ₫`} description={n > 0 ? `${n} tờ = ${nf.format(n * d)} ₫` : "chưa có tờ nào"}
            endContent={
              <HStack gap={1} vAlign="center">
                <IconButton label={`Bớt một tờ ${nf.format(d)}`} icon={<Icon icon={Minus} />} size="sm" isDisabled={n <= 0} onClick={() => set(d, n - 1)} />
                <NumberInput label={`Số tờ ${nf.format(d)}`} isLabelHidden size="sm" min={0} max={100000} isIntegerOnly value={n} onChange={(v) => set(d, v || 0)} width={72} />
                <IconButton label={`Thêm một tờ ${nf.format(d)}`} icon={<Icon icon={Plus} />} size="sm" onClick={() => set(d, n + 1)} />
              </HStack>} />
        );
      })}
    </VStack>
  );
}

const Kv = ({ k, v }: { k: string; v: string }) => (
  <HStack hAlign="between" vAlign="center" gap={3}><Text color="secondary">{k}</Text><Text weight="medium" hasTabularNumbers>{v}</Text></HStack>
);

export type MobileOpenShiftProps = {
  storeLine: string; allowed: boolean; busy: boolean; last: any | null; lastLoading: boolean;
  byDenom: boolean; onByDenom: (v: boolean) => void; denoms: Denoms; onDenoms: (d: Denoms) => void; cash: number; onCash: (n: number) => void; onOpen: () => void;
};

export function MobileOpenShift(p: MobileOpenShiftProps) {
  const l = p.last, kept = l ? (l.keptCash ?? l.countedCash) : 0;
  return (
    <MScreen testId="m-open-shift" title="Mở ca bán hàng" subtitle={`${p.storeLine} · ${fmtDate(new Date().toISOString())}`}
      footer={<>
        <HStack hAlign="between" vAlign="center"><Text color="secondary">Tiền đầu ca</Text><span data-testid="m-shift-total"><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{money(p.cash)}</Text></span></HStack>
        <Button label="Mở ca" variant="primary" size="lg" width="100%" isLoading={p.busy} isDisabled={!p.allowed} onClick={p.onOpen} />
        {!p.allowed ? <Text type="supporting" color="secondary">Bạn không có quyền mở ca.</Text> : null}
      </>}>
      {p.lastLoading ? <SkeletonLine width="100%" height={72} label="Đang tải ca trước" /> : l ? (
        <Banner status="info" container="card" title={`Ca trước: kiểm đếm ${money(l.countedCash)}${kept > 0 && kept !== l.countedCash ? `, giữ lại ${money(kept)}` : ""}`}
          description={`Ca #${l.id} · chốt ${fmtDateTime(l.closedAt)} · doanh thu ${money(l.revenue)} (${l.orderCount} đơn) · ${l.diffCash ? `${l.diffCash > 0 ? "thừa" : "thiếu"} ${money(Math.abs(l.diffCash))}` : "khớp tiền"}`}
          endContent={kept > 0 && !p.byDenom ? <Button label="Dùng số này" size="sm" onClick={() => p.onCash(kept)} /> : undefined} />
      ) : <Text color="secondary">Chưa có ca nào đã chốt. Đếm tiền mặt đầu ca trong két rồi nhập vào để bắt đầu bán hàng.</Text>}
      <Switch label="Đếm theo mệnh giá" value={p.byDenom} onChange={p.onByDenom} />
      {p.byDenom ? <><Text type="label">Đếm tiền theo mệnh giá</Text><DenomStepper value={p.denoms} onChange={p.onDenoms} /></>
        : <MoneyField label="Tiền đầu ca (₫)" value={p.cash} onChange={p.onCash} width="100%" description={l ? `Gợi ý: ca trước kiểm đếm ${money(l.countedCash)}` : undefined} />}
    </MScreen>
  );
}

export type MobileShiftCloseProps = {
  shift: { id: number; openingCash: number; openedAt?: string };
  expected?: number; formula?: any; byPayment?: PayRow[];
  counted: number; onCounted: (n: number) => void; byDenom: boolean; onByDenom: (v: boolean) => void; denoms: Denoms; onDenoms: (d: Denoms) => void;
  keptCash: number; onKeep: (n: number) => void; deposit: number; fundId: string; onFund: (id: string) => void; funds: { id: number; name: string }[];
  reason: string; onReason: (v: string) => void; needReason: boolean; queueCount: number; onSync: () => void; onMove: () => void;
  busy: boolean; canClose: boolean; onClose: () => void; onBack: () => void;
};

export function MobileShiftClose(p: MobileShiftCloseProps) {
  const diff = p.expected != null ? p.counted - p.expected : undefined;
  const f = p.formula;
  return (
    <MScreen testId="m-shift-close" title={`Chốt ca #${p.shift.id}`} subtitle={p.shift.openedAt ? `Mở lúc ${fmtDateTime(p.shift.openedAt)}` : undefined} onBack={p.onBack} backLabel="Về màn bán hàng"
      right={<Button label="Thu / chi két" size="sm" onClick={p.onMove} />}
      footer={<>
        <HStack hAlign="between" vAlign="center"><Text color="secondary">Đếm thực tế</Text><span data-testid="m-shift-total"><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{money(p.counted)}</Text></span></HStack>
        <Button label="Chốt ca & đóng két" variant="primary" size="lg" width="100%" isLoading={p.busy} isDisabled={!p.canClose} onClick={p.onClose} />
      </>}>
      {p.queueCount > 0 ? <Banner status="error" title={`Còn ${p.queueCount} đơn bán offline chưa đồng bộ`} description="Phải đồng bộ xong mới chốt ca, nếu không tiền mặt của các đơn này sẽ lệch." endContent={<Button label="Đồng bộ ngay" size="sm" onClick={p.onSync} />} /> : null}
      <Card variant="muted" padding={3}>
        <VStack gap={2}>
          <Kv k="Két dự kiến" v={p.expected != null ? money(p.expected) : "Tính khi chốt"} />
          <HStack hAlign="between" vAlign="center" gap={3}>
            <Text color="secondary">Chênh lệch</Text>
            {diff === undefined ? <Text color="secondary">—</Text> : <HStack gap={2} vAlign="center"><Badge variant={diff === 0 ? "success" : "warning"} label={diff === 0 ? "Khớp" : diff > 0 ? "Thừa" : "Thiếu"} /><span data-testid="m-shift-diff"><Text weight="semibold" hasTabularNumbers>{money(diff)}</Text></span></HStack>}
          </HStack>
          {f ? <Text type="supporting" color="secondary">Đầu ca {money(p.shift.openingCash)} + bán tiền mặt {money(f.cashSold)}{f.cashRefunded > 0 ? ` − hoàn ${money(f.cashRefunded)}` : ""}{f.debtCollected ? ` + thu nợ ${money(f.debtCollected)}` : ""}{f.deposits ? ` ± cọc ${money(f.deposits)}` : ""}{f.voidRefunds > 0 ? ` − hoàn khi huỷ ${money(f.voidRefunds)}` : ""}.</Text> : null}
        </VStack>
      </Card>
      <Switch label="Đếm theo mệnh giá" value={p.byDenom} onChange={p.onByDenom} />
      {p.byDenom ? <><Text type="label">Đếm tiền theo mệnh giá</Text><DenomStepper value={p.denoms} onChange={p.onDenoms} /></>
        : <MoneyField label="Tiền mặt kiểm đếm thực tế (₫)" value={p.counted} onChange={p.onCounted} width="100%" />}
      {diff !== undefined && diff !== 0 || p.needReason ? <TextInput label={p.needReason ? "Lý do chênh lệch (bắt buộc)" : "Lý do chênh lệch"} value={p.reason} onChange={p.onReason} placeholder="vd trả nhầm tiền thừa 30.000 ₫" /> : null}
      <VStack gap={3}>
        <MoneyBox label="Giữ lại trong két cho ca sau (₫)" min={0} max={p.counted} value={p.keptCash} onChange={(n) => p.onKeep(Math.max(0, n || 0))} width="100%" />
        {p.deposit > 0 ? (
          <VStack gap={2} data-testid="deposit-block">
            <Text type="supporting" color="secondary">Nộp {money(p.deposit)} về quỹ (ghi cùng lúc chốt ca):</Text>
            <Selector label="Quỹ nhận tiền nộp" value={p.fundId} onChange={(v) => p.onFund(String(v ?? ""))} options={p.funds.map((x) => ({ value: String(x.id), label: x.name }))} width="100%" />
          </VStack>
        ) : null}
      </VStack>
      {p.byPayment?.length ? (
        <VStack gap={2}>
          <Heading level={4}>Bán theo hình thức thanh toán</Heading>
          <VStack gap={2} data-testid="m-shift-pay">
            {p.byPayment.filter((r) => r.sold || r.refunded || r.net).map((r) => <Kv key={r.method} k={`${PAY_LABEL[r.method] ?? r.method}${r.kind === "discount" ? " (giảm trừ)" : r.method === "credit" ? " (chưa thu)" : ""}`} v={money(r.net)} />)}
            <HStack hAlign="between" vAlign="center" gap={3}><Text weight="semibold">Tổng thu tiền</Text><Text weight="semibold" hasTabularNumbers>{money(payTotals(p.byPayment).net)}</Text></HStack>
          </VStack>
          <Text type="supporting" color="secondary">Đối chiếu số thẻ với máy POS thẻ, số chuyển khoản với sao kê. Chỉ tiền mặt được đếm trong két.</Text>
        </VStack>
      ) : null}
    </MScreen>
  );
}

export { denomsTotal };
