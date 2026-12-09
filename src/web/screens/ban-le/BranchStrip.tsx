// Dải chi nhánh phía trên bảng hàng của đơn sỉ (nhiều chi nhánh trong MỘT tab, chủ chốt 9/12).
// Dùng chung máy tính (PosDesk) và điện thoại: chỉ vẽ + hỏi; dữ liệu và hành động nằm ở useSiBranches.ts / si-branches.ts.
//   <BranchStrip items activeId onPick onCopy gridOn onGrid />
// Mỗi nút = một chi nhánh: "CN01 · Quận 1 · 3 dòng · 1,250,000"; chi nhánh chưa có hàng hiện mờ ("trống"); đang xem có viền đậm.
// Cuộn ngang khi nhiều chi nhánh; ô gõ mã / tên để lọc nhanh, Enter nhảy tới chi nhánh đầu tiên khớp.
import { useMemo, useState } from "react";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Button as AxButton } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { fold } from "../../components/sheet-tools";
import { confirmDialog } from "../../components/confirm";
import { money } from "../../format";
import { Dlg } from "./kit";
import "../../styles/pos-si-branch.css";

export type BranchStripItem = {
  /** addressId dạng chuỗi (khoá của si.byBranch) */ id: string;
  code?: string | null; label: string;
  /** số dòng có số lượng */ lines: number;
  /** tiền (sau thuế) của chi nhánh; null = chưa lấy được giá */ total: number | null;
};
export type BranchStripProps = {
  items: BranchStripItem[];
  /** chi nhánh đang xem ("" = chưa chọn) */ activeId: string;
  onPick: (id: string) => void;
  /** chép đơn đang xem sang các chi nhánh `ids` (đã được người dùng đồng ý nếu đè đơn có sẵn) */ onCopy: (ids: string[]) => void;
  /** các chi nhánh trong `ids` đã có đơn (để hỏi trước khi đè) */ overwrite?: (ids: string[]) => string[];
  gridOn: boolean; onGrid: (on: boolean) => void;
  /** điện thoại: nút gọn hơn, ẩn "Dạng lưới" (chật) */ compact?: boolean;
};

const short = (code?: string | null) => (code ? /(CN\d+)$/i.exec(code)?.[1]?.toUpperCase() ?? code : "");
const tien = (n: number) => money(n).replace(/\s?₫$/, "");
const matches = (b: BranchStripItem, q: string) => { const w = fold(q.trim()).split(/\s+/).filter(Boolean); if (!w.length) return true; const hay = fold(`${b.code ?? ""} ${b.label}`); return w.every((x) => hay.includes(x)); };

export default function BranchStrip({ items, activeId, onPick, onCopy, overwrite, gridOn, onGrid, compact }: BranchStripProps) {
  const [q, setQ] = useState("");
  const [copy, setCopy] = useState(false);
  const shown = useMemo(() => items.filter((b) => b.id === activeId || matches(b, q)), [items, q, activeId]);
  const filled = items.filter((b) => b.lines > 0).length;
  const active = items.find((b) => b.id === activeId);
  const jump = () => { const f = items.find((b) => matches(b, q)); if (f) { onPick(f.id); setQ(""); } };
  return (
    <div className={"pk-brs" + (compact ? " compact" : "")} data-testid="pos-branch-strip" role="group" aria-label="Chi nhánh giao">
      <div className="pk-brs-row">
        <div className="pk-brs-list" role="tablist" aria-label="Chọn chi nhánh">
          {shown.map((b) => {
            const on = b.id === activeId;
            return (
              <button key={b.id} type="button" role="tab" aria-selected={on} className={"pk-br" + (on ? " on" : "") + (b.lines ? " has" : " empty")} data-testid={`pos-branch-${b.id}`} data-branch-code={short(b.code)}
                title={`${b.code ? b.code + " · " : ""}${b.label}`} onClick={() => onPick(b.id)}>
                <span className="c">{short(b.code) || "CN"}</span>
                <span className="n">{b.label}</span>
                <span className="s">{b.lines ? `${b.lines} dòng${b.total != null ? ` · ${tien(b.total)}` : ""}` : "trống"}</span>
              </button>
            );
          })}
          {!shown.length && <span className="pk-brs-none">Không có chi nhánh khớp “{q}”.</span>}
        </div>
        <div className="pk-brs-tools">
          <input className="pk-brs-q" aria-label="Gõ mã chi nhánh để nhảy" data-testid="pos-branch-jump" placeholder="Mã CN…" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); jump(); } else if (e.key === "Escape") setQ(""); }} />
          <button type="button" className="pk-brs-act" data-testid="pos-branch-copy" disabled={!active || !active.lines || items.length < 2} title="Chép đơn đang xem sang chi nhánh khác" onClick={() => setCopy(true)}>{compact ? "Chép…" : "Chép đơn này sang…"}</button>
          {!compact && <button type="button" className={"pk-brs-act" + (gridOn ? " on" : "")} data-testid="pos-branch-grid" aria-pressed={gridOn} title="Hàng × chi nhánh: gõ số lượng như bảng tính" onClick={() => onGrid(!gridOn)}>{gridOn ? "Về bảng hàng" : "Dạng lưới"}</button>}
        </div>
      </div>
      <div className="pk-brs-sum" aria-live="polite">{filled} / {items.length} chi nhánh có hàng{active ? <> · đang xem <b>{short(active.code) || active.label}</b></> : activeId ? null : " · chưa chọn chi nhánh"}</div>
      {copy && active && (
        <CopyDialog items={items.filter((b) => b.id !== activeId)} from={active} overwrite={overwrite} onClose={() => setCopy(false)} onCopy={(ids) => { setCopy(false); onCopy(ids); }} />
      )}
    </div>
  );
}

function CopyDialog({ items, from, overwrite, onClose, onCopy }: { items: BranchStripItem[]; from: BranchStripItem; overwrite?: (ids: string[]) => string[]; onClose: () => void; onCopy: (ids: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const shown = items.filter((b) => matches(b, q));
  const allOn = shown.length > 0 && shown.every((b) => sel.includes(b.id));
  const go = async () => {
    const over = overwrite?.(sel) ?? [];
    if (over.length) {
      const names = items.filter((b) => over.includes(b.id)).map((b) => short(b.code) || b.label).join(", ");
      if (!(await confirmDialog({ title: `Chép đè đơn của ${over.length} chi nhánh?`, message: `${names} đã có đơn — chép sẽ thay toàn bộ dòng hàng của các chi nhánh này.`, confirmLabel: "Chép đè", cancelLabel: "Quay lại", danger: true }))) return;
    }
    onCopy(sel);
  };
  return (
    <Dlg isOpen setOpen={(v) => { if (!v) onClose(); }} title="Chép đơn sang chi nhánh khác" subtitle={`Từ ${short(from.code) ? short(from.code) + " · " : ""}${from.label} · ${from.lines} dòng`} width={560}
      footer={<><AxButton label="Huỷ" variant="ghost" onClick={onClose} /><AxButton label={sel.length ? `Chép sang ${sel.length} chi nhánh` : "Chép"} variant="primary" isDisabled={!sel.length} data-testid="pos-branch-copy-go" onClick={() => void go()} /></>}>
      <div className="pk-brs-copy">
        <div className="pk-brs-copy-top">
          <input className="pk-brs-q wide" aria-label="Tìm chi nhánh để chép" placeholder="Gõ mã hoặc tên chi nhánh…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="pk-brs-act" disabled={!shown.length} onClick={() => setSel((s) => (allOn ? s.filter((x) => !shown.some((b) => b.id === x)) : [...new Set([...s, ...shown.map((b) => b.id)])]))}>{allOn ? "Bỏ chọn" : q ? `Chọn ${shown.length} đang lọc` : "Chọn tất cả"}</button>
        </div>
        {!shown.length ? <Text type="supporting">Không có chi nhánh khớp.</Text> : (
          <CheckboxList label="Chi nhánh nhận" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.map(String))} density="compact" hasDividers>
            {shown.map((b) => <CheckboxListItem key={b.id} value={b.id} label={`${b.code ? b.code + " · " : ""}${b.label}`} description={b.lines ? `Đã có đơn ${b.lines} dòng — sẽ bị thay` : "Chưa có đơn"} />)}
          </CheckboxList>
        )}
      </div>
    </Dlg>
  );
}
