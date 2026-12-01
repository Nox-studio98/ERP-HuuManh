// Kho: tab Chứng từ (M15): lọc, danh sách, tick phiếu kiểm kê nháp để gộp, sao chép phiếu.
import { useEffect, useMemo, useState } from "react";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { DateRangeInput } from "@astryxdesign/core/DateRangeInput";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { Icon } from "@astryxdesign/core/Icon";
import { Copy, Download, FileText, Merge, Search } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { downloadCsv } from "../../csv";
import { DOC_STATUS, DOC_TYPES, fmtDate, fmtDateTime, todayVN } from "../../format";
import { useCan } from "../../store";
import { usePagedList } from "../../components/list";
import { Dot, Modal, Num, Stat, StatRow, useNarrow, vnd } from "./kit";

export const docDot = (s: string) => <Dot variant={s === "posted" ? "success" : s === "pending_approval" ? "warning" : s === "cancelled" ? "error" : "neutral"} label={DOC_STATUS[s] ?? s} />;
export const transferDot = (d: any) => (d.type === "transfer" && d.status === "posted" ? <Dot variant={d.transferStatus === "in_transit" ? "accent" : "success"} label={d.transferStatus === "in_transit" ? "Đang chuyển" : "Đã nhận"} /> : docDot(d.status));

const KINDS: [string, string][] = [["", "Tất cả"], ["count", "Kiểm kê"], ["transfer", "Chuyển kho"], ["waste", "Xuất huỷ"], ["receipt", "Nhập hàng"], ["internal_use", "Xuất nội bộ"]];

const first = (d = new Date(Date.now() + 7 * 3600000)) => `${d.toISOString().slice(0, 8)}01`;
const prevMonth = () => { const d = new Date(Date.now() + 7 * 3600000); d.setUTCDate(1); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return { start: `${e.slice(0, 8)}01`, end: e }; };
const PRESETS = [
  { label: "Hôm nay", getRange: () => ({ start: todayVN(), end: todayVN() }) },
  { label: "7 ngày", getRange: () => ({ start: todayVN(-6), end: todayVN() }) },
  { label: "Tháng này", getRange: () => ({ start: first(), end: todayVN() }) },
  { label: "Tháng trước", getRange: prevMonth },
] as any[];

/** Kết quả gộp phiếu kiểm kê: phiếu mới và các lô đếm ở nhiều phiếu với số khác nhau. */
function MergeResult({ res, onClose }: { res: any; onClose: () => void }) {
  return (
    <Modal onClose={onClose} width={520} title="Đã gộp phiếu kiểm kê" footer={<Button variant="primary" label="Xong" onClick={onClose} />}>
      <Banner status="success" title={`Đã tạo phiếu ${res.code} từ ${res.merged.join(", ")}`} description={`${res.lines.length} dòng. Phiếu gốc giữ nguyên nhưng không ghi sổ được nữa.`} container="section" collapsible={false} />
      {res.conflicts.length ? <Banner status="warning" title={`${res.conflicts.length} lô được đếm ở nhiều phiếu với số khác nhau`} description="Hệ thống lấy số của phiếu lập sau cùng, không cộng dồn. Kiểm tra lại các lô này trước khi ghi sổ." container="section" collapsible={false} /> : null}
    </Modal>
  );
}

export function Docs({ onOpen, onCreate, onCopied }: { onOpen: (id: number) => void; onCreate: () => void; onCopied: (id: number) => void }) {
  const can = useCan();
  const narrow = useNarrow();
  const [range, setRange] = useState({ start: first(), end: todayVN() });
  const [type, setType] = useState(""), [status, setStatus] = useState<string | null>(null), [q, setQ] = useState(""), [dq, setDq] = useState("");
  const [sel, setSel] = useState<Set<any>>(new Set());
  const [locs, setLocs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false), [res, setRes] = useState<any>(null);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { get("/locations", undefined, { silent: true }).then((r) => setLocs(Object.fromEntries(items<any>(r).map((l) => [l.id, l.name])))).catch(() => {}); }, []);
  const list = usePagedList<any>("/stock-docs", { type: type || undefined, status: status || undefined, q: dq || undefined, from: range.start, to: range.end, limit: 50 }, [type, status, dq, range.start, range.end]);
  useEffect(() => { setSel(new Set()); }, [type, status, dq, range.start, range.end]);
  const rows = list.rows;
  const dirty = !!(type || status || dq);
  const reset = () => { setType(""); setStatus(null); setQ(""); };
  const posted = rows.filter((x) => x.status === "posted");
  const pending = rows.filter((x) => x.status === "pending_approval").length;
  const mergeable = (d: any) => d.type === "count" && d.status === "draft" && !d.mergedInto;
  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel, getIsItemSelectable: mergeable });
  const selection = useTableSelection<any>({ ...selectionConfig, getRowLabel: (d: any) => d.code });
  const picked = useMemo(() => rows.filter((r) => sel.has(r.id) || sel.has(String(r.id))), [rows, sel]);
  const place = (d: any) => (d.type === "transfer" ? `${locs[d.locationId] ?? "?"} → ${locs[d.toLocationId] ?? "?"}` : locs[d.locationId] ?? "");
  const note = (d: any) => [place(d), d.reason || d.note || ""].filter(Boolean).join(" · ");

  const merge = async () => {
    setBusy(true);
    try { setRes(await post("/stock-docs/merge-count", { ids: picked.map((x) => Number(x.id)) }, { silent: true })); setSel(new Set()); list.reload(); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không gộp được", "error"); } finally { setBusy(false); }
  };
  const copy = async (d: any) => {
    try { const r: any = await post(`/stock-docs/${d.id}/copy`, {}, { silent: true }); toast(`Đã tạo phiếu ${r.code}${r.skipped?.length ? ` (bỏ ${r.skipped.length} dòng không còn hợp lệ)` : ""}`, "ok"); onCopied(r.id); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không sao chép được", "error"); }
  };
  const csv = () => downloadCsv(`chung-tu-kho-${range.start}_${range.end}`, ["Mã", "Loại", "Trạng thái", "Ngày", "Giá trị"], rows.map((x) => [x.code, DOC_TYPES[x.type] ?? x.type, DOC_STATUS[x.status] ?? x.status, fmtDateTime(x.createdAt), x.totalAmount]));

  const bar = picked.length > 0 ? (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Text weight="semibold">{`Đã chọn ${picked.length} phiếu nháp`}</Text>
      <Button size="sm" variant="primary" icon={<Icon icon={Merge} />} label={`Gộp ${picked.length} phiếu`} isDisabled={picked.length < 2} isLoading={busy} onClick={merge} />
      <Button size="sm" variant="ghost" label="Bỏ chọn" onClick={() => setSel(new Set())} />
    </HStack>
  ) : <Text type="supporting" size="sm">{type === "count" ? "Tick các phiếu kiểm kê nháp để gộp." : "Mở một phiếu để xem chi tiết hoặc ghi sổ."}</Text>;

  let body;
  if (list.loading) body = <VStack gap={2}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack>;
  else if (list.error) body = <Banner status="error" title="Không tải được chứng từ" endContent={<Button size="sm" label="Thử lại" onClick={list.reload} />} container="section" collapsible={false} />;
  else if (!rows.length) body = <EmptyState title={dirty ? "Không có chứng từ nào khớp bộ lọc" : "Chưa có chứng từ trong khoảng này"} description="Phiếu nhập, huỷ hàng, kiểm kê và chuyển kho sẽ hiện ở đây." icon={<Icon icon={FileText} size="lg" />}
    actions={<HStack gap={2}>{dirty ? <Button label="Xoá lọc" onClick={reset} /> : null}{can("inventory.write") ? <Button variant="primary" label="Nhập hàng" onClick={onCreate} /> : null}</HStack>} />;
  else if (narrow) body = (
    <List hasDividers>
      {rows.map((d) => (
        <ListItem key={d.id} itemKey={String(d.id)} onClick={() => onOpen(d.id)} label={`${d.code} · ${DOC_TYPES[d.type] ?? d.type}`} description={`${fmtDate(d.createdAt)}${note(d) ? " · " + note(d) : ""}`}
          endContent={<VStack gap={0.5} hAlign="end">{transferDot(d)}<Num tone={d.totalAmount < 0 ? "red" : undefined}>{vnd(d.totalAmount)}</Num></VStack>} />
      ))}
    </List>
  );
  else body = (
    <Table<any> data={rows} idKey="id" hasHover density="balanced" plugins={{ selection }} columns={[
      { key: "code", header: "Mã phiếu", width: pixel(190), renderCell: (d) => <Button size="sm" variant="ghost" label={d.code} onClick={() => onOpen(d.id)} /> },
      { key: "kind", header: "Loại", width: pixel(120), renderCell: (d) => DOC_TYPES[d.type] ?? d.type },
      { key: "st", header: "Trạng thái", width: pixel(140), renderCell: (d) => transferDot(d) },
      { key: "date", header: "Ngày", width: pixel(170), renderCell: (d) => fmtDateTime(d.createdAt) },
      { key: "note", header: "Ghi chú", width: proportional(2, { minWidth: 200 }), renderCell: (d) => <Text type="supporting">{note(d)}{d.mergedInto ? " · đã gộp" : ""}</Text> },
      { key: "val", header: "Giá trị", align: "end", width: pixel(130), renderCell: (d) => <Num tone={d.totalAmount < 0 ? "red" : undefined}>{vnd(d.totalAmount)}</Num> },
      ...(can("inventory.write") ? [{ key: "act", header: "", width: pixel(150), renderCell: (d: any) => (d.type === "receipt" ? null : <Button size="sm" variant="ghost" icon={<Icon icon={Copy} />} label="Sao chép" onClick={() => copy(d)} />) }] : []),
    ]} />
  );

  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <DateRangeInput label="Khoảng ngày" value={range as any} onChange={(v: any) => v && setRange(v)} presets={PRESETS} hasClear={false} numberOfMonths={narrow ? 1 : 2} width={narrow ? "100%" : 280} />
        {narrow ? (
          <HStack gap={2} width="100%">
            <StackItem size="fill"><TextInput label="Tìm chứng từ" isLabelHidden placeholder="Mã chứng từ…" startIcon={Search} hasClear value={q} onChange={setQ} width="100%" /></StackItem>
            <StackItem size="fill"><Selector label="Trạng thái" isLabelHidden placeholder="Trạng thái" hasClear value={status} onChange={(v: string | null) => setStatus(v)} options={Object.entries(DOC_STATUS).map(([value, label]) => ({ value, label }))} width="100%" /></StackItem>
          </HStack>
        ) : (<>
          <TextInput label="Tìm chứng từ" isLabelHidden placeholder="Mã chứng từ…" startIcon={Search} hasClear value={q} onChange={setQ} width={220} />
          <Selector label="Trạng thái" isLabelHidden placeholder="Mọi trạng thái" hasClear value={status} onChange={(v: string | null) => setStatus(v)} options={Object.entries(DOC_STATUS).map(([value, label]) => ({ value, label }))} width={180} />
        </>)}
        {!narrow ? <Button label="Xuất CSV" icon={<Icon icon={Download} />} onClick={csv} isDisabled={!rows.length} /> : null}
      </HStack>
      {narrow ? (
        <HStack gap={2} wrap="wrap">{KINDS.map(([v, l]) => <ToggleButton key={v} size="sm" label={l} isPressed={type === v} onPressedChange={() => setType(v)} />)}</HStack>
      ) : (
        <SegmentedControl label="Loại phiếu" value={type} onChange={setType}>
          {KINDS.map(([v, l]) => <SegmentedControlItem key={v} value={v} label={l} />)}
        </SegmentedControl>
      )}
      <StatRow>
        <Stat label="Chứng từ đang hiện" value={String(rows.length)} hint={list.hasMore ? "còn nữa, bấm Tải thêm" : undefined} />
        <Stat label="Chờ duyệt" value={String(pending)} tone={pending ? "warning" : "neutral"} onClick={() => setStatus(status === "pending_approval" ? null : "pending_approval")} isActive={status === "pending_approval"} />
        <Stat label="Giá trị đã ghi sổ" value={vnd(posted.reduce((a, x) => a + (x.totalAmount ?? 0), 0))} hint={`${posted.length} phiếu`} w={210} />
      </StatRow>
      {!narrow ? bar : null}
      {body}
      {list.hasMore ? <HStack hAlign="center"><Button label="Tải thêm" isLoading={list.loadingMore} onClick={list.loadMore} /></HStack> : null}
      {res ? <MergeResult res={res} onClose={() => setRes(null)} /> : null}
    </VStack>
  );
}
