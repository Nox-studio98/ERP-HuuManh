import "./bulk-sheet.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, get, post } from "../../../api";
import { Badge, Banner, Button, Card, Input, Sheet } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { money, uuid } from "../../../format";
import { Lnk, q3, ymd } from "../kit";
import { ProductPicker, type Prod } from "../../d4/shared";

/** Kết quả `POST /bulk-import/parse-sheet` (đã camelize). */
export type SheetColumn = {
  index: number; header: string; norm: string; duplicateOf: number | null;
  status: "saved" | "skipped" | "exact" | "guess" | "unmapped"; addressId: number | null; addressLabel: string | null; candidates: Addr[];
};
type Addr = { id: number; label: string };
type SheetRow = { line: number; name: string; unit: string | null; declaredTotal: number | null; cells: (number | null)[]; sum: number; totalMismatch: boolean };
type Parsed = {
  customer: { id: number; name: string }; addresses: Addr[]; columns: SheetColumn[]; rows: SheetRow[];
  warnings: { kind: string; message: string; line?: number }[]; droppedEmptyColumns: string[];
  credit: { balance: number; openOrders: number; creditLimit: number; overdueCount: number; available: number };
};
type Choice = number | "skip" | null; // địa chỉ giao | bỏ cột | chưa ghép
type Picked = { id: number; name: string; unit: string; unitFallback: boolean };
type Price = { unitPrice: number | null; factorMilli: number };
type Created = { batchId: string; creditBlocked: boolean; approvalId: number | null; total: number; orders: { id: number; code: string; addressId: number; status: string; total: number }[] };

export interface SheetReadyState { branches: number; items: number; blocking: number; total: number; canCreate: boolean }
export interface SheetModeProps {
  customerId: number;
  /** YYYY-MM-DD */
  deliveryDate: string;
  /** gọi mỗi khi trạng thái bảng đổi (để khung màn hiển thị nút/đếm riêng nếu muốn) */
  onReady?: (s: SheetReadyState) => void;
  /** gọi sau khi tạo lô thành công (hoặc lô chờ duyệt) */
  onCreated?: (r: Created) => void;
}

const ckey = (p: number, u: string) => `${p}|${u}`;
const lineAmt = (price: number, qty: number, factor: number) => Math.round((price * Math.round(qty * factor)) / 1000);
/** ĐVT khách ghi → đơn vị có trong danh mục của sản phẩm; không có thì dùng đơn vị chính. */
function pickUnit(p: Prod, sheetUnit: string | null): { unit: string; fallback: boolean } {
  const want = (sheetUnit ?? "").trim().toLowerCase();
  if (!want) return { unit: p.baseUnit, fallback: false };
  const all = [p.baseUnit, ...(p.units ?? []).map((u) => u.unit)];
  const hit = all.find((u) => u.toLowerCase() === want);
  return hit ? { unit: hit, fallback: false } : { unit: p.baseUnit, fallback: true };
}

export default function SheetMode({ customerId, deliveryDate, onReady, onCreated }: SheetModeProps) {
  const [tsv, setTsv] = useState("");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [parsing, setParsing] = useState(false);
  const [choice, setChoice] = useState<Record<number, Choice>>({});
  const [prod, setProd] = useState<Record<number, Picked>>({}); // theo số dòng trong bảng dán
  const [prices, setPrices] = useState<Record<string, Price>>({});
  const [pickLine, setPickLine] = useState<number | null>(null);
  const [addCol, setAddCol] = useState<{ col: SheetColumn; label: string; address: string } | null>(null);
  const [mobCol, setMobCol] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dup, setDup] = useState<any[] | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  const uuidRef = useRef(uuid());

  // đổi khách / ngày giao → bỏ kết quả cũ (bảng ghép theo khách)
  useEffect(() => { setParsed(null); setDone(null); setDup(null); }, [customerId]);

  const readSheet = async () => {
    if (!tsv.trim()) return toast("Hãy dán bảng từ Excel / Google Sheets vào ô trên", "error");
    setParsing(true);
    try {
      const r = await post<Parsed>("/bulk-import/parse-sheet", { customerId, tsv });
      setParsed(r);
      setChoice(Object.fromEntries(r.columns.map((c) => [c.index, c.status === "skipped" ? "skip" : c.addressId])));
      setProd({}); setPrices({}); setDone(null); setDup(null); uuidRef.current = uuid();
      setMobCol(r.columns[0]?.index ?? null);
    } catch { /* toast do api() hiển thị */ } finally { setParsing(false); }
  };

  // ---------- dữ liệu suy ra ----------
  const model = useMemo(() => {
    if (!parsed) return null;
    const cols = parsed.columns;
    const usedBy = new Map<number, number>(); // addressId -> số cột dùng
    for (const c of cols) { const v = choice[c.index]; if (typeof v === "number") usedBy.set(v, (usedBy.get(v) ?? 0) + 1); }
    const active = cols.filter((c) => typeof choice[c.index] === "number") as SheetColumn[];
    const dupCols = active.filter((c) => (usedBy.get(choice[c.index] as number) ?? 0) > 1);
    const unmapped = cols.filter((c) => choice[c.index] == null);
    const skipped = cols.filter((c) => choice[c.index] === "skip");
    const ci = (c: SheetColumn) => cols.indexOf(c);
    const hasQty = (r: SheetRow) => active.some((c) => r.cells[ci(c)] != null);
    const unlinked = parsed.rows.filter((r) => hasQty(r) && !prod[r.line]);
    const noPrice = parsed.rows.filter((r) => { const p = prod[r.line]; if (!p || !hasQty(r)) return false; const pr = prices[ckey(p.id, p.unit)]; return pr !== undefined && pr.unitPrice == null; });
    const orders = active.map((c) => {
      const i = ci(c);
      const lines = parsed.rows.filter((r) => r.cells[i] != null && prod[r.line]).map((r) => ({ row: r, qty: r.cells[i] as number, p: prod[r.line] }));
      let amount = 0, priced = lines.length === parsed.rows.filter((r) => r.cells[i] != null).length;
      for (const l of lines) { const pr = prices[ckey(l.p.id, l.p.unit)]; if (pr?.unitPrice == null) { priced = false; continue; } amount += lineAmt(pr.unitPrice, l.qty, pr.factorMilli); }
      return { col: c, addressId: choice[c.index] as number, lines, amount, priced, lineCount: parsed.rows.filter((r) => r.cells[i] != null).length };
    }).filter((o) => o.lineCount > 0);
    const blocking = unmapped.length + dupCols.length + unlinked.length + noPrice.length;
    const total = orders.reduce((s, o) => s + o.amount, 0);
    const items = parsed.rows.filter(hasQty).length;
    return { cols, active, unmapped, skipped, dupCols, unlinked, noPrice, orders, blocking, total, items, ci, hasQty };
  }, [parsed, choice, prod, prices]);

  // giá bán của khách cho các (sản phẩm, đơn vị) đã chọn
  useEffect(() => {
    const need = Object.values(prod).filter((p) => !(ckey(p.id, p.unit) in prices));
    if (!need.length) return;
    const uniq = [...new Map(need.map((p) => [ckey(p.id, p.unit), { productId: p.id, unit: p.unit }])).values()];
    let live = true;
    post<{ items: { productId: number; unit: string; unitPrice: number | null; factorMilli: number }[] }>("/bulk-import/prices", { customerId, items: uniq }, { silent: true })
      .then((r) => live && setPrices((m) => ({ ...m, ...Object.fromEntries(r.items.map((x) => [ckey(x.productId, x.unit), { unitPrice: x.unitPrice, factorMilli: x.factorMilli }])) })))
      .catch(() => {});
    return () => { live = false; };
  }, [prod]); // eslint-disable-line

  const ready: SheetReadyState = { branches: model?.orders.length ?? 0, items: model?.items ?? 0, blocking: model?.blocking ?? 0, total: model?.total ?? 0, canCreate: !!model && model.blocking === 0 && model.orders.length > 0 };
  const readyKey = JSON.stringify(ready);
  useEffect(() => { onReady?.(ready); }, [readyKey]); // eslint-disable-line

  // ---------- thao tác ----------
  const setCol = (c: SheetColumn, v: string) => {
    if (v === "new") { setAddCol({ col: c, label: c.header, address: "" }); return; }
    setChoice((m) => ({ ...m, [c.index]: v === "" ? null : v === "skip" ? "skip" : Number(v) }));
  };
  const saveBranch = async () => {
    if (!addCol || !parsed) return;
    try {
      const r: any = await post(`/customers/${customerId}/addresses`, { label: addCol.label.trim(), address: addCol.address.trim() });
      const a = [...(r.addresses ?? [])].reverse().find((x: any) => x.label === addCol.label.trim());
      if (!a) throw new Error("no address");
      setParsed({ ...parsed, addresses: [...parsed.addresses, { id: a.id, label: a.label }] });
      setChoice((m) => ({ ...m, [addCol.col.index]: a.id }));
      toast(`Đã thêm chi nhánh “${a.label}”`, "ok");
      setAddCol(null);
    } catch (e) { if (!(e instanceof ApiError)) toast("Không thêm được chi nhánh", "error"); }
  };
  const pickProduct = (line: number, p: Prod) => {
    const row = parsed!.rows.find((r) => r.line === line)!;
    const u = pickUnit(p, row.unit);
    setProd((m) => ({ ...m, [line]: { id: p.id, name: p.name, unit: u.unit, unitFallback: u.fallback } }));
  };

  const submit = async (allowDuplicate = false) => {
    if (!parsed || !model) return;
    setSubmitting(true);
    try {
      const remember = parsed.columns.filter((c) => c.duplicateOf == null).flatMap((c) => {
        const v = choice[c.index];
        if (v == null) return [];
        const orig = c.status === "skipped" ? "skip" : c.addressId;
        if ((c.status === "saved" || c.status === "exact" || c.status === "skipped") && v === orig) return [];
        return [{ columnNorm: c.norm, columnLabel: c.header, addressId: v === "skip" ? null : v }];
      });
      const r = await post<Created & { replay: boolean }>("/b2b/orders/batch", {
        customerId, deliveryDate, source: "sheet", clientUuid: uuidRef.current, allowDuplicate,
        orders: model.orders.map((o) => ({ addressId: o.addressId, lines: o.lines.map((l) => ({ productId: l.p.id, unit: l.p.unit, qty: l.qty })) })),
        columnsToRemember: remember,
      }, { silent: true });
      setDone(r); setDup(null); onCreated?.(r);
      toast(r.creditBlocked ? "Lô vượt hạn mức — đã gửi chủ cửa hàng duyệt" : `Đã tạo ${r.orders.length} đơn sỉ`, r.creditBlocked ? "info" : "ok");
    } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate_batch") setDup(e.details?.batches ?? []);
      else toast(e instanceof ApiError ? e.message : "Không tạo được lô đơn", "error");
    } finally { setSubmitting(false); }
  };

  // ---------- giao diện ----------
  if (done) return <Result done={done} parsed={parsed} onAgain={() => { setDone(null); setParsed(null); setTsv(""); uuidRef.current = uuid(); }} />;

  const paste = (
    <Card title="Dán bảng khách gửi">
      <div className="stack bs-paste">
        <p className="hint" style={{ margin: 0 }}>Mở file Excel / Google Sheets của khách, chọn cả vùng ô (gồm dòng tiêu đề), copy rồi dán vào đây. Hàng = mặt hàng, cột = chi nhánh; ô trống là không đặt.</p>
        <textarea aria-label="Bảng dán từ Excel" value={tsv} onChange={(e) => setTsv(e.target.value)} placeholder={"TÊN NVL\tĐVT GỌI HÀNG\tTỔNG SL\tXã Đàn\tLáng Hạ\nBắp cải trắng\tkg\t4\t3.\t1."} />
        <div className="row wrap"><Button loading={parsing} onClick={readSheet}>Đọc bảng</Button>{parsed && <Button variant="ghost" onClick={() => setTsv("")}>Xoá ô dán</Button>}</div>
      </div>
    </Card>
  );
  if (!parsed || !model) return paste;

  const totalBad = parsed.rows.filter((r) => r.totalMismatch).length;
  const cr = parsed.credit;
  const after = cr.balance + cr.openOrders + model.total;
  const over = cr.creditLimit > 0 && after > cr.creditLimit;
  const blocked = over || cr.overdueCount > 0;
  const pct = cr.creditLimit > 0 ? Math.min(100, Math.round((after / cr.creditLimit) * 100)) : 0;
  const optsFor = (c: SheetColumn) => {
    const mine = choice[c.index];
    const taken = new Set(Object.entries(choice).filter(([k, v]) => Number(k) !== c.index && typeof v === "number").map(([, v]) => v as number));
    return parsed.addresses.filter((a) => a.id === mine || !taken.has(a.id));
  };
  const colSelect = (c: SheetColumn) => (
    <select className={"bs-sel" + (choice[c.index] == null || model.dupCols.includes(c) ? " warn" : "")} aria-label={`Chi nhánh giao cho cột ${c.header}`} value={choice[c.index] == null ? "" : String(choice[c.index])} onChange={(e) => setCol(c, e.target.value)}>
      <option value="">— Chọn chi nhánh —</option>
      {optsFor(c).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      <option value="new">+ Thêm chi nhánh mới…</option>
      <option value="skip">Bỏ cột này</option>
    </select>
  );
  const shownCols = model.cols.filter((c) => choice[c.index] !== "skip");
  const orderOf = (c: SheetColumn) => model.orders.find((o) => o.col.index === c.index);
  const todo: ReactNode[] = [];
  model.unmapped.forEach((c) => todo.push(<div key={"u" + c.index}><i>!</i><span>Cột <b>“{c.header}”</b> chưa ghép chi nhánh — chọn chi nhánh, thêm mới hoặc bỏ cột.</span></div>));
  model.dupCols.forEach((c) => todo.push(<div key={"d" + c.index}><i>!</i><span>Cột <b>“{c.header}”</b> trùng chi nhánh với một cột khác — mỗi chi nhánh chỉ một đơn.</span></div>));
  model.unlinked.slice(0, 6).forEach((r) => todo.push(<div key={"p" + r.line}><i>!</i><span>Chọn sản phẩm cho <b>“{r.name}”</b>. <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>Chọn</button></span></div>));
  if (model.unlinked.length > 6) todo.push(<div key="pm" className="n"><i>…</i><span>và {model.unlinked.length - 6} mặt hàng khác chưa chọn sản phẩm</span></div>);
  model.noPrice.forEach((r) => todo.push(<div key={"n" + r.line}><i>!</i><span><b>{prod[r.line].name}</b> chưa có giá bán cho khách này.</span></div>));
  parsed.rows.filter((r) => r.totalMismatch).slice(0, 5).forEach((r) => todo.push(<div key={"t" + r.line} className="i"><i>ⓘ</i><span><b>{r.name}</b>: khách ghi TỔNG {q3(r.declaredTotal)} nhưng cộng các cột được {q3(r.sum)} — đơn tạo theo các cột.</span></div>));
  if (totalBad > 5) todo.push(<div key="tm" className="i"><i>ⓘ</i><span>và {totalBad - 5} hàng lệch TỔNG khác</span></div>);
  parsed.warnings.filter((w) => ["bad_cell", "negative_cell", "no_name", "header_guess", "duplicate_column"].includes(w.kind)).slice(0, 4).forEach((w, i) => todo.push(<div key={"w" + i} className="i"><i>ⓘ</i><span>{w.message}</span></div>));
  parsed.droppedEmptyColumns.forEach((h) => todo.push(<div key={"e" + h} className="i"><i>ⓘ</i><span>Cột “{h}” trống cả cột — đã bỏ qua.</span></div>));
  model.skipped.forEach((c) => todo.push(<div key={"s" + c.index} className="i"><i>ⓘ</i><span>Cột “{c.header}” đã bỏ — không tạo đơn. <button className="bs-linkbtn" onClick={() => setChoice((m) => ({ ...m, [c.index]: null }))}>Hoàn tác</button></span></div>));
  parsed.columns.filter((c) => c.status === "guess" && choice[c.index] === c.addressId).forEach((c) => todo.push(<div key={"g" + c.index} className="i"><i>ⓘ</i><span>Cột “{c.header}” tự ghép với <b>{c.addressLabel}</b> (đoán theo tên) — kiểm tra lại.</span></div>));

  const prodCell = (r: SheetRow) => {
    const p = prod[r.line];
    if (!p) return <><b style={{ color: "var(--muted)" }}>{r.name}</b><span className="alias"><span className="badge danger">Chưa chọn SP</span> <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>Chọn sản phẩm</button></span></>;
    return <><b>{p.name}</b><span className="alias">“{r.name}” · <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>đổi</button></span></>;
  };
  const unitCell = (r: SheetRow) => { const p = prod[r.line]; return p ? <>{p.unit}{p.unitFallback && <span className="alias" title={`Khách ghi “${r.unit}”`}>khách ghi “{r.unit}”</span>}</> : <>{r.unit ?? "—"}</>; };
  const colMoney = (o?: { amount: number; priced: boolean }) => (o ? (o.priced ? money(o.amount) : <span className="muted" title="Còn dòng chưa có giá / chưa chọn sản phẩm">≥ {money(o.amount)}</span>) : "—");
  const activeMob = model.cols.find((c) => c.index === mobCol) ?? model.cols[0];

  return (
    <div className="bs">
      <Card title="Bảng khách gửi" actions={<Button variant="ghost" size="sm" onClick={() => { setParsed(null); }}>Dán lại</Button>}>
        <div className="bs-badges">
          <Badge tone="ok">{parsed.rows.length} mặt hàng</Badge><Badge tone="info">{parsed.columns.length} cột chi nhánh</Badge>
          {model.unmapped.length > 0 && <Badge tone="warn">{model.unmapped.length} cột chưa ghép</Badge>}
          {totalBad > 0 && <Badge tone="danger">{totalBad} hàng lệch TỔNG</Badge>}
          <span className="hint">Khách: <b>{parsed.customer.name}</b> · giao {ymd(deliveryDate)}</span>
        </div>
      </Card>

      <div className="bs-layout">
        <div className="stack min0">
          <Card title="Hàng × chi nhánh">
            {/* máy tính: lưới như file khách */}
            <div className="bs-desk">
              <div className="bs-gridwrap">
                <table className="bs-g">
                  <thead><tr>
                    <th className="c1">Mặt hàng</th><th style={{ textAlign: "left" }}>ĐVT</th><th>TỔNG khách</th>
                    {shownCols.map((c) => <th key={c.index} className={"br" + (choice[c.index] == null || model.dupCols.includes(c) ? " warn" : "")}><div className="bs-th"><span>{c.header}</span>{colSelect(c)}</div></th>)}
                  </tr></thead>
                  <tbody>
                    {parsed.rows.map((r) => (
                      <tr key={r.line} className={!prod[r.line] && model.hasQty(r) ? "need" : ""}>
                        <td className="c1">{prodCell(r)}</td>
                        <td className="unit">{unitCell(r)}</td>
                        <td className={"tot " + (r.declaredTotal == null ? "" : r.totalMismatch ? "bad" : "ok")}>{r.declaredTotal == null ? "—" : <>{q3(r.declaredTotal)}{r.totalMismatch && <span className="small"> ≠ {q3(r.sum)}</span>}</>}</td>
                        {shownCols.map((c) => { const v = r.cells[model.ci(c)]; return <td key={c.index} className={v == null ? "e" : ""}>{v == null ? "—" : q3(v)}</td>; })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td className="c1">Tiền hàng / chi nhánh</td><td></td><td></td>{shownCols.map((c) => <td key={c.index}>{colMoney(orderOf(c))}</td>)}</tr></tfoot>
                </table>
              </div>
              <div className="bs-legend">
                <span><i style={{ background: "var(--surface)" }}></i>Số khách ghi</span>
                <span><i style={{ background: "var(--warn-soft)" }}></i>Cột / hàng cần xử lý</span>
                <span><i style={{ background: "var(--danger-soft)" }}></i>TỔNG khách ghi không khớp các cột</span>
              </div>
            </div>

            {/* điện thoại: xem theo từng chi nhánh */}
            <div className="bs-mob">
              <div className="bs-chips" role="tablist" aria-label="Chọn chi nhánh">
                {shownCols.map((c) => { const o = orderOf(c); return (
                  <button key={c.index} role="tab" aria-pressed={activeMob?.index === c.index} className={choice[c.index] == null || model.dupCols.includes(c) ? "warn" : ""} onClick={() => setMobCol(c.index)}>
                    {c.header}<em>{parsed.rows.filter((r) => r.cells[model.ci(c)] != null).length}</em>
                  </button>
                ); })}
              </div>
              {activeMob && choice[activeMob.index] !== "skip" && (
                <div className="stack" style={{ marginTop: "var(--s-3)" }}>
                  <label className="field"><span className="lbl">Giao tới chi nhánh</span>{colSelect(activeMob)}</label>
                  <div className="bs-ml">
                    {parsed.rows.filter((r) => r.cells[model.ci(activeMob)] != null).map((r) => {
                      const p = prod[r.line]; const v = r.cells[model.ci(activeMob)] as number; const pr = p ? prices[ckey(p.id, p.unit)] : undefined;
                      return (
                        <div key={r.line} className={p ? "" : "w"}>
                          <span className="nm"><b>{p ? p.name : r.name}</b>{p ? <span className="small muted">“{r.name}”{r.totalMismatch ? " · TỔNG lệch" : ""}</span> : <span className="small"><button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>Chọn sản phẩm</button></span>}</span>
                          <span className="qty"><b>{q3(v)} {p?.unit ?? r.unit ?? ""}</b>{pr?.unitPrice != null && <span className="small muted" style={{ display: "block" }}>{money(lineAmt(pr.unitPrice, v, pr.factorMilli))}</span>}</span>
                        </div>
                      );
                    })}
                    {!parsed.rows.some((r) => r.cells[model.ci(activeMob)] != null) && <p className="hint">Chi nhánh này không có hàng.</p>}
                  </div>
                  <div className="bs-kv t"><span>Tiền hàng chi nhánh</span><span className="num">{colMoney(orderOf(activeMob))}</span></div>
                </div>
              )}
            </div>
          </Card>
        </div>

        <aside className="stack min0">
          <Card title={todo.length ? `Cần xử lý (${model.blocking > 0 ? model.blocking : todo.length})` : "Cần xử lý"}>
            {todo.length ? <div className="bs-todo">{todo}</div> : <p className="hint" style={{ margin: 0 }}>Không có việc nào — bảng đã sẵn sàng để tạo đơn.</p>}
          </Card>
          <Card title="Hạn mức công nợ" actions={<Badge tone={blocked ? "danger" : "ok"}>{cr.overdueCount > 0 ? "Có nợ quá hạn" : over ? "Vượt hạn mức" : "Trong hạn mức"}</Badge>}>
            <div className="bs-kv"><span className="muted">Nợ hiện tại</span><span className="num">{money(cr.balance)}</span></div>
            {cr.openOrders > 0 && <div className="bs-kv"><span className="muted">Đơn đang mở chưa xuất hoá đơn</span><span className="num">{money(cr.openOrders)}</span></div>}
            <div className="bs-kv"><span className="muted">Lô này ({model.orders.length} đơn)</span><span className="num">+ {money(model.total)}</span></div>
            <div className={"bs-meter" + (over ? " over" : "")}><i style={{ width: pct + "%" }} /></div>
            <div className="bs-kv t"><span>Sau lô / hạn mức</span><span className="num">{money(after)} / {money(cr.creditLimit)}</span></div>
            <p className="hint" style={{ margin: "6px 0 0" }}>{blocked ? "Cả lô sẽ chờ chủ cửa hàng duyệt, chưa giữ hàng." : "Kiểm trên tổng cả lô — vượt thì cả lô chờ chủ duyệt."}</p>
          </Card>
          <Card title={`Sẽ tạo ${model.orders.length} đơn`} actions={<span className="hint">mỗi chi nhánh 1 đơn</span>}>
            <div className="bs-brl">
              {model.orders.map((o) => <div key={o.col.index}><span>{parsed.addresses.find((a) => a.id === o.addressId)?.label}</span><span className="num">{o.lineCount} mặt hàng · {colMoney(o)}</span></div>)}
              {!model.orders.length && <p className="hint" style={{ margin: 0 }}>Chưa chi nhánh nào có hàng.</p>}
            </div>
          </Card>
        </aside>
      </div>

      <div className="bs-bar">
        <div className="sum">
          <div><small>Chi nhánh</small><b>{model.orders.length}</b></div>
          <div className="bs-hm"><small>Mặt hàng</small><b>{model.items}</b></div>
          <div><small>Tiền hàng</small><b>{money(model.total)}</b></div>
          <div><small>Việc cần xử lý</small><b style={{ color: model.blocking ? "var(--warn)" : "var(--accent)" }}>{model.blocking}</b></div>
        </div>
        <Button size="lg" disabled={!ready.canCreate} loading={submitting} onClick={() => submit(false)}>{blocked ? `Tạo ${model.orders.length} đơn · chờ duyệt` : `Tạo ${model.orders.length} đơn`}</Button>
      </div>

      <ProductPicker open={pickLine != null} onClose={() => setPickLine(null)} title={`Chọn sản phẩm cho “${parsed.rows.find((r) => r.line === pickLine)?.name ?? ""}”`}
        onPick={(p) => { if (pickLine != null) pickProduct(pickLine, p); setPickLine(null); }} />
      {/* TODO(nối matchNames): khi khung BulkImport có `matchNames(db, customerId, names[])`, gọi một lần cho mọi `parsed.rows[].name`
          rồi điền sẵn `prod` cho trạng thái ok/guess, hiện ứng viên cho choose; chỉ còn missing mới mở ProductPicker. */}

      <Sheet open={!!addCol} onClose={() => setAddCol(null)} title="Thêm chi nhánh cho khách"
        footer={<><Button variant="ghost" onClick={() => setAddCol(null)}>Đóng</Button><Button disabled={!addCol || addCol.label.trim().length < 1 || addCol.address.trim().length < 3} onClick={saveBranch}>Thêm chi nhánh</Button></>}>
        {addCol && <div className="stack">
          <Input label="Tên chi nhánh" value={addCol.label} onChange={(e) => setAddCol({ ...addCol, label: e.target.value })} />
          <Input label="Địa chỉ giao" value={addCol.address} placeholder="Số nhà, đường, quận…" onChange={(e) => setAddCol({ ...addCol, address: e.target.value })} autoFocus />
          <p className="hint">Tạo địa chỉ giao mới cho khách; cột “{addCol.col.header}” sẽ được nhớ cho lần sau.</p>
        </div>}
      </Sheet>

      <Sheet open={!!dup} onClose={() => setDup(null)} title="Đã có lô đơn cho ngày này"
        footer={<><Button variant="ghost" onClick={() => setDup(null)}>Đóng</Button><Button loading={submitting} onClick={() => submit(true)}>Vẫn tạo lô mới</Button></>}>
        <div className="stack">
          <p style={{ margin: 0 }}>Khách này đã có lô đơn giao ngày {ymd(deliveryDate)}. Có thể bạn đang dán lại cùng một bảng.</p>
          {(dup ?? []).map((b: any) => <div key={b.id} className="card flat row between"><span><b>{b.id}</b> <span className="muted small">{b.orderCount} đơn · {money(b.total)}</span></span><Lnk to={`/bulk-dev?tab=batches&open=${b.id}`}>Xem lô</Lnk></div>)}
        </div>
      </Sheet>
    </div>
  );
}

function Result({ done, parsed, onAgain }: { done: Created; parsed: Parsed | null; onAgain: () => void }) {
  const label = (id: number) => parsed?.addresses.find((a) => a.id === id)?.label ?? `#${id}`;
  return (
    <Card title={done.creditBlocked ? "Lô đã tạo — chờ chủ duyệt hạn mức" : `Đã tạo ${done.orders.length} đơn sỉ`}>
      <div className="bs-result">
        {done.creditBlocked
          ? <Banner tone="info">Tổng lô {money(done.total)} vượt hạn mức công nợ. Các đơn ở trạng thái “Mới”, chưa giữ hàng. Sau khi chủ cửa hàng duyệt (Duyệt › yêu cầu #{done.approvalId}), mở lô và bấm “Giữ hàng cả lô”.</Banner>
          : <Banner tone="info">Mã lô <b>{done.batchId}</b> · tổng {money(done.total)}. Hàng đã được giữ theo FEFO; phần thiếu (nếu có) đã vào PO tự động.</Banner>}
        <div className="bs-detail-orders">
          {done.orders.map((o) => <div key={o.id}><span><Lnk to={`/b2b-orders/${o.id}`}><b>{o.code}</b></Lnk> <span className="muted small">{label(o.addressId)}</span></span><span className="row"><Badge tone={o.status === "confirmed" ? "ok" : "warn"}>{o.status === "confirmed" ? "Đã giữ hàng" : "Mới"}</Badge><span className="num">{money(o.total)}</span></span></div>)}
        </div>
        <div className="row wrap"><Button variant="soft" onClick={onAgain}>Nhập bảng khác</Button><Lnk to="/bulk-dev?tab=batches" className="btn ghost">Xem lô đã nhập</Lnk></div>
      </div>
    </Card>
  );
}
