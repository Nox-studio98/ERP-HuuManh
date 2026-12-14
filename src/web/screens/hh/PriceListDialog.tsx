// Hộp thoại Thêm / Sửa bảng giá theo KiotViet: tab "Thông tin" (hiệu lực, khung thời gian, công thức) và "Phạm vi áp dụng".
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateTimeInput } from "@astryxdesign/core/DateTimeInput";
import { TimeInput } from "@astryxdesign/core/TimeInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Plus, Search, Trash2 } from "lucide-react";
import { ApiError, del, get, items, post, put } from "../../api";
import { toast } from "../../components/toast";
import { FormWizardDialog } from "../../components/FormWizardDialog";
import { CHANNELS } from "../../format";
import { Modal } from "./kit";
import { MoneyBox } from "../../components/money-box";

export type PriceList = {
  id: number; name: string; channel: string; kind: string; priority: number; active: boolean; version?: number;
  customerGroupId?: number | null; customerId?: number | null; baseListId?: number | null;
  formulaPctBp?: number; formulaVnd?: number; formulaUnit?: string; formulaBase?: string; roundTo?: number; roundMode?: string; autoFollow?: boolean; fillMissing?: boolean;
  validFrom?: string | null; validTo?: string | null; schedule?: { months?: number[]; monthDays?: number[]; weekdays?: number[]; windows?: { from: string; to: string }[] } | null;
};

const KINDS: Record<string, string> = { base: "Giá nền", group: "Theo nhóm khách", promo: "Khuyến mại", customer: "Riêng theo khách" };
const WD = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const ROUND_OPTS = [{ value: "1", label: "đồng" }, { value: "10", label: "chục" }, { value: "100", label: "trăm" }, { value: "1000", label: "nghìn" }, { value: "5000", label: "5 nghìn" }, { value: "10000", label: "chục nghìn" }];
const MODE_OPTS = [{ value: "nearest", label: "Gần nhất" }, { value: "up", label: "Làm tròn lên" }, { value: "down", label: "Làm tròn xuống" }];
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }));
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Ngày ${i + 1}` }));

const Block = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <Card variant="muted" padding={3}><VStack gap={3}><VStack gap={0.5}><Heading level={4}>{title}</Heading>{hint ? <Text type="supporting" size="sm">{hint}</Text> : null}</VStack>{children}</VStack></Card>
);

/** Phép tính "Giá mới = nền ± số" lưu trong bảng giá. `base`: 'cost' | 'last_cost' | id bảng giá. */
export function PriceListDialog({ pl, lists, canCost, canWrite, onClose, onSaved, onDeleted }: {
  pl: PriceList | null; lists: PriceList[]; canCost: boolean; canWrite: boolean; onClose: () => void; onSaved: (id: number, isNew: boolean) => void; onDeleted: () => void;
}) {
  const [step, setStep] = useState(0);
  const sch = pl?.schedule ?? null;
  const hasSch = !!(sch && (sch.months?.length || sch.monthDays?.length || sch.weekdays?.length));
  const baseStr = pl?.formulaBase && pl.formulaBase !== "list" ? pl.formulaBase : pl?.baseListId ? String(pl.baseListId) : "";
  const [f, setF] = useState({
    name: pl?.name ?? "", active: pl?.active ?? true, from: pl?.validFrom ?? "", to: pl?.validTo ?? "",
    allDay: !(sch?.windows?.length), windows: (sch?.windows?.length ? sch.windows : [{ from: "13:00", to: "16:00" }]) as { from: string; to: string }[],
    months: (sch?.months ?? []).map(String), monthDays: (sch?.monthDays ?? []).map(String), weekdays: (sch?.weekdays ?? []).map(String),
    base: baseStr, sign: (pl?.formulaUnit === "vnd" ? (pl.formulaVnd ?? 0) : (pl?.formulaPctBp ?? 0)) < 0 ? "-" : "+",
    unit: pl?.formulaUnit ?? "pct", amount: Math.abs(pl?.formulaUnit === "vnd" ? pl?.formulaVnd ?? 0 : (pl?.formulaPctBp ?? 0) / 100),
    follow: pl?.autoFollow ?? false, round: (pl?.roundTo ?? 0) > 0, roundTo: String((pl?.roundTo ?? 0) > 0 ? pl!.roundTo : 1000), mode: pl?.roundMode ?? "nearest",
    channel: pl?.channel ?? "all", kind: pl?.kind ?? "promo", priority: pl?.priority ?? 10, groupId: pl?.customerGroupId ? String(pl.customerGroupId) : null as string | null,
    customerId: pl?.customerId ? String(pl.customerId) : null as string | null, recalc: true,
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [groups, setGroups] = useState<any[]>([]);
  const [custs, setCusts] = useState<any[]>([]), [cq, setCq] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [confirmDel, setConfirmDel] = useState(false), [delErr, setDelErr] = useState<{ msg: string; deactivate: boolean } | null>(null);
  const [scopeGroup, setScopeGroup] = useState(!!pl?.customerGroupId), [scopeChannel, setScopeChannel] = useState((pl?.channel ?? "all") !== "all");
  const [showSched, setShowSched] = useState(hasSch || !!pl?.validFrom);
  useEffect(() => { get("/customer-groups", undefined, { silent: true }).then((r) => setGroups(items<any>(r))).catch(() => {}); }, []);
  const [full, setFull] = useState<PriceList[]>([]);
  useEffect(() => { get("/price-lists", undefined, { silent: true }).then((r) => setFull(items<PriceList>(r))).catch(() => {}); }, []);
  // Cảnh báo (không chặn): nhóm khách đã thuộc bảng giá khác đang áp dụng, trùng kênh và khung giờ
  const overlaps = (a: NonNullable<PriceList["schedule"]>, b: NonNullable<PriceList["schedule"]> | null | undefined) => {
    if (!b) return true;
    const wa = a.windows ?? [], wb = b.windows ?? [];
    if (wa.length && wb.length && !wa.some((x) => wb.some((y) => x.from < y.to && y.from < x.to))) return false;
    if (a.weekdays?.length && b.weekdays?.length && !a.weekdays.some((d) => b.weekdays!.includes(d))) return false;
    return true;
  };
  const groupClash = scopeGroup && f.groupId ? full.filter((o) => {
    if (o.id === pl?.id || !o.active || String(o.customerGroupId ?? "") !== f.groupId) return false;
    const ch = scopeChannel ? f.channel : "all";
    if (ch !== "all" && o.channel !== "all" && o.channel !== ch) return false;
    if (f.from && o.validTo && o.validTo < f.from) return false;
    if (f.to && o.validFrom && o.validFrom > f.to) return false;
    const mine = { months: f.months.map(Number), monthDays: f.monthDays.map(Number), weekdays: f.weekdays.map(Number), windows: f.allDay ? [] : f.windows };
    if (mine.months.length && o.schedule?.months?.length && !mine.months.some((m) => o.schedule!.months!.includes(m))) return false;
    return overlaps(mine, o.schedule);
  }) : [];
  useEffect(() => {
    if (f.kind !== "customer") return;
    const t = setTimeout(() => get("/customers", { q: cq.trim(), limit: 20 }, { silent: true }).then((r) => setCusts(items<any>(r))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [f.kind, cq]);

  const hasFormulaNow = !!f.base;
  const costBase = f.base === "cost" || f.base === "last_cost";
  const baseName = (lists.find((l) => String(l.id) === f.base)?.name) ?? "";
  const baseOpts = [
    ...lists.filter((l) => l.id !== pl?.id).map((l) => ({ value: String(l.id), label: l.kind === "base" ? `${l.name} (bảng chung)` : l.name })),
    ...(canCost ? [{ value: "cost", label: "Giá vốn" }, { value: "last_cost", label: "Giá nhập cuối" }] : []),
  ];
  const body = () => {
    const windows = f.allDay ? [] : f.windows.filter((w) => w.from && w.to);
    const signed = (f.sign === "-" ? -1 : 1) * (f.amount || 0);
    const sched = { months: f.months.map(Number), monthDays: f.monthDays.map(Number), weekdays: f.weekdays.map(Number), windows };
    const kind = f.kind;
    return {
      name: f.name.trim(), channel: scopeChannel ? f.channel : "all", kind, priority: f.priority ?? 0,
      customerGroupId: scopeGroup && f.groupId ? Number(f.groupId) : null, customerId: kind === "customer" && f.customerId ? Number(f.customerId) : null,
      validFrom: f.from || null, validTo: f.to || null, schedule: sched,
      baseListId: hasFormulaNow && !costBase ? Number(f.base) : null, formulaBase: hasFormulaNow ? (costBase ? f.base : "list") : "list",
      formulaUnit: f.unit, formulaPctBp: hasFormulaNow && f.unit === "pct" ? Math.round(signed * 100) : 0, formulaVnd: hasFormulaNow && f.unit === "vnd" ? Math.round(signed) : 0,
      roundTo: hasFormulaNow && f.round ? Number(f.roundTo) : 0, roundMode: f.mode, autoFollow: hasFormulaNow && !costBase && f.follow,
    };
  };
  const validateStep0 = () => {
    if (!f.name.trim()) return "Nhập tên bảng giá";
    if (!f.allDay && f.windows.some((w) => !w.from || !w.to || w.from >= w.to)) { setShowSched(true); return "Khung giờ: giờ bắt đầu phải trước giờ kết thúc"; }
    if (f.from && f.to && f.from > f.to) return "Hiệu lực: ngày bắt đầu phải trước ngày kết thúc";
    return null;
  };
  const save = async () => {
    setErr(null);
    const e0 = validateStep0();
    if (e0) { setStep(0); setErr(e0); return; }
    setBusy(true);
    try {
      let id = pl?.id ?? 0;
      if (pl) await put(`/price-lists/${pl.id}`, { ...body(), active: f.active, version: pl.version }, { silent: true });
      else { const r: any = await post("/price-lists", { ...body() }, { silent: true }); id = r.id; if (!f.active) await put(`/price-lists/${id}`, { ...body(), active: false, version: r.version }, { silent: true }); }
      if (pl && hasFormulaNow && f.recalc) {
        try { const r: any = await post(`/price-lists/${id}/recalc`, {}, { silent: true }); if (r.applied) toast(`Đã tính lại ${r.applied} giá theo công thức`, "ok"); } catch (e) { if (!(e instanceof ApiError && e.code === "nothing_to_apply")) toast(e instanceof ApiError ? e.message : "Không tính lại được giá", "error"); }
      }
      toast(pl ? "Đã lưu bảng giá" : "Đã tạo bảng giá. Hãy thêm hàng vào bảng giá.", "ok");
      onSaved(id, !pl);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không lưu được"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!pl) return;
    setBusy(true);
    try { await del(`/price-lists/${pl.id}`, undefined, { silent: true }); toast("Đã xoá bảng giá", "ok"); onDeleted(); }
    catch (e) { if (e instanceof ApiError && e.code === "price_list_used" || e instanceof ApiError && e.code === "price_list_is_base" || e instanceof ApiError && e.code === "price_list_pending") setDelErr({ msg: e.message, deactivate: (e as ApiError).code === "price_list_used" }); else setDelErr({ msg: e instanceof ApiError ? e.message : "Không xoá được", deactivate: false }); }
    finally { setBusy(false); }
  };
  const deactivate = async () => {
    if (!pl) return;
    setBusy(true);
    try { await put(`/price-lists/${pl.id}`, { ...body(), active: false, version: pl.version }, { silent: true }); toast("Đã chuyển sang Chưa áp dụng", "ok"); onSaved(pl.id, false); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không lưu được", "error"); } finally { setBusy(false); }
  };

  if (confirmDel) return (
    <Modal onClose={() => { setConfirmDel(false); setDelErr(null); }} width={460} title="Xóa bảng giá"
      footer={<><Button label="Bỏ qua" onClick={() => { setConfirmDel(false); setDelErr(null); }} />{delErr?.deactivate ? <Button variant="primary" label="Chuyển sang Chưa áp dụng" isLoading={busy} onClick={deactivate} /> : <Button variant="destructive" label="Xóa" isLoading={busy} isDisabled={!!delErr} onClick={remove} />}</>}>
      {delErr ? <Banner status="warning" title={delErr.msg} container="section" collapsible={false} /> : <Text>Bạn có chắc chắn muốn xóa bảng giá "{pl?.name}"? Chỉ xoá được khi bảng giá chưa phát sinh giao dịch bán hàng.</Text>}
    </Modal>
  );

  const formulaText = hasFormulaNow
    ? `${baseOpts.find((b) => b.value === f.base)?.label ?? f.base} ${f.sign === "-" ? "−" : "+"} ${f.amount}${f.unit === "pct" ? "%" : " ₫"}`
    : "Đặt giá thủ công";
  const groupText = scopeGroup && f.groupId ? (groups.find((g) => String(g.id) === f.groupId)?.name ?? "Nhóm cụ thể") : "Tất cả nhóm khách";

  return (
    <FormWizardDialog
      isOpen
      onOpenChange={(o) => !o && onClose()}
      title={pl ? "Sửa bảng giá" : "Tạo bảng giá"}
      step={step}
      onStepChange={setStep}
      allowStepClick={!!pl}
      onValidateStep={(idx) => (idx === 0 ? validateStep0() : null)}
      errorMessage={err}
      footerStart={pl && canWrite ? <Button variant="ghost" label="Xóa" icon={<Icon icon={Trash2} />} onClick={() => setConfirmDel(true)} /> : undefined}
      submitLabel="Lưu"
      submitDisabled={!canWrite}
      isSubmitting={busy}
      onSubmit={() => void save()}
      extraActions={step < 2 ? <Button label="Lưu" variant="secondary" isLoading={busy} isDisabled={!canWrite || busy} onClick={() => void save()} /> : undefined}
      steps={[
        {
          key: "info",
          label: "Thông tin",
          content: (
            <>
              {err ? <Banner status="error" title={err} container="section" collapsible={false} /> : null}
              <TextInput label="Tên bảng giá" isRequired value={f.name} onChange={(v: string) => set({ name: v })} placeholder="VD: Bảng giá Giờ vàng" />
              <Block title="Hiệu lực">
                <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
                  <DateTimeInput label="Hiệu lực từ" hasClear value={(f.from || undefined) as never} onChange={(v) => set({ from: String(v ?? "").slice(0, 16) })} />
                  <DateTimeInput label="Hiệu lực đến" hasClear value={(f.to || undefined) as never} onChange={(v) => set({ to: String(v ?? "").slice(0, 16) })} />
                </Grid>
                <RadioList label="Trạng thái" orientation="horizontal" value={f.active ? "on" : "off"} onChange={(v: string) => set({ active: v === "on" })}>
                  <RadioListItem value="on" label="Áp dụng" /><RadioListItem value="off" label="Chưa áp dụng" />
                </RadioList>
              </Block>
              <Collapsible isOpen={showSched} onOpenChange={setShowSched} trigger={<VStack gap={0.5}><Heading level={4}>Khung thời gian áp dụng</Heading><Text type="supporting" size="sm">Chọn giờ, ngày, thứ và tháng sử dụng trong bảng giá này</Text></VStack>}>
                <VStack gap={3} paddingBlockStart={3}>
                  <SegmentedControl label="Khung giờ" value={f.allDay ? "all" : "hours"} onChange={(v: string) => set({ allDay: v === "all" })}>
                    <SegmentedControlItem value="all" label="Cả ngày" /><SegmentedControlItem value="hours" label="Theo giờ" />
                  </SegmentedControl>
                  {!f.allDay ? (
                    <VStack gap={2}>
                      {f.windows.map((w, i) => (
                        <HStack key={i} gap={2} vAlign="end" wrap="wrap">
                          <TimeInput label={`Từ giờ (khung ${i + 1})`} value={w.from as never} onChange={(v) => set({ windows: f.windows.map((x, j) => (j === i ? { ...x, from: String(v ?? "").slice(0, 5) } : x)) })} />
                          <TimeInput label="Đến giờ" value={w.to as never} onChange={(v) => set({ windows: f.windows.map((x, j) => (j === i ? { ...x, to: String(v ?? "").slice(0, 5) } : x)) })} />
                          <Button isIconOnly variant="ghost" label={`Xoá khung giờ ${i + 1}`} icon={<Icon icon={Trash2} />} isDisabled={f.windows.length <= 1} onClick={() => set({ windows: f.windows.filter((_, j) => j !== i) })} />
                        </HStack>
                      ))}
                      {f.windows.length < 3 ? <HStack><Button variant="ghost" label="Thêm khung giờ" icon={<Icon icon={Plus} />} onClick={() => set({ windows: [...f.windows, { from: "17:00", to: "19:00" }] })} /></HStack> : <Text type="supporting" size="sm">Tối đa 3 khung giờ mỗi ngày.</Text>}
                    </VStack>
                  ) : null}
                  <ToggleButtonGroup label="Thứ" type="multiple" value={f.weekdays} onChange={(v) => set({ weekdays: Array.isArray(v) ? v : v ? [v] : [] })} size="sm">
                    {WD.map((d, i) => <ToggleButton key={d} value={String(i + 1)} label={d} />)}
                  </ToggleButtonGroup>
                  <Text type="supporting" size="sm">Không chọn thứ nào = áp dụng mọi ngày trong tuần.</Text>
                  <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
                    <MultiSelector label="Tháng" options={MONTHS} value={f.months} onChange={(v: string[]) => set({ months: v })} placeholder="Không thiết lập" hasClear />
                    <MultiSelector label="Ngày trong tháng" options={DAYS} value={f.monthDays} onChange={(v: string[]) => set({ monthDays: v })} placeholder="Không thiết lập" hasClear />
                  </Grid>
                </VStack>
              </Collapsible>
            </>
          ),
        },
        {
          key: "formula",
          label: "Công thức",
          isOptional: true,
          content: (
            <Block title="Công thức giá" hint="Để trống nền công thức nếu muốn đặt giá thủ công cho từng mặt hàng.">
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text>Giá mới =</Text>
                <Selector label="Nền công thức" isLabelHidden hasClear value={f.base || null} onChange={(v: string | null) => set({ base: v ?? "", follow: false })} placeholder="Chọn bảng giá / giá vốn" options={baseOpts} />
                <SegmentedControl label="Cộng hay trừ" value={f.sign} onChange={(v: string) => set({ sign: v })}><SegmentedControlItem value="+" label="+" /><SegmentedControlItem value="-" label="−" /></SegmentedControl>
                {f.unit === "pct"
                  ? <NumberInput label="Số cộng trừ" isLabelHidden width={130} min={0} value={f.amount} onChange={(v: number | undefined) => set({ amount: v ?? 0 })} />
                  : <MoneyBox label="Số cộng trừ" isLabelHidden width={130} min={0} value={f.amount} onChange={(v) => set({ amount: v })} />}
                <SegmentedControl label="Đơn vị" value={f.unit} onChange={(v: string) => set({ unit: v })}><SegmentedControlItem value="vnd" label="VND" /><SegmentedControlItem value="pct" label="%" /></SegmentedControl>
              </HStack>
              <CheckboxInput label={`Tự động cập nhật giá bán theo bảng giá ${baseName || "gốc"}`} value={f.follow && !costBase && !!f.base} isDisabled={!f.base || costBase} onChange={(v: boolean) => set({ follow: v })} />
              {costBase ? <Text type="supporting" size="sm">Không áp dụng tự động cập nhật với giá vốn và giá nhập cuối.</Text> : null}
              <HStack gap={2} vAlign="center" wrap="wrap">
                <CheckboxInput label="Tự động làm tròn giá bán đến hàng" value={f.round} onChange={(v: boolean) => set({ round: v })} />
                <Selector label="Làm tròn đến hàng" isLabelHidden value={f.roundTo} isDisabled={!f.round} onChange={(v: string) => set({ roundTo: v })} options={ROUND_OPTS} />
                <Selector label="Cách làm tròn" isLabelHidden value={f.mode} isDisabled={!f.round} onChange={(v: string) => set({ mode: v })} options={MODE_OPTS} />
              </HStack>
              {pl && f.base ? <CheckboxInput label="Tính lại các giá đã có trong bảng theo công thức khi lưu" value={f.recalc} onChange={(v: boolean) => set({ recalc: v })} /> : <Text type="supporting" size="sm">Sau khi lưu, thêm hàng vào bảng giá — giá được tính sẵn theo công thức.</Text>}
            </Block>
          ),
        },
        {
          key: "scope",
          label: "Phạm vi",
          isOptional: true,
          content: (
            <>
              <Block title="Nhóm khách hàng">
                <RadioList label="Nhóm khách hàng" isLabelHidden value={scopeGroup ? "some" : "all"} onChange={(v: string) => { setScopeGroup(v === "some"); if (v === "all") set({ groupId: null }); }}><RadioListItem value="all" label="Tất cả" /><RadioListItem value="some" label="Nhóm khách hàng cụ thể" /></RadioList>
                {scopeGroup ? <Selector label="Nhóm khách hàng" hasClear value={f.groupId} onChange={(v: string | null) => set({ groupId: v })} placeholder="Chọn nhóm khách" options={groups.map((g) => ({ value: String(g.id), label: g.name }))} /> : null}
                {groupClash.length ? <Banner status="warning" container="section" collapsible={false} title="Nhóm khách này đã có bảng giá khác đang áp dụng" description={`${groupClash.map((o) => o.name).join(", ")} cũng áp cho nhóm này vào cùng kênh và khung giờ. Bảng có ưu tiên cao hơn sẽ thắng; nên để mỗi nhóm khách một bảng giá.`} /> : null}
              </Block>
              <Block title="Kênh bán & Thứ tự ưu tiên" hint="Khi nhiều bảng giá cùng hợp lệ, bảng có số ưu tiên lớn hơn được áp dụng trước.">
                <RadioList label="Kênh bán" isLabelHidden value={scopeChannel ? "some" : "all"} onChange={(v: string) => { setScopeChannel(v === "some"); if (v === "all") set({ channel: "all" }); else set({ channel: f.channel === "all" ? "pos" : f.channel }); }}><RadioListItem value="all" label="Tất cả" /><RadioListItem value="some" label="Kênh bán cụ thể" /></RadioList>
                {scopeChannel ? <Selector label="Kênh bán" value={f.channel} onChange={(v: string) => set({ channel: v })} options={(["pos", "online", "b2b"] as const).map((k) => ({ value: k, label: CHANNELS[k] }))} /> : null}
                <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
                  <Selector label="Loại bảng giá" value={f.kind} onChange={(v: string) => set({ kind: v })} options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} />
                  <NumberInput label="Ưu tiên (số lớn thắng)" min={0} max={1000} value={f.priority} onChange={(v: number | undefined) => set({ priority: v ?? 0 })} />
                </Grid>
                {f.kind === "customer" ? (
                  <VStack gap={2}>
                    <TextInput label="Tìm khách hàng (tên / SĐT / mã)" startIcon={Search} value={cq} onChange={setCq} />
                    <Selector label="Khách hàng áp dụng" hasClear hasSearch value={f.customerId} onChange={(v: string | null) => set({ customerId: v })} options={custs.map((x) => ({ value: String(x.id), label: `${x.name}${x.code ? ` (${x.code})` : ""}` }))} />
                  </VStack>
                ) : null}
              </Block>
              <Divider />
              <MetadataList columns={1} label={{ width: 130 }}>
                <MetadataListItem label="Bảng giá">{f.name.trim() || "—"} ({f.active ? "Áp dụng" : "Chưa áp dụng"})</MetadataListItem>
                <MetadataListItem label="Công thức">{formulaText}</MetadataListItem>
                <MetadataListItem label="Phạm vi">{groupText} · {scopeChannel ? (CHANNELS[f.channel as keyof typeof CHANNELS] ?? f.channel) : "Mọi kênh"}</MetadataListItem>
              </MetadataList>
            </>
          ),
        },
      ]}
    />
  );
}
