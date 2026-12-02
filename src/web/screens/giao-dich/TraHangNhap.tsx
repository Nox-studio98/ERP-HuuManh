// M6 Trả hàng nhập: danh sách phiếu trả NCC + chi tiết + tạo phiếu (theo phiếu nhập hoặc trả nhanh) + xử lý tiền khi đã thanh toán.
import { useEffect, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Plus, X, Check } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { navigate, useSearch } from "../../router";
import { useCan } from "../../store";
import { FormDialog, Meta, Check as Chk, Col, dmy, FilterGroup, ListScreen, Money, Note, StatusBadge, vnd, Pick, STATUS_LABEL } from "./kit";

type Row = Record<string, any>;
const REASONS = [["dap", "Dập nát"], ["heo", "Héo, hỏng"], ["het_han", "Hết hạn"], ["sai_quy_cach", "Sai quy cách"], ["sai_gia", "Sai giá"], ["thieu_can", "Giao thiếu cân"], ["khac", "Lý do khác"]] as const;
const MODE: Record<string, string> = { credit: "Trừ nợ lần sau", refund: "NCC hoàn tiền", exchange: "NCC bù hàng" };
const reasonLabel = (c?: string | null) => REASONS.find((r) => r[0] === c)?.[1] ?? "—";

function ReturnDetail({ r, reload }: { r: Row; reload: () => void }) {
  const can = useCan();
  const [d, setD] = useState<any>(null);
  useEffect(() => { get(`/purchase-returns/${r.id}`).then(setD).catch(() => {}); }, [r.id]);
  if (!d) return <VStack padding={3}><Note>Đang tải chi tiết…</Note></VStack>;
  return (
    <VStack gap={3} padding={3}>
      <Table<Row> data={d.lines} idKey="id" density="compact" dividers="rows" columns={[
        { key: "n", header: "Hàng · lô", width: proportional(2, { minWidth: 140 }), renderCell: (l) => <Text>{l.productName} · {l.lotCode}</Text> },
        { key: "q", header: "SL trả (kg)", width: pixel(110), align: "end", renderCell: (l) => <Text hasTabularNumbers>{(l.qtyMilli / 1000).toLocaleString("vi-VN")}</Text> },
        ...(d.total != null ? [{ key: "a", header: "Giá trị", width: pixel(120), align: "end" as const, renderCell: (l: Row) => <Money n={l.amount} /> }] : []),
        { key: "r", header: "Lý do", width: pixel(160), renderCell: (l) => <Text size="sm">{l.reason ?? "—"}</Text> },
      ]} />
      <Meta>
        <MetadataListItem label="Lý do">{reasonLabel(d.reasonCode)} — {d.reason}</MetadataListItem>
        <MetadataListItem label="Xử lý tiền">{MODE[d.settleMode] ?? d.settleMode}</MetadataListItem>
        {d.total != null ? <MetadataListItem label="Giá trị trả"><Text weight="semibold">{vnd(d.total)}</Text></MetadataListItem> : null}
        {d.total != null ? <MetadataListItem label="Đã giảm công nợ">{vnd(d.creditedAmount)}</MetadataListItem> : null}
        {d.total != null ? <MetadataListItem label={d.settleMode === "refund" ? "NCC hoàn tiền" : d.settleMode === "exchange" ? "NCC bù hàng" : "Dư có NCC"}>{vnd(d.refundDue)}</MetadataListItem> : null}
        {d.vatRefund ? <MetadataListItem label="VAT hoàn lại">{vnd(d.vatRefund)}</MetadataListItem> : null}
        <MetadataListItem label="Phiếu nhập gốc">{d.receiptCode ?? "Trả nhanh (không theo phiếu)"}</MetadataListItem>
      </Meta>
      {d.billCancelled ? <Badge variant="info" label="Trả toàn bộ: hoá đơn mua đã huỷ" /> : null}
      {d.status === "pending_approval" ? <Banner status="warning" title="Chờ quản lý/chủ duyệt" description="Kho và công nợ chỉ thay đổi sau khi phiếu được duyệt." /> : null}
      <HStack gap={2} wrap="wrap">
        {d.status === "posted" && d.settleMode === "exchange" && !d.exchangeDoneAt && d.refundDue > 0 && can("inventory.write") ?
          <Button label="NCC đã bù hàng" variant="secondary" size="sm" icon={<Icon icon={Check} />} onClick={async () => { await post(`/purchase-returns/${r.id}/exchange-done`); toast("Đã ghi nhận NCC bù hàng", "ok"); reload(); }} /> : null}
        {(d.status === "draft" || d.status === "pending_approval") && can("inventory.write") ?
          <Button label="Huỷ phiếu trả" variant="destructive" size="sm" icon={<Icon icon={X} />} onClick={async () => { if (!confirm(`Huỷ phiếu ${d.code}?`)) return; await post(`/purchase-returns/${r.id}/cancel`); toast("Đã huỷ phiếu trả", "ok"); reload(); }} /> : null}
      </HStack>
    </VStack>
  );
}

export default function TraHangNhap() {
  const can = useCan();
  const search = useSearch();
  const [q, setQ] = useState("");
  const [stat, setStat] = useState<Record<string, boolean>>({ pending_approval: true, posted: true, cancelled: false, draft: true });
  const [mode, setMode] = useState("");
  const [pendingEx, setPendingEx] = useState(false);
  const [creating, setCreating] = useState<{ receiptId?: number } | null>(() => {
    const m = /[?&]receipt=(\d+)/.exec(search);
    return m ? { receiptId: Number(m[1]) } : null;
  });
  const [tab, setTab] = useState("tra");
  const list = usePagedList<Row>("/purchase-returns", { q, settleMode: mode || undefined, pendingExchange: pendingEx ? 1 : undefined, limit: 50 }, [q, mode, pendingEx]);
  useEffect(() => { if (tab === "ct") navigate("/nhap-hang"); }, [tab]);
  const rows = list.rows.filter((r) => stat[r.status] ?? true);
  const posted = list.rows.filter((r) => r.status === "posted");
  const cost = can("prices.view_cost");
  const cols: Col<Row>[] = [
    { key: "code", header: "Mã phiếu trả", width: 150, render: (r) => <Text weight="semibold">{r.code}</Text> },
    { key: "ngay", header: "Ngày", width: 92, render: (r) => <Text>{dmy(r.postedAt ?? r.createdAt)}</Text> },
    { key: "ncc", header: "Nhà cung cấp", fill: 2, render: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
    { key: "goc", header: "Phiếu nhập gốc", width: 150, render: (r) => <Text>{r.receiptCode ?? "Trả nhanh"}</Text> },
    { key: "lydo", header: "Lý do", width: 100, render: (r) => <Text>{reasonLabel(r.reasonCode)}</Text> },
    { key: "mode", header: "Xử lý tiền", width: 140, off: true, render: (r) => <Text>{MODE[r.settleMode]}</Text> },
    ...(cost ? [{ key: "tot", header: "Giá trị", width: 110, align: "end" as const, render: (r: Row) => <Money n={r.total} bold /> }] : []),
    { key: "tt", header: "Trạng thái", width: 116, render: (r) => <StatusBadge s={r.status} /> },
  ];
  return (
    <>
      <ListScreen<Row>
        exportName="tra-hang-nhap" exportCols={[
          { label: "Mã phiếu trả", value: (r) => r.code }, { label: "Ngày", value: (r) => dmy(r.postedAt ?? r.createdAt) }, { label: "Nhà cung cấp", value: (r) => r.supplierName }, { label: "Phiếu nhập gốc", value: (r) => r.receiptCode ?? "Trả nhanh" },
          ...(cost ? [{ label: "Giá trị", value: (r: Row) => r.total }] : []), { label: "Trạng thái", value: (r) => STATUS_LABEL[r.status] ?? r.status }]}
        title="Trả hàng nhập" note="Trả hàng cho nhà cung cấp: trừ kho theo lô, giảm công nợ, hoàn tiền hoặc bù hàng."
        actions={can("inventory.write") ? <Button label="Phiếu trả hàng" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setCreating({})} /> : undefined}
        tabs={[{ value: "ct", label: "Phiếu nhập" }, { value: "tra", label: "Trả hàng NCC" }]} tab={tab} onTab={setTab}
        kpis={cost ? [
          { label: "Phiếu trả đã ghi sổ", value: String(posted.length) },
          { label: "Giá trị trả", value: vnd(posted.reduce((s, r) => s + (r.total ?? 0), 0)) },
          { label: "Chờ duyệt", value: String(list.rows.filter((r) => r.status === "pending_approval").length) },
          { label: "NCC chờ bù hàng", value: String(list.rows.filter((r) => r.settleMode === "exchange" && r.status === "posted" && !r.exchangeDoneAt && r.refundDue > 0).length), isActive: pendingEx, onClick: () => setPendingEx((v) => !v) },
        ] : undefined}
        filters={<>
          <FilterGroup title="Trạng thái">
            {([["draft", "Nháp"], ["pending_approval", "Chờ duyệt"], ["posted", "Đã ghi sổ"], ["cancelled", "Đã huỷ"]] as const).map(([k, l]) => <Chk key={k} label={l} on={!!stat[k]} onChange={(v) => setStat((s) => ({ ...s, [k]: v }))} />)}
          </FilterGroup>
          <FilterGroup title="Xử lý tiền"><Pick label="Xử lý tiền" isLabelHidden value={mode || "all"} onChange={(v) => setMode(!v || v === "all" ? "" : v)}
            options={[{ value: "all", label: "Tất cả" }, ...Object.entries(MODE).map(([value, label]) => ({ value, label }))]} /></FilterGroup>
          <FilterGroup title="Chờ bù hàng"><Chk label="Chỉ khoản NCC chưa bù" on={pendingEx} onChange={setPendingEx} /></FilterGroup>
        </>}
        searchPh="Tìm theo mã phiếu trả, phiếu nhập gốc hoặc NCC" search={q} onSearch={setQ}
        cols={cols} rows={rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(r) => <ReturnDetail r={r} reload={list.reload} />}
        card={(r) => ({ title: r.supplierName, desc: `${r.code} · ${reasonLabel(r.reasonCode)}${r.total != null ? " · " + vnd(r.total) : ""}`, end: <StatusBadge s={r.status} /> })}
        fabLabel="+ Phiếu trả hàng" onFab={() => setCreating({})}
        empty={{ title: "Chưa có phiếu trả hàng NCC", description: "Trả hàng dập, héo hoặc sai quy cách cho nhà cung cấp để trừ kho và công nợ.", action: can("inventory.write") ? "+ Phiếu trả hàng" : undefined }} />
      {creating ? <ReturnForm receiptId={creating.receiptId} onClose={(ch) => { setCreating(null); if (ch) list.reload(); if (/receipt=/.test(location.search)) navigate("/tra-hang-nhap", true); }} /> : null}
    </>
  );
}

function ReturnForm({ receiptId, onClose }: { receiptId?: number; onClose: (changed: boolean) => void }) {
  const [kind, setKind] = useState(receiptId ? "receipt" : "receipt");
  const [recId, setRecId] = useState<string>(receiptId ? String(receiptId) : "");
  const [supplierId, setSupplierId] = useState("");
  const [sups, setSups] = useState<Row[]>([]);
  const [recs, setRecs] = useState<Row[]>([]);
  const [lots, setLots] = useState<Row[]>([]);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [reasonCode, setReasonCode] = useState("dap");
  const [settle, setSettle] = useState("credit");
  const [fundId, setFundId] = useState("");
  const [funds, setFunds] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    get("/suppliers", { limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {});
    get("/purchase-funds", undefined, { silent: true }).then((r) => setFunds(items<Row>(r))).catch(() => {});
  }, []);
  useEffect(() => {
    if (kind !== "receipt" || !supplierId) return;
    get("/purchase-receipts", { supplierId, status: "posted", limit: 50 }, { silent: true }).then((r) => setRecs(items<Row>(r))).catch(() => {});
  }, [kind, supplierId]);
  useEffect(() => {
    setQty({});
    if (kind === "receipt" && recId) {
      get(`/purchase-receipts/${recId}`).then((d) => { setSupplierId(String(d.supplierId ?? "")); setLots(d.lines.filter((l: Row) => l.lotId).map((l: Row) => ({ lotId: l.lotId, name: l.productName, lot: l.lotCode, max: l.qtyMilli / 1000 }))); }).catch(() => {});
    } else if (kind === "quick" && supplierId) {
      get("/stock/lots", { supplierId, limit: 100 }).then((r) => setLots(items<Row>(r).map((l) => ({ lotId: l.id, name: l.productName, lot: l.lotCode, max: l.qtyOnHandMilli / 1000 })))).catch(() => {});
    } else setLots([]);
  }, [kind, recId, supplierId]);

  const chosen = Object.entries(qty).filter(([, v]) => v > 0);
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await post("/purchase-returns", {
        ...(kind === "receipt" ? { receiptDocId: Number(recId) } : { supplierId: Number(supplierId) }),
        reason: reason.trim() || REASONS.find((x) => x[0] === reasonCode)![1], reasonCode, settleMode: settle,
        ...(settle === "refund" && fundId ? { refund: { fundId: Number(fundId), method: "cash" } } : {}),
        lines: chosen.map(([lotId, q]) => ({ lotId: Number(lotId), qty: q })),
      });
      toast(r.status === "pending_approval" ? "Đã gửi phiếu trả hàng, chờ duyệt" : `Đã ghi sổ phiếu trả ${r.code}`, "ok");
      onClose(true);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không tạo được phiếu"); } finally { setBusy(false); }
  };
  const ready = chosen.length > 0 && (kind === "quick" ? !!supplierId : !!recId) && (settle !== "refund" || !!fundId);
  return (
    <FormDialog onClose={() => onClose(false)} width={720} title="Phiếu trả hàng NCC" subtitle="Chọn lô và số lượng trả" actions={<><Button label="Đóng" variant="secondary" onClick={() => onClose(false)} /><Button label="Tạo phiếu trả" variant="primary" isLoading={busy} isDisabled={!ready} onClick={() => void submit()} /></>}>
        {err ? <Banner status="error" title="Chưa tạo được phiếu" description={err} /> : null}
        <TabList value={kind} onChange={(v) => { setKind(v); setRecId(""); }} size="sm"><Tab value="receipt" label="Theo phiếu nhập" /><Tab value="quick" label="Trả nhanh (không theo phiếu)" /></TabList>
        <Pick label="Nhà cung cấp" hasSearch value={supplierId || null} onChange={(v) => { setSupplierId(v ?? ""); setRecId(""); }} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />
        {kind === "receipt" ? <Pick label="Phiếu nhập" hasSearch value={recId || null} onChange={(v) => setRecId(v ?? "")}
          options={[...(receiptId && !recs.some((x) => x.id === receiptId) ? [{ value: String(receiptId), label: `Phiếu #${receiptId}` }] : []), ...recs.map((x) => ({ value: String(x.id), label: `${x.code} · ${x.supplierRef ?? "tạm tính"}` }))]} /> : null}
        {lots.length ? (
          <Table<Row> data={lots} idKey="lotId" density="compact" dividers="rows" verticalAlign="middle" columns={[
            { key: "n", header: "Hàng · lô", width: proportional(2, { minWidth: 140 }), renderCell: (l) => <Text>{l.name} · {l.lot}</Text> },
            { key: "m", header: "Tối đa (kg)", width: pixel(100), align: "end", renderCell: (l) => <Text hasTabularNumbers>{l.max.toLocaleString("vi-VN")}</Text> },
            { key: "q", header: "SL trả (kg)", width: pixel(130), align: "end", renderCell: (l) => <NumberInput label="Số lượng trả" isLabelHidden size="sm" min={0} max={l.max} step={0.5} value={qty[l.lotId] ?? 0} onChange={(v) => setQty((x) => ({ ...x, [l.lotId]: v }))} /> },
          ]} />
        ) : <Note>{kind === "receipt" ? "Chọn nhà cung cấp rồi phiếu nhập để thấy các lô." : "Chọn nhà cung cấp để thấy các lô còn tồn."}</Note>}
        <Pick label="Lý do" value={reasonCode} onChange={(v) => setReasonCode(v ?? "dap")} options={REASONS.map(([value, label]) => ({ value, label }))} />
        <TextInput label="Ghi chú lý do (không bắt buộc)" value={reason} onChange={setReason} />
        <RadioList label="Nếu hoá đơn đã thanh toán" value={settle} onChange={setSettle}>
          <RadioListItem value="credit" label="Trừ nợ lần sau" description="Ghi dư có NCC, tự cấn vào hoá đơn mua kế tiếp (mặc định)" />
          <RadioListItem value="refund" label="NCC hoàn tiền" description="Lập phiếu thu vào quỹ" />
          <RadioListItem value="exchange" label="NCC bù hàng" description="Ghi nhận khoản chờ NCC bù hàng lần sau" />
        </RadioList>
        {settle === "refund" ? <Pick label="Quỹ nhận tiền hoàn" value={fundId || null} onChange={(v) => setFundId(v ?? "")} options={funds.map((f) => ({ value: String(f.id), label: f.name }))} /> : null}
    </FormDialog>
  );
}
