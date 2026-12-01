// Hiển thị đối tượng tuỳ ý (hộp chi tiết của màn Duyệt). Giao diện cũ, dùng chung với Approvals cho tới khi màn đó được viết lại.
import { fmtDateTime, money, qtyText } from "../format";

export function Obj({ v, depth = 0 }: { v: any; depth?: number }) {
  if (v == null) return <span className="muted">—</span>;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="muted">Không có</span>;
    if (typeof v[0] !== "object") return <>{v.join(", ")}</>;
    const keys = Object.keys(v[0]).filter((k) => typeof v[0][k] !== "object");
    return (
      <div style={{ overflowX: "auto" }}><table className="dt-table" style={{ display: "table" }}><thead><tr>{keys.map((k) => <th key={k}>{k}</th>)}</tr></thead>
        <tbody>{v.map((r, i) => <tr key={i}>{keys.map((k) => <td key={k}>{fmtVal(k, r[k])}</td>)}</tr>)}</tbody></table></div>
    );
  }
  if (typeof v === "object") {
    return <div className="stack" style={{ gap: 6 }}>{Object.entries(v).map(([k, x]) => (
      <div key={k} className={depth ? "" : "kv row between wrap"} style={{ alignItems: "flex-start" }}><span className="muted small" style={{ minWidth: 110 }}>{k}</span><span style={{ textAlign: "right" }}><Obj v={x} depth={depth + 1} /></span></div>
    ))}</div>;
  }
  return <>{fmtVal("", v)}</>;
}
const fmtVal = (k: string, v: any) => (typeof v === "string" && /At$|^at$|Date$/.test(k) && /^\d{4}-\d\d-\d\dT/.test(v) ? fmtDateTime(v) : /Milli$/.test(k) && typeof v === "number" ? qtyText(v) : /(price|cost|amount|total)$/i.test(k) && typeof v === "number" ? money(v) : String(v ?? "—"));
