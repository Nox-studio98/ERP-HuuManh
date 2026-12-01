// M5 nhóm hàng, M6 ngừng bán/xoá, gộp mã, đổi nhóm hàng loạt, M8 in tem, M10 xuất file, M11 phân tích, kế hoạch đặt NCC.
import { useEffect, useMemo, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { List, ListItem } from "@astryxdesign/core/List";
import { Printer, Download, Plus, Trash2 } from "lucide-react";
import { ApiError, del, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { downloadFile } from "../../download";
import { Barcode } from "../../components/Barcode";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { CHANNELS, fmtDate, todayVN, unitLabel } from "../../format";
import { Dot, Modal, Stat, StatRow, nf, pctBp, qty, vnd, type Group, type Product } from "./kit";
import { groupOptions } from "./ProductForm";

/** M5. Quản lý nhóm hàng 2 cấp: thêm, sửa tên/nhóm cha, xoá khi rỗng. */
export function GroupsDialog({ groups, onClose, onChanged }: { groups: Group[]; onClose: () => void; onChanged: () => void }) {
  const [sel, setSel] = useState<number | "new" | null>(null);
  const cur = typeof sel === "number" ? groups.find((g) => g.id === sel) : undefined;
  const [name, setName] = useState(""), [parent, setParent] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { setName(cur?.name ?? ""); setParent(cur?.parentId ? String(cur.parentId) : null); }, [sel]); // eslint-disable-line
  const roots = groups.filter((g) => !g.parentId);
  const rows = roots.flatMap((r) => [r, ...groups.filter((c) => c.parentId === r.id)]);
  const save = async () => {
    setBusy(true);
    try {
      if (sel === "new") await post("/product-groups", { name: name.trim(), parentId: parent ? Number(parent) : null }, { silent: true });
      else if (cur) await put(`/product-groups/${cur.id}`, { name: name.trim(), parentId: parent ? Number(parent) : null }, { silent: true });
      toast("Đã lưu nhóm hàng", "ok"); onChanged(); setSel(null);
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không lưu được", "error"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!cur) return;
    try { await del(`/product-groups/${cur.id}`, undefined, { silent: true }); toast("Đã xoá nhóm", "ok"); onChanged(); setSel(null); } catch (e) { toast(e instanceof ApiError ? e.message : "Không xoá được", "error"); }
  };
  return (
    <Modal onClose={onClose} width={760} title="Nhóm hàng" subtitle="Tối đa 2 cấp. Xoá nhóm chỉ khi nhóm không còn hàng và không còn nhóm con." footer={<Button label="Đóng" onClick={onClose} />}>
      <Grid columns={{ minWidth: 280 }} gap={4}>
        <VStack gap={2}>
          <Button label="Thêm nhóm" icon={<Icon icon={Plus} />} onClick={() => { setSel("new"); setName(""); setParent(null); }} />
          {rows.length ? (
            <List hasDividers>
              {rows.map((g) => (
                <ListItem key={g.id} itemKey={String(g.id)} isSelected={sel === g.id} onClick={() => setSel(g.id)} label={g.parentId ? `— ${g.name}` : g.name} description={`${g.productCount} hàng${g.childCount ? ` · ${g.childCount} nhóm con` : ""}`} />
              ))}
            </List>
          ) : <EmptyState isCompact title="Chưa có nhóm nào" description="Thêm nhóm đầu tiên để phân loại hàng." />}
        </VStack>
        <VStack gap={3}>
          {sel ? (<>
            <Heading level={4}>{sel === "new" ? "Nhóm mới" : "Sửa nhóm"}</Heading>
            <TextInput label="Tên nhóm" value={name} onChange={setName} />
            <Selector label="Nhóm cha" hasClear value={parent} onChange={setParent} placeholder="Không có (nhóm gốc)" options={roots.filter((r) => r.id !== cur?.id).map((r) => ({ value: String(r.id), label: r.name }))} isDisabled={!!cur && cur.childCount > 0} disabledMessage="Nhóm đang có nhóm con nên không thể làm nhóm con" />
            <HStack gap={2}>
              <Button variant="primary" label="Lưu" isLoading={busy} isDisabled={!name.trim()} onClick={save} />
              {cur ? <Button variant="destructive" label="Xoá nhóm" icon={<Icon icon={Trash2} />} isDisabled={cur.productCount > 0 || cur.childCount > 0} onClick={remove} /> : null}
            </HStack>
            {cur && (cur.productCount > 0 || cur.childCount > 0) ? <Text type="supporting">{`Còn ${cur.productCount} hàng và ${cur.childCount} nhóm con — chuyển đi hết mới xoá được.`}</Text> : null}
          </>) : <Text type="supporting">Chọn một nhóm để sửa hoặc xoá.</Text>}
        </VStack>
      </Grid>
    </Modal>
  );
}

/** M6. Ngừng bán / cho bán lại / xoá: nêu tồn, lô, đơn đang giữ, đang hiện website; xoá bị chặn nếu đã có chứng từ. */
export function StatusDialog({ p, mode, onClose, onDone, onSwitch }: { p: Product; mode: "toggle" | "delete"; onClose: () => void; onDone: () => void; onSwitch?: () => void }) {
  const [imp, setImp] = useState<any>(null);
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { get(`/products/${p.id}/impact`, undefined, { silent: true }).then(setImp).catch(() => setImp({ error: true })); }, [p.id]);
  const off = p.active !== false;
  const run = async () => {
    setBusy(true);
    try {
      if (mode === "delete") await del(`/products/${p.id}`, undefined, { silent: true });
      else await post(`/products/${p.id}/${off ? "deactivate" : "activate"}`, { reason: reason.trim() || undefined }, { silent: true });
      toast(mode === "delete" ? "Đã xoá hàng" : off ? "Đã ngừng bán" : "Đã cho bán lại", "ok"); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thực hiện được", "error"); } finally { setBusy(false); }
  };
  const blocked = mode === "delete" && imp && !imp.error && !imp.canDelete;
  const title = mode === "delete" ? `Xoá "${p.name}"` : off ? `Ngừng bán "${p.name}"` : `Cho bán lại "${p.name}"`;
  return (
    <Modal onClose={onClose} width={560} title={title}
      footer={<><Button label="Bỏ qua" onClick={onClose} />
        {blocked && off ? <Button variant="primary" label="Chuyển sang Ngừng bán" onClick={() => onSwitch?.()} /> : null}
        {!blocked ? <Button variant={mode === "delete" ? "destructive" : "primary"} label={mode === "delete" ? "Xoá hàng" : off ? "Ngừng bán" : "Cho bán lại"} isLoading={busy} isDisabled={!imp} onClick={run} /> : null}</>}>
      {!imp ? <Skeleton height={80} index={0} /> : (<>
        <StatRow>
          <Stat w={132} label="Tồn kho" value={qty(imp.onHandMilli, p.baseUnit)} tone={imp.onHandMilli > 0 ? "warning" : "neutral"} hint={`${imp.lotCount} lô`} />
          <Stat w={132} label="Đang giữ" value={qty(imp.reservedMilli, p.baseUnit)} hint={`${imp.openOrderCount} đơn mở`} />
          <Stat w={132} label="Trên website" value={imp.publishedOnline ? "Đang hiện" : "Không"} />
        </StatRow>
        {mode === "toggle" && off ? <>
          {imp.onHandMilli > 0 || imp.reservedMilli > 0 ? <Banner status="warning" title="Hàng còn tồn hoặc còn đơn giữ" description="Hàng đã giữ vẫn được giao. Ngừng bán sẽ ẩn khỏi POS, báo giá và website; lô, thẻ kho và báo cáo giữ nguyên." container="section" collapsible={false} /> : <Banner status="info" title="Ngừng bán không xoá dữ liệu" description="Ẩn khỏi POS, báo giá, đơn sỉ mới và website; lịch sử và báo cáo giữ nguyên. Cho bán lại bất cứ lúc nào." container="section" collapsible={false} />}
          <TextInput label="Lý do (không bắt buộc)" value={reason} onChange={setReason} placeholder="vd: hết mùa" />
        </> : null}
        {mode === "toggle" && !off ? <Text>Hàng sẽ hiện lại ở POS, báo giá và đơn sỉ. Website cần bật lại ở tab "Bán online".</Text> : null}
        {mode === "delete" && blocked ? <Banner status="error" title="Không xoá được" description={imp.deleteHint ?? "Hàng đã có chứng từ."} container="section" collapsible={false} /> : null}
        {mode === "delete" && imp.canDelete ? <Banner status="warning" title="Xoá hẳn khỏi danh mục" description="Hàng chưa có lô hay chứng từ nào nên xoá được; đơn vị quy đổi và giá của hàng cũng bị xoá. Không hoàn tác được." container="section" collapsible={false} /> : null}
        {(imp.openOrders ?? []).length ? <Text type="supporting">{`Đơn đang giữ: ${imp.openOrders.map((o: any) => o.code).join(", ")}`}</Text> : null}
      </>)}
    </Modal>
  );
}

/** Gộp mã trùng (EC-22). */
export function MergeDialog({ p, onClose, onDone }: { p: Product; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState(""), [res, setRes] = useState<Product[]>([]), [target, setTarget] = useState<Product | null>(null), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(() => get("/products", { q: q.trim(), limit: 8, active: 1 }, { silent: true }).then((r) => setRes(items<Product>(r).filter((x) => x.id !== p.id))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line
  return (
    <Modal onClose={onClose} width={560} title={`Gộp "${p.name}" vào mã khác`}
      footer={<><Button label="Bỏ qua" onClick={onClose} />{target ? <Button variant="destructive" label="Xác nhận gộp" isLoading={busy} isDisabled={reason.trim().length < 3} onClick={async () => {
        setBusy(true);
        try { await post(`/products/${p.id}/merge-into/${target.id}`, { reason: reason.trim() }, { silent: true }); toast("Đã gộp mã hàng", "ok"); onDone(); } catch (e) { toast(e instanceof ApiError ? e.message : "Không gộp được", "error"); } finally { setBusy(false); }
      }} /> : null}</>}>
      {!target ? (<>
        <TextInput label="Tìm mã đích" placeholder="Tên, SKU, mã vạch…" value={q} onChange={setQ} />
        <List hasDividers>{res.map((x) => <ListItem key={x.id} itemKey={String(x.id)} label={x.name} description={`${x.sku} · ${unitLabel(x.baseUnit)}`} onClick={() => setTarget(x)} />)}</List>
      </>) : (<>
        <Banner status="error" title="Không thể hoàn tác" description={`${p.name} (${p.sku}) sẽ ngừng bán và gộp vào ${target.name} (${target.sku}). Lô tồn, giá, liên kết online và đơn đang mở chuyển sang mã đích; lịch sử bán và thẻ kho giữ nguyên.`} container="section" collapsible={false} />
        <TextInput label="Lý do gộp (bắt buộc)" value={reason} onChange={setReason} placeholder="vd: nhập trùng mã" />
        <Button variant="ghost" label="Chọn mã khác" onClick={() => setTarget(null)} />
      </>)}
    </Modal>
  );
}

/** Đổi nhóm hàng loạt. */
export function BulkGroupDialog({ ids, groups, onClose, onDone }: { ids: number[]; groups: Group[]; onClose: () => void; onDone: () => void }) {
  const [g, setG] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose} width={480} title={`Đổi nhóm cho ${ids.length} hàng`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Đổi nhóm" isLoading={busy} onClick={async () => {
        setBusy(true);
        try { await post("/products/bulk", { action: "set_group", ids, groupId: g ? Number(g) : null }, { silent: true }); toast("Đã đổi nhóm", "ok"); onDone(); } catch (e) { toast(e instanceof ApiError ? e.message : "Không đổi được", "error"); } finally { setBusy(false); }
      }} /></>}>
      <Selector label="Nhóm hàng mới" hasClear hasSearch value={g} onChange={setG} placeholder="Bỏ nhóm (chưa phân nhóm)" options={groupOptions(groups)} />
    </Modal>
  );
}

/** M8. In tem: tem sản phẩm, tem cân (EAN-13 mang khối lượng), tem lô. Không bao giờ in giá vốn. */
export function LabelDialog({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const [kind, setKind] = useState<"product" | "weight">("product");
  const [copies, setCopies] = useState<Record<number, number>>(() => Object.fromEntries(products.map((p) => [p.id, 1])));
  const [weight, setWeight] = useState<number | undefined>(1);
  const [res, setRes] = useState<any>(null), [busy, setBusy] = useState(false);
  const weighable = products.every((p) => p.sellByWeight);
  const lines = useMemo(() => products.map((p) => ({ productId: p.id, kind, copies: copies[p.id] ?? 1, ...(kind === "weight" ? { weightMilli: Math.round((weight ?? 0) * 1000) } : {}) })), [products, kind, copies, weight]);
  useEffect(() => {
    if (kind === "weight" && !(weight && weight > 0)) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(() => post("/labels/render", { items: lines }, { silent: true }).then(setRes).catch((e) => { setRes({ error: e instanceof ApiError ? e.message : "Không dựng được tem" }); }).finally(() => setBusy(false)), 200);
    return () => clearTimeout(t);
  }, [lines]); // eslint-disable-line
  const labels: any[] = res?.labels ?? [];
  return (
    <Modal onClose={onClose} width={860} title="In tem mã vạch" subtitle={`${products.length} mặt hàng${res ? ` · ${res.total} tem` : ""}`}
      footer={<><Button label="Đóng" onClick={onClose} /><Button variant="primary" label={`In ${res?.total ?? 0} tem`} icon={<Icon icon={Printer} />} isDisabled={!res?.total} onClick={() => window.print()} /></>}>
      <Grid columns={{ minWidth: 300 }} gap={4}>
        <VStack gap={3}>
          <SegmentedControl label="Loại tem" value={kind} onChange={(v: string) => setKind(v as "product" | "weight")}>
            <SegmentedControlItem value="product" label="Tem sản phẩm" />
            <SegmentedControlItem value="weight" label="Tem cân" isDisabled={!weighable} />
          </SegmentedControl>
          {kind === "weight" ? <NumberInput label="Khối lượng mỗi tem (kg)" value={weight} onChange={setWeight} /> : null}
          <Table<Product> data={products} idKey="id" density="compact" columns={[
            { key: "name", header: "Hàng", width: proportional(3, { minWidth: 140 }) },
            { key: "copies", header: "Số tem", width: pixel(110), renderCell: (p) => <NumberInput label={`Số tem ${p.name}`} isLabelHidden size="sm" value={copies[p.id] ?? 1} onChange={(v: number | undefined) => setCopies((c) => ({ ...c, [p.id]: Math.max(1, Math.min(500, Math.round(v ?? 1))) }))} /> },
          ]} />
          {kind === "weight" ? <Text type="supporting">Mã tem cân mang mã hàng và khối lượng; POS luôn tính tiền theo giá hiện hành.</Text> : null}
        </VStack>
        <VStack gap={2}>
          <Heading level={4}>Xem trước</Heading>
          {res?.error ? <Banner status="error" title="Không dựng được tem" description={res.error} container="section" collapsible={false} /> : null}
          {(res?.warnings ?? []).map((w: any, i: number) => <Banner key={i} status="warning" title={w.message} container="section" collapsible={false} />)}
          {busy && !res ? <Skeleton height={140} index={0} /> : null}
          <div className="print-area">
            {labels.slice(0, 6).map((l, i) => (
              <div className="label-card" key={i} style={{ marginBottom: 8 }}>
                <div style={{ fontWeight: 700 }}>{l.name}</div>
                <div className="price">{l.kind === "weight" ? `${nf(l.weightMilli / 1000)} kg · ${vnd(l.amount)}` : l.unitPrice ? `${vnd(l.unitPrice)}/${unitLabel(l.unit)}` : "Chưa có giá"}</div>
                <Barcode value={l.barcode} />
                <div className="code">{l.barcode}</div>
                {l.origin ? <div className="small">Xuất xứ: {l.origin}</div> : null}
              </div>
            ))}
          </div>
          {labels.length > 6 ? <Text type="supporting">{`…và ${labels.length - 6} mặt hàng khác (xem trước 6 tem đầu).`}</Text> : null}
        </VStack>
      </Grid>
    </Modal>
  );
}

const EXPORT_COLS = [
  ["sku", "Mã hàng"], ["name", "Tên hàng"], ["group", "Nhóm hàng"], ["kind", "Loại hàng"], ["baseUnit", "Đơn vị"], ["barcode", "Mã vạch"], ["origin", "Xuất xứ"], ["onHand", "Tồn khả dụng"],
  ["minStock", "Tồn tối thiểu"], ["price", "Giá bán"], ["avgCost", "Giá vốn"], ["active", "Đang bán"], ["byWeight", "Bán theo cân"], ["shelfLife", "Hạn dùng (ngày)"], ["vat", "Thuế GTGT"], ["description", "Mô tả"], ["location", "Vị trí mặc định"],
] as const;

/** M10. Xuất file: phạm vi (đang chọn / đang lọc / tất cả), cột, định dạng. Giá vốn chỉ khi có quyền. */
export function ExportDialog({ selected, filter, onClose }: { selected: number[]; filter: Record<string, string>; onClose: () => void }) {
  const can = useCan();
  const [scope, setScope] = useState(selected.length ? "selected" : "filtered");
  const [cols, setCols] = useState<string[]>(["sku", "name", "group", "baseUnit", "barcode", "onHand", "price", "active"]);
  const [format, setFormat] = useState("xlsx"), [busy, setBusy] = useState(false);
  const costOk = can("prices.view_cost");
  return (
    <Modal onClose={onClose} width={620} title="Xuất file hàng hoá"
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Xuất file" icon={<Icon icon={Download} />} isLoading={busy} isDisabled={!cols.length} onClick={async () => {
        setBusy(true);
        const ok = await downloadFile("/products/export", { ...(scope === "all" ? {} : filter), scope, format, columns: cols.join(","), ids: scope === "selected" ? selected.join(",") : undefined }, `hang-hoa.${format}`);
        setBusy(false);
        if (ok) onClose();
      }} /></>}>
      <RadioList label="Phạm vi" value={scope} onChange={setScope} size="sm">
        <RadioListItem value="selected" label={`Đang chọn (${selected.length})`} isDisabled={!selected.length} />
        <RadioListItem value="filtered" label="Đang lọc" description="Theo bộ lọc hiện tại, không giới hạn số dòng đã tải" />
        <RadioListItem value="all" label="Tất cả hàng hoá" />
      </RadioList>
      <CheckboxList label="Cột xuất" value={cols} onChange={setCols} density="compact">
        {EXPORT_COLS.filter(([k]) => costOk || k !== "avgCost").map(([k, l]) => <CheckboxListItem key={k} value={k} label={l} />)}
      </CheckboxList>
      {!costOk ? <Text type="supporting">Cột Giá vốn bị khoá: bạn chưa có quyền xem giá vốn.</Text> : null}
      <SegmentedControl label="Định dạng" value={format} onChange={setFormat}><SegmentedControlItem value="xlsx" label="Excel (.xlsx)" /><SegmentedControlItem value="csv" label="CSV" /></SegmentedControl>
    </Modal>
  );
}

/** M11. Phân tích một hàng: doanh thu, số lượng, hao hụt, theo ngày/kênh, khách sỉ; giá vốn và lãi chỉ khi có quyền. */
export function AnalysisDialog({ p, onClose }: { p: Product; onClose: () => void }) {
  const [days, setDays] = useState("30");
  const [d, setD] = useState<any>(null), [err, setErr] = useState(false);
  useEffect(() => {
    setD(null); setErr(false);
    get(`/products/${p.id}/analysis`, { from: todayVN(-(Number(days) - 1)), to: todayVN() }, { silent: true }).then(setD).catch(() => setErr(true));
  }, [p.id, days]);
  const max = Math.max(1, ...((d?.daily ?? []) as any[]).map((x) => x.qtyMilli));
  return (
    <Modal onClose={onClose} width={760} title={`Phân tích · ${p.name}`} footer={<Button label="Đóng" onClick={onClose} />}>
      <SegmentedControl label="Khoảng thời gian" value={days} onChange={setDays}><SegmentedControlItem value="7" label="7 ngày" /><SegmentedControlItem value="30" label="30 ngày" /><SegmentedControlItem value="90" label="90 ngày" /></SegmentedControl>
      {err ? <Banner status="error" title="Không tải được số liệu" container="section" collapsible={false} /> : !d ? <Skeleton height={160} index={0} /> : d.orders === 0 && !d.waste.qtyMilli ? <EmptyState isCompact title="Chưa có giao dịch trong kỳ" description="Chọn khoảng thời gian dài hơn." /> : (<>
        <StatRow>
          <Stat w={132} label="Doanh thu" value={vnd(d.revenue)} />
          <Stat w={132} label="Số lượng bán" value={qty(d.qtyMilli, p.baseUnit)} hint={`${d.orders} đơn`} />
          {d.cost != null ? <Stat w={132} label="Giá vốn" value={vnd(d.cost)} /> : null}
          {d.grossProfit != null ? <Stat w={132} label="Lãi gộp" value={vnd(d.grossProfit)} tone={d.grossProfit < 0 ? "error" : "success"} /> : null}
          <Stat w={132} label="Hao hụt" value={qty(d.waste.qtyMilli, p.baseUnit)} tone={d.waste.qtyMilli ? "warning" : "neutral"} hint={d.waste.value != null ? vnd(d.waste.value) : undefined} />
        </StatRow>
        <VStack gap={1}>
          <Heading level={4}>Số lượng bán theo ngày</Heading>
          {(d.daily as any[]).map((x) => (
            <HStack key={x.day} gap={2} vAlign="center"><Text size="sm" type="supporting">{fmtDate(x.day)}</Text><div style={{ height: 10, borderRadius: 4, background: "var(--hm-accent, #2e7d32)", width: `${Math.max(2, (x.qtyMilli / max) * 60)}%` }} /><Text size="sm">{nf(x.qtyMilli / 1000)}</Text></HStack>
          ))}
        </VStack>
        <Grid columns={{ minWidth: 300 }} gap={4}>
          <VStack gap={1}><Heading level={4}>Theo kênh</Heading>
            <Table<any> data={d.channels} idKey="channel" density="compact" columns={[{ key: "channel", header: "Kênh", width: proportional(1), renderCell: (r) => CHANNELS[r.channel] ?? r.channel }, { key: "qtyMilli", header: "SL", align: "end", width: pixel(90), renderCell: (r) => nf(r.qtyMilli / 1000) }, { key: "revenue", header: "Doanh thu", align: "end", width: pixel(120), renderCell: (r) => vnd(r.revenue) }]} /></VStack>
          <VStack gap={1}><Heading level={4}>Khách sỉ mua nhiều</Heading>
            {d.topCustomers.length ? <Table<any> data={d.topCustomers} idKey="id" density="compact" columns={[{ key: "name", header: "Khách", width: proportional(2, { minWidth: 120 }) }, { key: "qtyMilli", header: "SL", align: "end", width: pixel(80), renderCell: (r) => nf(r.qtyMilli / 1000) }, { key: "revenue", header: "Doanh thu", align: "end", width: pixel(120), renderCell: (r) => vnd(r.revenue) }]} /> : <Text type="supporting">Không có đơn sỉ trong kỳ.</Text>}</VStack>
        </Grid>
        {d.costByLot ? <VStack gap={1}><Heading level={4}>Giá vốn theo lô nhập trong kỳ</Heading>
          {d.costByLot.length ? <Table<any> data={d.costByLot} idKey="id" density="compact" columns={[{ key: "lotCode", header: "Lô", width: pixel(130) }, { key: "supplierName", header: "NCC", width: proportional(2, { minWidth: 120 }), renderCell: (r) => r.supplierName ?? "—" }, { key: "unitCost", header: "Giá vốn", align: "end", width: pixel(110), renderCell: (r) => vnd(r.unitCost) }]} /> : <Text type="supporting">Không nhập lô nào trong kỳ.</Text>}</VStack> : null}
      </>)}
    </Modal>
  );
}

/** N9. Kế hoạch đặt NCC từ hàng đã chọn: gom theo NCC ưu tiên; tạo đơn ở màn Đơn đặt NCC. */
export function PoPlanDialog({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { post("/products/po-plan", { productIds: ids }, { silent: true }).then(setD).catch((e) => setD({ error: e instanceof ApiError ? e.message : "Không lập được kế hoạch" })); }, []); // eslint-disable-line
  return (
    <Modal onClose={onClose} width={720} title="Kế hoạch đặt NCC" subtitle="Gợi ý theo tốc độ bán và thời gian giao của NCC ưu tiên"
      footer={<><Button label="Đóng" onClick={onClose} /><Button variant="primary" label="Mở Đơn đặt NCC" onClick={() => navigate("/purchase-orders")} /></>}>
      {!d ? <Skeleton height={120} index={0} /> : d.error ? <Banner status="error" title={d.error} container="section" collapsible={false} /> : (<>
        {(d.suppliers as any[]).map((s) => (
          <Card key={String(s.supplierId)} padding={3}>
            <VStack gap={2}>
              <HStack gap={2} vAlign="center"><Heading level={4}>{s.supplierName ?? "Chưa có NCC"}</Heading>{s.supplierId == null ? <Dot variant="warning" label="Chưa liên kết NCC" /> : null}</HStack>
              <Table<any> data={s.lines} idKey="productId" density="compact" columns={[
                { key: "name", header: "Hàng", width: proportional(3, { minWidth: 150 }) },
                { key: "availableMilli", header: "Còn", align: "end", width: pixel(90), renderCell: (r) => qty(r.availableMilli, r.baseUnit) },
                { key: "daysCover", header: "Bán được", align: "end", width: pixel(90), renderCell: (r) => (r.daysCover == null ? "—" : `${nf(r.daysCover, 1)} ngày`) },
                { key: "suggestedMilli", header: "Gợi ý đặt", align: "end", width: pixel(110), renderCell: (r) => qty(r.suggestedMilli, r.baseUnit) },
              ]} />
            </VStack>
          </Card>
        ))}
        {d.skipped.length ? <Text type="supporting">{`${d.skipped.length} dịch vụ được bỏ qua (không có tồn kho).`}</Text> : null}
      </>)}
    </Modal>
  );
}
