import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ClipboardList, ImageUp, FileText, ListPlus, Menu, Plus, Search } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { openPdf } from "../../download";
import { todayVN, fmtDay, uuid, NUM_LOCALE } from "../../format";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync, useDebounced, useListNav } from "../../components/ui";
import { gridPrice, lineFor, linesFor, productsByIds } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import Nguon from "./Nguon";
import { FormDialog, HStack, VStack, useNarrow } from "./kit";
import LinesGrid, { n3 } from "./order/LinesGrid";
import SheetGrid, { type SheetMeta } from "./order/SheetGrid";
import { CreditCard, DeliveryCard, FrequentCard, TotalsCard } from "./order/Side";
import { hopLeTab, linesToSave, modeOf, newTab, tong, totalKg, type FLine, type Mode, type Tab } from "./order/model";
import { peekHandoff, setHandoff, type Handoff } from "./order/handoff";
import { posCartLines, takePosCart } from "./order/from-pos";
import { applySheet } from "./order/sheet-merge";
import DatTheoMau, { type MauApplied } from "./order/DatTheoMau";
import BranchMatrix from "./order/BranchMatrix";
import MauBar from "./order/MauBar";
import { SaveAsTemplate } from "./order/TemplateManager";
import { setCellQty, skipNote, splitEmpty } from "./order/templates";
import "./order/order.css";
import "./order/mau.css";
import { MoneyBox } from "../../components/money-box";

/** Ngữ cảnh lô khi các tab đến từ "Nhập từ ảnh · Excel" (để Lưu tất cả ghi vào "Lô đã nhập" + nhớ ghép cột / tên riêng). */
type Bulk = Pick<Handoff, "source" | "clientUuid" | "title" | "columnsToRemember" | "aliasesToRemember" | "unmatchedNames" | "imageSrc">;

const tr = (n: number) => `${(n / 1_000_000).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 1 })}tr`;

/** Dựng trong màn Bán hàng (chế độ Đơn sỉ, ban-le/PosSi.tsx): Huỷ thì mở đơn trống mới tại chỗ thay vì về danh sách;
 *  `modeSwitch` = ô chọn chế độ hiện trên thanh xanh ở điện thoại. */
export type Embedded = { onCancel: () => void; modeSwitch?: ReactNode };

export default function OrderForm({ editId, embedded }: { editId?: number; embedded?: Embedded }) {
  const can = useCan();
  const nho = useNarrow();
  const search = new URLSearchParams(location.search);
  const [tabs, setTabs] = useState<Tab[]>(() => [newTab({ customerId: search.get("customerId") ?? "", date: search.get("date") || todayVN(1) })]);
  const [cur, setCur] = useState(0);
  const t = tabs[cur] ?? tabs[0];
  const set = useCallback((p: Partial<Tab>) => setTabs((a) => a.map((x, i) => (i === cur ? { ...x, ...p } : x))), [cur]);
  const [tim, setTim] = useState("");
  const dtim = useDebounced(tim, 200);
  const [picker, setPicker] = useState(false);
  const [nguon, setNguon] = useState(false);
  const [menu, setMenu] = useState(false);
  const [moRong, setMoRong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [block, setBlock] = useState<any>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [anh, setAnh] = useState(false);
  const [dupBatch, setDupBatch] = useState<any[] | null>(null);
  /** Đặt theo mẫu: tên mẫu, mã lô (lưu tất cả nguyên tử), mã chi nhánh theo addressId; `luoi` = đang xem lưới hàng × chi nhánh. */
  const [mau, setMau] = useState<{ name: string; uuid: string; codes: Record<string, string | null> } | null>(null);
  const [luoi, setLuoi] = useState(false);
  const [datMau, setDatMau] = useState(false);
  const [luuMau, setLuuMau] = useState(false);
  const loaded = useRef(false);

  // khách vừa chọn trong ô tìm (có nhóm khách ngay, trước khi hồ sơ chi tiết tải xong)
  const [picked, setPicked] = useState<any>(null);
  const cd = useAsync(() => (t.customerId ? get(`/customers/${t.customerId}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [t.customerId]);
  const wins = useAsync(() => get("/b2b/delivery-windows", undefined, { silent: true }).then((r: any) => r.windows as string[]).catch(() => [] as string[]), []);
  const pls = useAsync(() => (t.customerId ? get("/price-lists/applicable", { channel: "b2b", customerId: t.customerId }, { silent: true }).then((r: any) => (r?.current?.name as string) ?? null).catch(() => null) : Promise.resolve(null)), [t.customerId]);
  // PR 4b + bỏ giới hạn 200: ô chọn khách tìm trên máy chủ (mọi khách đang hoạt động); khách đang chọn lấy từ hồ sơ chi tiết
  const cust: any = (cd.data as any)?.id && String((cd.data as any).id) === t.customerId ? cd.data : picked && String(picked.id) === t.customerId ? picked : null;
  const addrs: any[] = (cd.data as any)?.addresses ?? [];
  const addrLabel = (id: string) => addrs.find((a) => String(a.id) === id)?.label as string | undefined;

  // chọn khách → chi nhánh mặc định
  useEffect(() => {
    if (addrs.length && !addrs.some((a) => String(a.id) === t.addressId)) { const a = addrs.find((x) => x.isDefault) ?? addrs[0]; set({ addressId: String(a.id), branch: a.label }); }
    else if (t.addressId && addrLabel(t.addressId) && addrLabel(t.addressId) !== t.branch) set({ branch: addrLabel(t.addressId) });
  }, [cd.data, t.addressId]); // eslint-disable-line

  // sửa đơn có sẵn / sao chép đơn
  useEffect(() => {
    if (loaded.current) return;
    const copy = Number(search.get("copy")) || 0;
    const id = editId ?? copy;
    if (!id) return;
    loaded.current = true;
    (async () => {
      const o: any = await get(`/b2b/orders/${id}`);
      // 2 lệnh cho cả đơn (thông tin hàng + báo giá nhiều hàng), không lặp theo từng dòng
      const pm = await productsByIds(o.lines.map((l: any) => l.productId));
      const ps: ProductLite[] = o.lines.map((l: any) => pm.get(l.productId) ?? { id: l.productId, name: l.productName, baseUnit: l.unit });
      const gs = await linesFor(ps, { customerId: o.customerId }, o.lines.map((l: any) => ({ qty: l.qty, unit: l.unit, vat: l.vatRateBp })));
      // Sửa đơn: giữ đơn giá đã lưu. Sao chép: giá lấy lại theo bảng giá hiện tại (hàng chưa có bảng giá dùng giá gợi ý như khi thêm hàng).
      const lines: FLine[] = gs.map((g, i) => ({
        ...g, unitPrice: editId ? o.lines[i].unitPrice : g.source === "suggested" && g.sug ? g.sug.suggested : 0, disc: 0, note: o.lines[i].note ?? "",
      }));
      // Sao chép: mở ở "Tìm từng món" và chốt cách nhập — bảng hàng của khách tải xong sau KHÔNG chuyển tab sang "Nhập theo bảng"
      // (trước đây làm lệch các dòng đang sao chép); vẫn chuyển sang bảng được bằng nút "Nhập theo bảng".
      setTabs([newTab({ customerId: String(o.customerId), addressId: String(o.addressId), branch: o.addressLabel ?? undefined, date: editId ? o.deliveryDate : todayVN(1), window: o.deliveryWindow ?? "", note: o.note ?? "", lines, ...(editId ? { orderId: o.id, status: o.status, uuid: "" } : { mode: "tim" as Mode, modePicked: true }) })]);
    })().catch(() => toast("Không tải được đơn", "error"));
  }, []); // eslint-disable-line

  // Từ POS "Chuyển thành đơn sỉ": giỏ quầy điền sẵn tab đầu (khách, chi nhánh, dòng hàng)
  useEffect(() => {
    if (loaded.current || search.get("from") !== "pos") return;
    const c = takePosCart();
    if (!c) return;
    loaded.current = true;
    (async () => {
      const cu: any = c.customerId ? await get(`/customers/${c.customerId}`, undefined, { silent: true }).catch(() => null) : null;
      const lines = await posCartLines(c, cu?.customerGroupId);
      setTabs([newTab({ customerId: c.customerId ? String(c.customerId) : "", ...(c.addressId ? { addressId: String(c.addressId) } : {}), date: todayVN(1), lines, mode: "tim" as Mode, modePicked: true })]);
    })().catch(() => toast("Không mang được giỏ từ quầy sang đơn sỉ", "error"));
  }, []); // eslint-disable-line

  // Từ "Nhập từ ảnh · Excel": mỗi chi nhánh một tab, điền sẵn dòng hàng
  useEffect(() => {
    const h = peekHandoff();
    if (!h || loaded.current || search.get("from") !== "bulk") return;
    loaded.current = true;
    (async () => {
      const c: any = await get(`/customers/${h.customerId}`, undefined, { silent: true }).catch(() => null);
      const ctx = { groupId: c?.customerGroupId, customerId: h.customerId };
      const ids = [...new Set(h.tabs.flatMap((x) => x.lines.map((l) => l.productId)))];
      const pm = await productsByIds(ids);
      const gs = await linesFor(ids.map((id) => pm.get(id) ?? { id, name: `Hàng #${id}`, baseUnit: "kg" }), ctx);
      const base = new Map(gs.map((g) => [g.product.id, g.source === "suggested" && g.sug ? { ...g, unitPrice: g.sug.suggested } : g]));
      // tab từ ảnh/Excel mở ở chế độ tìm từng món: dòng đã có sẵn, cần rà "cần xem"; vẫn chuyển sang bảng được
      const nt = h.tabs.map((x) => newTab({
        customerId: String(h.customerId), addressId: String(x.addressId), branch: x.addressLabel, bulkTab: true, date: h.deliveryDate, mode: "tim", modePicked: true,
        lines: x.lines.map((l) => ({ ...base.get(l.productId)!, key: `${l.productId}-${Math.random().toString(36).slice(2, 8)}`, unit: l.unit, qty: l.qty, disc: 0, note: "", review: !!l.review })),
      }));
      setTabs(nt); setCur(0);
      setBulk({ source: h.source, clientUuid: h.clientUuid, title: h.title, columnsToRemember: h.columnsToRemember, aliasesToRemember: h.aliasesToRemember, unmatchedNames: h.unmatchedNames, imageSrc: h.imageSrc });
    })().catch(() => toast("Không mở được các đơn từ bảng đã nhập", "error"));
  }, []); // eslint-disable-line

  const so = useMemo(() => tong(t.lines, t.discount), [t.lines, t.discount]);
  const totals = useMemo(() => tabs.map((x) => tong(x.lines, x.discount).total), [tabs]);
  // Công nợ tính chung công ty mẹ: cộng mọi tab MỚI của cùng khách (đơn đang sửa tự trừ phần của chính nó ở máy chủ)
  const sameCust = tabs.map((x, i) => ({ x, i })).filter(({ x }) => x.customerId === t.customerId && !x.orderId);
  const amount = t.orderId ? so.total : sameCust.reduce((s, { i }) => s + totals[i], 0);
  const soDon = t.orderId ? 1 : sameCust.length;
  // gõ số lượng làm tổng đổi liên tục → chờ ngừng gõ 400ms mới hỏi lại hạn mức (trước đây mỗi phím một lệnh)
  const amountD = useDebounced(amount, 400);
  const prev = useAsync(
    () => (t.customerId ? get("/b2b/credit-preview", { customerId: t.customerId, amount: amountD, excludeOrderId: t.orderId }, { silent: true }).catch(() => null) : Promise.resolve(null)),
    [t.customerId, amountD, t.orderId],
  );
  const cp: any = prev.data;
  const vuot = !!cp && (cp.overBy > 0 || cp.overdueCount > 0);
  const dup = useAsync(
    () => (t.customerId && t.addressId && t.date && !t.orderId ? get("/b2b/duplicate-check", { customerId: t.customerId, addressId: t.addressId, deliveryDate: t.date }, { silent: true }).then((r: any) => r.duplicates as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])),
    [t.customerId, t.addressId, t.date, t.orderId],
  );
  const freq = useAsync(() => (t.customerId ? get(`/b2b/customers/${t.customerId}/frequent-items`, undefined, { silent: true }).then((r: any) => r.items as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])), [t.customerId]);
  const recent = useAsync(() => (t.customerId ? get("/b2b/orders", { customerId: t.customerId, limit: 3 }, { silent: true }).then((r: any) => r.items as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])), [t.customerId]);
  const found = useAsync(() => (dtim.trim() ? get("/products", { sort: "relevance", q: dtim, limit: 8, active: 1 }, { silent: true }).then((r) => items<ProductLite>(r)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dtim]);
  // Bảng hàng của khách (hay đặt + bảng giá riêng): một lệnh cho cả bảng, giá điền sẵn theo khách
  const sheet = useAsync(() => (t.customerId && can("b2b.write") ? get(`/b2b/customers/${t.customerId}/order-sheet`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [t.customerId]);
  const sheetRows: any[] = (sheet.data as any)?.customerId === Number(t.customerId) ? (sheet.data as any).items : [];
  const sheetMeta = useMemo(() => new Map<number, SheetMeta>(sheetRows.map((r) => [r.productId, { rank: r.rank, orders: r.orders, lastPrice: r.lastPrice, lastDate: r.lastDate, lastUnit: r.lastUnit, groupId: r.groupId ?? null, groupName: r.groupName ?? null }])), [sheet.data]); // eslint-disable-line
  // Giá lần trước: hàng trong bảng đã có sẵn; hàng khác chỉ hỏi phần CHƯA hỏi (trước đây mỗi lần thêm hàng hỏi lại cả đơn)
  const lastRef = useRef<{ cid: string; m: Record<string, any>; asked: Set<number> }>({ cid: "", m: {}, asked: new Set() });
  const [lastVer, setLastVer] = useState(0);
  useEffect(() => {
    if (!t.customerId) return;
    if (lastRef.current.cid !== t.customerId) lastRef.current = { cid: t.customerId, m: {}, asked: new Set() };
    const c = lastRef.current;
    const miss = [...new Set(t.lines.map((l) => l.product.id))].filter((id) => !c.asked.has(id) && !sheetMeta.has(id));
    if (!miss.length) return;
    miss.forEach((id) => c.asked.add(id));
    for (let i = 0; i < miss.length; i += 100)
      get(`/b2b/customers/${t.customerId}/last-prices`, { productIds: miss.slice(i, i + 100).join(",") }, { silent: true })
        .then((r: any) => { if (lastRef.current === c) { Object.assign(c.m, r.prices); setLastVer((v) => v + 1); } }).catch(() => undefined);
  }, [t.customerId, t.lines.length, sheetMeta]);
  const lastMap = useMemo(() => {
    const m: Record<string, { unitPrice: number; date: string }> = { ...lastRef.current.m };
    for (const [id, x] of sheetMeta) if (x.lastPrice != null) m[id] = { unitPrice: x.lastPrice, date: x.lastDate ?? "" };
    return m;
  }, [sheetMeta, lastVer]); // eslint-disable-line

  // Bảng hàng (toàn bộ hàng đang bán) tải xong → các tab của khách này: mặc định "Nhập theo bảng" (trừ khi người dùng đã tự chọn) và trộn bảng vào tab.
  // Đổi khách → bỏ các dòng bảng cũ chưa nhập số lượng.
  useEffect(() => {
    if (!sheet.data) return;
    const cid = String((sheet.data as any).customerId);
    setTabs((a) => {
      const n = a.map((x) => applySheet(x, cid, sheetRows));
      return n.some((x, i) => x !== a[i]) ? n : a;
    });
  }, [sheet.data, tabs.map((x) => `${x.customerId}:${x.sheetFor ?? ""}`).join("|")]); // eslint-disable-line

  const bang = modeOf(t) === "bang";
  /** Ô số lượng cần nhận con trỏ sau lần vẽ tới (theo khoá dòng). */
  const focusKey = useRef<string | null>(null);
  const [loc, setLoc] = useState("");
  const [chiDaNhap, setChiDaNhap] = useState(false);
  const [nhom, setNhom] = useState("");
  const addProduct = async (p: ProductLite, qty = 0) => {
    // đã có trong đơn/bảng: không thêm trùng, chỉ đưa con trỏ tới dòng đó (bấm "Khách hay đặt" thì đặt tối thiểu 1)
    const co = t.lines.find((l) => l.product.id === p.id);
    if (co) {
      if (qty > 0 && !(co.qty > 0)) setLineByKey(co.key, { qty });
      setLoc(""); setChiDaNhap(false); setNhom(""); focusKey.current = co.key; setLastVer((v) => v + 1);
      return;
    }
    const g = await lineFor(p, { groupId: cust?.customerGroupId, customerId: cust?.id }, { qty });
    if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested; // hàng chưa có bảng giá: dùng giá gợi ý từ giá nhập
    focusKey.current = g.key;
    setTabs((a) => a.map((x, i) => (i === cur ? { ...x, lines: [...x.lines, { ...g, disc: 0, note: "", ...(modeOf(x) === "bang" ? { fromSheet: true } : {}) }] } : x)));
  };
  /** Thêm nhiều hàng một lượt (bỏ hàng đã có / trùng), rồi đưa con trỏ vào ô số lượng dòng đầu tiên vừa thêm. */
  const addMany = async (ps: ProductLite[]) => {
    const have = new Set(t.lines.map((l) => Number(l.product.id)));
    const moi = ps.filter((p) => { if (have.has(Number(p.id))) return false; have.add(Number(p.id)); return true; });
    if (!moi.length) { toast("Các hàng đã chọn đều có trong đơn", "info"); return; }
    // một lệnh báo giá cho cả nhóm (trước đây mỗi hàng một lệnh, chạy lần lượt)
    const gs: FLine[] = (await linesFor(moi, { groupId: cust?.customerGroupId, customerId: cust?.id })).map((g) => ({
      ...g, ...(g.source === "suggested" && g.sug ? { unitPrice: g.sug.suggested } : {}), disc: 0, note: "", ...(bang ? { fromSheet: true } : {}),
    }));
    focusKey.current = gs[0]?.key ?? null;
    setLoc(""); setChiDaNhap(false); setNhom("");
    setTabs((a) => a.map((x, i) => (i === cur ? { ...x, lines: [...x.lines, ...gs] } : x)));
  };
  // Đưa con trỏ vào ô số lượng của dòng vừa thêm (một lần sau khi vẽ; không dò DOM theo chu kỳ)
  useEffect(() => {
    const k = focusKey.current;
    if (!k) return;
    const id = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-ds-key="${k}"] input`);
      if (!el) return;
      focusKey.current = null;
      el.scrollIntoView?.({ block: "nearest" }); el.focus(); el.select?.();
    });
    return () => cancelAnimationFrame(id);
  });
  const dat = (i: number, p: Partial<FLine>) => set({ lines: t.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const bo = (i: number) => set({ lines: t.lines.filter((_, k) => k !== i) });
  /** Sửa một dòng theo khoá — handler ổn định cho bảng nhập (dòng memo không vẽ lại khi dòng khác đổi). */
  const setLineByKey = useCallback((key: string, p: Partial<FLine>) => setTabs((a) => a.map((x, i) => (i === cur ? { ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) } : x))), [cur]);
  const onQty = useCallback((key: string, qty: number) => setLineByKey(key, { qty }), [setLineByKey]);
  const onUnit = useCallback((key: string, unit: string) => setLineByKey(key, { unit }), [setLineByKey]);
  const onPrice = useCallback((key: string, unitPrice: number) => setLineByKey(key, { unitPrice }), [setLineByKey]);
  // Sửa giá tay ở ô đơn giá: chủ + quản lý (sales.price_edit); giá nhập trong khung gợi ý chỉ cho người xem giá vốn
  const canEditPrice = can("sales.price_edit"), canCost = can("prices.view_cost");
  /** Đổi cách nhập. Sang "tìm từng món": bỏ các dòng bảng chưa nhập số lượng. Sang "bảng": trộn lại bảng hàng của khách. */
  const doiCach = (m: Mode) => {
    if (m === modeOf(t)) return;
    setLoc(""); setChiDaNhap(false); setNhom("");
    // sheetFor bỏ trống → hiệu ứng trộn bảng chạy lại theo cách nhập mới
    set({ mode: m, modePicked: true, sheetFor: undefined });
  };

  /** "Đặt theo mẫu": thay các tab trống bằng mỗi chi nhánh một tab (giữ tab đang sửa đơn / đã nhập hàng), mở lưới hàng × chi nhánh. */
  const apMau = (r: MauApplied) => {
    setDatMau(false);
    const keep = tabs.filter((x) => x.orderId || (!x.tplTab && linesToSave(x).length > 0));
    setTabs([...keep, ...r.tabs]); setCur(keep.length); setErrs({});
    setMau({ name: r.tplName, uuid: uuid(), codes: r.codes }); setLuoi(r.tabs.length > 1);
    toast(`Đã mở ${r.tabs.length} chi nhánh theo mẫu “${r.tplName}”${r.dropped ? ` · bỏ ${r.dropped} hàng đã ngừng bán` : ""}`, "ok");
  };
  const tabName = (x: Tab, i: number) => (x.bulkTab || x.tplTab ? x.branch ?? `Chi nhánh ${i + 1}` : `Đơn ${i + 1}${x.branch ? " · " + x.branch : ""}`);
  const bodyOf = (x: Tab) => ({
    customerId: Number(x.customerId), addressId: Number(x.addressId), deliveryDate: x.date, ...(x.quoteId ? { quoteId: x.quoteId } : {}), deliveryWindow: x.window || undefined, note: x.note || undefined,
    lines: linesToSave(x).map((l) => ({ productId: l.product.id, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp === -1 ? null : l.vatRateBp, ...(l.unitPrice > 0 || l.source === "suggested" ? { unitPrice: gridPrice(l) } : {}), ...(l.disc ? { discountBp: l.disc } : {}), ...(l.note ? { note: l.note } : {}) })),
    ...(x.discount > 0 ? { orderDiscount: x.discount } : {}), ...(x.discountReason ? { discountReason: x.discountReason } : {}),
  });
  const closeTab = (key: string) => { setTabs((a) => { const n = a.filter((x) => x.key !== key); return n.length ? n : [newTab()]; }); setCur(0); setErrs((e) => { const { [key]: _, ...r } = e; return r; }); };
  const setErr = (key: string, msg: string) => setErrs((e) => ({ ...e, [key]: msg }));

  /** Lưu MỘT tab (đơn lẻ): nháp / giữ hàng / sửa đơn. Xong thì đóng tab; hết tab thì sang chi tiết đơn. */
  const luu = async (draft: boolean, idx = cur) => {
    const x = tabs[idx];
    const e = hopLeTab(x); setErr(x.key, e);
    if (e) { setCur(idx); return false; }
    setBusy(true);
    try {
      let o: any;
      const alias = bulk && x.bulkTab ? { ...(bulk.aliasesToRemember.length ? { aliasesToRemember: bulk.aliasesToRemember } : {}), ...(bulk.unmatchedNames.length ? { unmatchedNames: bulk.unmatchedNames } : {}) } : {};
      if (x.orderId) {
        o = await put(`/b2b/orders/${x.orderId}`, bodyOf(x), { silent: true });
        if (!draft && x.status === "draft") o = await post(`/b2b/orders/${x.orderId}/confirm`, {}, { silent: true });
      } else o = await post("/b2b/orders", { ...bodyOf(x), ...alias, clientUuid: x.uuid, ...(draft ? { draft: true } : {}) }, { silent: true });
      toast(draft ? `Đã lưu nháp ${o.code}` : `Đã lưu đơn ${o.code}`, "ok");
      if (tabs.length > 1) closeTab(x.key); else { setHandoff(null); navigate(`/b2b-orders/${o.id}`); }
      return true;
    } catch (ex) {
      if (ex instanceof ApiError && ex.code === "credit_blocked") { setBlock(ex.details ?? {}); if (tabs.length > 1) closeTab(x.key); }
      else { const m = (ex as Error).message || "Không lưu được đơn"; setErr(x.key, m); toast(m, "error"); }
      return false;
    } finally { setBusy(false); }
  };

  /** Đặt theo mẫu: chi nhánh không nhập số lượng nào thì bỏ qua khi lưu tất cả (không tạo đơn rỗng). */
  const { send: guiDi, empty: boQua } = splitEmpty(tabs);
  /** Mọi tab còn nguyên là đơn MỚI từ bảng đã nhập / đặt theo mẫu, cùng khách + cùng ngày giao + khác chi nhánh → lưu thành MỘT lô nguyên tử. */
  const batchable = (!!bulk || !!mau) && guiDi.length > 0 && guiDi.every((x) => (x.bulkTab || x.tplTab) && !x.orderId && x.customerId === guiDi[0].customerId && x.date === guiDi[0].date)
    && new Set(guiDi.map((x) => x.addressId)).size === guiDi.length;
  const ixOf = (x: Tab) => tabs.indexOf(x);
  const chuaDatGi = () => { toast("Chưa nhập số lượng cho chi nhánh nào", "error"); setCur(0); };

  const luuLo = async (allowDuplicate = false) => {
    const tabs = guiDi;
    if (!tabs.length) return chuaDatGi();
    for (let i = 0; i < tabs.length; i++) {
      const e = hopLeTab(tabs[i]);
      if (e) { setCur(ixOf(tabs[i])); setErr(tabs[i].key, e); toast(`${tabName(tabs[i], ixOf(tabs[i]))}: ${e}`, "error"); return; }
    }
    // lô từ mẫu: nguồn "sheet" (bảng hàng × chi nhánh), không có ghép cột / tên riêng cần nhớ
    const b: Bulk = bulk ?? { source: "sheet", clientUuid: mau!.uuid, title: `Mẫu ${mau!.name}`, columnsToRemember: [], aliasesToRemember: [], unmatchedNames: [] };
    const bo = skipNote(boQua.length);
    setBusy(true);
    try {
      const r: any = await post("/b2b/orders/batch", {
        customerId: Number(tabs[0].customerId), deliveryDate: tabs[0].date, source: b.source, clientUuid: b.clientUuid, allowDuplicate,
        orders: tabs.map((x) => ({
          addressId: Number(x.addressId),
          // giá do máy chủ tính từ bảng giá; chỉ gửi giá với hàng chưa có giá bán sỉ (giá gợi ý từ giá nhập)
          // giá gợi ý từ giá nhập, hoặc giá sửa tay (máy chủ chỉ giữ giá sửa tay của người có sales.price_edit)
          lines: linesToSave(x).map((l) => ({ productId: l.product.id, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp === -1 ? null : l.vatRateBp, ...(l.unitPrice > 0 || l.source === "suggested" ? { unitPrice: gridPrice(l) } : {}), ...(l.disc ? { discountBp: l.disc } : {}), ...(l.note ? { note: l.note } : {}) })),
          ...(x.window ? { deliveryWindow: x.window } : {}), ...(x.note ? { note: x.note } : {}),
          ...(x.discount > 0 ? { orderDiscount: x.discount } : {}), ...(x.discountReason ? { discountReason: x.discountReason } : {}),
        })),
        columnsToRemember: b.columnsToRemember,
        ...(b.aliasesToRemember.length ? { aliasesToRemember: b.aliasesToRemember } : {}), ...(b.unmatchedNames.length ? { unmatchedNames: b.unmatchedNames } : {}),
      }, { silent: true });
      setDupBatch(null); setHandoff(null);
      if (r.creditBlocked) { setBlock({ approvalId: r.approvalId, batchId: r.batchId }); toast("Lô vượt hạn mức — đã gửi chủ cửa hàng duyệt", "info"); }
      else {
        const ids: number[] = (r.orders ?? []).map((o: any) => Number(o.id)).filter(Boolean);
        toast(`Đã lưu ${r.orders.length} đơn · lô ${r.batchId}${bo ? ` · ${bo}` : ""}`, "ok", ids.length ? { label: `In phiếu giao cho ${ids.length} chi nhánh`, onClick: () => { void openPdf("/b2b/print/delivery-notes", { orderIds: ids, withPrice: false }, "phieu-giao.pdf"); } } : undefined);
        navigate(`/b2b-orders/bulk?tab=batches&open=${r.batchId}&customerId=${tabs[0].customerId}`); }
    } catch (ex) {
      if (ex instanceof ApiError && ex.code === "duplicate_batch") setDupBatch(ex.details?.batches ?? []);
      else {
        // một đơn lỗi → KHÔNG tạo đơn nào; nhảy tới đúng tab lỗi và nói rõ
        const aid = (ex instanceof ApiError ? (ex.details as any)?.addressId : null) as number | null;
        const at = aid != null ? tabs.findIndex((x) => Number(x.addressId) === aid) : -1;
        const m = (ex as Error).message || "Không lưu được lô đơn";
        if (at >= 0) { setCur(ixOf(tabs[at])); setErr(tabs[at].key, m); toast(`Chưa lưu đơn nào — ${tabName(tabs[at], ixOf(tabs[at]))}: ${m}`, "error"); }
        else toast(`Chưa lưu đơn nào: ${m}`, "error");
      }
    } finally { setBusy(false); }
  };

  /** Các tab không thuộc một lô (khác khách / ngày giao, đơn đang sửa…): lưu độc lập từng tab, báo kết quả từng tab, tab lỗi giữ lại. */
  const luuTungTab = async () => {
    const tabs = guiDi;
    if (!tabs.length) return chuaDatGi();
    for (let i = 0; i < tabs.length; i++) {
      const e = hopLeTab(tabs[i]);
      if (e) { setCur(ixOf(tabs[i])); setErr(tabs[i].key, e); toast(`${tabName(tabs[i], ixOf(tabs[i]))}: ${e}`, "error"); return; }
    }
    const bo = skipNote(boQua.length);
    setBusy(true);
    const done: string[] = [], fail: string[] = [];
    let blocked: any = null;
    for (let i = 0; i < tabs.length; i++) {
      const x = tabs[i];
      try {
        if (x.orderId) { await put(`/b2b/orders/${x.orderId}`, bodyOf(x), { silent: true }); if (x.status === "draft") await post(`/b2b/orders/${x.orderId}/confirm`, {}, { silent: true }); }
        else await post("/b2b/orders", { ...bodyOf(x), clientUuid: x.uuid }, { silent: true });
        done.push(x.key);
      } catch (ex) {
        if (ex instanceof ApiError && ex.code === "credit_blocked") { done.push(x.key); blocked = ex.details ?? {}; }
        else { const m = (ex as Error).message || "Không lưu được"; setErr(x.key, m); fail.push(`${tabName(x, i)}: ${m}`); }
      }
    }
    setBusy(false);
    setTabs((a) => { const n = a.filter((x) => !done.includes(x.key) && !boQua.some((e) => e.key === x.key)); return n.length ? n : [newTab()]; }); setCur(0);
    if (blocked) setBlock(blocked);
    if (!fail.length && !blocked) { toast(`Đã lưu ${done.length} đơn${bo ? ` · ${bo}` : ""}`, "ok"); setHandoff(null); navigate("/b2b-orders"); }
    else if (fail.length) toast(`Đã lưu ${done.length}/${tabs.length} đơn. Chưa lưu được: ${fail.join("; ")}`, "error");
  };

  const luuTatCa = () => (batchable ? luuLo(false) : luuTungTab());
  /** Nút chính / F9: một tab bình thường → lưu tab; tab duy nhất từ bảng đã nhập → vẫn đi qua lô để ghi nhớ ghép cột + "Lô đã nhập". */
  const luuChinh = () => (batchable && tabs.length === 1 ? luuLo(false) : luu(false));
  const luuRef = useRef(luuChinh); luuRef.current = luuChinh;

  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "F9") { e.preventDefault(); void luuRef.current(); } if (e.key === "F2") { e.preventDefault(); document.querySelector<HTMLInputElement>("input[aria-label='Tìm hàng']")?.focus(); } };
    window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f);
  }, []);

  const themTab = () => { setTabs((a) => [...a, newTab({ date: t.date, customerId: t.customerId })]); setCur(tabs.length); };
  const reviewN = (x: Tab) => x.lines.filter((l) => l.review).length;
  const tabBar = (
    <div className="ds-tabs" role="tablist" aria-label="Các đơn đang soạn">
      {tabs.map((x, i) => (
        <span key={x.key} className="ds-tabwrap">
          <button type="button" role="tab" aria-selected={i === cur} className="ds-tab" onClick={() => { setCur(i); setLuoi(false); }} title={errs[x.key] || undefined}>
            {tabName(x, i)}
            {x.bulkTab || x.tplTab || modeOf(x) === "bang" ? <span className="n">{linesToSave(x).length} hàng</span> : null}
            {reviewN(x) ? <span className="rev">{reviewN(x)} cần xem</span> : null}
            {errs[x.key] ? <span className="rev err">lỗi</span> : null}
          </button>
        </span>
      ))}
      {!t.orderId && <button type="button" className="ds-plus" aria-label="Thêm đơn" title="Thêm đơn" onClick={themTab}>+</button>}
    </div>
  );

  const foundRows = tim.trim() ? found.data ?? [] : [];
  /** Chọn hàng từ ô tìm: thêm dòng rồi đưa con trỏ vào ô số lượng của dòng đó (gõ số → Enter quay lại ô tìm). */
  const chonTim = (p: ProductLite) => { void addProduct(p); setTim(""); };
  const nav = useListNav(foundRows, tim, chonTim, () => setTim(""));
  const foundList = (
    <ul className="ds-found" role="listbox" aria-label="Kết quả tìm hàng">
      {foundRows.map((p, i) => (
        <li key={p.id} role="option" aria-selected={i === nav.hi}>
          <button type="button" tabIndex={-1} className={i === nav.hi ? "on" : undefined} onMouseDown={(ev) => ev.preventDefault()} onMouseEnter={() => nav.setHi(i)} onClick={() => chonTim(p)}>
            <span>{p.name}</span>{p.sku ? <span className="muted"> · {p.sku}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
  const tools = nho ? null : (
    <div className="ds-tools">
      <label className="ds-search"><Search size={16} aria-hidden="true" />
        <input aria-label="Tìm hàng" placeholder="Gõ mã hoặc tên hàng (F2)" value={tim} onChange={(e) => setTim(e.target.value)}
          onKeyDown={nav.onKeyDown} />
        {foundRows.length > 0 && foundList}
      </label>
      <button type="button" className="ds-bbtn" onClick={() => setPicker(true)}><ListPlus size={15} aria-hidden="true" />Chọn nhiều</button>
      <button type="button" className="ds-bbtn" onClick={() => navigate(`/b2b-orders/bulk?customerId=${t.customerId}&date=${t.date}`)}><ImageUp size={15} aria-hidden="true" /><span className="full">Nhập từ ảnh · Zalo · Excel</span><span className="short">Ảnh · Zalo · Excel</span></button>
      <button type="button" className="ds-bbtn" onClick={() => setDatMau(true)}><ClipboardList size={15} aria-hidden="true" /><span className="full">Đặt theo mẫu · nhiều chi nhánh</span><span className="short">Theo mẫu</span></button>
      <button type="button" className="ds-bbtn opt" onClick={() => setNguon(true)}><FileText size={15} aria-hidden="true" /><span className="full">Từ báo giá · đơn cũ · đơn lặp</span><span className="short">Báo giá · đơn cũ · lặp</span></button>
    </div>
  );

  /** Nút ≡ trên thanh xanh mở ngăn kéo điều hướng của khung ứng dụng (thanh đầu chung bị ẩn trên màn này ở điện thoại). */
  const moDieuHuong = () => document.querySelector<HTMLButtonElement>('.astryx-app-shell-header button[aria-label="Mở điều hướng"]')?.click();
  const mobileHead = nho ? (
    <>
      <div className="ds-mhead">
        <button type="button" className="ds-ham" aria-label="Mở điều hướng" onClick={moDieuHuong}><Menu size={22} aria-hidden="true" /></button>
        <b>{t.orderId ? "Sửa đơn sỉ" : "Đơn sỉ mới"}</b>
        <button type="button" className="ds-ghostwhite" onClick={() => setMenu(true)}>Nhập nhanh</button>
      </div>
      {embedded?.modeSwitch}
      <button type="button" className="ds-mcust" aria-expanded={moRong || !t.customerId} aria-label={`Khách và giao hàng: ${cust?.name ?? "chưa chọn khách"}. Bấm để ${moRong ? "thu gọn" : "sửa"}`} onClick={() => setMoRong(!moRong)}>
        <b>{cust?.name ?? "Chọn khách sỉ"}{t.branch ? ` · ${t.branch}` : ""}</b>
        <span>Giao {fmtDay(t.date).slice(0, 5)}{t.window ? ` · ${t.window}` : ""}{pls.data ? ` · ${pls.data}` : ""}</span>
      </button>
      <div className="ds-mrow">
        <label className="ds-search"><Search size={18} aria-hidden="true" />
          <input aria-label="Tìm hàng" placeholder="Tìm hàng để thêm" value={tim} onChange={(e) => setTim(e.target.value)} onKeyDown={nav.onKeyDown} enterKeyHint="search" />
          {foundRows.length > 0 && foundList}
        </label>
        <button type="button" className="ds-bbtn" onClick={() => setPicker(true)}>Chọn nhiều</button>
      </div>
    </>
  ) : null;

  const deliv = <DeliveryCard t={t} cust={cust} onPickCustomer={setPicked} addrs={addrs} wins={wins.data ?? []} priceList={pls.data ?? null} busyEdit={!!t.orderId}
    onSet={(x) => set(x.addressId !== undefined && x.addressId !== "" ? { ...x, branch: addrLabel(x.addressId) } : x)} />;
  const credit = <CreditCard cp={cp} soDon={soDon} canCollect={can("debt.write")} customerId={t.customerId} />;
  const kg = totalKg(t.lines);
  const errNow = errs[t.key];
  const multi = tabs.length > 1;
  const allTotal = totals.reduce((s, x) => s + x, 0);
  const allLabel = batchable ? `Lưu tất cả (${guiDi.length} chi nhánh)` : `Lưu tất cả (${guiDi.length} đơn)`;
  const totalsCard = (
    <TotalsCard goods={so.goods} vat={so.vat} total={so.total} discount={so.discount} allTotal={allTotal} n={tabs.length} allLabel={allLabel} busy={busy}
      edit={!!t.orderId} isDraftOrder={t.status === "draft"} draftOk={!t.orderId || t.status === "draft"} multi={multi} nho={nho}
      onDraft={() => luu(true)} onSave={() => (multi ? luu(false) : luuChinh())} onSaveAll={luuTatCa} onCancel={() => { setHandoff(null); if (embedded) embedded.onCancel(); else navigate("/b2b-orders"); }} />
  );

  const mauTabs = mau ? tabs.filter((x) => x.tplTab) : [];
  const xemLuoi = luoi && mauTabs.length > 1;
  const left = (
    <section className="ds-left" aria-label="Các dòng hàng của đơn">
      {mau && mauTabs.length ? <MauBar name={mau.name} n={mauTabs.length} blank={boQua.length} luoi={xemLuoi} onLuoi={setLuoi} /> : null}
      {bulk ? (
        <div className="ds-banner">
          <ImageUp size={18} aria-hidden="true" />
          <span><b>{bulk.title}</b> · đã tách thành <b>{tabs.length} đơn theo chi nhánh</b> ({tabs.map((x) => x.branch).filter(Boolean).join(", ")}). Kiểm từng tab rồi lưu.</span>
          {bulk.imageSrc ? <Button label="Xem ảnh gốc" size="sm" onClick={() => setAnh(true)} /> : null}
        </div>
      ) : null}
      {errNow ? <div className="ds-err" role="alert">{errNow}</div> : null}
      {!xemLuoi && (dup.data ?? []).length > 0 && (
        <div className="ds-warnbar" role="status">
          <span>Chi nhánh này đã có đơn giao {fmtDay(t.date)}: {dup.data!.map((d: any) => `${d.code} (${d.lines} dòng, ${d.minutesAgo} phút trước)`).join("; ")}</span>
          <Button label="Mở đơn đó" size="sm" onClick={() => navigate(`/b2b-orders/${dup.data![0].id}${dup.data![0].editable ? "/sua" : ""}`)} />
        </div>
      )}
      {xemLuoi ? <BranchMatrix tabs={mauTabs} codes={mau!.codes} nho={nho} onQty={(k, row, q) => setTabs((a) => setCellQty(a, k, row, q))} onOpen={(k) => { setCur(tabs.findIndex((x) => x.key === k)); setLuoi(false); }} /> : <>
      {t.customerId ? (
        <div className="ds-modebar">
          <SegmentedControl label="Cách nhập hàng" value={modeOf(t)} onChange={(v) => doiCach(v as Mode)} size="sm">
            <SegmentedControlItem value="bang" label="Nhập theo bảng" /><SegmentedControlItem value="tim" label="Tìm từng món" />
          </SegmentedControl>
          <span className="ds-modehint">{bang ? "Gõ số lượng, Enter xuống dòng. Dòng để trống tự bỏ khi lưu. Chiết khấu, thuế, ghi chú từng dòng: chuyển sang “Tìm từng món”." : t.tplTab ? "Dòng của mẫu: để trống số lượng thì tự bỏ khi lưu." : "Tìm hàng ở ô phía trên (F2) hoặc “Chọn nhiều”, số lượng nhập trên từng dòng."}</span>
          {can("b2b.write") && t.lines.some((l) => l.qty > 0 || !l.fromSheet) ? <Button label="Lưu thành mẫu" size="sm" variant="ghost" onClick={() => setLuuMau(true)} /> : null}
        </div>
      ) : null}
      {bang
        ? <SheetGrid lines={t.lines} meta={sheetMeta} nho={nho} loading={sheet.loading} filter={loc} onFilter={setLoc} onlyEntered={chiDaNhap} onOnlyEntered={setChiDaNhap} group={nhom} onGroup={setNhom} reveal={focusKey.current} onQty={onQty} onUnit={onUnit} canEditPrice={canEditPrice} canCost={canCost} onPrice={onPrice} />
        : <LinesGrid lines={t.lines} last={lastMap} nho={nho} onSet={dat} onRemove={bo} canEditPrice={canEditPrice} canCost={canCost} />}
      </>}
      <span className="ds-spacer" />
      {xemLuoi ? null : <div className="ds-foot">
        <MoneyBox label="Chiết khấu cả đơn (₫)" hasClear value={t.discount || undefined} min={0} onChange={(v: number | null) => set({ discount: Math.round(v || 0) })} width={170} />
        {(t.discount > 0 || t.lines.some((l) => l.disc > 0)) && <TextInput label="Lý do chiết khấu" value={t.discountReason} onChange={(v) => set({ discountReason: v })} placeholder="Bắt buộc khi có chiết khấu" width={230} />}
        <span className="grow"><TextInput label="Ghi chú đơn" value={t.note} onChange={(v) => set({ note: v })} placeholder="Ghi chú đơn / ghi chú in phiếu giao" width="100%" /></span>
        <span className="sum">{linesToSave(t).length} dòng{kg ? ` · ${n3(kg)} kg` : ""}</span>
      </div>}
    </section>
  );

  const mfoot = nho ? (
    <section className="ds-mfoot" aria-label="Tổng và lưu đơn">
      <div className="row1">
        <span>{cp ? `Nợ ${tr((cp.balance ?? 0) + (cp.openOrders ?? 0))} + ${soDon > 1 ? `${soDon} đơn` : "đơn này"}${cp.creditLimit ? ` / hạn mức ${tr(cp.creditLimit)}` : ""}` : "Chọn khách để xem công nợ"}</span>
        {cp ? <span className={vuot ? "bad" : "ok"}>{vuot ? (cp.overBy > 0 ? "Vượt hạn mức" : "Có nợ quá hạn") : "Trong hạn mức"}</span> : null}
      </div>
      <div className="row2"><b>Tổng cộng (gồm VAT)</b><b className="ds-total">{n3(so.total)}</b></div>
      <div className="ds-actions">
        {multi ? (
          <><Button label="Lưu tab này" size="lg" onClick={() => luu(false)} isDisabled={busy} width="100%" /><span className="ds-save"><Button label={`Lưu tất cả (${guiDi.length})`} aria-label={allLabel} size="lg" variant="primary" onClick={luuTatCa} isDisabled={busy} width="100%" /></span></>
        ) : (
          <>{(!t.orderId || t.status === "draft") && <Button label="Lưu nháp" size="lg" onClick={() => luu(true)} isDisabled={busy} width="100%" />}<span className="ds-save"><Button label={t.orderId && t.status !== "draft" ? "Lưu thay đổi" : "Lưu và giữ hàng"} size="lg" variant="primary" onClick={luuChinh} isDisabled={busy} width="100%" /></span></>
        )}
      </div>
    </section>
  ) : null;

  return (
    <div className="ds-root">
      <div className="ds-inner">
        <header className="ds-bar">
          {nho ? mobileHead : tools}
          {!nho || tabs.length > 1 ? tabBar : null}
        </header>
        <div className="ds-body">
          {nho ? (
            <>
              {moRong || !t.customerId ? deliv : null}
              {left}
              {vuot ? credit : null}
              <FrequentCard freq={freq.data ?? []} recent={recent.data ?? []} hasCustomer={!!t.customerId} onAdd={(f) => addProduct({ id: f.productId, name: f.name, baseUnit: f.baseUnit }, 1)} />
            </>
          ) : (
            <>
              {left}
              <aside className="ds-right" aria-label="Thông tin kèm theo">
                {deliv}
                {credit}
                <FrequentCard freq={freq.data ?? []} recent={recent.data ?? []} hasCustomer={!!t.customerId} onAdd={(f) => addProduct({ id: f.productId, name: f.name, baseUnit: f.baseUnit }, 1)} />
                {totalsCard}
              </aside>
            </>
          )}
        </div>
        {mfoot}
      </div>

      <PickMany open={picker} onClose={() => setPicker(false)} have={new Set(t.lines.map((l) => l.product.id))} onAdd={addMany} />
      {nguon && <Nguon customerId={t.customerId} onClose={() => setNguon(false)} onApply={(ls, ex) => set({ lines: ganDong(t.lines, ls.map((l) => ({ ...l, disc: 0, note: "" }))), mode: modeOf(t), modePicked: true, ...(ex.quoteId ? { quoteId: ex.quoteId } : {}), ...(ex.note && !t.note ? { note: ex.note } : {}) })} />}
      <Blocked info={block} onClose={() => setBlock(null)} customerId={t.customerId} cp={cp} />
      {menu && (
        <BottomSheet isOpen onOpenChange={(o) => !o && setMenu(false)} label="Nhập nhanh" padding={4}>
          <VStack gap={2}>
            <Button label="Nhập từ ảnh · Zalo · Excel" icon={<ImageUp size={16} />} onClick={() => { setMenu(false); navigate(`/b2b-orders/bulk?customerId=${t.customerId}&date=${t.date}`); }} />
            <Button label="Từ báo giá · đơn cũ · đơn lặp" icon={<FileText size={16} />} onClick={() => { setMenu(false); setNguon(true); }} />
            {!t.orderId ? <Button label="Đặt theo mẫu · nhiều chi nhánh" icon={<ClipboardList size={16} />} onClick={() => { setMenu(false); setDatMau(true); }} /> : null}
            {!t.orderId ? <Button label="Thêm đơn cho chi nhánh khác" icon={<Plus size={16} />} onClick={() => { setMenu(false); themTab(); }} /> : null}
          </VStack>
        </BottomSheet>
      )}
      {datMau && <DatTheoMau customerId={t.customerId} date={t.date} onClose={() => setDatMau(false)} onApply={apMau} />}
      {luuMau && <SaveAsTemplate customerId={t.customerId} lines={t.lines} onClose={() => setLuuMau(false)} />}
      {anh && bulk?.imageSrc && (
        <FormDialog title="Ảnh bảng gốc" subtitle={bulk.title} onClose={() => setAnh(false)} width={920} tall footer={<HStack justify="end"><Button label="Đóng" onClick={() => setAnh(false)} /></HStack>}>
          <img src={bulk.imageSrc} alt="Ảnh bảng khách gửi" style={{ maxWidth: "100%", height: "auto" }} />
        </FormDialog>
      )}
      {dupBatch && (
        <FormDialog title="Đã có lô đơn cho ngày này" onClose={() => setDupBatch(null)} width={520}
          footer={<HStack gap={2} justify="end"><Button label="Đóng" variant="ghost" onClick={() => setDupBatch(null)} /><Button label="Vẫn lưu lô mới" variant="primary" isLoading={busy} onClick={() => luuLo(true)} /></HStack>}>
          <VStack gap={3}>
            <Text>Khách này đã có lô đơn giao ngày {fmtDay(tabs[0]?.date)}. Có thể bạn đang nhập lại cùng một bảng.</Text>
            {dupBatch.map((b: any) => (
              <HStack key={b.id} justify="between" align="center" gap={2}><Text><Text weight="semibold">{b.id}</Text> <Text type="supporting" size="sm">{b.orderCount} đơn · {n3(b.total)}</Text></Text>
                <Button size="sm" variant="ghost" label="Xem lô" onClick={() => navigate(`/b2b-orders/bulk?tab=batches&open=${b.id}`)} /></HStack>
            ))}
          </VStack>
        </FormDialog>
      )}
    </div>
  );
}

function PickMany({ open, onClose, onAdd, have }: { open: boolean; onClose: () => void; onAdd: (p: ProductLite[]) => unknown; have: Set<number> }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [sel, setSel] = useState<string[]>([]);
  const [hoi, setHoi] = useState(false); // đang hỏi "Thêm N hàng đã chọn?"
  const known = useRef(new Map<string, ProductLite>()); // nhớ hàng đã thấy để chọn xuyên qua nhiều lần tìm
  const r = useAsync(() => (open ? get("/products", { sort: "relevance", q: dq, limit: 40, active: 1 }, { silent: true }).then((x) => items<ProductLite>(x)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dq, open]);
  useEffect(() => { if (open) { setSel([]); setQ(""); setHoi(false); known.current.clear(); } }, [open]);
  (r.data ?? []).forEach((p) => known.current.set(String(p.id), p));
  const shown = new Map((r.data ?? []).map((p) => [String(p.id), p] as const));
  for (const k of sel) if (!shown.has(k) && known.current.has(k)) shown.set(k, known.current.get(k)!);
  if (!open) return null;
  // Astryx trả khoá dạng chuỗi: luôn so/ tra bằng String()
  const chon = () => sel.map((k) => known.current.get(String(k))).filter((p): p is ProductLite => !!p);
  const them = () => { const ps = chon(); onClose(); void onAdd(ps); };
  const dong = () => { if (sel.length) setHoi(true); else onClose(); };
  const chan = hoi ? (
    <VStack gap={2}>
      <Text weight="semibold">Thêm {sel.length} hàng đã chọn vào đơn?</Text>
      <HStack gap={2} justify="end" wrap="wrap">
        <Button label="Quay lại chọn" variant="ghost" onClick={() => setHoi(false)} />
        <Button label="Bỏ, không thêm" onClick={onClose} />
        <Button label={`Thêm ${sel.length} hàng`} variant="primary" onClick={them} />
      </HStack>
    </VStack>
  ) : (
    <HStack gap={2} justify="between" align="center" wrap="wrap">
      <Text type="supporting" size="sm">Đã chọn {sel.length} hàng</Text>
      <HStack gap={2}>
        <Button label="Huỷ" variant="ghost" onClick={dong} />
        <Button label={sel.length ? `Thêm ${sel.length} hàng vào đơn` : "Thêm hàng vào đơn"} variant="primary" isDisabled={!sel.length} onClick={them} />
      </HStack>
    </HStack>
  );
  return (
    <FormDialog title="Chọn hàng cho đơn" subtitle="Tick nhiều hàng rồi bấm Thêm. Số lượng nhập ngay trên đơn." onClose={dong} footer={chan} tall width={560}>
      <VStack gap={3}>
        <TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={q} onChange={setQ} placeholder="Tên hoặc mã hàng…" width="100%" />
        <CheckboxList label="Hàng" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.map(String))}>
          {[...shown.values()].map((p) => <CheckboxListItem key={p.id} value={String(p.id)} label={`${p.name}${p.sku ? " · " + p.sku : ""}${have.has(Number(p.id)) ? " (đã có trong đơn)" : ""}`} />)}
        </CheckboxList>
      </VStack>
    </FormDialog>
  );
}

function Blocked({ info, onClose, customerId, cp }: { info: any; onClose: () => void; customerId: string; cp: any }) {
  const nho = useNarrow();
  if (!info) return null;
  const lo = !!info.batchId;
  const noi = (
    <VStack gap={3} data-testid="credit-blocked">
      <Heading level={4}>{lo ? "Lô đã lưu nhưng chưa giữ hàng" : "Đơn đã lưu nhưng chưa giữ hàng"}</Heading>
      <Banner status="error" title="Vượt hạn mức hoặc có nợ quá hạn" description={`${lo ? "Cả lô" : "Đơn"} đã gửi chủ duyệt${info.approvalId ? ` (yêu cầu #${info.approvalId})` : ""}. Sau khi chủ duyệt, mở ${lo ? "lô" : "đơn"} và bấm “Giữ hàng${lo ? " cả lô" : " lại"}”.`} />
      {cp?.branches?.length ? <Text type="supporting" size="xsm">Dư nợ theo chi nhánh: {cp.branches.map((b: any) => `${b.code ?? b.label} ${n3(b.outstanding)}`).join(" · ")}</Text> : null}
      <HStack gap={2} wrap="wrap">
        <Button label="Thu bớt nợ bằng QR" variant="primary" onClick={() => navigate(`/debts?customer=${customerId}&qr=1`)} />
        {info.orderId ? <Button label="Mở đơn" onClick={() => navigate(`/b2b-orders/${info.orderId}`)} /> : null}
        {lo ? <Button label="Mở lô" onClick={() => navigate(`/b2b-orders/bulk?tab=batches&open=${info.batchId}`)} /> : null}
        <Button label="Đóng" variant="ghost" onClick={onClose} />
      </HStack>
    </VStack>
  );
  return nho ? <BottomSheet isOpen onOpenChange={(o) => !o && onClose()} label="Vượt hạn mức" height="tall" padding={4}>{noi}</BottomSheet> : <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560}>{noi}</Dialog>;
}

/** Thêm dòng từ nguồn (báo giá / đơn lặp): dòng bảng cùng hàng chưa nhập số lượng thì thay tại chỗ, còn lại nối cuối. */
function ganDong(cur: FLine[], add: FLine[]): FLine[] {
  const out = [...cur];
  for (const l of add) {
    const i = out.findIndex((x) => x.fromSheet && !(x.qty > 0) && x.product.id === l.product.id);
    if (i >= 0) out[i] = l; else out.push(l);
  }
  return out;
}
