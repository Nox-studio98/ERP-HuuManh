import { useState } from "react";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, useTableSortableState, useTableRowExpansion, TableSelectionToolbar } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Send, FileText, ShieldCheck, Printer } from "lucide-react";
import { get, items, post } from "../../api";
import { openPdf } from "../../download";
import { downloadHref, fmtDay, todayVN, qtyText } from "../../format";
import { navigate, useSearch, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { usePagedList } from "../../components/list";
import { useAsync, useDebounced } from "../../components/ui";
import { QrImage } from "../../components/QrImage";
import { EINVOICE, INVOICE_KIND } from "../b2b/kit";
import { HStack, VStack, Gate, Kpi, KpiRow, Nhom, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import { Modal } from "./OrderDetail";
import { SkeletonDetail } from "../../components/skeleton";
import { CustomerPicker } from "../../components/pickers";

type Row = Record<string, unknown> & { id: number };
const PERIODS: Record<string, () => { from?: string; to?: string }> = {
  month: () => ({ from: todayVN().slice(0, 8) + "01", to: todayVN() }), week: () => ({ from: todayVN(-6), to: todayVN() }), all: () => ({}),
};
const einvVariant = (s: string) => (s === "issued" ? "success" : s === "failed" ? "error" : s === "queued" ? "warning" : "neutral") as "success" | "error" | "warning" | "neutral";

function SepayPayCard({ id, outstanding }: { id: number; outstanding: number }) {
  const info = useAsync(() => get(`/sepay/invoices/${id}/pay-info`).catch(() => ({ available: false })), [id, outstanding]);
  const p: any = info.data;
  if (!p?.available) return null;
  return (
    <Card padding={3}>
      <HStack gap={4} align="start" wrap="wrap" data-testid="sepay-pay-card">
        <QrImage value={p.qrPayload} size={150} label={`VietQR thu nợ hoá đơn ${p.invoiceCode}`} />
        <VStack gap={1}>
          <Heading level={6}>Thu nợ bằng chuyển khoản (tự động)</Heading>
          <Text size="sm">Số tài khoản: {p.bank.account}</Text><Text size="sm">Chủ tài khoản: {p.bank.name}</Text><Text size="sm">Số tiền: {vnd(p.amount)}</Text>
          <Text size="sm">Nội dung: <Text weight="semibold" data-testid="sepay-code">{p.code}</Text></Text>
          <Text type="supporting" size="xsm">Khách chuyển đúng số còn nợ và giữ nguyên nội dung: hệ thống tự thu và gạch nợ hoá đơn này.</Text>
        </VStack>
      </HStack>
    </Card>
  );
}

function Chi({ id, onChanged }: { id: number; onChanged: () => void }) {
  const can = useCan();
  const d = useAsync(() => get(`/invoices/${id}`), [id]);
  const [busy, setBusy] = useState(false);
  const [zalo, setZalo] = useState(false);
  const i: any = d.data;
  if (!i) return <SkeletonDetail title pairs={8} />;
  const retry = async () => { setBusy(true); try { await post(`/invoices/${id}/einvoice`); toast("Đã xếp hàng phát hành hoá đơn điện tử", "ok"); d.reload(); onChanged(); } catch { /* toast */ } finally { setBusy(false); } };
  return (
    <VStack gap={3} padding={3}>
      <MetadataList columns="single" label={{ position: "start", width: 128 }}>
        <MetadataListItem label="Loại">{i.isOpening ? "Số dư nợ đầu kỳ" : INVOICE_KIND[i.kind] ?? i.kind}{i.status !== "open" ? " · đã huỷ" : ""}</MetadataListItem>
        <MetadataListItem label="Người mua">{i.buyer?.name ?? i.customerName}{i.buyer?.taxCode ? ` · MST ${i.buyer.taxCode}` : ""}</MetadataListItem>
        {i.branch ? <MetadataListItem label="Giao tại">{i.branch.code ? i.branch.code + " · " : ""}{i.branch.label}{i.branch.address ? ` — ${i.branch.address}` : ""}</MetadataListItem> : null}
        <MetadataListItem label="Ngày, hạn">{fmtDay(i.issueDate)} · hạn {fmtDay(i.dueDate)}</MetadataListItem>
        <MetadataListItem label="HĐĐT"><span data-testid="einvoice-box"><Badge variant={einvVariant(i.einvoiceStatus)} label={EINVOICE[i.einvoiceStatus] ?? i.einvoiceStatus} />{i.einvoiceNo ? ` · ${i.einvoiceSeries ?? ""} ${i.einvoiceNo}` : ""}</span></MetadataListItem>
      </MetadataList>
      {i.einvoiceError && <Banner status="error" title={`Lỗi phát hành: ${i.einvoiceError}`} />}
      {i.kind !== "adjustment" && i.status === "open" && i.outstanding > 0 && can("debt.view") && <SepayPayCard id={i.id} outstanding={i.outstanding} />}
      <BangDT idKey="id" data={i.lines} columns={[
        { key: "d", header: "Nội dung", renderCell: (l: any) => <Text>{l.description}</Text> },
        { key: "q", header: "SL", align: "end", renderCell: (l: any) => <Text hasTabularNumbers>{qtyText(l.qtyMilli, l.unit)}</Text> },
        { key: "p", header: "Đơn giá", align: "end", renderCell: (l: any) => <Tien v={vnd(l.unitPrice)} /> },
        { key: "a", header: "Thành tiền", align: "end", renderCell: (l: any) => <Tien v={vnd(l.amount)} /> },
      ]} />
      <VStack gap={0.5} align="end">
        <Text size="sm">Tiền hàng: {vnd(i.subtotal)}</Text>{i.vatAmount ? <Text size="sm">Thuế GTGT: {vnd(i.vatAmount)}</Text> : null}
        <Text weight="semibold">Tổng: {vnd(i.total)}</Text>
        {i.kind !== "adjustment" && <Text size="sm" data-testid="outstanding">Còn nợ: {vnd(i.outstanding)}</Text>}
      </VStack>
      {i.allocations.length > 0 && <VStack gap={1}><Heading level={6}>Đã thu / gạch nợ</Heading>{i.allocations.map((a: any) => <Text key={a.id} size="sm">{a.paymentCode ?? a.adjustmentCode} · {fmtDay(a.createdAt)} · {vnd(a.amount)}</Text>)}</VStack>}
      {i.adjustments.length > 0 && <VStack gap={1}><Heading level={6}>Hoá đơn điều chỉnh (liên kết hai chiều)</Heading>{i.adjustments.map((a: any) => <Text key={a.id} size="sm">{a.code} · {vnd(a.total)} · HĐĐT {EINVOICE[a.einvoiceStatus] ?? a.einvoiceStatus}</Text>)}</VStack>}
      {i.originalInvoiceId ? <Button label="Xem hoá đơn gốc" size="sm" variant="ghost" onClick={() => navigate(`/invoices?id=${i.originalInvoiceId}`)} /> : null}
      <HStack gap={2} wrap="wrap">
        <Button label="Mở PDF hoá đơn" icon={<FileText size={16} />} size="sm" href={downloadHref(`/invoices/${i.id}/pdf`)} />
        {i.kind !== "adjustment" && !i.isOpening && <Button label="Gửi hoá đơn qua Zalo" icon={<Send size={16} />} size="sm" onClick={() => setZalo(true)} />}
        {can("invoices.issue") && !i.isOpening && i.einvoiceStatus !== "issued" && i.einvoiceStatus !== "not_required" && i.status === "open" && <Button label={i.einvoiceStatus === "failed" ? "Phát hành lại HĐĐT" : "Phát hành HĐĐT"} size="sm" icon={<ShieldCheck size={16} />} variant="primary" isDisabled={busy} onClick={retry} />}
        {i.orderId && <Button label="Xem đơn" size="sm" variant="ghost" onClick={() => navigate(`/b2b-orders/${i.orderId}`)} />}
        {i.customerId && <Button label="Sao kê khách" size="sm" variant="ghost" onClick={() => navigate(`/debts?customer=${i.customerId}`)} />}
      </HStack>
      {zalo && <ZaloSheet invoiceId={i.id} start="invoice" onClose={() => setZalo(false)} />}
    </VStack>
  );
}

export default function Invoices() {
  const can = useCan();
  const nho = useNarrow();
  const sp = new URLSearchParams(useSearch());
  const [period, setPeriod] = useState(sp.get("id") ? "all" : "month");
  const [pay, setPay] = useState("");
  const [cust, setCust] = useState("");
  const [branch, setBranch] = useState("");
  const [q, setQ] = useState(sp.get("q") ?? "");
  const dq = useDebounced(q, 300); // gõ xong 300 ms mới tải lại danh sách
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mo, setMo] = useState<Set<string>>(new Set(sp.get("id") ? [sp.get("id")!] : []));
  // ?id= / ?q= mới trong lúc màn đang mở (Ctrl+K, thông báo, "Mở hoá đơn" từ phiếu giao) → mở đúng hoá đơn
  useSearchChange((p, changed) => {
    if (changed("id") && p.get("id")) { setPeriod("all"); setMo(new Set([p.get("id")!])); }
    if (changed("q")) setQ(p.get("q") ?? "");
  });
  const cd = useAsync(() => (cust ? get(`/customers/${cust}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [cust]);
  const range = PERIODS[period]();
  const list = usePagedList<any>("/invoices", { status: pay === "open" ? "open" : undefined, overdue: pay === "overdue" ? 1 : undefined, customerId: cust, addressId: branch, q: dq, from: range.from, to: range.to, limit: 100 }, [pay, cust, branch, dq, period]);
  const rows: Row[] = list.rows as any;
  const sum = list.extra?.summary;
  const { selectionConfig, selectionState } = useTableSelectionState<Row>({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel } as any) as any;
  const selection = useTableSelection<Row>(selectionConfig);
  const { sortedData, sortConfig } = useTableSortableState<Row>({ data: rows, defaultSort: [{ sortKey: "id", direction: "descending" }] } as any);
  const sort = useTableSortable<Row>(sortConfig);
  const expansion = useTableRowExpansion<Row>({
    expandedKeys: mo, getRowKey: (r: Row) => String(r.id), getRowLabel: (r: Row) => String(r.code), hasRowClickExpansion: true, panelVariant: "muted",
    onToggle: (k: string) => setMo((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; }),
    renderExpanded: (r: Row) => <Chi id={r.id} onChanged={list.reload} />,
  } as any);
  const cols: TableColumn<Row>[] = [
    { key: "code", header: "Số HĐ", sortable: true, width: pixel(196), renderCell: (r) => <HStack gap={1} align="center"><Text weight="semibold">{String(r.code)}</Text>{r.isOpening ? <Badge variant="info" label="Đầu kỳ" /> : null}</HStack> },
    { key: "customerName", header: "Khách / chi nhánh giao", sortable: true, width: proportional(2, { minWidth: 140 }), renderCell: (r) => <VStack gap={0}><Text maxLines={1}>{String(r.customerName ?? "—")}</Text><Text type="supporting" size="xsm" maxLines={1}>{String(r.addressLabel ?? "")}</Text></VStack> },
    { key: "dueDate", header: "Hạn", sortable: true, width: pixel(112), renderCell: (r) => <HStack gap={1} align="center"><Text>{fmtDay(String(r.dueDate))}</Text>{Number(r.overdueDays) > 0 && Number(r.outstanding) > 0 ? <Badge variant="warning" label={`trễ ${r.overdueDays}n`} /> : null}</HStack> },
    { key: "einvoiceStatus", header: "HĐĐT", width: pixel(104), renderCell: (r) => <Badge variant={einvVariant(String(r.einvoiceStatus))} label={EINVOICE[String(r.einvoiceStatus)] ?? String(r.einvoiceStatus)} /> },
    { key: "total", header: "Tổng", align: "end", sortable: true, width: pixel(112), renderCell: (r) => <Tien v={vnd(Number(r.total))} /> },
    { key: "outstanding", header: "Còn nợ", align: "end", sortable: true, width: pixel(112), renderCell: (r) => <Tien v={r.kind === "adjustment" ? "—" : vnd(Number(r.outstanding))} bold={Number(r.outstanding) > 0} /> },
  ];
  const chon = rows.filter((r) => sel.has(String(r.id)));
  const phatHanh = async () => {
    let ok = 0; const fail: string[] = [];
    // MỘT request; server xếp hàng từng hoá đơn và trả kết quả từng cái, hoá đơn lỗi không chặn cả loạt
    try {
      const res: any = await post("/invoices/bulk-einvoice", { invoiceIds: chon.map((r) => Number(r.id)) }, { silent: true });
      for (const x of res.results ?? []) { if (x.ok) ok++; else fail.push(`${x.code ?? x.id}: ${x.error?.message ?? "lỗi"}`); }
    } catch (e) { fail.push((e as Error).message); }
    toast(`Đã xếp hàng phát hành ${ok}/${chon.length} hoá đơn${fail.length ? `. Lỗi: ${fail.slice(0, 2).join("; ")}` : ""}`, fail.length ? "error" : "ok"); setSel(new Set()); list.reload();
  };
  const [dangIn, setDangIn] = useState(false);
  const inHoaDon = async () => {
    setDangIn(true);
    try {
      const r = await openPdf("/invoices/print", { invoiceIds: chon.map((x) => Number(x.id)) }, "hoa-don.pdf");
      if (r?.skipped) toast(`Đã in ${r.count} hoá đơn; bỏ qua ${r.skipped} hoá đơn đã huỷ`, "info");
    } finally { setDangIn(false); }
  };
  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Thời gian"><Selector label="Thời gian" isLabelHidden value={period} onChange={setPeriod} options={[{ value: "month", label: "Tháng này" }, { value: "week", label: "7 ngày qua" }, { value: "all", label: "Tất cả" }]} /></Nhom>
      <Nhom tieuDe="Thanh toán"><Selector label="Thanh toán" isLabelHidden value={pay} onChange={setPay} options={[{ value: "", label: "Tất cả" }, { value: "open", label: "Còn nợ" }, { value: "overdue", label: "Quá hạn" }]} /></Nhom>
      <Nhom tieuDe="Khách mẹ"><CustomerPicker label="Khách mẹ" isLabelHidden placeholder="Tất cả khách" value={cust} onChange={(v) => { setCust(v); setBranch(""); }} /></Nhom>
      {cust && (cd.data as any)?.addresses?.length ? <Nhom tieuDe="Chi nhánh giao"><Selector label="Chi nhánh" isLabelHidden value={branch} onChange={setBranch} options={[{ value: "", label: "Mọi chi nhánh" }, ...(cd.data as any).addresses.map((a: any) => ({ value: String(a.id), label: a.label }))]} /></Nhom> : null}
    </VStack>
  );
  return (
    <Trang title="Hoá đơn" hint="Hoá đơn bán sỉ: người mua là công ty mẹ, ghi rõ chi nhánh giao." loc={loc}>
      <Gate loading={list.loading} error={list.error} onRetry={list.reload} empty={!rows.length} emptyTitle="Không có hoá đơn khớp bộ lọc" emptyHint="Hoá đơn được tạo khi giao đơn sỉ.">
        <VStack gap={3}>
          <VStack width="100%" maxWidth={640}><TextInput label="Tìm hoá đơn" isLabelHidden hasClear startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Số HĐ, khách, số HĐĐT…" /></VStack>
          <KpiRow>
            <Kpi nhan="Số hoá đơn" gia={String(sum?.count ?? rows.length)} /><Kpi nhan="Tổng giá trị" gia={vnd(sum?.total ?? 0)} /><Kpi nhan="Còn nợ" gia={vnd(sum?.outstanding ?? 0)} /><Kpi nhan="Quá hạn" gia={vnd(sum?.overdue ?? 0)} />
          </KpiRow>
          {nho ? <VStack gap={2}>{rows.map((r: any) => (
            <Card key={r.id} padding={3} onClick={() => navigate(`/invoices?id=${r.id}`)}><VStack gap={1}><HStack justify="between"><HStack gap={1} align="center"><Text weight="semibold">{r.code}</Text>{r.isOpening ? <Badge variant="info" label="Đầu kỳ" /> : null}</HStack><Badge variant={einvVariant(r.einvoiceStatus)} label={EINVOICE[r.einvoiceStatus] ?? r.einvoiceStatus} /></HStack><Text maxLines={1}>{r.customerName}</Text><HStack justify="between"><Text type="supporting" size="xsm">{r.addressLabel ?? ""} · hạn {fmtDay(r.dueDate)}</Text><Text hasTabularNumbers weight="semibold">{vnd(r.outstanding ?? r.total)}</Text></HStack></VStack></Card>))}</VStack> : (
            <VStack gap={2}>
              {(can("invoices.issue") || can("debt.view")) && <TableSelectionToolbar selection={selectionState} label="Thao tác hàng loạt" renderSelectionLabel={(n: number) => `Đã chọn ${n} hoá đơn`} clearLabel="Bỏ chọn" startContent={<HStack gap={1} wrap="wrap">
                {can("debt.view") && <Button label={`In hoá đơn (${chon.length})`} size="sm" icon={<Printer size={16} />} isDisabled={dangIn || !chon.length} onClick={inHoaDon} />}
                {can("invoices.issue") && <Button label="Phát hành HĐĐT hàng loạt" size="sm" icon={<ShieldCheck size={16} />} onClick={phatHanh} />}
              </HStack>} />}
              <Table<Row> data={sortedData} columns={cols} idKey="id" density="compact" hasHover textOverflow="truncate" plugins={{ selection, sort, expansion } as any} emptyState={<Text>Không có hoá đơn.</Text>} />
            </VStack>
          )}
        </VStack>
      </Gate>
      {nho && sp.get("id") ? <Modal open onClose={() => navigate("/invoices", true)} width={560}><Chi id={Number(sp.get("id"))} onChanged={list.reload} /></Modal> : null}
    </Trang>
  );
}
