// Nhóm khách hàng: danh sách (/customer-groups), tạo/sửa nhóm với điều kiện tự động, chi tiết nhóm (/customer-groups/:id).
import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Token } from "@astryxdesign/core/Token";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Divider } from "@astryxdesign/core/Divider";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { Plus, Trash2, Search, ArrowLeft, Sparkles, Pencil, Play, RotateCcw, UserMinus, UserPlus, Users, Pin } from "lucide-react";
import { del, get, post, put } from "../../api";
import { toast } from "../../components/toast";
import { FormWizardDialog } from "../../components/FormWizardDialog";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { fmtDateTime, NUM_LOCALE } from "../../format";
import { PageTitle, ErrorBanner, LoadingRows, useCompact, useLoad, vnd } from "./kit";
import { getGroups, type Group, type Rule } from "./data";
import { MoneyBox } from "../../components/money-box";

const FIELD: Record<string, { label: string; kind: "money" | "int" | "month" | "enum" | "text" }> = {
  spend: { label: "Tổng bán (trừ trả)", kind: "money" }, orders_count: { label: "Số lần mua", kind: "int" }, debt: { label: "Công nợ hiện tại", kind: "money" },
  points: { label: "Điểm tích luỹ", kind: "int" }, age: { label: "Tuổi", kind: "int" }, birth_month: { label: "Tháng sinh", kind: "month" },
  gender: { label: "Giới tính", kind: "enum" }, area: { label: "Khu vực", kind: "text" }, last_purchase_days: { label: "Số ngày kể từ lần mua gần nhất", kind: "int" },
};
const OPS: Record<string, string> = { gte: "≥", lte: "≤", gt: ">", lt: "<", eq: "=", neq: "≠" };
const GENDER: Record<string, string> = { male: "Nam", female: "Nữ", other: "Khác" };
const MODE: Record<string, string> = { manual: "Thủ công", add_only: "Tự thêm", add_remove: "Tự thêm và bỏ" };
/** PR 4b: nhóm không còn giới hạn loại khách; điểm khác nhau giữa các nhóm là có tích điểm hay không. */
const EARN = (g: { loyaltyEarn?: boolean }) => (g.loyaltyEarn === false ? "Không tích điểm" : "Tích điểm");

export function ruleText(r: Rule | null): string {
  if (!r) return "Gán tay, không điều kiện";
  const parts = r.all.map((c) => {
    const d = FIELD[c.field];
    const v = d?.kind === "money" ? vnd(Number(c.value)) : d?.kind === "enum" ? GENDER[String(c.value)] ?? c.value : d?.kind === "month" ? `tháng ${c.value}` : String(c.value);
    return `${d?.label ?? c.field} ${OPS[c.op] ?? c.op} ${v}`;
  });
  return parts.join(" và ") + (r.windowDays ? ` trong ${r.windowDays} ngày` : "");
}

// ---------------------------------------------------------------- Tạo / sửa nhóm
type Draft = { name: string; appliesTo: "all" | "retail" | "b2b"; loyaltyEarn: boolean; updateMode: "manual" | "add_only" | "add_remove"; discountPct: number; /** % lãi gợi ý giá; null = mức chung */ marginPct: number | null; priority: number; note: string; conds: { field: string; op: string; value: string }[]; windowDays: string; applyNow: boolean };
const blank = (): Draft => ({ name: "", appliesTo: "all", loyaltyEarn: true, updateMode: "manual", discountPct: 0, marginPct: null, priority: 0, note: "", conds: [], windowDays: "", applyNow: true });
const fromGroup = (g: Group): Draft => ({ name: g.name, appliesTo: g.appliesTo, loyaltyEarn: g.loyaltyEarn !== false, updateMode: g.updateMode, discountPct: g.discountBp / 100, marginPct: g.suggestMarginBp != null ? g.suggestMarginBp / 100 : null, priority: g.priority, note: g.note ?? "", conds: (g.rule?.all ?? []).map((c) => ({ field: c.field, op: c.op, value: String(c.value) })), windowDays: g.rule?.windowDays ? String(g.rule.windowDays) : "", applyNow: false });
function ruleOf(d: Draft): Rule | null {
  if (!d.conds.length) return null;
  return { all: d.conds.map((c) => ({ field: c.field, op: c.op, value: FIELD[c.field]?.kind === "enum" || FIELD[c.field]?.kind === "text" ? c.value : Number(c.value) })), ...(d.windowDays ? { windowDays: Number(d.windowDays) } : {}) };
}

const gSt = stylex.create({
  condRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.3fr) minmax(88px, 0.7fr) minmax(0, 1fr) auto",
    gap: 8,
    alignItems: "center",
  },
  condRowCompact: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 8,
  },
});

export function NhomDialog({ isOpen, onOpenChange, group, seed, onDone }: { isOpen: boolean; onOpenChange: (o: boolean) => void; group?: Group; seed?: Partial<Draft>; onDone: (g: any) => void }) {
  const compact = useCompact();
  const [d, setD] = useState<Draft>(blank());
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const canCost = useCan()("prices.view_cost");
  const [count, setCount] = useState<{ n: number | null; err?: string }>({ n: null });
  useEffect(() => { if (isOpen) { setD(group ? fromGroup(group) : { ...blank(), ...seed }); setStep(0); } }, [isOpen, group?.id]); // eslint-disable-line
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const rule = ruleOf(d);
  const complete = !!rule && rule.all.every((c) => String(c.value) !== "" && !(typeof c.value === "number" && Number.isNaN(c.value)));
  useEffect(() => {
    if (!isOpen || !complete || !rule) { setCount({ n: null }); return; }
    let live = true;
    const h = setTimeout(() => {
      post<any>("/customer-groups/preview", { appliesTo: d.appliesTo, rule }, { silent: true }).then((r) => live && setCount({ n: r.count })).catch((e) => live && setCount({ n: null, err: e?.message ?? "Không đếm được" }));
    }, 400);
    return () => { live = false; clearTimeout(h); };
  }, [JSON.stringify(rule), d.appliesTo, isOpen]); // eslint-disable-line
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { name: d.name.trim(), appliesTo: d.appliesTo, loyaltyEarn: d.loyaltyEarn, updateMode: d.updateMode, discountBp: Math.round(d.discountPct * 100), priority: d.priority, note: d.note.trim() || null, rule, ...(canCost ? { suggestMarginBp: d.marginPct == null ? null : Math.round(d.marginPct * 100) } : {}) };
      const r = group ? await put<any>(`/customer-groups/${group.id}${d.applyNow ? "?applyNow=1" : ""}`, body) : await post<any>(`/customer-groups${d.applyNow ? "?applyNow=1" : ""}`, body);
      toast(r.applied ? `Đã lưu nhóm; thêm ${r.applied.added}, bỏ ${r.applied.removed} khách` : "Đã lưu nhóm", "ok");
      onDone(r); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const auto = d.updateMode !== "manual";
  const conflict = (auto && !rule) ? "Nhóm tự động cần ít nhất một điều kiện" : d.appliesTo === "b2b" && auto ? "Nhóm sỉ cũ chỉ cập nhật thủ công, dùng bảng giá" : "";
  const canSave = !!d.name.trim() && !conflict && (!d.conds.length || complete);
  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={group ? "Sửa nhóm khách hàng" : "Nhóm khách hàng"}
      subtitle="Mỗi khách thuộc đúng một nhóm; nhóm quyết định bảng giá và giảm giá mặc định."
      step={step}
      onStepChange={setStep}
      allowStepClick={!!group}
      onValidateStep={(idx) => (idx === 0 && !d.name.trim() ? "Bắt buộc nhập tên nhóm trước khi tiếp tục." : null)}
      submitLabel="Lưu nhóm"
      submitDisabled={!canSave}
      isSubmitting={busy}
      onSubmit={() => void save()}
      extraActions={step === 0 && !auto ? <Button label="Lưu nhóm" variant="secondary" isLoading={busy} isDisabled={!canSave || busy} onClick={() => void save()} /> : undefined}
      steps={[
        {
          key: "info",
          label: "Thông tin",
          content: (
            <>
              <TextInput label="Tên nhóm" isRequired value={d.name} onChange={(v) => set({ name: v })} placeholder="VD: Sỉ cấp 1, Quán ăn thân thiết" status={d.name.trim() ? undefined : { type: "error", message: "Bắt buộc nhập tên nhóm" }} />
              <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
                <NumberInput label="Giảm giá mặc định" value={d.discountPct} onChange={(v) => set({ discountPct: v ?? 0 })} units="%" min={0} max={100} step={0.5} description="Áp dụng sau bảng giá riêng." />
                <NumberInput label="Ưu tiên" value={d.priority} onChange={(v) => set({ priority: v ?? 0 })} min={0} description="Nhóm số lớn thắng khi trùng." />
              </Grid>
              {canCost ? <NumberInput label="% lãi gợi ý giá" value={d.marginPct} hasClear onChange={(v) => set({ marginPct: v ?? null })} units="%" min={0} max={100} step={0.5} placeholder="Mức chung"
                description="Giá nhập gần nhất × (1 + %) khi hàng chưa có bảng giá. Trống = mức chung." /> : null}
              <Switch label="Khách trong nhóm được tích điểm" value={d.loyaltyEarn} onChange={(v) => set({ loyaltyEarn: v })}
                description="Điểm tích khi mua tại quầy và trên website; đơn sỉ không tích điểm. Tắt cho nhóm đại lý, quán ăn lấy giá sỉ." />
              <TextArea label="Ghi chú" rows={2} value={d.note} onChange={(v) => set({ note: v })} />
            </>
          ),
        },
        {
          key: "rules",
          label: "Điều kiện",
          isOptional: true,
          status: conflict ? "error" : undefined,
          content: (
            <>
              <VStack gap={2}>
                <Heading level={4}>Cách cập nhật thành viên</Heading>
                <SegmentedControl label="Cách cập nhật" value={d.updateMode} onChange={(v) => set({ updateMode: v as Draft["updateMode"] })} size="sm">
                  <SegmentedControlItem value="manual" label="Thủ công" />
                  <SegmentedControlItem value="add_only" label="Tự thêm khi đủ điều kiện" isDisabled={d.appliesTo === "b2b"} />
                  <SegmentedControlItem value="add_remove" label="Tự thêm và bỏ" isDisabled={d.appliesTo === "b2b"} />
                </SegmentedControl>
              </VStack>
              <VStack gap={3}>
                <HStack justify="between" vAlign="center" gap={2} wrap="wrap"><Heading level={4}>Điều kiện (khớp tất cả)</Heading><Button label="Thêm điều kiện" size="sm" icon={<Icon icon={Plus} />} isDisabled={d.conds.length >= 8} onClick={() => set({ conds: [...d.conds, { field: "spend", op: "gte", value: "" }] })} /></HStack>
                {d.conds.length === 0 ? <Text type="supporting">Chưa có điều kiện: khách chỉ vào nhóm khi được thêm tay.</Text> : null}
                {d.conds.map((c, i) => {
                  const k = FIELD[c.field]?.kind;
                  const upd = (p: Partial<typeof c>) => set({ conds: d.conds.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <Card key={i} variant="muted" padding={2}>
                      <div {...stylex.props(compact ? gSt.condRowCompact : gSt.condRow)}>
                        <Selector label="Tiêu chí" isLabelHidden size="sm" value={c.field} onChange={(v) => upd({ field: v, value: "", op: FIELD[v].kind === "enum" || FIELD[v].kind === "text" ? "eq" : c.op })} options={Object.entries(FIELD).map(([v, x]) => ({ value: v, label: x.label }))} />
                        <Selector label="So sánh" isLabelHidden size="sm" value={c.op} onChange={(v) => upd({ op: v })} options={(k === "enum" || k === "text" ? ["eq", "neq"] : Object.keys(OPS)).map((v) => ({ value: v, label: OPS[v] }))} />
                        {k === "enum" ? <Selector label="Giá trị" isLabelHidden size="sm" value={c.value} onChange={(v) => upd({ value: v })} placeholder="Chọn" options={Object.entries(GENDER).map(([v, l]) => ({ value: v, label: l }))} />
                          : k === "text" ? <TextInput label="Giá trị" isLabelHidden size="sm" value={c.value} onChange={(v) => upd({ value: v })} placeholder="VD: Hoàn Kiếm" />
                          : k === "money" ? <MoneyBox label="Giá trị (₫)" isLabelHidden size="sm" hasClear allowNegative value={c.value === "" ? null : Number(c.value)} onChange={(v) => upd({ value: String(v) })} />
                          : <NumberInput label="Giá trị" isLabelHidden size="sm" hasClear value={c.value === "" ? null : Number(c.value)} onChange={(v) => upd({ value: v == null ? "" : String(v) })} min={0} />}
                        <HStack hAlign={compact ? "end" : "start"}><IconButton label="Bỏ điều kiện" tooltip="Bỏ điều kiện" icon={<Icon icon={Trash2} />} size="sm" variant="ghost" onClick={() => set({ conds: d.conds.filter((_, j) => j !== i) })} /></HStack>
                      </div>
                    </Card>
                  );
                })}
                {d.conds.some((c) => c.field === "spend" || c.field === "orders_count") ? <NumberInput label="Khung thời gian (ngày)" size="sm" hasClear value={d.windowDays ? Number(d.windowDays) : null} onChange={(v) => set({ windowDays: v ? String(v) : "" })} min={1} max={3650} description="Chỉ tính đơn trong khoảng này (Tổng bán, Số lần mua). Trống = từ trước đến nay." /> : null}
                {complete ? <Banner status="info" title={count.n === null ? (count.err ? "Không đếm được số khách" : "Đang đếm số khách…") : `Có ${count.n.toLocaleString(NUM_LOCALE)} khách đủ điều kiện`} description={count.err} collapsible={false} /> : null}
              </VStack>
              {conflict ? <Banner status="error" title={conflict} collapsible={false} /> : null}
              {auto ? <HStack><Button label={d.applyNow ? "Sẽ chuyển ngay khách thoả mãn khi lưu" : "Chỉ chạy theo lịch đêm"} size="sm" variant={d.applyNow ? "secondary" : "ghost"} icon={<Icon icon={Play} />} onClick={() => set({ applyNow: !d.applyNow })} /></HStack> : null}
              <Divider />
              <MetadataList columns={1} label={{ width: 130 }}>
                <MetadataListItem label="Tên nhóm">{d.name.trim() || "—"}</MetadataListItem>
                <MetadataListItem label="Chế độ">{MODE[d.updateMode]} · {d.loyaltyEarn ? "Có tích điểm" : "Không tích điểm"}</MetadataListItem>
                <MetadataListItem label="Điều kiện">{ruleText(complete ? rule : null)}</MetadataListItem>
              </MetadataList>
            </>
          ),
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Danh sách nhóm
export function NhomList() {
  const compact = useCompact();
  const can = useCan();
  const [q, setQ] = useState("");
  const [dlg, setDlg] = useState<{ group?: Group; seed?: Partial<Draft> } | null>(null);
  const list = useLoad(async () => (await getGroups()).items, []);
  const tpl = useLoad(async () => (await get<any>("/customer-groups/templates")).items as any[], []);
  const rows = (list.data ?? []).filter((g) => g.name.toLowerCase().includes(q.trim().toLowerCase()));
  const remove = async (g: Group) => { try { await del(`/customer-groups/${g.id}`); toast("Đã xoá nhóm", "ok"); list.reload(); } catch { /* toast */ } };
  const cols: TableColumn<Group>[] = [
    { key: "name", header: "Tên nhóm", width: proportional(2, { minWidth: 220 }), renderCell: (g: Group) => <HStack gap={2} vAlign="center"><Link href={`/customer-groups/${g.id}`} onClick={(e) => { e.preventDefault(); navigate(`/customer-groups/${g.id}`); }}><Text weight="medium">{g.name}</Text></Link>{g.updateMode !== "manual" ? <Badge label="Tự động" variant="info" /> : null}</HStack> },
    { key: "earn", header: "Điểm", width: pixel(140), renderCell: (g: Group) => <Badge label={EARN(g)} variant={g.loyaltyEarn === false ? "neutral" : "teal"} /> },
    { key: "rule", header: "Điều kiện", width: proportional(3, { minWidth: 260 }), renderCell: (g: Group) => <Text>{ruleText(g.rule)}</Text> },
    { key: "updated", header: "Chạy gần nhất", width: pixel(150), renderCell: (g: Group) => <Text type="supporting">{g.lastAutoRunAt ? fmtDateTime(g.lastAutoRunAt) : "—"}</Text> },
    { key: "members", header: "Số khách", align: "end", width: pixel(90), renderCell: (g: Group) => <Text hasTabularNumbers>{(g.memberCount ?? 0).toLocaleString(NUM_LOCALE)}</Text> },
    { key: "price", header: "Giá / giảm giá", width: pixel(150), renderCell: (g: Group) => <Text>{g.discountBp ? `Giảm ${g.discountBp / 100}%` : g.priceListCount ? `${g.priceListCount} bảng giá` : "Giá chung"}</Text> },
    { key: "del", header: "", width: pixel(56), align: "end", renderCell: (g: Group) => can("b2b.approve") ? <IconButton label={`Xoá nhóm ${g.name}`} tooltip={(g.memberCount ?? 0) > 0 || g.priceListCount ? "Không xoá được nhóm còn khách hoặc bảng giá" : "Xoá nhóm"} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" isDisabled={(g.memberCount ?? 0) > 0 || (g.priceListCount ?? 0) > 0} onClick={() => remove(g)} /> : null },
  ];
  return (
    <VStack gap={4}>
      <PageTitle title="Nhóm khách hàng" sub="Nhóm quyết định bảng giá; nhóm tự động chạy trong tác vụ đêm và chuyển khách theo điều kiện"
        actions={can("b2b.approve") ? <Button label="Nhóm khách hàng" variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setDlg({})} /> : undefined} />
      <HStack gap={2} wrap="wrap" vAlign="center">
        <VStack width={compact ? "100%" : 340}><TextInput label="Tìm nhóm" isLabelHidden size="sm" type="search" startIcon={<Icon icon={Search} />} value={q} onChange={setQ} placeholder="Tìm theo tên nhóm" hasClear /></VStack>
      </HStack>
      {can("b2b.approve") && (tpl.data ?? []).length ? (
        <VStack gap={1}>
          <HStack gap={1} vAlign="center"><Icon icon={Sparkles} size="sm" color="accent" /><Text type="supporting">Gợi ý tạo nhanh (đã đếm số khách):</Text></HStack>
          <HStack gap={2} wrap="wrap">
            {(tpl.data ?? []).map((t: any) => <Token key={t.key} label={`${t.name} · ${t.count} khách`} size="sm" onClick={() => setDlg({ seed: { name: t.name, appliesTo: t.appliesTo, updateMode: t.updateMode, conds: t.rule.all.map((c: any) => ({ field: c.field, op: c.op, value: String(c.value) })), windowDays: t.rule.windowDays ? String(t.rule.windowDays) : "" } })} />)}
          </HStack>
        </VStack>
      ) : null}
      {list.err ? <ErrorBanner err={list.err} onRetry={list.reload} /> : list.loading && !list.data ? <LoadingRows rows={4} /> : (list.data ?? []).every((g) => g.updateMode === "manual") ? <Banner status="info" title="Chưa có nhóm tự động" description="Bắt đầu từ một gợi ý ở trên: hệ thống đếm số khách trước khi tạo." collapsible={false} /> : null}
      {!list.loading && rows.length === 0 ? <EmptyState icon={<Icon icon={Users} size="lg" />} title="Không tìm thấy nhóm" actions={<Button label="Xoá tìm kiếm" onClick={() => setQ("")} />} /> : compact ? (
        <List hasDividers edge="bleed">
          {rows.map((g) => <Item key={g.id} label={g.name} description={`${EARN(g)} · ${(g.memberCount ?? 0).toLocaleString(NUM_LOCALE)} khách${g.discountBp ? ` · giảm ${g.discountBp / 100}%` : ""}`} endContent={g.updateMode !== "manual" ? <Badge label="Tự động" variant="info" /> : undefined} onClick={() => navigate(`/customer-groups/${g.id}`)} />)}
        </List>
      ) : rows.length ? <Table<Group> data={rows} columns={cols} idKey="id" density="compact" hasHover /> : null}
      {compact ? <Text type="supporting">Tạo và sửa nhóm làm trên máy tính.</Text> : null}
      {dlg ? <NhomDialog isOpen onOpenChange={(o) => !o && setDlg(null)} group={dlg.group} seed={dlg.seed} onDone={() => { list.reload(); tpl.reload(); }} /> : null}
    </VStack>
  );
}

// ---------------------------------------------------------------- Chi tiết nhóm
export function NhomDetail({ id }: { id: number }) {
  const can = useCan();
  const g = useLoad(() => get<Group>(`/customer-groups/${id}`), [id]);
  const compact = useCompact();
  const [tab, setTab] = useState("members");
  const [dlg, setDlg] = useState(false);
  const [busy, setBusy] = useState(false);
  const members = useLoad(() => get<any>(`/customer-groups/${id}/members`, { tab, limit: 100 }), [id, tab]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const data: any[] = members.data?.items ?? [];
  const { selectionConfig } = useTableSelectionState<any>({ data, idKey: "id", selectedKeys: sel as Set<any>, setSelectedKeys: setSel as any });
  const selection = useTableSelection<any>({ ...selectionConfig, getRowLabel: (m: any) => m.name });
  useEffect(() => setSel(new Set()), [tab]);
  const grp = g.data;
  if (g.err) return <ErrorBanner err={g.err} onRetry={g.reload} />;
  if (!grp) return <LoadingRows rows={4} />;
  const ids = [...sel].map(Number);
  const act = async (path: string, body: any, ok: string) => {
    setBusy(true);
    try { await post(`/customer-groups/${id}/${path}`, { customerIds: ids, ...body }); toast(ok, "ok"); setSel(new Set()); g.reload(); members.reload(); } catch { /* toast */ } finally { setBusy(false); }
  };
  const run = async () => { setBusy(true); try { const r = await post<any>(`/customer-groups/${id}/apply`, {}); toast(`Đã chạy nhóm: thêm ${r.added}, bỏ ${r.removed} khách`, "ok"); g.reload(); members.reload(); } catch { /* toast */ } finally { setBusy(false); } };
  const memberCols: TableColumn<any>[] = [
    { key: "name", header: "Khách", renderCell: (m: any) => <HStack gap={2} vAlign="center"><Link href={`/khach-hang/${m.id}`} onClick={(e) => { e.preventDefault(); navigate(`/khach-hang/${m.id}`); }}><Text weight="medium">{m.name}</Text></Link></HStack> },
    { key: "code", header: "Mã", renderCell: (m: any) => <Text type="supporting">{m.code}</Text> },
    { key: "phone", header: "Điện thoại", renderCell: (m: any) => <Text>{m.phone ?? "—"}</Text> },
    { key: "spend", header: "Tổng bán", align: "end", renderCell: (m: any) => <Text hasTabularNumbers>{vnd(m.spend)}</Text> },
    { key: "state", header: "Trạng thái", renderCell: (m: any) => <HStack gap={1}>{m.pinned ? <Badge label="Ghim tay" variant="info" /> : m.member ? <Badge label="Trong nhóm" variant="success" /> : <Badge label="Chưa trong nhóm" variant="neutral" />}{m.excluded ? <Badge label="Đã loại" variant="warning" /> : null}{m.eligible && !m.member ? <Badge label="Đủ điều kiện" variant="teal" /> : null}</HStack> },
  ];
  // Điện thoại: 1 cột tên (kèm mã · SĐT, trạng thái) + tổng bán, tránh bảng 5 cột bị bóp chữ.
  const stateBadges = (m: any) => <HStack gap={1} wrap="wrap">{m.pinned ? <Badge label="Ghim tay" variant="info" /> : m.member ? <Badge label="Trong nhóm" variant="success" /> : <Badge label="Chưa trong nhóm" variant="neutral" />}{m.excluded ? <Badge label="Đã loại" variant="warning" /> : null}</HStack>;
  const compactCols: TableColumn<any>[] = [
    { key: "name", header: "Khách", renderCell: (m: any) => <VStack gap={1}><HStack gap={2} vAlign="center" wrap="wrap"><Link href={`/khach-hang/${m.id}`} onClick={(e) => { e.preventDefault(); navigate(`/khach-hang/${m.id}`); }}><Text weight="medium">{m.name}</Text></Link></HStack><Text type="supporting">{m.code}{m.phone ? ` · ${m.phone}` : ""}</Text>{stateBadges(m)}</VStack> },
    { key: "spend", header: "Tổng bán", align: "end", width: pixel(128), renderCell: (m: any) => <Text hasTabularNumbers>{vnd(m.spend)}</Text> },
  ];
  return (
    <VStack gap={4}>
      <PageTitle
        back={<Link href="/customer-groups" onClick={(e) => { e.preventDefault(); navigate("/customer-groups"); }}><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Nhóm khách hàng</Text></HStack></Link>}
        title={grp.name} sub={`${EARN(grp)} · ${MODE[grp.updateMode]}`}
        actions={<>
          {can("b2b.approve") && grp.updateMode !== "manual" ? <Button label="Chạy ngay" size="sm" icon={<Icon icon={Play} />} isLoading={busy} onClick={run} /> : null}
          {can("b2b.approve") ? <Button label="Sửa nhóm" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setDlg(true)} /> : null}
        </>} />
      <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
        <MetadataList columns={1} label={{ width: 150 }}>
          <MetadataListItem label="Điều kiện">{ruleText(grp.rule)}</MetadataListItem>
          <MetadataListItem label="Giảm giá mặc định">{grp.discountBp ? `${grp.discountBp / 100}%` : "Không"}</MetadataListItem>
          {grp.suggestMarginBp !== undefined ? <MetadataListItem label="% lãi gợi ý giá">{grp.suggestMarginBp != null ? `${grp.suggestMarginBp / 100}%` : "Mức chung (Cài đặt)"}</MetadataListItem> : null}
          <MetadataListItem label="Ưu tiên">{grp.priority}</MetadataListItem>
          <MetadataListItem label="Tích điểm">{grp.loyaltyEarn === false ? "Không (khách trong nhóm không tích điểm)" : "Có"}</MetadataListItem>
          <MetadataListItem label="Chạy gần nhất">{grp.lastAutoRunAt ? `${fmtDateTime(grp.lastAutoRunAt)}${grp.lastAutoReason ? ` · ${grp.lastAutoReason}` : ""}` : "Chưa chạy"}</MetadataListItem>
          {grp.note ? <MetadataListItem label="Ghi chú">{grp.note}</MetadataListItem> : null}
        </MetadataList>
        <MetadataList columns={2} label={{ position: "top" }}>
          <MetadataListItem label="Thành viên">{(grp.memberCount ?? 0).toLocaleString(NUM_LOCALE)}</MetadataListItem>
          <MetadataListItem label="Đủ điều kiện">{(grp.eligibleCount ?? 0).toLocaleString(NUM_LOCALE)}</MetadataListItem>
          <MetadataListItem label="Ghim tay">{(grp.lockedCount ?? 0).toLocaleString(NUM_LOCALE)}</MetadataListItem>
          <MetadataListItem label="Đã loại khỏi điều kiện">{(grp.excludedCount ?? 0).toLocaleString(NUM_LOCALE)}</MetadataListItem>
        </MetadataList>
      </Grid>
      {(grp.priceLists ?? []).length ? <HStack gap={2} wrap="wrap" vAlign="center"><Text type="supporting">Bảng giá của nhóm:</Text>{grp.priceLists!.map((p) => <Badge key={p.id} label={p.name} variant={p.active ? "neutral" : "warning"} />)}<Button label="Mở màn Giá" size="sm" variant="ghost" onClick={() => navigate("/prices")} /></HStack> : null}
      <TabList value={tab} onChange={setTab} hasDivider size="sm">
        <Tab value="members" label="Thành viên" endContent={<Badge label={String(grp.memberCount ?? 0)} />} />
        <Tab value="eligible" label="Đủ điều kiện" endContent={<Badge label={String(grp.eligibleCount ?? 0)} />} />
        <Tab value="excluded" label="Đã loại" endContent={<Badge label={String(grp.excludedCount ?? 0)} />} />
      </TabList>
      {can("b2b.write") ? (
        <HStack gap={2} wrap="wrap">
          {tab !== "members" ? <Button label="Thêm vào nhóm (ghim)" size="sm" icon={<Icon icon={UserPlus} />} isDisabled={!ids.length} isLoading={busy} onClick={() => act("members", {}, "Đã thêm vào nhóm")} /> : null}
          {tab === "members" ? <Button label="Bỏ khỏi nhóm" size="sm" icon={<Icon icon={UserMinus} />} isDisabled={!ids.length} isLoading={busy} onClick={() => act("members/remove", {}, "Đã bỏ khỏi nhóm")} /> : null}
          {tab !== "excluded" ? <Button label="Loại khỏi điều kiện" size="sm" icon={<Icon icon={Pin} />} isDisabled={!ids.length} isLoading={busy} onClick={() => act("members/exclude", {}, "Đã loại khỏi điều kiện")} /> : null}
          {tab === "excluded" ? <Button label="Khôi phục" size="sm" icon={<Icon icon={RotateCcw} />} isDisabled={!ids.length} isLoading={busy} onClick={() => act("members/restore", {}, "Đã khôi phục")} /> : null}
        </HStack>
      ) : null}
      {members.err ? <ErrorBanner err={members.err} onRetry={members.reload} /> : members.loading && !members.data ? <LoadingRows rows={4} /> : data.length === 0 ? <EmptyState isCompact title={tab === "members" ? "Nhóm chưa có khách" : tab === "eligible" ? "Chưa có khách đủ điều kiện" : "Chưa loại khách nào"} description={tab === "members" ? "Thêm tay từ tab Đủ điều kiện hoặc chạy nhóm tự động." : undefined} /> : (
        <Table<any> data={data} columns={compact ? compactCols : memberCols} idKey="id" density="compact" plugins={can("b2b.write") ? { selection } : undefined} hasHover />
      )}
      {dlg ? <NhomDialog isOpen onOpenChange={(o) => !o && setDlg(false)} group={grp} onDone={() => { g.reload(); members.reload(); }} /> : null}
    </VStack>
  );
}
