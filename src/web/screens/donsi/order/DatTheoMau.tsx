// "Đặt theo mẫu" ở màn tạo đơn sỉ: chọn khách + đơn mẫu + NHIỀU chi nhánh (tìm theo mã "CN01" hoặc tên, tick nhiều, chọn tất cả)
// → mở mỗi chi nhánh một tab với các dòng của mẫu (số lượng trống / mặc định), xem dạng lưới hàng × chi nhánh để gõ nhanh.
import { useMemo, useState, type KeyboardEvent } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { ClipboardList } from "lucide-react";
import { get } from "../../../api";
import { fmtDay } from "../../../format";
import { useAsync } from "../../../components/ui";
import { CustomerPicker } from "../../../components/pickers";
import { SkeletonRows } from "../../../components/skeleton";
import { useCan } from "../../../store";
import { FormDialog, HStack, VStack, useNarrow } from "../kit";
import { TemplateList } from "./TemplateManager";
import { branchText, matchBranch, tabsFromTemplate, tplApi, type Branch } from "./templates";
import type { Tab } from "./model";

export type MauApplied = { tabs: Tab[]; tplName: string; dropped: number; customerId: string; codes: Record<string, string | null> };

export default function DatTheoMau({ customerId, date, onClose, onApply }: { customerId: string; date: string; onClose: () => void; onApply: (r: MauApplied) => void }) {
  const can = useCan();
  const nho = useNarrow();
  const [cid, setCid] = useState(customerId);
  const [ngay, setNgay] = useState(date);
  const [ver, setVer] = useState(0);
  const [tid, setTid] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [quanLy, setQuanLy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const cu = useAsync(() => (cid ? get(`/customers/${cid}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [cid]);
  const tpls = useAsync(() => (cid ? tplApi.list(cid).catch(() => []) : Promise.resolve([])), [cid, ver]);
  const branches: Branch[] = useMemo(() => (((cu.data as any)?.addresses ?? []) as Branch[]).filter((b) => b.active !== false), [cu.data]);
  const shown = useMemo(() => branches.filter((b) => matchBranch(b, q)), [branches, q]);
  const list = tpls.data ?? [];
  const tpl = list.find((t) => String(t.id) === tid) ?? (list.length === 1 ? list[0] : undefined);
  const allShownOn = shown.length > 0 && shown.every((b) => sel.includes(String(b.id)));

  const chonHet = () => setSel((s) => (allShownOn ? s.filter((x) => !shown.some((b) => String(b.id) === x)) : [...new Set([...s, ...shown.map((b) => String(b.id))])]));
  /** Enter trong ô tìm: đúng một chi nhánh khớp → tick / bỏ tick rồi xoá ô tìm (gõ "CN01 ↵ CN02 ↵" liên tục). */
  const enterTim = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (shown.length === 1) { const v = String(shown[0].id); setSel((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v])); setQ(""); }
  };
  const mo = async () => {
    if (!cid) { setErr("Chọn khách"); return; }
    if (!tpl) { setErr("Chọn đơn mẫu"); return; }
    const picked = branches.filter((b) => sel.includes(String(b.id)));
    if (!picked.length) { setErr("Chọn ít nhất một chi nhánh"); return; }
    setBusy(true); setErr("");
    try {
      const d = await tplApi.get(cid, tpl.id);
      if (!d.lines.some((l) => l.productActive)) { setErr("Mọi hàng trong mẫu đã ngừng bán — sửa mẫu trước"); return; }
      const r = await tabsFromTemplate(d, picked, { customerId: cid, groupId: (cu.data as any)?.customerGroupId, date: ngay });
      onApply({ tabs: r.tabs, tplName: d.name, dropped: r.dropped, customerId: cid, codes: Object.fromEntries(branches.map((b) => [String(b.id), b.code ?? null])) });
    } catch (e) { setErr((e as Error)?.message || "Không mở được mẫu"); } finally { setBusy(false); }
  };

  if (quanLy && cid)
    return (
      <FormDialog title="Đơn mẫu của khách" subtitle={(cu.data as any)?.name} onClose={() => { setQuanLy(false); setVer((v) => v + 1); }} tall width={760}
        footer={<HStack justify="end"><Button label="Xong" variant="primary" onClick={() => { setQuanLy(false); setVer((v) => v + 1); }} /></HStack>}>
        <TemplateList customerId={cid} onUse={(t) => { setTid(String(t.id)); setQuanLy(false); setVer((v) => v + 1); }} />
      </FormDialog>
    );

  return (
    <FormDialog title="Đặt theo mẫu" subtitle="Chọn mẫu và các chi nhánh — mỗi chi nhánh mở một đơn, dòng để trống tự bỏ khi lưu." onClose={onClose} tall width={760}
      footer={
        <HStack gap={2} justify="between" align="center" wrap="wrap">
          <Text type="supporting" size="sm">{tpl ? `Mẫu “${tpl.name}” · ` : ""}{sel.length} chi nhánh đã chọn</Text>
          <HStack gap={2}><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label={sel.length ? `Mở ${sel.length} chi nhánh` : "Mở các chi nhánh"} variant="primary" isLoading={busy} isDisabled={!tpl || !sel.length} onClick={mo} /></HStack>
        </HStack>
      }>
      <VStack gap={4}>
        {err ? <Banner status="error" title={err} collapsible={false} /> : null}
        <HStack gap={3} wrap="wrap" align="end">
          <CustomerPicker label="Khách mẹ" value={cid} onChange={(v) => { setCid(v); setTid(""); setSel([]); setQ(""); }} width={nho ? "100%" : 340} />
          <DateInput label="Ngày giao" value={ngay as any} format={(v: string) => fmtDay(v)} width={nho ? "100%" : 180} onChange={(v: any) => v && setNgay(v)} />
        </HStack>
        {!cid ? <Text type="supporting">Chọn khách để xem đơn mẫu và chi nhánh.</Text> : (
          <>
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2}>
                <Text weight="semibold">1. Đơn mẫu</Text>
                {can("b2b.view") ? <Button label="Quản lý mẫu" size="sm" variant="ghost" onClick={() => setQuanLy(true)} /> : null}
              </HStack>
              {tpls.loading && !tpls.data ? <SkeletonRows rows={2} height={32} label="Đang tải mẫu" /> : !list.length ? (
                <EmptyState isCompact icon={<Icon icon={ClipboardList} size="lg" />} title="Khách chưa có đơn mẫu"
                  description="Tạo mẫu gồm các hàng khách hay đặt (hoặc lưu từ đơn cũ / đơn đang soạn)."
                  actions={can("b2b.write") ? <Button label="Tạo mẫu" variant="primary" onClick={() => setQuanLy(true)} /> : undefined} />
              ) : (
                <RadioList label="Đơn mẫu" isLabelHidden value={tpl ? String(tpl.id) : ""} onChange={setTid}>
                  {list.map((t) => <RadioListItem key={t.id} value={String(t.id)} label={t.name} description={[`${t.lineCount ?? 0} hàng`, t.note].filter(Boolean).join(" · ")} />)}
                </RadioList>
              )}
            </VStack>
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2} wrap="wrap">
                <Text weight="semibold">2. Chi nhánh ({sel.length}/{branches.length})</Text>
                <HStack gap={1}>
                  <Button label={allShownOn ? (q ? "Bỏ chọn các chi nhánh đang lọc" : "Bỏ chọn tất cả") : q ? `Chọn ${shown.length} chi nhánh đang lọc` : "Chọn tất cả"} size="sm" variant="ghost" isDisabled={!shown.length} onClick={chonHet} />
                  {sel.length && !(allShownOn && !q) ? <Button label="Bỏ chọn hết" size="sm" variant="ghost" onClick={() => setSel([])} /> : null}
                </HStack>
              </HStack>
              <TextInput label="Tìm chi nhánh" isLabelHidden startIcon="search" value={q} onChange={setQ} onKeyDown={enterTim} hasClear width="100%"
                placeholder="Gõ mã (CN01) hoặc tên chi nhánh — Enter để chọn khi chỉ còn một" />
              {cu.loading && !cu.data ? <SkeletonRows rows={3} height={32} label="Đang tải chi nhánh" /> : !branches.length ? (
                <Text type="supporting">Khách chưa có chi nhánh đang hoạt động. Thêm chi nhánh ở hồ sơ khách.</Text>
              ) : !shown.length ? <Text type="supporting">Không có chi nhánh khớp “{q}”.</Text> : (
                <CheckboxList label="Chi nhánh" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.map(String))} density="compact" hasDividers>
                  {shown.map((b) => <CheckboxListItem key={b.id} value={String(b.id)} label={branchText(b)} description={b.address ?? undefined} />)}
                </CheckboxList>
              )}
            </VStack>
          </>
        )}
      </VStack>
    </FormDialog>
  );
}
