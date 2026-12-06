// Kho: phiếu kho trong khung trượt phải (M16 kiểm kê, M17 chuyển kho + nhận hàng, M18 huỷ hàng; thêm nhập hàng, xuất dùng nội bộ, trả hàng NCC).
import { useEffect, useRef, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Card } from "@astryxdesign/core/Card";
import { List, ListItem } from "@astryxdesign/core/List";
import { Table, pixel, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Icon } from "@astryxdesign/core/Icon";
import { ArrowRight, CheckCircle2, Copy, FileSpreadsheet, Layers, Minus, Plus, Send, Trash2, Truck, Undo2 } from "lucide-react";
import { ApiError, del, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { DOC_STATUS, DOC_TYPES, fmtDate, fmtDateTime, qtyText, unitLabel, withShown } from "../../format";
import { useUnitMap } from "../../units";
import { useCan } from "../../store";
import { Dot, Modal, Num, SideSheet, nf, pctBp, useNarrow, vnd } from "./kit";
import { AttachmentsPanel, BulkCountDialog, useWasteThresholds } from "./InventoryExt";
import { LineAdder, REASONS } from "./InvLine";
import { docDot } from "./InvDocs";
import CountImportSheet from "../CountImport";
import { SupplierPicker } from "../../components/pickers";
import { confirmDialog } from "../../components/confirm";

const pname = (x: any) => x.productName ?? x.name ?? `#${x.productId}`;
const WIDTH: Record<string, number> = { count: 980, receipt: 900, transfer: 900, waste: 800, internal_use: 760 };

/** Nạp tồn hiện tại của đúng các lô trong phiếu (GET /stock/lots?ids=…) để cảnh báo "đã bán thêm sau khi chụp số liệu" và % hao hụt của lô. */
function useLotMap(on: boolean, lotIds: number[]) {
  const [m, setM] = useState<Map<number, any>>(new Map());
  const key = [...new Set(lotIds)].sort((a, b) => a - b).join(",");
  useEffect(() => {
    if (!on || !key) { setM(new Map()); return; }
    let live = true;
    (async () => {
      const ids = key.split(",");
      const out = new Map<number, any>();
      for (let i = 0; i < ids.length; i += 500) {
        const r: any = await get("/stock/lots", { ids: ids.slice(i, i + 500).join(","), includeEmpty: 1 }, { silent: true }).catch(() => null);
        for (const l of r ? items<any>(r) : []) out.set(l.id, l);
      }
      if (live) setM(out);
    })();
    return () => { live = false; };
  }, [on, key]);
  return m;
}

/** Nhận hàng chuyển kho (M17): nhập số thực nhận từng dòng; nhận thiếu phải ghi lý do (ghi hao hụt, báo cáo hao hụt lấy từ đó). */
function ReceiveDialog({ doc, onClose, onDone }: { doc: any; onClose: () => void; onDone: () => void }) {
  const narrow = useNarrow();
  const lines: any[] = doc.lines ?? [];
  const sent = (l: any) => (l.qtyShown ?? l.qtyMilli) / 1000;
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries(lines.map((l) => [l.id, sent(l)])));
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const short = lines.some((l) => (qty[l.id] ?? 0) < sent(l) - 0.0005);
  const submit = async () => {
    setBusy(true);
    try {
      await post(`/stock-docs/${doc.id}/receive`, { ...(reason.trim() ? { reason: reason.trim() } : {}), lines: lines.map((l) => ({ lineId: l.id, qty: qty[l.id] ?? 0 })) }, { silent: true });
      toast("Đã nhận hàng", "ok"); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không nhận được hàng", "error"); } finally { setBusy(false); }
  };
  const input = (l: any) => <NumberInput label={`Thực nhận ${pname(l)}`} isLabelHidden size="sm" value={qty[l.id]} min={0} max={sent(l)} onChange={(v) => setQty((x) => ({ ...x, [l.id]: v }))} />;
  return (
    <Modal onClose={onClose} width={720} title={`Nhận hàng chuyển ${doc.code}`} subtitle={`Đang chuyển${doc.postedAt ? ` · gửi ${fmtDateTime(doc.postedAt)}` : ""}`}
      footer={<><Button label="Để sau" onClick={onClose} /><Button variant="primary" label="Xác nhận đã nhận" icon={<Icon icon={CheckCircle2} />} isLoading={busy} isDisabled={short && reason.trim().length < 2} onClick={submit} /></>}>
      {narrow ? (
        <List hasDividers>{lines.map((l) => (
          <ListItem key={l.id} itemKey={String(l.id)} label={pname(l)} description={<Text type="supporting" size="sm">{`${l.lotCode ?? ""} · chuyển ${qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}`}</Text>} endContent={input(l)} />
        ))}</List>
      ) : (
        <Table<any> data={lines} idKey="id" density="balanced" columns={[
          { key: "p", header: "Hàng", width: proportional(2, { minWidth: 160 }), renderCell: (l) => pname(l) },
          { key: "lot", header: "Lô", width: pixel(130), renderCell: (l) => l.lotCode },
          { key: "q", header: "SL chuyển", align: "end", width: pixel(110), renderCell: (l) => qtyText(l.qtyShown ?? l.qtyMilli, l.unit) },
          { key: "r", header: "SL nhận", align: "end", width: pixel(130), renderCell: input },
          { key: "d", header: "Hao hụt", align: "end", width: pixel(110), renderCell: (l) => { const lost = sent(l) - (qty[l.id] ?? 0); return lost > 0.0005 ? <Num tone="orange">{`${nf(lost)} ${unitLabel(l.unit)}`}</Num> : "—"; } },
        ]} />
      )}
      {short ? (<>
        <Banner status="warning" title="Nhận thiếu: phần thiếu được ghi hao hụt" description="Phần thiếu ghi vào thẻ kho là hao hụt khi chuyển và hiện trong báo cáo hao hụt. Cần nêu lý do." container="section" collapsible={false} />
        <TextInput label="Lý do hao hụt" value={reason} onChange={setReason} placeholder="vd: rơi vỡ khi vận chuyển" />
      </>) : null}
    </Modal>
  );
}

/** Trả hàng NCC (B-12) cho phiếu nhập đã ghi sổ: chọn lô + số lượng trả; hệ thống xuất kho và giảm công nợ phải trả (có thể chờ duyệt). */
function ReturnDialog({ doc, onClose, onDone }: { doc: any; onClose: () => void; onDone: () => void }) {
  const lots: any[] = (doc.lines ?? []).filter((l: any) => l.lotId);
  const [qty, setQty] = useState<Record<number, number | undefined>>({});
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const picked = lots.filter((l) => (qty[l.lotId] ?? 0) > 0);
  const submit = async () => {
    setBusy(true);
    try {
      const r: any = await post("/purchase-returns", { receiptDocId: doc.id, reason: reason.trim(), lines: picked.map((l) => ({ lotId: l.lotId, qty: Number(qty[l.lotId]), unit: l.unit })) }, { silent: true });
      toast(r?.status === "pending_approval" ? "Đã gửi duyệt phiếu trả hàng" : r?.billCancelled ? "Đã trả hàng và huỷ hoá đơn mua" : "Đã trả hàng, công nợ phải trả đã giảm", "ok"); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không trả được hàng", "error"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={620} title={`Trả hàng NCC · ${doc.code}`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Trả hàng cho NCC" isLoading={busy} isDisabled={!picked.length || reason.trim().length < 3} onClick={submit} /></>}>
      <Banner status="info" title="Xuất kho theo lô của phiếu nhập này và giảm công nợ phải trả" description="Hàng đã bán không trả được; hoá đơn đã thanh toán thì NCC phải hoàn tiền (lập phiếu thu thủ công)." container="section" collapsible={false} />
      {lots.map((l) => (
        <Card key={l.id} padding={3} variant="muted">
          <VStack gap={2}>
            <Text type="supporting" size="sm">{`${pname(l)} · ${l.lotCode} · nhập ${qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}`}</Text>
            <NumberInput label={`Số lượng trả (${unitLabel(l.unit)})`} value={qty[l.lotId]} min={0} onChange={(v) => setQty((x) => ({ ...x, [l.lotId]: v }))} />
          </VStack>
        </Card>
      ))}
      <TextInput label="Lý do trả hàng" value={reason} onChange={setReason} placeholder="vd: hàng dập, sai quy cách" />
    </Modal>
  );
}

/** Phiếu mới: chọn vị trí kho, nhà cung cấp, lý do... trước khi tạo bản nháp. */
function useCreate(type: string, onCreated: (id: number) => void) {
  const [locs, setLocs] = useState<any[]>([]);
  useEffect(() => {
    get("/locations", undefined, { silent: true }).then((r) => setLocs(items<any>(r))).catch(() => {});
  }, [type]);
  const [loc, setLoc] = useState<string | null>(null), [toLoc, setToLoc] = useState<string | null>(null), [sup, setSup] = useState<string | null>(null);
  const [lock, setLock] = useState(false), [ref, setRef] = useState(""), [note, setNote] = useState(""), [purpose, setPurpose] = useState(""), [busy, setBusy] = useState(false);
  const locationId = loc ?? (locs[0] ? String(locs[0].id) : "");
  const can = !!locationId && !(type === "receipt" && !sup) && !(type === "transfer" && !toLoc) && !(type === "internal_use" && purpose.trim().length < 3);
  const submit = async () => {
    setBusy(true);
    try {
      const r: any = await post("/stock-docs", { type, locationId: Number(locationId), ...(sup ? { supplierId: Number(sup) } : {}), ...(ref ? { supplierRef: ref } : {}), ...(note ? { note } : {}), ...(type === "transfer" ? { toLocationId: Number(toLoc) } : {}), ...(type === "count" && lock ? { lockLots: true } : {}), ...(type === "internal_use" ? { reason: purpose.trim() } : {}) }, { silent: true });
      onCreated(r.id ?? r.doc?.id);
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không tạo được phiếu", "error"); } finally { setBusy(false); }
  };
  const locOpts = locs.map((l) => ({ value: String(l.id), label: l.name }));
  const body = (
    <VStack gap={4}>
      {type === "internal_use" ? <Banner status="info" title="Hàng lấy dùng trong cửa hàng (ăn thử, làm hàng mẫu, tặng, trưng bày...)" description="Hệ thống chọn lô hết hạn sớm nhất trước, tính vào chi phí theo giá vốn lô và hiện ở dòng riêng trong báo cáo lãi lỗ." container="section" collapsible={false} /> : null}
      <Grid columns={{ minWidth: 240 }} gap={3}>
        <Selector label={type === "transfer" ? "Kho đi" : "Vị trí kho"} value={locationId} onChange={(v: string | null) => v && setLoc(v)} options={locOpts} />
        {type === "transfer" ? <Selector label="Kho nhận" placeholder="Chọn vị trí đích" hasClear value={toLoc} onChange={setToLoc} options={locOpts.filter((o) => o.value !== locationId)} /> : null}
        {type === "receipt" ? <SupplierPicker label="Nhà cung cấp" placeholder="Tìm nhà cung cấp" value={sup ?? ""} onChange={(v) => setSup(v)} /> : null}
        {type === "receipt" ? <TextInput label="Số chứng từ NCC" value={ref} onChange={setRef} /> : null}
      </Grid>
      {type === "count" ? <Switch label="Khoá lô trong lúc kiểm kê (không bán / xuất)" value={lock} onChange={setLock} /> : null}
      {type === "internal_use" ? <TextInput label="Lý do / mục đích sử dụng (bắt buộc)" value={purpose} onChange={setPurpose} placeholder="vd: Làm hàng mẫu cho khách sỉ, ăn thử kiểm tra chất lượng" /> : null}
      <TextArea label="Ghi chú" value={note} onChange={setNote} />
    </VStack>
  );
  return { body, canSubmit: can, submit, busy };
}

export function DocEditor({ type: t0, id: id0, onClose }: { type?: string; id?: number; onClose: () => void }) {
  const [id, setId] = useState<number | undefined>(id0);
  const can = useCan();
  const narrow = useNarrow();
  const pmap = useUnitMap();
  const [raw, setRaw] = useState<any>(null), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false), [receiving, setReceiving] = useState(false), [returning, setReturning] = useState(false), [importing, setImporting] = useState(false), [bulk, setBulk] = useState(false);
  const [locs, setLocs] = useState<Record<number, string>>({});
  const reload = () => setRev((x) => x + 1);
  useEffect(() => { get("/locations", undefined, { silent: true }).then((r) => setLocs(Object.fromEntries(items<any>(r).map((l) => [l.id, l.name])))).catch(() => {}); }, []);
  useEffect(() => {
    if (!id) { setRaw(null); return; }
    setErr(false);
    get(`/stock-docs/${id}`, undefined, { silent: true }).then(setRaw).catch(() => setErr(true));
  }, [id, rev]);
  const create = useCreate(t0 ?? "receipt", (nid) => { setId(nid); setRaw(null); });
  const d = raw && id && pmap ? withShown(raw, pmap) : raw;
  const type: string = d?.type ?? t0 ?? "receipt";
  const editable = !!d && d.status === "draft" && !d.mergedInto;
  const lines: any[] = d?.lines ?? [];
  const costOk = can("prices.view_cost");
  const writer = can("inventory.write");
  const { photoVnd: PHOTO_VND, wasteBp: WASTE_WARN_BP } = useWasteThresholds(type === "waste");
  const lotMap = useLotMap(!!d && (type === "count" || type === "waste") && (d.status === "draft" || d.status === "pending_approval"), (raw?.lines ?? []).map((l: any) => l.lotId).filter(Boolean));

  const act = async (what: "post" | "cancel") => {
    setBusy(true);
    try {
      const r: any = await post(`/stock-docs/${id}/${what}`, {}, { silent: true });
      if (r?.warnings?.length) toast(`Có ${r.warnings.length} lô biến động tồn giữa lúc đếm và lúc ghi sổ: chênh lệch đã tính theo tồn lúc đếm, hãy kiểm tra lại`, "info");
      const pending = r?.status === "pending_approval" || r?.doc?.status === "pending_approval";
      toast(what === "cancel" ? "Đã huỷ phiếu" : pending ? "Đã gửi quản lý duyệt" : "Đã ghi sổ", "ok");
      if (what === "post" && !pending) onClose(); else reload();
    } catch (e) { toast(e instanceof ApiError ? e.message : what === "post" ? "Không ghi sổ được" : "Không huỷ được", "error"); } finally { setBusy(false); }
  };
  /** Sửa dòng tại chỗ (không tải lại cả phiếu): thay đúng dòng `lineId` bằng bản server trả về, hoặc bỏ dòng. */
  const patchLine = (lineId: number, next: any | null) => setRaw((r: any) => (r ? { ...r, lines: next ? r.lines.map((x: any) => (x.id === lineId ? next : x)) : r.lines.filter((x: any) => x.id !== lineId) } : r));
  const delLine = async (lid: number) => { try { await del(`/stock-docs/${id}/lines/${lid}`, undefined, { silent: true }); patchLine(lid, null); } catch (e) { toast(e instanceof ApiError ? e.message : "Không xoá được", "error"); } };
  /** Số đếm đang gửi (theo dòng) — Enter rồi rời ô không gửi trùng; Ctrl+Enter chờ các lần ghi này xong mới ghi sổ. */
  const sending = useRef(new Map<number, { v: number; p: Promise<void> }>());
  const setCount = (l: any, v: number) => {
    if (Math.abs(v - (l.qtyShown ?? l.qtyMilli) / 1000) < 0.0005) return;
    const cur = sending.current.get(l.id);
    if (cur && Math.abs(cur.v - v) < 0.0005) return;
    let p: Promise<void> | undefined = undefined;
    p = (async () => {
      try {
        const r: any = await post(`/stock-docs/${id}/lines`, { lotId: l.lotId, countedQty: v, unit: l.unit }, { silent: true });
        const next = (r?.lines ?? []).find((x: any) => x.id === l.id || x.lotId === l.lotId);
        if (next) patchLine(l.id, next); else reload();
      } catch (e) { toast(e instanceof ApiError ? e.message : "Không ghi được số đếm", "error"); }
      finally { if (sending.current.get(l.id)?.p === p) sending.current.delete(l.id); }
    })();
    sending.current.set(l.id, { v, p });
  };
  /** Enter ở ô đếm: xuống ô đếm kế tiếp (thứ tự trên màn). */
  const nextCount = (e: { key: string; ctrlKey: boolean; metaKey: boolean; currentTarget: HTMLInputElement }) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    const me = e.currentTarget;
    setTimeout(() => {
      const all = [...document.querySelectorAll<HTMLInputElement>(".kk-count input")];
      const nx = all[all.indexOf(me) + 1];
      if (nx) { nx.focus(); nx.select(); } else me.blur();
    }, 0);
  };
  const modal = receiving || returning || importing || bulk; // hộp thoại con đang mở: không bắt phím tắt của phiếu
  const latest = useRef({ editable, writer, lines, code: d?.code as string | undefined, type, adding, modal });
  latest.current = { editable, writer, lines, code: d?.code, type, adding, modal };
  // Phím tắt phiếu kho: F3 tìm / quét hàng, Ctrl+Enter ghi sổ (hỏi xác nhận)
  useEffect(() => {
    const h = async (e: KeyboardEvent) => {
      const L = latest.current;
      if (L.modal) return;
      if (e.key === "F3") {
        e.preventDefault();
        if (!L.editable || !L.writer) return;
        if (!L.adding) setAdding(true);
        else document.querySelector<HTMLInputElement>('input[placeholder="Tìm hàng hoặc quét mã vạch"]')?.focus();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        if (!L.editable || !L.writer || !L.lines.length) return;
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur(); // chốt số đang gõ
        await new Promise((r) => setTimeout(r, 0));
        await Promise.allSettled([...sending.current.values()].map((x) => x.p));
        if (await confirmDialog({ title: `Ghi sổ phiếu ${L.code ?? ""}?`.replace("  ", " "), message: L.type === "count" ? "Chênh lệch kiểm kê sẽ được điều chỉnh vào kho." : "Phiếu ghi sổ xong không sửa được; muốn sửa thì lập phiếu điều chỉnh.", confirmLabel: "Ghi sổ" })) void act("post");
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [id]); // eslint-disable-line

  /** Số liệu tổng hợp theo loại phiếu. */
  const money = (l: any) => (l.unitCost != null ? Math.round((l.unitCost * (l.qtyMilli ?? 0)) / 1000) : null);
  const diffOf = (l: any) => ((l.qtyShown ?? l.qtyMilli) - (l.docQtyShown ?? 0)) / 1000;
  const countDiffValue = (l: any) => (l.unitCost != null && l.docQtyMilli != null ? Math.round((l.unitCost * (l.qtyMilli - l.docQtyMilli)) / 1000) : null);
  const totalDiff = lines.reduce((s, l) => s + (countDiffValue(l) ?? 0), 0);
  const wasteValue = lines.reduce((s, l) => s + (money(l) ?? 0), 0);
  const hasQuarantine = lines.some((l) => lotMap.get(l.lotId)?.status === "quarantine");
  const changed = type === "count" && editable ? lines.filter((l) => lotMap.get(l.lotId) && l.docQtyMilli != null && lotMap.get(l.lotId).qtyOnHandMilli !== l.docQtyMilli) : [];
  const lotWaste = (l: any) => { const lot = lotMap.get(l.lotId); return lot && lot.qtyInMilli > 0 ? Math.round((((lot.wastedMilli ?? 0) + (l.qtyMilli ?? 0)) * 10000) / lot.qtyInMilli) : null; };
  const maxWaste = Math.max(0, ...lines.map((l) => lotWaste(l) ?? 0));
  const counted = lines.filter((l) => l.qtyMilli != null).length;

  /** Cột bảng theo loại phiếu. */
  const del_ = editable ? [{ key: "x", header: "", width: pixel(56), renderCell: (l: any) => <IconButton label="Xoá dòng" icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => delLine(l.id)} /> }] as TableColumn<any>[] : [];
  const name: TableColumn<any> = { key: "n", header: "Hàng", width: proportional(3, { minWidth: 170 }), renderCell: (l) => <VStack gap={0}><Text weight="semibold">{pname(l)}</Text>{l.sku ? <Text type="supporting" size="xsm">{l.sku}</Text> : null}</VStack> };
  const lotCol: TableColumn<any> = { key: "lot", header: "Lô", width: pixel(130), renderCell: (l) => l.lotCode ?? "—" };
  const columns: TableColumn<any>[] = type === "count" ? [
    name, lotCol,
    { key: "sys", header: "Hệ thống", align: "end", width: pixel(110), renderCell: (l) => (l.docQtyShown != null ? qtyText(l.docQtyShown, l.unit) : "—") },
    { key: "real", header: "Thực tế", align: "end", width: pixel(150), renderCell: (l) => editable
      ? <NumberInput label={`Thực tế ${pname(l)}`} isLabelHidden size="sm" containerClassName="kk-count" value={(l.qtyShown ?? l.qtyMilli) / 1000} min={0} onChange={(v) => setCount(l, v)} onKeyDown={nextCount} />
      : qtyText(l.qtyShown ?? l.qtyMilli, l.unit) },
    { key: "diff", header: "Chênh lệch", align: "end", width: pixel(120), renderCell: (l) => { const x = diffOf(l); return <Num tone={x < 0 ? "red" : x > 0 ? "green" : undefined}>{`${x > 0 ? "+" : ""}${nf(x)}`}</Num>; } },
    ...(costOk ? [{ key: "val", header: "Thành tiền chênh", align: "end", width: pixel(140), renderCell: (l: any) => { const v = countDiffValue(l); return v == null ? "—" : <Num tone={v < 0 ? "red" : v > 0 ? "green" : undefined}>{vnd(v)}</Num>; } }] as TableColumn<any>[] : []),
    ...del_,
  ] : type === "transfer" ? [
    name, lotCol,
    { key: "q", header: "SL chuyển", align: "end", width: pixel(120), renderCell: (l) => qtyText(l.qtyShown ?? l.qtyMilli, l.unit) },
    ...(d?.transferStatus === "received" ? [
      { key: "r", header: "SL nhận", align: "end", width: pixel(110), renderCell: (l: any) => qtyText(l.receivedQtyMilli, undefined) },
      { key: "lost", header: "Hao hụt khi chuyển", align: "end", width: pixel(160), renderCell: (l: any) => (l.receivedQtyMilli != null && l.qtyMilli > l.receivedQtyMilli ? <Num tone="orange">{qtyText(l.qtyMilli - l.receivedQtyMilli)}</Num> : "—") },
    ] as TableColumn<any>[] : []),
    ...del_,
  ] : type === "waste" ? [
    name, lotCol,
    { key: "q", header: "SL huỷ", align: "end", width: pixel(110), renderCell: (l) => qtyText(l.qtyShown ?? l.qtyMilli, l.unit) },
    { key: "why", header: "Lý do", width: pixel(100), renderCell: (l) => REASONS.find((r) => r[0] === l.reason)?.[1] ?? l.reason ?? "—" },
    ...(lotMap.size ? [{ key: "pct", header: "% hao của lô", align: "end", width: pixel(120), renderCell: (l: any) => { const p = lotWaste(l); return p == null ? "—" : <Num tone={WASTE_WARN_BP > 0 && p >= WASTE_WARN_BP ? "orange" : undefined}>{pctBp(p)}</Num>; } }] as TableColumn<any>[] : []),
    ...(costOk ? [{ key: "val", header: "Giá trị vốn", align: "end", width: pixel(120), renderCell: (l: any) => vnd(money(l)) }] as TableColumn<any>[] : []),
    ...del_,
  ] : type === "receipt" ? [
    name,
    { key: "dq", header: "Theo CT", align: "end", width: pixel(110), renderCell: (l) => (l.docQtyShown != null ? qtyText(l.docQtyShown, l.unit) : "—") },
    { key: "q", header: "Thực nhận", align: "end", width: pixel(110), renderCell: (l) => <Text weight="semibold">{qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}</Text> },
    { key: "c", header: "Giá vốn / đv chính", align: "end", width: pixel(140), renderCell: (l) => (l.unitCost != null ? vnd(l.unitCost) : "—") },
    { key: "e", header: "HSD", width: pixel(110), renderCell: (l) => (l.expiresAt ? fmtDate(l.expiresAt) : "—") },
    ...del_,
  ] : [
    name, lotCol,
    { key: "q", header: "Số lượng", align: "end", width: pixel(120), renderCell: (l) => qtyText(l.qtyShown ?? l.qtyMilli, l.unit) },
    { key: "e", header: "HSD", width: pixel(110), renderCell: (l) => (l.expiresAt ? fmtDate(l.expiresAt) : "—") },
    ...del_,
  ];

  /** Danh sách thẻ ở điện thoại. */
  const step = (l: any) => ((l.unit === "kg" || l.unit === "g") ? 0.1 : 1);
  const mobileRow = (l: any) => {
    if (type === "count") {
      const x = diffOf(l);
      return (
        <ListItem key={l.id} itemKey={String(l.id)} label={pname(l)} description={<Text type="supporting" size="sm">{`${l.lotCode ?? ""} · hệ thống ${l.docQtyShown != null ? qtyText(l.docQtyShown, l.unit) : "—"}`}</Text>}
          endContent={<VStack gap={0.5} hAlign="end">
            {editable ? <HStack gap={1} vAlign="center">
              <IconButton label={`Giảm ${pname(l)}`} icon={<Icon icon={Minus} />} size="sm" onClick={() => setCount(l, Math.max(0, +(((l.qtyShown ?? l.qtyMilli) / 1000) - step(l)).toFixed(3)))} />
              <NumberInput label={`Thực tế ${pname(l)}`} isLabelHidden size="sm" width={92} containerClassName="kk-count" value={(l.qtyShown ?? l.qtyMilli) / 1000} min={0} onChange={(v) => setCount(l, v)} onKeyDown={nextCount} />
              <IconButton label={`Tăng ${pname(l)}`} icon={<Icon icon={Plus} />} size="sm" onClick={() => setCount(l, +(((l.qtyShown ?? l.qtyMilli) / 1000) + step(l)).toFixed(3))} />
            </HStack> : <Text weight="semibold">{qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}</Text>}
            <Num tone={x < 0 ? "red" : x > 0 ? "green" : undefined}>{`Chênh ${x > 0 ? "+" : ""}${nf(x)}`}</Num>
          </VStack>} />
      );
    }
    const extra = type === "waste" ? (REASONS.find((r) => r[0] === l.reason)?.[1] ?? "") : type === "receipt" ? (l.unitCost != null ? vnd(l.unitCost) + "/đv chính" : "") : l.expiresAt ? `HSD ${fmtDate(l.expiresAt)}` : "";
    return (
      <ListItem key={l.id} itemKey={String(l.id)} label={pname(l)} description={[l.lotCode, extra].filter(Boolean).join(" · ")}
        endContent={<HStack gap={1} vAlign="center"><Text weight="semibold">{qtyText(l.qtyShown ?? l.qtyMilli, l.unit)}</Text>{editable ? <IconButton label="Xoá dòng" icon={<Icon icon={Trash2} />} variant="ghost" size="sm" onClick={() => delLine(l.id)} /> : null}</HStack>} />
    );
  };

  const doneStep = d?.transferStatus === "received" ? 2 : d?.status === "posted" ? 1 : 0;
  const ONE_BODY = !id ? create.body : err ? (
    <Banner status="error" title="Không tải được phiếu" endContent={<Button size="sm" label="Thử lại" onClick={reload} />} container="section" collapsible={false} />
  ) : !d ? <VStack gap={2}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={48} index={i} />)}</VStack> : (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        {docDot(d.status)}
        {d.supplierRef ? <Text type="supporting" size="sm">{`Số CT NCC: ${d.supplierRef}`}</Text> : null}
        {d.reason ? <Text type="supporting" size="sm">{d.reason}</Text> : null}
        {d.copiedFrom ? <Text type="supporting" size="sm">Sao chép từ phiếu khác</Text> : null}
      </HStack>
      {d.status === "pending_approval" ? <Banner status="info" title="Phiếu đang chờ quản lý duyệt" container="section" collapsible={false} /> : null}
      {d.mergedInto ? <Banner status="info" title="Phiếu này đã được gộp vào phiếu khác nên không ghi sổ được" container="section" collapsible={false} /> : null}
      {type === "count" && d.lockLots && d.status !== "posted" && d.status !== "cancelled" ? <Banner status="info" title="Đang khoá lô tại vị trí này" description="Không bán / xuất hao hụt cho tới khi ghi sổ hoặc huỷ phiếu kiểm kê." container="section" collapsible={false} /> : null}
      {changed.length ? <Banner status="warning" title={`${changed.length} lô đã thay đổi tồn sau khi chụp số liệu`} description={`${pname(changed[0])}${changed.length > 1 ? " và các lô khác" : ""}: chênh lệch tính trên số hệ thống lúc chụp, kiểm tra lại trước khi ghi sổ.`} container="section" collapsible={false} /> : null}
      {type === "transfer" ? (<>
        <Stepper activeStep={doneStep} label="Tiến trình chuyển kho" density={narrow ? "compact" : "balanced"}><Step step={0} label="Nháp" /><Step step={1} label="Chuyển" /><Step step={2} label="Đã nhận" /></Stepper>
        <Grid columns={{ minWidth: 220 }} gap={3}>
          <Selector label="Kho đi" isDisabled value={String(d.locationId)} onChange={() => {}} options={[{ value: String(d.locationId), label: locs[d.locationId] ?? "Kho đi" }]} />
          <Selector label="Kho nhận" isDisabled value={String(d.toLocationId)} onChange={() => {}} options={[{ value: String(d.toLocationId), label: locs[d.toLocationId] ?? "Kho nhận" }]} />
        </Grid>
        {d.transferStatus === "in_transit" ? <Banner status="info" title="Hàng đang đi đường" description="Chưa bán được ở nguồn lẫn đích." endContent={writer ? <Button size="sm" variant="primary" label="Nhận hàng" icon={<ArrowRightIcon />} onClick={() => setReceiving(true)} /> : undefined} container="section" collapsible={false} /> : null}
        {d.transferStatus === "received" ? <Banner status="success" title={`Đã nhận hàng lúc ${fmtDateTime(d.receivedAt)}`} container="section" collapsible={false} /> : null}
      </>) : null}
      {type === "waste" && editable && PHOTO_VND > 0 && wasteValue >= PHOTO_VND && !(d.attachments ?? []).length ? <Banner status="warning" title={`Giá trị huỷ ${vnd(wasteValue)} từ ${vnd(PHOTO_VND)}: bắt buộc có ảnh chứng từ`} description="Đính ảnh bên dưới trước khi ghi sổ." container="section" collapsible={false} /> : null}
      {type === "waste" && editable && hasQuarantine && !(d.attachments ?? []).length ? <Banner status="warning" title="Có lô cách ly: bắt buộc có ảnh chứng từ" container="section" collapsible={false} /> : null}
      {type === "waste" && editable && WASTE_WARN_BP > 0 && maxWaste >= WASTE_WARN_BP ? <Banner status="warning" title={`Hao hụt lũy kế của lô lên tới ${pctBp(maxWaste)} lượng nhập, có thể cần duyệt`} description="Vượt ngưỡng hao hụt, phiếu sẽ chuyển quản lý duyệt trước khi trừ kho." container="section" collapsible={false} /> : null}
      {editable && writer ? (
        <HStack gap={2} wrap="wrap">
          {!adding ? <Button size={narrow ? "sm" : "md"} variant={type === "count" ? undefined : "primary"} icon={<Icon icon={Plus} />} label="Thêm dòng (quét / tìm)" onClick={() => setAdding(true)} /> : null}
          {type === "count" ? <Button size={narrow ? "sm" : "md"} label="Thêm hàng theo nhóm" icon={<Icon icon={Layers} />} onClick={() => setBulk(true)} /> : null}
          {type === "count" ? <Button size={narrow ? "sm" : "md"} label="Nhập kết quả từ Excel / CSV" icon={<Icon icon={FileSpreadsheet} />} onClick={() => setImporting(true)} data-testid="count-import-open" /> : null}
        </HStack>
      ) : null}
      {editable && writer && !narrow ? (
        <Text type="supporting" size="sm">{type === "count" ? "Phím tắt: Enter xuống ô đếm kế tiếp · F3 tìm / quét hàng · Ctrl+Enter ghi sổ" : "Phím tắt: F3 tìm / quét hàng · Ctrl+Enter ghi sổ"}</Text>
      ) : null}
      {adding && editable ? <LineAdder type={type} docId={d.id} docLocationId={d.locationId} onDone={reload} onCancel={() => setAdding(false)} /> : null}
      {lines.length === 0 ? <Text type="supporting">Chưa có dòng nào.</Text> : narrow ? <List hasDividers>{lines.map(mobileRow)}</List> : <Table<any> data={lines} idKey="id" density="balanced" hasHover columns={columns} />}
      {type === "count" && lines.length ? (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <VStack gap={1} width={narrow ? "100%" : 260}><ProgressBar label="Dòng đã có số đếm" value={counted} max={lines.length} hasValueLabel formatValueLabel={(v, m) => `${v}/${m} dòng`} /></VStack>
          {costOk ? <Text weight="semibold">Tổng chênh lệch: <Num tone={totalDiff < 0 ? "red" : totalDiff > 0 ? "green" : undefined}>{vnd(totalDiff)}</Num></Text> : null}
        </HStack>
      ) : null}
      {type === "waste" && costOk && lines.length ? <HStack hAlign="end"><Text weight="semibold">{`Tổng giá trị huỷ theo giá vốn: ${vnd(wasteValue)}`}</Text></HStack> : null}
      {type === "waste" ? <AttachmentsPanel docId={d.id} editable={d.status === "draft" || d.status === "pending_approval"} attachments={d.attachments ?? []} onChanged={reload} photoVnd={PHOTO_VND} wasteBp={WASTE_WARN_BP} /> : null}
      {type === "receipt" && d.status === "posted" && d.supplierId && writer ? <HStack><Button icon={<Icon icon={Undo2} />} label="Trả hàng NCC" onClick={() => setReturning(true)} /></HStack> : null}
    </VStack>
  );

  const copy = async () => {
    try { const r: any = await post(`/stock-docs/${d.id}/copy`, {}, { silent: true }); toast(`Đã tạo phiếu ${r.code}${r.skipped?.length ? ` (bỏ ${r.skipped.length} dòng không còn hợp lệ)` : ""}`, "ok"); setId(r.id); setRaw(null); setAdding(false); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không sao chép được", "error"); }
  };
  const live = d && (d.status === "draft" || d.status === "pending_approval");
  const footer = !id ? (<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Tạo phiếu nháp" isLoading={create.busy} isDisabled={!create.canSubmit} onClick={create.submit} /></>) : d ? (<>
    {live && writer ? <Button variant="ghost" label="Huỷ phiếu" isLoading={busy} onClick={() => act("cancel")} /> : null}
    {type !== "receipt" && writer && !d.mergedInto ? <Button icon={<Icon icon={Copy} />} label="Sao chép phiếu" onClick={copy} /> : null}
    {editable && writer ? <Button variant="primary" width={narrow ? "100%" : undefined} icon={<Icon icon={type === "transfer" ? Truck : Send} />} label="Ghi sổ" isLoading={busy} isDisabled={!lines.length} onClick={() => act("post")} /> : <Button label="Đóng" onClick={onClose} />}
  </>) : <Button label="Đóng" onClick={onClose} />;

  return (
    <>
      <SideSheet width={WIDTH[type] ?? 800} onClose={onClose} title={id ? `${DOC_TYPES[type] ?? type}${d ? " · " + d.code : ""}` : `${DOC_TYPES[type] ?? type}: phiếu mới`}
        subtitle={d ? [DOC_STATUS[d.status], locs[d.locationId], d.createdAt ? fmtDateTime(d.createdAt) : ""].filter(Boolean).join(" · ") : undefined} footer={footer}>
        {ONE_BODY}
      </SideSheet>
      {receiving && d ? <ReceiveDialog doc={d} onClose={() => setReceiving(false)} onDone={() => { setReceiving(false); reload(); }} /> : null}
      {returning && d ? <ReturnDialog doc={d} onClose={() => setReturning(false)} onDone={() => { setReturning(false); reload(); }} /> : null}
      {bulk && d ? <BulkCountDialog docId={d.id} onClose={() => setBulk(false)} onDone={() => { setBulk(false); reload(); }} /> : null}
      {importing && d ? <CountImportSheet docId={d.id} docCode={d.code} onClose={() => setImporting(false)} onDone={() => { setImporting(false); reload(); }} /> : null}
    </>
  );
}

const ArrowRightIcon = () => <Icon icon={ArrowRight} />;
