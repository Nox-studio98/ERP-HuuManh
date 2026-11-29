import { useEffect, useMemo, useState } from "react";
import { api, errMsg, type Card, type Home } from "../lib/api";
import { money } from "../lib/format";
import { Link, navigate, useQuery, usePageMeta } from "../lib/router";
import { useSite } from "../lib/site";
import { Empty, ErrorBox, Icon, Loading, ProductCard, useAsync } from "../ui";

const SORTS = [
  { v: "popular", t: "Nổi bật" },
  { v: "new", t: "Mới về" },
  { v: "price_asc", t: "Giá thấp đến cao" },
  { v: "price_desc", t: "Giá cao đến thấp" },
];
const PRICES = [
  { t: "Dưới 100.000đ", min: 0, max: 100000 },
  { t: "100.000đ – 150.000đ", min: 100000, max: 150000 },
  { t: "150.000đ – 200.000đ", min: 150000, max: 200000 },
  { t: "Trên 200.000đ", min: 200000, max: Infinity },
];

type Pf = { origins: string[]; price: number | null; pmin: string; pmax: string };
const NO_PF: Pf = { origins: [], price: null, pmin: "", pmax: "" };

function applyPf(items: Card[], f: Pf, inStock: boolean) {
  const lo = f.price != null ? PRICES[f.price].min : f.pmin ? Number(f.pmin.replace(/\D/g, "")) : 0;
  const hi = f.price != null ? PRICES[f.price].max : f.pmax ? Number(f.pmax.replace(/\D/g, "")) : Infinity;
  return items.filter((p) => (!inStock || p.inStock) && (!f.origins.length || f.origins.includes(p.origin ?? "Khác")) && p.price >= lo && p.price < (hi || Infinity));
}

export function Catalog() {
  const qs = useQuery();
  const q = qs.get("q") ?? "";
  const groupId = qs.get("groupId") ?? "";
  const sort = qs.get("sort") ?? "popular";
  const [inStock, setInStock] = useState(false);
  const [pf, setPf] = useState<Pf>(NO_PF);
  const [sheet, setSheet] = useState(false);
  const groups = useAsync(() => api<Home>("/home").then((h) => h.groups), []);
  const site = useSite();
  const chipGroups = site?.menu.length ? site.menu.map((m) => ({ id: m.groupId, name: m.label })) : groups.data ?? [];
  const gName = chipGroups.find((g) => String(g.id) === groupId)?.name ?? groups.data?.find((g) => String(g.id) === groupId)?.name;
  usePageMeta(q ? `Tìm “${q}”` : gName ?? "Tất cả trái cây", q ? `Kết quả tìm kiếm “${q}” tại cửa hàng` : `Mua ${gName ?? "trái cây"} tươi, giao tận nhà tại TP. Hà Nội.`);

  const [items, setItems] = useState<Card[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: unknown; more: boolean }>({ loading: true, error: null, more: false });
  const url = (cursor?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (groupId) p.set("groupId", groupId);
    if (sort !== "popular") p.set("sort", sort);
    if (cursor) p.set("cursor", cursor);
    return "/products" + (p.size ? "?" + p : "");
  };
  useEffect(() => {
    let live = true;
    setState({ loading: true, error: null, more: false });
    api<{ items: Card[]; nextCursor: string | null }>(url()).then(
      (r) => { if (live) { setItems(r.items); setNext(r.nextCursor); setState({ loading: false, error: null, more: false }); } },
      (e) => live && setState({ loading: false, error: e, more: false }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, groupId, sort]);
  useEffect(() => { setPf(NO_PF); }, [q, groupId]);
  const more = async () => {
    if (!next) return;
    setState((s) => ({ ...s, more: true }));
    try {
      const r = await api<{ items: Card[]; nextCursor: string | null }>(url(next));
      setItems((a) => [...a, ...r.items]);
      setNext(r.nextCursor);
      setState((s) => ({ ...s, more: false }));
    } catch (e) { setState((s) => ({ ...s, more: false, error: e })); }
  };
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(location.search);
    if (v) p.set(k, v); else p.delete(k);
    navigate(`/san-pham${p.size ? "?" + p : ""}`, true);
  };
  const origins = useMemo(() => [...new Set(items.map((p) => p.origin ?? "Khác"))].sort((a, b) => a.localeCompare(b, "vi")), [items]);
  const shown = applyPf(items, pf, inStock);
  const nFilters = (groupId ? 1 : 0) + pf.origins.length + (pf.price != null || pf.pmin || pf.pmax ? 1 : 0) + (inStock ? 1 : 0);
  const toggleOrigin = (o: string) => setPf((f) => ({ ...f, origins: f.origins.includes(o) ? f.origins.filter((x) => x !== o) : [...f.origins, o] }));
  const clearAll = () => { setPf(NO_PF); setInStock(false); if (groupId) set("groupId", ""); };
  const title = q ? <>Kết quả cho “{q}”</> : gName ?? "Tất cả trái cây";

  const sortSel = (id: string) => (
    <label className="sort-sel" htmlFor={id}>Sắp xếp
      <select id={id} value={sort} onChange={(e) => set("sort", e.target.value === "popular" ? "" : e.target.value)}>
        {SORTS.map((s) => <option key={s.v} value={s.v}>{s.t}</option>)}
      </select>
    </label>
  );
  const originBlock = origins.length > 1 && (
    <div className="fbox">
      <h2>Xuất xứ</h2>
      {origins.map((o) => (
        <label key={o} className="fcheck"><input type="checkbox" checked={pf.origins.includes(o)} onChange={() => toggleOrigin(o)} /><span>{o}</span><span className="fc">{items.filter((p) => (p.origin ?? "Khác") === o).length}</span></label>
      ))}
    </div>
  );

  return (
    <div className="wrap page">
      <nav className="crumbs" aria-label="Đường dẫn"><Link to="/">Trang chủ</Link><span aria-hidden="true">/</span>{gName || q ? <><Link to="/san-pham">Danh mục</Link><span aria-hidden="true">/</span><span>{q ? `Tìm “${q}”` : gName}</span></> : <span>Danh mục</span>}</nav>
      <div className="cat-layout">
        <aside className="side-filters" aria-label="Bộ lọc">
          <div className="fbox">
            <h2>Nhóm hàng</h2>
            <button type="button" className={`fl ${!groupId ? "on" : ""}`} onClick={() => set("groupId", "")} aria-pressed={!groupId}>Tất cả</button>
            {chipGroups.map((g) => <button key={g.id} type="button" className={`fl ${String(g.id) === groupId ? "on" : ""}`} onClick={() => set("groupId", String(g.id))} aria-pressed={String(g.id) === groupId}>{g.name}</button>)}
          </div>
          {originBlock}
          <div className="fbox">
            <h2>Giá mỗi đơn vị</h2>
            {PRICES.map((r, i) => (
              <label key={r.t} className="fcheck"><input type="checkbox" checked={pf.price === i} onChange={() => setPf((f) => ({ ...f, price: f.price === i ? null : i, pmin: "", pmax: "" }))} /><span>{r.t}</span></label>
            ))}
            <div className="fprice">
              <input aria-label="Giá thấp nhất" inputMode="numeric" placeholder="Từ" value={pf.pmin} onChange={(e) => setPf((f) => ({ ...f, pmin: e.target.value.replace(/\D/g, ""), price: null }))} />
              <span aria-hidden="true">–</span>
              <input aria-label="Giá cao nhất" inputMode="numeric" placeholder="Đến" value={pf.pmax} onChange={(e) => setPf((f) => ({ ...f, pmax: e.target.value.replace(/\D/g, ""), price: null }))} />
            </div>
          </div>
          <div className="fbox"><label className="fcheck" style={{ borderTop: 0 }}><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /><span>Chỉ hiện còn hàng</span></label></div>
        </aside>

        <div style={{ minWidth: 0 }}>
          <div className="cat-head">
            <div><h1>{title}</h1><span className="muted">{state.loading ? "Đang tải…" : `${shown.length} sản phẩm${next ? "+" : ""} · giá theo đơn vị bán, hàng cân chốt theo cân thực tế`}</span></div>
            <div className="sort-sel d-only">{sortSel("sort-d")}</div>
          </div>
          <div className="mfilter-bar">
            <button type="button" className="btn ghost" onClick={() => setSheet(true)}><Icon n="filter" size={18} />Lọc{nFilters ? ` (${nFilters})` : ""}</button>
            {sortSel("sort-m")}
          </div>
          {nFilters > 0 && (
            <div className="active-f">
              <span>Đang lọc:</span>
              {groupId && gName && <span className="chip">Nhóm: {gName}</span>}
              {pf.origins.map((o) => <span key={o} className="chip">{o}</span>)}
              {(pf.price != null || pf.pmin || pf.pmax) && <span className="chip">Giá: {pf.price != null ? PRICES[pf.price].t : `${pf.pmin ? money(Number(pf.pmin)) : "…"} – ${pf.pmax ? money(Number(pf.pmax)) : "…"}`}</span>}
              {inStock && <span className="chip">Còn hàng</span>}
              <button type="button" className="chip btn-chip" onClick={clearAll}>Xoá bộ lọc</button>
            </div>
          )}

          {state.loading ? <Loading /> : state.error && !items.length ? <ErrorBox error={state.error} onRetry={() => set("", "")} /> : shown.length === 0 ? (
            <Empty title={q ? `Không tìm thấy “${q}”` : "Chưa có sản phẩm phù hợp"} art>
              <p>Thử từ khoá khác, bỏ bớt bộ lọc hoặc xem tất cả trái cây.</p>
              <Link to="/san-pham" className="btn">Xem tất cả</Link>
            </Empty>
          ) : (
            <>
              <p className="sr-only" role="status">{shown.length} sản phẩm</p>
              <div className="grid">{shown.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} />)}</div>
              {typeof state.error === "object" && state.error && <p className="hint err" role="alert">{errMsg(state.error)}</p>}
              {next && <div className="center" style={{ marginTop: 16 }}><button className="btn ghost" onClick={more} disabled={state.more}>{state.more ? "Đang tải…" : "Xem thêm"}</button></div>}
            </>
          )}
        </div>
      </div>

      {sheet && (
        <>
          <div className="fsheet-bg" onClick={() => setSheet(false)} />
          <section className="fsheet" role="dialog" aria-modal="true" aria-label="Bộ lọc">
            <span className="grab" aria-hidden="true" />
            <div className="sec-head"><h2>Bộ lọc</h2><button type="button" className="more" style={{ background: "none", border: 0, cursor: "pointer", color: "var(--brand)" }} onClick={clearAll}>Xoá tất cả</button></div>
            <h3>Nhóm hàng</h3>
            <div className="fchips">
              <button type="button" className={`fchip ${!groupId ? "on" : ""}`} aria-pressed={!groupId} onClick={() => set("groupId", "")}>Tất cả</button>
              {chipGroups.map((g) => <button key={g.id} type="button" className={`fchip ${String(g.id) === groupId ? "on" : ""}`} aria-pressed={String(g.id) === groupId} onClick={() => set("groupId", String(g.id))}>{g.name}</button>)}
            </div>
            {origins.length > 1 && (<><h3>Xuất xứ</h3><div className="fchips">{origins.map((o) => <button key={o} type="button" className={`fchip ${pf.origins.includes(o) ? "on" : ""}`} aria-pressed={pf.origins.includes(o)} onClick={() => toggleOrigin(o)}>{o}</button>)}</div></>)}
            <h3>Giá</h3>
            <div className="fchips">{PRICES.map((r, i) => <button key={r.t} type="button" className={`fchip ${pf.price === i ? "on" : ""}`} aria-pressed={pf.price === i} onClick={() => setPf((f) => ({ ...f, price: f.price === i ? null : i, pmin: "", pmax: "" }))}>{r.t}</button>)}</div>
            <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> Chỉ hiện còn hàng</label>
            <button type="button" className="btn lg block" onClick={() => setSheet(false)}>Xem {shown.length} sản phẩm</button>
          </section>
        </>
      )}
    </div>
  );
}
