// M5 Gợi ý đặt hàng: nhóm theo NCC, tick dòng, sửa số lượng, tạo PO / phiếu nhập nháp; popup "Thiết lập đề xuất"; cột Đang chờ về + SO đang thiếu; NCC theo sản phẩm.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { HStack, VStack, StackItem, Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Settings2, Search, Plus, Trash2 } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { loadCatalog, type Prod } from "./catalog";
import { FormDialog, LoadingBody, Note, Pick, useCompact, vnd } from "./kit";
import { SkeletonRows } from "../../components/skeleton";

type Sug = {
  productId: number; name: string; baseUnit: string; onHandMilli: number; reservedMilli: number; expiringMilli: number; incomingMilli: number; shortageMilli: number;
  avgDailySalesMilli: number; daysCover: number | null; leadTimeDays: number; orderUnit: string; orderQty: number; suggestedMilli: number; supplierId: number; supplierName: string; lastCost: number | null;
};
type Cfg = { supplierId: string; needOnly: boolean; stockCond: string; method: string; days: number };
const q3 = (m: number) => (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 3 });

export default function GoiYDatHang() {
  const can = useCan();
  const compact = useCompact();
  const seeCost = can("prices.view_cost");
  const [cfg, setCfg] = useState<Cfg>({ supplierId: "", needOnly: true, stockCond: "all", method: "system", days: 5 });
  const [cfgOpen, setCfgOpen] = useState(false);
  const [rows, setRows] = useState<Sug[] | null>(null);
  const [err, setErr] = useState(false);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<number, number>>({});
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState("");
  const [made, setMade] = useState<{ codes: string[]; total: number } | null>(null);
  const [psOpen, setPsOpen] = useState(false);
  const [rev, setRev] = useState(0);
  const [sups, setSups] = useState<Row[]>([]);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  useEffect(() => {
    setRows(null); setErr(false);
    get("/purchasing/suggestions", { supplierId: cfg.supplierId, onlyNeeded: cfg.method === "system" && cfg.needOnly ? 1 : "" }).then((r) => setRows(items<Sug>(r))).catch(() => setErr(true));
  }, [cfg.supplierId, cfg.needOnly, cfg.method, rev]);
  const apply = (c: Cfg) => { setCfg(c); setSel(new Set()); setQty({}); };

  // Cách tính số lượng: theo hệ thống (bán × (giao + dự trữ) − khả dụng − hàng chờ về) hoặc "đủ N ngày bán"
  const suggestedOf = (r: Sug) => {
    if (cfg.method === "days") {
      const avail = r.onHandMilli - r.reservedMilli + r.incomingMilli;
      return Math.max(0, Math.ceil(r.avgDailySalesMilli * cfg.days - avail));
    }
    return r.suggestedMilli;
  };
  const f = (r: Sug) => (r.orderQty > 0 && r.suggestedMilli > 0 ? r.suggestedMilli / r.orderQty : 1000);
  const proposedOf = (r: Sug) => Math.round((suggestedOf(r) / f(r)) * 1000) / 1000; // số đề xuất, theo đơn vị đặt
  const orderQtyOf = (r: Sug) => qty[r.productId] ?? proposedOf(r);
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
  const isLow = (r: Sug) => r.daysCover != null && r.daysCover < r.leadTimeDays;
  // Dòng đã chọn và có số lượng > 0, gom theo NCC: mỗi NCC một đơn
  const picked = groups.map(([id, g]) => [id, g.rows.filter((r) => sel.has(r.productId) && orderQtyOf(r) > 0)] as const).filter(([, l]) => l.length);
  const pickedCount = picked.reduce((a, [, l]) => a + l.length, 0);
  const estimate = picked.reduce((a, [, l]) => a + l.reduce((b, r) => b + (r.lastCost ? Math.round((orderQtyOf(r) * f(r) * r.lastCost) / 1000) : 0), 0), 0);
  const pickNeeded = () => setSel((s) => { const n = new Set(s); shown.forEach((r) => { if (suggestedOf(r) > 0) n.add(r.productId); }); return n; });

  const create = async (kind: "po" | "receipt") => {
    if (!picked.length) return toast("Chọn ít nhất một dòng có số lượng > 0", "error");
    setBusy(kind);
    const done: { id: number; code: string; total: number }[] = [];
    try {
      for (const [supplierId, lines] of picked) {
        if (kind === "po") {
          const r = await post("/purchase-orders", { supplierId, lines: lines.map((l) => ({ productId: l.productId, qty: orderQtyOf(l), unit: l.orderUnit, ...(l.lastCost ? { unitCost: l.lastCost } : {}) })) }, { silent: true });
          done.push({ id: r.id, code: r.code, total: 0 });
        } else {
          const r = await post("/purchasing/suggestions/to-receipt", { supplierId, lines: lines.map((l) => ({ productId: l.productId, qtyMilli: Math.round(orderQtyOf(l) * f(l)) })) }, { silent: true });
          done.push({ id: r.id, code: r.code, total: r.totalAmount });
          setSel((s) => { const n = new Set(s); lines.forEach((l) => n.delete(l.productId)); return n; });
        }
      }
    } catch (e) { if (e instanceof ApiError) toast(e.code === "missing_cost" ? "Có mặt hàng chưa có giá nhập — nhập thủ công ở màn Nhập hàng." : e.message, "error"); }
    finally { setBusy(""); }
    if (!done.length) return;
    if (kind === "po") {
      toast(done.length === 1 ? `Đã tạo ${done[0].code} (nháp)` : `Đã tạo ${done.length} đơn đặt NCC (nháp)`, "ok");
      navigate(done.length === 1 ? `/purchase-orders?open=${done[0].id}` : "/purchase-orders");
    } else {
      setMade({ codes: done.map((d) => d.code), total: done.reduce((a, d) => a + d.total, 0) });
      toast(`Đã tạo phiếu nhập nháp ${done.map((d) => d.code).join(", ")}`, "ok");
    }
  };

  const filters = (
    <VStack gap={5}>
      <Pick label="Nhà cung cấp" hasSearch value={cfg.supplierId} onChange={(v) => apply({ ...cfg, supplierId: v })} placeholder={`Tất cả (${sups.length})`} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} />
      <RadioList label="Cách tính số lượng" value={cfg.method} onChange={(v) => apply({ ...cfg, method: v })}>
        <RadioListItem value="system" label="Theo hệ thống" description="Bán × (giao + dự trữ) − tồn − hàng chờ về" />
        <RadioListItem value="days" label="Đủ N ngày bán" />
      </RadioList>
      {cfg.method === "days" ? <NumberInput label="Đủ bán trong (ngày)" isIntegerOnly min={1} max={60} value={cfg.days} onChange={(v) => apply({ ...cfg, days: v })} /> : null}
      <RadioList label="Điều kiện tồn" value={cfg.stockCond} onChange={(v) => apply({ ...cfg, stockCond: v })}>
        <RadioListItem value="all" label="Tất cả mặt hàng" />
        <RadioListItem value="low" label="Sắp hết trước khi hàng về" />
        <RadioListItem value="shortage" label="Đơn sỉ / online đang thiếu" />
      </RadioList>
      <CheckboxInput label="Chỉ hiện hàng cần đặt" value={cfg.needOnly} onChange={(v) => apply({ ...cfg, needOnly: v })} />
    </VStack>
  );

  const summary = `${shown.length} mặt hàng · ${groups.length} nhà cung cấp · ${low} sắp hết trước khi hàng về`;
  const header = (
    <LayoutHeader hasDivider label="Công cụ gợi ý">
      <VStack gap={3} padding={compact ? 3 : 4}>
        {compact ? (
          <VStack gap={2}>
            <TextInput label="Tìm sản phẩm" isLabelHidden startIcon={<Icon icon={Search} />} placeholder="Tìm tên sản phẩm" value={q} onChange={setQ} hasClear />
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Button label="Thiết lập đề xuất" size="sm" icon={<Icon icon={Settings2} />} variant="secondary" onClick={() => setCfgOpen(true)} />
              <Button label="NCC theo sản phẩm" size="sm" variant="secondary" onClick={() => setPsOpen(true)} />
              <Button label="Chọn hàng cần đặt" size="sm" variant="ghost" isDisabled={!needCount} onClick={pickNeeded} />
            </HStack>
          </VStack>
        ) : (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <StackItem size="fill"><TextInput label="Tìm sản phẩm" isLabelHidden startIcon={<Icon icon={Search} />} placeholder="Tìm tên sản phẩm" value={q} onChange={setQ} hasClear /></StackItem>
            <Button label="Chọn hàng cần đặt" variant="ghost" isDisabled={!needCount} onClick={pickNeeded} />
            <Button label="NCC theo sản phẩm" variant="secondary" onClick={() => setPsOpen(true)} />
          </HStack>
        )}
        {rows && !err ? <Note>{summary}</Note> : null}
        {made ? <Banner status="success" title={`Đã tạo phiếu nhập nháp ${made.codes.join(", ")} (${vnd(made.total)})`} endContent={<Button label="Mở Nhập hàng" size="sm" variant="secondary" onClick={() => navigate("/nhap-hang")} />} /> : null}
      </VStack>
    </LayoutHeader>
  );

  let body: ReactNode;
  if (err) body = <VStack padding={4}><Banner status="error" title="Không tải được gợi ý" endContent={<Button label="Thử lại" size="sm" variant="secondary" onClick={() => setRev((x) => x + 1)} />} /></VStack>;
  else if (!rows) body = <LoadingBody />;
  else if (groups.length === 0) body = <EmptyState title="Không có mặt hàng cần đặt" description="Hàng đủ tồn theo tốc độ bán gần đây, hoặc chưa gắn nhà cung cấp cho sản phẩm." actions={<Button label="NCC theo sản phẩm" variant="secondary" onClick={() => setPsOpen(true)} />} />;
  else if (compact) {
    body = (
      <VStack gap={3}>{groups.map(([id, g]) => (
        <VStack key={id} gap={2}>
          <HStack gap={2} vAlign="center"><StackItem size="fill"><Text type="label" weight="semibold" color="secondary">{g.name}</Text></StackItem><Note>{g.rows.length} mặt hàng</Note></HStack>
          {g.rows.map((r) => (
            <Card key={r.productId} padding={3}><VStack gap={2}>
              <CheckboxInput label={r.name} value={sel.has(r.productId)} onChange={() => toggle(r.productId)} />
              <Note>Tồn {q3(r.onHandMilli)}{isLow(r) ? " (sắp hết)" : ""} · bán {q3(r.avgDailySalesMilli)}/ngày · chờ về {q3(r.incomingMilli)}{r.shortageMilli ? ` · SO thiếu ${q3(r.shortageMilli)}` : ""} · đề xuất {proposedOf(r).toLocaleString("vi-VN")} {r.orderUnit}</Note>
              <NumberInput label={`Số lượng đặt (${r.orderUnit})`} size="sm" min={0} step={0.5} value={orderQtyOf(r)} onChange={(v) => setQty((x) => ({ ...x, [r.productId]: v }))} />
            </VStack></Card>))}
        </VStack>))}
      </VStack>
    );
  } else {
    body = (
      <Card padding={0}>
        <Table<Sug> data={shown} idKey="productId" density="compact" dividers="rows" verticalAlign="middle" hasHover columns={[
          { key: "c", header: "", width: pixel(44), renderCell: (r) => <CheckboxInput label={`Chọn ${r.name}`} isLabelHidden value={sel.has(r.productId)} onChange={() => toggle(r.productId)} /> },
          { key: "n", header: "Hàng hoá", width: proportional(2, { minWidth: 170 }), renderCell: (r) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{r.name}</Text><Note>{r.daysCover != null ? `Còn đủ ${r.daysCover.toLocaleString("vi-VN")} ngày · ` : ""}về sau {r.leadTimeDays} ngày{r.incomingMilli ? ` · chờ về ${q3(r.incomingMilli)}` : ""}{r.shortageMilli ? ` · SO thiếu ${q3(r.shortageMilli)}` : ""}{r.expiringMilli > 0 ? ` · ${q3(r.expiringMilli)} sắp hết hạn` : ""}</Note></VStack> },
          { key: "ncc", header: "NCC", width: proportional(1, { minWidth: 90 }), renderCell: (r) => <Text maxLines={1}>{r.supplierName}</Text> },
          { key: "t", header: "Tồn", width: pixel(72), align: "end", renderCell: (r) => isLow(r) ? <Badge variant="error" label={q3(r.onHandMilli)} /> : <Text hasTabularNumbers>{q3(r.onHandMilli)}</Text> },
          { key: "b", header: "Bán/ngày", width: pixel(100), align: "end", renderCell: (r) => <Text hasTabularNumbers>{q3(r.avgDailySalesMilli)}</Text> },
          { key: "p", header: "Đề xuất", width: pixel(100), align: "end", renderCell: (r) => <Text hasTabularNumbers color="secondary">{proposedOf(r).toLocaleString("vi-VN")} {r.orderUnit}</Text> },
          { key: "q", header: "SL đặt", width: pixel(136), align: "end", renderCell: (r) => <NumberInput label={`Số lượng đặt ${r.name}`} isLabelHidden size="sm" min={0} step={0.5} units={r.orderUnit} value={orderQtyOf(r)} onChange={(v) => setQty((x) => ({ ...x, [r.productId]: v }))} /> },
          ...(seeCost ? [{ key: "g", header: "Giá nhập gần nhất", width: pixel(160), align: "end" as const, renderCell: (r: Sug) => <Text hasTabularNumbers color={r.lastCost ? undefined : "secondary"}>{r.lastCost ? vnd(r.lastCost) : "—"}</Text> }] : []),
        ]} />
      </Card>
    );
  }

  const footer = rows && groups.length ? (
    <LayoutFooter hasDivider padding={3}>
      <HStack gap={3} vAlign="center" wrap="wrap" width="100%">
        <StackItem size="fill"><Text>{pickedCount ? <><b>{pickedCount}</b> mặt hàng đã chọn → <b>{picked.length}</b> đơn (mỗi NCC một đơn)</> : "Tick các dòng cần đặt"}</Text></StackItem>
        {seeCost && estimate > 0 ? <HStack gap={2} vAlign="center"><Text color="secondary" size="sm">Tạm tính</Text><Text type="large" weight="bold" hasTabularNumbers>{vnd(estimate)}</Text></HStack> : null}
        <Button label="Tạo phiếu nhập nháp" variant="secondary" isLoading={busy === "receipt"} isDisabled={!can("inventory.write") || !pickedCount || !!busy} onClick={() => void create("receipt")} />
        {can("purchasing.write") ? <Button label="Tạo đơn đặt NCC" variant="primary" isLoading={busy === "po"} isDisabled={!pickedCount || !!busy} onClick={() => void create("po")} /> : null}
      </HStack>
    </LayoutFooter>
  ) : undefined;

  return (
    <>
      <Layout height="fill" padding={0}
        start={compact ? undefined : <LayoutPanel hasDivider width={240} label="Thiết lập đề xuất"><VStack gap={5} padding={1}><Heading level={3}>Thiết lập đề xuất</Heading>{filters}</VStack></LayoutPanel>}
        content={<Layout height="fill" padding={0} header={header}
          content={<LayoutContent padding={compact ? 3 : 4} label="Gợi ý đặt hàng"><VStack gap={3}>{body}<Note>Đề xuất hệ thống = tốc độ bán × (thời gian giao + số ngày dự trữ) − tồn khả dụng − hàng đã đặt chưa về, làm tròn lên theo đơn vị đặt. Hàng sắp hết hạn trước khi hàng mới về không tính vào tồn.</Note></VStack></LayoutContent>}
          footer={footer} />} />
      {cfgOpen ? <ConfigDialog cfg={cfg} onClose={() => setCfgOpen(false)} onApply={(c) => { apply(c); setCfgOpen(false); }} /> : null}
      {psOpen ? <ProductSuppliers onClose={() => setPsOpen(false)} onSaved={() => { setPsOpen(false); setRev((x) => x + 1); }} /> : null}
    </>
  );
}

function ConfigDialog({ cfg, onClose, onApply }: { cfg: Cfg; onClose: () => void; onApply: (c: Cfg) => void }) {
  const [c, setC] = useState(cfg);
  const [sups, setSups] = useState<Row[]>([]);
  useEffect(() => { get("/suppliers", { activeOnly: 1, limit: 200 }, { silent: true }).then((r) => setSups(items<Row>(r))).catch(() => {}); }, []);
  return (
    <FormDialog onClose={() => onClose()} width={520} title="Thiết lập đề xuất" subtitle="Chọn nhà cung cấp, điều kiện tồn và cách tính số lượng" actions={<><Button label="Đóng" variant="secondary" onClick={onClose} /><Button label="Áp dụng" variant="primary" onClick={() => onApply(c)} /></>}>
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
    </FormDialog>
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
    <FormDialog onClose={() => onClose()} width={640} title="Nhà cung cấp theo sản phẩm" actions={<><Button label="Đóng" variant="secondary" onClick={onClose} />{can("products.write") ? <Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!rows} onClick={() => void save()} /> : null}</>}>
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
        ) : pid ? <SkeletonRows rows={2} height={56} /> : null}
    </FormDialog>
  );
}
