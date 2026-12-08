// M3 thêm/sửa/sao chép hàng hoá, M4 form Dịch vụ rút gọn. Ngăn kéo phải; đơn vị chính khoá khi hàng đã có lô/chứng từ.
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Banner } from "@astryxdesign/core/Banner";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { useNarrow } from "./kit";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Ban, Copy, Merge, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ApiError, get, post, put, items } from "../../api";
import { toast } from "../../components/toast";
import { EnterToSave } from "../../components/quick-form";
import { unitLabel } from "../../format";
import { useUnitCatalog } from "../../units";
import { ProductOnline } from "../online/ProductOnline";
import { Modal, SideSheet, type Group, type Product } from "./kit";
import { MoneyBox } from "../../components/money-box";

type UnitRow = { unit: string; factor: number | undefined; barcode: string };
const VAT = [{ value: "", label: "Theo mặc định" }, { value: "0", label: "0%" }, { value: "500", label: "5%" }, { value: "800", label: "8%" }, { value: "1000", label: "10%" }, { value: "-1", label: "Không chịu thuế (KCT)" }, { value: "-2", label: "Không kê khai thuế" }];

export const groupOptions = (groups: Group[]) => {
  const roots = groups.filter((g) => !g.parentId);
  return roots.flatMap((r) => [{ value: String(r.id), label: r.name }, ...groups.filter((c) => c.parentId === r.id).map((c) => ({ value: String(c.id), label: `${r.name} › ${c.name}` }))]);
};

/** Điện thoại: khối gập; máy tính: hiện thẳng. */
function Fold({ narrow, title, open, children }: { narrow: boolean; title: string; open: boolean; children: React.ReactNode }) {
  if (!narrow) return <>{children}</>;
  return <Collapsible defaultIsOpen={open} trigger={<Heading level={4}>{title}</Heading>}><VStack gap={2} paddingBlockStart={3}>{children}</VStack></Collapsible>;
}

const NEW_GROUP = "__new__";
const NEW_UNIT = "__new_unit__";

/** Mã đơn vị tự sinh từ tên: bỏ dấu, chữ thường, chỉ a-z 0-9 và gạch dưới. */
export const unitCodeOf = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20);

/** Thêm nhanh một đơn vị vào danh mục ngay trong form hàng hoá; xong thì chọn luôn đơn vị vừa tạo. */
export function NewUnitDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (code: string) => void }) {
  const [name, setName] = useState(""), [code, setCode] = useState(""), [touched, setTouched] = useState(false), [weight, setWeight] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const shownCode = touched ? code : unitCodeOf(name);
  const save = async () => {
    setBusy(true); setErr("");
    try { const u = await post<{ code: string; name: string }>("/units", { code: shownCode, name: name.trim(), isWeight: weight }, { silent: true }); toast(`Đã thêm đơn vị "${u.name}"`, "ok"); onCreated(u.code); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Không thêm được đơn vị"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={440} title="Thêm đơn vị mới" footer={<><Button label="Bỏ qua" onClick={onClose} /><Button label="Thêm đơn vị" variant="primary" isLoading={busy} isDisabled={!name.trim() || !shownCode} onClick={() => void save()} /></>}>
      <TextInput label="Tên hiển thị" hasAutoFocus value={name} onChange={setName} placeholder="vd: lạng, chục, bịch" />
      <TextInput label="Mã đơn vị" value={shownCode} onChange={(v: string) => { setTouched(true); setCode(v); }} description="Tự sinh từ tên (không dấu); không đổi được sau khi dùng" status={err ? { type: "error", message: err } : undefined} />
      <Switch label="Là đơn vị cân (kg, lạng, g…)" value={weight} onChange={setWeight} />
    </Modal>
  );
}

/** Tạo nhanh một nhóm hàng ngay trong form hàng hoá; xong thì chọn luôn nhóm vừa tạo. */
function NewGroupDialog({ groups, onClose, onCreated }: { groups: Group[]; onClose: () => void; onCreated: (g: Group) => void }) {
  const [name, setName] = useState(""), [parent, setParent] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { const g = await post<Group>("/product-groups", { name: name.trim(), parentId: parent ? Number(parent) : null }, { silent: true }); toast(`Đã tạo nhóm "${g.name}"`, "ok"); onCreated(g); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Không tạo được nhóm"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={440} title="Tạo nhóm hàng mới" footer={<><Button label="Bỏ qua" onClick={onClose} /><Button label="Tạo nhóm" variant="primary" isLoading={busy} isDisabled={!name.trim()} onClick={() => void save()} /></>}>
      <TextInput label="Tên nhóm" value={name} onChange={setName} placeholder="vd: Trái cây nhập khẩu" status={err ? { type: "error", message: err } : undefined} />
      <Selector label="Thuộc nhóm (không bắt buộc)" hasClear value={parent} onChange={setParent} placeholder="Nhóm gốc" options={groups.filter((g) => !g.parentId).map((g) => ({ value: String(g.id), label: g.name }))} />
    </Modal>
  );
}

export function ProductForm({ p, mode, kind: kind0, groups: groups0, locations, defVatBp, onClose, onSaved, onSavedMore, onManageGroups, onGroupCreated, onCopy, onToggle, onMerge }: {
  p: Product | null; mode: "new" | "edit"; kind?: "goods" | "service"; groups: Group[]; locations: { id: number; name: string }[]; defVatBp: number;
  onClose: () => void; onSaved: (id?: number) => void; onManageGroups: () => void; onGroupCreated?: () => void;
  /** "Lưu và thêm tiếp" (chỉ form thêm mới): đã lưu một hàng, form trống lại để nhập hàng sau (màn danh sách tải lại ngầm). */
  onSavedMore?: (id?: number) => void;
  /** Hành động trên hàng đang sửa (chân form): sao chép, ngừng bán / bán lại, gộp mã trùng. */
  onCopy?: () => void; onToggle?: () => void; onMerge?: () => void;
}) {
  const narrow = useNarrow();
  const unitCat = useUnitCatalog();
  const [newUnitFor, setNewUnitFor] = useState<null | "base" | number>(null);
  const [added, setAdded] = useState<Group[]>([]), [newGroup, setNewGroup] = useState(false);
  const groups = [...groups0, ...added.filter((a) => !groups0.some((g) => g.id === a.id))];
  const kind = p?.kind ?? kind0 ?? "goods";
  const service = kind === "service";
  const [f, setF] = useState({
    name: p?.name ?? "", sku: p?.sku ?? "", groupId: p?.groupId ? String(p.groupId) : "", origin: p?.origin ?? "", baseUnit: p?.baseUnit ?? (service ? "lan" : "kg"),
    barcode: p?.barcode ?? "", shelf: p?.shelfLifeDays ?? (undefined as number | undefined), minStock: p?.minStockMilli != null ? p.minStockMilli / 1000 : (undefined as number | undefined),
    vat: p?.vatRateBp == null ? "" : String(p.vatRateBp), loc: p?.defaultLocationId ? String(p.defaultLocationId) : "", byWeight: !!p?.sellByWeight, active: p?.active !== false,
    description: p?.description ?? "", price: undefined as number | undefined,
  });
  const [units, setUnits] = useState<UnitRow[]>((p?.units ?? []).filter((u) => u.unit !== p?.baseUnit).map((u) => ({ unit: u.unit, factor: u.factorMilli / 1000, barcode: u.barcode ?? "" })));
  const [tab, setTab] = useState("info");
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [locked, setLocked] = useState(false);
  const [round, setRound] = useState(0); // tăng sau mỗi lần "Lưu và thêm tiếp" → ô Tên nhận con trỏ
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: "" })); };
  useEffect(() => {
    if (p) get(`/products/${p.id}/impact`, undefined, { silent: true }).then((r: any) => setLocked((r.deleteBlockedBy ?? []).length > 0)).catch(() => {});
  }, [p?.id]); // eslint-disable-line

  const save = async (more = false) => {
    if (busy) return;
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Nhập tên hàng";
    if (!f.sku.trim() && p) e.sku = "Nhập mã hàng";
    if (Object.keys(e).length) { setErrs(e); return; }
    setBusy(true);
    const sku = f.sku.trim() || `${service ? "DV" : "SP"}${Date.now().toString(36).toUpperCase()}`;
    const body: any = {
      sku, name: f.name.trim(), baseUnit: f.baseUnit, kind, sellByWeight: service ? false : f.byWeight, active: f.active,
      groupId: f.groupId ? Number(f.groupId) : null, origin: f.origin.trim() || null, barcode: f.barcode.trim() || null,
      shelfLifeDays: service ? null : f.shelf ?? null, minStockMilli: service ? 0 : Math.round((f.minStock ?? 0) * 1000),
      vatRateBp: f.vat === "" ? null : Number(f.vat), defaultLocationId: service || !f.loc ? null : Number(f.loc), description: f.description.trim() || null,
      units: [{ unit: f.baseUnit, factorMilli: 1000 }, ...(service ? [] : units.filter((u) => u.unit && Number(u.factor) > 0).map((u) => ({ unit: u.unit, factorMilli: Math.round(Number(u.factor) * 1000), ...(u.barcode ? { barcode: u.barcode } : {}) })))],
    };
    try {
      let id = p?.id;
      if (p) await put(`/products/${p.id}`, { ...body, version: p.version }, { silent: true });
      else {
        const r: any = await post("/products", body, { silent: true });
        id = r.id;
        if (service && f.price) await post("/prices/bulk", { priceListId: (await get("/price-lists").then((x) => items<any>(x).find((l) => l.kind === "base" && l.active && (l.channel === "all" || l.channel === "pos"))))?.id, items: [{ productId: id, unitPrice: f.price }], note: "Giá dịch vụ khi tạo" }, { silent: true }).catch(() => toast("Đã tạo dịch vụ nhưng chưa đặt được giá — vào Giá để đặt", "info"));
      }
      toast(`${service ? "Đã lưu dịch vụ" : "Đã lưu hàng hoá"} “${body.name}”`, "ok");
      if (more && !p) {
        // giữ nhóm, đơn vị chính, thuế, vị trí, bán theo cân, xuất xứ; xoá phần riêng của từng hàng
        setF((x) => ({ ...x, name: "", sku: "", barcode: "", description: "", price: undefined, shelf: x.shelf, minStock: undefined }));
        setUnits((us) => us.map((u) => ({ ...u, barcode: "" })));
        setErrs({});
        setRound((n) => n + 1);
        (onSavedMore ?? onSaved)(id);
      } else onSaved(id);
    } catch (x) {
      if (x instanceof ApiError) {
        const fields = (x.details?.fields ?? {}) as Record<string, string>;
        const m: Record<string, string> = { ...fields };
        if (x.code === "duplicate") { m.sku = "Mã hàng hoặc mã vạch đã tồn tại"; }
        if (Object.keys(m).length) setErrs(m); else toast(x.message, "error");
      } else toast("Không lưu được", "error");
    } finally { setBusy(false); }
  };

  const title = service ? (p ? `Sửa dịch vụ · ${p.sku}` : "Thêm dịch vụ") : p ? `Sửa hàng hoá · ${p.sku}` : "Thêm hàng hoá";
  const withNew = (o: { value: string; label: string }[]) => [...o, { value: NEW_UNIT, label: "+ Thêm đơn vị mới…" }];
  const baseOpts = withNew(unitCat.options(f.baseUnit));
  const pickBase = (v: string) => (v === NEW_UNIT ? setNewUnitFor("base") : set("baseUnit", v));
  const pickRow = (i: number, v: string) => (v === NEW_UNIT ? setNewUnitFor(i) : setUnits(units.map((x, j) => (j === i ? { ...x, unit: v } : x))));
  const onUnitCreated = async (code: string) => {
    await unitCat.reload();
    if (newUnitFor === "base") set("baseUnit", code); else if (newUnitFor != null) setUnits((us) => us.map((x, j) => (j === newUnitFor ? { ...x, unit: code } : x)));
    setNewUnitFor(null);
  };
  return (
    <SideSheet onClose={onClose} width={service ? 560 : 760} title={title} subtitle={p ? `Phiên bản dữ liệu v${p.version}` : "Để trống mã hàng: hệ thống tự sinh"}
      footer={<>
        {p && onCopy ? <Button variant="ghost" label="Sao chép" icon={<Icon icon={Copy} />} onClick={onCopy} /> : null}
        {p && !service && onMerge ? <Button variant="ghost" label="Gộp mã trùng" icon={<Icon icon={Merge} />} onClick={onMerge} /> : null}
        {p && onToggle ? <Button variant="ghost" label={p.active === false ? "Cho bán lại" : "Ngừng bán"} icon={<Icon icon={p.active === false ? RotateCcw : Ban} />} onClick={onToggle} /> : null}
        <Button label="Bỏ qua" onClick={onClose} />
        {!p && onSavedMore ? <Button label="Lưu và thêm tiếp" isDisabled={busy} onClick={() => void save(true)} /> : null}
        <Button label="Lưu" variant="primary" isLoading={busy} onClick={() => void save()} /></>}>
      {p && !service ? <TabList value={tab} onChange={setTab} hasDivider><Tab value="info" label="Thông tin" /><Tab value="online" label="Bán online" /></TabList> : null}
      {tab === "online" && p ? <ProductOnline productId={p.id} /> : <>
        {Object.values(errs).some(Boolean) && mode === "edit" && errs.version ? <Banner status="error" title="Chưa lưu được" description={errs.version} container="section" collapsible={false} /> : null}
        <EnterToSave onEnter={() => void save()} className="contents">
        <Grid columns={{ minWidth: 220 }} gap={3}>
          <TextInput key={round} hasAutoFocus={round > 0} label={service ? "Tên dịch vụ (bắt buộc)" : "Tên hàng (bắt buộc)"} value={f.name} onChange={(v: string) => set("name", v)} status={errs.name ? { type: "error", message: errs.name } : undefined} />
          <TextInput label="Mã hàng (SKU)" value={f.sku} onChange={(v: string) => set("sku", v)} placeholder="Để trống: tự sinh" status={errs.sku ? { type: "error", message: errs.sku } : undefined} />
          <Selector label="Nhóm hàng" hasClear hasSearch value={f.groupId || null} onChange={(v: string | null) => (v === NEW_GROUP ? setNewGroup(true) : set("groupId", v ?? ""))} options={[...groupOptions(groups), { value: NEW_GROUP, label: "+ Tạo nhóm mới" }]} placeholder="Chưa phân nhóm" />
          <Selector label="Đơn vị chính" value={f.baseUnit} onChange={pickBase} isDisabled={locked} disabledMessage="Đơn vị chính bị khoá khi hàng đã có lô hoặc chứng từ — hãy thêm đơn vị quy đổi" options={baseOpts} />
          {!service ? <TextInput label="Xuất xứ" value={f.origin} onChange={(v: string) => set("origin", v)} /> : null}
          <TextInput label="Mã vạch" value={f.barcode} onChange={(v: string) => set("barcode", v)} placeholder="Quét hoặc để trống" status={errs.barcode ? { type: "error", message: errs.barcode } : undefined} />
          {!service ? <NumberInput label="Hạn dùng mặc định (ngày)" hasClear value={f.shelf} onChange={(v: number | null) => set("shelf", v ?? undefined)} /> : null}
          {!service ? <NumberInput label={`Tồn tối thiểu (${unitLabel(f.baseUnit)})`} hasClear value={f.minStock} onChange={(v: number | null) => set("minStock", v ?? undefined)} /> : null}
          <Selector label="Thuế GTGT" value={f.vat} onChange={(v: string) => set("vat", v)} options={VAT.map((o) => (o.value === "" ? { ...o, label: `Theo mặc định (${defVatBp / 100}%)` } : o))} />
          {!service ? <Selector label="Vị trí mặc định" hasClear value={f.loc || null} onChange={(v: string | null) => set("loc", v ?? "")} options={locations.map((l) => ({ value: String(l.id), label: l.name }))} /> : null}
          {service && !p ? <MoneyBox label="Giá bán (₫)" hasClear allowEmpty value={f.price} onChange={(v: number | null) => set("price", v ?? undefined)} /> : null}
        </Grid>
        </EnterToSave>
        <HStack gap={6} wrap="wrap">
          {!service ? <Switch label="Bán theo cân" value={f.byWeight} onChange={(v: boolean) => set("byWeight", v)} /> : null}
          <Switch label="Đang bán" value={f.active} onChange={(v: boolean) => set("active", v)} />
        </HStack>
        {service ? <Banner status="info" title="Dịch vụ không có tồn kho" description="Ẩn tồn kho, giá vốn, lô – HSD, vị trí, tem. Dùng cho phí giao hàng, túi, công cắt gọt." container="section" collapsible={false} />
          : <Banner status="info" title="Tồn đầu kỳ nhập qua phiếu nhập" description="Biểu mẫu này không có ô tồn kho / giá vốn. Muốn có tồn đầu, tạo phiếu nhập hoặc phiếu kiểm kê." container="section" collapsible={false} />}
        {!service ? (
          <Fold narrow={narrow} title={`Đơn vị quy đổi${units.length ? ` (${units.length})` : ""}`} open={units.length > 0}>
          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center">{narrow ? <Text type="supporting">Đơn vị bán khác đơn vị chính</Text> : <Heading level={4}>Đơn vị quy đổi</Heading>}<Button size="sm" label="Thêm đơn vị" icon={<Icon icon={Plus} />} onClick={() => setUnits([...units, { unit: unitCat.units.find((x) => x.active && x.code !== f.baseUnit && !units.some((r) => r.unit === x.code))?.code ?? "thung", factor: undefined, barcode: "" }])} /></HStack>
            {units.map((u, i) => (
              <HStack key={i} gap={2} vAlign="end" wrap="wrap">
                <Selector label="Đơn vị" value={u.unit} onChange={(v: string) => pickRow(i, v)} options={withNew(unitCat.options(u.unit).filter((o) => o.value !== f.baseUnit))} />
                <NumberInput label={`1 ${unitLabel(u.unit)} = ? ${unitLabel(f.baseUnit)}`} value={u.factor} onChange={(v: number | undefined) => setUnits(units.map((x, j) => (j === i ? { ...x, factor: v } : x)))} />
                <TextInput label="Mã vạch đơn vị" value={u.barcode} onChange={(v: string) => setUnits(units.map((x, j) => (j === i ? { ...x, barcode: v } : x)))} />
                <IconButton label="Xoá đơn vị" icon={<Icon icon={Trash2} />} variant="ghost" onClick={() => setUnits(units.filter((_, j) => j !== i))} />
              </HStack>
            ))}
            {(() => {
              const u = units.find((x) => x.unit && Number(x.factor) > 0);
              return u ? <Text type="supporting">{`Ví dụ: 1 ${unitLabel(u.unit)} = ${Number(u.factor)} ${unitLabel(f.baseUnit)} → bán 3 ${unitLabel(u.unit)} trừ ${Math.round(3 * Number(u.factor) * 1000) / 1000} ${unitLabel(f.baseUnit)} khỏi kho.`}</Text>
                : <Text type="supporting">Ví dụ: 1 thùng = 10 kg → nhập 2 thùng được 20 kg trong kho.</Text>;
            })()}
          </VStack>
          </Fold>
        ) : null}
        <Fold narrow={narrow} title="Mô tả" open={!!f.description}><TextArea label="Mô tả" value={f.description} onChange={(v: string) => set("description", v)} /></Fold>
        <Button variant="ghost" label="Quản lý nhóm hàng…" onClick={onManageGroups} />
      </>}
      {newUnitFor != null ? <NewUnitDialog onClose={() => setNewUnitFor(null)} onCreated={(c) => void onUnitCreated(c)} /> : null}
      {newGroup ? <NewGroupDialog groups={groups} onClose={() => setNewGroup(false)} onCreated={(g) => { setAdded((x) => [...x, g]); set("groupId", String(g.id)); setNewGroup(false); onGroupCreated?.(); }} /> : null}
    </SideSheet>
  );
}
