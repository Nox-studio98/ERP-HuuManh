// /khach-hang: MỘT danh sách cho mọi khách (PR 4a: bỏ phân biệt lẻ/sỉ) — bộ lọc trái (mỗi nhóm một thẻ), bảng chọn nhiều dòng,
// chi tiết mở rộng ngay trong dòng (PC) hoặc ngăn kéo (điện thoại).
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Token } from "@astryxdesign/core/Token";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, useTableSortable, useTableRowExpansion, TableSelectionToolbar } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Heading } from "@astryxdesign/core/Heading";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Card } from "@astryxdesign/core/Card";
import * as stylex from "@stylexjs/stylex";
import { Plus, Upload, Download, Columns3, SlidersHorizontal, Search, Users, FolderTree, Ban, UserCog, Merge, Layers } from "lucide-react";
import { post } from "../../api";
import { toast } from "../../components/toast";
import { navigate, setQuery, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { fmtDay, NUM_LOCALE } from "../../format";
import { Modal, StatusBadge, ErrorBanner, LoadingRows, useCompact, useLoad, vnd } from "./kit";
import { EMPTY_FILTERS, getAreas, getGroups, getUsers, listCustomers, type Cust, type Filters } from "./data";
import { CustomerDetail } from "./CustomerDetail";
import { ChiTietTrongDong } from "./ChiTietTrongDong";
import { ThemKhachDialog, CotDialog, XuatDialog, NhapDialog, LyDoDialog, ALL_COLS, loadCols } from "./dialogs";

const PAGE = 50;
const kh = stylex.create({ grow: { flexGrow: 1, flexBasis: 280, minWidth: 220 }, main: { flexGrow: 1, flexBasis: 0, minWidth: 0 }, name: { minWidth: 0, maxWidth: "100%", flexShrink: 1, overflow: "hidden" }, tag: { flexShrink: 0 }, nameBtn: { whiteSpace: "normal", height: "auto", textAlign: "start", justifyContent: "flex-start" } });
const SORT_KEY: Record<string, string> = { name: "name", code: "code", sales: "spend_desc", debt: "debt_desc", last: "last_desc" };
const SORT_COL: Record<string, string> = { name: "name", code: "code", spend_desc: "sales", debt_desc: "debt", last_desc: "last" };

/** Công nợ dạng ô đánh dấu như concept; API chỉ nhận một điều kiện nên chọn ô này thì bỏ ô kia. */
/** Đặc điểm hồ sơ thay cho "Loại khách": mỗi ô một điều kiện (bỏ chọn = không lọc). */
const TRAIT_OPTS: [keyof Pick<Filters, "hasTax" | "hasBranch">, string][] = [["hasTax", "Có mã số thuế"], ["hasBranch", "Có chi nhánh"]];
const DEBT_OPTS: [string, string][] = [["any", "Đang có nợ"], ["overdue", "Có hoá đơn quá hạn"], ["none", "Không nợ"]];
/** "MST · 2 chi nhánh" dưới tên khách (thay nhãn Lẻ/Sỉ). */
const traits = (k: Cust) => [k.taxType === "company" ? "Công ty · KKKNT" : k.taxType === "household" ? "Hộ KD" : "", k.taxCode ? "MST" : "", k.branchCount ? `${k.branchCount} chi nhánh` : ""].filter(Boolean).join(" · ");
export const DEBT_LABEL: Record<string, string> = Object.fromEntries(DEBT_OPTS);

function Filters_({ f, setF, canDebt, groups, areas, owners, onHide, boxed }: { f: Filters; setF: (x: Filters) => void; canDebt: boolean; groups: { value: string; label: string }[]; areas: string[]; owners: { value: string; label: string }[]; onHide?: () => void; boxed?: boolean }) {
  const set = (p: Partial<Filters>) => setF({ ...f, ...p });
  // PC: mỗi nhóm lọc là một thẻ trắng riêng (concept); ngăn kéo điện thoại: xếp liền.
  const box = (k: string, child: ReactNode) => (boxed ? <Card key={k} variant="default" padding={3}>{child}</Card> : <Fragment key={k}>{child}</Fragment>);
  return (
    <VStack gap={boxed ? 3 : 4}>
      <HStack justify="between" vAlign="center">{onHide ? <Button label="Ẩn bộ lọc ‹" size="sm" variant="ghost" onClick={onHide} /> : <Heading level={3}>Bộ lọc</Heading>}<Button label="Xoá lọc" size="sm" variant="ghost" onClick={() => setF({ ...EMPTY_FILTERS, q: f.q })} /></HStack>
      {box("traits", (
        <CheckboxList label="Đặc điểm" value={TRAIT_OPTS.filter(([k]) => f[k] === "1").map(([k]) => k)} onChange={(vs) => set({ hasTax: vs.includes("hasTax") ? "1" : "", hasBranch: vs.includes("hasBranch") ? "1" : "" })}>
          {TRAIT_OPTS.map(([k, l]) => <CheckboxListItem key={k} value={k} label={l} />)}
        </CheckboxList>
      ))}
      {box("group", <Selector label="Nhóm khách" value={f.groupId} onChange={(v) => set({ groupId: v })} options={[{ value: "", label: "Tất cả nhóm" }, ...groups]} />)}
      {canDebt ? box("debt", (
        <CheckboxList label="Công nợ" value={f.debt ? [f.debt] : []} onChange={(vs) => set({ debt: vs.find((v) => v !== f.debt) ?? "" })}>
          {DEBT_OPTS.map(([v, l]) => <CheckboxListItem key={v} value={v} label={l} />)}
        </CheckboxList>
      )) : null}
      {box("more", (
        <VStack gap={4}>
          <Selector label="Tổng bán" value={f.spend} onChange={(v) => set({ spend: v })} options={[{ value: "", label: "Tất cả" }, { value: "2", label: "Từ 2 triệu" }, { value: "5", label: "Từ 5 triệu" }, { value: "20", label: "Từ 20 triệu" }, { value: "100", label: "Từ 100 triệu" }]} />
          <Selector label="Mua gần nhất" value={f.last} onChange={(v) => set({ last: v })} options={[{ value: "", label: "Mọi lúc" }, { value: "30", label: "Trong 30 ngày" }, { value: "90", label: "Quá 90 ngày chưa mua" }, { value: "never", label: "Chưa từng mua" }]} />
          <Selector label="Khu vực" value={f.area} onChange={(v) => set({ area: v })} hasSearch options={[{ value: "", label: "Tất cả khu vực" }, ...areas.map((v) => ({ value: v, label: v }))]} />
          <Selector label="Sinh nhật" value={f.birthdayMonth} onChange={(v) => set({ birthdayMonth: v })} options={[{ value: "", label: "Bất kỳ" }, ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }))]} />
          {owners.length ? <Selector label="Người phụ trách" value={f.owner} onChange={(v) => set({ owner: v })} options={[{ value: "", label: "Tất cả" }, ...owners]} /> : null}
        </VStack>
      ))}
      {box("status", (
        <RadioList label="Trạng thái" value={f.status} onChange={(v) => set({ status: v })}>
          <RadioListItem value="active" label="Đang hoạt động" />
          <RadioListItem value="inactive" label="Ngừng hoạt động" />
          <RadioListItem value="anonymized" label="Đã ẩn danh (NĐ 13)" />
          <RadioListItem value="merged" label="Đã gộp" />
          <RadioListItem value="all" label="Tất cả" />
        </RadioList>
      ))}
    </VStack>
  );
}

export default function KhachHang() {
  const compact = useCompact();
  const can = useCan();
  const canDebt = can("debt.view");
  const qs = new URLSearchParams(location.search);
  // ?type=retail|b2b (địa chỉ cũ) vẫn lọc được, hiện thành nhãn có thể bỏ; ?mst=1, ?cn=1 cho bộ lọc mới
  const bit = (k: string) => (qs.get(k) === "1" || qs.get(k) === "0" ? qs.get(k) : "") as "" | "1" | "0";
  const [f, setF] = useState<Filters>({ ...EMPTY_FILTERS, type: (qs.get("type") === "retail" || qs.get("type") === "b2b" ? qs.get("type") : "") as Filters["type"], hasTax: bit("mst"), hasBranch: bit("cn"), q: qs.get("q") ?? "" });
  const [sort, setSort] = useState("spend_desc");
  const [page, setPage] = useState(1);
  const [qText, setQText] = useState(f.q);
  const [open, setOpen] = useState<number | null>(Number(qs.get("open")) || null);
  // Link sâu khi màn đang mở (?open=, ?q=, ?type=, ?mst=, ?cn=): cập nhật đúng phần đổi
  useSearchChange((p, changed) => {
    if (changed("open")) setOpen(Number(p.get("open")) || null);
    if (changed("q")) { setQText(p.get("q") ?? ""); setF((x) => ({ ...x, q: p.get("q") ?? "" })); setPage(1); }
    const b = (k: string) => (p.get(k) === "1" || p.get(k) === "0" ? p.get(k) : "") as "" | "1" | "0";
    if (changed("type") || changed("mst") || changed("cn")) {
      // màn tự ghi type/mst/cn lên URL khi đổi bộ lọc → chỉ cập nhật khi khác state hiện tại (link sâu, nút Back)
      const t = (p.get("type") === "retail" || p.get("type") === "b2b" ? p.get("type") : "") as Filters["type"];
      if (t !== f.type || b("mst") !== f.hasTax || b("cn") !== f.hasBranch) { setF((x) => ({ ...x, type: t, hasTax: b("mst"), hasBranch: b("cn") })); setPage(1); }
    }
  });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [showFilter, setShowFilter] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [dlg, setDlg] = useState<string | null>(null);
  const [cols, setCols] = useState<string[]>(loadCols());
  const groups = useLoad(async () => (await getGroups()).items, []);
  const areas = useLoad(async () => (await getAreas().catch(() => ({ items: [] }))).items, []);
  const users = useLoad(async () => { try { const r: any = await getUsers(); return (r.items ?? r ?? []).filter((u: any) => u.active !== false); } catch { return []; } }, []);
  useEffect(() => { const h = setTimeout(() => { if (qText !== f.q) { setF((x) => ({ ...x, q: qText })); setPage(1); } }, 300); return () => clearTimeout(h); }, [qText]); // eslint-disable-line
  const list = useLoad(() => listCustomers(f, sort, (page - 1) * PAGE, PAGE), [JSON.stringify(f), sort, page]);
  useEffect(() => { setQuery({ type: f.type || undefined, mst: f.hasTax || undefined, cn: f.hasBranch || undefined, open: open ? String(open) : undefined }); }, [f.type, f.hasTax, f.hasBranch, open]);
  const rows: Cust[] = list.data?.items ?? [];
  const sum = list.data?.summary;
  const owners = (users.data ?? []).map((u: any) => ({ value: String(u.id), label: u.fullName ?? u.username }));
  const groupOpts = (groups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }));
  const setFilters = (x: Filters) => { setF(x); setPage(1); setSel(new Set()); };

  const { selectionConfig, selectionState } = useTableSelectionState<Cust>({ data: rows, idKey: "id", selectedKeys: sel as Set<any>, setSelectedKeys: setSel as any });
  const selection = useTableSelection<Cust>({ ...selectionConfig, getRowLabel: (k: Cust) => k.name, hasRowHighlight: false });
  // PC: bấm tên hoặc mũi tên đầu dòng để mở chi tiết ngay dưới dòng (một dòng mở một lúc).
  const expansion = useTableRowExpansion<Cust>({
    expandedKeys: new Set(open !== null && !compact ? [String(open)] : []),
    onToggle: (key) => setOpen(open === Number(key) ? null : Number(key)),
    getRowKey: (k) => String(k.id),
    getRowLabel: (k) => k.name,
    panelVariant: "muted",
    renderExpanded: (k) => <ChiTietTrongDong key={k.id} id={k.id} />,
  });
  const sortable = useTableSortable<Cust>({ sort: [{ sortKey: SORT_COL[sort] ?? "sales", direction: sort === "name" || sort === "code" ? "ascending" : "descending" }], onSortChange: (s: any) => { const k = s?.[0]?.sortKey; if (k && SORT_KEY[k]) { setSort(SORT_KEY[k]); setPage(1); } }, allowUnsortedState: false });

  const colDefs: Record<string, TableColumn<Cust>> = {
    code: { key: "code", header: "Mã KH", width: pixel(92), sortable: true, renderCell: (k: Cust) => <Text weight="semibold" color="accent">{k.code}</Text> },
    name: { key: "name", header: "Tên khách", width: proportional(2, { minWidth: 200 }), sortable: true, renderCell: (k: Cust) => (
      // Nhãn "MST · N chi nhánh" nằm dưới tên, tên dài xuống dòng thay vì bị cắt ở 1440
      <VStack gap={0} hAlign="start" xstyle={kh.name}>
        <Button label={k.name} variant="ghost" size="sm" aria-expanded={open === k.id} onClick={() => setOpen(open === k.id ? null : k.id)} xstyle={[kh.name, kh.nameBtn]} />
        {traits(k) ? <Token size="sm" color="blue" label={traits(k)} xstyle={kh.tag} /> : null}
      </VStack>) },
    group: { key: "group", header: "Nhóm", width: pixel(112), renderCell: (k: Cust) => <Text>{k.groupName ?? "—"}</Text> },
    phone: { key: "phone", header: "Điện thoại", width: pixel(116), renderCell: (k: Cust) => <Text>{k.phone ?? "—"}</Text> },
    area: { key: "area", header: "Khu vực", width: pixel(110), renderCell: (k: Cust) => <Text>{k.area ?? "—"}</Text> },
    owner: { key: "owner", header: "Phụ trách", width: pixel(130), renderCell: (k: Cust) => <Text>{k.ownerName ?? "—"}</Text> },
    sales: { key: "sales", header: "Tổng bán", align: "end", width: pixel(112), sortable: true, renderCell: (k: Cust) => <Text hasTabularNumbers>{vnd(k.spend)}</Text> },
    debt: { key: "debt", header: "Nợ hiện tại", align: "end", width: pixel(140), sortable: true, renderCell: (k: Cust) => !k.debt ? <Text color="secondary">—</Text> : k.debt.overdueAmount > 0 ? <Badge label={vnd(k.debt.balance)} variant="error" /> : k.debt.balance > 0 ? <b className="num kh-debt">{vnd(k.debt.balance)}</b> : k.debt.balance < 0 ? <Badge label={`Dư có ${vnd(-k.debt.balance)}`} variant="success" /> : <Text hasTabularNumbers color="secondary">0 ₫</Text> },
    last: { key: "last", header: "Mua cuối", width: pixel(108), sortable: true, renderCell: (k: Cust) => <Text>{k.lastPurchaseAt ? fmtDay(k.lastPurchaseAt.slice(0, 10)) : "—"}</Text> },
    points: { key: "points", header: "Điểm", align: "end", width: pixel(64), renderCell: (k: Cust) => <Text hasTabularNumbers>{k.points || "—"}</Text> },
    status: { key: "status", header: "Trạng thái", width: pixel(140), renderCell: (k: Cust) => <StatusBadge c={k} /> },
  };
  const visible = cols.filter((c) => canDebt || c !== "debt");
  const columns = ALL_COLS.map(([k]) => k).filter((k) => visible.includes(k)).map((k) => colDefs[k]);

  const chips = [
    ...(f.type ? [{ k: "t", label: f.type === "b2b" ? "Hồ sơ sỉ cũ" : "Hồ sơ lẻ cũ", rm: () => setFilters({ ...f, type: "" }) }] : []),
    ...(f.hasTax ? [{ k: "m", label: f.hasTax === "1" ? "Có MST" : "Chưa có MST", rm: () => setFilters({ ...f, hasTax: "" }) }] : []),
    ...(f.hasBranch ? [{ k: "c", label: f.hasBranch === "1" ? "Có chi nhánh" : "Không có chi nhánh", rm: () => setFilters({ ...f, hasBranch: "" }) }] : []),
    ...(f.groupId ? [{ k: "g", label: `Nhóm: ${groupOpts.find((g) => g.value === f.groupId)?.label ?? f.groupId}`, rm: () => setFilters({ ...f, groupId: "" }) }] : []),
    ...(f.debt ? [{ k: "d", label: `Công nợ: ${DEBT_LABEL[f.debt] ?? f.debt}`, rm: () => setFilters({ ...f, debt: "" }) }] : []),
    ...(f.area ? [{ k: "a", label: `Khu vực: ${f.area}`, rm: () => setFilters({ ...f, area: "" }) }] : []),
    ...(f.spend ? [{ k: "s", label: `Tổng bán từ ${f.spend} triệu`, rm: () => setFilters({ ...f, spend: "" }) }] : []),
    ...(f.birthdayMonth ? [{ k: "b", label: `Sinh nhật tháng ${f.birthdayMonth}`, rm: () => setFilters({ ...f, birthdayMonth: "" }) }] : []),
  ];
  const count = (t: string) => (t === "all" ? sum?.byType.all : t === "tax" ? sum?.withTaxCode : sum?.withBranch)?.toLocaleString(NUM_LOCALE) ?? "…";
  const addBtn = can("b2b.write") ? <Button label="Khách hàng" aria-label="Thêm khách hàng" variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setDlg("add")} /> : null;
  const actions = (
    <>
      {compact || !can("b2b.write") ? null : <Button label="Nhập file" size="sm" icon={<Icon icon={Upload} />} onClick={() => setDlg("nhap")} />}
      {compact ? null : <Button label="Xuất file" size="sm" icon={<Icon icon={Download} />} onClick={() => setDlg("xuat")} />}
      {compact ? null : <Button label="Cột" size="sm" icon={<Icon icon={Columns3} />} onClick={() => setDlg("cot")} />}
      {compact ? null : <Button label="Nhóm khách" size="sm" icon={<Icon icon={Layers} />} onClick={() => navigate("/customer-groups")} />}
    </>
  );
  // Bảng Astryx có thể trả khoá chọn dạng chuỗi: chuẩn hoá về số trước khi so khớp/gửi API.
  const selIds = [...sel].map(Number);
  const selRows = rows.filter((r) => selIds.includes(r.id));
  const clearFilter = () => { setQText(""); setFilters({ ...EMPTY_FILTERS }); };

  const body = (() => {
    if (list.err) return <ErrorBanner err={list.err} onRetry={list.reload} title="Không tải được danh sách khách" />;
    if (list.loading && !list.data) return <LoadingRows rows={8} label="Đang tải danh sách khách" />;
    if (rows.length === 0)
      return (sum?.byType.all ?? 0) === 0 && !f.q && !chips.length && f.status === "active"
        ? <EmptyState icon={<Icon icon={Users} size="lg" />} title="Chưa có khách hàng" description="Thêm khách đầu tiên (chỉ cần tên và số điện thoại) hoặc nhập danh sách từ file Excel." actions={can("b2b.write") ? <><Button label="Thêm khách" variant="primary" onClick={() => setDlg("add")} /><Button label="Nhập từ Excel" onClick={() => setDlg("nhap")} /></> : undefined} />
        : <EmptyState icon={<Icon icon={Search} size="lg" />} title="Không có khách khớp bộ lọc" description="Thử bỏ bớt điều kiện hoặc tìm theo số điện thoại." actions={<Button label="Xoá lọc" onClick={clearFilter} />} />;
    if (compact)
      return (
        <List hasDividers edge="bleed">
          {rows.map((k) => (
            <Item key={k.id} label={k.name} description={`${k.code}${k.phone ? ` · ${k.phone}` : ""}${k.groupName ? ` · ${k.groupName}` : ""}${traits(k) ? ` · ${traits(k)}` : ""}`}
              endContent={canDebt && k.debt ? (k.debt.balance > 0 ? <b className="num kh-debt">Nợ {vnd(k.debt.balance)}</b> : k.debt.balance < 0 ? <Badge label={`Dư có ${vnd(-k.debt.balance)}`} variant="success" /> : <Text type="supporting" color="secondary">Nợ 0</Text>) : <Text type="supporting">{k.lastPurchaseAt ? fmtDay(k.lastPurchaseAt.slice(0, 10)).slice(0, 5) : ""}</Text>} onClick={() => setOpen(k.id)} />
          ))}
        </List>
      );
    const totalPages = Math.max(1, Math.ceil((sum?.count ?? 0) / PAGE));
    return (
      <VStack gap={2}>
        {selectionState.hasSelection ? (
          <TableSelectionToolbar selection={selectionState} renderSelectionLabel={(n) => `Đã chọn ${n} khách`} clearLabel="Bỏ chọn"
            startContent={<>
              {can("b2b.approve") ? <Button label="Gán nhóm" icon={<Icon icon={FolderTree} />} onClick={() => setDlg("group")} /> : null}
              {can("b2b.write") && owners.length ? <Button label="Đổi người phụ trách" icon={<Icon icon={UserCog} />} onClick={() => setDlg("owner")} /> : null}
              {can("b2b.write") && selRows.length === 2 ? <Button label="Gộp" icon={<Icon icon={Merge} />} onClick={() => navigate(`/khach-hang/gop-trung?nguon=${selRows[1].id}&dich=${selRows[0].id}`)} /> : null}
              {can("b2b.write") ? <Button label="Ngừng hoạt động" icon={<Icon icon={Ban} />} onClick={() => setDlg("off")} /> : null}
              <Button label="Xuất" icon={<Icon icon={Download} />} onClick={() => setDlg("xuat")} />
            </>} />
        ) : null}
        <Table<Cust> data={rows} columns={columns} idKey="id" density="compact" hasHover plugins={{ selection, sortable, expansion }} />
        <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
          <Text type="supporting">{(page - 1) * PAGE + 1}–{(page - 1) * PAGE + rows.length} / {(sum?.count ?? 0).toLocaleString(NUM_LOCALE)} khách{canDebt ? ` · tổng nợ ${vnd(sum?.totalDebt ?? 0)}` : ""}</Text>
          <Text type="supporting">Trang {page} / {totalPages}</Text>
          {totalPages > 1 ? <Pagination label="Trang" variant="compact" size="sm" page={page} totalPages={totalPages} onChange={setPage} /> : null}
        </HStack>
      </VStack>
    );
  })();

  // Điện thoại: chi tiết mở trong ngăn kéo như trước.
  const detail = open === null || !compact ? null : <CustomerDetail key={open} id={open} inPanel onClose={() => setOpen(null)} onChanged={list.reload} />;
  const filterPanel = <Filters_ f={f} setF={setFilters} canDebt={canDebt} groups={groupOpts} areas={(areas.data ?? []).map((a) => a.area)} owners={owners} onHide={compact ? undefined : () => setShowFilter(false)} boxed={!compact} />;
  const quick = [{ v: "all", label: "Tất cả" }, { v: "tax", label: "Có MST" }, { v: "branch", label: "Có chi nhánh" }, ...(canDebt ? [{ v: "debt", label: "Có nợ" }] : [])];
  const quickOn = (v: string) => (v === "debt" ? f.debt === "any" : v === "tax" ? f.hasTax === "1" : v === "branch" ? f.hasBranch === "1" : !f.hasTax && !f.hasBranch && !f.type && f.debt !== "any");
  const quickSet = (v: string) => setFilters({ ...f, type: "", hasTax: v === "tax" ? "1" : "", hasBranch: v === "branch" ? "1" : "", debt: v === "debt" ? "any" : f.debt === "any" ? "" : f.debt });

  return (
    <VStack gap={3}>
      <HStack gap={4} vAlign="start">
        {!compact && showFilter ? <VStack width={228} padding={0}>{filterPanel}</VStack> : null}
        <VStack gap={3} width="100%" xstyle={kh.main}>
          {canDebt ? null : <Banner status="info" title="Bạn chưa có quyền xem công nợ" description="Cột nợ, thẻ nợ và bộ lọc công nợ được ẩn. SĐT che nếu thiếu quyền xem thông tin cá nhân." collapsible={false} />}
          <HStack gap={2} wrap="wrap" vAlign="center">
            <VStack width={compact ? "100%" : undefined} xstyle={compact ? undefined : kh.grow}><TextInput label="Tìm khách" isLabelHidden size={compact ? "md" : "sm"} type="search" startIcon={<Icon icon={Search} />} value={qText} onChange={setQText} placeholder="Tìm theo mã, tên, SĐT, MST" hasClear /></VStack>
            {compact ? null : <>{addBtn}{actions}</>}
            {compact ? <Button label="Lọc" size="sm" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setSheet(true)} /> : null}
            {!compact && !showFilter ? <Button label="Bộ lọc" size="sm" icon={<Icon icon={SlidersHorizontal} />} onClick={() => setShowFilter(true)} /> : null}
            {chips.map((c) => <Token key={c.k} label={c.label} size="sm" onRemove={c.rm} />)}
          </HStack>
          {compact ? (
            <div className="chips-scroll" role="group" aria-label="Lọc nhanh loại khách">
              {quick.map((x) => <button key={x.v} type="button" className="chip" aria-pressed={quickOn(x.v)} onClick={() => quickSet(x.v)}>{x.label}{x.v === "debt" ? "" : ` ${count(x.v)}`}</button>)}
            </div>
          ) : null}
          {body}
          {compact && addBtn ? <div className="kh-pad" /> : null}
        </VStack>
      </HStack>
      {compact && addBtn ? <div className="sh-sticky"><Button label="Khách hàng" aria-label="Thêm khách hàng" variant="primary" size="lg" icon={<Icon icon={Plus} />} onClick={() => setDlg("add")} width="100%" /></div> : null}
      <BottomSheet isOpen={sheet} onOpenChange={setSheet} label="Bộ lọc khách" height="tall" padding={4}>
        <VStack gap={4}>{filterPanel}<Button label={`Xem ${(sum?.count ?? 0).toLocaleString(NUM_LOCALE)} khách`} variant="primary" onClick={() => setSheet(false)} /></VStack>
      </BottomSheet>
      {compact && open !== null ? (
        <BottomSheet isOpen onOpenChange={() => setOpen(null)} label="Chi tiết khách" height="tall" padding={4}>
          {detail}
        </BottomSheet>
      ) : null}
      <ThemKhachDialog isOpen={dlg === "add"} onOpenChange={(o) => setDlg(o ? "add" : null)} onCreated={(c) => { list.reload(); if (c?.id) setOpen(c.id); }} />
      <NhapDialog isOpen={dlg === "nhap"} onOpenChange={(o) => setDlg(o ? "nhap" : null)} onDone={list.reload} />
      <XuatDialog isOpen={dlg === "xuat"} onOpenChange={(o) => setDlg(o ? "xuat" : null)} filters={f} sort={sort} total={sum?.count ?? 0} selected={selIds} canDebt={canDebt} />
      <CotDialog isOpen={dlg === "cot"} onOpenChange={(o) => setDlg(o ? "cot" : null)} cols={cols} setCols={setCols} canDebt={canDebt} />
      <GanNhomDialog isOpen={dlg === "group"} onOpenChange={(o) => setDlg(o ? "group" : null)} rows={selRows} groups={groups.data ?? []} onDone={() => { setSel(new Set()); list.reload(); }} />
      <GanPhuTrachDialog isOpen={dlg === "owner"} onOpenChange={(o) => setDlg(o ? "owner" : null)} ids={selIds} owners={owners} onDone={() => { setSel(new Set()); list.reload(); }} />
      <LyDoDialog isOpen={dlg === "off"} onOpenChange={(o) => setDlg(o ? "off" : null)} title={`Ngừng hoạt động ${selIds.length} khách`} confirm="Ngừng hoạt động" minLen={0}
        onSubmit={async (why) => {
          const r = await post<any>("/customers/bulk/active", { ids: selIds, active: false, reason: why || undefined });
          toast(`Đã ngừng ${r.updated} khách${r.skipped?.length ? `, bỏ qua ${r.skipped.length}: ${r.skipped.map((s: any) => `${s.code} (${s.reason})`).join("; ")}` : ""}`, r.skipped?.length ? "info" : "ok");
          setSel(new Set()); list.reload();
        }} />
    </VStack>
  );
}

function GanNhomDialog({ isOpen, onOpenChange, rows, groups, onDone }: { isOpen: boolean; onOpenChange: (o: boolean) => void; rows: Cust[]; groups: { id: number; name: string; appliesTo: string }[]; onDone: () => void }) {
  const [g, setG] = useState("");
  const [busy, setBusy] = useState(false);
  const opts = groups.map((x) => ({ value: String(x.id), label: x.name }));
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={460} title={`Gán nhóm cho ${rows.length} khách`} subtitle="Gán tay là ghim: cron nhóm tự động không chuyển khách đi"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Gán nhóm" variant="primary" isLoading={busy} isDisabled={!g} onClick={async () => { setBusy(true); try { await post("/customers/bulk/group", { ids: rows.map((r) => r.id), customerGroupId: Number(g) }); toast("Đã gán nhóm", "ok"); onDone(); onOpenChange(false); } catch { /* toast */ } finally { setBusy(false); } }} /></>}>
      <Selector label="Nhóm khách" value={g} onChange={setG} placeholder="Chọn nhóm" options={opts} />
    </Modal>
  );
}
function GanPhuTrachDialog({ isOpen, onOpenChange, ids, owners, onDone }: { isOpen: boolean; onOpenChange: (o: boolean) => void; ids: number[]; owners: { value: string; label: string }[]; onDone: () => void }) {
  const [o, setO] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={460} title={`Đổi người phụ trách ${ids.length} khách`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} onClick={async () => { setBusy(true); try { await post("/customers/bulk/owner", { ids, ownerUserId: o ? Number(o) : null }); toast("Đã đổi người phụ trách", "ok"); onDone(); onOpenChange(false); } catch { /* toast */ } finally { setBusy(false); } }} /></>}>
      <Selector label="Người phụ trách" value={o} onChange={setO} placeholder="Bỏ người phụ trách" options={[{ value: "", label: "Không có" }, ...owners]} />
    </Modal>
  );
}
