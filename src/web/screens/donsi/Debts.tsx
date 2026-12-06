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
import { QrCode, Send, HandCoins, ScrollText, CalendarRange, FileSpreadsheet } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { downloadHref, fmtDay, money } from "../../format";
import { navigate, useSearch, setQuery, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { QrImage } from "../../components/QrImage";
import { PaymentSheet } from "../b2b/DebtsOld";
import { HStack, VStack, Gate, Kpi, KpiRow, Tien, Trang, useNarrow, vnd, BangDT } from "./kit";
import { ZaloSheet } from "./Zalo";
import { Modal } from "./OrderDetail";
import MonthlyStatement from "./MonthlyStatement";
import { SkeletonPage } from "../../components/skeleton";

const OldDebts = lazy(() => import("../b2b/DebtsOld"));

/** Công nợ: Phải thu của công ty mẹ theo chi nhánh + thu nợ QR (giao diện mới); các tab khác (phải trả, phiếu thu/chi, nhắc nợ, điều chỉnh, số dư đầu kỳ) giữ màn cũ. */
export default function Debts() {
  const sp = new URLSearchParams(useSearch());
  const [view, setView] = useState(sp.get("view") === "khac" || sp.get("statement") ? "khac" : "thu");
  // Link sâu khi màn đang mở (?customer=, ?statement=, ?view=): màn không còn dựng lại khi chỉ đổi query
  useSearchChange((p, changed) => {
    if (changed("view") || changed("statement") || changed("customer")) setView(p.get("view") === "khac" || p.get("statement") ? "khac" : "thu");
  });
  if (view === "khac") return (
    <VStack gap={2}>
      <HStack padding={3}><SegmentedControl label="Loại công nợ" value={view} onChange={(v) => { setView(v); setQuery({ view: v === "khac" ? "khac" : undefined }); }} size="sm"><SegmentedControlItem value="thu" label="Phải thu khách sỉ" /><SegmentedControlItem value="khac" label="Phải trả, phiếu thu/chi, nhắc nợ, điều chỉnh" /></SegmentedControl></HStack>
      <Suspense fallback={<SkeletonPage header={false} kpis={3} rows={6} />}><OldDebts /></Suspense>
    </VStack>
  );
  return <Receivables onOther={() => { setView("khac"); setQuery({ view: "khac" }); }} />;
}

type Nhom = "company" | "branch";

/** Tên công ty + mã + MST (dùng chung cho hai góc nhìn); cờ trùng MST khi có khách khác cùng MST. */
function CongTy({ x, onOpen }: { x: any; onOpen: () => void }) {
  return (
    <VStack gap={0} align="start">
      <Button label={`${x.customerName} · ${x.customerCode}`} variant="ghost" size="sm" onClick={onOpen} />
      <HStack gap={1} align="center" wrap="wrap">
        <Text type="supporting" size="xsm">{x.taxCode ? `MST ${x.taxCode}` : "Chưa có MST"}</Text>
        {x.dupWith ? <Badge variant="warning" label={`Trùng MST ${x.dupWith.code}`} /> : null}
      </HStack>
    </VStack>
  );
}

const hanMuc = (x: any) => (x.creditLimit ? `${vnd(x.creditLimit)}${x.usedPct != null ? ` · ${x.usedPct}%` : ""}` : "—");

function Receivables({ onOther }: { onOther: () => void }) {
  const nho = useNarrow();
  const sp = new URLSearchParams(useSearch());
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300); // gõ xong 300 ms mới tải lại tổng hợp
  const [od, setOd] = useState("");
  const [group, setGroup] = useState<Nhom>(sp.get("group") === "branch" ? "branch" : "company");
  const [sel, setSel] = useState<number | null>(Number(sp.get("customer")) || null);
  const [qr, setQr] = useState(sp.get("qr") === "1");
  const [qrTick, setQrTick] = useState(0);
  useSearchChange((p, changed) => {
    if (changed("group")) { const g = p.get("group") === "branch" ? "branch" : "company"; if (g !== group) setGroup(g); }
    if (changed("customer") || changed("qr")) {
      const c = Number(p.get("customer")) || null;
      if (c) { setSel(c); setQr(p.get("qr") === "1"); setQrTick((x) => x + 1); } // mở lại khung khách (kể cả mở QR thu nợ)
    }
  });
  const list = useAsync(() => get("/debts/summary", { group, q: dq || undefined, overdueOnly: od ? 1 : undefined }), [group, dq, od]);
  const data: any = list.data;
  // tránh nháy dữ liệu của góc nhìn cũ trong lúc tải góc nhìn mới
  const items: any[] = data?.group === group ? data.items : [];
  const t = data?.group === group ? data.totals : { outstanding: 0, balance: 0, overdueAmount: 0, overLimit: 0, count: 0, companies: 0 };
  const doiNhom = (v: string) => { setGroup(v as Nhom); setQuery({ group: v === "branch" ? "branch" : undefined }); };
  const xuat = downloadHref(`/debts/summary?${new URLSearchParams({ group, ...(q ? { q } : {}), ...(od ? { overdueOnly: "1" } : {}), format: "xlsx" }).toString()}`);
  const coCols: TableColumn<any>[] = [
    { key: "customerName", header: "Công ty (MST)", width: proportional(2, { minWidth: 220 }), renderCell: (x) => <CongTy x={x} onOpen={() => setSel(x.customerId)} /> },
    { key: "branchCount", header: "Cơ sở", align: "end", width: pixel(70), renderCell: (x) => <Text hasTabularNumbers justify="end" display="block">{x.branchCount}</Text> },
    { key: "overdueAmount", header: "Quá hạn", align: "end", width: pixel(160), renderCell: (x) => (x.overdueAmount ? <Badge variant="warning" label={`${money(x.overdueAmount)}${x.oldestOverdueDays ? ` · ${x.oldestOverdueDays}n` : ""}`} /> : <Tien v="—" />) },
    { key: "outstanding", header: "Còn nợ HĐ", align: "end", width: pixel(120), renderCell: (x) => <Tien v={vnd(x.outstanding)} /> },
    { key: "creditLimit", header: "Hạn mức · đã dùng", align: "end", width: pixel(170), renderCell: (x) => (x.overLimit ? <Badge variant="error" label={hanMuc(x)} /> : <Tien v={hanMuc(x)} />) },
    { key: "balance", header: "Số dư", align: "end", width: pixel(130), renderCell: (x) => (x.balance < 0 ? <Badge variant="success" label={`Dư có ${money(-x.balance)}`} /> : <Tien v={vnd(x.balance)} bold />) },
  ];
  const brCols: TableColumn<any>[] = [
    // chỉ ghi tên công ty ở dòng cơ sở đầu tiên của công ty đó (dễ nhìn theo nhóm)
    { key: "customerName", header: "Công ty (MST)", width: proportional(2, { minWidth: 200 }), renderCell: (x) => (x.dau ? <CongTy x={x} onOpen={() => setSel(x.customerId)} /> : null) },
    { key: "branchLabel", header: "Cơ sở", width: proportional(2, { minWidth: 160 }), renderCell: (x) => <VStack gap={0}><Text weight={x.addressId ? undefined : "semibold"}>{x.branchLabel}</Text><Text type="supporting" size="xsm">{x.branchCode ?? "Hoá đơn chưa gắn chi nhánh"}</Text></VStack> },
    { key: "invoices", header: "HĐ", align: "end", width: pixel(60), renderCell: (x) => <Text hasTabularNumbers justify="end" display="block">{x.invoices}</Text> },
    { key: "overdue", header: "Quá hạn", align: "end", width: pixel(160), renderCell: (x) => (x.overdue ? <Badge variant="warning" label={`${money(x.overdue)}${x.oldestOverdueDays ? ` · ${x.oldestOverdueDays}n` : ""}`} /> : <Tien v="—" />) },
    { key: "outstanding", header: "Còn nợ", align: "end", width: pixel(130), renderCell: (x) => <Tien v={vnd(x.outstanding)} bold /> },
  ];
  const the = (x: any) => (
    <Card key={x.key ?? x.customerId} padding={3} onClick={() => setSel(x.customerId)}>
      <VStack gap={1}>
        <HStack justify="between" align="start" gap={2}><VStack gap={0}><Text weight="semibold">{x.customerName}</Text><Text type="supporting" size="xsm">{x.customerCode}{x.taxCode ? ` · MST ${x.taxCode}` : ""}</Text></VStack>{group === "company" && x.branchCount ? <Text type="supporting" size="xsm">{x.branchCount} cơ sở</Text> : null}</HStack>
        {group === "branch" ? <Text size="sm">{x.branchLabel}{x.branchCode ? ` · ${x.branchCode}` : ""}</Text> : null}
        <HStack justify="between"><Text type="supporting" size="sm">{group === "company" ? "Số dư" : "Còn nợ"}</Text><Text hasTabularNumbers weight="semibold">{vnd(group === "company" ? x.balance : x.outstanding)}</Text></HStack>
        {group === "company" && x.creditLimit ? <HStack justify="between"><Text type="supporting" size="sm">Hạn mức</Text><Text hasTabularNumbers size="sm">{hanMuc(x)}</Text></HStack> : null}
        <HStack gap={2} wrap="wrap">
          {(x.overdueAmount ?? x.overdue) ? <Badge variant="warning" label={`Quá hạn ${money(x.overdueAmount ?? x.overdue)}`} /> : null}
          {x.overLimit ? <Badge variant="error" label="Vượt hạn mức" /> : null}
          {x.dupWith ? <Badge variant="warning" label={`Trùng MST với ${x.dupWith.code}`} /> : null}
        </HStack>
      </VStack>
    </Card>
  );
  return (
    <Trang title="Công nợ" hint="Hạn mức tính chung cho công ty (một MST / một mã khách); xem dư nợ, sao kê và thu nợ theo từng cơ sở."
      actions={<HStack gap={2} wrap="wrap"><SegmentedControl label="Loại công nợ" value="thu" onChange={(v) => v === "khac" && onOther()} size="sm"><SegmentedControlItem value="thu" label="Phải thu khách sỉ" /><SegmentedControlItem value="khac" label={nho ? "Phải trả, khác" : "Phải trả, phiếu, nhắc nợ…"} /></SegmentedControl><Button label="Xuất Excel" variant="ghost" icon={<FileSpreadsheet size={16} />} href={xuat} /><Button label="Tuổi nợ (PDF)" variant="ghost" href={downloadHref("/debts/aging.pdf?side=receivable")} /></HStack>}
      phai={sel && !nho ? <Customer key={`${sel}-${qrTick}`} id={sel} onClose={() => setSel(null)} onChanged={list.reload} openQr={qr} onQrClosed={() => setQr(false)} /> : undefined} phaiRong={460}>
      <VStack gap={3}>
        <KpiRow>
          <Kpi nhan="Còn phải thu (hoá đơn)" gia={vnd(t.outstanding)} />
          {group === "company"
            ? <Kpi nhan="Số dư phải thu" gia={vnd(t.balance)} ghi={t.outstanding - t.balance > 0 ? `Đã trừ ${vnd(t.outstanding - t.balance)} trả trước / dư có` : undefined} />
            : <Kpi nhan="Cơ sở còn nợ" gia={String(t.count ?? 0)} ghi={`${t.companies ?? 0} công ty`} />}
          <Kpi nhan="Quá hạn" gia={vnd(t.overdueAmount)} />
          {group === "company" ? <Kpi nhan="Vượt hạn mức" gia={`${t.overLimit ?? 0} khách`} /> : null}
        </KpiRow>
        <HStack gap={2} wrap="wrap" align="center">
          <SegmentedControl label="Xem theo" value={group} onChange={doiNhom} size="sm" layout={nho ? "fill" : undefined}><SegmentedControlItem value="company" label={nho ? "Công ty (MST)" : "Theo công ty (MST)"} /><SegmentedControlItem value="branch" label={nho ? "Cơ sở" : "Theo cơ sở"} /></SegmentedControl>
          <VStack width="100%" maxWidth={420}><TextInput label="Tìm khách" isLabelHidden hasClear startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Tên, mã khách, MST hoặc mã cơ sở…" /></VStack>
          <Selector label="Lọc" isLabelHidden value={od} onChange={setOd} options={[{ value: "", label: "Tất cả khách có nợ" }, { value: "1", label: "Chỉ quá hạn" }]} width={nho ? "100%" : 220} />
        </HStack>
        <Gate loading={list.loading && !items.length} error={!!list.err} onRetry={list.reload} empty={!items.length} emptyTitle="Không có công nợ" emptyHint={q ? "Không có khách nào khớp từ khoá." : "Khách chưa nợ khoản nào."}>
          {nho ? <VStack gap={2}>{items.map(the)}</VStack>
            : group === "company" ? <Table data={items} columns={sel ? coCols.filter((c) => ["customerName", "overdueAmount", "balance"].includes(c.key as string)) : coCols} idKey="customerId" density="compact" hasHover />
            : <Table data={items.map((x, i) => ({ ...x, dau: i === 0 || items[i - 1].customerId !== x.customerId }))} columns={sel ? brCols.filter((c) => c.key !== "invoices") : brCols} idKey="key" density="compact" hasHover />}
          {group === "branch" && items.length ? <Text type="supporting" size="xsm">Theo cơ sở tính trên hoá đơn còn nợ. Tiền khách trả trước chưa gạch nợ chỉ trừ ở cấp công ty.</Text> : null}
        </Gate>
      </VStack>
      {nho && sel ? <Modal open onClose={() => setSel(null)} width={600}><Customer key={`${sel}-${qrTick}`} id={sel} onClose={() => setSel(null)} onChanged={list.reload} openQr={qr} onQrClosed={() => setQr(false)} /></Modal> : null}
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
      <HStack justify="between" align="start"><VStack gap={0}><Heading level={4}>{d?.customerName ?? "Khách"}</Heading><Text type="supporting" size="xsm">{d?.customerCode}{d?.taxCode ? ` · MST ${d.taxCode}` : ""}</Text></VStack><Button label="Đóng" variant="ghost" size="sm" onClick={onClose} /></HStack>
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
