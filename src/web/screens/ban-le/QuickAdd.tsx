// M8: thêm nhanh khách / hàng ngay trên màn bán hàng (không rời quầy). Khách: tên + SĐT, nhóm khách, ngày sinh, giới tính, địa chỉ (API `POST /pos/customers` — mã KL-nnnn, SĐT trùng → dùng khách cũ).
// Hàng: cần quyền products.write; tạo hàng (mã tự sinh) rồi đặt giá bán nếu có quyền prices.write (không có quyền duyệt giá → giá chờ duyệt như màn Giá).
import { useEffect, useState } from "react";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ApiError, get, items, post } from "../../api";
import { useAsync } from "../../components/ui";
import { toast } from "../../components/toast";
import { money, unitLabel } from "../../format";
import { useUnitCatalog } from "../../units";
import { useCan } from "../../store";
import { Dlg, MoneyField } from "./kit";
import type { Cust } from "./Checkout";

type Created = { id: number; sku: string; name: string; baseUnit: string; sellByWeight: boolean };

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 8);

export function QuickAddDialog({ isOpen, setOpen, seed = "", initialTab = "khach", onCustomer, onProduct }: { isOpen: boolean; setOpen: (v: boolean) => void; seed?: string; initialTab?: "khach" | "hang"; onCustomer: (c: Cust) => void; onProduct: (p: Created) => void }) {
  const can = useCan();
  const unitCat = useUnitCatalog();
  const [tab, setTab] = useState<string>(initialTab);
  // khách
  const [phone, setPhone] = useState(""), [name, setName] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [dup, setDup] = useState<Cust | null>(null);
  const [cgroup, setCgroup] = useState(""), [birthday, setBirthday] = useState<string | undefined>(), [gender, setGender] = useState(""), [address, setAddress] = useState("");
  const cgroups = useAsync(() => (isOpen ? get("/pos/customer-groups", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => []) : Promise.resolve([])), [isOpen]);
  // hàng
  const [pname, setPname] = useState(""), [groupId, setGroupId] = useState(""), [unit, setUnit] = useState("kg"), [byWeight, setByWeight] = useState(true), [price, setPrice] = useState(0), [barcode, setBarcode] = useState("");
  const groups = useAsync(() => (isOpen && can("inventory.view") ? get("/product-groups", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => []) : Promise.resolve([])), [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab); setErr(""); setDup(null); setPrice(0); setBarcode(""); setCgroup(""); setBirthday(undefined); setGender(""); setAddress("");
    const isPhone = /^[0-9+ ]{8,15}$/.test(seed.trim());
    setPhone(isPhone ? seed.trim() : ""); setName(isPhone ? "" : seed.trim()); setPname(isPhone ? "" : seed.trim());
  }, [isOpen]); // eslint-disable-line
  const phoneOk = !phone.trim() || /^[0-9+ ]{8,15}$/.test(phone.trim());
  const canProduct = can("products.write");

  const saveCustomer = async () => {
    setBusy(true); setErr("");
    try {
      const r: any = await post("/pos/customers", { name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}), ...(cgroup ? { customerGroupId: Number(cgroup) } : {}), ...(birthday ? { birthday } : {}), ...(gender ? { gender } : {}), ...(address.trim() ? { address: address.trim() } : {}) }, { silent: true });
      const c = { id: r.id, name: r.name, phone: r.phone } as Cust;
      if (r.existing) { setDup(c); return; }
      toast(`Đã thêm khách ${r.name}`, "ok"); setOpen(false); onCustomer(c);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không lưu được khách"); } finally { setBusy(false); }
  };
  const saveProduct = async () => {
    setBusy(true); setErr("");
    try {
      const sku = `NH${slug(pname) || "HANG"}${Date.now().toString(36).toUpperCase().slice(-4)}`;
      const body = { sku, name: pname.trim(), baseUnit: unit, sellByWeight: byWeight && unitCat.isWeight(unit), ...(groupId ? { groupId: Number(groupId) } : {}), ...(barcode.trim() ? { barcode: barcode.trim() } : {}) };
      const p: any = await post("/products", body, { silent: true });
      let note = "";
      if (price > 0 && can("prices.write")) {
        const lists = items<any>(await get("/price-lists", undefined, { silent: true }));
        const base = lists.find((l) => l.active && l.kind === "base") ?? lists.find((l) => l.active);
        if (base) {
          const r: any = await post("/prices/bulk", { priceListId: base.id, items: [{ productId: p.id, unitPrice: price }], note: "Giá nhập nhanh tại quầy" }, { silent: true });
          note = r.status === "active" ? ` · giá ${money(price)}` : " · giá chờ quản lý duyệt";
        }
      }
      toast(`Đã thêm hàng ${p.name}${note}. Hàng chưa có tồn kho — nhập kho trước khi bán.`, "ok");
      setOpen(false); onProduct({ id: p.id, sku: p.sku, name: p.name, baseUnit: p.baseUnit ?? unit, sellByWeight: !!p.sellByWeight });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không lưu được hàng"); } finally { setBusy(false); }
  };

  const footer = tab === "khach"
    ? <><Button label="Huỷ" onClick={() => setOpen(false)} /><Button label="Lưu khách & chọn" variant="primary" size="lg" isLoading={busy} isDisabled={!name.trim() || !phoneOk} onClick={saveCustomer} /></>
    : <><Button label="Huỷ" onClick={() => setOpen(false)} /><Button label="Lưu hàng" variant="primary" size="lg" isLoading={busy} isDisabled={!canProduct || pname.trim().length < 2} onClick={saveProduct} /></>;
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Thêm nhanh" subtitle="Không rời màn bán hàng" width={680} footer={footer}>
      <SegmentedControl label="Loại" value={tab} onChange={(v) => { setTab(v); setErr(""); }}>
        <SegmentedControlItem value="khach" label="Khách hàng" />
        <SegmentedControlItem value="hang" label="Hàng hoá" />
      </SegmentedControl>
      {err ? <Banner status="error" title={err} /> : null}
      {tab === "khach" ? (
        <>
          {dup ? <Banner status="warning" title="SĐT này đã có khách" description={`${phone.trim()} thuộc ${dup.name}.`} endContent={<Button label="Dùng khách cũ" size="sm" variant="primary" onClick={() => { setOpen(false); onCustomer(dup); }} />} /> : null}
          <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
            <TextInput label="Số điện thoại" type="tel" inputMode="tel" value={phone} onChange={(v) => { setPhone(v); setDup(null); }} status={!phoneOk ? { type: "error", message: "SĐT cần 8–15 số" } : undefined} />
            <TextInput label="Tên khách" isRequired value={name} onChange={setName} autoComplete="off" />
            <Selector label="Nhóm khách" value={cgroup} placeholder="Khách lẻ (mặc định)" onChange={(v) => setCgroup(String(v ?? ""))} options={(cgroups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }))} />
            <Selector label="Giới tính" value={gender} placeholder="Không chọn" onChange={(v) => setGender(String(v ?? ""))} options={[{ value: "female", label: "Nữ" }, { value: "male", label: "Nam" }, { value: "other", label: "Khác" }]} />
            <DateInput label="Ngày sinh" isOptional value={birthday as any} onChange={(v) => setBirthday(v as string | undefined)} />
            <TextInput label="Địa chỉ" value={address} onChange={setAddress} autoComplete="off" />
          </Grid>
          <Text type="supporting" color="secondary">Khách lẻ mới được tích điểm theo cài đặt. Mã khách tự sinh (KL-…). SĐT đã có thì dùng khách cũ.</Text>
        </>
      ) : !canProduct ? (
        <Banner status="warning" title="Bạn không có quyền thêm hàng" description="Cần quyền products.write. Nhờ quản lý thêm hàng, hoặc chọn hàng có sẵn." />
      ) : (
        <>
          <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
            <TextInput label="Tên hàng" isRequired value={pname} onChange={setPname} />
            <Selector label="Nhóm hàng" value={groupId} placeholder="Không chọn" onChange={(v) => setGroupId(String(v ?? ""))} options={(groups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }))} />
            <Selector label="Đơn vị" value={unit} onChange={(v) => setUnit(String(v ?? "kg"))} options={unitCat.options(unit)} />
            <MoneyField label={`Giá bán (₫/${unitLabel(unit)})`} value={price} onChange={setPrice} isDisabled={!can("prices.write")} description={can("prices.write") ? undefined : "Cần quyền đặt giá — nhờ quản lý"} />
            <TextInput label="Mã vạch (không bắt buộc)" value={barcode} onChange={setBarcode} />
            {unitCat.isWeight(unit) ? <Switch label={`Bán theo cân (${unitLabel(unit)}, 3 chữ số lẻ)`} value={byWeight} onChange={setByWeight} /> : null}
          </Grid>
          <Text type="supporting" color="secondary">Hàng mới chưa có tồn kho và giá vốn — cần nhập kho trước khi bán. Mã hàng tự sinh.</Text>
        </>
      )}
    </Dlg>
  );
}
