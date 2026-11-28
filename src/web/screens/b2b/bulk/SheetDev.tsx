import "./bulk-sheet.css";
import { useState } from "react";
import { get, items } from "../../../api";
import { Field, Segmented, useAsync } from "../../../components/ui";
import { PageHeader } from "../../../components/list";
import { todayVN } from "../../../format";
import { qparam } from "../kit";
import SheetMode from "./SheetMode";
import BatchesTab from "./BatchesTab";
import ColumnMapTab from "./ColumnMapTab";

/**
 * Trang thử ĐỘC LẬP (route ẩn `/bulk-dev`): chọn khách + ngày giao rồi chạy SheetMode / BatchesTab / ColumnMapTab.
 * Tạm thời cho tới khi khung `BulkImport.tsx` nối các thành phần này (SheetMode làm nguồn "Dán từ Excel",
 * BatchesTab = thẻ "Lô đã nhập", ColumnMapTab = thẻ "Mẫu bảng khách"). Có thể xoá file này sau khi nối.
 */
export default function SheetDev() {
  const [tab, setTab] = useState<"sheet" | "batches" | "map">(() => (qparam("tab") as any) || "sheet");
  const [cust, setCust] = useState<number | null>(() => (qparam("customer") ? Number(qparam("customer")) : null));
  const [date, setDate] = useState(todayVN(1));
  const custs = useAsync(() => get("/customers", { type: "b2b", limit: 200 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const list = custs.data ?? [];
  const cur = list.find((c: any) => c.id === cust);
  return (
    <div className="stack">
      <PageHeader subtitle="Trang thử: nhập đơn nhiều chi nhánh (dán từ Excel)" />
      <div className="row wrap" style={{ alignItems: "flex-end" }}>
        <Field label="Khách sỉ"><select className="input" value={cust ?? ""} onChange={(e) => setCust(e.target.value ? Number(e.target.value) : null)} style={{ minWidth: 240 }}>
          <option value="">— Chọn khách —</option>{list.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Ngày giao"><input className="input" type="date" value={date} min={todayVN()} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Segmented value={tab} onChange={setTab} options={[{ v: "sheet", label: "Dán từ Excel" }, { v: "map", label: "Mẫu bảng khách" }, { v: "batches", label: "Lô đã nhập" }]} />
      {tab === "sheet" && (cust ? <SheetMode customerId={cust} deliveryDate={date} /> : <p className="hint">Chọn khách sỉ để bắt đầu.</p>)}
      {tab === "map" && (cust ? <ColumnMapTab customerId={cust} customerName={cur?.name} /> : <p className="hint">Chọn khách sỉ để xem ghép cột.</p>)}
      {tab === "batches" && <BatchesTab customerId={cust ?? undefined} openId={qparam("open") ?? undefined} />}
    </div>
  );
}
