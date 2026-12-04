// Đơn lặp (Astryx): bảng mẫu có bật/tắt, sửa mẫu (khách, chi nhánh, thứ, hàng), tạo đơn ngay.
import { useState } from "react";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Switch } from "@astryxdesign/core/Switch";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Grid } from "@astryxdesign/core/Grid";
import { Plus } from "lucide-react";
import { get, items, post, put } from "../../api";
import { fmtDay, todayVN } from "../../format";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { qtyU } from "../b2b/kit";
import { gridPayload, lineFor, vatLabel, type GridLine } from "../b2b/OrderLines";
import { BangDT, FormDialog, Gate, HStack, Kpi, KpiRow, Nhom, Trang, VStack, useNarrow } from "./kit";
import { LinesEditor } from "./Lines";
import RecurringPreview from "./RecurringPreview";
import { SkeletonRows } from "../../components/skeleton";

const WD: [number, string][] = [[1, "T2"], [2, "T3"], [3, "T4"], [4, "T5"], [5, "T6"], [6, "T7"], [7, "CN"]];
const wdText = (w: number[]) => (w.length === 7 ? "Hằng ngày" : WD.filter(([n]) => w.includes(n)).map(([, l]) => l).join(", "));

export default function Recurring() {
  const nho = useNarrow();
  const list = useAsync(() => get("/b2b/recurring").then((r) => items<any>(r)), []);
  const custs = useAsync(() => get("/customers", { status: "active", limit: 200 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const [q, setQ] = useState(""), [cust, setCust] = useState(""), [act, setAct] = useState("");
  const all = list.data ?? [];
  const rows = all.filter((r) => (!cust || String(r.customerId) === cust) && (!act || (act === "1") === !!r.active) && (!q.trim() || `${r.customerName} ${r.lines.map((l: any) => l.productName ?? "").join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())));
  const [edit, setEdit] = useState<any | "new" | null>(null);
  const [gen, setGen] = useState<any | null>(null);
  const [pre, setPre] = useState<{ id?: number; title?: string } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const toggle = async (r: any) => {
    setBusy(r.id);
    try { await put(`/b2b/recurring/${r.id}`, { active: !r.active }); toast(r.active ? "Đã tắt mẫu đơn lặp" : "Đã bật mẫu đơn lặp", "ok"); list.reload(); } catch { /* đã báo */ } finally { setBusy(null); }
  };
  const moTa = (r: any) => r.lines.map((l: any) => `${l.productName ?? "#" + l.productId} ${qtyU(l.qty, l.unit)}${l.vatRateBp != null ? ` (thuế ${vatLabel(l.vatRateBp)})` : ""}`).join(" · ");
  const cols = [
    { key: "customerName", header: "Khách", width: proportional(2, { minWidth: 150 }), renderCell: (r: any) => <Button label={r.customerName} variant="ghost" size="sm" onClick={() => setEdit(r)} /> },
    { key: "weekdays", header: "Lịch", width: pixel(140), renderCell: (r: any) => <Text>{wdText(r.weekdays)}</Text> },
    { key: "lines", header: "Hàng", width: proportional(3, { minWidth: 220 }), renderCell: (r: any) => <Text size="sm" type="supporting" maxLines={2}>{moTa(r)}</Text> },
    { key: "last", header: "Sinh gần nhất", width: pixel(120), renderCell: (r: any) => <Text>{r.lastGeneratedFor ? fmtDay(r.lastGeneratedFor) : "—"}</Text> },
    { key: "active", header: "Bật", width: pixel(70), renderCell: (r: any) => <Switch label={`Bật ${r.customerName}`} isLabelHidden value={!!r.active} isDisabled={busy === r.id} onChange={() => toggle(r)} /> },
    { key: "act", header: "", width: pixel(230), renderCell: (r: any) => <HStack gap={1}><Button label="Xem trước" size="sm" isDisabled={!r.active} onClick={() => setPre({ id: r.id, title: r.customerName })} /><Button label="Tạo đơn ngay" size="sm" isDisabled={!r.active} onClick={() => setGen(r)} /></HStack> },
  ];
  const loc = (
    <VStack gap={4}>
      <Nhom tieuDe="Khách hàng"><Selector label="Khách hàng" isLabelHidden hasSearch value={cust} onChange={setCust} options={[{ value: "", label: "Tất cả khách" }, ...[...new Map(all.map((r) => [r.customerId, r.customerName])).entries()].map(([v, label]) => ({ value: String(v), label: String(label) }))]} /></Nhom>
      <Nhom tieuDe="Trạng thái"><Selector label="Trạng thái" isLabelHidden value={act} onChange={setAct} options={[{ value: "", label: "Tất cả" }, { value: "1", label: "Đang chạy" }, { value: "0", label: "Đã tắt" }]} /></Nhom>
    </VStack>
  );
  return (
    <>
      <Trang title="Đơn lặp" hint="Mẫu đơn tự sinh lúc 08:00 cho ngày giao hôm sau theo các thứ đã chọn." loc={loc}
        actions={<HStack gap={2}><Button label="Đơn sỉ" variant="ghost" href="/b2b-orders" /><Button label="Xem trước 7 ngày" onClick={() => setPre({})} /><Button label="Tạo mẫu lặp" icon={<Plus size={16} />} variant="primary" onClick={() => setEdit("new")} /></HStack>}>
        <VStack gap={4} data-testid="recurring">
          <KpiRow min={140}><Kpi nhan="Mẫu đơn lặp" gia={String(all.length)} /><Kpi nhan="Đang chạy" gia={String(all.filter((r) => r.active).length)} /><Kpi nhan="Đã tắt" gia={String(all.filter((r) => !r.active).length)} /></KpiRow>
          <TextInput label="Tìm mẫu đơn lặp" isLabelHidden startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Tên khách, mặt hàng…" />
          <Gate loading={list.loading} error={!!list.err && !all.length} onRetry={list.reload} empty={!rows.length} emptyTitle={all.length ? "Không có mẫu nào khớp bộ lọc" : "Chưa có mẫu đơn lặp"} emptyHint="Tạo mẫu cho khách đặt hàng đều đặn mỗi tuần, hệ thống tự sinh đơn lúc 08:00."
            emptyAction={<Button label="Tạo mẫu lặp" variant="primary" onClick={() => setEdit("new")} />}>
            {nho ? (
              <VStack gap={2}>{rows.map((r) => (
                <Card key={r.id} padding={3}><VStack gap={1}>
                  <HStack justify="between" align="center"><Text weight="semibold">{r.customerName}</Text><Switch label={`Bật ${r.customerName}`} isLabelHidden value={!!r.active} onChange={() => toggle(r)} /></HStack>
                  <Text type="supporting" size="xsm">{wdText(r.weekdays)} · {r.lines.length} mặt hàng{r.lastGeneratedFor ? ` · sinh gần nhất ${fmtDay(r.lastGeneratedFor)}` : ""}</Text>
                  <Text type="supporting" size="xsm" maxLines={2}>{moTa(r)}</Text>
                  <HStack gap={2}><Button label="Sửa" size="sm" onClick={() => setEdit(r)} /><Button label="Xem trước" size="sm" isDisabled={!r.active} onClick={() => setPre({ id: r.id, title: r.customerName })} /><Button label="Tạo đơn ngay" size="sm" isDisabled={!r.active} onClick={() => setGen(r)} /></HStack>
                </VStack></Card>))}</VStack>
            ) : <BangDT data={rows} columns={cols} idKey="id" />}
          </Gate>
        </VStack>
      </Trang>
      {edit && <RecurForm tpl={edit === "new" ? null : edit} custs={custs.data ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
      {pre && <RecurringPreview recurringId={pre.id} title={pre.title} onClose={() => setPre(null)} onChanged={() => list.reload()} />}
      {gen && <GenDialog tpl={gen} onClose={() => setGen(null)} onDone={() => { setGen(null); list.reload(); }} />}
    </>
  );
}

function GenDialog({ tpl, onClose, onDone }: { tpl: any; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(todayVN(1));
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog title="Tạo đơn từ mẫu lặp" subtitle={tpl.customerName} onClose={onClose} width={460}
      footer={<HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label="Tạo đơn" variant="primary" isLoading={busy} isDisabled={busy || !date} onClick={async () => {
        setBusy(true);
        try { const r: any = await post(`/b2b/recurring/${tpl.id}/generate`, { deliveryDate: date }); toast(`Đã tạo đơn ${r.code}`, "ok"); onDone(); } catch { /* đã báo */ } finally { setBusy(false); }
      }} /></HStack>}>
      <VStack gap={3}>
        <Text type="supporting" size="sm">{wdText(tpl.weekdays)}</Text>
        <DateInput label="Ngày giao" value={date as any} onChange={(v: any) => v && setDate(v)} />
        <Text type="supporting" size="xsm">Bấm lại cùng ngày sẽ không tạo thêm đơn trùng.</Text>
      </VStack>
    </FormDialog>
  );
}

function RecurForm({ tpl, custs, onClose, onSaved }: { tpl: any | null; custs: any[]; onClose: () => void; onSaved: () => void }) {
  const [cid, setCid] = useState(tpl ? String(tpl.customerId) : "");
  const [cust, setCust] = useState<any>(null);
  const [addr, setAddr] = useState<string>(tpl ? String(tpl.addressId) : "");
  const [days, setDays] = useState<number[]>(tpl?.weekdays ?? []);
  const [active, setActive] = useState<boolean>(tpl?.active ?? true);
  const [lines, setLines] = useState<GridLine[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async (id: string, rebuild: boolean) => {
    if (!id) { setCust(null); return; }
    const c: any = await get(`/customers/${id}`, undefined, { silent: true }).catch(() => null);
    setCust(c);
    if (rebuild && tpl && c) {
      const built: GridLine[] = [];
      for (const l of tpl.lines) {
        try { const p = await get(`/products/${l.productId}`, undefined, { silent: true }); built.push(await lineFor(p, { groupId: c.customerGroupId, customerId: c.id }, { qty: l.qty, unit: l.unit, ...(l.vatRateBp !== undefined ? { vat: l.vatRateBp ?? -1 } : {}) })); } catch { /* hàng không còn xem được */ }
      }
      setLines(built);
    }
  };
  const boot = useAsync(() => load(cid, true).then(() => 1), [tpl?.id]);
  const addrs = (cust?.addresses ?? []).filter((a: any) => a.active);
  const addrId = addr || String(addrs.find((a: any) => a.isDefault)?.id ?? addrs[0]?.id ?? "");
  const ready = !!cid && !!addrId && days.length > 0 && lines.length > 0 && lines.every((l) => l.qty > 0);
  const save = async () => {
    setBusy(true);
    try {
      const body = { addressId: Number(addrId), weekdays: days, lines: gridPayload(lines, false).map(({ unitPrice: _u, ...rest }: any) => rest), active };
      if (tpl) await put(`/b2b/recurring/${tpl.id}`, body); else await post("/b2b/recurring", { customerId: Number(cid), ...body });
      toast(tpl ? "Đã lưu mẫu đơn lặp" : "Đã tạo mẫu đơn lặp", "ok"); onSaved();
    } catch { /* đã báo */ } finally { setBusy(false); }
  };
  return (
    <FormDialog title={tpl ? "Sửa đơn lặp" : "Mẫu đơn lặp mới"} subtitle={cust?.name} onClose={onClose} width={860} tall
      footer={<HStack gap={2} justify="end"><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={busy || !ready} onClick={save} /></HStack>}>
      {boot.loading ? <SkeletonRows rows={6} height={40} /> : (
        <VStack gap={3}>
          <Grid columns={{ minWidth: 220, repeat: "fit" }} gap={3}>
            <Selector label="Khách hàng" hasSearch value={cid} isDisabled={!!tpl} placeholder="Chọn khách" onChange={(v) => { setCid(v); setAddr(""); setLines([]); load(v, false); }} options={custs.map((c: any) => ({ value: String(c.id), label: `${c.code} · ${c.name}` }))} />
            {cust ? <Selector label="Địa chỉ giao" value={addrId} onChange={setAddr} options={addrs.map((a: any) => ({ value: String(a.id), label: `${a.label}${a.address ? " — " + a.address : ""}` }))} /> : null}
          </Grid>
          {cust ? (
            <>
              <VStack gap={1}>
                <Text weight="semibold" size="sm">Lặp vào các thứ</Text>
                <HStack gap={1} wrap="wrap" role="group" aria-label="Các thứ trong tuần">
                  {WD.map(([n, l]) => <Button key={n} label={l} size="sm" variant={days.includes(n) ? "primary" : "secondary"} aria-pressed={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort())} />)}
                </HStack>
              </VStack>
              <Switch label="Đang chạy (tự sinh đơn)" value={active} onChange={setActive} />
              <LinesEditor lines={lines} setLines={(f) => setLines(f)} customer={cust} showPrice={false} />
            </>
          ) : null}
        </VStack>
      )}
    </FormDialog>
  );
}
