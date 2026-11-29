import "./bulk.css";
import "./bulk-sheet.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, post } from "../../../api";
import { Badge, Banner, Button, Card, Input, Sheet, Spinner } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { money, unitLabel, uuid } from "../../../format";
import { useCan } from "../../../store";
import { Lnk, q3, ymd } from "../kit";
import { ProductPicker, reloadCatalog, type Prod } from "../../d4/shared";
import { QuickProduct, storedUnit } from "./QuickProduct";
import { UnitFix } from "./ChatMode";
import type { SourceProps } from "./BulkImport";
import ImageReview from "./ImageReview";
import type { ImageSession } from "./image-grid";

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
/** Sản phẩm đã gắn cho một hàng của bảng: `unit` = đơn vị trong danh mục SP, `mult` = hệ số nhân số lượng ô (lạng → kg = 0,1); `issue` = chưa quy đổi được ĐVT. */
type Picked = { id: number; name: string; unit: string | null; mult: number; baseUnit: string; issue: string | null; chatUnit: string | null; unitText: string | null };
/** Kết quả POST /bulk-import/sheet-units cho một (sản phẩm, ĐVT khách ghi). */
type UnitRes = { productId: number; ok: boolean; unit: string | null; mult: number; baseUnit: string | null; hint: string | null; chatUnit?: string | null; unitText?: string | null };
/** Kết quả khớp tên (POST /bulk-import/match) cho một hàng của bảng. */
type Match = { status: "ok" | "guess" | "choose" | "missing"; productId?: number; productName?: string; via?: string; reason?: string; unit?: string | null; candidates: { productId: number; name: string; score: number }[] };
type Price = { unitPrice: number | null; factorMilli: number };
type Created = { batchId: string; creditBlocked: boolean; approvalId: number | null; total: number; orders: { id: number; code: string; addressId: number; status: string; total: number }[] };

/** `image` có mặt khi bảng đến từ nguồn "Ảnh bảng" (ImageMode): bảng đã đọc sẵn, ô được tô màu theo độ chắc chắn và có bước duyệt ô "cần xem". */
export type SheetModeProps = SourceProps & { image?: ImageSession };

const ckey = (p: number, u: string) => `${p}|${u}`;
const lineAmt = (price: number, qty: number, factor: number) => Math.round((price * Math.round(qty * factor)) / 1000);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const toPicked = (id: number, name: string, u?: UnitRes): Picked => ({
  id, name, unit: u?.ok ? u.unit : null, mult: u?.mult ?? 1, baseUnit: u?.baseUnit ?? "",
  issue: u && !u.ok ? u.hint ?? "Chưa quy đổi được đơn vị" : null, chatUnit: u?.chatUnit ?? null, unitText: u?.unitText ?? null,
});
const fetchUnits = (items: { productId: number; unit: string | null; prefUnit?: string | null }[]) =>
  post<{ items: UnitRes[] }>("/bulk-import/sheet-units", { items }, { silent: true }).then((r) => r.items);
/** Khớp tên theo từng cụm ≤ 100 tên (giới hạn của API). */
async function matchAll(customerId: number, names: string[]): Promise<Map<string, Match>> {
  const out = new Map<string, Match>();
  for (let i = 0; i < names.length; i += 100) {
    const chunk = names.slice(i, i + 100);
    const r = await post<{ items: (Match & { input: string })[] }>("/bulk-import/match", { customerId, names: chunk }, { silent: true });
    r.items.forEach((m, k) => out.set(chunk[k], m));
  }
  return out;
}
/** Tên ĐVT khách ghi → mã đơn vị gợi ý khi tạo nhanh sản phẩm. */
const guessStored = (u: string | null) => (u ? storedUnit(u.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").trim().toLowerCase()) : undefined);

export default function SheetMode({ customerId, deliveryDate, setBar, setStep, openBatch, image }: SheetModeProps) {
  const can = useCan();
  const canCreate = can("products.write") && can("prices.write");
  const [tsv, setTsv] = useState("");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [parsing, setParsing] = useState(false);
  const [choice, setChoice] = useState<Record<number, Choice>>({});
  const [prod, setProd] = useState<Record<number, Picked>>({}); // theo số dòng trong bảng dán
  const [prices, setPrices] = useState<Record<string, Price>>({});
  const [matches, setMatches] = useState<Record<number, Match>>({}); // kết quả khớp tên theo số dòng
  const [picked, setPicked] = useState<Record<number, boolean>>({}); // dòng do nhân viên chọn/tạo → được nhớ thành tên riêng của khách
  const [rememberAlias, setRememberAlias] = useState(true);
  const [matching, setMatching] = useState(false);
  const [quickLine, setQuickLine] = useState<number | null>(null);
  const [pickLine, setPickLine] = useState<number | null>(null);
  const [addCol, setAddCol] = useState<{ col: SheetColumn; label: string; address: string } | null>(null);
  const [mobCol, setMobCol] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dup, setDup] = useState<any[] | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  const uuidRef = useRef(uuid());
  // nguồn Ảnh bảng: ô nhân viên đã xử lý (`${line}:${cột}`), dòng giữ nguyên theo ảnh, ô đang mở để duyệt, ảnh gốc thu gọn / phóng to
  const [imgDecided, setImgDecided] = useState<Record<string, boolean>>({});
  const [imgAccepted, setImgAccepted] = useState<Record<number, boolean>>({});
  const [reviewKey, setReviewKey] = useState<{ line: number; col: number } | null>(null);
  const [showImg, setShowImg] = useState(false);
  const [bigImg, setBigImg] = useState(false);
  const [parseFailed, setParseFailed] = useState(false);

  // đổi khách / ngày giao → bỏ kết quả cũ (bảng ghép theo khách)
  useEffect(() => { setParsed(null); setDone(null); setDup(null); }, [customerId]);

  const readSheet = async (text = tsv) => {
    if (!text.trim()) return toast("Hãy dán bảng từ Excel / Google Sheets vào ô trên", "error");
    setParsing(true); setParseFailed(false);
    try {
      const r = await post<Parsed>("/bulk-import/parse-sheet", { customerId, tsv: text });
      setParsed(r);
      setChoice(Object.fromEntries(r.columns.map((c) => [c.index, c.status === "skipped" ? "skip" : c.addressId])));
      setProd({}); setPrices({}); setMatches({}); setPicked({}); setDone(null); setDup(null); uuidRef.current = uuid();
      setMobCol(r.columns[0]?.index ?? null);
      setImgDecided({}); setImgAccepted({}); setReviewKey(null);
      void autoMatch(r.rows);
    } catch { setParseFailed(true); /* toast do api() hiển thị */ } finally { setParsing(false); }
  };
  // nguồn Ảnh bảng: bảng đã có sẵn → đi thẳng qua parse-sheet (cùng luồng với dán từ Excel)
  useEffect(() => { if (image) { setTsv(image.tsv); void readSheet(image.tsv); } }, [image]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- nguồn Ảnh bảng: trạng thái ô và việc cần xem ----------
  const metaOf = (line: number, col: number) => image?.cells[`${line}:${col}`];
  /** Cột (theo thứ tự trong `parsed.columns`) có ô "cần xem" ở dòng này. */
  const reviewCols = (r: SheetRow, cols: SheetColumn[]) => (image ? cols.filter((c) => metaOf(r.line, c.index)?.state === "review") : []);
  /** Dòng còn việc: có ô cần xem và (còn ô trống chưa quyết hoặc cộng các ô vẫn lệch TỔNG), trừ khi nhân viên đã giữ nguyên dòng. */
  const rowNeeds = (r: SheetRow, cols: SheetColumn[]) => {
    if (!image || imgAccepted[r.line]) return false;
    const rc = reviewCols(r, cols);
    if (!rc.length) return false;
    return r.totalMismatch || rc.some((c) => !imgDecided[`${r.line}:${c.index}`] && (r.cells[cols.indexOf(c)] == null || !!metaOf(r.line, c.index)?.prefilled));
  };
  /** Ô đang hiện màu cam "cần xem". */
  const cellOpen = (r: SheetRow, c: SheetColumn, cols: SheetColumn[]) => metaOf(r.line, c.index)?.state === "review" && !imgDecided[`${r.line}:${c.index}`] && rowNeeds(r, cols);
  /** Sửa một ô (nhân viên chọn / nhập số), tính lại cộng dòng và đối chiếu TỔNG. */
  const setCell = (line: number, col: number, value: number | null) => {
    setParsed((p) => p && ({ ...p, rows: p.rows.map((r) => {
      if (r.line !== line) return r;
      const i = p.columns.findIndex((c) => c.index === col);
      const cells = r.cells.slice(); cells[i] = value;
      const sum = r3(cells.reduce<number>((a, v) => a + (v ?? 0), 0));
      return { ...r, cells, sum, totalMismatch: r.declaredTotal != null && Math.abs(r.declaredTotal - sum) > 0.0005 };
    }) }));
    setImgDecided((d) => ({ ...d, [`${line}:${col}`]: true }));
  };

  /** Khớp tên hàng của bảng bằng bộ khớp tên chung (tên riêng của khách → từ điển → quy tắc → gần đúng): ok/guess tự điền. */
  const autoMatch = async (rows: SheetRow[]) => {
    const names = [...new Set(rows.map((r) => r.name.trim()).filter(Boolean))];
    if (!names.length) return;
    setMatching(true);
    try {
      const byName = await matchAll(customerId, names);
      const mm: Record<number, Match> = {};
      for (const r of rows) { const m = byName.get(r.name.trim()); if (m) mm[r.line] = m; }
      setMatches(mm);
      const auto = rows.filter((r) => { const m = mm[r.line]; return m && (m.status === "ok" || m.status === "guess") && m.productId; });
      if (auto.length) {
        const us = await fetchUnits(auto.map((r) => ({ productId: mm[r.line].productId!, unit: r.unit, prefUnit: mm[r.line].unit })));
        const next: Record<number, Picked> = {};
        auto.forEach((r, i) => { const m = mm[r.line]; next[r.line] = toPicked(m.productId!, m.productName ?? r.name, us[i]); });
        setProd((cur) => ({ ...next, ...cur }));
      }
    } catch { toast("Chưa khớp được tên hàng tự động — chọn sản phẩm cho từng hàng", "info"); } finally { setMatching(false); }
  };

  /** Gắn sản phẩm cho một hàng (quy đổi ĐVT khách ghi ở server). `byStaff` = nhân viên chọn/tạo → nhớ thành tên riêng của khách. */
  const assign = async (row: SheetRow, productId: number, name: string, byStaff: boolean) => {
    try {
      const [u] = await fetchUnits([{ productId, unit: row.unit, prefUnit: null }]);
      setProd((m) => ({ ...m, [row.line]: toPicked(productId, name, u) }));
      setPicked((m) => ({ ...m, [row.line]: byStaff }));
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không chọn được sản phẩm", "error"); }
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
    const unitIssues = parsed.rows.filter((r) => hasQty(r) && prod[r.line]?.issue);
    const noPrice = parsed.rows.filter((r) => { const p = prod[r.line]; if (!p?.unit || !hasQty(r)) return false; const pr = prices[ckey(p.id, p.unit)]; return pr !== undefined && pr.unitPrice == null; });
    const orders = active.map((c) => {
      const i = ci(c);
      const lines = parsed.rows.filter((r) => r.cells[i] != null && prod[r.line]?.unit).map((r) => ({ row: r, qty: r3((r.cells[i] as number) * prod[r.line].mult), p: prod[r.line] as Picked & { unit: string } }));
      let amount = 0, priced = lines.length === parsed.rows.filter((r) => r.cells[i] != null).length;
      for (const l of lines) { const pr = prices[ckey(l.p.id, l.p.unit)]; if (pr?.unitPrice == null) { priced = false; continue; } amount += lineAmt(pr.unitPrice, l.qty, pr.factorMilli); }
      return { col: c, addressId: choice[c.index] as number, lines, amount, priced, lineCount: parsed.rows.filter((r) => r.cells[i] != null).length };
    }).filter((o) => o.lineCount > 0);
    const imgRows = image ? parsed.rows.filter((r) => rowNeeds(r, cols)) : [];
    const blocking = unmapped.length + dupCols.length + unlinked.length + unitIssues.length + noPrice.length + imgRows.length;
    const total = orders.reduce((s, o) => s + o.amount, 0);
    const items = parsed.rows.filter(hasQty).length;
    return { cols, active, unmapped, skipped, dupCols, unlinked, unitIssues, noPrice, orders, blocking, total, items, ci, hasQty, imgRows };
  }, [parsed, choice, prod, prices, imgDecided, imgAccepted]); // eslint-disable-line react-hooks/exhaustive-deps

  // giá bán của khách cho các (sản phẩm, đơn vị) đã chọn
  useEffect(() => {
    const need = Object.values(prod).filter((p): p is Picked & { unit: string } => !!p.unit && !(ckey(p.id, p.unit) in prices));
    if (!need.length) return;
    const uniq = [...new Map(need.map((p) => [ckey(p.id, p.unit), { productId: p.id, unit: p.unit }])).values()];
    let live = true;
    post<{ items: { productId: number; unit: string; unitPrice: number | null; factorMilli: number }[] }>("/bulk-import/prices", { customerId, items: uniq }, { silent: true })
      .then((r) => live && setPrices((m) => ({ ...m, ...Object.fromEntries(r.items.map((x) => [ckey(x.productId, x.unit), { unitPrice: x.unitPrice, factorMilli: x.factorMilli }])) })))
      .catch(() => {});
    return () => { live = false; };
  }, [prod]); // eslint-disable-line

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
    void assign(row, p.id, p.name, true);
  };
  const addUnit = async (row: SheetRow, perUnit: number) => {
    const p = prod[row.line];
    if (!p?.chatUnit) return;
    try {
      await post("/bulk-import/product-unit", { productId: p.id, unit: storedUnit(p.chatUnit), factorMilli: Math.round(perUnit * 1000) }, { silent: true });
      await assign(row, p.id, p.name, !!picked[row.line]);
      toast("Đã thêm đơn vị cho sản phẩm", "ok");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được đơn vị", "error"); }
  };

  const submit = async (allowDuplicate = false) => {
    if (!parsed || !model) return;
    setSubmitting(true);
    try {
      const used = parsed.rows.filter((r) => model.hasQty(r) && prod[r.line]);
      const aliases = rememberAlias ? used.filter((r) => picked[r.line] && r.name.trim()).map((r) => ({ alias: r.name.trim(), productId: prod[r.line].id, unit: r.unit ? prod[r.line].unit : null })) : [];
      const unmatchedNames = [...new Set(parsed.rows.filter((r) => model.hasQty(r) && r.name.trim() && (matches[r.line]?.status ?? "missing") !== "ok").map((r) => r.name.trim()))];
      const remember = parsed.columns.filter((c) => c.duplicateOf == null).flatMap((c) => {
        const v = choice[c.index];
        if (v == null) return [];
        const orig = c.status === "skipped" ? "skip" : c.addressId;
        if ((c.status === "saved" || c.status === "exact" || c.status === "skipped") && v === orig) return [];
        return [{ columnNorm: c.norm, columnLabel: c.header, addressId: v === "skip" ? null : v }];
      });
      const r = await post<Created & { replay: boolean }>("/b2b/orders/batch", {
        customerId, deliveryDate, source: image ? "image" : "sheet", clientUuid: uuidRef.current, allowDuplicate,
        orders: model.orders.map((o) => ({ addressId: o.addressId, lines: o.lines.map((l) => ({ productId: l.p.id, unit: l.p.unit, qty: l.qty })) })),
        columnsToRemember: remember,
        ...(aliases.length ? { aliasesToRemember: aliases } : {}), ...(unmatchedNames.length ? { unmatchedNames } : {}),
      }, { silent: true });
      setDone(r); setDup(null);
      toast(r.creditBlocked ? "Lô vượt hạn mức — đã gửi chủ cửa hàng duyệt" : `Đã tạo ${r.orders.length} đơn sỉ`, r.creditBlocked ? "info" : "ok");
    } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate_batch") setDup(e.details?.batches ?? []);
      else toast(e instanceof ApiError ? e.message : "Không tạo được lô đơn", "error");
    } finally { setSubmitting(false); }
  };

  // Thanh dưới dính đáy + thanh bước do khung quản lý (BulkImport)
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const creditBlockedNow = !!parsed && !!model && (parsed.credit.overdueCount > 0 || (parsed.credit.creditLimit > 0 && parsed.credit.balance + parsed.credit.openOrders + model.total > parsed.credit.creditLimit));
  useEffect(() => {
    if (done) { setBar(null); setStep(3); return; }
    if (!parsed || !model) { setBar(null); setStep(1); return; }
    setStep(model.blocking ? 2 : 3);
    setBar({
      rows: model.items, subtotal: model.total, pending: model.blocking, busy: submitting,
      createLabel: creditBlockedNow ? `Tạo ${model.orders.length} đơn · chờ duyệt` : `Tạo ${model.orders.length} đơn`,
      onCreate: () => void submitRef.current(false),
    });
  }, [done, parsed, model, submitting, creditBlockedNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setBar(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- giao diện ----------
  if (done) return <Result done={done} parsed={parsed} onOpen={openBatch} onAgain={() => { if (image) return image.onRetake(); setDone(null); setParsed(null); setTsv(""); uuidRef.current = uuid(); }} />;

  const paste = (
    <Card title="Dán bảng khách gửi">
      <div className="stack bs-paste">
        <p className="hint" style={{ margin: 0 }}>Mở file Excel / Google Sheets của khách, chọn cả vùng ô (gồm dòng tiêu đề), copy rồi dán vào đây. Hàng = mặt hàng, cột = chi nhánh; ô trống là không đặt.</p>
        <textarea aria-label="Bảng dán từ Excel" value={tsv} onChange={(e) => setTsv(e.target.value)} placeholder={"TÊN NVL\tĐVT GỌI HÀNG\tTỔNG SL\tXã Đàn\tLáng Hạ\nBắp cải trắng\tkg\t4\t3.\t1."} />
        <div className="row wrap"><Button loading={parsing} onClick={() => void readSheet()}>Đọc bảng</Button>{parsed && <Button variant="ghost" onClick={() => setTsv("")}>Xoá ô dán</Button>}</div>
      </div>
    </Card>
  );
  if (image && (!parsed || !model)) {
    return parseFailed
      ? <Card title="Không dựng được bảng từ ảnh"><div className="stack"><Banner tone="danger">Bảng đọc từ ảnh không dùng được (xem thông báo lỗi ở trên). Hãy đọc lại ảnh khác hoặc dùng “Dán từ Excel”.</Banner><div><Button onClick={image.onRetake}>Đọc ảnh khác</Button></div></div></Card>
      : <Card title="Đang dựng bảng…"><Spinner /></Card>;
  }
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
  model.imgRows.forEach((r) => {
    const open = parsed.columns.filter((c) => cellOpen(r, c, parsed.columns));
    todo.push(<div key={"v" + r.line}><i>!</i><span><b>{r.name}</b>: {open.length > 1 ? `${open.length} ô` : open[0] ? `ô “${open[0].header}”` : "dòng"} cần xem{r.declaredTotal != null && r.totalMismatch ? ` — TỔNG ${q3(r.declaredTotal)}, cộng các ô được ${q3(r.sum)}` : ""}. <button className="bs-linkbtn" onClick={() => open[0] && openReview(r, open[0])}>Xem ảnh</button></span></div>);
  });
  model.unmapped.forEach((c) => todo.push(<div key={"u" + c.index}><i>!</i><span>Cột <b>“{c.header}”</b> chưa ghép chi nhánh — chọn chi nhánh, thêm mới hoặc bỏ cột.</span></div>));
  model.dupCols.forEach((c) => todo.push(<div key={"d" + c.index}><i>!</i><span>Cột <b>“{c.header}”</b> trùng chi nhánh với một cột khác — mỗi chi nhánh chỉ một đơn.</span></div>));
  model.unlinked.slice(0, 6).forEach((r) => todo.push(<div key={"p" + r.line}><i>!</i><span>Chọn sản phẩm cho <b>“{r.name}”</b>. <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>Chọn</button></span></div>));
  if (model.unlinked.length > 6) todo.push(<div key="pm" className="n"><i>…</i><span>và {model.unlinked.length - 6} mặt hàng khác chưa chọn sản phẩm</span></div>);
  model.unitIssues.forEach((r) => todo.push(<div key={"i" + r.line}><i>!</i><span><b>{prod[r.line].name}</b>: {prod[r.line].issue}</span></div>));
  model.noPrice.forEach((r) => todo.push(<div key={"n" + r.line}><i>!</i><span><b>{prod[r.line].name}</b> chưa có giá bán cho khách này.</span></div>));
  parsed.rows.filter((r) => r.totalMismatch && !(image && model.imgRows.includes(r))).slice(0, 5).forEach((r) => todo.push(<div key={"t" + r.line} className="i"><i>ⓘ</i><span><b>{r.name}</b>: khách ghi TỔNG {q3(r.declaredTotal)} nhưng cộng các cột được {q3(r.sum)} — đơn tạo theo các cột.</span></div>));
  if (totalBad > 5) todo.push(<div key="tm" className="i"><i>ⓘ</i><span>và {totalBad - 5} hàng lệch TỔNG khác</span></div>);
  parsed.warnings.filter((w) => ["bad_cell", "negative_cell", "no_name", "header_guess", "duplicate_column"].includes(w.kind)).slice(0, 4).forEach((w, i) => todo.push(<div key={"w" + i} className="i"><i>ⓘ</i><span>{w.message}</span></div>));
  parsed.droppedEmptyColumns.forEach((h) => todo.push(<div key={"e" + h} className="i"><i>ⓘ</i><span>Cột “{h}” trống cả cột — đã bỏ qua.</span></div>));
  model.skipped.forEach((c) => todo.push(<div key={"s" + c.index} className="i"><i>ⓘ</i><span>Cột “{c.header}” đã bỏ — không tạo đơn. <button className="bs-linkbtn" onClick={() => setChoice((m) => ({ ...m, [c.index]: null }))}>Hoàn tác</button></span></div>));
  parsed.columns.filter((c) => c.status === "guess" && choice[c.index] === c.addressId).forEach((c) => todo.push(<div key={"g" + c.index} className="i"><i>ⓘ</i><span>Cột “{c.header}” tự ghép với <b>{c.addressLabel}</b> (đoán theo tên) — kiểm tra lại.</span></div>));

  /** Hàng chưa có sản phẩm: gợi ý (choose) / chọn / tạo nhanh — cùng luồng với chế độ tin nhắn. */
  const unresolved = (r: SheetRow) => {
    const m = matches[r.line];
    const choose = m?.status === "choose";
    return (
      <>
        {choose && <div className="bk-chips">{m.candidates.map((c) => <button key={c.productId} className="bk-chip" onClick={() => void assign(r, c.productId, c.name, true)}>{c.name}</button>)}</div>}
        <span className="alias">
          {!choose && <Badge tone="danger">Chưa có SP</Badge>}{" "}
          <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>{choose ? "Tìm khác…" : "Chọn sản phẩm"}</button>
          {canCreate && <> · <button className="bs-linkbtn" onClick={() => setQuickLine(r.line)}>Tạo nhanh</button></>}
        </span>
      </>
    );
  };
  const unitFix = (r: SheetRow) => { const p = prod[r.line]; return p?.issue ? <div className="alias" style={{ color: "var(--warn)" }}>{p.chatUnit ? <UnitFix text={p.issue} unitText={p.unitText ?? r.unit ?? ""} baseUnit={p.baseUnit} canUnit={can("products.write")} onAdd={(f) => void addUnit(r, f)} /> : p.issue}</div> : null; };
  const prodCell = (r: SheetRow) => {
    const p = prod[r.line]; const m = matches[r.line];
    if (!p) return <><b style={{ color: "var(--muted)" }}>{r.name}</b>{unresolved(r)}</>;
    return (
      <>
        <b>{p.name}{m?.status === "guess" && !picked[r.line] && <> <span className="bk-tag" title={m.reason}>đoán</span></>}</b>
        <span className="alias">“{r.name}”{m?.via === "customer_alias" && !picked[r.line] ? " · tên riêng của khách" : ""} · <button className="bs-linkbtn" onClick={() => setPickLine(r.line)}>đổi</button></span>
        {unitFix(r)}
      </>
    );
  };
  /** ĐVT hiển thị: khi quy đổi (lạng → kg) thì giữ ĐVT khách ghi vì số trong ô là theo đơn vị đó. */
  const unitText = (r: SheetRow) => { const p = prod[r.line]; return !p?.unit ? r.unit ?? "" : p.mult !== 1 ? r.unit ?? "" : unitLabel(p.unit); };
  const unitCell = (r: SheetRow) => { const p = prod[r.line]; return p ? <>{unitText(r) || "—"}{p.unit && p.mult !== 1 && <span className="alias" title={`Quy ra ${unitLabel(p.unit)}`}>→ {unitLabel(p.unit)} (×{String(p.mult).replace(".", ",")})</span>}</> : <>{r.unit ?? "—"}</>; };
  const colMoney = (o?: { amount: number; priced: boolean }) => (o ? (o.priced ? money(o.amount) : <span className="muted" title="Còn dòng chưa có giá / chưa chọn sản phẩm">≥ {money(o.amount)}</span>) : "—");
  const imgStat = (() => {
    const st = { ok: 0, review: 0 };
    if (!image) return st;
    for (const r of parsed.rows) for (const c of parsed.columns) {
      const m = metaOf(r.line, c.index);
      if (!m) continue;
      if (cellOpen(r, c, parsed.columns)) st.review++;
      else st.ok++;
    }
    return st;
  })();
  const openReview = (r: SheetRow, c: SheetColumn) => setReviewKey({ line: r.line, col: c.index });
  /** Ô có hiện trong danh sách theo chi nhánh (điện thoại): có số, hoặc là ô cần xem chưa có số. */
  const shows = (r: SheetRow, c: SheetColumn) => r.cells[model.ci(c)] != null || cellOpen(r, c, parsed.columns);
  const nOk = parsed.rows.filter((r) => model.hasQty(r) && prod[r.line]).length;
  const nChoose = model.unlinked.filter((r) => matches[r.line]?.status === "choose").length;
  const activeMob = model.cols.find((c) => c.index === mobCol) ?? model.cols[0];

  return (
    <div className="bs">
      <Card title={image ? "Bảng đọc từ ảnh" : "Bảng khách gửi"} actions={image ? <Button variant="ghost" size="sm" onClick={image.onRetake}>Đọc ảnh khác</Button> : <Button variant="ghost" size="sm" onClick={() => { setParsed(null); }}>Dán lại</Button>}>
        <div className="bs-badges">
          <Badge tone="ok">{parsed.rows.length} mặt hàng</Badge><Badge tone="info">{parsed.columns.length} cột chi nhánh</Badge>
          {model.unmapped.length > 0 && <Badge tone="warn">{model.unmapped.length} cột chưa ghép</Badge>}
          {totalBad > 0 && <Badge tone="danger">{totalBad} hàng lệch TỔNG</Badge>}
          {image && <>
            <Badge tone="ok">{imgStat.ok} ô đọc chắc</Badge>
            {model.imgRows.length > 0 ? <Badge tone="warn">{imgStat.review} ô cần xem · {model.imgRows.length} dòng</Badge> : <Badge tone="ok">Không còn ô cần xem</Badge>}
          </>}
          {matching ? <Badge tone="info">Đang khớp tên hàng…</Badge> : <>
            {nOk > 0 && <Badge tone="ok">{nOk} hàng đã khớp sản phẩm</Badge>}
            {nChoose > 0 && <Badge tone="warn">{nChoose} hàng cần chọn loại</Badge>}
            {model.unlinked.length - nChoose > 0 && <Badge tone="danger">{model.unlinked.length - nChoose} hàng chưa có SP</Badge>}
          </>}
          <span className="hint">Khách: <b>{parsed.customer.name}</b> · giao {ymd(deliveryDate)}</span>
        </div>
        <label className="row" style={{ gap: 8, minHeight: 36, marginTop: "var(--s-2)" }}><input type="checkbox" style={{ width: 20, height: 20 }} checked={rememberAlias} onChange={(e) => setRememberAlias(e.target.checked)} /><span className="small">Nhớ cho khách này — tên hàng bạn chọn/tạo hôm nay lần sau tự khớp</span></label>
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
                        {shownCols.map((c) => {
                          const v = r.cells[model.ci(c)];
                          const m = metaOf(r.line, c.index);
                          const rev = !!m && cellOpen(r, c, parsed.columns);
                          const cls = (v == null && !rev ? "e" : "") + (rev ? " st-review" : "");
                          return (
                            <td key={c.index} className={cls.trim()} title={rev && m?.prefilled ? "Máy điền sẵn theo cột TỔNG — cần bạn xác nhận" : undefined}>
                              {rev ? <button className="bs-cellbtn" aria-label={`Cần xem: ${r.name}, ${c.header}`} onClick={() => openReview(r, c)}>{v == null ? "?" : q3(v)}</button> : v == null ? "—" : q3(v)}
                            </td>
                          );
                        })}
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
                {image && <><span><i className="bs-lg-rev"></i>Cần xem — so với ảnh, xác nhận hoặc sửa (kể cả ô máy điền theo TỔNG)</span></>}
              </div>
            </div>

            {/* điện thoại: xem theo từng chi nhánh */}
            <div className="bs-mob">
              <div className="bs-chips" role="tablist" aria-label="Chọn chi nhánh">
                {shownCols.map((c) => { const o = orderOf(c); return (
                  <button key={c.index} role="tab" aria-pressed={activeMob?.index === c.index} className={choice[c.index] == null || model.dupCols.includes(c) ? "warn" : ""} onClick={() => setMobCol(c.index)}>
                    {c.header}<em>{parsed.rows.filter((r) => shows(r, c)).length}</em>
                  </button>
                ); })}
              </div>
              {activeMob && choice[activeMob.index] !== "skip" && (
                <div className="stack" style={{ marginTop: "var(--s-3)" }}>
                  <label className="field"><span className="lbl">Giao tới chi nhánh</span>{colSelect(activeMob)}</label>
                  <div className="bs-ml">
                    {parsed.rows.filter((r) => shows(r, activeMob)).map((r) => {
                      const p = prod[r.line]; const v = r.cells[model.ci(activeMob)] as number | null;
                      const m = metaOf(r.line, activeMob.index); const rev = !!m && cellOpen(r, activeMob, parsed.columns); const pr = p?.unit ? prices[ckey(p.id, p.unit)] : undefined;
                      return (
                        <div key={r.line} className={(p && !p.issue ? "" : "w") + (rev ? " rev" : "")}>
                          <span className="nm"><b>{p ? p.name : r.name}</b>{p ? <span className="small muted">“{r.name}”{matches[r.line]?.status === "guess" && !picked[r.line] ? " · đoán" : ""}{r.totalMismatch ? " · TỔNG lệch" : ""}{rev && m?.prefilled ? " · điền theo TỔNG, cần xác nhận" : ""}</span> : unresolved(r)}{unitFix(r)}</span>
                          <span className="qty">{rev
                            ? <button className="bs-cellbtn mob" aria-label={`Cần xem: ${r.name}`} onClick={() => openReview(r, activeMob)}><span>{v == null ? "?" : q3(v)} {unitText(r)}</span><small>Cần xem</small></button>
                            : <><b>{q3(v)} {unitText(r)}</b>{pr?.unitPrice != null && p && v != null && <span className="small muted" style={{ display: "block" }}>{money(lineAmt(pr.unitPrice, r3(v * p.mult), pr.factorMilli))}</span>}</>}</span>
                        </div>
                      );
                    })}
                    {!parsed.rows.some((r) => shows(r, activeMob)) && <p className="hint">Chi nhánh này không có hàng.</p>}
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

      {image && (
        <Card title="Ảnh khách gửi" actions={<Button variant="ghost" size="sm" aria-expanded={showImg} onClick={() => setShowImg(!showImg)}>{showImg ? "Thu gọn" : "Xem ảnh"}</Button>}>
          <div className="hint" style={{ marginBottom: showImg ? "var(--s-2)" : 0 }}>Đọc xong trong {image.seconds} giây · hôm nay đã đọc {image.usedToday}/{image.dailyLimit} ảnh · ảnh chỉ nằm trên máy này, không được lưu.</div>
          {showImg && (
            <div className={"bi-thumb" + (bigImg ? " big" : "")}>
              <img src={image.src} alt="Ảnh bảng khách gửi" />
              <button className="bs-linkbtn bi-zoom" onClick={() => setBigImg(!bigImg)}>{bigImg ? "Thu nhỏ" : "Phóng to"}</button>
            </div>
          )}
          {image.warnings.length > 0 && <div className="bs-todo" style={{ marginTop: "var(--s-2)" }}>{image.warnings.slice(0, 3).map((w, i) => <div key={i} className="i"><i>ⓘ</i><span>{w}</span></div>)}</div>}
        </Card>
      )}

      {image && reviewKey && (() => {
        const row = parsed.rows.find((r) => r.line === reviewKey.line);
        const col = parsed.columns.find((c) => c.index === reviewKey.col);
        const meta = metaOf(reviewKey.line, reviewKey.col);
        if (!row || !col || !meta) return null;
        const i = parsed.columns.indexOf(col);
        const cur = row.cells[i];
        return (
          <ImageReview session={image} product={prod[row.line]?.name ?? row.name} branch={col.header} unit={row.unit} meta={meta}
            total={row.declaredTotal} othersSum={r3(row.sum - (cur ?? 0))}
            onPick={(v) => { setCell(row.line, col.index, v); setReviewKey(null); }}
            onAcceptRow={() => { setImgAccepted((m) => ({ ...m, [row.line]: true })); setImgDecided((d) => ({ ...d, [`${row.line}:${col.index}`]: true })); setReviewKey(null); }}
            onClose={() => setReviewKey(null)} />
        );
      })()}

      <ProductPicker open={pickLine != null} onClose={() => setPickLine(null)} title={`Chọn sản phẩm cho “${parsed.rows.find((r) => r.line === pickLine)?.name ?? ""}”`}
        onPick={(p) => { if (pickLine != null) pickProduct(pickLine, p); setPickLine(null); }} />
      <Sheet open={quickLine != null} onClose={() => setQuickLine(null)} title={`Tạo sản phẩm “${parsed.rows.find((r) => r.line === quickLine)?.name ?? ""}”`}>
        {quickLine != null && (() => {
          const row = parsed.rows.find((r) => r.line === quickLine)!;
          return <QuickProduct initialName={row.name} initialUnit={guessStored(row.unit)} customerId={customerId} onCancel={() => setQuickLine(null)}
            onCreated={async (np) => { setQuickLine(null); reloadCatalog(); await assign(row, np.id, np.name, true); }} />;
        })()}
      </Sheet>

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
          {(dup ?? []).map((b: any) => <div key={b.id} className="card flat row between"><span><b>{b.id}</b> <span className="muted small">{b.orderCount} đơn · {money(b.total)}</span></span>{openBatch ? <Button size="sm" variant="ghost" onClick={() => openBatch(b.id)}>Xem lô</Button> : <Lnk to={`/b2b-orders/bulk?tab=batches&open=${b.id}`}>Xem lô</Lnk>}</div>)}
        </div>
      </Sheet>
    </div>
  );
}

function Result({ done, parsed, onAgain, onOpen }: { done: Created; parsed: Parsed | null; onAgain: () => void; onOpen?: (id: string) => void }) {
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
        <div className="row wrap"><Button variant="soft" onClick={onAgain}>Nhập bảng khác</Button>{onOpen ? <Button variant="ghost" onClick={() => onOpen(done.batchId)}>Xem lô {done.batchId}</Button> : <Lnk to={`/b2b-orders/bulk?tab=batches&open=${done.batchId}`} className="btn ghost">Xem lô đã nhập</Lnk>}</div>
      </div>
    </Card>
  );
}
