// M7 Hoá đơn đầu vào: nhập tay / tải XML, khớp NCC + hàng, lập phiếu nhập. Chưa nối cơ quan thuế.
import { useEffect, useRef, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { FileCode2, Plus } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { loadCatalog, type Prod } from "../d4/shared";
import { FormDialog, Check as Chk, Col, dmy, FilterGroup, ListScreen, Money, Note, StatusBadge, vnd, Pick, STATUS_LABEL } from "./kit";

type Row = Record<string, any>;
const SRC: Record<string, string> = { manual: "Nhập tay", xml: "XML", image: "Ảnh" };

function InvoiceDetail({ r, reload }: { r: Row; reload: () => void }) {
  const can = useCan();
  const [d, setD] = useState<any>(null);
  const [cat, setCat] = useState<Prod[]>([]);
  const [busy, setBusy] = useState(false);
  const load = () => get(`/purchase-invoices/${r.id}`).then(setD).catch(() => {});
  useEffect(() => { void load(); loadCatalog().then((c) => setCat(c.products)).catch(() => {}); }, [r.id]); // eslint-disable-line
  if (!d) return <VStack padding={3}><Note>Đang tải hoá đơn…</Note></VStack>;
  const handle = can("purchasing.approve", "debt.write");
  const setProduct = async (lineId: number, productId: string | null) => { if (!productId) return; try { await fetchPatch(r.id, { lines: [{ lineId, productId: Number(productId) }] }); void load(); } catch { /* toast */ } };
  return (
    <VStack gap={3} padding={3}>
      {!d.supplierId ? <Banner status="warning" title="Chưa khớp nhà cung cấp" description={`MST ${d.sellerTaxCode ?? "—"} không trùng NCC nào. Thêm NCC (có MST) rồi nhập lại, hoặc chọn NCC bên dưới.`} /> : null}
      {handle && d.status === "new" && !d.supplierId ? <SupplierPick onPick={async (id) => { await fetchPatch(r.id, { supplierId: id }); void load(); }} /> : null}
      <Table<Row> data={d.lines} idKey="id" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Hoá đơn không có dòng hàng (nhập thủ công nếu cần).</Note>} columns={[
        { key: "d", header: "Dòng trên hoá đơn", width: proportional(1, { minWidth: 130 }), renderCell: (l) => <Text>{l.nameRaw}</Text> },
        { key: "k", header: "Hàng trong kho", width: proportional(1, { minWidth: 180 }), renderCell: (l) => d.status !== "new" || !handle ? <Text weight="semibold">{l.productName ?? "—"}</Text> :
          <Pick label="Khớp hàng" isLabelHidden size="sm" hasSearch placeholder="Chọn hàng" value={l.productId ? String(l.productId) : null} onChange={(v) => void setProduct(l.id, v)} options={cat.map((p) => ({ value: String(p.id), label: p.name }))} /> },
        { key: "p", header: "Điểm", width: pixel(76), align: "end", renderCell: (l) => l.matchScore == null ? <Text color="secondary">—</Text> : <Badge variant={l.matchScore > 80 ? "success" : "warning"} label={`${l.matchScore}%`} /> },
        { key: "q", header: "SL", width: pixel(80), align: "end", renderCell: (l) => <Text hasTabularNumbers>{(l.qtyMilli / 1000).toLocaleString("vi-VN")}</Text> },
        { key: "t", header: "Thành tiền", width: pixel(120), align: "end", renderCell: (l) => <Money n={l.amount} /> },
      ]} />
      <HStack gap={2} wrap="wrap">
        {handle && d.status === "new" ? <Button label="Lập phiếu nhập" variant="primary" size="sm" isLoading={busy} isDisabled={!d.readyForReceipt} onClick={async () => {
          setBusy(true);
          try { const x = await post(`/purchase-invoices/${r.id}/create-receipt`, {}); toast(`Đã tạo phiếu nhập nháp ${x.code}`, "ok"); navigate("/nhap-hang"); } catch { /* toast */ } finally { setBusy(false); }
        }} /> : null}
        {handle && d.status === "new" ? <Button label="Lập phiếu dịch vụ" variant="secondary" size="sm" onClick={() => navigate(`/service-purchases?invoice=${r.id}`)} /> : null}
        {handle && (d.status === "new" || d.status === "duplicate") ? <Button label="Bỏ qua" variant="ghost" size="sm" onClick={async () => { const why = prompt("Lý do bỏ qua hoá đơn?"); if (!why || why.trim().length < 3) return; await post(`/purchase-invoices/${r.id}/ignore`, { reason: why.trim() }); toast("Đã bỏ qua hoá đơn", "ok"); reload(); }} /> : null}
        {d.stockDocId ? <Button label="Mở phiếu nhập" variant="ghost" size="sm" onClick={() => navigate("/nhap-hang")} /> : null}
      </HStack>
      {d.status === "new" && !d.readyForReceipt ? <Note>Nút Lập phiếu nhập bật khi đã khớp nhà cung cấp và mọi dòng hàng.</Note> : null}
    </VStack>
  );
}
async function fetchPatch(id: number, body: unknown) {
  const { api } = await import("../../api");
  return api(`/purchase-invoices/${id}`, { method: "PATCH", body });
}
function SupplierPick({ onPick }: { onPick: (id: number) => void }) {
  const [sups, setSups] = useState<Row[]>([]);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  return <Pick label="Chọn nhà cung cấp" hasSearch value={null} onChange={(v) => v && onPick(Number(v))} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />;
}

export default function HoaDonDauVao() {
  const can = useCan();
  const [q, setQ] = useState("");
  const [stat, setStat] = useState<Record<string, boolean>>({ new: true, receipt_created: true, service_created: true, ignored: false, duplicate: true });
  const [form, setForm] = useState<{ xml?: any } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const list = usePagedList<Row>("/purchase-invoices", { q, limit: 50 }, [q]);
  const rows = list.rows.filter((r) => stat[r.status] ?? true);
  const kpi = list.extra?.kpi;
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try { const xml = await f.text(); const parsed = await post("/purchase-invoices/parse-xml", { xml }); setForm({ xml: parsed }); } catch { /* toast */ }
  };
  const cols: Col<Row>[] = [
    { key: "ngay", header: "Ngày HĐ", width: 100, render: (r) => <Text>{dmy(r.invoiceDate)}</Text> },
    { key: "so", header: "Ký hiệu / số", width: 150, render: (r) => <Text weight="semibold">{[r.series, r.invoiceNo].filter(Boolean).join(" ")}</Text> },
    { key: "ncc", header: "NCC · MST", fill: 2, render: (r) => <VStack gap={0}><Text maxLines={1}>{r.supplierName ?? r.sellerName ?? "Chưa khớp NCC"}</Text><Note>{r.sellerTaxCode ? `MST ${r.sellerTaxCode}` : "Không có MST"}</Note></VStack> },
    { key: "tien", header: "Tiền hàng", width: 120, align: "end", off: true, render: (r) => <Money n={r.subtotal} /> },
    { key: "vat", header: "VAT", width: 110, align: "end", render: (r) => <Money n={r.vatAmount} /> },
    { key: "tong", header: "Tổng", width: 130, align: "end", render: (r) => <Money bold n={r.total} /> },
    { key: "nguon", header: "Nguồn", width: 100, off: true, render: (r) => <Text>{SRC[r.source] ?? r.source}</Text> },
    { key: "tt", header: "Trạng thái", width: 170, render: (r) => <StatusBadge s={r.status} /> },
  ];
  return (
    <>
      <ListScreen<Row>
        exportName="hoa-don-dau-vao" exportCols={[
          { label: "Ngày HĐ", value: (r) => dmy(r.invoiceDate) }, { label: "Ký hiệu / số", value: (r) => [r.series, r.invoiceNo].filter(Boolean).join(" ") }, { label: "NCC", value: (r) => r.supplierName ?? r.sellerName }, { label: "MST", value: (r) => r.sellerTaxCode },
          { label: "VAT", value: (r) => r.vatAmount }, { label: "Tổng", value: (r) => r.total }, { label: "Trạng thái", value: (r) => STATUS_LABEL[r.status] ?? r.status }]}
        title="Hoá đơn đầu vào" note="Hoá đơn của nhà cung cấp: nhập tay hoặc tải XML, khớp NCC + hàng rồi lập phiếu nhập hoặc phiếu dịch vụ."
        actions={can("purchasing.approve", "debt.write") ? <>
          <Button label="Tải XML" icon={<Icon icon={FileCode2} />} variant="secondary" onClick={() => fileRef.current?.click()} />
          <Button label="Nhập hoá đơn" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setForm({})} />
        </> : undefined}
        extraTop={<><input ref={fileRef} type="file" accept=".xml,text/xml" hidden aria-label="Chọn tệp XML hoá đơn" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          <Banner status="info" title="Kết nối Cơ quan Thuế: chưa hỗ trợ" description="Hiện nhập hoá đơn bằng tệp XML hoặc nhập tay. Ảnh hoá đơn (AI đọc) sẽ bổ sung sau." /></>}
        kpis={kpi ? [{ label: "Mới, chưa lập phiếu", value: String(kpi.new) }, { label: "Phiếu tạm tính chưa có HĐ", value: String(kpi.provisionalBills), sub: "Chờ số hoá đơn NCC" }, { label: "VAT đầu vào tháng", value: vnd(kpi.vatMonth) }, { label: "Nghi trùng", value: String(kpi.duplicates) }] : undefined}
        filters={<FilterGroup title="Trạng thái">
          {([["new", "Mới"], ["receipt_created", "Đã lập phiếu nhập"], ["service_created", "Đã lập phiếu dịch vụ"], ["ignored", "Bỏ qua"], ["duplicate", "Trùng"]] as const).map(([k, l]) => <Chk key={k} label={l} on={!!stat[k]} onChange={(v) => setStat((s) => ({ ...s, [k]: v }))} />)}
        </FilterGroup>}
        searchPh="Tìm theo số hoá đơn, MST hoặc tên NCC" search={q} onSearch={setQ} noperm={!can("reports.view")}
        cols={cols} rows={rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(r) => <InvoiceDetail r={r} reload={list.reload} />}
        card={(r) => ({ title: r.supplierName ?? r.sellerName ?? "Chưa khớp NCC", desc: `${[r.series, r.invoiceNo].filter(Boolean).join(" ")} · ${vnd(r.total)}`, end: <StatusBadge s={r.status} /> })}
        empty={{ title: "Chưa có hoá đơn đầu vào", description: "Tải file XML của NCC hoặc nhập tay.", action: "Nhập hoá đơn", onAction: () => setForm({}) }} onFab={() => setForm({})} fabLabel="+ Nhập hoá đơn" />
      {form ? <InvoiceForm initial={form.xml} onClose={(c) => { setForm(null); if (c) list.reload(); }} /> : null}
    </>
  );
}

function InvoiceForm({ initial, onClose }: { initial?: Row; onClose: (changed: boolean) => void }) {
  const [f, setF] = useState({ sellerName: initial?.sellerName ?? "", sellerTaxCode: initial?.sellerTaxCode ?? "", series: initial?.series ?? "", invoiceNo: initial?.invoiceNo ?? "", invoiceDate: (initial?.invoiceDate as string | undefined) || undefined, subtotal: initial ? Math.max((initial.total ?? 0) - (initial.vatAmount ?? 0), 0) : 0, vat: initial?.vatAmount ?? 0 });
  const [sups, setSups] = useState<Row[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  const ok = f.invoiceNo.trim() && f.invoiceDate && (supplierId || f.sellerTaxCode.trim());
  return (
    <FormDialog onClose={() => onClose(false)} width={560} title={initial ? "Xác nhận dữ liệu từ XML" : "Nhập hoá đơn đầu vào"} actions={<><Button label="Đóng" variant="secondary" onClick={() => onClose(false)} /><Button label="Lưu hoá đơn" variant="primary" isLoading={busy} isDisabled={!ok} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const r = await post("/purchase-invoices", {
              ...(supplierId ? { supplierId: Number(supplierId) } : {}), sellerName: f.sellerName || null, sellerTaxCode: f.sellerTaxCode || null, series: f.series || null, invoiceNo: f.invoiceNo.trim(), invoiceDate: f.invoiceDate,
              total: f.subtotal + f.vat, source: initial ? "xml" : "manual",
              lines: (initial?.lines ?? []).map((l: Row) => ({ nameRaw: l.nameRaw, unit: l.unit, qty: l.qty, unitPrice: l.unitPrice, amount: l.amount, vatRateBp: l.vatRateBp })),
            });
            toast(r.status === "duplicate" ? "Hoá đơn trùng số đã nhập trước đó" : "Đã lưu hoá đơn đầu vào", r.status === "duplicate" ? "info" : "ok");
            onClose(true);
          } catch (e) { setErr(e instanceof ApiError ? e.message : "Lỗi không xác định"); } finally { setBusy(false); }
        }} /></>}>
        {err ? <Banner status="error" title="Chưa lưu được hoá đơn" description={err} /> : null}
        <Pick label="Nhà cung cấp (để trống = khớp theo MST)" hasSearch hasClear value={supplierId || null} onChange={(v) => setSupplierId(v ?? "")} options={sups.map((s) => ({ value: String(s.id), label: s.name, description: s.taxCode ? `MST ${s.taxCode}` : undefined }))} />
        <HStack gap={2} wrap="wrap"><TextInput label="Tên người bán" value={f.sellerName} onChange={(v) => setF({ ...f, sellerName: v })} /><TextInput label="Mã số thuế" value={f.sellerTaxCode} onChange={(v) => setF({ ...f, sellerTaxCode: v })} /></HStack>
        <HStack gap={2} wrap="wrap"><TextInput label="Ký hiệu" value={f.series} onChange={(v) => setF({ ...f, series: v })} /><TextInput label="Số hoá đơn" value={f.invoiceNo} onChange={(v) => setF({ ...f, invoiceNo: v })} /></HStack>
        <DateInput label="Ngày hoá đơn" value={f.invoiceDate as any} onChange={(v) => setF({ ...f, invoiceDate: v })} />
        <HStack gap={2} wrap="wrap">
          <NumberInput label="Tiền hàng" isIntegerOnly value={f.subtotal} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => setF({ ...f, subtotal: v })} units="₫" />
          <NumberInput label="VAT" isIntegerOnly value={f.vat} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => setF({ ...f, vat: v })} units="₫" />
        </HStack>
        {initial?.lines?.length ? <Note>{initial.lines.length} dòng hàng từ tệp XML sẽ được khớp tên với danh mục hàng.</Note> : null}
    </FormDialog>
  );
}
