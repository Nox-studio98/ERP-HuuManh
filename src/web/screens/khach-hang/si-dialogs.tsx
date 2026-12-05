// Hộp thoại riêng của khách sỉ: chi nhánh giao (địa chỉ), liên hệ, giá riêng.
import { useEffect, useState } from "react";
import { VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Table } from "@astryxdesign/core/Table";
import { post, put, get, items } from "../../api";
import { toast } from "../../components/toast";
import { useDebounced } from "../../components/ui";
import { Modal, useLoad, vnd } from "./kit";

type Dlg = { isOpen: boolean; onOpenChange: (o: boolean) => void };

/** Thêm / sửa chi nhánh giao (customer_addresses). `a` = chi nhánh đang sửa, rỗng = thêm mới. */
export function ChiNhanhDialog({ isOpen, onOpenChange, d, a, onDone }: Dlg & { d: any; a?: any; onDone: () => void }) {
  const [f, setF] = useState({ code: "", label: "", address: "", note: "", printTitle: "", printNote: "", recv: "", newName: "", newPhone: "", isDefault: false, active: true });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setF({ code: a?.code ?? "", label: a?.label ?? "", address: a?.address ?? "", note: a?.deliveryNote ?? "", printTitle: a?.printTitle ?? "", printNote: a?.printNote ?? "", recv: a?.receiverContactId ? String(a.receiverContactId) : "", newName: "", newPhone: "", isDefault: !!a?.isDefault, active: a ? !!a.active : true });
  }, [isOpen, a?.id]); // eslint-disable-line
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const contacts = (d.contacts ?? []).filter((c: any) => c.active);
  const save = async () => {
    setBusy(true);
    try {
      let recv = f.recv ? Number(f.recv) : undefined;
      if (f.recv === "new" || (!recv && f.newName.trim())) {
        const r = await post<any>(`/customers/${d.id}/contacts`, { name: f.newName.trim(), phone: f.newPhone.trim() || undefined, role: "Nhận hàng", isReceiver: true });
        recv = r.contacts[r.contacts.length - 1].id;
      }
      const body: any = { label: f.label.trim(), address: f.address.trim(), deliveryNote: f.note.trim() || null, printTitle: f.printTitle.trim() || null, printNote: f.printNote.trim() || null, isDefault: f.isDefault, ...(f.code.trim() ? { code: f.code.trim().toUpperCase() } : {}) };
      if (recv) body.receiverContactId = recv;
      if (a) await put(`/customers/${d.id}/addresses/${a.id}`, { ...body, active: f.active });
      else await post(`/customers/${d.id}/addresses`, body);
      toast(a ? "Đã lưu chi nhánh" : "Đã thêm chi nhánh", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const newRecv = f.recv === "new";
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={620} title={a ? "Sửa chi nhánh giao" : "Thêm chi nhánh giao"} subtitle={`${d.name} · ${d.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!f.label.trim() || f.address.trim().length < 3 || (newRecv && !f.newName.trim())} onClick={save} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput label="Tên chi nhánh" isRequired value={f.label} onChange={(v) => set({ label: v })} />
        <TextInput label="Mã chi nhánh" isOptional value={f.code} onChange={(v) => set({ code: v })} description={a ? "Đổi mã không đổi hoá đơn đã phát hành." : `Để trống: tự sinh ${d.code}-CNxx`} />
      </Grid>
      <TextInput label="Địa chỉ giao" isRequired value={f.address} onChange={(v) => set({ address: v })} />
      <Selector label="Người nhận hàng" value={f.recv} onChange={(v) => set({ recv: v })} placeholder="Chọn người nhận" options={[...contacts.map((c: any) => ({ value: String(c.id), label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}` })), { value: "new", label: "+ Thêm người nhận mới" }]} />
      {newRecv ? (
        <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
          <TextInput label="Tên người nhận" isRequired value={f.newName} onChange={(v) => set({ newName: v })} />
          <TextInput label="SĐT người nhận" type="tel" value={f.newPhone} onChange={(v) => set({ newPhone: v })} />
        </Grid>
      ) : null}
      <TextInput label="Ghi chú giao hàng" isOptional value={f.note} onChange={(v) => set({ note: v })} />
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput label="Tiêu đề in trên phiếu" isOptional value={f.printTitle} onChange={(v) => set({ printTitle: v })} description="Thay tên chi nhánh ở dòng “Giao tại”." />
        <TextInput label="Ghi chú in trên phiếu" isOptional value={f.printNote} onChange={(v) => set({ printNote: v })} description="Ví dụ: giao cổng sau, gặp bếp trưởng. In ra phiếu soạn, phiếu giao, PDF hoá đơn." />
      </Grid>
      <VStack gap={2}>
        <Switch label="Địa chỉ mặc định" value={f.isDefault} onChange={(v) => set({ isDefault: v })} />
        {a ? <Switch label="Đang hoạt động" value={f.active} onChange={(v) => set({ active: v })} description="Khách phải còn ít nhất 1 chi nhánh hoạt động." /> : null}
      </VStack>
    </Modal>
  );
}

/** Thêm / sửa liên hệ của khách sỉ. */
export function LienHeDialog({ isOpen, onOpenChange, d, c, onDone }: Dlg & { d: any; c?: any; onDone: () => void }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", role: "", isReceiver: false, active: true });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) setF({ name: c?.name ?? "", phone: c?.phone && !String(c.phone).includes("*") ? c.phone : "", email: c?.email && c.email !== "***" ? c.email : "", role: c?.role ?? "", isReceiver: !!c?.isReceiver, active: c ? !!c.active : true }); }, [isOpen, c?.id]); // eslint-disable-line
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, role: f.role.trim() || null, isReceiver: f.isReceiver };
      if (c) await put(`/customers/${d.id}/contacts/${c.id}`, { ...body, active: f.active });
      else await post(`/customers/${d.id}/contacts`, body);
      toast("Đã lưu liên hệ", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={520} title={c ? "Sửa liên hệ" : "Thêm liên hệ"} subtitle={`${d.name} · ${d.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!f.name.trim()} onClick={save} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput label="Họ tên" isRequired value={f.name} onChange={(v) => set({ name: v })} />
        <TextInput label="Vai trò" isOptional value={f.role} onChange={(v) => set({ role: v })} placeholder="Kế toán, thủ kho…" />
        <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })} />
        <TextInput label="Email" type="email" value={f.email} onChange={(v) => set({ email: v })} />
      </Grid>
      <Switch label="Là người nhận hàng" value={f.isReceiver} onChange={(v) => set({ isReceiver: v })} />
      {c ? <Switch label="Đang hoạt động" value={f.active} onChange={(v) => set({ active: v })} description="Phải còn ít nhất 1 người nhận hàng." /> : null}
    </Modal>
  );
}

/** Đặt giá riêng cho một mặt hàng (chọn từ danh sách tìm theo tên / mã). */
export function GiaRiengDialog({ isOpen, onOpenChange, d, onDone }: Dlg & { d: any; onDone: () => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300); // gõ xong 300 ms mới tìm
  const [sel, setSel] = useState<any>(null);
  const [price, setPrice] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) { setQ(""); setSel(null); setPrice(0); } }, [isOpen]);
  const found = useLoad(async () => (dq.trim().length >= 2 ? items<any>(await get("/products", { sort: "relevance", q: dq.trim(), limit: 8 }, { silent: true })) : []), [dq]);
  const save = async () => {
    setBusy(true);
    try { await put(`/customers/${d.id}/prices`, { items: [{ productId: sel.id, unitPrice: price ?? 0 }], note: "Giá riêng theo khách" }); toast("Đã lưu giá riêng", "ok"); onDone(); onOpenChange(false); } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={520} title="Đặt giá riêng" subtitle={`${d.name} · ưu tiên hơn bảng giá nhóm`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu giá riêng" variant="primary" isLoading={busy} isDisabled={!sel || !(price && price > 0)} onClick={save} /></>}>
      <TextInput label="Tìm mặt hàng" type="search" value={q} onChange={(v) => { setQ(v); setSel(null); }} placeholder="Tên hoặc mã hàng (từ 2 ký tự)" />
      {!sel && (found.data ?? []).length ? (
        <Table density="compact" idKey="id" data={found.data ?? []} columns={[{ key: "name", header: "Mặt hàng", renderCell: (p: any) => <Text>{p.name}</Text> }, { key: "pick", header: "", align: "end", renderCell: (p: any) => <Button label="Chọn" size="sm" onClick={() => { setSel(p); setQ(p.name); }} /> }]} />
      ) : null}
      {sel ? <NumberInput label={`Giá riêng (₫/${sel.baseUnit ?? "kg"})`} value={price} onChange={setPrice} units="₫" min={0} step={1000} formatValue={(v) => v.toLocaleString("vi-VN")} description={`Giá tính theo đơn vị chính. Hiện tại: ${vnd(price ?? 0)}`} /> : <Banner status="info" title="Chọn mặt hàng để đặt giá" collapsible={false} />}
    </Modal>
  );
}
