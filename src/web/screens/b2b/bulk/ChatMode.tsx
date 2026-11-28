import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, get, items, post } from "../../../api";
import { Badge, Banner, Button, DecInput, EmptyState, Select, Spinner, TextArea } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { money, unitLabel, uuid } from "../../../format";
import { navigate } from "../../../router";
import { useCan } from "../../../store";
import { CreditBlocked, ProductPicker, type ProductLite } from "../kit";
import { QuickProduct, storedUnit, type NewProduct } from "./QuickProduct";
import type { SourceProps } from "./BulkImport";
import "./bulk.css";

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

const nf = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 });
const needs = (r: Row) => !r.skip && (r.status === "choose" || r.status === "missing" || r.status === "unparsed" || !!r.issue);
const rank = (r: Row) => (r.origStatus === "choose" || r.origStatus === "unparsed" ? 0 : r.origStatus === "missing" ? 1 : 2);
const PRODUCT_FIELDS = ["productId", "productName", "baseUnit", "unit", "qty", "qtyMilli", "unitPrice", "lineTotal", "issue", "issueText"] as const;

const SAMPLE = "Bún : 1,5kg\nĐậu : 6 bìa\nTrứng gà : 40 quả\nHành ta bóc : 1kg\nXả : 1kg\nBạc hà : 3 lạng\nMuống : 1 mớ\nTáo : 2kg";

export default function ChatMode({ customerId, customer, deliveryDate, addressId, setBar, setStep }: SourceProps) {
  const can = useCan();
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
    if (edited.current && rows.length && !window.confirm("Đọc lại sẽ bỏ các chỗ bạn đã chọn/sửa. Tiếp tục?")) return;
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

  return (
    <div className="bk-split" data-testid="bulk-chat">
      <div className="card flat bk-left" style={{ padding: 0 }}>
        <div className="bk-head"><h3>Tin nhắn đã dán</h3><Button size="sm" variant="ghost" loading={reading} onClick={() => doRead()}>{read ? "Đọc lại" : "Đọc tin nhắn"}</Button></div>
        <div className="stack" style={{ padding: "var(--s-4)", gap: "var(--s-3)" }}>
          <textarea className="bk-bubble" aria-label="Tin nhắn của khách" rows={Math.min(16, Math.max(9, text.split("\n").length + 1))} placeholder={"Dán tin nhắn Zalo của khách vào đây, mỗi dòng một mặt hàng:\n" + SAMPLE.split("\n").slice(0, 3).join("\n") + "\n…"}
            value={text} onChange={(e) => setText(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t) { e.preventDefault(); setText(t); void doRead(t); } }} />
          <div className="hint">Đọc bằng quy tắc, không gửi ra ngoài. Tên gọi đã chọn được nhớ cho khách này — lần sau tự khớp.</div>
        </div>
      </div>

      <div className="stack" style={{ minWidth: 0 }}>
        {res?.kind === "blocked" && <CreditBlocked details={res.details} orderLink={res.orderId ? <Button onClick={() => navigate(`/b2b-orders/${res.orderId}`)}>Mở đơn đã tạo</Button> : undefined} />}
        {res?.kind === "stock" && (
          <div className="stack"><Banner>Đơn đã tạo nhưng <b>không đủ tồn khả dụng</b> để giữ hàng. Nhập thêm hàng rồi bấm "Giữ hàng lại" trên đơn.</Banner>{res.orderId && <Button onClick={() => navigate(`/b2b-orders/${res.orderId}`)}>Mở đơn</Button>}</div>
        )}
        {reading && !rows.length ? <Spinner /> : !read || !rows.length ? (
          <div className="card flat"><EmptyState title="Chưa có dòng hàng" hint={read ? "Không đọc được dòng nào — kiểm tra lại tin nhắn." : "Dán tin nhắn bên cạnh, hệ thống đọc ngay."} /></div>
        ) : (
          <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="bk-head">
              <h3 data-testid="bk-summary">{active.length} dòng · {stat.ok} khớp{stat.choose ? ` · ${stat.choose} cần chọn` : ""}{stat.missing ? ` · ${stat.missing} chưa có SP` : ""}{stat.bad ? ` · ${stat.bad} cần sửa` : ""}</h3>
              <label className="row" style={{ gap: 8, minHeight: 36 }}><input type="checkbox" style={{ width: 20, height: 20 }} checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span className="small">Nhớ cho khách này</span></label>
            </div>
            <div className="bk-table" role="table" aria-label="Các dòng hàng đã đọc">
              <div className="bk-row bk-th" role="row"><span>Dòng gốc → Sản phẩm</span><span>Số lượng</span><span className="bk-num">Đơn giá</span><span className="bk-num">Thành tiền</span></div>
              {ordered.map((r) => (
                <LineRow key={r.key} r={r} canCreate={canCreate} canUnit={can("products.write")} customerId={customerId}
                  quickOpen={quickFor === r.key} onQuick={(o) => setQuickFor(o ? r.key : null)} onPickOpen={() => setPickFor(r.key)}
                  onChoose={(pid) => choose(r, pid)} onSkip={(s) => patch(r.key, { skip: s })} onRefix={(n, q, u) => refix(r, n, q, u)} onAddUnit={(f) => addUnit(r, f)}
                  onCreated={async (p: NewProduct) => { setQuickFor(null); await choose(r, p.id); }} />
              ))}
            </div>
          </div>
        )}
        {read && rows.length > 0 && (
          <TextArea label="Ghi chú đơn" value={orderNote} onChange={(e) => setOrderNote(e.target.value)} placeholder="Câu chào / dặn của khách (đưa vào ghi chú đơn)" />
        )}
      </div>

      <ProductPicker open={!!pickFor} onClose={() => setPickFor(null)} onPick={(p: ProductLite) => { const r = rows.find((x) => x.key === pickFor); setPickFor(null); if (r) void choose(r, p.id); }} />
    </div>
  );
}

function LineRow({ r, canCreate, canUnit, customerId, quickOpen, onQuick, onPickOpen, onChoose, onSkip, onRefix, onAddUnit, onCreated }: {
  r: Row; canCreate: boolean; canUnit: boolean; customerId: number; quickOpen: boolean; onQuick: (o: boolean) => void; onPickOpen: () => void;
  onChoose: (pid: number) => void; onSkip: (s: boolean) => void; onRefix: (n: string, q: number, u: string) => void; onAddUnit: (f: number) => void; onCreated: (p: NewProduct) => void | Promise<void>;
}) {
  const cls = r.skip ? "skip" : r.status === "choose" || r.status === "unparsed" || r.issue ? "need" : r.status === "missing" ? "miss" : "";
  const qtyText = r.issue === "unit" || r.status === "unparsed" || r.status === "missing" || r.status === "choose"
    ? r.qtyInput != null ? `${nf.format(r.qtyInput)}${r.unitInputText ? " " + r.unitInputText : ""}` : "—"
    : `${nf.format(r.qty ?? 0)} ${unitLabel(r.unit ?? "")}`;
  const sub = r.via === "customer_alias" ? "tên riêng của khách" : r.reason && r.reason !== "Trùng tên sản phẩm" ? r.reason : "";
  return (
    <div className={"bk-row " + cls + (quickOpen ? " top" : "")} role="row" data-status={r.skip ? "skip" : r.issue ? "issue" : r.status}>
      <div role="cell">
        <div className="bk-raw">{r.raw}</div>
        {r.skip ? (
          <div className="bk-act"><span className="bk-sub">Đã bỏ dòng</span><button className="bk-link" onClick={() => onSkip(false)}>Khôi phục</button></div>
        ) : r.status === "unparsed" ? (
          <FixLine r={r} onApply={onRefix} onSkip={() => onSkip(true)} />
        ) : r.status === "choose" ? (
          <>
            <div className="bk-prod">Chọn loại “{r.name}”</div>
            <div className="bk-chips">
              {r.candidates.map((c) => <button key={c.productId} className="bk-chip" onClick={() => onChoose(c.productId)}>{c.name}</button>)}
              <button className="bk-chip dash" onClick={onPickOpen}>Tìm khác…</button>
            </div>
            <div className="bk-act">{canCreate && <button className="bk-link" onClick={() => onQuick(!quickOpen)}>+ Tạo SP “{r.name}”</button>}<button className="bk-link muted" onClick={() => onSkip(true)}>Bỏ dòng</button></div>
            {quickOpen && <QuickProduct initialName={r.name} initialUnit={r.unitInput ? storedUnit(r.unitInput) : undefined} customerId={customerId} onCreated={onCreated} onCancel={() => onQuick(false)} />}
          </>
        ) : r.status === "missing" ? (
          <>
            <div className="bk-prod"><Badge tone="danger">Chưa có SP</Badge> “{r.name}”</div>
            <div className="bk-act">
              {canCreate ? <button className="bk-link" onClick={() => onQuick(!quickOpen)}>Tạo nhanh “{r.name}”</button> : <span className="bk-sub">Nhờ quản lý tạo sản phẩm</span>}
              <button className="bk-link" onClick={onPickOpen}>Chọn SP có sẵn</button>
              <button className="bk-link muted" onClick={() => onSkip(true)}>Bỏ dòng</button>
            </div>
            {quickOpen && <QuickProduct initialName={r.name} initialUnit={r.unitInput ? storedUnit(r.unitInput) : undefined} customerId={customerId} onCreated={onCreated} onCancel={() => onQuick(false)} />}
          </>
        ) : (
          <>
            <div className="bk-prod">{r.productName}{r.status === "guess" && <> <span className="bk-tag" title={r.reason}>đoán</span></>}{sub && r.status !== "guess" ? <span className="bk-sub"> · {sub}</span> : null}</div>
            {r.status === "guess" && sub && <div className="bk-sub">{sub}</div>}
            {r.note && <div className="bk-sub">Ghi chú: {r.note}</div>}
            {r.issue === "unit" && <UnitFix text={r.issueText ?? ""} unitText={r.unitInputText ?? ""} baseUnit={r.baseUnit ?? ""} canUnit={canUnit} onAdd={onAddUnit} />}
            {r.issue === "no_price" && <div className="bk-sub" style={{ color: "var(--warn)" }}>{r.issueText} — đặt giá ở màn Bảng giá rồi đọc lại, hoặc bỏ dòng.</div>}
            <div className="bk-act"><button className="bk-link muted" onClick={onPickOpen}>Đổi</button><button className="bk-link muted" onClick={() => onSkip(true)}>Bỏ dòng</button></div>
          </>
        )}
      </div>
      <div role="cell">{r.status !== "unparsed" && <span className="bk-qty">{qtyText}</span>}</div>
      <div role="cell" className="bk-num">{r.unitPrice != null && !r.skip ? money(r.unitPrice) : "—"}</div>
      <div role="cell" className="bk-num"><b>{r.lineTotal != null && !r.skip ? money(r.lineTotal) : "—"}</b></div>
    </div>
  );
}

function FixLine({ r, onApply, onSkip }: { r: Row; onApply: (n: string, q: number, u: string) => void; onSkip: () => void }) {
  const [name, setName] = useState(r.name);
  const [qty, setQty] = useState<number | "">("");
  const [unit, setUnit] = useState("kg");
  return (
    <div className="bk-mini" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
      <h4>Chưa đọc được dòng này — sửa tay</h4>
      <div style={{ gridColumn: "1 / -1" }}><label className="field"><span className="lbl">Tên hàng</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label></div>
      <DecInput label="Số lượng" value={qty} onChange={setQty} />
      <Select label="Đơn vị" value={unit} onChange={(e) => setUnit(e.target.value)}>
        {[["kg", "kg"], ["lạng", "lạng"], ["g", "g"], ["quả", "quả"], ["bìa", "bìa"], ["mớ", "mớ"], ["bó", "bó"], ["hộp", "hộp"], ["thùng", "thùng"], ["khay", "khay"], ["túi", "túi"], ["chục", "chục"], ["", "(đơn vị chính)"]].map(([v, l]) => <option key={l} value={v}>{l}</option>)}
      </Select>
      <div className="row" style={{ alignItems: "flex-end", gap: 8 }}><Button size="sm" disabled={!name.trim() || !(Number(qty) > 0)} onClick={() => onApply(name.trim(), Number(qty), unit)}>Áp dụng</Button><Button size="sm" variant="ghost" onClick={onSkip}>Bỏ dòng</Button></div>
    </div>
  );
}

/** Gợi ý thêm đơn vị quy đổi cho sản phẩm (1 mớ = ? kg) — dùng chung cho chế độ tin nhắn và bảng Excel. */
export function UnitFix({ text, unitText, baseUnit, canUnit, onAdd }: { text: string; unitText: string; baseUnit: string; canUnit: boolean; onAdd: (f: number) => void }) {
  const [v, setV] = useState<number | "">("");
  return (
    <div className="bk-sub" style={{ color: "var(--warn)" }}>
      {text}
      {canUnit ? (
        <div className="row wrap" style={{ gap: 8, marginTop: 6, alignItems: "flex-end" }}>
          <div style={{ width: 150 }}><DecInput label={`1 ${unitText} = ? ${unitLabel(baseUnit)}`} value={v} onChange={setV} /></div>
          <Button size="sm" disabled={!(Number(v) > 0)} onClick={() => onAdd(Number(v))}>Thêm đơn vị</Button>
        </div>
      ) : <span> — nhờ quản lý thêm đơn vị, hoặc bỏ dòng / chọn sản phẩm khác.</span>}
    </div>
  );
}
