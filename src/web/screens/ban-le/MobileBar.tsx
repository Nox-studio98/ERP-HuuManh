// Thanh xanh đầu màn Bán hàng trên điện thoại theo bản thiết kế (docs/wip/thiet-ke-kiotviet/Mobile.dc.html):
// nút mở ngăn kéo điều hướng, tab hoá đơn ("Hoá đơn 1", thêm "HĐ 2"… khi có nhiều hoá đơn), "+ HĐ mới"; ô tìm + nút quét.
// Ở màn giỏ, gõ vào ô tìm hiện danh sách gợi ý ngay dưới thanh (chạm để thêm), không phải quay về lưới hàng.
// Chỉ hiển thị: dữ liệu và hành động do Sell (Pos.tsx) truyền xuống. Kiểu dáng: lớp `pm-*` trong pos-desk.css.
import type { KeyboardEvent, ReactNode } from "react";
import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { money, NUM_LOCALE, unitLabel } from "../../format";
import { highlightRanges } from "../../lib/pos-search";
import "../../styles/pos-desk.css";

const Svg = ({ children, size = 20 }: { children: ReactNode; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const IcMenu = () => <Svg><path d="M4 6h16M4 12h16M4 18h16" /></Svg>;
const IcSearch = () => <Svg size={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
const IcScan = () => <Svg><path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 8v8M10 8v8M13 8v8M17 8v8" /></Svg>;

function Hl({ text, query }: { text: string; query: string }) {
  return <>{highlightRanges(text, query).map((p, i) => (p.hit ? <mark key={i} className="pk-hl">{p.text}</mark> : p.text))}</>;
}

export type MobileBarProps = {
  tabs: { id: string; n: number }[]; tabId: string; maxTabs: number;
  onTab: (id: string) => void; onAddTab: () => void; onCloseTab: (id: string) => void;
  q: string; setQ: (v: string) => void; onSearchKey: (e: KeyboardEvent<HTMLInputElement>) => void; onScan: () => void;
  /** gợi ý thả xuống (chỉ ở màn giỏ); null = không hiện */
  suggest: { loading: boolean; items: any[]; query?: string; qty?: number; priceOf: (p: any) => number; onPick: (p: any) => void } | null;
};

export function MobileBar(a: MobileBarProps) {
  const shell = useAppShellMobile();
  const many = a.tabs.length > 1;
  const hlQuery = a.suggest?.query ?? a.q.trim();
  return (
    <div className="pm-bar">
      <div className="pm-bar-row">
        {shell.isMobileNavEnabled ? <button type="button" className="pm-ibtn" aria-label="Mở điều hướng" onClick={shell.openMobileNav}><IcMenu /></button> : null}
        <div className={"pm-tabs" + (many ? " many" : "")} role="tablist" aria-label="Hoá đơn đang lập" data-testid="pos-tabs">
          {a.tabs.map((t, i) => {
            const on = t.id === a.tabId;
            return (
              <div key={t.id} className={"pm-tab" + (on ? " on" : "")}>
                <button type="button" role="tab" aria-selected={on} className="pm-tab-main" data-testid={`pos-tab-${i + 1}`} onClick={() => a.onTab(t.id)}>
                  <span>{on ? `Hoá đơn ${i + 1}` : `HĐ ${i + 1}`}</span>
                  {t.n > 0 && <span className="pos-tab-n">{t.n}</span>}
                </button>
                {(many || t.n > 0) && <button type="button" className="pm-tab-x" aria-label={`Đóng hoá đơn ${i + 1}`} onClick={() => a.onCloseTab(t.id)}>×</button>}
              </div>
            );
          })}
        </div>
        <button type="button" className="pm-new" aria-label="Thêm hoá đơn" data-testid="pos-tab-add" disabled={a.tabs.length >= a.maxTabs} onClick={a.onAddTab}>+ HĐ mới</button>
      </div>
      <div className="pm-bar-row">
        <label className="pm-search">
          <IcSearch />
          <input aria-label="Tìm sản phẩm" type="search" data-pos-search placeholder="Tìm hàng hoá, viết tắt, mã…" value={a.q} onChange={(e) => a.setQ(e.target.value)} onKeyDown={a.onSearchKey} />
        </label>
        <button type="button" className="pm-scan" aria-label="Quét mã" onClick={a.onScan}><IcScan /></button>
      </div>
      {a.suggest && (
        <div className="pm-suggest" role="group" aria-label="Hàng hoá tìm thấy">
          {a.suggest.loading && !a.suggest.items.length ? <div className="pm-suggest-empty">Đang tìm…</div>
            : !a.suggest.items.length ? <div className="pm-suggest-empty">Không có hàng khớp “{a.q.trim()}”.</div>
            : a.suggest.items.slice(0, 8).map((p) => {
              const pr = a.suggest!.priceOf(p);
              return (
                <button key={p.id} type="button" className="pm-sug" aria-label={`Thêm ${p.name}`} onClick={() => a.suggest!.onPick(p)}>
                  <span className="pm-sug-name">
                    <Hl text={p.name} query={hlQuery} />
                    {a.suggest!.qty != null ? <span className="pk-sug-qty">× {a.suggest!.qty.toLocaleString(NUM_LOCALE)} {unitLabel(p.baseUnit)}</span> : null}
                  </span>
                  <span className="pm-sug-price">{pr ? `${money(pr)}/${unitLabel(p.baseUnit)}` : "Chưa có giá"}</span>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
