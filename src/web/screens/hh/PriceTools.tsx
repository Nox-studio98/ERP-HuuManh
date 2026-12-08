// Công cụ phụ của màn Thiết lập giá: đặt giá theo công thức, thêm cả nhóm hàng, nhập file Excel.
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Popover } from "@astryxdesign/core/Popover";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Icon } from "@astryxdesign/core/Icon";
import { Calculator, Download } from "lucide-react";
import { ApiError, post, upload } from "../../api";
import { toast } from "../../components/toast";
import { downloadFile } from "../../download";
import { Modal, vnd, type Group } from "./kit";
import { groupOptions } from "./ProductForm";
import type { PriceList } from "./PriceListDialog";
import { MoneyBox } from "../../components/money-box";

const ROUND = [{ value: "0", label: "Không làm tròn" }, { value: "10", label: "Chục" }, { value: "100", label: "Trăm" }, { value: "1000", label: "Nghìn" }, { value: "5000", label: "5 nghìn" }, { value: "10000", label: "Chục nghìn" }];

const skipText = (sk: any[]) => (sk?.length ? ` Bỏ qua ${sk.length} giá vì thấp hơn biên lãi tối thiểu.` : "");

/** "Đặt giá theo công thức": Giá mới = [Giá hiện tại | Giá vốn | Giá nhập cuối | bảng giá khác] ± số tiền / %. */
export function FormulaDialog({ list, lists, canCost, pageProductIds, onlyProducts, onClose, onDone }: { list: PriceList; lists: PriceList[]; canCost: boolean; pageProductIds: number[]; /** chỉ áp cho các hàng này (công thức tại ô) */ onlyProducts?: number[]; onClose: () => void; onDone: () => void }) {
  const [base, setBase] = useState("current"), [sign, setSign] = useState("+"), [unit, setUnit] = useState("pct"), [amount, setAmount] = useState(10), [round, setRound] = useState("0");
  const [all, setAll] = useState(!onlyProducts), [busy, setBusy] = useState(false), [pv, setPv] = useState<{ count: number; items: any[] } | null>(null), [err, setErr] = useState<string | null>(null);
  const spec = () => ({ base: base === "current" || base === "cost" || base === "last_cost" ? base : "list", ...(/^\d+$/.test(base) ? { baseListId: Number(base) } : {}), sign, amount: amount || 0, unit, roundTo: Number(round), roundMode: "nearest" });
  const scopeBody = () => (all ? { allInList: true } : { productIds: onlyProducts ?? pageProductIds });
  useEffect(() => {
    setErr(null);
    const t = setTimeout(() => post("/price-lists/" + list.id + "/formula-set", { spec: spec(), ...scopeBody(), preview: true }, { silent: true }).then(setPv).catch((e) => { setPv(null); setErr(e instanceof ApiError ? e.message : "Không xem trước được"); }), 300);
    return () => clearTimeout(t);
  }, [base, sign, unit, amount, round, all]); // eslint-disable-line
  const run = async () => {
    setBusy(true);
    try {
      const r: any = await post(`/price-lists/${list.id}/formula-set`, { spec: spec(), ...scopeBody() }, { silent: true });
      toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : `Đã đặt ${r.applied} giá theo công thức.${skipText(r.skipped)}`, "ok");
      onDone();
    } catch (e) { setErr(e instanceof ApiError ? (e.code === "below_min_margin" ? "Có giá thấp hơn biên lãi tối thiểu" : e.message) : "Không áp dụng được"); } finally { setBusy(false); }
  };
  const opts = [{ value: "current", label: "Giá hiện tại" }, ...(canCost ? [{ value: "cost", label: "Giá vốn" }, { value: "last_cost", label: "Giá nhập cuối" }] : []), ...lists.filter((l) => l.id !== list.id).map((l) => ({ value: String(l.id), label: l.name }))];
  const first = pv?.items?.[0];
  return (
    <Modal onClose={onClose} width={560} title="Đặt giá theo công thức" subtitle={`Bảng giá: ${list.name}`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Lưu" isLoading={busy} isDisabled={!pv?.count} onClick={run} /></>}>
      <HStack gap={2} vAlign="end" wrap="wrap">
        <Text>Giá mới {first ? <Text weight="semibold" as="span">{`[${vnd(first.unitPrice)}]`}</Text> : null} =</Text>
        <Selector label="Nền công thức" isLabelHidden value={base} onChange={(v: string) => setBase(v)} options={opts} />
        <SegmentedControl label="Cộng hay trừ" value={sign} onChange={setSign}><SegmentedControlItem value="+" label="+" /><SegmentedControlItem value="-" label="−" /></SegmentedControl>
        {unit === "pct"
          ? <NumberInput label="Số cộng trừ" isLabelHidden width={130} min={0} value={amount} onChange={(v: number) => setAmount(v)} />
          : <MoneyBox label="Số cộng trừ" isLabelHidden width={130} min={0} value={amount} onChange={setAmount} />}
        <SegmentedControl label="Đơn vị" value={unit} onChange={setUnit}><SegmentedControlItem value="vnd" label="VND" /><SegmentedControlItem value="pct" label="%" /></SegmentedControl>
      </HStack>
      <Selector label="Làm tròn đến hàng" value={round} onChange={(v: string) => setRound(v)} options={ROUND} />
      {onlyProducts ? null : <CheckboxInput label={all ? "Áp dụng công thức cho mọi hàng hóa đang có trong bảng giá" : `Chỉ áp dụng cho ${pageProductIds.length} hàng đang hiển thị`} value={all} onChange={setAll} />}
      {err ? <Banner status="error" title={err} container="section" collapsible={false} /> : pv ? <Text type="supporting" size="sm">{pv.count} giá sẽ được đặt{first ? `. Ví dụ: ${vnd(first.basePrice)} → ${vnd(first.unitPrice)}` : ""}. Giá thấp hơn biên lãi tối thiểu bị bỏ qua.</Text> : null}
    </Modal>
  );
}

/** Thêm cả một nhóm hàng vào bảng giá. */
export function GroupAddDialog({ list, groups, onClose, onDone }: { list: PriceList; groups: Group[]; onClose: () => void; onDone: () => void }) {
  const [g, setG] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r: any = await post(`/price-lists/${list.id}/products`, { groupId: Number(g) }, { silent: true });
      toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : `Đã thêm ${r.added} hàng vào bảng giá.${r.existing ? ` ${r.existing} hàng đã có.` : ""}${skipText(r.skipped)}`, "ok");
      onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được", "error"); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={460} title="Thêm nhóm hàng vào bảng giá" subtitle={`Bảng giá: ${list.name}`} footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Thêm vào bảng giá" isLoading={busy} isDisabled={!g} onClick={run} /></>}>
      <Selector label="Nhóm hàng" hasSearch hasClear value={g} onChange={setG} options={groupOptions(groups)} placeholder="Chọn nhóm hàng" />
      <Text type="supporting" size="sm">Hàng đã có giá trong bảng được giữ nguyên. Giá khởi tạo lấy theo công thức của bảng (nếu có), không thì bằng bảng giá chung.</Text>
    </Modal>
  );
}

/** Nhập file Excel: ghi đè giá theo mã hàng; xem trước, báo dòng lỗi. */
export function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null), [pv, setPv] = useState<any>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const pick = async (f: File | File[] | null) => {
    const one = Array.isArray(f) ? f[0] ?? null : f;
    setFile(one); setPv(null); setErr(null);
    if (!one) return;
    setBusy(true);
    try { setPv(await upload("/price-setup/import/preview", one)); } catch (e) { setErr(e instanceof ApiError ? e.message : "Không đọc được file"); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const r: any = await upload("/price-setup/import/commit", file);
      toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : `Đã cập nhật ${r.applied} giá.${r.errors ? ` ${r.errors} dòng lỗi bị bỏ qua.` : ""}${skipText(r.skipped)}`, "ok");
      onDone();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không nhập được"); } finally { setBusy(false); }
  };
  const bad = (pv?.rows ?? []).filter((r: any) => r.errors.length);
  return (
    <Modal onClose={onClose} width={720} title="Nhập bảng giá từ file Excel"
      footer={<><Button label="Đóng" onClick={onClose} /><Button variant="primary" label={pv ? `Ghi ${pv.summary.ok} dòng` : "Ghi giá"} isLoading={busy} isDisabled={!pv || !pv.summary.ok} onClick={commit} /></>}>
      <Text type="supporting">File có cột "Mã hàng" và các cột mang tên bảng giá (trùng tên). Giá ghi đè theo mã hàng; ô trống giữ nguyên giá. Lấy file mẫu hoặc dùng file vừa "Xuất file".</Text>
      <HStack><Button label="Tải file mẫu" icon={<Icon icon={Download} />} onClick={() => downloadFile("/price-setup/template.xlsx", {}, "mau-nhap-gia.xlsx")} /></HStack>
      <FileInput label="Chọn file Excel hoặc CSV" accept=".xlsx,.csv" value={file} onChange={pick} isLoading={busy && !pv} />
      {err ? <Banner status="error" title={err} container="section" collapsible={false} /> : null}
      {pv ? (
        <VStack gap={2}>
          <Text weight="semibold">{`${pv.summary.lines} dòng: ${pv.summary.ok} hợp lệ (${pv.summary.cells} ô giá), ${pv.summary.error} lỗi`}</Text>
          <Text type="supporting" size="sm">{`Bảng giá nhận dữ liệu: ${pv.lists.join(", ")}`}{pv.ignoredColumns.length ? `. Cột bị bỏ qua: ${pv.ignoredColumns.join(", ")}` : ""}</Text>
          {pv.warnings.length ? <Banner status="warning" title={pv.warnings[0]} description={pv.warnings.slice(1, 4).join(" · ") || undefined} container="section" collapsible={false} /> : null}
          {bad.length ? (
            <Table<any> data={bad.slice(0, 100)} idKey="line" density="compact" columns={[
              { key: "line", header: "Dòng", width: pixel(70) }, { key: "sku", header: "Mã hàng", width: pixel(130) },
              { key: "errors", header: "Lỗi", width: proportional(3, { minWidth: 200 }), renderCell: (r) => r.errors.join("; ") },
            ]} />
          ) : null}
        </VStack>
      ) : null}
    </Modal>
  );
}

/** Công thức tại ô (như KiotViet "Hoặc sử dụng Công thức"): nút ƒ cạnh ô → Giá mới = [nền] ± số, xem trước, áp đúng hàng đó. */
export function CellFormula({ list, lists, canCost, productId, name, onDone }: { list: PriceList; lists: PriceList[]; canCost: boolean; productId: number; name: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [base, setBase] = useState("current"), [sign, setSign] = useState("+"), [unit, setUnit] = useState("pct"), [amount, setAmount] = useState(10);
  const [pv, setPv] = useState<any>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const spec = () => ({ base: base === "current" || base === "cost" || base === "last_cost" ? base : "list", ...(/^\d+$/.test(base) ? { baseListId: Number(base) } : {}), sign, amount: amount || 0, unit });
  useEffect(() => {
    if (!open) return;
    setErr(null);
    const t = setTimeout(() => post(`/price-lists/${list.id}/formula-set`, { spec: spec(), productIds: [productId], preview: true }, { silent: true }).then(setPv).catch((e) => { setPv(null); setErr(e instanceof ApiError ? e.message : "Không tính được"); }), 250);
    return () => clearTimeout(t);
  }, [open, base, sign, unit, amount]); // eslint-disable-line
  const run = async () => {
    setBusy(true);
    try {
      const r: any = await post(`/price-lists/${list.id}/formula-set`, { spec: spec(), productIds: [productId] }, { silent: true });
      toast(r.status === "pending_approval" ? "Đã gửi duyệt giá" : r.applied ? "Đã đặt giá theo công thức" : "Giá thấp hơn biên lãi tối thiểu nên không áp dụng", r.applied || r.status === "pending_approval" ? "ok" : "error");
      setOpen(false); onDone();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không áp dụng được"); } finally { setBusy(false); }
  };
  const opts = [{ value: "current", label: "Giá hiện tại" }, ...(canCost ? [{ value: "cost", label: "Giá vốn" }, { value: "last_cost", label: "Giá nhập cuối" }] : []), ...lists.filter((l) => l.id !== list.id).map((l) => ({ value: String(l.id), label: l.name }))];
  const first = pv?.items?.[0];
  return (
    <Popover label={`Đặt giá theo công thức cho ${name}`} isOpen={open} onOpenChange={setOpen} placement="below" alignment="end" width={420} content={
      <VStack gap={3}>
        <Text weight="semibold">Đặt giá theo công thức</Text>
        <HStack gap={2} vAlign="end" wrap="wrap">
          <Text>Giá mới {first ? <Text weight="semibold" as="span">{`[${vnd(first.unitPrice)}]`}</Text> : null} =</Text>
          <Selector label="Nền công thức" isLabelHidden value={base} onChange={(v: string) => setBase(v)} options={opts} />
          <SegmentedControl label="Cộng hay trừ" value={sign} onChange={setSign}><SegmentedControlItem value="+" label="+" /><SegmentedControlItem value="-" label="−" /></SegmentedControl>
          {unit === "pct"
            ? <NumberInput label="Số cộng trừ" isLabelHidden width={100} min={0} value={amount} onChange={(v: number) => setAmount(v)} />
            : <MoneyBox label="Số cộng trừ" isLabelHidden width={100} min={0} value={amount} onChange={setAmount} />}
          <SegmentedControl label="Đơn vị" value={unit} onChange={setUnit}><SegmentedControlItem value="vnd" label="VND" /><SegmentedControlItem value="pct" label="%" /></SegmentedControl>
        </HStack>
        {err ? <Text size="sm" type="supporting">{err}</Text> : first ? <Text type="supporting" size="sm">{`${name}: ${vnd(first.basePrice)} → ${vnd(first.unitPrice)}. Giá thấp hơn biên lãi tối thiểu sẽ không được áp dụng.`}</Text> : null}
        <HStack gap={2} hAlign="end"><Button size="sm" label="Bỏ qua" onClick={() => setOpen(false)} /><Button size="sm" variant="primary" label="Lưu" isLoading={busy} isDisabled={!first} onClick={run} /></HStack>
      </VStack>}>
      <Button isIconOnly size="sm" variant="ghost" label={`Đặt giá ${name} theo công thức`} icon={<Icon icon={Calculator} />} />
    </Popover>
  );
}
