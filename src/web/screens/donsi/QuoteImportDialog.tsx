// Nhập dòng hàng vào Báo giá từ file Excel (.xlsx), CSV (UTF-8) hoặc dán trực tiếp từ Excel/Google Sheets.
import { useRef, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ClipboardPaste, Download, FileSpreadsheet, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { api, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { downloadHref, num, unitLabel } from "../../format";
import { linesFor, productsByIds, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import { groupOptions } from "../hh/ProductForm";
import type { Group } from "../hh/kit";
import { FormDialog, HStack, Kpi, KpiRow, Tien, VStack, useNarrow, vnd } from "./kit";

type Candidate = { productId: number; name: string; score?: number };
type ImportRow = {
  idx: number;
  line: number;
  raw: { code: string; name: string; qty: string; unit: string; price: string; note: string };
  status: "ok" | "guess" | "choose" | "missing" | "error";
  via?: string;
  reason?: string;
  productId?: number;
  productName?: string;
  sku?: string;
  baseUnit?: string;
  units: string[];
  candidates: Candidate[];
  unit: string | null;
  factor?: number;
  qty: number | null;
  unitPrice: number | null;
  listPrice: number | null;
  filePrice: number | null;
  priceSource: "file" | "price_list" | "suggested" | null;
  note: string | null;
  issues: string[];
  notes: string[];
  ready: boolean;
};

type PreviewRes = {
  source: "file" | "paste";
  filename?: string;
  headerless?: boolean;
  ignoredColumns: string[];
  skippedEmptyQty?: number;
  autoFilteredEmptyQty?: boolean;
  warnings: string[];
  summary: { rows: number; ready: number; needReview: number; unmatched: number };
  lines: ImportRow[];
};

const BASE = "/quotes/import-lines";

const statusMeta = (r: ImportRow): { label: string; variant: "success" | "warning" | "error" | "neutral" } => {
  if (r.ready && r.status === "ok") return { label: "Sẵn sàng", variant: "success" };
  if (r.status === "guess") return { label: "Xác nhận", variant: "warning" };
  if (r.status === "choose") return { label: "Chọn hàng", variant: "warning" };
  if (r.productId && r.issues.length) return { label: "Cần xem", variant: "warning" };
  return { label: "Chưa khớp", variant: "error" };
};

export function QuoteImportDialog({
  customer,
  groups = [],
  canEditPrice,
  existingCount,
  onClose,
  onImport,
}: {
  customer: { id: number; name?: string; customerGroupId?: number | null };
  groups?: Group[];
  canEditPrice: boolean;
  existingCount: number;
  onClose: () => void;
  onImport: (lines: GridLine[], mode: "append" | "replace") => void;
}) {
  const nho = useNarrow();
  const [sourceTab, setSourceTab] = useState<"file" | "paste">("file");
  const [tplGroup, setTplGroup] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [pv, setPv] = useState<PreviewRes | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [filter, setFilter] = useState<"all" | "ready" | "issue">("all");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [busy, setBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [pickingIdx, setPickingIdx] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const custTplQuery = `customerId=${customer.id}${tplGroup ? `&groupId=${tplGroup}` : ""}`;

  const loadPreview = (res: PreviewRes) => {
    setPv(res);
    setRows(res.lines);
    const hasIssues = res.lines.some((l) => !l.ready);
    setFilter(hasIssues && res.lines.every((l) => !l.ready) ? "issue" : "all");
    setPickingIdx(null);
  };

  const uploadFile = async (f: File | undefined | null, onlyWithQty: "auto" | "1" | "0" = "auto") => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("customerId", String(customer.id));
      fd.append("onlyWithQty", onlyWithQty);
      const res = (await api(`${BASE}/file`, { method: "POST", body: fd, raw: true })) as PreviewRes;
      setLastFile(f);
      loadPreview(res);
    } catch {
      /* toast đã hiện bởi api() */
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const parsePaste = async (onlyWithQty: "auto" | "1" | "0" = "auto") => {
    if (!pasteText.trim()) return;
    setBusy(true);
    try {
      const res = (await post(`${BASE}/paste`, { text: pasteText, customerId: customer.id, onlyWithQty })) as PreviewRes;
      loadPreview(res);
    } catch {
      /* toast đã hiện */
    } finally {
      setBusy(false);
    }
  };

  const resolveRow = async (idx: number, productId: number) => {
    const target = rows.find((r) => r.idx === idx);
    if (!target) return;
    try {
      const r = (await post(`${BASE}/resolve`, { productId, customerId: customer.id, raw: target.raw })) as { line: ImportRow };
      setRows((prev) => prev.map((x) => (x.idx === idx ? { ...r.line, idx: x.idx, line: x.line } : x)));
      setPickingIdx(null);
    } catch {
      /* toast đã hiện */
    }
  };

  const acceptGuess = (idx: number) => {
    setRows((prev) =>
      prev.map((x) =>
        x.idx === idx && x.productId
          ? { ...x, status: "ok", ready: !x.issues.length && !!x.unit && (x.unitPrice ?? 0) > 0 }
          : x,
      ),
    );
  };

  const removeRow = (idx: number) => setRows((prev) => prev.filter((x) => x.idx !== idx));

  const reset = () => {
    setPv(null);
    setRows([]);
    setLastFile(null);
    setPickingIdx(null);
    setFilter("all");
  };

  const readyRows = rows.filter((r) => r.ready && r.productId && r.unit);
  const reviewCount = rows.filter((r) => !r.ready && !!r.productId).length;
  const unmatchedCount = rows.filter((r) => !r.productId).length;
  const visibleRows = rows.filter((r) => (filter === "all" ? true : filter === "ready" ? r.ready : !r.ready));

  const commitImport = async () => {
    if (!readyRows.length) return;
    setCommitting(true);
    try {
      // Gộp các dòng trùng (productId + unit) trong cùng file trước khi nạp vào form báo giá
      const merged = new Map<string, { productId: number; unit: string; factor: number; qty: number; filePrice: number | null }>();
      for (const r of readyRows) {
        const key = `${r.productId}|${r.unit}`;
        const prev = merged.get(key);
        if (prev) {
          prev.qty = Math.round((prev.qty + (r.qty ?? 0)) * 1000) / 1000;
          if (r.filePrice != null && r.filePrice > 0) prev.filePrice = r.filePrice;
        } else {
          merged.set(key, { productId: r.productId!, unit: r.unit!, factor: r.factor ?? 1000, qty: r.qty ?? 0, filePrice: r.filePrice });
        }
      }
      const entries = [...merged.values()];
      const pm = await productsByIds(entries.map((e) => e.productId));
      const valid = entries.filter((e) => pm.has(e.productId));
      const built = await linesFor(
        valid.map((e) => pm.get(e.productId)!),
        { groupId: customer.customerGroupId, customerId: customer.id },
        valid.map((e) => ({ qty: e.qty, unit: e.unit })),
      );
      built.forEach((g, i) => {
        const fp = valid[i].filePrice;
        const f = valid[i].factor || 1000;
        if (canEditPrice && fp && fp > 0) {
          g.unitPricePerUnit = fp;
          g.unitPrice = f === 1000 ? fp : Math.round((fp * 1000) / f);
        } else if (g.source === "suggested" && g.sug) {
          g.unitPrice = g.sug.suggested;
        }
      });
      if (!built.length) {
        toast("Không có mặt hàng hợp lệ để thêm vào báo giá", "info");
        return;
      }
      const noQty = built.filter((g) => !(g.qty > 0)).length;
      onImport(built, existingCount > 0 ? mode : "append");
      toast(
        `Đã nhập ${built.length} dòng vào báo giá${noQty ? ` (${noQty} dòng chưa có số lượng)` : ""}`,
        "ok",
      );
    } finally {
      setCommitting(false);
    }
  };

  const renderMatchCell = (r: ImportRow) => {
    const rawLabel = [r.raw.code, r.raw.name].filter(Boolean).join(" · ") || "—";
    return (
      <VStack gap={1}>
        <Text size="xsm" type="supporting">
          File: {rawLabel}
        </Text>
        {r.productId ? (
          <HStack gap={1.5} align="center" wrap="wrap">
            <Text weight="semibold" size="sm">
              {r.productName}
            </Text>
            {r.sku ? (
              <Text type="supporting" size="xsm">
                {r.sku}
              </Text>
            ) : null}
            {r.status === "guess" ? (
              <Button size="sm" variant="secondary" label="Đúng hàng này" onClick={() => acceptGuess(r.idx)} />
            ) : null}
            <Button size="sm" variant="ghost" label="Đổi" onClick={() => setPickingIdx(r.idx)} />
          </HStack>
        ) : (
          <HStack gap={1} wrap="wrap" align="center">
            {r.candidates.slice(0, 3).map((c) => (
              <Button key={c.productId} size="sm" variant="secondary" label={c.name} onClick={() => void resolveRow(r.idx, c.productId)} />
            ))}
            <Button size="sm" variant="ghost" icon={<Search size={13} />} label="Tìm hàng" onClick={() => setPickingIdx(r.idx)} />
          </HStack>
        )}
      </VStack>
    );
  };

  const renderNotesCell = (r: ImportRow) => (
    <VStack gap={0.5}>
      {r.issues.map((m, i) => (
        <span key={`e${i}`} style={{ color: "var(--danger, #dc2626)", fontSize: "0.78rem", lineHeight: 1.35 }}>
          {m}
        </span>
      ))}
      {r.notes.map((m, i) => (
        <Text key={`n${i}`} size="xsm" type="supporting">
          {m}
        </Text>
      ))}
      {!r.issues.length && !r.notes.length && r.reason ? (
        <Text size="xsm" type="supporting">
          {r.reason}
        </Text>
      ) : null}
    </VStack>
  );

  const cols: TableColumn<ImportRow>[] = [
    { key: "line", header: "Dòng", width: pixel(56), renderCell: (r) => <Text type="supporting">{r.line}</Text> },
    {
      key: "st",
      header: "Trạng thái",
      width: pixel(108),
      renderCell: (r) => {
        const m = statusMeta(r);
        return <Badge variant={m.variant} label={m.label} />;
      },
    },
    { key: "prod", header: "Mặt hàng", width: proportional(3, { minWidth: 220 }), renderCell: renderMatchCell },
    {
      key: "qty",
      header: "SL / ĐVT",
      align: "end",
      width: pixel(110),
      renderCell: (r) => (
        <Text hasTabularNumbers>
          {r.qty != null ? `${num(r.qty)} ${r.unit ? unitLabel(r.unit) : ""}`.trim() : r.unit ? `— ${unitLabel(r.unit)}` : "—"}
        </Text>
      ),
    },
    {
      key: "price",
      header: "Đơn giá",
      align: "end",
      width: pixel(116),
      renderCell: (r) => (
        <VStack gap={0} align="end">
          <Tien v={r.unitPrice != null ? vnd(r.unitPrice) : "—"} bold={r.priceSource === "file"} />
          {r.priceSource === "file" && r.listPrice != null && r.listPrice !== r.unitPrice ? (
            <Text type="supporting" size="xsm">
              bảng {vnd(r.listPrice)}{r.unit ? `/${unitLabel(r.unit)}` : ""}
            </Text>
          ) : r.unit && r.baseUnit && r.unit !== r.baseUnit ? (
            <Text type="supporting" size="xsm">
              /{unitLabel(r.unit)}
            </Text>
          ) : null}
        </VStack>
      ),
    },
    { key: "note", header: "Chi tiết", width: proportional(2, { minWidth: 160 }), renderCell: renderNotesCell },
    {
      key: "del",
      header: "",
      width: pixel(48),
      renderCell: (r) => <IconButton label={`Bỏ dòng ${r.line}`} size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => removeRow(r.idx)} />,
    },
  ];

  const footer = pv ? (
    <HStack justify="between" align="center" gap={3} wrap="wrap">
      <HStack gap={2} align="center" wrap="wrap">
        <Button label="Chọn file khác" variant="ghost" icon={<RotateCcw size={14} />} onClick={reset} />
        {existingCount > 0 ? (
          <SegmentedControl label="Cách thêm vào báo giá" size="sm" value={mode} onChange={(v) => setMode(v as "append" | "replace")}>
            <SegmentedControlItem value="append" label={`Thêm vào (${existingCount} sẵn có)`} />
            <SegmentedControlItem value="replace" label="Thay thế toàn bộ" />
          </SegmentedControl>
        ) : null}
      </HStack>
      <HStack gap={2} wrap="wrap">
        <Button label="Đóng" variant="ghost" onClick={onClose} />
        <Button
          label={readyRows.length ? `Thêm ${readyRows.length} dòng vào báo giá` : "Chưa có dòng sẵn sàng"}
          variant="primary"
          isLoading={committing}
          isDisabled={!readyRows.length || committing}
          onClick={() => void commitImport()}
          data-testid="quote-import-commit"
        />
      </HStack>
    </HStack>
  ) : (
    <HStack justify="end" gap={2}>
      <Button label="Đóng" variant="ghost" onClick={onClose} />
    </HStack>
  );

  return (
    <>
      <FormDialog
        title="Nhập hàng vào báo giá từ file"
        subtitle={customer.name ? `Khách hàng: ${customer.name} · giá tự lấy theo bảng giá của khách` : undefined}
        onClose={onClose}
        footer={footer}
        width={980}
        tall
      >
        <VStack gap={3} width="100%">
          {!pv ? (
            <>
              <SegmentedControl label="Nguồn dữ liệu" size="sm" value={sourceTab} onChange={(v) => setSourceTab(v as "file" | "paste")}>
                <SegmentedControlItem value="file" label="Tải file Excel / CSV" />
                <SegmentedControlItem value="paste" label="Dán từ Excel" />
              </SegmentedControl>
              {sourceTab === "file" ? (
                <VStack gap={3} width="100%">
                  <Card padding={4}>
                    <VStack gap={2} width="100%">
                      <VStack gap={0.5}>
                        <Text weight="semibold">Bước 1 · Tải mẫu điền sẵn hàng &amp; giá của khách</Text>
                        <Text type="supporting" size="xsm">
                          Xuất danh mục hàng đang bán kèm sẵn đơn giá áp dụng cho {customer.name ?? "khách này"} — mở Excel điền cột Số lượng (sửa giá nếu cần) rồi tải lên ở Bước 2.
                        </Text>
                      </VStack>
                      <HStack gap={2} wrap="wrap" align="center">
                        {groups.length > 0 ? (
                          <VStack width="min(100%, 240px)">
                            <Selector
                              label="Nhóm hàng"
                              isLabelHidden
                              size="sm"
                              hasClear
                              hasSearch
                              placeholder="Tất cả nhóm hàng"
                              value={tplGroup}
                              onChange={(v: string | null) => setTplGroup(v)}
                              options={groupOptions(groups)}
                            />
                          </VStack>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Tải bảng hàng & giá khách (.xlsx)"
                          icon={<Download size={14} />}
                          href={downloadHref(`${BASE}/template.xlsx?${custTplQuery}`)}
                          data-testid="quote-import-tpl-customer"
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label="CSV theo khách"
                          href={downloadHref(`${BASE}/template.csv?${custTplQuery}`)}
                        />
                      </HStack>
                      <HStack gap={2} wrap="wrap" align="center">
                        <Text type="supporting" size="xsm">Hoặc tải file mẫu trống 3 dòng ví dụ:</Text>
                        <Button size="sm" variant="ghost" label="Mẫu trống (.xlsx)" href={downloadHref(`${BASE}/template.xlsx`)} data-testid="quote-import-tpl-xlsx" />
                        <Button size="sm" variant="ghost" label="Mẫu trống (.csv)" href={downloadHref(`${BASE}/template.csv`)} data-testid="quote-import-tpl-csv" />
                      </HStack>
                    </VStack>
                  </Card>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    hidden
                    onChange={(e) => void uploadFile(e.target.files?.[0])}
                    data-testid="quote-import-file"
                  />
                  <Card variant="muted" padding={5}>
                    <VStack gap={2} align="center">
                      <FileSpreadsheet size={32} />
                      <Text weight="semibold">Bước 2 · Tải file báo giá lên (.xlsx hoặc .csv UTF-8)</Text>
                      <Text type="supporting" size="sm">
                        Với bảng hàng tải ở Bước 1, các dòng để trống Số lượng sẽ được tự động bỏ qua. Cũng hỗ trợ file riêng của cửa hàng hoặc khách gửi.
                      </Text>
                      <Button
                        variant="primary"
                        label="Chọn file từ máy"
                        icon={<Upload size={15} />}
                        isLoading={busy}
                        onClick={() => fileInput.current?.click()}
                        data-testid="quote-import-pick"
                      />
                    </VStack>
                  </Card>
                </VStack>
              ) : (
                <VStack gap={3} width="100%">
                  <TextArea
                    label="Dán bảng từ Excel / Google Sheets"
                    width="100%"
                    rows={8}
                    value={pasteText}
                    onChange={setPasteText}
                    placeholder={"Tên hàng\tSố lượng\tĐơn vị\tĐơn giá\nCà rốt\t20\tkg\t\nCà chua\t15\tkg\t28000"}
                    data-testid="quote-import-paste-input"
                  />
                  <HStack justify="between" align="center" wrap="wrap" gap={2}>
                    <Text type="supporting" size="xsm">
                      Chấp nhận có hoặc không có dòng tiêu đề (thứ tự mặc định: Tên hàng · Số lượng · Đơn vị · Đơn giá).
                    </Text>
                    <Button
                      variant="primary"
                      label="Phân tích bảng dán"
                      icon={<ClipboardPaste size={15} />}
                      isLoading={busy}
                      isDisabled={!pasteText.trim() || busy}
                      onClick={() => void parsePaste()}
                      data-testid="quote-import-paste-run"
                    />
                  </HStack>
                </VStack>
              )}
            </>
          ) : (
            <>
              <KpiRow min={130}>
                <Kpi nhan="Tổng dòng" gia={String(rows.length)} ghi={pv.filename ?? "Bảng dán"} />
                <Kpi nhan="Sẵn sàng" gia={String(readyRows.length)} ghi="sẽ thêm vào báo giá" />
                <Kpi nhan="Cần xem lại" gia={String(reviewCount)} ghi="xác nhận hàng / giá" />
                <Kpi nhan="Chưa khớp" gia={String(unmatchedCount)} ghi="chọn tay hoặc bỏ" />
              </KpiRow>
              {pv.warnings.map((w, i) => (
                <Banner key={`w${i}`} status="warning" title={w} />
              ))}
              {(pv.skippedEmptyQty ?? 0) > 0 ? (
                <Banner
                  status="info"
                  title={`Đã tự động bỏ qua ${pv.skippedEmptyQty} dòng để trống Số lượng từ bảng danh mục`}
                  description="Chỉ hiển thị các mặt hàng bạn đã điền số lượng để báo giá."
                  endContent={
                    <Button
                      size="sm"
                      variant="ghost"
                      label="Hiện cả dòng trống SL"
                      isLoading={busy}
                      onClick={() => (pv.source === "file" && lastFile ? void uploadFile(lastFile, "0") : void parsePaste("0"))}
                    />
                  }
                />
              ) : null}
              {pv.ignoredColumns.length > 0 ? (
                <Banner status="info" title="Một số cột không dùng tới đã được bỏ qua" description={pv.ignoredColumns.join(", ")} />
              ) : null}
              <SegmentedControl label="Lọc dòng" size="sm" value={filter} onChange={(v) => setFilter(v as typeof filter)}>
                <SegmentedControlItem value="all" label={`Tất cả (${rows.length})`} />
                <SegmentedControlItem value="ready" label={`Sẵn sàng (${readyRows.length})`} />
                <SegmentedControlItem value="issue" label={`Cần xem / lỗi (${rows.length - readyRows.length})`} />
              </SegmentedControl>
              {nho ? (
                <VStack gap={2}>
                  {!visibleRows.length ? (
                    <EmptyState isCompact title="Không có dòng nào trong bộ lọc này" />
                  ) : (
                    visibleRows.map((r) => {
                      const m = statusMeta(r);
                      return (
                        <Card key={r.idx} padding={3}>
                          <VStack gap={1.5}>
                            <HStack justify="between" align="center">
                              <HStack gap={2} align="center">
                                <Text type="supporting" size="xsm">
                                  #{r.line}
                                </Text>
                                <Badge variant={m.variant} label={m.label} />
                              </HStack>
                              <IconButton label={`Bỏ dòng ${r.line}`} size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => removeRow(r.idx)} />
                            </HStack>
                            {renderMatchCell(r)}
                            <HStack justify="between">
                              <Text size="sm">{r.qty != null ? `${num(r.qty)} ${r.unit ? unitLabel(r.unit) : ""}` : "Chưa có SL"}</Text>
                              <Text size="sm" weight="semibold" hasTabularNumbers>
                                {r.unitPrice != null ? vnd(r.unitPrice) : "—"}
                              </Text>
                            </HStack>
                            {renderNotesCell(r)}
                          </VStack>
                        </Card>
                      );
                    })
                  )}
                </VStack>
              ) : (
                <Table<ImportRow>
                  data={visibleRows}
                  columns={cols}
                  idKey="idx"
                  density="compact"
                  emptyState={<EmptyState isCompact title="Không có dòng nào trong bộ lọc này" actions={<Button label="Xem tất cả" onClick={() => setFilter("all")} />} />}
                />
              )}
            </>
          )}
        </VStack>
      </FormDialog>
      {pickingIdx != null ? (
        <ManualPickDialog
          rawText={[rows.find((r) => r.idx === pickingIdx)?.raw.code, rows.find((r) => r.idx === pickingIdx)?.raw.name].filter(Boolean).join(" · ")}
          onClose={() => setPickingIdx(null)}
          onPick={(pid) => void resolveRow(pickingIdx, pid)}
        />
      ) : null}
    </>
  );
}

function ManualPickDialog({ rawText, onClose, onPick }: { rawText: string; onClose: () => void; onPick: (productId: number) => void }) {
  const [q, setQ] = useState(rawText);
  const dq = useDebounced(q, 200);
  const res = useAsync(
    () =>
      get("/products", { ...(dq.trim() ? { sort: "relevance", q: dq } : {}), active: 1, limit: 20 }, { silent: true })
        .then((r) => items<ProductLite>(r))
        .catch(() => [] as ProductLite[]),
    [dq],
  );
  const list = res.data ?? [];
  return (
    <FormDialog
      title="Chọn mặt hàng trong danh mục"
      subtitle={rawText ? `Đang khớp cho: ${rawText}` : undefined}
      onClose={onClose}
      width={520}
      footer={<HStack justify="end"><Button label="Đóng" variant="ghost" onClick={onClose} /></HStack>}
    >
      <VStack gap={3} width="100%">
        <TextInput label="Tìm mặt hàng" isLabelHidden startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Nhập tên hoặc mã hàng…" />
        {list.length ? (
          <VStack gap={1} width="100%">
            {list.map((p) => (
              <Button
                key={p.id}
                variant="ghost"
                label={`${p.name}${p.sku ? ` · ${p.sku}` : ""} (${unitLabel(p.baseUnit)})`}
                onClick={() => onPick(p.id)}
              />
            ))}
          </VStack>
        ) : !res.loading ? (
          <EmptyState isCompact title="Không tìm thấy mặt hàng phù hợp" />
        ) : null}
      </VStack>
    </FormDialog>
  );
}
