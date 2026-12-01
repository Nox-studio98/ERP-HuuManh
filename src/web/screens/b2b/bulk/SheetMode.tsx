import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Grid } from "@astryxdesign/core/Grid";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Token } from "@astryxdesign/core/Token";
import { Table, TableBody, TableCell, TableFooter, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { ApiError, post } from "../../../api";
import { toast } from "../../../components/toast";
import { money, unitLabel, uuid } from "../../../format";
import { navigate } from "../../../router";
import { useCan } from "../../../store";
import { q3, ymd } from "../kit";
import { reloadCatalog } from "../../d4/shared";
import { StatusBadge, FormDialog, HStack, VStack, useNarrow } from "../../donsi/kit";
import { QuickProduct, storedUnit } from "./QuickProduct";
import { ProductPickDialog, UnitFixAx } from "./AxParts";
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
  const nho = useNarrow();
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
  const pickProduct = (line: number, p: { id: number; name: string }) => {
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

  // ---------- giao diện (Astryx) ----------
  if (done) return <Result done={done} parsed={parsed} onOpen={openBatch} onAgain={() => { if (image) return image.onRetake(); setDone(null); setParsed(null); setTsv(""); uuidRef.current = uuid(); }} />;

  const paste = (
    <Card padding={4}>
      <VStack gap={3} data-testid="bs-paste">
        <Heading level={5}>Dán bảng khách gửi</Heading>
        <Text type="supporting" size="sm">Mở file Excel / Google Sheets của khách, chọn cả vùng ô (gồm dòng tiêu đề), copy rồi dán vào đây. Hàng = mặt hàng, cột = chi nhánh; ô trống là không đặt.</Text>
        <TextArea label="Bảng dán từ Excel" rows={8} value={tsv} onChange={setTsv} placeholder={"TÊN NVL\tĐVT GỌI HÀNG\tTỔNG SL\tXã Đàn\tLáng Hạ\nBắp cải trắng\tkg\t4\t3.\t1."} />
        <HStack gap={2} wrap="wrap"><Button label="Đọc bảng" variant="primary" isLoading={parsing} onClick={() => void readSheet()} />{parsed && <Button label="Xoá ô dán" variant="ghost" onClick={() => setTsv("")} />}</HStack>
      </VStack>
    </Card>
  );
  if (image && (!parsed || !model)) {
    return parseFailed
      ? <Card padding={4}><VStack gap={3}><Heading level={5}>Không dựng được bảng từ ảnh</Heading><Banner status="error" title="Bảng đọc từ ảnh không dùng được (xem thông báo lỗi ở trên). Hãy đọc lại ảnh khác hoặc dùng “Dán từ Excel”." /><HStack><Button label="Đọc ảnh khác" onClick={image.onRetake} /></HStack></VStack></Card>
      : <Card padding={4}><Text type="supporting">Đang dựng bảng…</Text></Card>;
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
  const colBad = (c: SheetColumn) => choice[c.index] == null || model.dupCols.includes(c);
  const colSelect = (c: SheetColumn) => (
    <Selector label={`Chi nhánh giao cho cột ${c.header}`} isLabelHidden size="sm" value={choice[c.index] == null ? "" : String(choice[c.index])} onChange={(v: string) => setCol(c, v)} status={colBad(c) ? { type: "warning", message: "Chưa hợp lệ" } : undefined}
      placeholder="— Chọn chi nhánh —" options={[...optsFor(c).map((a) => ({ value: String(a.id), label: a.label })), { value: "new", label: "+ Thêm chi nhánh mới…" }, { value: "skip", label: "Bỏ cột này" }]} />
  );
  const shownCols = model.cols.filter((c) => choice[c.index] !== "skip");
  const orderOf = (c: SheetColumn) => model.orders.find((o) => o.col.index === c.index);
  const link = (label: string, onClick: () => void) => <Button label={label} variant="ghost" size="sm" onClick={onClick} />;
  type Todo = { key: string; info?: boolean; node: ReactNode };
  const todo: Todo[] = [];
  model.imgRows.forEach((r) => {
    const open = parsed.columns.filter((c) => cellOpen(r, c, parsed.columns));
    todo.push({ key: "v" + r.line, node: <HStack gap={1} wrap="wrap" align="center"><Text><Text weight="semibold">{r.name}</Text>: {open.length > 1 ? `${open.length} ô` : open[0] ? `ô “${open[0].header}”` : "dòng"} cần xem{r.declaredTotal != null && r.totalMismatch ? ` — TỔNG ${q3(r.declaredTotal)}, cộng các ô được ${q3(r.sum)}` : ""}.</Text>{open[0] && link("Xem ô", () => openReview(r, open[0]))}</HStack> });
  });
  model.unmapped.forEach((c) => todo.push({ key: "u" + c.index, node: <Text>Cột <Text weight="semibold">“{c.header}”</Text> chưa ghép chi nhánh — chọn chi nhánh, thêm mới hoặc bỏ cột.</Text> }));
  model.dupCols.forEach((c) => todo.push({ key: "d" + c.index, node: <Text>Cột <Text weight="semibold">“{c.header}”</Text> trùng chi nhánh với một cột khác — mỗi chi nhánh chỉ một đơn.</Text> }));
  model.unlinked.slice(0, 6).forEach((r) => todo.push({ key: "p" + r.line, node: <HStack gap={1} wrap="wrap" align="center"><Text>Chọn sản phẩm cho <Text weight="semibold">“{r.name}”</Text>.</Text>{link("Chọn", () => setPickLine(r.line))}</HStack> }));
  if (model.unlinked.length > 6) todo.push({ key: "pm", info: true, node: <Text>… và {model.unlinked.length - 6} mặt hàng khác chưa chọn sản phẩm</Text> });
  model.unitIssues.forEach((r) => todo.push({ key: "i" + r.line, node: <Text><Text weight="semibold">{prod[r.line].name}</Text>: {prod[r.line].issue}</Text> }));
  model.noPrice.forEach((r) => todo.push({ key: "n" + r.line, node: <Text><Text weight="semibold">{prod[r.line].name}</Text> chưa có giá bán cho khách này.</Text> }));
  parsed.rows.filter((r) => r.totalMismatch && !(image && model.imgRows.includes(r))).slice(0, 5).forEach((r) => todo.push({ key: "t" + r.line, info: true, node: <Text><Text weight="semibold">{r.name}</Text>: khách ghi TỔNG {q3(r.declaredTotal)} nhưng cộng các cột được {q3(r.sum)} — đơn tạo theo các cột.</Text> }));
  if (totalBad > 5) todo.push({ key: "tm", info: true, node: <Text>… và {totalBad - 5} hàng lệch TỔNG khác</Text> });
  parsed.warnings.filter((w) => ["bad_cell", "negative_cell", "no_name", "header_guess", "duplicate_column"].includes(w.kind)).slice(0, 4).forEach((w, i) => todo.push({ key: "w" + i, info: true, node: <Text>{w.message}</Text> }));
  parsed.droppedEmptyColumns.forEach((h) => todo.push({ key: "e" + h, info: true, node: <Text>Cột “{h}” trống cả cột — đã bỏ qua.</Text> }));
  model.skipped.forEach((c) => todo.push({ key: "s" + c.index, info: true, node: <HStack gap={1} wrap="wrap" align="center"><Text>Cột “{c.header}” đã bỏ — không tạo đơn.</Text>{link("Hoàn tác", () => setChoice((m) => ({ ...m, [c.index]: null })))}</HStack> }));
  parsed.columns.filter((c) => c.status === "guess" && choice[c.index] === c.addressId).forEach((c) => todo.push({ key: "g" + c.index, info: true, node: <Text>Cột “{c.header}” tự ghép với <Text weight="semibold">{c.addressLabel}</Text> (đoán theo tên) — kiểm tra lại.</Text> }));

  /** Hàng chưa có sản phẩm: gợi ý (choose) / chọn / tạo nhanh — cùng luồng với chế độ tin nhắn. */
  const unresolved = (r: SheetRow) => {
    const m = matches[r.line];
    const choose = m?.status === "choose";
    return (
      <VStack gap={1} data-testid="bs-unresolved">
        {choose && <HStack gap={1} wrap="wrap" data-testid="bs-choices">{m.candidates.map((c) => <Button key={c.productId} size="sm" label={c.name} onClick={() => void assign(r, c.productId, c.name, true)} />)}</HStack>}
        <HStack gap={1} wrap="wrap" align="center">
          {!choose && <Badge variant="error" label="Chưa có SP" />}
          {link(choose ? "Tìm khác…" : "Chọn sản phẩm", () => setPickLine(r.line))}
          {canCreate && link("Tạo nhanh", () => setQuickLine(r.line))}
        </HStack>
      </VStack>
    );
  };
  const unitFix = (r: SheetRow) => { const p = prod[r.line]; return p?.issue ? (p.chatUnit ? <UnitFixAx text={p.issue} unitText={p.unitText ?? r.unit ?? ""} baseUnit={p.baseUnit} canUnit={can("products.write")} onAdd={(f) => void addUnit(r, f)} /> : <Text size="xsm" weight="semibold">{p.issue}</Text>) : null; };
  const prodCell = (r: SheetRow) => {
    const p = prod[r.line]; const m = matches[r.line];
    if (!p) return <VStack gap={1}><Text type="supporting" weight="semibold">{r.name}</Text>{unresolved(r)}</VStack>;
    return (
      <VStack gap={0}>
        <HStack gap={1} align="center" wrap="wrap"><Text weight="semibold">{p.name}</Text>{m?.status === "guess" && !picked[r.line] && <Badge variant="warning" label="đoán" />}</HStack>
        <HStack gap={1} align="center" wrap="wrap"><Text type="supporting" size="xsm">“{r.name}”{m?.via === "customer_alias" && !picked[r.line] ? " · tên riêng của khách" : ""}</Text>{link("đổi", () => setPickLine(r.line))}</HStack>
        {unitFix(r)}
      </VStack>
    );
  };
  /** ĐVT hiển thị: khi quy đổi (lạng → kg) thì giữ ĐVT khách ghi vì số trong ô là theo đơn vị đó. */
  const unitText = (r: SheetRow) => { const p = prod[r.line]; return !p?.unit ? r.unit ?? "" : p.mult !== 1 ? r.unit ?? "" : unitLabel(p.unit); };
  const unitCell = (r: SheetRow) => { const p = prod[r.line]; return p ? <VStack gap={0}><Text>{unitText(r) || "—"}</Text>{p.unit && p.mult !== 1 && <Text type="supporting" size="xsm">→ {unitLabel(p.unit)} (×{String(p.mult).replace(".", ",")})</Text>}</VStack> : <Text>{r.unit ?? "—"}</Text>; };
  const colMoney = (o?: { amount: number; priced: boolean }) => (o ? (o.priced ? money(o.amount) : `≥ ${money(o.amount)}`) : "—");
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
  function openReview(r: SheetRow, c: SheetColumn) { setReviewKey({ line: r.line, col: c.index }); }
  /** Ô có hiện trong danh sách theo chi nhánh (điện thoại): có số, hoặc là ô cần xem chưa có số. */
  const shows = (r: SheetRow, c: SheetColumn) => r.cells[model.ci(c)] != null || cellOpen(r, c, parsed.columns);
  const nOk = parsed.rows.filter((r) => model.hasQty(r) && prod[r.line]).length;
  const nChoose = model.unlinked.filter((r) => matches[r.line]?.status === "choose").length;
  const activeMob = model.cols.find((c) => c.index === mobCol) ?? model.cols[0];
  const reviewBtn = (r: SheetRow, c: SheetColumn, v: number | null, tail?: string) => {
    const m = metaOf(r.line, c.index);
    return <Button size="sm" variant="primary" label={`Cần xem: ${r.name}, ${c.header}`} onClick={() => openReview(r, c)} data-cell="review" tooltip={m?.prefilled ? "Máy điền sẵn theo cột TỔNG — cần bạn xác nhận" : undefined}>{v == null ? "?" : q3(v)}{tail ?? ""}</Button>;
  };

  const grid = (
    <VStack gap={2} data-testid="bs-desk">
      <Table density="compact" dividers="grid" textOverflow="wrap">
        <TableHeader><TableRow>
          <TableHeaderCell>Mặt hàng</TableHeaderCell><TableHeaderCell>ĐVT</TableHeaderCell><TableHeaderCell>TỔNG khách</TableHeaderCell>
          {shownCols.map((c) => <TableHeaderCell key={c.index}><VStack gap={1} data-testid="bs-col" data-warn={colBad(c) ? "1" : "0"}><Text weight="semibold" size="sm">{c.header}</Text>{colSelect(c)}</VStack></TableHeaderCell>)}
        </TableRow></TableHeader>
        <TableBody>
          {parsed.rows.map((r) => (
            <TableRow key={r.line}>
              <TableCell><VStack gap={0} data-testid="bs-row" data-need={!prod[r.line] && model.hasQty(r) ? "1" : "0"}>{prodCell(r)}</VStack></TableCell>
              <TableCell>{unitCell(r)}</TableCell>
              <TableCell>{r.declaredTotal == null ? <Text type="supporting">—</Text> : <HStack gap={1} align="center" data-testid="bs-total" data-bad={r.totalMismatch ? "1" : "0"}><Text hasTabularNumbers weight="semibold">{q3(r.declaredTotal)}</Text>{r.totalMismatch && <Badge variant="error" label={`≠ ${q3(r.sum)}`} />}</HStack>}</TableCell>
              {shownCols.map((c) => {
                const v = r.cells[model.ci(c)];
                const rev = !!metaOf(r.line, c.index) && cellOpen(r, c, parsed.columns);
                return <TableCell key={c.index}>{rev ? reviewBtn(r, c, v) : v == null ? <Text type="supporting">—</Text> : <Text hasTabularNumbers>{q3(v)}</Text>}</TableCell>;
              })}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter><TableRow>
          <TableCell><Text weight="semibold">Tiền hàng / chi nhánh</Text></TableCell><TableCell>{""}</TableCell><TableCell>{""}</TableCell>
          {shownCols.map((c) => <TableCell key={c.index}><Text hasTabularNumbers weight="semibold" data-testid="bs-foot">{colMoney(orderOf(c))}</Text></TableCell>)}
        </TableRow></TableFooter>
      </Table>
      <Text type="supporting" size="xsm">Số khách ghi · cột/hàng cần xử lý được đánh dấu · TỔNG khách ghi không khớp các cột hiện huy hiệu đỏ{image ? " · nút xanh = cần xem, so với ảnh rồi xác nhận hoặc sửa (kể cả ô máy điền theo TỔNG)" : ""}.</Text>
    </VStack>
  );

  const mob = (
    <VStack gap={3} data-testid="bs-mob">
      <HStack gap={1} wrap="wrap" role="group" aria-label="Chọn chi nhánh" data-testid="bs-chips">
        {shownCols.map((c) => (
          <Button key={c.index} size="sm" label={`${c.header} · ${parsed.rows.filter((r) => shows(r, c)).length}`} variant={activeMob?.index === c.index ? "primary" : "secondary"} aria-pressed={activeMob?.index === c.index} data-warn={colBad(c) ? "1" : "0"} onClick={() => setMobCol(c.index)} />
        ))}
      </HStack>
      {activeMob && choice[activeMob.index] !== "skip" && (
        <VStack gap={3}>
          {colSelect({ ...activeMob })}
          <VStack gap={2}>
            {parsed.rows.filter((r) => shows(r, activeMob)).map((r) => {
              const p = prod[r.line]; const v = r.cells[model.ci(activeMob)] as number | null;
              const m = metaOf(r.line, activeMob.index); const rev = !!m && cellOpen(r, activeMob, parsed.columns); const pr = p?.unit ? prices[ckey(p.id, p.unit)] : undefined;
              return (
                <Card key={r.line} padding={3} variant={p && !p.issue ? "default" : "muted"}>
                  <HStack justify="between" align="start" gap={3}>
                    <VStack gap={0}>
                      <Text weight="semibold">{p ? p.name : r.name}</Text>
                      {p ? <Text type="supporting" size="xsm">“{r.name}”{matches[r.line]?.status === "guess" && !picked[r.line] ? " · đoán" : ""}{r.totalMismatch ? " · TỔNG lệch" : ""}{rev && m?.prefilled ? " · điền theo TỔNG, cần xác nhận" : ""}</Text> : unresolved(r)}
                      {p && unitFix(r)}
                    </VStack>
                    <VStack gap={0} align="end">
                      {rev ? reviewBtn(r, activeMob, v, ` ${unitText(r)}`) : <Text weight="semibold" hasTabularNumbers>{q3(v)} {unitText(r)}</Text>}
                      {!rev && pr?.unitPrice != null && p && v != null && <Text type="supporting" size="xsm" hasTabularNumbers>{money(lineAmt(pr.unitPrice, r3(v * p.mult), pr.factorMilli))}</Text>}
                    </VStack>
                  </HStack>
                </Card>
              );
            })}
            {!parsed.rows.some((r) => shows(r, activeMob)) && <Text type="supporting">Chi nhánh này không có hàng.</Text>}
          </VStack>
          <HStack justify="between"><Text weight="semibold">Tiền hàng chi nhánh</Text><Text weight="semibold" hasTabularNumbers>{colMoney(orderOf(activeMob))}</Text></HStack>
        </VStack>
      )}
    </VStack>
  );

  return (
    <VStack gap={4} data-testid="bs">
      <Card padding={3}>
        <VStack gap={3}>
          <HStack justify="between" align="center" wrap="wrap" gap={2}>
            <Heading level={5}>{image ? "Bảng đọc từ ảnh" : "Bảng khách gửi"}</Heading>
            {image ? <Button label="Đọc ảnh khác" variant="ghost" size="sm" onClick={image.onRetake} /> : <Button label="Dán lại" variant="ghost" size="sm" onClick={() => { setParsed(null); }} />}
          </HStack>
          <HStack gap={1} wrap="wrap" align="center">
            <Badge variant="success" label={`${parsed.rows.length} mặt hàng`} /><Badge variant="info" label={`${parsed.columns.length} cột chi nhánh`} />
            {model.unmapped.length > 0 && <Badge variant="warning" label={`${model.unmapped.length} cột chưa ghép`} />}
            {totalBad > 0 && <Badge variant="error" label={`${totalBad} hàng lệch TỔNG`} />}
            {image && <>
              <Badge variant="success" label={`${imgStat.ok} ô đọc chắc`} />
              {model.imgRows.length > 0 ? <Badge variant="warning" label={`${imgStat.review} ô cần xem · ${model.imgRows.length} dòng`} /> : <Badge variant="success" label="Không còn ô cần xem" />}
            </>}
            {matching ? <Badge variant="info" label="Đang khớp tên hàng…" /> : <>
              {nOk > 0 && <Badge variant="success" label={`${nOk} hàng đã khớp sản phẩm`} />}
              {nChoose > 0 && <Badge variant="warning" label={`${nChoose} hàng cần chọn loại`} />}
              {model.unlinked.length - nChoose > 0 && <Badge variant="error" label={`${model.unlinked.length - nChoose} hàng chưa có SP`} />}
            </>}
            <Text type="supporting" size="xsm">Khách: <Text weight="semibold">{parsed.customer.name}</Text> · giao {ymd(deliveryDate)}</Text>
          </HStack>
          <CheckboxInput label="Nhớ cho khách này — tên hàng bạn chọn/tạo hôm nay lần sau tự khớp" value={rememberAlias} onChange={(v: boolean) => setRememberAlias(v)} />
        </VStack>
      </Card>

      {todo.length > 0 && (
        <Card padding={3} variant={model.blocking > 0 ? "orange" : "muted"}>
          <VStack gap={2} data-testid="bs-todo">
            <Heading level={6}>Cần xử lý ({model.blocking > 0 ? model.blocking : todo.length})</Heading>
            {todo.map((t) => <HStack key={t.key} gap={2} align="start"><Badge variant={t.info ? "neutral" : "warning"} label={t.info ? "Lưu ý" : "Cần làm"} />{t.node}</HStack>)}
          </VStack>
        </Card>
      )}

      <Card padding={3}>
        <VStack gap={3}><Heading level={5}>Hàng × chi nhánh</Heading>{nho ? mob : grid}</VStack>
      </Card>

      <Grid columns={{ minWidth: 300, repeat: "fit" }} gap={3}>
        <Card padding={3}>
          <VStack gap={2}>
            <HStack justify="between" align="center" gap={2}><Heading level={6}>Hạn mức công nợ</Heading><Badge variant={blocked ? "error" : "success"} label={cr.overdueCount > 0 ? "Có nợ quá hạn" : over ? "Vượt hạn mức" : "Trong hạn mức"} /></HStack>
            <HStack justify="between"><Text type="supporting">Nợ hiện tại</Text><Text hasTabularNumbers>{money(cr.balance)}</Text></HStack>
            {cr.openOrders > 0 && <HStack justify="between"><Text type="supporting">Đơn đang mở chưa xuất hoá đơn</Text><Text hasTabularNumbers>{money(cr.openOrders)}</Text></HStack>}
            <HStack justify="between"><Text type="supporting">Lô này ({model.orders.length} đơn)</Text><Text hasTabularNumbers>+ {money(model.total)}</Text></HStack>
            <ProgressBar label="Hạn mức đã dùng" isLabelHidden value={pct} variant={over ? "error" : pct > 85 ? "warning" : "success"} />
            <HStack justify="between"><Text weight="semibold">Sau lô / hạn mức</Text><Text weight="semibold" hasTabularNumbers>{money(after)} / {money(cr.creditLimit)}</Text></HStack>
            <Text type="supporting" size="xsm">{blocked ? "Cả lô sẽ chờ chủ cửa hàng duyệt, chưa giữ hàng." : "Kiểm trên tổng cả lô — vượt thì cả lô chờ chủ duyệt."}</Text>
          </VStack>
        </Card>
        <Card padding={3}>
          <VStack gap={2} data-testid="bs-brl">
            <HStack justify="between" align="center" gap={2}><Heading level={6}>Sẽ tạo {model.orders.length} đơn</Heading><Text type="supporting" size="xsm">mỗi chi nhánh 1 đơn</Text></HStack>
            {model.orders.map((o) => <HStack key={o.col.index} justify="between" gap={2}><Text>{parsed.addresses.find((a) => a.id === o.addressId)?.label}</Text><Text hasTabularNumbers>{o.lineCount} mặt hàng · {colMoney(o)}</Text></HStack>)}
            {!model.orders.length && <Text type="supporting">Chưa chi nhánh nào có hàng.</Text>}
          </VStack>
        </Card>
        {image && (
          <Card padding={3}>
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2}><Heading level={6}>Ảnh khách gửi</Heading><Button label={showImg ? "Thu gọn" : "Xem ảnh"} variant="ghost" size="sm" aria-expanded={showImg} onClick={() => setShowImg(!showImg)} /></HStack>
              <Text type="supporting" size="xsm">Đọc xong trong {image.seconds} giây · hôm nay đã đọc {image.usedToday}/{image.dailyLimit} ảnh · ảnh chỉ nằm trên máy này, không được lưu.</Text>
              {showImg && (
                <VStack gap={1}>
                  <img src={image.src} alt="Ảnh bảng khách gửi" width={bigImg ? 900 : 360} />
                  <Button label={bigImg ? "Thu nhỏ" : "Phóng to"} variant="ghost" size="sm" onClick={() => setBigImg(!bigImg)} />
                </VStack>
              )}
              {image.warnings.slice(0, 3).map((w, i) => <Text key={i} type="supporting" size="xsm">{w}</Text>)}
            </VStack>
          </Card>
        )}
      </Grid>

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

      <ProductPickDialog open={pickLine != null} onClose={() => setPickLine(null)} title={`Chọn sản phẩm cho “${parsed.rows.find((r) => r.line === pickLine)?.name ?? ""}”`}
        onPick={(p) => { if (pickLine != null) pickProduct(pickLine, p); setPickLine(null); }} />
      {quickLine != null && (() => {
        const row = parsed.rows.find((r) => r.line === quickLine)!;
        return (
          <FormDialog title={`Tạo sản phẩm “${row.name}”`} onClose={() => setQuickLine(null)} width={520} footer={<HStack justify="end"><Button label="Đóng" variant="ghost" onClick={() => setQuickLine(null)} /></HStack>}>
            <QuickProduct initialName={row.name} initialUnit={guessStored(row.unit)} customerId={customerId} onCancel={() => setQuickLine(null)}
              onCreated={async (np) => { setQuickLine(null); reloadCatalog(); await assign(row, np.id, np.name, true); }} />
          </FormDialog>
        );
      })()}

      {addCol && (
        <FormDialog title="Thêm chi nhánh cho khách" onClose={() => setAddCol(null)} width={480}
          footer={<HStack gap={2} justify="end"><Button label="Đóng" variant="ghost" onClick={() => setAddCol(null)} /><Button label="Thêm chi nhánh" variant="primary" isDisabled={addCol.label.trim().length < 1 || addCol.address.trim().length < 3} onClick={saveBranch} /></HStack>}>
          <VStack gap={3}>
            <TextInput label="Tên chi nhánh" value={addCol.label} onChange={(v) => setAddCol({ ...addCol, label: v })} />
            <TextInput label="Địa chỉ giao" value={addCol.address} placeholder="Số nhà, đường, quận…" onChange={(v) => setAddCol({ ...addCol, address: v })} hasAutoFocus />
            <Text type="supporting" size="sm">Tạo địa chỉ giao mới cho khách; cột “{addCol.col.header}” sẽ được nhớ cho lần sau.</Text>
          </VStack>
        </FormDialog>
      )}

      {dup && (
        <FormDialog title="Đã có lô đơn cho ngày này" onClose={() => setDup(null)} width={520}
          footer={<HStack gap={2} justify="end"><Button label="Đóng" variant="ghost" onClick={() => setDup(null)} /><Button label="Vẫn tạo lô mới" variant="primary" isLoading={submitting} onClick={() => submit(true)} /></HStack>}>
          <VStack gap={3}>
            <Text>Khách này đã có lô đơn giao ngày {ymd(deliveryDate)}. Có thể bạn đang dán lại cùng một bảng.</Text>
            {dup.map((b: any) => (
              <Card key={b.id} padding={3}><HStack justify="between" align="center" gap={2}><Text><Text weight="semibold">{b.id}</Text> <Text type="supporting" size="sm">{b.orderCount} đơn · {money(b.total)}</Text></Text>
                <Button size="sm" variant="ghost" label="Xem lô" onClick={() => (openBatch ? openBatch(b.id) : navigate(`/b2b-orders/bulk?tab=batches&open=${b.id}`))} /></HStack></Card>
            ))}
          </VStack>
        </FormDialog>
      )}
    </VStack>
  );
}

function Result({ done, parsed, onAgain, onOpen }: { done: Created; parsed: Parsed | null; onAgain: () => void; onOpen?: (id: string) => void }) {
  const label = (id: number) => parsed?.addresses.find((a) => a.id === id)?.label ?? `#${id}`;
  return (
    <Card padding={4}>
      <VStack gap={3} data-testid="bs-result">
        <Heading level={4}>{done.creditBlocked ? "Lô đã tạo — chờ chủ duyệt hạn mức" : `Đã tạo ${done.orders.length} đơn sỉ`}</Heading>
        {done.creditBlocked
          ? <Banner status="info" title={`Tổng lô ${money(done.total)} vượt hạn mức công nợ`} description={`Các đơn ở trạng thái “Mới”, chưa giữ hàng. Sau khi chủ cửa hàng duyệt (Duyệt › yêu cầu #${done.approvalId}), mở lô và bấm “Giữ hàng cả lô”.`} />
          : <Banner status="info" title={`Mã lô ${done.batchId} · tổng ${money(done.total)}`} description="Hàng đã được giữ theo FEFO; phần thiếu (nếu có) đã vào PO tự động." />}
        <VStack gap={2}>
          {done.orders.map((o) => (
            <Card key={o.id} padding={3}><HStack justify="between" align="center" gap={2} wrap="wrap">
              <HStack gap={2} align="center"><Button label={o.code} variant="ghost" size="sm" onClick={() => navigate(`/b2b-orders/${o.id}`)} /><Text type="supporting" size="sm">{label(o.addressId)}</Text></HStack>
              <HStack gap={2} align="center"><Badge variant={o.status === "confirmed" ? "success" : "warning"} label={o.status === "confirmed" ? "Đã giữ hàng" : "Mới"} /><Text hasTabularNumbers>{money(o.total)}</Text></HStack>
            </HStack></Card>
          ))}
        </VStack>
        <HStack gap={2} wrap="wrap"><Button label="Nhập bảng khác" onClick={onAgain} />{onOpen ? <Button label={`Xem lô ${done.batchId}`} variant="ghost" onClick={() => onOpen(done.batchId)} /> : <Button label="Xem lô đã nhập" variant="ghost" onClick={() => navigate(`/b2b-orders/bulk?tab=batches&open=${done.batchId}`)} />}</HStack>
      </VStack>
    </Card>
  );
}
