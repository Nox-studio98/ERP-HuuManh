import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, get, items, post } from "../../../api";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Token } from "@astryxdesign/core/Token";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { toast } from "../../../components/toast";
import { money, unitLabel, uuid, NUM_LOCALE } from "../../../format";
import { navigate } from "../../../router";
import { useCan } from "../../../store";
import { type ProductLite } from "../kit";
import { Gate, HStack, VStack, useNarrow } from "../../donsi/kit";
import { QuickProduct, storedUnit, type NewProduct } from "./QuickProduct";
import { CreditBlockedAx, ProductPickDialog, UnitFixAx } from "./AxParts";
import type { SourceProps } from "./BulkImport";
import { confirmDialog } from "../../../components/confirm";

/** Dòng do server trả (POST /bulk-import/parse-chat) + trạng thái thao tác trên màn. */
interface Row {
  key: string;
  raw: string;
  name: string;
  qtyInput: number | null;
  unitInput: string | null;
  unitInputText: string | null;
  note: string | null;
  status: "ok" | "guess" | "choose" | "missing" | "unparsed";
  via?: string;
  reason?: string;
  productId?: number;
  productName?: string;
  candidates: { productId: number; name: string; score: number }[];
  unit?: string;
  qty?: number;
  qtyMilli?: number;
  baseUnit?: string;
  unitPrice?: number;
  lineTotal?: number;
  issue?: "unit" | "no_price";
  issueText?: string;
  skip: boolean;
  /** Nhân viên chọn/tạo sản phẩm cho dòng này → được nhớ thành tên riêng của khách. */
  picked: boolean;
  /** Trạng thái lúc hệ thống đọc (không đổi khi nhân viên xử lý) — dùng sắp xếp và gom "tên chưa nhận ra". */
  origStatus: Row["status"];
}

const nf = new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 3 });
const needs = (r: Row) => !r.skip && (r.status === "choose" || r.status === "missing" || r.status === "unparsed" || !!r.issue);
const rank = (r: Row) => (r.origStatus === "choose" || r.origStatus === "unparsed" ? 0 : r.origStatus === "missing" ? 1 : 2);
const PRODUCT_FIELDS = ["productId", "productName", "baseUnit", "unit", "qty", "qtyMilli", "unitPrice", "lineTotal", "issue", "issueText"] as const;

const SAMPLE = "Bún : 1,5kg\nĐậu : 6 bìa\nTrứng gà : 40 quả\nHành ta bóc : 1kg\nXả : 1kg\nBạc hà : 3 lạng\nMuống : 1 mớ\nTáo : 2kg";

export default function ChatMode({ customerId, customer, deliveryDate, addressId, setBar, setStep }: SourceProps) {
  const can = useCan();
  const nho = useNarrow();
  const canCreate = can("products.write") && can("prices.write");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [orderNote, setOrderNote] = useState("");
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uid, setUid] = useState(() => uuid());
  const [res, setRes] = useState<{ kind: "blocked" | "stock"; details?: any; orderId?: number } | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [quickFor, setQuickFor] = useState<string | null>(null);
  const edited = useRef(false);

  const patch = (key: string, p: Partial<Row>) => { edited.current = true; setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r))); };

  const toRows = (lines: any[]): Row[] =>
    lines.map((l, i) => ({ ...l, key: `${Date.now()}-${i}`, skip: false, picked: false, origStatus: l.status, candidates: l.candidates ?? [] }));

  const doRead = async (t = text) => {
    if (!t.trim()) { toast("Dán tin nhắn của khách vào ô bên trên", "error"); return; }
    if (edited.current && rows.length && !(await confirmDialog({ title: "Đọc lại tin nhắn?", message: "Đọc lại sẽ bỏ các chỗ bạn đã chọn / sửa.", confirmLabel: "Đọc lại", cancelLabel: "Giữ chỗ đã sửa" }))) return;
    setReading(true);
    try {
      const r = await post("/bulk-import/parse-chat", { customerId, text: t }, { silent: true });
      const next = toRows(r.lines);
      setRows(next); setOrderNote(r.orderNote ?? ""); setRead(true); setRes(null); setUid(uuid());
      edited.current = false;
      if (!next.length) toast("Không đọc được dòng hàng nào trong tin nhắn", "error");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không đọc được tin nhắn", "error"); } finally { setReading(false); }
  };

  /** Gắn sản phẩm cho một dòng (server quy đổi đơn vị + tính giá theo bảng giá của khách). */
  const choose = async (r: Row, productId: number, extra: Partial<Row> = {}) => {
    if (r.qtyInput == null) { toast("Dòng chưa có số lượng — sửa dòng trước", "error"); return; }
    try {
      const d = await post("/bulk-import/resolve", { customerId, productId, qty: r.qtyInput, unit: r.unitInput }, { silent: true });
      const p: Partial<Row> = { status: "ok", via: undefined, reason: undefined, picked: true, skip: false, ...extra };
      for (const k of PRODUCT_FIELDS) (p as any)[k] = d[k];
      patch(r.key, p);
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không chọn được sản phẩm", "error"); }
  };

  /** Dòng "Chưa đọc được": ghép lại thành một dòng chuẩn rồi đọc lại riêng dòng đó. */
  const refix = async (r: Row, name: string, qty: number, unit: string) => {
    try {
      const d = await post("/bulk-import/parse-chat", { customerId, text: `${name} : ${qty}${unit ? " " + unit : ""}` }, { silent: true });
      const l = d.lines?.[0];
      if (!l || l.status === "unparsed") { toast("Vẫn chưa đọc được — nhập tên và số lượng", "error"); return; }
      patch(r.key, { ...l, candidates: l.candidates ?? [], origStatus: l.status, skip: false, picked: false });
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không đọc được dòng", "error"); }
  };

  const addUnit = async (r: Row, perUnit: number) => {
    if (!r.productId || !r.unitInput) return;
    try {
      await post("/bulk-import/product-unit", { productId: r.productId, unit: storedUnit(r.unitInput), factorMilli: Math.round(perUnit * 1000) }, { silent: true });
      await choose(r, r.productId, { picked: r.picked });
      toast("Đã thêm đơn vị cho sản phẩm", "ok");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được đơn vị", "error"); }
  };

  const ordered = useMemo(() => [...rows].sort((a, b) => rank(a) - rank(b)), [rows]);
  const active = rows.filter((r) => !r.skip);
  const pending = rows.filter(needs).length;
  const subtotal = active.reduce((s, r) => s + (r.lineTotal ?? 0), 0);
  const stat = {
    ok: active.filter((r) => (r.status === "ok" || r.status === "guess") && !r.issue).length,
    choose: active.filter((r) => r.status === "choose").length,
    missing: active.filter((r) => r.status === "missing").length,
    bad: active.filter((r) => r.status === "unparsed" || (r.issue && r.status !== "choose" && r.status !== "missing")).length,
  };

  const submit = async () => {
    if (!addressId) { toast("Khách chưa có địa chỉ giao", "error"); return; }
    const lines = active.map((r) => ({ productId: r.productId!, unit: r.unit!, qty: r.qty! }));
    const aliasesToRemember = remember ? active.filter((r) => r.picked && r.name && r.productId).map((r) => ({ alias: r.name, productId: r.productId!, unit: r.unitInput ? r.unit ?? null : null })) : [];
    const unmatchedNames = [...new Set(rows.filter((r) => r.origStatus !== "ok" && r.origStatus !== "unparsed" && r.name).map((r) => r.name))];
    setBusy(true);
    try {
      const o = await post("/b2b/orders", {
        customerId, addressId: Number(addressId), deliveryDate, note: orderNote.trim() || undefined, lines, clientUuid: uid,
        ...(aliasesToRemember.length ? { aliasesToRemember } : {}), ...(unmatchedNames.length ? { unmatchedNames } : {}),
      }, { silent: true });
      toast(`Đã tạo đơn ${o.code}${o.status === "confirmed" ? " và giữ hàng" : ""}`, "ok");
      navigate(`/b2b-orders/${o.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "credit_blocked") setRes({ kind: "blocked", details: e.details, orderId: e.details?.orderId });
      else if (e instanceof ApiError && e.code === "insufficient_stock") {
        let id: number | undefined;
        try { id = items<any>(await get("/b2b/orders", { customerId, status: "new", limit: 1 }, { silent: true }))[0]?.id; } catch { /* bỏ qua */ }
        setRes({ kind: "stock", orderId: id });
      } else toast(e instanceof ApiError ? e.message : "Không tạo được đơn", "error");
    } finally { setBusy(false); }
  };

  // Thanh dưới dính đáy + thanh bước do khung quản lý
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    if (!read || !rows.length || res) { setBar(null); setStep(read && rows.length ? 3 : 1); return; }
    setStep(pending ? 2 : 3);
    setBar({ rows: active.length, subtotal, pending, busy, onCreate: () => submitRef.current() });
  }, [read, rows, res, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setBar(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const rowCols = [
    { key: "raw", header: "Dòng gốc → Sản phẩm", width: proportional(4, { minWidth: 260 }), renderCell: (r: Row) => (
      <LineRow r={r} canCreate={canCreate} canUnit={can("products.write")} customerId={customerId}
        quickOpen={quickFor === r.key} onQuick={(o) => setQuickFor(o ? r.key : null)} onPickOpen={() => setPickFor(r.key)}
        onChoose={(pid) => choose(r, pid)} onSkip={(s) => patch(r.key, { skip: s })} onRefix={(n, q, u) => refix(r, n, q, u)} onAddUnit={(f) => addUnit(r, f)}
        onCreated={async (p: NewProduct) => { setQuickFor(null); await choose(r, p.id); }} />) },
    { key: "qty", header: "Số lượng", width: pixel(130), renderCell: (r: Row) => <Text>{r.status !== "unparsed" ? qtyTextOf(r) : ""}</Text> },
    { key: "price", header: "Đơn giá", align: "end", width: pixel(110), renderCell: (r: Row) => <Text hasTabularNumbers justify="end" display="block">{r.unitPrice != null && !r.skip ? money(r.unitPrice) : "—"}</Text> },
    { key: "total", header: "Thành tiền", align: "end", width: pixel(120), renderCell: (r: Row) => <Text hasTabularNumbers weight="semibold" justify="end" display="block">{r.lineTotal != null && !r.skip ? money(r.lineTotal) : "—"}</Text> },
  ];

  return (
    <Grid columns={nho ? 1 : { minWidth: 320, repeat: "fit" }} gap={4} data-testid="bulk-chat">
      <Card padding={3}>
        <VStack gap={3}>
          <HStack justify="between" align="center" gap={2}><Heading level={5}>Tin nhắn đã dán</Heading><Button label={read ? "Đọc lại" : "Đọc tin nhắn"} size="sm" variant={read ? "ghost" : "primary"} isLoading={reading} onClick={() => doRead()} /></HStack>
          <TextArea label="Tin nhắn của khách" rows={Math.min(16, Math.max(9, text.split("\n").length + 1))} value={text} onChange={setText}
            placeholder={"Dán tin nhắn Zalo của khách vào đây, mỗi dòng một mặt hàng:\n" + SAMPLE.split("\n").slice(0, 3).join("\n") + "\n…"}
            onPaste={(e: any) => { const t = e.clipboardData?.getData("text"); if (t) { e.preventDefault(); setText(t); void doRead(t); } }} />
          <Text type="supporting" size="xsm">Đọc bằng quy tắc, không gửi ra ngoài. Tên gọi đã chọn được nhớ cho khách này — lần sau tự khớp.</Text>
        </VStack>
      </Card>

      <VStack gap={3}>
        {res?.kind === "blocked" && <CreditBlockedAx details={res.details} orderLink={res.orderId ? <Button label="Mở đơn đã tạo" onClick={() => navigate(`/b2b-orders/${res.orderId}`)} /> : undefined} />}
        {res?.kind === "stock" && (
          <Banner status="warning" title="Đơn đã tạo nhưng không đủ tồn khả dụng để giữ hàng" description="Nhập thêm hàng rồi bấm “Giữ hàng lại” trên đơn." endContent={res.orderId ? <Button label="Mở đơn" size="sm" onClick={() => navigate(`/b2b-orders/${res.orderId}`)} /> : undefined} />
        )}
        <Gate loading={reading && !rows.length} empty={!read || !rows.length} emptyTitle="Chưa có dòng hàng" emptyHint={read ? "Không đọc được dòng nào — kiểm tra lại tin nhắn." : "Dán tin nhắn bên cạnh, hệ thống đọc ngay."}>
          <Card padding={0}>
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2} wrap="wrap" padding={3}>
                <Heading level={6} data-testid="bk-summary">{active.length} dòng · {stat.ok} khớp{stat.choose ? ` · ${stat.choose} cần chọn` : ""}{stat.missing ? ` · ${stat.missing} chưa có SP` : ""}{stat.bad ? ` · ${stat.bad} cần sửa` : ""}</Heading>
                <CheckboxInput label="Nhớ cho khách này" value={remember} onChange={(v: boolean) => setRemember(v)} />
              </HStack>
              {nho ? (
                <VStack gap={2} padding={3} role="table" aria-label="Các dòng hàng đã đọc">
                  {ordered.map((r) => <Card key={r.key} padding={3} variant="muted" data-testid="bk-row" data-status={r.skip ? "skip" : r.issue ? "issue" : r.status}><VStack gap={2}>{(rowCols[0] as any).renderCell(r)}<HStack justify="between"><Text type="supporting" size="sm">{r.status !== "unparsed" ? qtyTextOf(r) : ""}</Text><Text weight="semibold" hasTabularNumbers>{r.lineTotal != null && !r.skip ? money(r.lineTotal) : "—"}</Text></HStack></VStack></Card>)}
                </VStack>
              ) : <Table data={ordered as any[]} columns={rowCols as any} idKey="key" density="compact" verticalAlign="top" />}
            </VStack>
          </Card>
        </Gate>
        {read && rows.length > 0 && <TextArea label="Ghi chú đơn" rows={2} value={orderNote} onChange={setOrderNote} placeholder="Câu chào / dặn của khách (đưa vào ghi chú đơn)" />}
      </VStack>

      <ProductPickDialog open={!!pickFor} onClose={() => setPickFor(null)} onPick={(p: ProductLite) => { const r = rows.find((x) => x.key === pickFor); setPickFor(null); if (r) void choose(r, p.id); }} />
    </Grid>
  );
}

const qtyTextOf = (r: Row) =>
  r.issue === "unit" || r.status === "unparsed" || r.status === "missing" || r.status === "choose"
    ? r.qtyInput != null ? `${nf.format(r.qtyInput)}${r.unitInputText ? " " + r.unitInputText : ""}` : "—"
    : `${nf.format(r.qty ?? 0)} ${unitLabel(r.unit ?? "")}`;

function LineRow({ r, canCreate, canUnit, customerId, quickOpen, onQuick, onPickOpen, onChoose, onSkip, onRefix, onAddUnit, onCreated }: {
  r: Row; canCreate: boolean; canUnit: boolean; customerId: number; quickOpen: boolean; onQuick: (o: boolean) => void; onPickOpen: () => void;
  onChoose: (pid: number) => void; onSkip: (s: boolean) => void; onRefix: (n: string, q: number, u: string) => void; onAddUnit: (f: number) => void; onCreated: (p: NewProduct) => void | Promise<void>;
}) {
  const sub = r.via === "customer_alias" ? "tên riêng của khách" : r.reason && r.reason !== "Trùng tên sản phẩm" ? r.reason : "";
  const link = (label: string, onClick: () => void) => <Button label={label} variant="ghost" size="sm" onClick={onClick} />;
  const quick = quickOpen && <QuickProduct initialName={r.name} initialUnit={r.unitInput ? storedUnit(r.unitInput) : undefined} customerId={customerId} onCreated={onCreated} onCancel={() => onQuick(false)} />;
  return (
    <VStack gap={1} data-testid="bk-line" data-status={r.skip ? "skip" : r.issue ? "issue" : r.status}>
      <Text type="supporting" size="xsm">{r.raw}</Text>
      {r.skip ? (
        <HStack gap={2} align="center"><Text type="supporting" size="sm">Đã bỏ dòng</Text>{link("Khôi phục", () => onSkip(false))}</HStack>
      ) : r.status === "unparsed" ? (
        <FixLine r={r} onApply={onRefix} onSkip={() => onSkip(true)} />
      ) : r.status === "choose" ? (
        <>
          <Text weight="semibold">Chọn loại “{r.name}”</Text>
          <HStack gap={1} wrap="wrap">
            {r.candidates.map((c) => <Button key={c.productId} size="sm" label={c.name} onClick={() => onChoose(c.productId)} />)}
            <Button size="sm" variant="ghost" label="Tìm khác…" onClick={onPickOpen} />
          </HStack>
          <HStack gap={1} wrap="wrap">{canCreate && link(`+ Tạo SP “${r.name}”`, () => onQuick(!quickOpen))}{link("Bỏ dòng", () => onSkip(true))}</HStack>
          {quick}
        </>
      ) : r.status === "missing" ? (
        <>
          <HStack gap={1} align="center" wrap="wrap"><Badge variant="error" label="Chưa có SP" /><Text weight="semibold">“{r.name}”</Text></HStack>
          <HStack gap={1} wrap="wrap" align="center">
            {canCreate ? link(`Tạo nhanh “${r.name}”`, () => onQuick(!quickOpen)) : <Text type="supporting" size="sm">Nhờ quản lý tạo sản phẩm</Text>}
            {link("Chọn SP có sẵn", onPickOpen)}{link("Bỏ dòng", () => onSkip(true))}
          </HStack>
          {quick}
        </>
      ) : (
        <>
          <HStack gap={1} align="center" wrap="wrap"><Text weight="semibold">{r.productName}</Text>{r.status === "guess" && <Badge variant="warning" label="đoán" />}{sub && r.status !== "guess" ? <Text type="supporting" size="xsm">· {sub}</Text> : null}</HStack>
          {r.status === "guess" && sub && <Text type="supporting" size="xsm">{sub}</Text>}
          {r.note && <Text type="supporting" size="xsm">Ghi chú: {r.note}</Text>}
          {r.issue === "unit" && <UnitFixAx text={r.issueText ?? ""} unitText={r.unitInputText ?? ""} baseUnit={r.baseUnit ?? ""} canUnit={canUnit} onAdd={onAddUnit} />}
          {r.issue === "no_price" && <Text size="xsm" weight="semibold">{r.issueText} — đặt giá ở màn Bảng giá rồi đọc lại, hoặc bỏ dòng.</Text>}
          <HStack gap={1}>{link("Đổi", onPickOpen)}{link("Bỏ dòng", () => onSkip(true))}</HStack>
        </>
      )}
    </VStack>
  );
}

const FIX_UNITS: [string, string][] = [["kg", "kg"], ["lạng", "lạng"], ["g", "g"], ["quả", "quả"], ["bìa", "bìa"], ["mớ", "mớ"], ["bó", "bó"], ["hộp", "hộp"], ["thùng", "thùng"], ["khay", "khay"], ["túi", "túi"], ["chục", "chục"], ["", "(đơn vị chính)"]];
function FixLine({ r, onApply, onSkip }: { r: Row; onApply: (n: string, q: number, u: string) => void; onSkip: () => void }) {
  const [name, setName] = useState(r.name);
  const [qty, setQty] = useState<number | null>(null);
  const [unit, setUnit] = useState("kg");
  return (
    <Card padding={3} variant="muted">
      <VStack gap={2}>
        <Text weight="semibold">Chưa đọc được dòng này — sửa tay</Text>
        <TextInput label="Tên hàng" value={name} onChange={setName} />
        <HStack gap={2} wrap="wrap" align="end">
          <NumberInput label="Số lượng" hasClear value={qty ?? undefined} onChange={(v: number | null) => setQty(v)} min={0} step={0.5} width={140} />
          <Selector label="Đơn vị" value={unit} onChange={setUnit} width={170} options={FIX_UNITS.map(([value, label]) => ({ value, label }))} />
        </HStack>
        <HStack gap={2}><Button size="sm" variant="primary" label="Áp dụng" isDisabled={!name.trim() || !(Number(qty) > 0)} onClick={() => onApply(name.trim(), Number(qty), unit)} /><Button size="sm" variant="ghost" label="Bỏ dòng" onClick={onSkip} /></HStack>
      </VStack>
    </Card>
  );
}
