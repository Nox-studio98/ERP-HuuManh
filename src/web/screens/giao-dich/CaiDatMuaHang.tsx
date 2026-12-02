// Cài đặt mua hàng + M9 Thuế GTGT đầu vào: loại chi phí nhập hàng (CRUD), tham số mua hàng, chế độ VAT đầu vào, báo cáo VAT theo thuế suất / theo hoá đơn NCC.
import { useEffect, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Plus, Pencil } from "lucide-react";
import { ApiError, del, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { Col, dmy, KpiRow, LoadingBody, Money, Note, PageShell, Pick, StatusBadge, vnd } from "./kit";

type Row = Record<string, any>;
const PAYER = { supplier: "NCC thu hộ (cộng vào nợ)", third_party: "Ta trả bên thứ ba (phiếu chi)" };
const METHOD = { value: "Theo giá trị", weight: "Theo khối lượng", equal: "Chia đều" };
const ymNow = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);

export default function CaiDatMuaHang() {
  const can = useCan();
  const [tab, setTab] = useState("cost");
  return (
    <PageShell note="Loại chi phí nhập hàng, thuế GTGT đầu vào và các tham số mua hàng." actions={undefined}>
      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} hasDivider>
          <Tab value="cost" label="Loại chi phí nhập" /><Tab value="vat" label="Thuế GTGT đầu vào" /><Tab value="params" label="Tham số mua hàng" />
        </TabList>
        {tab === "cost" ? <CostTypes canEdit={can("purchasing.approve")} /> : tab === "vat" ? <Vat /> : <Params />}
      </VStack>
    </PageShell>
  );
}

function CostTypes({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const load = () => get("/purchase-cost-types").then((r) => setRows(items<Row>(r))).catch(() => setRows([]));
  useEffect(() => { void load(); }, []);
  if (!rows) return <LoadingBody />;
  const cols: Col<Row>[] = [];
  void cols;
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap"><StackItem size="fill"><Note>Chi phí vận chuyển, bốc xếp, bao bì… phân bổ vào giá vốn lô khi ghi sổ phiếu nhập.</Note></StackItem>{canEdit ? <Button label="Thêm loại chi phí" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setEdit("new")} /> : null}</HStack>
      <Table<Row> data={rows} idKey="id" density="balanced" dividers="rows" verticalAlign="middle" emptyState={<Note>Chưa có loại chi phí nào.</Note>} columns={[
        { key: "n", header: "Loại chi phí", width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text weight="semibold">{r.name}</Text> },
        { key: "p", header: "Người trả", width: proportional(2, { minWidth: 180 }), renderCell: (r) => <Text>{PAYER[r.payer as keyof typeof PAYER]}</Text> },
        { key: "m", header: "Phân bổ", width: pixel(150), renderCell: (r) => <Text>{METHOD[r.method as keyof typeof METHOD]}</Text> },
        { key: "u", header: "Đã dùng", width: pixel(90), align: "end", renderCell: (r) => <Text hasTabularNumbers>{r.used ?? 0}</Text> },
        { key: "a", header: "Trạng thái", width: pixel(120), renderCell: (r) => <StatusBadge s={r.active ? "active" : "inactive"} label={r.active ? "Đang dùng" : "Ngừng dùng"} /> },
        { key: "x", header: "", width: pixel(110), renderCell: (r) => canEdit ? <Button label="Sửa" icon={<Icon icon={Pencil} />} variant="ghost" size="sm" onClick={() => setEdit(r)} /> : null },
      ]} />
      {edit ? <CostDialog t={edit === "new" ? null : edit} onClose={(c) => { setEdit(null); if (c) void load(); }} /> : null}
    </VStack>
  );
}

function CostDialog({ t, onClose }: { t: Row | null; onClose: (changed: boolean) => void }) {
  const [f, setF] = useState({ name: t?.name ?? "", payer: t?.payer ?? "third_party", method: t?.method ?? "weight", active: t?.active ?? true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { const body = { name: f.name.trim(), payer: f.payer, method: f.method, active: f.active }; if (t) await put(`/purchase-cost-types/${t.id}`, body); else await post("/purchase-cost-types", body); toast("Đã lưu loại chi phí", "ok"); onClose(true); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Lỗi"); } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(false); }} width={480} purpose="form">
      <DialogHeader title={t ? `Sửa ${t.name}` : "Thêm loại chi phí"} onOpenChange={(o) => { if (!o) onClose(false); }} />
      <VStack gap={3} padding={4}>
        {err ? <Banner status="error" title={err} /> : null}
        <TextInput label="Tên loại chi phí" value={f.name} onChange={(v) => setF({ ...f, name: v })} isRequired />
        <Pick label="Người trả" value={f.payer} onChange={(v) => setF({ ...f, payer: v || "third_party" })} options={Object.entries(PAYER).map(([value, label]) => ({ value, label }))} />
        <Pick label="Cách phân bổ mặc định" value={f.method} onChange={(v) => setF({ ...f, method: v || "weight" })} options={Object.entries(METHOD).map(([value, label]) => ({ value, label }))} />
        {t ? <Switch label="Đang dùng" value={f.active} onChange={(v) => setF({ ...f, active: v })} size="sm" /> : null}
        <HStack gap={2} justify="end">
          {t && !t.used ? <Button label="Xoá" variant="destructive" onClick={async () => { try { await del(`/purchase-cost-types/${t.id}`); toast("Đã xoá", "ok"); onClose(true); } catch { /* toast */ } }} /> : null}
          <Button label="Đóng" variant="secondary" onClick={() => onClose(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!f.name.trim()} onClick={() => void save()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

// ---------------------------------------------------------------- M9 VAT đầu vào
function Vat() {
  const can = useCan();
  const [mode, setMode] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [period, setPeriod] = useState(ymNow());
  const [rep, setRep] = useState<any>(null);
  const [rt, setRt] = useState("rate");
  useEffect(() => { get("/settings", undefined, { silent: true }).then((r) => { const v = (r.groups ?? []).flatMap((g: Row) => g.items).find((i: Row) => i.key === "purchase.vat_mode")?.value ?? "cost"; setMode(v); setSaved(v); }).catch(() => setMode("cost")); }, []);
  useEffect(() => { setRep(null); get("/reports/vat-input", { period }, { silent: true }).then(setRep).catch(() => setRep(false)); }, [period, saved]);
  const save = async () => {
    try { await put("/settings", { settings: { "purchase.vat_mode": mode! }, confirm: ["purchase.vat_mode"] }); setSaved(mode); toast("Đã lưu chế độ thuế GTGT đầu vào", "ok"); } catch { /* toast */ }
  };
  const periods = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.now() + 7 * 3600_000); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
  const cols: Col<Row>[] = [];
  void cols;
  return (
    <VStack gap={4}>
      <Card padding={4}><VStack gap={3}>
        <Text type="large" weight="semibold">Chế độ thuế GTGT đầu vào</Text>
        <RadioList label="Chế độ theo dõi" value={mode ?? "cost"} onChange={setMode} isDisabled={!can("settings.manage")}>
          <RadioListItem value="off" label="Không theo dõi" description="Ẩn VAT đầu vào ở phiếu nhập và báo cáo" />
          <RadioListItem value="cost" label="Tính vào giá vốn (mặc định)" description="Giá nhập đã gồm thuế; VAT chỉ khai báo" />
          <RadioListItem value="deduct" label="Khấu trừ" description="Giá nhập chưa thuế, VAT tách riêng và cộng vào số cần trả NCC" />
        </RadioList>
        <Banner status="warning" title="Cần chủ xác nhận hình thức thuế" description="Chỉ bật Khấu trừ khi kế toán xác nhận cửa hàng kê khai theo phương pháp khấu trừ." />
        {can("settings.manage") ? <HStack><Button label="Lưu chế độ thuế" variant="primary" isDisabled={mode === saved} onClick={() => void save()} /></HStack> : <Note>Chỉ chủ cửa hàng đổi được chế độ thuế.</Note>}
      </VStack></Card>
      <HStack gap={3} vAlign="end" wrap="wrap"><Pick label="Kỳ" value={period} onChange={(v) => setPeriod(v || ymNow())} options={periods.map((p) => ({ value: p, label: `Tháng ${p.slice(5)}/${p.slice(0, 4)}` }))} /></HStack>
      {rep === null ? <LoadingBody /> : rep === false ? <Banner status="error" title="Không tải được báo cáo VAT đầu vào" /> : (
        <VStack gap={3}>
          <KpiRow items={[{ label: `VAT đầu vào kỳ ${period.slice(5)}/${period.slice(0, 4)}`, value: vnd(rep.totals.vat) }, { label: "Đủ điều kiện khấu trừ", value: vnd(rep.totals.vatEligible) }, { label: "Chưa đủ điều kiện", value: vnd(rep.totals.vatNotEligible), sub: `${rep.totals.notEligibleCount} hoá đơn thiếu số HĐ / tạm tính` }]} />
          {rep.notice ? <Note>{rep.notice}</Note> : null}
          <TabList value={rt} onChange={setRt} hasDivider><Tab value="rate" label="Theo thuế suất" /><Tab value="bill" label="Theo hoá đơn NCC" /></TabList>
          {rt === "rate" ? (
            <Table<Row> data={rep.byRate} idKey="rateBp" density="compact" dividers="rows" emptyState={<Note>Kỳ này chưa có VAT theo dòng.</Note>} columns={[
              { key: "t", header: "Thuế suất", width: proportional(1, { minWidth: 140 }), renderCell: (r) => <Text weight="semibold">{r.rateBp < 0 ? "Chưa khai báo" : `${r.rateBp / 100}%`}</Text> },
              { key: "c", header: "Số hoá đơn", width: pixel(110), align: "end", renderCell: (r) => <Text hasTabularNumbers>{r.count}</Text> },
              { key: "b", header: "Giá trị hàng", width: pixel(150), align: "end", renderCell: (r) => <Money n={r.base} /> },
              { key: "v", header: "VAT đầu vào", width: pixel(150), align: "end", renderCell: (r) => <Money n={r.vat} bold /> },
            ]} />
          ) : (
            <Table<Row> data={rep.items} idKey="billId" density="compact" dividers="rows" verticalAlign="middle" emptyState={<Note>Kỳ này chưa có hoá đơn mua.</Note>} columns={[
              { key: "s", header: "Số hoá đơn", width: pixel(140), renderCell: (r) => <Text weight="semibold">{r.supplierRef ?? "—"}</Text> },
              { key: "n", header: "NCC", width: proportional(2, { minWidth: 160 }), renderCell: (r) => <VStack gap={0}><Text maxLines={1}>{r.supplierName}</Text><Note>{r.taxCode ? `MST ${r.taxCode}` : "—"} · {dmy(r.invoiceDate)}</Note></VStack> },
              { key: "v", header: "VAT", width: pixel(120), align: "end", renderCell: (r) => <Money n={r.vat} /> },
              { key: "d", header: "Khấu trừ", width: pixel(170), renderCell: (r) => r.eligible ? <Badge variant="success" label="Đủ điều kiện" /> : <Badge variant={r.notEligibleReason === "no_vat" ? "neutral" : "warning"} label={r.notEligibleReason === "no_vat" ? "Không có VAT" : r.notEligibleReason === "no_ref" ? "Thiếu số hoá đơn" : "Hoá đơn tạm tính"} /> },
            ]} />
          )}
        </VStack>
      )}
    </VStack>
  );
}

// ---------------------------------------------------------------- tham số mua hàng
const KEYS = [
  ["purchase.price_alert_pct", "Cảnh báo giá nhập lệch (%)", "Giá nhập lệch hơn mức này so với lần nhập trước thì báo ở dòng"],
  ["purchase.provisional_alert_days", "Cảnh báo HĐ tạm tính quá (ngày)", "Phiếu chưa có số hoá đơn NCC quá số ngày này thì nhắc"],
  ["purchase.warehouse_cash_limit_vnd", "Hạn mức thủ kho trả tiền mặt/ngày (₫)", "0 = không cho thủ kho trả; kế toán đối soát sau"],
  ["prices.min_margin_bp", "Biên lãi tối thiểu (‱, 800 = 8%)", "Dùng chung với màn Giá: cảnh báo khi giá bán thấp hơn giá vốn mới cộng biên này"],
] as const;
function Params() {
  const can = useCan();
  const [vals, setVals] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get("/settings", undefined, { silent: true }).then((r) => { const all = (r.groups ?? []).flatMap((g: Row) => g.items); setVals(Object.fromEntries(KEYS.map(([k]) => [k, Number(all.find((i: Row) => i.key === k)?.value ?? 0)]))); }).catch(() => setVals({})); }, []);
  if (!vals) return <LoadingBody />;
  return (
    <VStack gap={3}>
      {KEYS.map(([k, label, help]) => <NumberInput key={k} label={label} description={help} isIntegerOnly min={0} value={vals[k] ?? 0} formatValue={(v) => v.toLocaleString("vi-VN")} isDisabled={!can("settings.manage")} onChange={(v) => setVals((x) => ({ ...x, [k]: v }))} />)}
      {can("settings.manage") ? <HStack><Button label="Lưu tham số" variant="primary" isLoading={busy} onClick={async () => { setBusy(true); try { await put("/settings", { settings: Object.fromEntries(KEYS.map(([k]) => [k, String(vals[k] ?? 0)])), confirm: ["purchase.warehouse_cash_limit_vnd"] }); toast("Đã lưu tham số mua hàng", "ok"); } catch { /* toast */ } finally { setBusy(false); } }} /></HStack> : <Note>Chỉ chủ cửa hàng đổi được tham số.</Note>}
    </VStack>
  );
}
