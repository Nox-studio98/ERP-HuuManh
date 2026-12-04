import { useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Download } from "lucide-react";
import { addDaysYmd } from "./util";
import { fmtDate, money, todayVN } from "../../lib/format";
import { DOC_LABEL, downloadCsv, METHOD_LABEL, nccApi, type NccBill, type NccStatementLine } from "../../lib/ncc";
import { usePageMeta } from "../../lib/router";
import { Empty, ErrorBox, MoneyRow, s, useAsync } from "../../kit";
import { DateField, ResponsiveTable } from "../../kit-table";
import { SkList } from "../../kit-skeleton";

/** Công nợ + sao kê, và lịch sử thanh toán — chỉ dữ liệu của chính nhà cung cấp, khớp sổ công nợ phải trả của cửa hàng. */

interface DebtRes { asOf: string; summary: { balance: number; outstanding: number; overdueAmount: number; overdueCount: number; prepaid: number }; bills: NccBill[] }
interface StRes { from: string; to: string; opening: number; lines: NccStatementLine[]; closing: number; totals: { debit: number; credit: number }; truncated: boolean }

function Kpi({ label, value, note, tone, testId }: { label: string; value: string; note?: string; tone?: "green" | "red" | "orange"; testId?: string }) {
  return (
    <Card padding={4} variant={tone}>
      <VStack gap={1}><Text type="supporting" size="sm" color="secondary">{label}</Text><Text type="large" weight="bold" hasTabularNumbers data-testid={testId}>{value}</Text>{note && <Text type="supporting" size="sm" color="secondary">{note}</Text>}</VStack>
    </Card>
  );
}

const billStatus = (b: NccBill) => (b.outstanding <= 0 ? <Badge variant="success" label="Đã thanh toán" xstyle={s.noShrink} /> : b.overdueDays > 0 ? <Badge variant="error" label={`Quá hạn ${b.overdueDays} ngày`} xstyle={s.noShrink} /> : <Badge variant="neutral" label="Trong hạn" xstyle={s.noShrink} />);

export function NccDebtPage() {
  usePageMeta("Công nợ");
  const [all, setAll] = useState(false);
  const { data, error, loading, reload } = useAsync(() => nccApi<DebtRes>(`/debt${all ? "?state=all" : ""}`), [all]);
  const [from, setFrom] = useState(() => addDaysYmd(todayVN(), -30));
  const [to, setTo] = useState(() => todayVN());
  const [range, setRange] = useState({ from: addDaysYmd(todayVN(), -30), to: todayVN() });
  const st = useAsync(() => nccApi<StRes>(`/statement?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  const s = data?.summary;
  return (
    <VStack gap={5}>
      <VStack gap={1}><Heading level={1}>Công nợ</Heading><Text color="secondary">Số tiền Rau Huy Hùng còn phải trả bạn, hoá đơn mua và sao kê theo khoảng ngày. Số liệu lấy trực tiếp từ sổ công nợ của cửa hàng.</Text></VStack>
      {loading && !data ? <SkList rows={4} label="Đang tải công nợ" /> : error || !data || !s ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          <Grid columns={{ minWidth: 220, max: 4 }} gap={4}>
            <Kpi label="Cửa hàng còn nợ bạn" value={money(s.balance)} tone={s.balance > 0 ? "green" : undefined} testId="debt-balance" />
            <Kpi label="Quá hạn thanh toán" value={money(s.overdueAmount)} note={`${s.overdueCount} hoá đơn`} tone={s.overdueAmount > 0 ? "red" : undefined} />
            <Kpi label="Đã trả trước, chưa gạch nợ" value={money(s.prepaid)} />
            <Kpi label="Hoá đơn còn nợ" value={String(data.bills.filter((b) => b.outstanding > 0).length)} />
          </Grid>

          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
              <Heading level={2}>Hoá đơn mua</Heading>
              <SegmentedControl label="Lọc hoá đơn" size="sm" value={all ? "all" : "open"} onChange={(v) => setAll(v === "all")}>
                <SegmentedControlItem value="open" label="Còn nợ" />
                <SegmentedControlItem value="all" label="Tất cả" />
              </SegmentedControl>
            </HStack>
            {!data.bills.length ? <Empty title={all ? "Chưa có hoá đơn mua" : "Không còn hoá đơn nào chưa thanh toán"}>Hoá đơn mua được ghi khi cửa hàng nhận hàng của bạn.</Empty> : (
              <ResponsiveTable<NccBill> testId="ncc-bills" data={data.bills} idKey="code"
                columns={[
                  { key: "c", header: "Mã hoá đơn", renderCell: (b) => <VStack gap={0}><Text weight="semibold">{b.code}</Text>{b.poCode && <Text type="supporting" size="sm" color="secondary">Đơn {b.poCode}</Text>}</VStack> },
                  { key: "r", header: "Số HĐ của bạn", renderCell: (b) => <HStack gap={2} vAlign="center"><Text>{b.supplierRef ?? "—"}</Text>{b.provisional && <Badge variant="warning" label="Tạm tính" />}</HStack> },
                  { key: "d", header: "Ngày", renderCell: (b) => <Text hasTabularNumbers>{fmtDate(b.issueDate)}</Text> },
                  { key: "h", header: "Hạn thanh toán", renderCell: (b) => <Text hasTabularNumbers>{fmtDate(b.dueDate)}</Text> },
                  { key: "t", header: "Tổng", align: "end", renderCell: (b) => <Text hasTabularNumbers>{money(b.total)}</Text> },
                  { key: "o", header: "Còn nợ", align: "end", renderCell: (b) => <Text weight="semibold" hasTabularNumbers>{money(b.outstanding)}</Text> },
                  { key: "s", header: "Tình trạng", renderCell: billStatus },
                ]}
                mobileRow={(b) => (
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="start" gap={2}><VStack gap={0}><Text weight="semibold">{b.code}</Text><Text type="supporting" size="sm" color="secondary">{b.poCode ? `Đơn ${b.poCode} · ` : ""}{fmtDate(b.issueDate)}</Text></VStack>{billStatus(b)}</HStack>
                    <MoneyRow label="Tổng" value={money(b.total)} />
                    <MoneyRow label={`Còn nợ (hạn ${fmtDate(b.dueDate)})`} value={money(b.outstanding)} strong />
                    {b.provisional && <Badge variant="warning" label="Tạm tính" />}
                  </VStack>
                )} />
            )}
          </VStack>

          <VStack gap={3}>
            <Heading level={2}>Sao kê công nợ</Heading>
            <Card padding={4}>
              <form onSubmit={(e) => { e.preventDefault(); if (from && to && from <= to) setRange({ from, to }); }}>
                <HStack gap={3} vAlign="end" wrap="wrap">
                  <DateField label="Từ ngày" value={from} max={to} onChange={setFrom} />
                  <DateField label="Đến ngày" value={to} min={from} max={todayVN()} onChange={setTo} />
                  <Button type="submit" label="Xem sao kê" variant="primary" />
                  {st.data && <Button label="Tải CSV" variant="secondary" icon={<Icon icon={Download} />} onClick={() => downloadCsv(`sao-ke-${st.data!.from}_${st.data!.to}.csv`, [
                    ["Ngày", "Loại chứng từ", "Số chứng từ", "Cửa hàng nợ thêm", "Giảm nợ", "Số dư"],
                    ["", "Số dư đầu kỳ", "", "", "", st.data!.opening],
                    ...st.data!.lines.map((l) => [l.date, label(l), l.docCode, l.debit || "", l.credit || "", l.balance]),
                    ["", "Số dư cuối kỳ", "", st.data!.totals.debit, st.data!.totals.credit, st.data!.closing],
                  ])} />}
                </HStack>
              </form>
            </Card>
            {st.loading && !st.data ? <SkList rows={4} label="Đang tải sao kê" /> : st.error || !st.data ? <ErrorBox error={st.error} onRetry={st.reload} /> : (
              <VStack gap={3}>
                <Card variant="muted" padding={3}><MoneyRow label={`Số dư đầu kỳ (${fmtDate(st.data.from)})`} value={money(st.data.opening)} strong /></Card>
                {!st.data.lines.length ? <Text color="secondary">Không có phát sinh trong khoảng này.</Text> : (
                  <ResponsiveTable<NccStatementLine & { k: number }> testId="ncc-statement" data={st.data.lines.map((l, k) => ({ ...l, k }))} idKey="k"
                    columns={[
                      { key: "d", header: "Ngày", renderCell: (l) => <Text hasTabularNumbers>{fmtDate(l.date)}</Text> },
                      { key: "t", header: "Loại chứng từ", renderCell: (l) => <Text>{label(l)}</Text> },
                      { key: "c", header: "Số chứng từ", renderCell: (l) => <Text>{l.docCode}</Text> },
                      { key: "n", header: "Cửa hàng nợ thêm", align: "end", renderCell: (l) => <Text hasTabularNumbers>{l.debit ? money(l.debit) : "—"}</Text> },
                      { key: "g", header: "Giảm nợ", align: "end", renderCell: (l) => <Text hasTabularNumbers>{l.credit ? money(l.credit) : "—"}</Text> },
                      { key: "b", header: "Số dư", align: "end", renderCell: (l) => <Text weight="semibold" hasTabularNumbers>{money(l.balance)}</Text> },
                    ]}
                    mobileRow={(l) => (
                      <VStack gap={1}>
                        <HStack hAlign="between"><Text weight="semibold">{label(l)}</Text><Text type="supporting" size="sm" color="secondary">{fmtDate(l.date)}</Text></HStack>
                        <Text type="supporting" size="sm" color="secondary">{l.docCode}</Text>
                        {l.debit ? <MoneyRow label="Nợ thêm" value={money(l.debit)} /> : null}
                        {l.credit ? <MoneyRow label="Giảm nợ" value={money(l.credit)} /> : null}
                        <MoneyRow label="Số dư" value={money(l.balance)} strong />
                      </VStack>
                    )} />
                )}
                <Card variant="muted" padding={3}>
                  <VStack gap={1}>
                    <MoneyRow label="Tổng nợ thêm trong kỳ" value={money(st.data.totals.debit)} />
                    <MoneyRow label="Tổng giảm nợ trong kỳ" value={money(st.data.totals.credit)} />
                    <Divider />
                    <MoneyRow label={`Số dư cuối kỳ (${fmtDate(st.data.to)})`} value={money(st.data.closing)} strong />
                  </VStack>
                </Card>
                {st.data.truncated && <Text type="supporting" size="sm" color="secondary">Chỉ hiện 1.000 dòng gần nhất của khoảng này. Hãy thu hẹp khoảng ngày để xem đầy đủ.</Text>}
              </VStack>
            )}
          </VStack>
        </>
      )}
    </VStack>
  );
}

const label = (l: NccStatementLine) => (l.docType === "payment" && l.method ? `Thanh toán (${METHOD_LABEL[l.method]?.toLowerCase() ?? l.method})` : DOC_LABEL[l.docType] ?? l.docType);

/* ---------------------------------------------------------------- thanh toán */

interface Pay { code: string; paidAt: string; paidDate: string; amount: number; method: string; allocations: { billCode: string; amount: number }[] }
interface PayRes { items: Pay[]; nextCursor: string | null; summary: { count: number; amount: number } }

export function NccPaymentsPage() {
  usePageMeta("Thanh toán");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [extra, setExtra] = useState<Pay[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const qs = [from && `from=${from}`, to && `to=${to}`].filter(Boolean).join("&");
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await nccApi<PayRes>(`/payments?${qs}`);
    setExtra([]); setCursor(r.nextCursor);
    return r;
  }, [qs]);
  const loadMore = async () => {
    if (!cursor) return;
    setMore(true);
    try { const r = await nccApi<PayRes>(`/payments?${qs}${qs ? "&" : ""}cursor=${cursor}`); setExtra((e) => [...e, ...r.items]); setCursor(r.nextCursor); } finally { setMore(false); }
  };
  const rows = [...(data?.items ?? []), ...extra];
  const allocs = (p: Pay) => p.allocations.length ? <VStack gap={0.5}>{p.allocations.map((a) => <Text key={a.billCode} type="supporting" size="sm" hasTabularNumbers>{a.billCode} · {money(a.amount)}</Text>)}</VStack> : <Text type="supporting" size="sm" color="secondary">Trả trước, chưa gạch nợ</Text>;
  return (
    <VStack gap={5}>
      <VStack gap={1}><Heading level={1}>Thanh toán</Heading><Text color="secondary">Các lần Rau Huy Hùng đã thanh toán cho bạn.</Text></VStack>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
        <Kpi label={`Số lần thanh toán${qs ? " (trong khoảng lọc)" : ""}`} value={data ? String(data.summary.count) : "—"} />
        <Kpi label={`Tổng đã thanh toán${qs ? " (trong khoảng lọc)" : ""}`} value={data ? money(data.summary.amount) : "—"} testId="pay-total" />
      </Grid>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <DateField label="Từ ngày" value={from} max={to || undefined} onChange={setFrom} />
        <DateField label="Đến ngày" value={to} min={from || undefined} onChange={setTo} />
        {(from || to) && <Button label="Xoá lọc" variant="ghost" onClick={() => { setFrom(""); setTo(""); }} />}
      </HStack>
      {loading && !data ? <SkList rows={5} label="Đang tải giao dịch" /> : error || !data ? <ErrorBox error={error} onRetry={reload} /> : !rows.length ? (
        <Empty title="Chưa có khoản thanh toán nào" actions={<Button label="Xem công nợ" variant="secondary" href="/ncc/cong-no" />}>{from || to ? "Không có khoản thanh toán trong khoảng ngày đã chọn." : "Khi cửa hàng thanh toán, từng khoản sẽ hiện ở đây."}</Empty>
      ) : (
        <>
          <ResponsiveTable<Pay> testId="ncc-payments" data={rows} idKey="code"
            columns={[
              { key: "d", header: "Ngày", renderCell: (p) => <Text hasTabularNumbers>{fmtDate(p.paidDate)}</Text> },
              { key: "c", header: "Số phiếu", renderCell: (p) => <Text>{p.code}</Text> },
              { key: "m", header: "Phương thức", renderCell: (p) => <Text>{METHOD_LABEL[p.method] ?? p.method}</Text> },
              { key: "a", header: "Số tiền", align: "end", renderCell: (p) => <Text weight="semibold" hasTabularNumbers>{money(p.amount)}</Text> },
              { key: "b", header: "Thanh toán cho hoá đơn", renderCell: allocs },
            ]}
            mobileRow={(p) => (
              <VStack gap={2}>
                <HStack hAlign="between" vAlign="start"><VStack gap={0}><Text weight="semibold">{p.code}</Text><Text type="supporting" size="sm" color="secondary">{fmtDate(p.paidDate)} · {METHOD_LABEL[p.method] ?? p.method}</Text></VStack><Text weight="bold" hasTabularNumbers>{money(p.amount)}</Text></HStack>
                {allocs(p)}
              </VStack>
            )} />
          {cursor && <HStack hAlign="center"><Button label="Xem thêm" variant="secondary" isLoading={more} onClick={loadMore} /></HStack>}
        </>
      )}
    </VStack>
  );
}
