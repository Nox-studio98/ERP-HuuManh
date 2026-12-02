import { lazy, Suspense, useEffect, useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { QrCode, Send, HandCoins, ScrollText, CalendarRange } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { downloadHref, fmtDay, money } from "../../format";
import { navigate, useSearch, setQuery } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { QrImage } from "../../components/QrImage";
import { PaymentSheet } from "../b2b/DebtsOld";
import { HStack, VStack, Gate, Kpi, KpiRow, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import { Modal } from "./OrderDetail";
import MonthlyStatement from "./MonthlyStatement";

const OldDebts = lazy(() => import("../b2b/DebtsOld"));

/** Công nợ: Phải thu của công ty mẹ theo chi nhánh + thu nợ QR (giao diện mới); các tab khác (phải trả, phiếu thu/chi, nhắc nợ, điều chỉnh, số dư đầu kỳ) giữ màn cũ. */
export default function Debts() {
  const sp = new URLSearchParams(useSearch());
  const [view, setView] = useState(sp.get("view") === "khac" || sp.get("statement") ? "khac" : "thu");
  if (view === "khac") return (
    <VStack gap={2}>
      <HStack padding={3}><SegmentedControl label="Loại công nợ" value={view} onChange={(v) => { setView(v); setQuery({ view: v === "khac" ? "khac" : undefined }); }} size="sm"><SegmentedControlItem value="thu" label="Phải thu khách sỉ" /><SegmentedControlItem value="khac" label="Phải trả, phiếu thu/chi, nhắc nợ, điều chỉnh" /></SegmentedControl></HStack>
      <Suspense fallback={<Text>Đang tải…</Text>}><OldDebts /></Suspense>
    </VStack>
  );
  return <Receivables onOther={() => { setView("khac"); setQuery({ view: "khac" }); }} />;
}

function Receivables({ onOther }: { onOther: () => void }) {
  const can = useCan();
  const nho = useNarrow();
  const sp = new URLSearchParams(useSearch());
  const [q, setQ] = useState("");
  const [od, setOd] = useState("");
  const [sel, setSel] = useState<number | null>(Number(sp.get("customer")) || null);
  const [qr, setQr] = useState(sp.get("qr") === "1");
  const list = useAsync(() => get("/debts/receivables", { q, overdueOnly: od ? 1 : undefined }), [q, od]);
  const items: any[] = (list.data as any)?.items ?? [];
  const t = (list.data as any)?.totals ?? { outstanding: 0, unapplied: 0, balance: 0, overdueAmount: 0, credit: 0 };
  const cols: TableColumn<any>[] = [
    { key: "customerName", header: "Khách mẹ", width: proportional(2, { minWidth: 140 }), renderCell: (x) => <Button label={`${x.customerName} · ${x.customerCode}`} variant="ghost" size="sm" onClick={() => setSel(x.customerId)} /> },
    { key: "overdueAmount", header: "Quá hạn", align: "end", width: pixel(150), renderCell: (x) => (x.overdueAmount ? <Badge variant="warning" label={`${money(x.overdueAmount)}${x.oldestOverdueDays ? ` · ${x.oldestOverdueDays}n` : ""}`} /> : <Tien v="—" />) },
    { key: "outstanding", header: "Còn nợ", align: "end", width: pixel(120), renderCell: (x) => <Tien v={vnd(x.outstanding)} /> },
    { key: "creditLimit", header: "Hạn mức", align: "end", width: pixel(120), renderCell: (x) => <Tien v={vnd(x.creditLimit)} /> },
    { key: "balance", header: "Số dư", align: "end", width: pixel(130), renderCell: (x) => (x.balance < 0 ? <Badge variant="success" label={`Dư có ${money(-x.balance)}`} /> : <Tien v={vnd(x.balance)} bold />) },
  ];
  return (
    <Trang title="Công nợ" hint="Công nợ và hạn mức tính chung cho công ty mẹ; sao kê và thu nợ theo từng chi nhánh."
      actions={<HStack gap={2} wrap="wrap"><SegmentedControl label="Loại công nợ" value="thu" onChange={(v) => v === "khac" && onOther()} size="sm"><SegmentedControlItem value="thu" label="Phải thu khách sỉ" /><SegmentedControlItem value="khac" label={nho ? "Phải trả, khác" : "Phải trả, phiếu, nhắc nợ…"} /></SegmentedControl><Button label="Tuổi nợ (PDF)" variant="ghost" href={downloadHref("/debts/aging.pdf?side=receivable")} /></HStack>}
      phai={sel && !nho ? <Customer key={sel} id={sel} onClose={() => setSel(null)} onChanged={list.reload} openQr={qr} onQrClosed={() => setQr(false)} /> : undefined} phaiRong={460}>
      <VStack gap={3}>
        <KpiRow>
          <Kpi nhan="Còn phải thu" gia={vnd(t.outstanding)} /><Kpi nhan="Trả trước chưa gạch" gia={vnd(t.unapplied)} /><Kpi nhan="Khách dư có" gia={vnd(t.credit ?? 0)} /><Kpi nhan="Quá hạn" gia={vnd(t.overdueAmount)} />
        </KpiRow>
        <HStack gap={2} wrap="wrap" align="center">
          <VStack width="100%" maxWidth={420}><TextInput label="Tìm khách" isLabelHidden hasClear startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Tên hoặc mã khách…" /></VStack>
          <Selector label="Lọc" isLabelHidden value={od} onChange={setOd} options={[{ value: "", label: "Tất cả khách có nợ" }, { value: "1", label: "Chỉ quá hạn" }]} width={200} />
        </HStack>
        <Gate loading={list.loading} error={!!list.err} onRetry={list.reload} empty={!items.length} emptyTitle="Không có công nợ" emptyHint="Khách chưa nợ khoản nào.">
          {nho ? <VStack gap={2}>{items.map((x) => <Card key={x.customerId} padding={3} onClick={() => setSel(x.customerId)}><VStack gap={1}><Text weight="semibold">{x.customerName}</Text><HStack justify="between"><Text type="supporting" size="sm">Còn nợ</Text><Text hasTabularNumbers>{vnd(x.outstanding)}</Text></HStack>{x.overdueAmount ? <Badge variant="warning" label={`Quá hạn ${money(x.overdueAmount)}`} /> : null}</VStack></Card>)}</VStack>
            : <Table data={items} columns={cols} idKey="customerId" density="compact" hasHover />}
        </Gate>
      </VStack>
      {nho && sel ? <Modal open onClose={() => setSel(null)} width={600}><Customer id={sel} onClose={() => setSel(null)} onChanged={list.reload} openQr={qr} onQrClosed={() => setQr(false)} /></Modal> : null}
    </Trang>
  );
}

/** Chi tiết công ty mẹ: dư nợ từng chi nhánh, hạn mức chung, thu tiền / thu nợ QR / nhắc nợ / sao kê. */
function Customer({ id, onClose, onChanged, openQr, onQrClosed }: { id: number; onClose: () => void; onChanged: () => void; openQr: boolean; onQrClosed: () => void }) {
  const can = useCan();
  const b = useAsync(() => get(`/debts/customers/${id}/by-branch`), [id]);
  const [qr, setQr] = useState(openQr);
  const [pay, setPay] = useState(false);
  const [zalo, setZalo] = useState(false);
  const [stmt, setStmt] = useState(false);
  const [monthly, setMonthly] = useState(false);
  const d: any = b.data;
  const used = d && d.creditLimit ? Math.round(((d.total + d.openOrders) / d.creditLimit) * 100) : 0;
  const rows = d ? [...d.branches, ...(d.unassigned.outstanding ? [d.unassigned] : [])] : [];
  return (
    <VStack gap={3}>
      <HStack justify="between" align="start"><VStack gap={0}><Heading level={4}>{d?.customerName ?? "Khách"}</Heading><Text type="supporting" size="xsm">{d?.customerCode}</Text></VStack><Button label="Đóng" variant="ghost" size="sm" onClick={onClose} /></HStack>
      <Gate loading={b.loading} error={!!b.err} onRetry={b.reload}>
        {d && (
          <VStack gap={3}>
            <Card padding={3} variant={used > 100 ? "red" : used > 85 ? "orange" : "muted"}><VStack gap={2}>
              <HStack justify="between" wrap="wrap"><Text weight="semibold">Hạn mức chung</Text><Text size="sm" hasTabularNumbers>{vnd(d.total + d.openOrders)} / {vnd(d.creditLimit)}</Text></HStack>
              <ProgressBar label="Hạn mức đã dùng" isLabelHidden value={Math.min(used, 100)} variant={used > 100 ? "error" : used > 85 ? "warning" : "success"} />
              <Text type="supporting" size="xsm">Dư nợ hoá đơn {vnd(d.total)} + đơn đang mở {vnd(d.openOrders)}. Còn được nợ {vnd(d.available)}.</Text>
            </VStack></Card>
            <VStack gap={1}><Heading level={6}>Dư nợ theo chi nhánh</Heading>
              <BangDT idKey="label" data={rows} columns={[
                { key: "label", header: "Chi nhánh", renderCell: (r: any) => <VStack gap={0}><Text>{r.label}</Text><Text type="supporting" size="xsm">{r.code ?? ""}</Text></VStack> },
                { key: "invoices", header: "HĐ", align: "end", renderCell: (r: any) => <Text hasTabularNumbers>{r.invoices}</Text> },
                { key: "overdue", header: "Quá hạn", align: "end", renderCell: (r: any) => (r.overdue ? <Badge variant="error" label={money(r.overdue)} /> : <Tien v="—" />) },
                { key: "outstanding", header: "Dư nợ", align: "end", renderCell: (r: any) => <Tien v={vnd(r.outstanding)} bold /> },
              ]} />
              <HStack justify="between"><Text weight="semibold">Tổng công ty mẹ</Text><Text weight="semibold" hasTabularNumbers>{vnd(d.total)}</Text></HStack>
            </VStack>
            <HStack gap={2} wrap="wrap">
              {can("debt.write") && <Button label="Thu nợ bằng QR" variant="primary" icon={<QrCode size={16} />} onClick={() => setQr(true)} />}
              {can("debt.write") && <Button label="Thu tiền" icon={<HandCoins size={16} />} onClick={() => setPay(true)} />}
              <Button label="Nhắc nợ qua Zalo" data-testid="msg-open" icon={<Send size={16} />} onClick={() => setZalo(true)} />
              <Button label="Sao kê theo chi nhánh" icon={<ScrollText size={16} />} onClick={() => setStmt(true)} />
              <Button label="Bảng kê cuối tháng" icon={<CalendarRange size={16} />} onClick={() => setMonthly(true)} />
            </HStack>
          </VStack>
        )}
      </Gate>
      {qr && d && <CollectQr customerId={id} customerName={d.customerName} branches={d.branches} onClose={() => { setQr(false); onQrClosed(); b.reload(); onChanged(); }} />}
      {pay && d && <PaymentSheet partnerType="customer" partnerId={id} partnerName={d.customerName} direction="in" onClose={() => setPay(false)} onDone={() => { setPay(false); b.reload(); onChanged(); }} />}
      {zalo && <ZaloSheet customerId={id} start="reminder_overdue" onClose={() => setZalo(false)} />}
      {stmt && <Statement id={id} onClose={() => setStmt(false)} />}
      {monthly && d && <MonthlyStatement customerId={id} customerName={d.customerName} onClose={() => setMonthly(false)} />}
    </VStack>
  );
}

function Statement({ id, onClose }: { id: number; onClose: () => void }) {
  const s = useAsync(() => get(`/debts/statements/customer/${id}`, { groupBy: "branch" }), [id]);
  const d: any = s.data;
  return (
    <Modal open onClose={onClose} width={720}>
      <VStack gap={3}>
        <HStack justify="between" align="center"><Heading level={4}>Sao kê {d?.partnerName ?? ""}</Heading><Button label="Tải CSV" size="sm" variant="ghost" href={downloadHref(`/debts/statements/customer/${id}?groupBy=branch&format=csv`)} /></HStack>
        <Gate loading={s.loading} error={!!s.err}>
          {d && <BangDT idKey="k" data={d.lines.map((l: any, i: number) => ({ ...l, k: i }))} columns={[
            { key: "date", header: "Ngày", renderCell: (l: any) => <Text size="sm">{fmtDay(l.date)}</Text> },
            { key: "docCode", header: "Chứng từ", renderCell: (l: any) => <Text size="sm">{l.docCode}</Text> },
            { key: "branch", header: "Chi nhánh", renderCell: (l: any) => <Text size="sm">{l.branch?.code ?? l.branches?.map((b: any) => b.code ?? "—").join(", ") ?? ""}</Text> },
            { key: "debit", header: "Tăng", align: "end", renderCell: (l: any) => <Tien v={l.debit ? vnd(l.debit) : "—"} /> },
            { key: "credit", header: "Giảm", align: "end", renderCell: (l: any) => <Tien v={l.credit ? vnd(l.credit) : "—"} /> },
            { key: "balance", header: "Số dư", align: "end", renderCell: (l: any) => <Tien v={vnd(l.balance)} bold /> },
          ]} />}
        </Gate>
      </VStack>
    </Modal>
  );
}

/** Thu nợ QR: một mã cho nhiều hoá đơn / nhiều chi nhánh; tự cập nhật khi tiền về (SePay), báo thiếu/dư. */
function CollectQr({ customerId, customerName, branches, onClose }: { customerId: number; customerName: string; branches: any[]; onClose: () => void }) {
  const [mode, setMode] = useState("oldest");
  const [branch, setBranch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [req, setReq] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inv = useAsync(() => get("/invoices", { customerId, status: "open", limit: 100 }).then((r: any) => (r.items as any[]).filter((i) => i.kind !== "adjustment" && i.outstanding > 0)), [customerId]);
  const list: any[] = inv.data ?? [];
  const sumPicked = list.filter((i) => picked.includes(String(i.id))).reduce((s, i) => s + i.outstanding, 0);
  const sumBranch = list.filter((i) => !branch || String(i.addressId) === branch).reduce((s, i) => s + i.outstanding, 0);
  const tao = async () => {
    setBusy(true); setErr("");
    try {
      const body = mode === "selected" ? { customerId, mode: "selected", items: picked.map((p) => ({ invoiceId: Number(p) })) } : { customerId, mode: "oldest", ...(branch ? { addressId: Number(branch) } : {}) };
      setReq(await post("/debts/collect-requests", body, { silent: true }));
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không tạo được mã QR"); } finally { setBusy(false); }
  };
  // chờ tiền về: hỏi lại 3 giây một lần
  useEffect(() => {
    if (!req || req.status !== "pending") return;
    const h = setInterval(async () => { try { const r = await get(`/debts/collect-requests/${req.id}`, undefined, { silent: true }); if (r.status !== "pending") setReq(r); } catch { /* thử lại */ } }, 3000);
    return () => clearInterval(h);
  }, [req?.id, req?.status]); // eslint-disable-line
  const huy = async () => { try { setReq(await post(`/debts/collect-requests/${req.id}/cancel`, {})); } catch { /* toast */ } };
  const chapNhan = async () => { try { await post(`/debts/collect-requests/${req.id}/accept-shortfall`, { reason: "Khách chuyển thiếu, chấp nhận" }); toast("Đã ghi xoá nợ phần thiếu", "ok"); setReq(await get(`/debts/collect-requests/${req.id}`)); } catch { /* toast */ } };
  return (
    <Modal open onClose={onClose} width={620}>
      <VStack gap={3}>
        <Heading level={4}>Thu nợ bằng QR · {customerName}</Heading>
        {!req ? (
          <VStack gap={3}>
            <SegmentedControl label="Cách thu" value={mode} onChange={setMode} size="sm"><SegmentedControlItem value="oldest" label="Gạch cũ nhất trước" /><SegmentedControlItem value="selected" label="Chọn hoá đơn" /></SegmentedControl>
            {mode === "oldest" ? (
              <VStack gap={2}>
                <Selector label="Chi nhánh" value={branch} onChange={setBranch} options={[{ value: "", label: "Tất cả chi nhánh" }, ...branches.map((b) => ({ value: String(b.addressId), label: `${b.label} · ${vnd(b.outstanding)}` }))]} />
                <Text type="supporting" size="sm">Số tiền trên QR: <Text weight="semibold">{vnd(sumBranch)}</Text> (toàn bộ dư nợ trong phạm vi). Tiền về sẽ gạch hoá đơn cũ nhất trước.</Text>
              </VStack>
            ) : (
              <VStack gap={2}>
                <Gate loading={inv.loading} empty={!list.length} emptyTitle="Không có hoá đơn còn nợ">
                  <CheckboxList label="Hoá đơn" isLabelHidden value={picked} onChange={setPicked}>
                    {list.map((i) => <CheckboxListItem key={i.id} value={String(i.id)} label={`${i.code} · ${i.addressLabel ?? "chưa gán chi nhánh"} · hạn ${fmtDay(i.dueDate)}${i.overdueDays > 0 ? " (quá hạn)" : ""} · ${vnd(i.outstanding)}`} />)}
                  </CheckboxList>
                </Gate>
                <Text type="supporting" size="sm">Số tiền trên QR: <Text weight="semibold">{vnd(sumPicked)}</Text></Text>
              </VStack>
            )}
            {err && <Banner status="error" title={err} />}
            <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label="Tạo mã QR" variant="primary" icon={<QrCode size={16} />} isDisabled={busy || (mode === "selected" ? !picked.length : sumBranch <= 0)} onClick={tao} /></HStack>
          </VStack>
        ) : (
          <VStack gap={3} data-testid="collect-result">
            {req.status === "pending" && (
              <HStack gap={4} align="start" wrap="wrap">
                <QrImage value={req.qrPayload} size={200} label="VietQR thu nợ theo tổng" />
                <VStack gap={1}>
                  <Text size="sm">Số tài khoản: {req.bank.account}</Text><Text size="sm">Chủ tài khoản: {req.bank.name}</Text>
                  <Text size="sm">Số tiền: <Text weight="semibold">{vnd(req.amount)}</Text></Text><Text size="sm">Nội dung: <Text weight="semibold" data-testid="collect-code">{req.code}</Text></Text>
                  <Banner status="info" title="Đang chờ tiền về…" description="Màn tự cập nhật khi ngân hàng báo tiền. Chuyển thiếu thì gạch tới đâu hết tiền; dư thành số dư có." />
                </VStack>
              </HStack>
            )}
            {req.status === "paid" && (
              <VStack gap={2}>
                <Banner status="success" title={`Đã nhận ${vnd(req.paidAmount)}`} description={`Đã gạch ${req.allocations.length} hoá đơn${req.unapplied ? `; dư ${vnd(req.unapplied)} thành số dư có` : ""}.`} />
                {req.shortfall > 0 && (<Banner status="warning" title={`Khách chuyển thiếu ${vnd(req.shortfall)}`} description={req.shortfallAdjustmentId ? "Đã xử lý phần thiếu." : "Có thể chấp nhận thiếu (ghi xoá nợ kèm lý do) hoặc đợi khách chuyển nốt."} endContent={!req.shortfallAdjustmentId ? <Button label="Chấp nhận thiếu" size="sm" onClick={chapNhan} /> : undefined} />)}
                {req.allocations.map((a: any) => <Text key={a.invoiceId} size="sm">{a.invoiceCode} · {vnd(a.amount)}</Text>)}
              </VStack>
            )}
            {(req.status === "expired" || req.status === "cancelled") && <Banner status="warning" title={req.status === "expired" ? "Mã QR đã hết hạn" : "Mã QR đã huỷ"} description="Tiền chuyển vào mã này sẽ nằm ở danh sách chờ hoàn (Giao dịch SePay)." />}
            <HStack justify="end" gap={2}>{req.status === "pending" && <Button label="Huỷ mã" variant="ghost" onClick={huy} />}<Button label="Xong" variant="primary" onClick={onClose} /></HStack>
          </VStack>
        )}
      </VStack>
    </Modal>
  );
}
