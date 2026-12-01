// Từ nhà cung cấp (cổng NCC, phía ERP): bảng giá hôm nay, báo giao hàng, hoá đơn NCC gửi, xác nhận số dư lệch. Nối /supplier-quotes, /supplier-submissions.
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { get, post } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { ReasonDialog } from "./DatHangNhap";
import { dmy, KpiRow, LoadingBody, Money, Note, PageShell, vnd } from "./kit";

type Row = Record<string, any>;
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export default function TuNcc() {
  const can = useCan();
  const [tab, setTab] = useState("quotes");
  const [date, setDate] = useState<string | undefined>(today());
  const [quotes, setQuotes] = useState<Row[] | null>(null);
  const [sub, setSub] = useState<any>(null);
  const [rev, setRev] = useState(0);
  const [err, setErr] = useState(false);
  const [rejecting, setRejecting] = useState<Row | null>(null);
  useEffect(() => { setErr(false); get("/supplier-submissions").then(setSub).catch(() => setErr(true)); }, [rev]);
  useEffect(() => { setQuotes(null); get("/supplier-quotes", { date }, { silent: true }).then((r) => setQuotes(r.items ?? [])).catch(() => setQuotes([])); }, [date]);
  const costView = can("prices.view_cost");
  return (
    <PageShell note="Thông tin nhà cung cấp gửi qua cổng /ncc: báo giá hằng ngày, báo giao hàng, hoá đơn và xác nhận số dư.">
      <VStack gap={4}>
        {sub ? <KpiRow items={[{ label: "Xe sắp giao", value: String(sub.deliveries.length) }, { label: "Hoá đơn NCC chờ nhận", value: String(sub.invoices.length) }, { label: "Số dư NCC báo lệch", value: String(sub.balanceDisputes.length) }, { label: "Báo giá hôm nay", value: String(quotes?.length ?? 0) }]} /> : null}
        <TabList value={tab} onChange={setTab} hasDivider><Tab value="quotes" label="Bảng giá" /><Tab value="deliveries" label="Báo giao hàng" /><Tab value="invoices" label="Hoá đơn NCC gửi" /><Tab value="balance" label="Xác nhận số dư" /></TabList>
        {err ? <Banner status="error" title="Không tải được dữ liệu từ NCC" endContent={<Button label="Thử lại" size="sm" variant="secondary" onClick={() => setRev((x) => x + 1)} />} /> : null}
        {tab === "quotes" ? (
          <VStack gap={3}>
            <HStack gap={2}><DateInput label="Ngày báo giá" value={date as any} onChange={setDate} /></HStack>
            {!costView ? <Banner status="info" title="Cần quyền xem giá nhập để xem bảng giá NCC." /> : !quotes ? <LoadingBody /> : (
              <Table<Row> data={quotes} idKey="productId" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Chưa có NCC nào báo giá ngày này.</Note>} columns={[
                { key: "p", header: "Mặt hàng", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text weight="semibold">{r.productName}</Text> },
                { key: "s", header: "Nhà cung cấp", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
                { key: "q", header: "Giá báo / " + "đv chính", width: pixel(140), align: "end", renderCell: (r) => <Money n={r.price} bold /> },
                { key: "l", header: "Giá nhập gần nhất", width: pixel(150), align: "end", renderCell: (r) => <Money n={r.lastCost} /> },
                { key: "v", header: "So lần nhập", width: pixel(120), renderCell: (r) => r.vsLastPct == null ? <Text color="secondary">—</Text> : <Badge variant={r.vsLastPct > 0 ? "warning" : "success"} label={`${r.vsLastPct > 0 ? "+" : ""}${String(r.vsLastPct).replace(".", ",")}%`} /> },
              ]} />
            )}
          </VStack>
        ) : !sub ? <LoadingBody /> : tab === "deliveries" ? (
          <Table<Row> data={sub.deliveries} idKey="code" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Chưa có NCC nào báo giao hàng.</Note>} columns={[
            { key: "e", header: "Dự kiến tới", width: pixel(140), renderCell: (r) => <Text weight="semibold">{dmy(r.eta)}</Text> },
            { key: "s", header: "Nhà cung cấp", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
            { key: "p", header: "PO", width: pixel(160), renderCell: (r) => <Button label={r.poCode} variant="ghost" size="sm" onClick={() => navigate(`/purchase-orders?open=${r.poId}`)} /> },
            { key: "x", header: "Xe · tài xế", width: proportional(1, { minWidth: 140 }), renderCell: (r) => <Text>{[r.vehicle, r.driverPhone].filter(Boolean).join(" · ") || "—"}</Text> },
            { key: "a", header: "", width: pixel(130), renderCell: (r) => can("purchasing.write") ? <Button label="Đã nhận" variant="secondary" size="sm" onClick={async () => { await post(`/po-deliveries/${r.code}/received`); toast("Đã đánh dấu nhận", "ok"); setRev((x) => x + 1); }} /> : null },
          ]} />
        ) : tab === "invoices" ? (
          <Table<Row> data={sub.invoices} idKey="id" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Không có hoá đơn NCC nào chờ nhận.</Note>} columns={[
            { key: "n", header: "Số hoá đơn", width: pixel(150), renderCell: (r) => <Text weight="semibold">{r.invoiceNo}</Text> },
            { key: "s", header: "Nhà cung cấp", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
            { key: "d", header: "Ngày HĐ", width: pixel(110), renderCell: (r) => <Text>{dmy(r.invoiceDate)}</Text> },
            { key: "t", header: "Tổng", width: pixel(130), align: "end", renderCell: (r) => <Money n={r.total} bold /> },
            { key: "a", header: "", width: pixel(210), renderCell: (r) => can("purchasing.approve") ? (
              <HStack gap={1}><Button label="Nhận vào" variant="primary" size="sm" onClick={async () => { await post(`/supplier-invoice-uploads/${r.id}/accept`, {}); toast("Đã đưa vào Hoá đơn đầu vào", "ok"); setRev((x) => x + 1); }} />
                <Button label="Từ chối" variant="ghost" size="sm" onClick={() => setRejecting(r)} /></HStack>) : null },
          ]} />
        ) : (
          <Table<Row> data={sub.balanceDisputes} idKey="period" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Chưa có NCC nào báo lệch số dư.</Note>} columns={[
            { key: "s", header: "Nhà cung cấp", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text weight="semibold">{r.supplierName}</Text> },
            { key: "p", header: "Kỳ", width: pixel(90), renderCell: (r) => <Text>{r.period}</Text> },
            { key: "o", header: "Theo sổ cửa hàng", width: pixel(160), align: "end", renderCell: (r) => <Money n={r.ourBalance} /> },
            { key: "t", header: "Theo NCC", width: pixel(140), align: "end", renderCell: (r) => <Money n={r.theirBalance} bold /> },
            { key: "n", header: "Ghi chú", width: proportional(2, { minWidth: 140 }), renderCell: (r) => <Text maxLines={2}>{r.note ?? "—"} {r.theirBalance != null ? `(lệch ${vnd((r.theirBalance ?? 0) - r.ourBalance)})` : ""}</Text> },
          ]} />
        )}
      </VStack>
      {rejecting ? <ReasonDialog title={`Từ chối hoá đơn ${rejecting.invoiceNo}`} confirm="Từ chối hoá đơn" danger onClose={() => setRejecting(null)} onSubmit={async (reason) => { await post(`/supplier-invoice-uploads/${rejecting.id}/reject`, { reason }); toast("Đã từ chối hoá đơn", "ok"); setRev((x) => x + 1); }} /> : null}
    </PageShell>
  );
}
