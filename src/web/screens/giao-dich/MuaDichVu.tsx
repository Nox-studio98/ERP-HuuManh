// M8 Mua dịch vụ: điện, nước, thuê, vận chuyển… ghi vào sổ phải trả NCC, thanh toán nhiều lần, sao chép hằng tháng.
import { useEffect, useMemo, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Table } from "@astryxdesign/core/Table";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Copy, Plus, Wallet, X } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { FormDialog, Meta, Check as Chk, Col, dmy, FilterGroup, ListScreen, Money, Note, StatusBadge, vnd, Pick } from "./kit";

type Row = Record<string, any>;
const state = (r: Row) => (r.status === "cancelled" ? "cancelled" : r.outstanding <= 0 ? "paid" : r.dueDate && r.dueDate < new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) ? "overdue" : "owing");

function SvcDetail({ r, reload, onCopy }: { r: Row; reload: () => void; onCopy: (r: Row) => void }) {
  const can = useCan();
  const [d, setD] = useState<any>(null);
  const [pay, setPay] = useState(false);
  useEffect(() => { get(`/service-purchases/${r.id}`).then(setD).catch(() => {}); }, [r.id]);
  return (
    <VStack gap={3} padding={3}>
      <Meta>
        <MetadataListItem label="Loại chi">{r.categoryName}</MetadataListItem>
        <MetadataListItem label="Đối tượng">{r.supplierName}</MetadataListItem>
        <MetadataListItem label="Số hoá đơn đầu vào">{r.invoiceRef ?? "—"}</MetadataListItem>
        <MetadataListItem label="Ngày phát sinh">{dmy(r.serviceDate)}</MetadataListItem>
        <MetadataListItem label="Hạn thanh toán">{dmy(r.dueDate)}</MetadataListItem>
        <MetadataListItem label="VAT">{vnd(r.vatAmount)}</MetadataListItem>
      </Meta>
      <Table<Row> data={d?.payments ?? []} idKey="code" density="compact" emptyState={<Text color="secondary">Chưa có khoản thanh toán.</Text>} columns={[
        { key: "c", header: "Phiếu chi", renderCell: (x) => <Text>{x.code}</Text> }, { key: "n", header: "Ngày", renderCell: (x) => <Text>{dmy(x.paidAt)}</Text> },
        { key: "m", header: "Hình thức", renderCell: (x) => <Text>{x.method === "cash" ? "Tiền mặt" : "Chuyển khoản"}</Text> }, { key: "s", header: "Số tiền", align: "end", renderCell: (x) => <Money n={x.amount} /> },
      ]} />
      {r.recurring ? <Badge variant="info" label="Lặp hằng tháng" /> : null}
      <HStack gap={2} wrap="wrap">
        {r.status === "posted" && r.outstanding > 0 && can("debt.write") ? <Button label="Thanh toán" icon={<Icon icon={Wallet} />} variant="primary" size="sm" onClick={() => setPay(true)} /> : null}
        {can("debt.write") ? <Button label="Sao chép" icon={<Icon icon={Copy} />} variant="secondary" size="sm" onClick={() => onCopy(r)} /> : null}
        {r.status === "posted" && can("debt.write") ? <Button label="Huỷ phiếu" icon={<Icon icon={X} />} variant="destructive" size="sm" onClick={async () => {
          const why = prompt("Lý do huỷ phiếu?"); if (!why || why.trim().length < 3) return;
          try { await post(`/service-purchases/${r.id}/cancel`, { reason: why.trim() }); toast("Đã huỷ phiếu mua dịch vụ", "ok"); reload(); } catch { /* toast */ }
        }} /> : null}
      </HStack>
      {pay ? <PayForm r={r} onClose={(c) => { setPay(false); if (c) reload(); }} /> : null}
    </VStack>
  );
}

function PayForm({ r, onClose }: { r: Row; onClose: (changed: boolean) => void }) {
  const [amount, setAmount] = useState(r.outstanding);
  const [method, setMethod] = useState("cash");
  const [fund, setFund] = useState("");
  const [funds, setFunds] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get("/purchase-funds", undefined, { silent: true }).then((x) => { const l = items<Row>(x); setFunds(l); setFund(String(l[0]?.id ?? "")); }).catch(() => {}); }, []);
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(false); }} width={440} purpose="form">
      <DialogHeader title={`Thanh toán ${r.code}`} subtitle={`Còn nợ ${vnd(r.outstanding)}`} onOpenChange={(o) => { if (!o) onClose(false); }} />
      <VStack gap={3} padding={4}>
        <NumberInput label="Số tiền trả" isIntegerOnly min={1} max={r.outstanding} value={amount} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setAmount} units="₫" />
        <Pick label="Hình thức" value={method} onChange={(v) => setMethod(v ?? "cash")} options={[{ value: "cash", label: "Tiền mặt" }, { value: "transfer", label: "Chuyển khoản" }]} />
        <Pick label="Quỹ" value={fund || null} onChange={(v) => setFund(v ?? "")} options={funds.map((f) => ({ value: String(f.id), label: f.name }))} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={() => onClose(false)} /><Button label="Tạo phiếu chi" variant="primary" isLoading={busy} isDisabled={!fund || amount <= 0} onClick={async () => {
          setBusy(true);
          try { await post(`/service-purchases/${r.id}/pay`, { amount, method, fundId: Number(fund) }); toast("Đã ghi khoản thanh toán", "ok"); onClose(true); } catch { /* toast */ } finally { setBusy(false); }
        }} /></HStack>
      </VStack>
    </Dialog>
  );
}

export default function MuaDichVu() {
  const can = useCan();
  const [q, setQ] = useState("");
  const [hasDebt, setHasDebt] = useState(false);
  const [form, setForm] = useState<Row | null>(null);
  const [period, setPeriod] = useState("month");
  const [cat, setCat] = useState("");
  const [cats, setCats] = useState<Row[]>([]);
  useEffect(() => { get("/cash-categories", undefined, { silent: true }).then((r) => setCats(items<Row>(r).filter((c) => c.direction === "out" && c.pnlLine !== "transfer"))).catch(() => {}); }, []);
  const range = useMemo(() => {
    const now = new Date(Date.now() + 7 * 3600_000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    if (period === "today") return { from: ymd(now), to: ymd(now) };
    if (period === "week") return { from: ymd(new Date(now.getTime() - 6 * 86400_000)), to: ymd(now) };
    if (period === "month") return { from: ymd(now).slice(0, 8) + "01", to: ymd(now) };
    return {};
  }, [period]);
  const list = usePagedList<Row>("/service-purchases", { q, hasDebt: hasDebt ? 1 : undefined, categoryId: cat || undefined, ...range, limit: 50 }, [q, hasDebt, cat, period]);
  const kpi = list.extra?.kpi;
  useEffect(() => { const m = /[?&]invoice=(\d+)/.exec(location.search); if (m) setForm({ invoiceId: Number(m[1]) }); }, []);
  const cols: Col<Row>[] = [
    { key: "code", header: "Mã MDV", width: 170, render: (r) => <Text weight="semibold">{r.code}</Text> },
    { key: "ngay", header: "Ngày", width: 100, render: (r) => <Text>{dmy(r.serviceDate)}</Text> },
    { key: "loai", header: "Loại chi · NCC / đối tượng", fill: 2, render: (r) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{r.categoryName}</Text><Note>{r.supplierName}</Note></VStack> },
    { key: "tong", header: "Tổng", width: 120, align: "end", render: (r) => <Money n={r.total} bold /> },
    { key: "da", header: "Đã trả", width: 120, align: "end", off: true, render: (r) => <Money n={r.paid} /> },
    { key: "no", header: "Còn nợ", width: 120, align: "end", render: (r) => <Money n={r.outstanding} bold={r.outstanding > 0} /> },
    { key: "tt", header: "Trạng thái", width: 140, render: (r) => <StatusBadge s={state(r)} /> },
  ];
  return (
    <>
      <ListScreen<Row>
        exportName="mua-dich-vu" exportCols={[
          { label: "Mã MDV", value: (r) => r.code }, { label: "Ngày", value: (r) => dmy(r.serviceDate) }, { label: "Loại chi", value: (r) => r.categoryName }, { label: "NCC / đối tượng", value: (r) => r.supplierName },
          { label: "Tổng", value: (r) => r.total }, { label: "Đã trả", value: (r) => r.paid }, { label: "Còn nợ", value: (r) => r.outstanding }]}
        title="Mua dịch vụ" note="Chi không nhập kho (điện, nước, thuê, vận chuyển…) có hoá đơn, công nợ chung sổ phải trả NCC và VAT."
        actions={can("debt.write") ? <Button label="Mua dịch vụ" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setForm({})} /> : undefined}
        kpis={kpi ? [{ label: "Chi dịch vụ tháng", value: vnd(kpi.monthTotal) }, { label: "Còn nợ", value: vnd(kpi.debt), isActive: hasDebt, onClick: () => setHasDebt((v) => !v) }, { label: "Quá hạn", value: vnd(kpi.overdue) }, { label: "Phiếu lặp hằng tháng", value: String(kpi.recurring) }] : undefined}
        filters={<>
          <FilterGroup title="Thời gian"><Pick label="Thời gian" isLabelHidden value={period} onChange={(v) => setPeriod(v || "month")} options={[{ value: "today", label: "Hôm nay" }, { value: "week", label: "7 ngày qua" }, { value: "month", label: "Tháng này" }, { value: "all", label: "Tất cả" }]} /></FilterGroup>
          <FilterGroup title="Loại chi"><Pick label="Loại chi" isLabelHidden value={cat} onChange={setCat} placeholder="Tất cả loại chi" options={cats.map((c) => ({ value: String(c.id), label: c.name }))} /></FilterGroup>
          <FilterGroup title="Công nợ"><Chk label="Chỉ phiếu còn nợ" on={hasDebt} onChange={setHasDebt} /></FilterGroup>
        </>}
        searchPh="Tìm theo mã MDV, số hoá đơn hoặc NCC" search={q} onSearch={setQ}
        cols={cols} rows={list.rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(r) => <SvcDetail r={r} reload={list.reload} onCopy={async (x) => { try { const t = await get(`/service-purchases/${x.id}/copy-template`); setForm(t); } catch { /* toast */ } }} />}
        card={(r) => ({ title: `${r.categoryName} · ${r.supplierName}`, desc: `${r.code} · còn nợ ${vnd(r.outstanding)}`, end: <StatusBadge s={state(r)} /> })}
        fabLabel="+ Mua dịch vụ" onFab={() => setForm({})}
        empty={{ title: "Chưa có phiếu mua dịch vụ", description: "Ghi nhận điện, nước, thuê mặt bằng, vận chuyển… có hoá đơn và công nợ.", action: can("debt.write") ? "Mua dịch vụ" : undefined, onAction: () => setForm({}) }} />
      {form ? <SvcForm init={form} onClose={(c) => { setForm(null); if (c) list.reload(); }} /> : null}
    </>
  );
}

function SvcForm({ init, onClose }: { init: Row; onClose: (changed: boolean) => void }) {
  const [cats, setCats] = useState<Row[]>([]);
  const [sups, setSups] = useState<Row[]>([]);
  const [funds, setFunds] = useState<Row[]>([]);
  const [categoryId, setCategoryId] = useState(init.categoryId ? String(init.categoryId) : "");
  const [supplierId, setSupplierId] = useState(init.supplierId && init.supplierId !== 940 ? String(init.supplierId) : "");
  const [ref, setRef] = useState("");
  const [invDate, setInvDate] = useState<string | undefined>(undefined);
  const [svcDate, setSvcDate] = useState<string | undefined>(init.serviceDate);
  const [subtotal, setSubtotal] = useState<number>(init.subtotal ?? 0);
  const [vat, setVat] = useState<number>(init.vatAmount ?? 0);
  const [recurring, setRecurring] = useState(!!init.recurring);
  const [payNow, setPayNow] = useState(0);
  const [fund, setFund] = useState("");
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get("/cash-categories", undefined, { silent: true }).then((r) => setCats(items<Row>(r).filter((c) => c.direction === "out" && c.pnlLine !== "transfer"))).catch(() => {});
    get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {});
    get("/purchase-funds", undefined, { silent: true }).then((r) => { const l = items<Row>(r); setFunds(l); setFund(String(l[0]?.id ?? "")); }).catch(() => {});
  }, []);
  const total = subtotal + vat;
  return (
    <FormDialog onClose={() => onClose(false)} width={560} title="Mua dịch vụ" actions={<><Button label="Đóng" variant="secondary" onClick={() => onClose(false)} /><Button label="Lưu phiếu" variant="primary" isLoading={busy} isDisabled={!categoryId || total <= 0 || (payNow > 0 && !fund)} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            await post("/service-purchases", {
              categoryId: Number(categoryId), ...(supplierId ? { supplierId: Number(supplierId) } : {}), invoiceRef: ref.trim() || null, invoiceDate: invDate ?? null, ...(svcDate ? { serviceDate: svcDate } : {}),
              subtotal, vatAmount: vat, recurring, ...(init.invoiceId ? { invoiceId: init.invoiceId } : {}), ...(init.copiedFromId ? { copiedFromId: init.copiedFromId } : {}),
              ...(payNow > 0 ? { pay: { amount: payNow, method, fundId: Number(fund) } } : {}),
            });
            toast("Đã ghi phiếu mua dịch vụ", "ok"); onClose(true);
          } catch (e) { setErr(e instanceof ApiError ? e.message : "Lỗi không xác định"); } finally { setBusy(false); }
        }} /></>}>
        {err ? <Banner status="error" title="Chưa lưu được phiếu" description={err} /> : null}
        <Pick label="Loại chi (bắt buộc)" value={categoryId || null} onChange={(v) => setCategoryId(v ?? "")} options={cats.map((c) => ({ value: String(c.id), label: c.name }))} />
        <Pick label="Đối tượng (để trống = Dịch vụ khác)" hasSearch hasClear value={supplierId || null} onChange={(v) => setSupplierId(v ?? "")} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />
        <HStack gap={2} wrap="wrap"><TextInput label="Số hoá đơn đầu vào" value={ref} onChange={setRef} /><DateInput label="Ngày hoá đơn" value={invDate as any} onChange={setInvDate} hasClear /></HStack>
        <DateInput label="Ngày phát sinh" value={svcDate as any} onChange={setSvcDate} hasClear description="Để trống = hôm nay" />
        <HStack gap={2} wrap="wrap">
          <NumberInput label="Tiền dịch vụ (chưa VAT)" isIntegerOnly value={subtotal} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setSubtotal} units="₫" />
          <NumberInput label="VAT" isIntegerOnly value={vat} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setVat} units="₫" />
        </HStack>
        <Text weight="semibold">Cần thanh toán: {vnd(total)}</Text>
        <NumberInput label="Thanh toán ngay" isIntegerOnly value={payNow} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setPayNow} units="₫" />
        {payNow > 0 ? <HStack gap={2}><Pick label="Hình thức" value={method} onChange={(v) => setMethod(v ?? "cash")} options={[{ value: "cash", label: "Tiền mặt" }, { value: "transfer", label: "Chuyển khoản" }]} /><Pick label="Quỹ" value={fund || null} onChange={(v) => setFund(v ?? "")} options={funds.map((f) => ({ value: String(f.id), label: f.name }))} /></HStack> : null}
        <Switch label="Lặp hằng tháng (nhắc sao chép)" value={recurring} onChange={setRecurring} size="sm" />
    </FormDialog>
  );
}
