// M5 Gợi ý đặt hàng: nhóm theo NCC, tick dòng, sửa số lượng, tạo PO / phiếu nhập nháp; popup "Thiết lập đề xuất"; cột Đang chờ về + SO đang thiếu; NCC theo sản phẩm.
import { useEffect, useMemo, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Settings2, Search, Plus, Trash2 } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { loadCatalog, type Prod } from "./catalog";
import { KpiRow, LoadingBody, Note, PageShell, Pick, useCompact, vnd } from "./kit";

type Sug = {
  productId: number; name: string; baseUnit: string; onHandMilli: number; reservedMilli: number; expiringMilli: number; incomingMilli: number; shortageMilli: number;
  avgDailySalesMilli: number; daysCover: number | null; leadTimeDays: number; orderUnit: string; orderQty: number; suggestedMilli: number; supplierId: number; supplierName: string; lastCost: number | null;
};
type Cfg = { supplierId: string; needOnly: boolean; stockCond: string; method: string; days: number };
const q3 = (m: number) => (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 3 });

export default function GoiYDatHang() {
  const can = useCan();
  const compact = useCompact();
  const [cfg, setCfg] = useState<Cfg>({ supplierId: "", needOnly: true, stockCond: "all", method: "system", days: 5 });
  const [cfgOpen, setCfgOpen] = useState(false);
  const [rows, setRows] = useState<Sug[] | null>(null);
  const [err, setErr] = useState(false);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<number, number>>({});
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState("");
  const [made, setMade] = useState<{ code: string; total: number } | null>(null);
  const [psOpen, setPsOpen] = useState(false);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    setRows(null); setErr(false);
    get("/purchasing/suggestions", { supplierId: cfg.supplierId, onlyNeeded: cfg.method === "system" && cfg.needOnly ? 1 : "" }).then((r) => setRows(items<Sug>(r))).catch(() => setErr(true));
  }, [cfg.supplierId, cfg.needOnly, cfg.method, rev]);

  // Cách tính số lượng: theo hệ thống (bán × (giao + dự trữ) − khả dụng − hàng chờ về) hoặc "đủ N ngày bán"
  const suggestedOf = (r: Sug) => {
    if (cfg.method === "days") {
      const avail = r.onHandMilli - r.reservedMilli + r.incomingMilli;
      return Math.max(0, Math.ceil(r.avgDailySalesMilli * cfg.days - avail));
    }
    return r.suggestedMilli;
  };
  const f = (r: Sug) => (r.orderQty > 0 && r.suggestedMilli > 0 ? r.suggestedMilli / r.orderQty : 1000);
  const orderQtyOf = (r: Sug) => qty[r.productId] ?? Math.round((suggestedOf(r) / f(r)) * 1000) / 1000;
  const shown = useMemo(() => (rows ?? []).filter((r) => {
    if (q.trim() && !r.name.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (cfg.stockCond === "low" && !(r.daysCover != null && r.daysCover < r.leadTimeDays)) return false;
    if (cfg.stockCond === "shortage" && r.shortageMilli <= 0) return false;
    if (cfg.method === "days" && cfg.needOnly && suggestedOf(r) <= 0) return false;
    return true;
  }), [rows, q, cfg]); // eslint-disable-line
  const groups = useMemo(() => {
    const m = new Map<number, { name: string; rows: Sug[] }>();
    for (const r of shown) { const g = m.get(r.supplierId) ?? { name: r.supplierName, rows: [] }; g.rows.push(r); m.set(r.supplierId, g); }
    return [...m.entries()];
  }, [shown]);
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const needCount = (rows ?? []).filter((r) => suggestedOf(r) > 0).length;
  const low = (rows ?? []).filter((r) => r.daysCover != null && r.daysCover < r.leadTimeDays).length;

  const create = async (kind: "po" | "receipt", supplierId: number, g: Sug[]) => {
    const lines = g.filter((r) => sel.has(r.productId) && orderQtyOf(r) > 0);
    if (!lines.length) return toast("Chọn ít nhất một dòng có số lượng > 0", "error");
    setBusy(kind + supplierId);
    try {
      if (kind === "po") {
        const r = await post("/purchase-orders", { supplierId, lines: lines.map((l) => ({ productId: l.productId, qty: orderQtyOf(l), unit: l.orderUnit, ...(l.lastCost ? { unitCost: l.lastCost } : {}) })) }, { silent: true });
        toast(`Đã tạo ${r.code} (nháp)`, "ok"); navigate(`/purchase-orders?open=${r.id}`);
      } else {
        const r = await post("/purchasing/suggestions/to-receipt", { supplierId, lines: lines.map((l) => ({ productId: l.productId, qtyMilli: Math.round(orderQtyOf(l) * f(l)) })) }, { silent: true });
        setMade({ code: r.code, total: r.totalAmount }); setSel((s) => { const n = new Set(s); lines.forEach((l) => n.delete(l.productId)); return n; });
        toast(`Đã tạo phiếu nhập nháp ${r.code}`, "ok");
      }
    } catch (e) { if (e instanceof ApiError) toast(e.code === "missing_cost" ? "Có mặt hàng chưa có giá nhập — nhập thủ công ở màn Nhập hàng." : e.message, "error"); } finally { setBusy(""); }
  };

  return (
    <PageShell note="Đề xuất đặt hàng theo tốc độ bán, tồn khả dụng, hàng đã đặt chưa về và thời gian giao của từng nhà cung cấp."
      actions={<>
        <Button label="Thiết lập đề xuất" icon={<Icon icon={Settings2} />} variant="secondary" onClick={() => setCfgOpen(true)} />
        <Button label="NCC theo sản phẩm" variant="secondary" onClick={() => setPsOpen(true)} />
      </>}>
      <VStack gap={4}>
        <KpiRow items={[{ label: "Mặt hàng cần đặt", value: String(needCount) }, { label: "Sắp hết trước khi hàng về", value: String(low) }, { label: "Đang chọn", value: String(sel.size) }, { label: "Nhà cung cấp", value: String(groups.length) }]} />
        <TextInput label="Tìm sản phẩm" isLabelHidden startIcon={<Icon icon={Search} />} placeholder="Tìm tên sản phẩm" value={q} onChange={setQ} hasClear />
        {made ? <Banner status="success" title={`Đã tạo phiếu nhập nháp ${made.code} (${vnd(made.total)})`} endContent={<Button label="Mở Nhập hàng" size="sm" variant="secondary" onClick={() => navigate("/nhap-hang")} />} /> : null}
        {err ? <Banner status="error" title="Không tải được gợi ý" endContent={<Button label="Thử lại" size="sm" variant="secondary" onClick={() => setRev((x) => x + 1)} />} /> : !rows ? <LoadingBody /> : groups.length === 0 ? (
          <EmptyState title="Không có mặt hàng cần đặt" description="Hàng đủ tồn theo tốc độ bán gần đây, hoặc chưa gắn nhà cung cấp cho sản phẩm." actions={<Button label="NCC theo sản phẩm" variant="secondary" onClick={() => setPsOpen(true)} />} />
        ) : groups.map(([id, g]) => {
          const chosen = g.rows.filter((r) => sel.has(r.productId));
          return (
            <Card key={id} padding={3} variant="muted"><VStack gap={3}>
              <HStack gap={2} vAlign="center"><StackItem size="fill"><Text weight="semibold">{g.name}</Text></StackItem><Note>{g.rows.length} mặt hàng</Note></HStack>
              {compact ? (
                <VStack gap={2}>{g.rows.map((r) => (
                  <Card key={r.productId} padding={3}><VStack gap={2}>
                    <CheckboxInput label={r.name} value={sel.has(r.productId)} onChange={() => toggle(r.productId)} />
                    <Note>Tồn {q3(r.onHandMilli)} · giữ {q3(r.reservedMilli)} · chờ về {q3(r.incomingMilli)}{r.shortageMilli ? ` · SO thiếu ${q3(r.shortageMilli)}` : ""} · bán/ngày {q3(r.avgDailySalesMilli)}</Note>
                    <NumberInput label={`Số lượng đặt (${r.orderUnit})`} size="sm" min={0} step={0.5} value={orderQtyOf(r)} onChange={(v) => setQty((x) => ({ ...x, [r.productId]: v }))} />
                  </VStack></Card>))}</VStack>
              ) : (
                <Table<Sug> data={g.rows} idKey="productId" density="compact" dividers="rows" verticalAlign="middle" columns={[
                  { key: "c", header: "", width: pixel(44), renderCell: (r) => <CheckboxInput label={`Chọn ${r.name}`} isLabelHidden value={sel.has(r.productId)} onChange={() => toggle(r.productId)} /> },
                  { key: "n", header: "Sản phẩm", width: proportional(2, { minWidth: 150 }), renderCell: (r) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{r.name}</Text><Note>Về sau {r.leadTimeDays} ngày{r.lastCost ? ` · giá nhập ${vnd(r.lastCost)}` : " · chưa có giá nhập"}{r.expiringMilli > 0 ? ` · ${q3(r.expiringMilli)} sắp hết hạn` : ""}</Note></VStack> },
                  { key: "t", header: "Tồn", width: pixel(80), align: "end", renderCell: (r) => <Text hasTabularNumbers>{q3(r.onHandMilli)}</Text> },
                  { key: "g", header: "Giữ", width: pixel(72), align: "end", renderCell: (r) => <Text hasTabularNumbers>{q3(r.reservedMilli)}</Text> },
                  { key: "w", header: "Đang chờ về", width: pixel(104), align: "end", renderCell: (r) => <Text hasTabularNumbers>{r.incomingMilli ? q3(r.incomingMilli) : "—"}</Text> },
                  { key: "s", header: "SO đang thiếu", width: pixel(112), align: "end", renderCell: (r) => r.shortageMilli ? <Badge variant="warning" label={q3(r.shortageMilli)} /> : <Text color="secondary">—</Text> },
                  { key: "b", header: "Bán/ngày", width: pixel(90), align: "end", renderCell: (r) => <Text hasTabularNumbers>{q3(r.avgDailySalesMilli)}</Text> },
                  { key: "d", header: "Còn đủ", width: pixel(90), renderCell: (r) => r.daysCover == null ? <Text color="secondary">—</Text> : <Badge variant={r.daysCover < r.leadTimeDays ? "error" : r.daysCover < r.leadTimeDays + 2 ? "warning" : "success"} label={`${r.daysCover} ngày`} /> },
                  { key: "q", header: "Đề xuất", width: pixel(190), align: "end", renderCell: (r) => <HStack gap={1} vAlign="center"><NumberInput label={`Số lượng đặt ${r.name}`} isLabelHidden size="sm" min={0} step={0.5} value={orderQtyOf(r)} onChange={(v) => setQty((x) => ({ ...x, [r.productId]: v }))} /><Text size="sm" color="secondary">{r.orderUnit}</Text></HStack> },
                ]} />
              )}
              <HStack gap={2} vAlign="center" wrap="wrap"><StackItem size="fill"><Note>{chosen.length ? `Đã chọn ${chosen.length} dòng` : "Tick các dòng cần đặt"}</Note></StackItem>
                <Button label="Chọn dòng cần đặt" variant="ghost" size="sm" onClick={() => setSel((s) => { const n = new Set(s); g.rows.forEach((r) => { if (suggestedOf(r) > 0) n.add(r.productId); }); return n; })} />
                {can("purchasing.write") ? <Button label="Tạo PO" variant="primary" size="sm" isLoading={busy === "po" + id} isDisabled={!chosen.length} onClick={() => void create("po", id, g.rows)} /> : null}
                <Button label="Tạo phiếu nhập nháp" variant="secondary" size="sm" isLoading={busy === "receipt" + id} isDisabled={!can("inventory.write") || !chosen.length} onClick={() => void create("receipt", id, g.rows)} /></HStack>
            </VStack></Card>
          );
        })}
        <Note>Đề xuất hệ thống = tốc độ bán × (thời gian giao + số ngày dự trữ) − tồn khả dụng − hàng đã đặt chưa về, làm tròn lên theo đơn vị đặt. Hàng sắp hết hạn trước khi hàng mới về không tính vào tồn.</Note>
      </VStack>
      {cfgOpen ? <ConfigDialog cfg={cfg} onClose={() => setCfgOpen(false)} onApply={(c) => { setCfg(c); setSel(new Set()); setQty({}); setCfgOpen(false); }} /> : null}
      {psOpen ? <ProductSuppliers onClose={() => setPsOpen(false)} onSaved={() => { setPsOpen(false); setRev((x) => x + 1); }} /> : null}
    </PageShell>
  );
}

function ConfigDialog({ cfg, onClose, onApply }: { cfg: Cfg; onClose: () => void; onApply: (c: Cfg) => void }) {
  const [c, setC] = useState(cfg);
  const [sups, setSups] = useState<Row[]>([]);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={520} purpose="form">
      <DialogHeader title="Thiết lập đề xuất" subtitle="Chọn nhà cung cấp, điều kiện tồn và cách tính số lượng" onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        <Pick label="Nhà cung cấp" hasSearch value={c.supplierId} onChange={(v) => setC({ ...c, supplierId: v })} placeholder="Tất cả nhà cung cấp" options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />
        <RadioList label="Điều kiện tồn" value={c.stockCond} onChange={(v) => setC({ ...c, stockCond: v })}>
          <RadioListItem value="all" label="Tất cả mặt hàng của NCC" />
          <RadioListItem value="low" label="Sắp hết trước khi hàng về" description="Số ngày còn đủ nhỏ hơn thời gian giao" />
          <RadioListItem value="shortage" label="Có đơn sỉ / online đang thiếu" />
        </RadioList>
        <RadioList label="Cách tính số lượng" value={c.method} onChange={(v) => setC({ ...c, method: v })}>
          <RadioListItem value="system" label="Theo hệ thống" description="Bán × (giao + dự trữ) − tồn khả dụng − hàng chờ về (Cài đặt → reorder)" />
          <RadioListItem value="days" label="Đủ N ngày bán" description="Số lượng để tồn đủ bán N ngày" />
        </RadioList>
        {c.method === "days" ? <NumberInput label="Số ngày bán cần đủ" isIntegerOnly min={1} max={60} value={c.days} onChange={(v) => setC({ ...c, days: v })} /> : null}
        <CheckboxInput label="Chỉ hiện hàng cần đặt (số lượng đề xuất > 0)" value={c.needOnly} onChange={(v) => setC({ ...c, needOnly: v })} />
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label="Áp dụng" variant="primary" onClick={() => onApply(c)} /></HStack>
      </VStack>
    </Dialog>
  );
}
type Row = Record<string, any>;

type PS = { supplierId: string; leadTimeDays: number; orderUnit: string; minOrder: number; preferred: boolean };
function ProductSuppliers({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const can = useCan();
  const [catalog, setCatalog] = useState<Prod[]>([]);
  const [sups, setSups] = useState<Row[]>([]);
  const [pid, setPid] = useState("");
  const [rows, setRows] = useState<PS[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadCatalog().then((c) => setCatalog(c.products)).catch(() => {}); get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  useEffect(() => {
    setRows(null);
    if (!pid) return;
    get("/product-suppliers", { productId: pid }).then((r) => setRows(items<Row>(r).map((x) => ({ supplierId: String(x.supplierId), leadTimeDays: x.leadTimeDays, orderUnit: x.orderUnit ?? "", minOrder: x.minOrderMilli / 1000, preferred: !!x.preferred })))).catch(() => setRows([]));
  }, [pid]);
  const set = (i: number, patch: Partial<PS>) => setRows((x) => x!.map((r, j) => (j === i ? { ...r, ...patch } : patch.preferred ? { ...r, preferred: false } : r)));
  const p = catalog.find((x) => String(x.id) === pid);
  const save = async () => {
    setBusy(true);
    try { await put(`/product-suppliers?productId=${pid}`, { items: rows!.map((r) => ({ supplierId: Number(r.supplierId), leadTimeDays: r.leadTimeDays, orderUnit: r.orderUnit || null, minOrderMilli: Math.round(r.minOrder * 1000), preferred: r.preferred })) }); toast("Đã lưu nhà cung cấp theo sản phẩm", "ok"); onSaved(); } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={640} purpose="form">
      <DialogHeader title="Nhà cung cấp theo sản phẩm" onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4}>
        <Pick label="Sản phẩm" hasSearch value={pid} onChange={setPid} placeholder="Chọn sản phẩm" options={catalog.map((x) => ({ value: String(x.id), label: x.name }))} />
        {rows ? (
          <VStack gap={3}>
            {rows.map((r, i) => (
              <Card key={i} padding={3} variant="muted"><VStack gap={2}>
                <Pick label="Nhà cung cấp" value={r.supplierId} onChange={(v) => set(i, { supplierId: v })} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />
                <HStack gap={2} wrap="wrap">
                  <NumberInput label="Ngày giao" size="sm" isIntegerOnly min={0} max={60} value={r.leadTimeDays} onChange={(v) => set(i, { leadTimeDays: v })} />
                  <Pick label="Đơn vị đặt" size="sm" value={r.orderUnit} onChange={(v) => set(i, { orderUnit: v })} placeholder={p?.baseUnit ?? "kg"} options={[p?.baseUnit ?? "kg", ...(p?.units ?? []).map((u) => u.unit).filter((u) => u !== p?.baseUnit)].map((u) => ({ value: u, label: u }))} />
                  <NumberInput label="Đặt tối thiểu" size="sm" min={0} value={r.minOrder} onChange={(v) => set(i, { minOrder: v })} />
                </HStack>
                <HStack gap={2} vAlign="center"><StackItem size="fill"><CheckboxInput label="NCC ưu tiên" value={r.preferred} onChange={(v) => set(i, { preferred: v })} /></StackItem><Button label="Bỏ" icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setRows((x) => x!.filter((_, j) => j !== i))} /></HStack>
              </VStack></Card>))}
            {can("products.write") ? <Button label="Thêm nhà cung cấp" icon={<Icon icon={Plus} />} variant="secondary" onClick={() => setRows([...rows, { supplierId: String(sups.find((s) => !rows.some((r) => r.supplierId === String(s.id)))?.id ?? sups[0]?.id ?? ""), leadTimeDays: 1, orderUnit: "", minOrder: 0, preferred: rows.length === 0 }])} /> : <Note>Cần quyền sửa hàng hoá để đổi nhà cung cấp.</Note>}
          </VStack>
        ) : pid ? <Note>Đang tải…</Note> : null}
        <HStack gap={2} justify="end"><Button label="Đóng" variant="secondary" onClick={onClose} />{can("products.write") ? <Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!rows} onClick={() => void save()} /> : null}</HStack>
      </VStack>
    </Dialog>
  );
}
