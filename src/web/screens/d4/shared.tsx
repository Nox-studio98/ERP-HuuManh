import "./d4.css";
import { useState, type ReactNode } from "react";
import { get, items } from "../../api";
import { Button, Input, Sheet, useAsync, useDebounced } from "../../components/ui";
import { toast } from "../../components/toast";
import { SkeletonRows } from "../../components/skeleton";
import { PICKER_DEBOUNCE_MS, forgetProducts, searchProducts, useProductsByIds, type ProductLite } from "../../components/pickers";
import { money, NUM_LOCALE } from "../../format";
import { copyToClipboard } from "../../lib/share-text";

export type Prod = ProductLite;

/**
 * Nhóm hàng (tải một lần, dùng chung giữa các màn Đợt 4). Danh mục hàng KHÔNG còn tải "tất cả" ở đây
 * (máy chủ chỉ trả tối đa 200 dòng/lần): tìm hàng bằng `ProductPicker` (tìm trên máy chủ), lấy tên các hàng đã có bằng `useProductsByIds`.
 */
let groupsP: Promise<{ id: number; name: string }[]> | null = null;
export const reloadCatalog = () => { groupsP = null; forgetProducts(); };
export function loadGroups() {
  groupsP ??= get("/product-groups", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => { groupsP = null; return []; });
  return groupsP;
}
export function useCatalog(productIds: number[] = []) {
  const a = useAsync(() => loadGroups(), []);
  const byId = useProductsByIds(productIds);
  return { groups: a.data ?? [], byId, loading: a.loading, reload: () => { reloadCatalog(); a.reload(); } };
}

export const bpPct = (bp: number | null | undefined) => (bp == null ? "—" : `${(bp / 100).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 2 })}%`);
/** chênh lệch cơ sở bp → "+12,5%" */
export const diffText = (bp: number | null | undefined) => (bp == null ? "—" : `${bp > 0 ? "+" : ""}${(bp / 100).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 1 })}%`);

export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export async function copyText(t: string) {
  if (await copyToClipboard(t)) toast("Đã sao chép", "ok"); else toast("Không sao chép được", "error");
}

export function Tile({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "danger" | "warn" }) {
  const c = tone === "ok" ? "var(--accent)" : tone === "danger" ? "var(--danger)" : tone === "warn" ? "var(--warn)" : undefined;
  return <div className="kpi"><div className="l">{label}</div><div className="v" style={{ color: c }}>{value}</div>{sub && <div className="small muted">{sub}</div>}</div>;
}

/** Hộp chọn sản phẩm (tìm trên máy chủ theo tên / mã / mã vạch, mọi hàng đang bán — không giới hạn 200). */
export function ProductPicker({ open, onClose, onPick, title = "Chọn sản phẩm", only }: { open: boolean; onClose: () => void; onPick: (p: Prod) => void; title?: string; only?: (p: Prod) => boolean }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, PICKER_DEBOUNCE_MS).trim();
  const res = useAsync(() => (open && dq ? searchProducts(dq, { limit: 30 }) : Promise.resolve([] as Prod[])), [open, dq]);
  const list = (res.data ?? []).filter((p) => !only || only(p));
  const typing = q.trim() !== dq;
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="stack">
        <Input label="Tìm sản phẩm" type="search" placeholder="Tên, mã hoặc mã vạch" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {!dq && !typing ? <div className="muted">Gõ tên, mã hoặc mã vạch để tìm hàng.</div>
          : typing || res.loading ? <SkeletonRows rows={4} height={48} label="Đang tìm sản phẩm" />
          : list.length === 0 ? <div className="muted">Không có sản phẩm phù hợp.</div> : (
          <div className="stack" style={{ gap: 6 }}>
            {list.map((p) => (
              <button key={p.id} type="button" className="dt-card" onClick={() => { onPick(p); setQ(""); onClose(); }}>
                <div className="ttl">{p.name}</div>
                <div className="small muted">{p.sku} · {p.price ? money(p.price) + "/" + p.baseUnit : "chưa có giá"}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

export const Loading = ({ on }: { on: boolean }) => (on ? <SkeletonRows rows={4} /> : null);
export const act = async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
  try { const r = await fn(); if (okMsg) toast(okMsg, "ok"); return r; } catch { return undefined; }
};
export const BtnRow = ({ children }: { children: ReactNode }) => <div className="row wrap" style={{ gap: 8 }}>{children}</div>;
export { Button };

/** Nhóm điều khiển (nút, ô tick…) có nhãn — không dùng <label> bao ngoài để tên nút không bị nhãn che. */
export const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field" role="group" aria-label={label}><span className="lbl">{label}</span>{children}</div>
);
