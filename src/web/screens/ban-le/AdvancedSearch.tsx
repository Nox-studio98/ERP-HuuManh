// N12: tìm nâng cao hoá đơn theo từng trường.
import { useState } from "react";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Dlg } from "./kit";

export type Adv = { code: string; product: string; customer: string; trackingNo: string; note: string; lineNote: string };
export const EMPTY_ADV: Adv = { code: "", product: "", customer: "", trackingNo: "", note: "", lineNote: "" };
const FIELDS: [keyof Adv, string][] = [["code", "Mã hoá đơn"], ["product", "Mã / tên hàng"], ["customer", "Khách (tên, mã, SĐT)"], ["trackingNo", "Mã vận đơn"], ["note", "Ghi chú hoá đơn"], ["lineNote", "Ghi chú hàng"]];

export function AdvancedSearch({ value, onApply, isOpen, setOpen }: { value: Adv; onApply: (a: Adv) => void; isOpen: boolean; setOpen: (v: boolean) => void }) {
  const [v, setV] = useState<Adv>(value);
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Tìm nâng cao" subtitle="Điền một hoặc nhiều trường — kết quả phải khớp tất cả" width={640}
      footer={<><Button label="Xoá hết" onClick={() => { setV(EMPTY_ADV); onApply(EMPTY_ADV); setOpen(false); }} /><Button label="Tìm kiếm" variant="primary" onClick={() => { onApply(v); setOpen(false); }} /></>}>
      <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
        {FIELDS.map(([k, label]) => <TextInput key={k} label={label} value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} onEnter={() => { onApply(v); setOpen(false); }} />)}
      </Grid>
    </Dlg>
  );
}
