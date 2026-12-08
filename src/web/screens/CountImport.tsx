// Nhập kết quả kiểm kho từ Excel/CSV vào phiếu kiểm kê nháp (M16), dựng bằng Astryx.
import { useRef, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { Icon } from "@astryxdesign/core/Icon";
import { Download, FileSpreadsheet } from "lucide-react";
import { api } from "../api";
import { toast } from "../components/toast";
import { downloadHref, unitLabel, NUM_LOCALE } from "../format";
import { Dot, Modal, Num, Stat, StatRow, useNarrow } from "./hh/kit";

type Row = { line: number; status: "ok" | "error" | "skip"; lotCode: string; productName: string; sku: string; unit: string; systemQty: number | null; countedQty: number | null; diffQty: number | null; errors: string[]; warnings: string[] };
type Preview = { filename: string; summary: { lines: number; ok: number; skip: number; error: number; withDiff: number; warned: number }; ignoredColumns: string[]; rows: Row[] };
const STATUS = { ok: { label: "Ghi được", v: "success" as const }, error: { label: "Lỗi", v: "error" as const }, skip: { label: "Bỏ qua", v: "neutral" as const } };
const num = (n: number | null) => (n == null ? "—" : n.toLocaleString(NUM_LOCALE, { maximumFractionDigits: 3 }));

/** Tải mẫu (danh sách lô) → chọn file → xem trước → xác nhận ghi dòng đếm. Không ghi sổ. */
export default function CountImportSheet({ docId, docCode, onClose, onDone }: { docId: number; docCode: string; onClose: () => void; onDone: () => void }) {
  const narrow = useNarrow();
  const [file, setFile] = useState<File | null>(null);
  const [pv, setPv] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "error" | "diff">("all");
  const input = useRef<HTMLInputElement>(null);
  const base = `/stock-docs/${docId}/count-import`;

  const send = (step: "preview" | "commit", f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    return api(`${base}/${step}`, { method: "POST", body: fd, raw: true });
  };
  const pick = async (f: File | undefined | null) => {
    if (!f) return;
    setFile(f); setPv(null); setBusy(true);
    try {
      const r = (await send("preview", f)) as Preview;
      setPv(r); setFilter(r.summary.error ? "error" : "all");
    } catch { setFile(null); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const reset = () => { setFile(null); setPv(null); setFilter("all"); };
  const commit = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const r: any = await send("commit", file);
      toast(`Đã ghi ${r.added + r.overwritten} dòng đếm vào phiếu ${docCode}`, "ok");
      onDone();
    } catch { /* toast đã hiện */ } finally { setBusy(false); }
  };
  const rows = (pv?.rows ?? []).filter((r) => (filter === "all" ? true : filter === "error" ? r.status === "error" : r.status === "ok" && !!r.diffQty));
  const willWrite = pv?.summary.ok ?? 0;
  const diffNode = (r: Row) => (r.diffQty == null ? "—" : <Num tone={r.diffQty < 0 ? "red" : r.diffQty > 0 ? "green" : undefined}>{`${r.diffQty > 0 ? "+" : ""}${num(r.diffQty)}`}</Num>);
  const notes = (r: Row) => (
    <VStack gap={0.5}>
      {r.errors.map((e, i) => <Num key={"e" + i} tone="red">{e}</Num>)}
      {r.warnings.map((w, i) => <Text key={"w" + i} type="supporting" size="sm">{w}</Text>)}
    </VStack>
  );

  return (
    <Modal onClose={onClose} width={960} title={`Nhập kết quả kiểm kho · ${docCode}`} subtitle="Tải mẫu, điền cột Số đếm rồi tải lên. Bước xem trước chưa ghi gì."
      footer={pv ? <><Button label="Làm lại" onClick={reset} /><Button variant="primary" label={willWrite ? `Xác nhận ghi ${willWrite} dòng` : "Chưa có dòng để ghi"} isLoading={busy} isDisabled={!willWrite} onClick={commit} data-testid="ci-commit" /></> : <Button label="Đóng" onClick={onClose} />}>
      <Text type="supporting">Tải mẫu (danh sách lô đang tồn tại vị trí này), điền cột Số đếm rồi tải lên. Xác nhận chỉ ghi các dòng đếm vào phiếu; ghi sổ và duyệt chênh lệch làm trên phiếu như bình thường.</Text>
      <HStack gap={2} wrap="wrap" vAlign="center">
        <Button label="Tải mẫu Excel (.xlsx)" icon={<Icon icon={Download} />} href={downloadHref(`${base}/template.xlsx`)} data-testid="ci-template" />
        <Button variant="ghost" label="Tải mẫu CSV" href={downloadHref(`${base}/template.csv`)} />
        <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="ci-file" />
        <Button variant="primary" label={file ? "Chọn file khác" : "Chọn file kết quả"} icon={<Icon icon={FileSpreadsheet} />} isLoading={busy && !pv} onClick={() => input.current?.click()} />
        {file ? <Text type="supporting" size="sm">{file.name}</Text> : null}
      </HStack>
      <Banner status="info" title="Hàng có nhiều lô: ghi rõ Mã lô ở từng dòng" description="Hệ thống không tự chia số đếm giữa các lô. Lô đã có dòng đếm trong phiếu sẽ bị ghi đè." container="section" collapsible={false} />
      {pv ? (<>
        <StatRow>
          <Stat label="Số dòng" value={String(pv.summary.lines)} hint={pv.filename} />
          <Stat label="Sẽ ghi" value={String(pv.summary.ok)} tone="success" hint="dòng hợp lệ" />
          <Stat label="Có chênh lệch" value={String(pv.summary.withDiff)} tone={pv.summary.withDiff ? "warning" : "neutral"} />
          <Stat label="Dòng lỗi" value={String(pv.summary.error)} tone={pv.summary.error ? "error" : "success"} hint={pv.summary.error ? "Sẽ không được ghi" : "Không có lỗi"} />
        </StatRow>
        {pv.ignoredColumns.length > 0 ? <Banner status="warning" title="Cột không nhận ra, bị bỏ qua" description={pv.ignoredColumns.join(", ")} container="section" collapsible={false} /> : null}
        <Text type="supporting">{`${pv.summary.skip ? `${pv.summary.skip} dòng chưa đếm bị bỏ qua. ` : ""}Phiếu vẫn ở trạng thái nháp${pv.summary.error ? `; ${pv.summary.error} dòng lỗi sẽ không được ghi` : ""}.`}</Text>
        <SegmentedControl label="Lọc kết quả" value={filter} onChange={(v) => setFilter(v as typeof filter)} layout={narrow ? "fill" : "hug"}>
          <SegmentedControlItem value="all" label={`Tất cả (${pv.rows.length})`} />
          <SegmentedControlItem value="error" label={`Lỗi (${pv.summary.error})`} />
          <SegmentedControlItem value="diff" label={`Chênh lệch (${pv.summary.withDiff})`} />
        </SegmentedControl>
        {narrow ? (
          rows.length ? <List hasDividers>{rows.map((r) => (
            <ListItem key={r.line} itemKey={String(r.line)} label={`${r.lotCode || r.sku || "—"}${r.productName ? " · " + r.productName : ""}`}
              description={<VStack gap={0.5}><Text type="supporting" size="sm">{`Dòng ${r.line} · hệ thống ${r.systemQty == null ? "—" : num(r.systemQty) + " " + unitLabel(r.unit)}`}</Text>{notes(r)}</VStack>}
              endContent={<VStack gap={0.5} hAlign="end"><Dot variant={STATUS[r.status].v} label={STATUS[r.status].label} /><Text weight="semibold">{r.countedQty == null ? "—" : `${num(r.countedQty)} ${unitLabel(r.unit)}`}</Text>{diffNode(r)}</VStack>} />
          ))}</List> : <EmptyState isCompact title="Không có dòng nào trong bộ lọc này" actions={<Button label="Xem tất cả" onClick={() => setFilter("all")} />} />
        ) : (
          <Table<Row> data={rows} idKey="line" density="compact" emptyState={<EmptyState isCompact title="Không có dòng nào trong bộ lọc này" actions={<Button label="Xem tất cả" onClick={() => setFilter("all")} />} />} columns={[
            { key: "l", header: "Dòng", width: pixel(64), renderCell: (r) => <Text type="supporting">{r.line}</Text> },
            { key: "s", header: "Kết quả", width: pixel(110), renderCell: (r) => <Dot variant={STATUS[r.status].v} label={STATUS[r.status].label} /> },
            { key: "k", header: "Hàng / lô", width: proportional(3, { minWidth: 180 }), renderCell: (r) => <VStack gap={0}><Text weight="semibold">{r.lotCode || r.sku || "—"}</Text>{r.productName ? <Text type="supporting" size="sm">{r.productName}</Text> : null}</VStack> },
            { key: "sys", header: "Hệ thống", align: "end", width: pixel(110), renderCell: (r) => (r.systemQty == null ? "—" : `${num(r.systemQty)} ${unitLabel(r.unit)}`) },
            { key: "cnt", header: "Đếm", align: "end", width: pixel(110), renderCell: (r) => (r.countedQty == null ? "—" : <Text weight="semibold">{`${num(r.countedQty)} ${unitLabel(r.unit)}`}</Text>) },
            { key: "d", header: "Chênh lệch", align: "end", width: pixel(110), renderCell: diffNode },
            { key: "m", header: "Ghi chú", width: proportional(3, { minWidth: 200 }), renderCell: notes },
          ]} />
        )}
      </>) : !busy ? <EmptyState isCompact title="Chưa chọn file" description="Chọn file Excel/CSV đã điền số đếm để xem trước kết quả." /> : null}
    </Modal>
  );
}
