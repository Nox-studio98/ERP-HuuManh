// Nhập dòng vào phiếu nhập từ Excel/CSV, bảng dán từ Excel hoặc ảnh hoá đơn NCC. Hai bước: chọn nguồn → duyệt (khớp hàng, sửa tại chỗ, bỏ dòng) → thêm vào phiếu NHÁP.
// Server chỉ phân tích (POST /purchase-receipts/import-lines/*), không ghi gì; mọi quy tắc phiếu nhập vẫn áp ở bước lưu / ghi sổ.
import { useEffect, useMemo, useRef, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { FileInput } from "@astryxdesign/core/FileInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Download, FileSpreadsheet, ClipboardPaste, Camera, Search, Trash2 } from "lucide-react";
import { ApiError, api, get, post } from "../../api";
import { downloadHref } from "../../format";
import { loadCatalog, type Prod } from "../d4/shared";
import { FormDialog, Note, Pick, useCompact, vnd } from "./kit";

type Row = Record<string, any>;
const SelectorAny = Selector as any;
const BASE = "/purchase-receipts/import-lines";

/** Dòng nhập đã duyệt, đưa sang phiếu nhập. */
export type ImportedLine = { productId: number; name: string; unit: string; qty: number; unitCost: number; discount: number; expiresAt: string | null };
export type ImportMeta = { supplierRef?: string | null; invoiceDate?: string | null };

type Src = "file" | "paste" | "image";
/** Một dòng trong màn duyệt: dữ liệu server + phần nhân viên đã sửa. */
type Ed = {
  id: number; line: number; raw: Row; status: string; via?: string; reason?: string; notes: string[];
  productId?: number; productName?: string; sku?: string; units: string[]; isService: boolean; candidates: Row[];
  unit: string | null; qty: number | null; unitCost: number | null; costSource: string | null; discount: number; expiresAt: string | null;
  include: boolean; searching: boolean;
};

const fromServer = (l: Row, i: number): Ed => ({
  id: i, line: l.line, raw: l.raw, status: l.status, via: l.via, reason: l.reason, notes: l.notes ?? [],
  productId: l.productId, productName: l.productName, sku: l.sku, units: l.units ?? [], isService: !!l.isService, candidates: l.candidates ?? [],
  unit: l.unit, qty: l.qty, unitCost: l.unitCost, costSource: l.costSource, discount: l.discount ?? 0, expiresAt: l.expiresAt,
  include: !!l.ready && l.status === "ok", searching: false,
});

/** Những gì còn thiếu để dòng thêm được vào phiếu (tính lại ở máy khi nhân viên sửa). */
export function problems(r: Ed): string[] {
  const p: string[] = [];
  if (!r.productId) p.push("Chưa chọn hàng");
  else if (r.isService) p.push("Hàng Dịch vụ không nhập kho — bỏ dòng này");
  if (r.qty == null || !(r.qty > 0)) p.push("Số lượng phải lớn hơn 0");
  if (!r.unit) p.push("Chọn đơn vị");
  if (r.unitCost == null) p.push("Chưa có đơn giá nhập");
  else if (r.qty != null && r.discount > Math.round(r.qty * r.unitCost)) p.push("Chiết khấu lớn hơn thành tiền");
  return p;
}
const lineTotal = (r: Ed) => (r.qty != null && r.unitCost != null ? Math.round(r.qty * r.unitCost) - r.discount : 0);

const STATUS: Record<string, [string, "success" | "warning" | "error" | "neutral" | "info"]> = {
  ok: ["Khớp", "success"], guess: ["Đoán — xem lại", "warning"], choose: ["Chọn hàng", "warning"], missing: ["Chưa khớp", "error"], error: ["Lỗi dòng", "error"],
};

/** Ảnh chụp điện thoại thường 3–8 MB: thu nhỏ về cạnh dài ≤ 1800 px, JPEG, ≤ ~2,6 MB trước khi gửi. */
async function toDataUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.7, 0.55, 0.4]) { const u = c.toDataURL("image/jpeg", q); if (u.length <= 3_300_000) return u; }
  throw new Error("Ảnh quá lớn — hãy chụp gần hơn, chỉ lấy vùng bảng hàng");
}

function HangCell({ r, catalog, onPickProduct, onToggleSearch, compact }: { r: Ed; catalog: Prod[]; onPickProduct: (id: number) => void; onToggleSearch: () => void; compact: boolean }) {
  const [q, setQ] = useState("");
  const sug = q.trim() ? catalog.filter((p) => (p.name + " " + p.sku).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : [];
  const cands = r.candidates.filter((c) => c.productId !== r.productId);
  const open = r.searching || !r.productId;
  return (
    <VStack gap={1}>
      {r.productId ? <Text weight="semibold" maxLines={compact ? 2 : 1}>{r.productName}</Text> : null}
      {r.productId ? <Text size="xsm" color="secondary">{r.sku}{r.via === "supplier" ? " · hàng NCC này hay giao" : ""}</Text> : null}
      {cands.length && !r.productId ? <Pick label="Hàng gần giống" isLabelHidden size="sm" placeholder="Chọn hàng gần giống…" value={null} onChange={(v) => v && onPickProduct(Number(v))}
        options={cands.map((c) => ({ value: String(c.productId), label: c.name, description: `${c.score}%${c.fromSupplier ? " · NCC này hay giao" : ""}` }))} /> : null}
      {cands.length && r.productId && r.searching ? <Pick label="Hàng gần giống" isLabelHidden size="sm" placeholder="Hàng gần giống…" value={null} onChange={(v) => v && onPickProduct(Number(v))}
        options={cands.map((c) => ({ value: String(c.productId), label: c.name, description: `${c.score}%${c.fromSupplier ? " · NCC này hay giao" : ""}` }))} /> : null}
      {open ? <TextInput label="Tìm hàng khác" isLabelHidden size="sm" startIcon={<Icon icon={Search} />} placeholder="Tìm hàng theo tên / mã" value={q} onChange={setQ} /> : null}
      {sug.map((p) => <Button key={p.id} variant="ghost" size="sm" label={`${p.name} · ${p.sku}`} onClick={() => { setQ(""); onPickProduct(p.id); }} />)}
      {r.productId && !r.searching ? <HStack><Button variant="ghost" size="sm" label="Đổi hàng" onClick={onToggleSearch} /></HStack> : null}
    </VStack>
  );
}

export default function NhapDongDialog({ supplierId, onAdd, onClose }: { supplierId: number | null; onAdd: (lines: ImportedLine[], meta: ImportMeta) => void; onClose: () => void }) {
  const compact = useCompact();
  const [src, setSrc] = useState<Src>("file");
  const [info, setInfo] = useState<Row | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<Ed[] | null>(null);
  const [result, setResult] = useState<Row | null>(null);
  const [filter, setFilter] = useState<"all" | "todo">("all");
  const [catalog, setCatalog] = useState<Prod[]>([]);
  const file = useRef<File | null>(null);

  useEffect(() => {
    get(`${BASE}/info`, undefined, { silent: true }).then(setInfo).catch(() => {});
    loadCatalog().then((c) => setCatalog(c.products)).catch(() => {});
  }, []);

  const run = async (p: Promise<Row>) => {
    setBusy(true); setErr(null);
    try {
      const r = await p;
      setResult(r); setRows((r.lines as Row[]).map(fromServer)); setFilter("all");
    } catch (e) { setErr(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Không đọc được dữ liệu"); }
    finally { setBusy(false); }
  };
  const sid = supplierId ?? undefined;
  const pickFile = (f: File | File[] | null) => {
    const one = Array.isArray(f) ? f[0] : f;
    if (!one) return;
    file.current = one;
    if (src === "file") {
      const fd = new FormData(); fd.append("file", one); if (sid) fd.append("supplierId", String(sid));
      void run(api(`${BASE}/file`, { method: "POST", body: fd, raw: true }).then((r) => r as Row));
    } else {
      void run(toDataUrl(one).then((image) => post(`${BASE}/image`, { image, ...(sid ? { supplierId: sid } : {}) })));
    }
  };

  const patch = (id: number, p: Partial<Ed>) => setRows((rs) => (rs ?? []).map((r) => (r.id === id ? { ...r, ...p } : r)));
  const changeProduct = async (r: Ed, productId: number) => {
    try {
      const res = await post(`${BASE}/resolve`, { productId, ...(sid ? { supplierId: sid } : {}), raw: r.raw });
      const e = fromServer(res.line, r.id);
      setRows((rs) => (rs ?? []).map((x) => (x.id === r.id ? { ...e, id: r.id, line: r.line, include: problems(e).length === 0 } : x)));
    } catch { /* toast đã hiện */ }
  };

  const shown = useMemo(() => (rows ?? []).filter((r) => filter === "all" || problems(r).length > 0 || r.status === "guess"), [rows, filter]);
  const sel = (rows ?? []).filter((r) => r.include);
  const selTotal = sel.reduce((s, r) => s + lineTotal(r), 0);
  const cnt = { ok: (rows ?? []).filter((r) => problems(r).length === 0 && r.status !== "guess").length, todo: (rows ?? []).filter((r) => problems(r).length > 0 || r.status === "guess").length };
  const add = () => {
    const out: ImportedLine[] = sel.filter((r) => problems(r).length === 0).map((r) => ({ productId: r.productId!, name: r.productName!, unit: r.unit!, qty: r.qty!, unitCost: r.unitCost!, discount: r.discount, expiresAt: r.expiresAt }));
    onAdd(out, { supplierRef: result?.invoice?.invoiceNo ?? null, invoiceDate: result?.invoice?.invoiceDate ?? null });
  };
  const back = () => { setRows(null); setResult(null); setErr(null); file.current = null; };

  // ------------------------------------------------------------ bước 1: chọn nguồn
  const sourceStep = (
    <VStack gap={3}>
      <SegmentedControl label="Nguồn dữ liệu" value={src} onChange={(v) => { setSrc(v as Src); setErr(null); }}>
        <SegmentedControlItem value="file" label={compact ? "Excel" : "Excel / CSV"} icon={<Icon icon={FileSpreadsheet} />} />
        <SegmentedControlItem value="paste" label={compact ? "Dán" : "Dán bảng"} icon={<Icon icon={ClipboardPaste} />} />
        <SegmentedControlItem value="image" label={compact ? "Ảnh" : "Ảnh hoá đơn"} icon={<Icon icon={Camera} />} />
      </SegmentedControl>
      {err ? <Banner status="error" title="Chưa đọc được" description={err} /> : null}
      {src === "file" ? (
        <VStack gap={3}>
          <Text type="supporting">Cột: Mã hàng / Tên hàng, Số lượng, Đơn vị, Đơn giá nhập, và (tuỳ chọn) Chiết khấu, HSD, Số lô. Tải mẫu, điền rồi chọn file.</Text>
          <HStack gap={2} wrap="wrap">
            <Button label="Tải mẫu Excel (.xlsx)" icon={<Icon icon={Download} />} href={downloadHref(`${BASE}/template.xlsx`)} data-testid="nd-template" />
            <Button variant="ghost" label="Tải mẫu CSV" href={downloadHref(`${BASE}/template.csv`)} />
          </HStack>
          <FileInput {...({ "data-testid": "nd-file" } as object)} label="Chọn file Excel hoặc CSV" mode="dropzone" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" value={null} isLoading={busy} onChange={pickFile} />
        </VStack>
      ) : src === "paste" ? (
        <VStack gap={3}>
          <Text type="supporting">Bôi đen vùng bảng trong Excel / Google Sheets (nên có dòng tiêu đề), sao chép rồi dán vào ô dưới. Không có tiêu đề thì hiểu theo thứ tự Tên hàng, Số lượng, Đơn vị, Đơn giá nhập, Chiết khấu, HSD.</Text>
          <TextArea label="Dán bảng từ Excel" value={text} onChange={setText} rows={compact ? 8 : 10} placeholder={"Tên hàng\tSố lượng\tĐơn vị\tĐơn giá nhập\nCà chua\t15\tkg\t22000"} data-testid="nd-paste" />
          <HStack><Button variant="primary" label="Phân tích bảng" isLoading={busy} isDisabled={!text.trim()} onClick={() => void run(post(`${BASE}/paste`, { text, ...(sid ? { supplierId: sid } : {}) }))} data-testid="nd-paste-go" /></HStack>
        </VStack>
      ) : (
        <VStack gap={3}>
          <Text type="supporting">Chụp rõ cả bảng hàng của hoá đơn / phiếu giao (đủ sáng, không cắt mất cột). AI đọc ra các dòng, bạn xem lại trước khi thêm vào phiếu — ảnh không được lưu.</Text>
          {info?.ai && !info.ai.configured ? <Banner status="warning" title="Chưa bật AI đọc ảnh trên máy chủ này" description="Dùng Excel/CSV hoặc dán bảng." /> : null}
          {info?.ai ? <Note>Hôm nay đã đọc {info.ai.usedToday}/{info.ai.dailyLimit} ảnh (hạn mức dùng chung với nhập đơn hàng loạt).</Note> : null}
          <FileInput {...({ "data-testid": "nd-image" } as object)} label="Chụp hoặc chọn ảnh hoá đơn" mode="dropzone" accept="image/*" value={null} isLoading={busy} isDisabled={!!info?.ai && !info.ai.configured} onChange={pickFile} />
          {busy ? <Note>AI đang đọc ảnh, thường mất 10–30 giây…</Note> : null}
        </VStack>
      )}
    </VStack>
  );

  // ------------------------------------------------------------ bước 2: duyệt
  const warnings: string[] = result?.warnings ?? [];
  const ignored: string[] = result?.ignoredColumns ?? [];
  const reviewTop = (
    <VStack gap={2}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge variant="success" label={`${cnt.ok} sẵn sàng`} />
        {cnt.todo ? <Badge variant="warning" label={`${cnt.todo} cần xem`} /> : null}
        <StackItem size="fill"><Text type="supporting" size="sm">{result?.filename ?? (result?.source === "image" ? "Ảnh hoá đơn" : "Bảng dán")}{result?.invoice?.invoiceNo ? ` · Số HĐ ${result.invoice.invoiceNo}` : ""}</Text></StackItem>
        <SegmentedControl label="Lọc dòng" size="sm" value={filter} onChange={(v) => setFilter(v as "all" | "todo")}>
          <SegmentedControlItem value="all" label={`Tất cả (${rows?.length ?? 0})`} />
          <SegmentedControlItem value="todo" label={`Cần xem (${cnt.todo})`} />
        </SegmentedControl>
      </HStack>
      {result?.headerless ? <Banner status="info" title="Bảng không có dòng tiêu đề" description="Đã hiểu theo thứ tự Tên hàng, Số lượng, Đơn vị, Đơn giá nhập, Chiết khấu, HSD." /> : null}
      {ignored.length ? <Note>Cột bị bỏ qua: {ignored.join(", ")}</Note> : null}
      {warnings.map((w, i) => <Banner key={i} status="warning" title={w} />)}
      {result?.invoice?.supplier ? <Note>NCC trên ảnh: {result.invoice.supplier}{result.invoice.invoiceDate ? ` · ngày ${result.invoice.invoiceDate}` : ""}. Số HĐ / ngày HĐ sẽ được điền vào phiếu nếu đang để trống.</Note> : null}
    </VStack>
  );

  const unitOpts = (r: Ed) => r.units.map((u) => ({ value: u, label: u }));
  const issueNotes = (r: Ed) => {
    const p = problems(r);
    return (
      <VStack gap={0.5}>
        {p.map((t, i) => <Badge key={"p" + i} variant="error" label={t} />)}
        {r.status === "guess" && !r.include ? <Text size="xsm" color="secondary">{r.reason}</Text> : null}
        {r.notes.map((t, i) => <Text key={"n" + i} size="xsm" color="secondary">{t}</Text>)}
      </VStack>
    );
  };
  const rawCell = (r: Ed) => (
    <VStack gap={0.5}>
      <Text maxLines={2}>{r.raw.name || r.raw.code || "—"}</Text>
      <Text size="xsm" color="secondary">Dòng {r.line}{r.raw.code && r.raw.name ? ` · ${r.raw.code}` : ""}</Text>
    </VStack>
  );
  const incCell = (r: Ed) => (
    <CheckboxInput label={`Thêm dòng ${r.line}`} isLabelHidden value={r.include} isDisabled={problems(r).length > 0} onChange={(v: boolean) => patch(r.id, { include: v })} />
  );
  const statusBadge = (r: Ed) => { const [t, v] = STATUS[r.via === "manual" && r.status === "ok" ? "ok" : r.status] ?? [r.status, "neutral" as const]; return <Badge variant={v} label={r.via === "manual" ? "Chọn tay" : t} />; };
  const hang = (r: Ed) => <HangCell r={r} catalog={catalog} compact={compact} onPickProduct={(id) => void changeProduct(r, id)} onToggleSearch={() => patch(r.id, { searching: !r.searching })} />;
  const qtyIn = (r: Ed) => <NumberInput label="Số lượng" isLabelHidden={!compact} size="sm" value={r.qty ?? 0} step={0.5} onChange={(v) => patch(r.id, { qty: v })} />;
  const unitIn = (r: Ed) => <SelectorAny label="Đơn vị" isLabelHidden={!compact} size="sm" value={r.unit} options={unitOpts(r)} onChange={(v: string | null) => patch(r.id, { unit: v || null })} />;
  const costIn = (r: Ed) => <NumberInput label="Đơn giá nhập" isLabelHidden={!compact} size="sm" isIntegerOnly value={r.unitCost ?? 0} step={1000} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => patch(r.id, { unitCost: v, costSource: "file" })} />;
  const discIn = (r: Ed) => <NumberInput label="Chiết khấu" isLabelHidden={!compact} size="sm" isIntegerOnly value={r.discount} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={(v) => patch(r.id, { discount: v })} />;
  const hsdIn = (r: Ed) => <DateInput label="HSD" isLabelHidden={!compact} size="sm" value={(r.expiresAt ?? undefined) as any} hasClear onChange={(v: any) => patch(r.id, { expiresAt: v ?? null })} />;
  const rm = (r: Ed) => <IconButton label={`Bỏ dòng ${r.line}`} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => setRows((rs) => (rs ?? []).filter((x) => x.id !== r.id))} />;

  const cols = [
    { key: "inc", header: "", width: pixel(44), renderCell: incCell },
    { key: "st", header: "Trạng thái", width: pixel(124), renderCell: statusBadge },
    { key: "raw", header: "Dòng gốc", width: proportional(1.2, { minWidth: 130 }), renderCell: rawCell },
    { key: "hang", header: "Hàng trong kho", width: proportional(1.8, { minWidth: 190 }), renderCell: (r: Ed) => <VStack gap={1}>{hang(r)}{issueNotes(r)}</VStack> },
    { key: "qty", header: "Số lượng", width: pixel(100), renderCell: qtyIn },
    { key: "unit", header: "ĐVT", width: pixel(104), renderCell: unitIn },
    { key: "cost", header: "Đơn giá nhập", width: pixel(118), renderCell: costIn },
    { key: "disc", header: "Chiết khấu", width: pixel(104), renderCell: discIn },
    { key: "hsd", header: "HSD", width: pixel(190), renderCell: hsdIn },
    { key: "tt", header: "Thành tiền", width: pixel(104), align: "end" as const, renderCell: (r: Ed) => <Text hasTabularNumbers weight="semibold">{lineTotal(r).toLocaleString("vi-VN")}</Text> },
    { key: "x", header: "", width: pixel(48), renderCell: rm },
  ];

  const reviewBody = (
    <VStack gap={3}>
      {reviewTop}
      {compact ? (
        <VStack gap={3}>{shown.map((r) => (
          <Card key={r.id} padding={3} variant="muted"><VStack gap={2}>
            <HStack gap={2} vAlign="center">{incCell(r)}{statusBadge(r)}<StackItem size="fill">{rawCell(r)}</StackItem>{rm(r)}</HStack>
            {hang(r)}
            <HStack gap={2}><StackItem size="fill">{qtyIn(r)}</StackItem><StackItem size="fill">{unitIn(r)}</StackItem></HStack>
            <HStack gap={2}><StackItem size="fill">{costIn(r)}</StackItem><StackItem size="fill">{discIn(r)}</StackItem></HStack>
            {hsdIn(r)}
            {issueNotes(r)}
            <Text weight="semibold" hasTabularNumbers justify="end">{vnd(lineTotal(r))}</Text>
          </VStack></Card>))}
          {!shown.length ? <Note>Không còn dòng nào cần xem.</Note> : null}
        </VStack>
      ) : (
        <Table<Ed> data={shown} columns={cols as any} idKey="id" density="compact" dividers="rows" verticalAlign="top" emptyState={<Note>{filter === "todo" ? "Không còn dòng nào cần xem." : "Không có dòng nào."}</Note>} />
      )}
    </VStack>
  );

  const actions = rows ? (
    <>
      <Button label={compact ? "Quay lại" : "Chọn nguồn khác"} variant="secondary" onClick={back} />
      <Button label={sel.length ? `Thêm ${sel.length} dòng${compact ? "" : " vào phiếu"} · ${vnd(selTotal)}` : "Chưa chọn dòng nào"} variant="primary" isDisabled={!sel.length || sel.some((r) => problems(r).length > 0)} onClick={add} data-testid="nd-add" />
    </>
  ) : <Button label="Đóng" variant="secondary" onClick={onClose} />;

  return (
    <FormDialog title="Nhập dòng vào phiếu nhập" fullscreen={!!rows} width={720} onClose={onClose} actions={actions}
      subtitle={rows ? "Xem lại khớp hàng, sửa tại chỗ, bỏ dòng sai. Chưa lưu gì cho đến khi bạn thêm vào phiếu." : "Từ Excel/CSV, bảng dán hoặc ảnh hoá đơn nhà cung cấp"}>
      {rows ? reviewBody : sourceStep}
    </FormDialog>
  );
}
