// Quản lý đơn mẫu của khách sỉ: danh sách (hồ sơ khách → tab "Đơn mẫu", và trong "Đặt theo mẫu" ở màn tạo đơn),
// sửa mẫu (tên, ghi chú, dòng hàng + số lượng mặc định), lưu mẫu từ đơn đang soạn hoặc từ đơn cũ.
import { useEffect, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Table, pixel, type TableColumn } from "@astryxdesign/core/Table";
import { ClipboardList, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { get, items } from "../../../api";
import { fmtDateTime, fmtDay, num, unitLabel } from "../../../format";
import { toast } from "../../../components/toast";
import { useAsync } from "../../../components/ui";
import { ProductPicker } from "../../../components/pickers";
import { SkeletonRows } from "../../../components/skeleton";
import { useCan } from "../../../store";
import { productsByIds } from "../../b2b/OrderLines";
import { FormDialog, HStack, VStack, useNarrow } from "../kit";
import { tplApi, type TplSummary } from "./templates";
import type { FLine } from "./model";

type ELine = { productId: number; name: string; sku?: string | null; baseUnit: string; units: string[]; unit: string; defaultQty: number | null; productActive: boolean };

const errMsg = (e: unknown, d: string) => (e as Error)?.message || d;

/** Sửa / tạo mẫu: tên, ghi chú, dòng hàng (đơn vị + số lượng mặc định, trống = nhân viên gõ khi đặt). */
export function TemplateEditor({ customerId, id, init, onClose, onSaved }: {
  customerId: string; id?: number; init?: { name?: string; lines: ELine[] }; onClose: () => void; onSaved: (id: number) => void;
}) {
  const [name, setName] = useState(init?.name ?? "");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<ELine[]>(init?.lines ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(!!id);
  useEffect(() => {
    if (!id) return;
    (async () => {
      const t = await tplApi.get(customerId, id);
      const pm = await productsByIds(t.lines.map((l) => l.productId));
      setName(t.name); setNote(t.note ?? "");
      setLines(t.lines.map((l) => ({ productId: l.productId, name: l.name, sku: l.sku, baseUnit: l.baseUnit, units: (pm.get(l.productId)?.units ?? []).map((u) => u.unit).filter((u) => u !== l.baseUnit), unit: l.unit, defaultQty: l.defaultQty, productActive: l.productActive })));
    })().catch((e) => setErr(errMsg(e, "Không tải được mẫu"))).finally(() => setLoading(false));
  }, [customerId, id]);
  const setLine = (i: number, p: Partial<ELine>) => setLines((a) => a.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const add = (p: any) => {
    if (!p) return;
    if (lines.some((l) => l.productId === p.id)) { toast(`${p.name} đã có trong mẫu`, "info"); return; }
    setLines((a) => [...a, { productId: p.id, name: p.name, sku: p.sku, baseUnit: p.baseUnit, units: (p.units ?? []).map((u: any) => u.unit).filter((u: string) => u !== p.baseUnit), unit: p.baseUnit, defaultQty: null, productActive: true }]);
  };
  const dead = lines.filter((l) => !l.productActive).length;
  const save = async () => {
    const live = lines.filter((l) => l.productActive);
    if (!name.trim()) { setErr("Đặt tên cho mẫu"); return; }
    if (!live.length) { setErr("Mẫu cần ít nhất một mặt hàng đang bán"); return; }
    setBusy(true); setErr("");
    const body = { name: name.trim(), note: note.trim() || null, lines: live.map((l) => ({ productId: l.productId, unit: l.unit, defaultQty: l.defaultQty || null })) };
    try {
      const t = id ? await tplApi.update(customerId, id, body) : await tplApi.create(customerId, body);
      toast(id ? `Đã lưu mẫu “${t.name}”` : `Đã tạo mẫu “${t.name}” (${t.lines.length} hàng)`, "ok");
      onSaved(t.id);
    } catch (e) { setErr(errMsg(e, "Không lưu được mẫu")); } finally { setBusy(false); }
  };
  return (
    <FormDialog title={id ? "Sửa đơn mẫu" : "Tạo đơn mẫu"} subtitle="Các hàng khách hay đặt. Số lượng mặc định để trống thì khi đặt sẽ gõ từng chi nhánh." onClose={onClose} tall width={720}
      footer={<HStack gap={2} justify="between" align="center" wrap="wrap"><Text type="supporting" size="sm">{lines.length} hàng</Text><HStack gap={2}><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Lưu mẫu" variant="primary" isLoading={busy} onClick={save} /></HStack></HStack>}>
      <VStack gap={3}>
        {err ? <Banner status="error" title={err} collapsible={false} /> : null}
        <HStack gap={2} wrap="wrap">
          <TextInput label="Tên mẫu" value={name} onChange={setName} placeholder="VD: Đơn hằng ngày, Đơn cuối tuần" width={280} isRequired />
          <TextInput label="Ghi chú" value={note} onChange={setNote} placeholder="Không bắt buộc" width={300} />
        </HStack>
        {dead ? <Banner status="warning" title={`${dead} hàng đã ngừng bán`} description="Các dòng này sẽ bị bỏ khi lưu mẫu và không xuất hiện khi đặt." collapsible={false} /> : null}
        <ProductPicker label="Thêm hàng vào mẫu" clearOnSelect showPrice={false} onChange={add} width="100%" />
        {loading ? <SkeletonRows rows={4} height={36} label="Đang tải mẫu" /> : !lines.length ? <Text type="supporting">Chưa có hàng. Tìm và thêm hàng ở ô phía trên.</Text> : (
          <Table<ELine & { k: number }> idKey="k" density="compact" data={lines.map((l, k) => ({ ...l, k }))} columns={[
            { key: "name", header: "Hàng hoá", renderCell: (l) => <VStack gap={0}><Text weight="medium">{l.name}</Text><Text type="supporting" size="sm">{[l.sku, l.productActive ? null : "ngừng bán — sẽ bỏ"].filter(Boolean).join(" · ") || " "}</Text></VStack> },
            { key: "unit", header: "ĐVT", width: pixel(112), renderCell: (l) => l.units.length ? <Selector label={`Đơn vị ${l.name}`} isLabelHidden size="sm" value={l.unit} onChange={(v) => setLine(l.k, { unit: v })} options={[l.baseUnit, ...l.units].filter((u, i, a) => a.indexOf(u) === i).map((u) => ({ value: u, label: unitLabel(u) }))} width={100} /> : <Text>{unitLabel(l.unit)}</Text> },
            { key: "q", header: "SL mặc định", width: pixel(128), renderCell: (l) => <NumberInput label={`Số lượng mặc định ${l.name}`} isLabelHidden size="sm" value={l.defaultQty ?? undefined} min={0} step={0.5} placeholder="Trống" hasClear onChange={(v: number | null) => setLine(l.k, { defaultQty: v && v > 0 ? v : null })} width={110} /> },
            { key: "x", header: "", align: "end", width: pixel(48), renderCell: (l) => <IconButton label={`Bỏ ${l.name}`} tooltip="Bỏ khỏi mẫu" icon={<Icon icon={Trash2} />} size="sm" variant="ghost" onClick={() => setLines((a) => a.filter((_, k) => k !== l.k))} /> },
          ]} />
        )}
      </VStack>
    </FormDialog>
  );
}

/** Lưu các dòng đang soạn (một tab đơn) thành mẫu mới; tuỳ chọn giữ số lượng đang nhập làm số lượng mặc định. */
export function SaveAsTemplate({ customerId, lines, onClose, onSaved }: { customerId: string; lines: FLine[]; onClose: () => void; onSaved?: (id: number) => void }) {
  const [name, setName] = useState("");
  const [withQty, setWithQty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // dòng bảng chưa nhập số lượng không đưa vào mẫu (bảng toàn bộ hàng có hàng nghìn dòng)
  const src = lines.filter((l) => l.qty > 0 || !l.fromSheet);
  const save = async () => {
    if (!name.trim()) { setErr("Đặt tên cho mẫu"); return; }
    setBusy(true); setErr("");
    try {
      const t = await tplApi.create(customerId, { name: name.trim(), lines: src.map((l) => ({ productId: l.product.id, unit: l.unit, defaultQty: withQty && l.qty > 0 ? l.qty : null })) });
      toast(`Đã lưu mẫu “${t.name}” (${t.lines.length} hàng)`, "ok");
      onSaved?.(t.id); onClose();
    } catch (e) { setErr(errMsg(e, "Không lưu được mẫu")); } finally { setBusy(false); }
  };
  return (
    <FormDialog title="Lưu thành đơn mẫu" subtitle={`${src.length} hàng của đơn đang soạn`} onClose={onClose} width={480}
      footer={<HStack gap={2} justify="end"><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Lưu mẫu" variant="primary" isLoading={busy} isDisabled={!src.length} onClick={save} /></HStack>}>
      <VStack gap={3}>
        {err ? <Banner status="error" title={err} collapsible={false} /> : null}
        {!src.length ? <Text type="supporting">Đơn chưa có hàng để lưu thành mẫu.</Text> : null}
        <TextInput label="Tên mẫu" value={name} onChange={setName} placeholder="VD: Đơn hằng ngày" width="100%" isRequired />
        <CheckboxInput label="Giữ số lượng đang nhập làm số lượng mặc định" description="Bỏ chọn: khi đặt theo mẫu, ô số lượng để trống." value={withQty} onChange={setWithQty} />
      </VStack>
    </FormDialog>
  );
}

/** Lưu mẫu từ một đơn sỉ cũ của khách (chọn trong 20 đơn gần nhất). */
function FromOrder({ customerId, onClose, onSaved }: { customerId: string; onClose: () => void; onSaved: (id: number) => void }) {
  const orders = useAsync(() => get("/b2b/orders", { customerId, limit: 20 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), [customerId]);
  const [oid, setOid] = useState("");
  const [name, setName] = useState("");
  const [withQty, setWithQty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    if (!oid) { setErr("Chọn đơn"); return; }
    if (!name.trim()) { setErr("Đặt tên cho mẫu"); return; }
    setBusy(true); setErr("");
    try {
      const t = await tplApi.create(customerId, { name: name.trim(), fromOrderId: Number(oid), withQty });
      toast(`Đã lưu mẫu “${t.name}” (${t.lines.length} hàng${t.skipped ? `, bỏ ${t.skipped} hàng ngừng bán` : ""})`, "ok");
      onSaved(t.id);
    } catch (e) { setErr(errMsg(e, "Không lưu được mẫu")); } finally { setBusy(false); }
  };
  return (
    <FormDialog title="Lưu mẫu từ đơn cũ" onClose={onClose} width={520}
      footer={<HStack gap={2} justify="end"><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Lưu mẫu" variant="primary" isLoading={busy} onClick={save} /></HStack>}>
      <VStack gap={3}>
        {err ? <Banner status="error" title={err} collapsible={false} /> : null}
        <Selector label="Đơn cũ" value={oid} onChange={(v) => { setOid(v); const o = (orders.data ?? []).find((x) => String(x.id) === v); if (o && !name) setName(`Theo đơn ${o.code}`); }} placeholder={orders.loading ? "Đang tải…" : "Chọn đơn"} width="100%"
          options={(orders.data ?? []).map((o) => ({ value: String(o.id), label: `${o.code} · ${o.addressLabel ?? ""} · giao ${fmtDay(o.deliveryDate)}` }))} />
        <TextInput label="Tên mẫu" value={name} onChange={setName} width="100%" isRequired />
        <CheckboxInput label="Giữ số lượng của đơn làm số lượng mặc định" value={withQty} onChange={setWithQty} />
      </VStack>
    </FormDialog>
  );
}

/**
 * Danh sách đơn mẫu của một khách: tạo / sửa / tắt / xoá, lưu từ đơn cũ. `onUse` (màn tạo đơn) hiện nút "Đặt theo mẫu này".
 * Quyền: xem với b2b.view; sửa với b2b.write.
 */
export function TemplateList({ customerId, onUse, onChanged }: { customerId: string; onUse?: (t: TplSummary) => void; onChanged?: () => void }) {
  const can = useCan();
  const nho = useNarrow();
  const w = can("b2b.write");
  const [ver, setVer] = useState(0);
  const r = useAsync(() => tplApi.list(customerId, true), [customerId, ver]);
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [cu, setCu] = useState(false);
  const [xoa, setXoa] = useState<TplSummary | null>(null);
  const reload = () => { setVer((v) => v + 1); onChanged?.(); };
  const list = r.data ?? [];
  const toggle = async (t: TplSummary) => {
    try { await tplApi.update(customerId, t.id, { active: !t.active }); toast(t.active ? `Đã tắt mẫu “${t.name}”` : `Đã bật mẫu “${t.name}”`, "ok"); reload(); }
    catch (e) { toast(errMsg(e, "Không đổi được mẫu"), "error"); }
  };
  const remove = async () => {
    if (!xoa) return;
    try { await tplApi.remove(customerId, xoa.id); toast(`Đã xoá mẫu “${xoa.name}”`, "ok"); setXoa(null); reload(); }
    catch (e) { toast(errMsg(e, "Không xoá được mẫu"), "error"); }
  };
  const cols: TableColumn<TplSummary>[] = [
    { key: "name", header: "Tên mẫu", renderCell: (t) => <VStack gap={0}><HStack gap={2} align="center" wrap="wrap"><Text weight="medium">{t.name}</Text>{t.active ? null : <Badge label="Đã tắt" variant="warning" />}</HStack>{t.note || nho ? <Text type="supporting" size="sm">{[nho ? `${t.lineCount ?? 0} hàng` : null, t.note].filter(Boolean).join(" · ")}</Text> : null}</VStack> },
    ...(nho ? [] : [
      { key: "lineCount", header: "Số hàng", align: "end", width: pixel(90), renderCell: (t: TplSummary) => <Text hasTabularNumbers>{num(t.lineCount ?? 0)}</Text> } as TableColumn<TplSummary>,
      { key: "updatedAt", header: "Cập nhật", width: pixel(220), renderCell: (t: TplSummary) => <Text type="supporting" size="sm">{fmtDateTime(t.updatedAt)}{t.createdByName ? ` · ${t.createdByName}` : ""}</Text> } as TableColumn<TplSummary>,
    ]),
    { key: "act", header: "", align: "end", width: pixel(onUse ? (nho ? 150 : 250) : nho ? 96 : 210), renderCell: (t) => (
      <HStack gap={1} justify="end">
        {onUse && t.active ? <Button label={nho ? "Dùng" : "Đặt theo mẫu này"} size="sm" variant="primary" onClick={() => onUse(t)} /> : null}
        {w ? (nho ? <IconButton label={`Sửa mẫu ${t.name}`} tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" onClick={() => setEdit(t.id)} /> : <Button label="Sửa" size="sm" variant="ghost" icon={<Icon icon={Pencil} />} onClick={() => setEdit(t.id)} />) : null}
        {w && !onUse && !nho ? <Button label={t.active ? "Tắt" : "Bật"} size="sm" variant="ghost" onClick={() => toggle(t)} /> : null}
        {w ? <IconButton label={`Xoá mẫu ${t.name}`} tooltip="Xoá" icon={<Icon icon={Trash2} />} size="sm" variant="ghost" onClick={() => setXoa(t)} /> : null}
      </HStack>
    ) },
  ];
  return (
    <VStack gap={3}>
      <HStack justify="between" align="center" wrap="wrap" gap={2}>
        <Text type="supporting">Mẫu dùng chung cho mọi chi nhánh của khách. Khi đặt: chọn mẫu và nhiều chi nhánh, dòng để trống tự bỏ.</Text>
        {w ? <HStack gap={2}><Button label="Từ đơn cũ" size="sm" icon={<Icon icon={Copy} />} onClick={() => setCu(true)} /><Button label="Tạo mẫu" size="sm" variant={list.length ? "secondary" : "primary"} icon={<Icon icon={Plus} />} onClick={() => setEdit("new")} /></HStack> : null}
      </HStack>
      {r.loading && !r.data ? <SkeletonRows rows={3} height={36} label="Đang tải đơn mẫu" />
        : !list.length ? <EmptyState isCompact icon={<Icon icon={ClipboardList} size="lg" />} title="Chưa có đơn mẫu" description="Tạo mẫu gồm các hàng khách hay đặt để đặt nhanh cho nhiều chi nhánh một lượt." />
        : <Table<TplSummary> data={list} columns={cols} idKey="id" density="compact" hasHover />}
      {edit !== null ? <TemplateEditor customerId={customerId} id={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} /> : null}
      {cu ? <FromOrder customerId={customerId} onClose={() => setCu(false)} onSaved={() => { setCu(false); reload(); }} /> : null}
      {xoa ? (
        <FormDialog title={`Xoá mẫu “${xoa.name}”?`} onClose={() => setXoa(null)} width={440}
          footer={<HStack gap={2} justify="end"><Button label="Giữ lại" variant="ghost" onClick={() => setXoa(null)} /><Button label="Xoá mẫu" variant="destructive" onClick={remove} /></HStack>}>
          <Text>Đơn đã đặt theo mẫu không bị ảnh hưởng. Muốn tạm ngừng dùng thì bấm “Tắt” thay vì xoá.</Text>
        </FormDialog>
      ) : null}
    </VStack>
  );
}
