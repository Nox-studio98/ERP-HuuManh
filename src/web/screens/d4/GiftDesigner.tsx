import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, get, post, put } from "../../api";
import { Badge, Banner, Button, Card, DecInput, EmptyState, Input, MoneyInput, QtyStepper, Segmented, Select, Sheet, Spinner } from "../../components/ui";
import { toast } from "../../components/toast";
import { fmtDate, money, qtyText, unitLabel } from "../../format";
import { useCan } from "../../store";
import { useCatalog } from "./shared";
import { num0, pct, suggest, times, type PriceCfg } from "./gift-calc";

type Cmp = { productId: number; qty: number };
type Extra = { name: string; amount: number };
const isPackGroup = (g?: { name: string; isPackaging?: boolean | number } | null) => !!g && (!!g.isPackaging || /bao bì|trang trí/i.test(g.name));
const msg = (e: unknown) => (e instanceof ApiError ? e.message : "Có lỗi xảy ra");

/** Màn "Thiết kế giỏ quà": chọn hàng → thành phần (trái cây / bao bì / chi phí khác) → giá vốn → đặt giá → đóng giỏ. */
export default function GiftDesigner({ onAssemble }: { onAssemble: (pid: number, qty: number) => void }) {
  const can = useCan();
  const seeCost = can("prices.view_cost");
  const canEdit = can("products.write");
  const canPrice = can("prices.write") && seeCost;
  const cat = useCatalog();
  const [list, setList] = useState<any>(null);
  const [pid, setPid] = useState(0);
  const [view, setView] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cmps, setCmps] = useState<Cmp[]>([]);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [size, setSize] = useState("M");
  const [pr, setPr] = useState<PriceCfg & { minPct: string }>({ mode: "margin", marginBp: 3500, markupMilli: 1600, roundTo: 50000, manualPrice: 0, minPct: "" });
  const [dirtyD, setDirtyD] = useState(false);
  const [dirtyP, setDirtyP] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<"" | "new" | "variant" | "dup">("");
  const [q, setQ] = useState("");
  const [grp, setGrp] = useState(0);
  const [err, setErr] = useState("");

  const reloadList = () => get("/gift/templates", undefined, { silent: true }).then(setList).catch(() => setList({ templates: [], loose: [] }));
  const adopt = (v: any) => {
    setView(v);
    setCmps(v.components.map((c: any) => ({ productId: c.productId, qty: c.qty })));
    setExtras((v.extraCosts ?? []).map((x: any) => ({ name: x.name, amount: x.amount ?? 0 })));
    setSize(v.sizeLabel);
    if (v.pricing) setPr({ mode: v.pricing.mode, marginBp: v.pricing.marginBp, markupMilli: v.pricing.markupMilli, roundTo: v.pricing.roundTo, manualPrice: v.pricing.manualPrice ?? v.pricing.currentPrice ?? 0, minPct: v.pricing.minMarginBp == null ? "" : String(v.pricing.minMarginBp / 100) });
    setDirtyD(false); setDirtyP(false); setErr("");
  };
  const load = async (id: number) => {
    setLoading(true);
    try { adopt(await get(`/gift/designs/${id}`, undefined, { silent: true })); } catch (e) { setView(null); setErr(msg(e)); } finally { setLoading(false); }
  };
  useEffect(() => { reloadList(); }, []);
  // chọn giỏ đầu tiên khi mở màn; nếu giỏ đang chọn biến mất khỏi danh sách thì chọn lại
  useEffect(() => {
    if (!list || pid) return;
    const first = list.templates.flatMap((t: any) => t.variants)[0] ?? list.loose[0];
    if (first) setPid(first.productId); else setLoading(false);
  }, [list, pid]);
  useEffect(() => { if (pid) load(pid); }, [pid]); // eslint-disable-line

  const allBaskets: any[] = useMemo(() => (list ? [...list.templates.flatMap((t: any) => t.variants), ...list.loose] : []), [list]);
  const curTpl = list?.templates.find((t: any) => t.variants.some((v: any) => v.productId === pid));
  const alertCount = allBaskets.filter((v) => v.marginAlert).length;
  const choose = (id: number) => {
    if (id === pid) return;
    if ((dirtyD || dirtyP) && !window.confirm("Bạn có thay đổi chưa lưu. Chuyển giỏ sẽ bỏ các thay đổi này?")) return;
    setPid(id);
  };

  // ---- tính trực tiếp theo số đang nhập ----
  const groupOf = (id: number) => cat.groups.find((g) => g.id === cat.byId.get(id)?.groupId) as any;
  const rows = cmps.map((c) => {
    const vc = view?.components.find((x: any) => x.productId === c.productId);
    const p = cat.byId.get(c.productId);
    const unitCost: number | null = vc?.unitCost ?? p?.avgCost ?? null;
    const kind: "fruit" | "packaging" = vc?.kind ?? (isPackGroup(groupOf(c.productId)) ? "packaging" : "fruit");
    return { ...c, name: vc?.name ?? p?.name ?? "SP #" + c.productId, unit: vc?.baseUnit ?? p?.baseUnit ?? "", unitCost, line: unitCost == null ? 0 : Math.round(unitCost * c.qty), kind, vc };
  });
  const fruit = rows.filter((r) => r.kind === "fruit").reduce((s, r) => s + r.line, 0);
  const pack = rows.filter((r) => r.kind === "packaging").reduce((s, r) => s + r.line, 0);
  const extra = extras.reduce((s, x) => s + (x.amount || 0), 0);
  const total = fruit + pack + extra;
  const noCost = rows.filter((r) => r.unitCost == null);
  const sug = seeCost ? suggest(total, pr) : null;
  const retailFruit: number | null = view?.pricing?.retailFruitTotal == null ? null : rows.filter((r) => r.kind === "fruit").reduce((s, r) => s + Math.round((r.vc?.retailPrice ?? cat.byId.get(r.productId)?.price ?? 0) * r.qty), 0);
  const curPrice: number | null = view?.pricing?.currentPrice ?? null;
  const minBp = pr.minPct.trim() === "" ? (view?.pricing?.effectiveMinMarginBp ?? 3000) : Math.round(Number(pr.minPct.replace(",", ".")) * 100);
  const curMargin = curPrice != null && total > 0 ? Math.round(((curPrice - total) * 10000) / curPrice) : null;
  const belowMin = seeCost && curMargin != null && curMargin < minBp;
  const maxQty: number = view?.assemble?.maxQty ?? 0;

  // ---- thao tác ----
  const setCmpQty = (id: number, qty: number) => { setCmps((x) => x.map((c) => (c.productId === id ? { ...c, qty } : c))); setDirtyD(true); };
  const toggle = (id: number) => {
    setDirtyD(true);
    setCmps((x) => (x.some((c) => c.productId === id) ? x.filter((c) => c.productId !== id) : [...x, { productId: id, qty: cat.byId.get(id)?.baseUnit === "kg" ? 0.5 : 1 }]));
  };
  const patchPr = (p: Partial<typeof pr>) => { setPr((x) => ({ ...x, ...p })); setDirtyP(true); };

  const saveDesign = async (silent = false) => {
    const r = await put(`/gift/designs/${pid}`, { version: view.version, sizeLabel: size.trim() || undefined, components: cmps.map((c) => ({ productId: c.productId, qty: c.qty })), ...(seeCost ? { extraCosts: extras.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), amount: x.amount || 0 })) } : {}) }, { silent: true });
    if (!silent) toast("Đã lưu thiết kế giỏ", "ok");
    adopt(r); reloadList();
    return r;
  };
  const wrap = async (fn: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await fn(); } catch (e) {
      const m = e instanceof ApiError && e.code === "version_conflict" ? "Giỏ vừa được người khác sửa. Hãy tải lại rồi làm lại." : msg(e);
      setErr(m); toast(m, "error");
    } finally { setBusy(false); }
  };
  const onSave = () => wrap(async () => { if (dirtyD) await saveDesign(); else toast("Không có thay đổi để lưu", "ok"); });
  const savePricing = async (ver: number) => {
    const minTxt = pr.minPct.trim();
    return put(`/gift/designs/${pid}/pricing`, {
      version: ver, mode: pr.mode, marginBp: pr.marginBp, markupMilli: pr.markupMilli, roundTo: pr.roundTo,
      ...(pr.mode === "manual" ? { manualPrice: pr.manualPrice } : {}),
      minMarginBp: minTxt === "" ? null : Math.round(Number(minTxt.replace(",", ".")) * 100),
    }, { silent: true });
  };
  const onApply = () => wrap(async () => {
    let ver = view.version;
    if (dirtyD) ver = (await saveDesign(true)).version;
    const r = await savePricing(ver);
    const a = await post(`/gift/designs/${pid}/apply-price`, {}, { silent: true });
    adopt(a.view); reloadList(); cat.reload();
    void r;
    toast(a.status === "active" ? `Đã áp giá bán ${money(a.unitPrice)}` : `Đã gửi yêu cầu duyệt giá ${money(a.unitPrice)}`, "ok");
  });

  const catProducts = useMemo(() => {
    const giftG = cat.groups.find((g) => /giỏ quà/i.test(g.name))?.id;
    const k = q.trim().toLowerCase();
    return cat.products.filter((p) => p.groupId !== giftG && (!grp || p.groupId === grp) && (!k || p.name.toLowerCase().includes(k) || p.sku.toLowerCase().includes(k)))
      .sort((a, b) => Number((b.availableMilli ?? 0) > 0) - Number((a.availableMilli ?? 0) > 0) || a.name.localeCompare(b.name, "vi")).slice(0, 80);
  }, [cat.products, cat.groups, q, grp]);
  const groupsForChips = cat.groups.filter((g) => !/giỏ quà/i.test(g.name));

  if (list && !allBaskets.length && !loading)
    return (
      <div className="stack">
        <Card><EmptyState title="Chưa có giỏ quà nào" hint="Tạo mẫu giỏ đầu tiên: khai báo trái cây, bao bì, chi phí khác rồi đặt giá bán." action={canEdit && <Button onClick={() => setSheet("new")}>+ Giỏ mới</Button>} /></Card>
        <NewSheet open={sheet === "new"} onClose={() => setSheet("")} onDone={(id) => { setSheet(""); reloadList(); setPid(id); }} />
      </div>
    );

  const price = sug?.price ?? null;
  return (
    <div className="gd">
      <div className="gd-top">
        <div className="gd-pick">
          <Select label="Giỏ đang thiết kế" value={pid || ""} onChange={(e) => choose(Number(e.target.value))}>
            {(list?.templates ?? []).map((t: any) => <optgroup key={t.id} label={t.name}>{t.variants.map((v: any) => <option key={v.productId} value={v.productId}>{t.name} — size {v.sizeLabel}{v.marginAlert ? "  ⚠" : ""}</option>)}</optgroup>)}
            {(list?.loose?.length ?? 0) > 0 && <optgroup label="Giỏ chưa gán mẫu">{list.loose.map((v: any) => <option key={v.productId} value={v.productId}>{v.name}{v.marginAlert ? "  ⚠" : ""}</option>)}</optgroup>}
          </Select>
          {alertCount > 0 && <Badge tone="danger">{alertCount} giỏ biên thấp</Badge>}
        </div>
        <div className="gd-actions">
          {canEdit && <Button variant="ghost" onClick={() => setSheet("new")}>+ Giỏ mới</Button>}
          {canEdit && curTpl && <Button variant="ghost" className="hide-m" onClick={() => setSheet("dup")}>Nhân bản mẫu</Button>}
          {canEdit && <Button variant="ghost" loading={busy} disabled={!dirtyD || !view} onClick={onSave}>Lưu thiết kế</Button>}
          {canPrice && <Button className="hide-m" loading={busy} disabled={!view || !sug || noCost.length > 0 || (!rows.length)} onClick={onApply}>Lưu &amp; áp giá bán</Button>}
        </div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}

      {loading || !view ? <Spinner /> : (
        <div className="gd-grid">
          {/* CỘT 1: chọn hàng */}
          <section className="card gd-cat">
            <div className="gd-hd"><h2>Thêm hàng</h2>{seeCost && <span className="small muted">theo giá vốn BQ</span>}</div>
            <Input label="Tìm trái cây, bao bì, thiệp…" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chips scroll" role="group" aria-label="Nhóm hàng" style={{ marginTop: 10 }}>
              <button className="chip" aria-pressed={grp === 0} onClick={() => setGrp(0)}>Tất cả</button>
              {groupsForChips.map((g) => <button key={g.id} className="chip" aria-pressed={grp === g.id} onClick={() => setGrp(g.id)}>{g.name}</button>)}
            </div>
            <div className="gd-pl" role="list" aria-label="Danh sách hàng để thêm">
              {catProducts.length === 0 && <div className="muted small">Không có mặt hàng phù hợp.</div>}
              {catProducts.map((p) => {
                const inn = cmps.some((c) => c.productId === p.id);
                const pk = isPackGroup(groupOf(p.id));
                return (
                  <div key={p.id} role="listitem" className={"gd-pi" + (inn ? " in" : "")}>
                    <div className="gd-ico" aria-hidden="true">{pk ? "🎀" : "🍎"}</div>
                    <div className="gd-pn"><b>{p.name}</b><div className="small muted">{seeCost && p.avgCost ? `Vốn ${num0(p.avgCost)}/${unitLabel(p.baseUnit)} · ` : ""}tồn {qtyText(p.availableMilli, p.baseUnit)}</div></div>
                    {canEdit && <button type="button" className="gd-add" aria-label={(inn ? "Bỏ " : "Thêm ") + p.name} aria-pressed={inn} onClick={() => toggle(p.id)}>{inn ? "✓" : "+"}</button>}
                  </div>
                );
              })}
            </div>
          </section>

          {/* CỘT 2: giỏ + thành phần */}
          <section className="stack gd-basket">
            <div className="card">
              <div className="gd-bh">
                <div className="gd-cover" aria-hidden="true">🧺</div>
                <div className="gd-bt">
                  <div className="small muted">{curTpl ? `Mẫu giỏ · ${curTpl.name}` : "Giỏ chưa gán mẫu"} · {view.sku}</div>
                  <div className="gd-name">{view.name}</div>
                </div>
                <div className="gd-badges">
                  {belowMin && <Badge tone="danger">Biên {pct(curMargin)} &lt; {pct(minBp, 0)}</Badge>}
                  {view.pricing?.pendingPrice && <Badge tone="info">Chờ duyệt giá {money(view.pricing.pendingPrice.unitPrice)}</Badge>}
                </div>
              </div>
              <div className="gd-vars" role="group" aria-label="Biến thể size">
                {view.variants.map((v: any) => (
                  <button key={v.productId} type="button" className={"gd-var" + (v.productId === pid ? " on" : "")} aria-pressed={v.productId === pid} onClick={() => choose(v.productId)}>
                    <span className="small muted">Size {v.sizeLabel}</span><b className="num">{v.price != null ? num0(v.price) + "đ" : "chưa có giá"}</b>
                  </button>
                ))}
                {canEdit && <Button size="sm" variant="soft" className="gd-addvar" onClick={() => setSheet("variant")}>+ Biến thể</Button>}
              </div>
              {canEdit && <div className="gd-size"><Input label="Tên size của giỏ này" value={size} maxLength={20} onChange={(e) => { setSize(e.target.value); setDirtyD(true); }} /></div>}
            </div>

            <Card title="Thành phần cho 1 giỏ" actions={<Badge tone={maxQty > 0 ? "ok" : "warn"}>Đóng được tối đa {maxQty} giỏ</Badge>}>
              {rows.length === 0 && extras.length === 0 && <EmptyState title="Chưa có thành phần" hint="Chọn trái cây và bao bì ở cột “Thêm hàng”, hoặc bấm + Chi phí khác." />}
              <CompTable title="Trái cây" rows={rows.filter((r) => r.kind === "fruit")} total={total} seeCost={seeCost} canEdit={canEdit} onQty={setCmpQty} onDel={toggle} />
              <CompTable title="Bao bì & trang trí" rows={rows.filter((r) => r.kind === "packaging")} total={total} seeCost={seeCost} canEdit={canEdit} onQty={setCmpQty} onDel={toggle} />
              {(extras.length > 0 || seeCost) && (
                <>
                  <div className="gd-sec">Chi phí khác</div>
                  {extras.length === 0 && <div className="small muted">Nhập tay, không trừ kho (vd công đóng giỏ).</div>}
                  {extras.map((x, i) => (
                    <div className="gd-extra" key={i}>
                      <div className="gd-en"><input className="input" aria-label="Tên chi phí" placeholder="Công đóng giỏ" value={x.name} disabled={!canEdit || !seeCost} onChange={(e) => { setExtras((a) => a.map((y, j) => (j === i ? { ...y, name: e.target.value } : y))); setDirtyD(true); }} /><div className="small muted">Nhập tay, không trừ kho</div></div>
                      <input className="input num" aria-label={`Số tiền ${x.name || "chi phí khác"}`} inputMode="numeric" value={x.amount ? num0(x.amount) : ""} placeholder="0" disabled={!canEdit || !seeCost}
                        onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, "") || "0", 10); setExtras((a) => a.map((y, j) => (j === i ? { ...y, amount: n } : y))); setDirtyD(true); }} />
                      {canEdit && seeCost && <button type="button" className="gd-x" aria-label={`Bỏ ${x.name || "chi phí"}`} onClick={() => { setExtras((a) => a.filter((_, j) => j !== i)); setDirtyD(true); }}>×</button>}
                    </div>
                  ))}
                </>
              )}
              {canEdit && seeCost && <div className="row wrap" style={{ marginTop: 12 }}><Button size="sm" variant="ghost" onClick={() => { setExtras((a) => [...a, { name: "", amount: 0 }]); setDirtyD(true); }}>+ Chi phí khác</Button></div>}
              {!canEdit && <div className="hint">Cần quyền sửa hàng hoá để đổi thành phần.</div>}
            </Card>
          </section>

          {/* CỘT 3: định giá */}
          <section className="stack gd-price">
            {seeCost ? (
              <>
                <Card title="Giá vốn 1 giỏ">
                  <div className="gd-stackbar" role="img" aria-label={`Giá vốn gồm trái cây ${num0(fruit)}, bao bì ${num0(pack)}, chi phí khác ${num0(extra)}`}>
                    {total > 0 && <><i style={{ width: `${(fruit * 100) / total}%`, background: "var(--accent)" }} /><i style={{ width: `${(pack * 100) / total}%`, background: "#d9a441" }} /><i style={{ width: `${(extra * 100) / total}%`, background: "var(--info)" }} /></>}
                  </div>
                  <div className="gd-legend"><span><i style={{ background: "var(--accent)" }} />Trái cây</span><span><i style={{ background: "#d9a441" }} />Bao bì</span><span><i style={{ background: "var(--info)" }} />Chi phí khác</span></div>
                  <div className="gd-kvs">
                    <div className="gd-kv"><span className="muted">Trái cây</span><span className="num">{num0(fruit)}</span></div>
                    <div className="gd-kv"><span className="muted">Bao bì &amp; trang trí</span><span className="num">{num0(pack)}</span></div>
                    <div className="gd-kv"><span className="muted">Chi phí khác</span><span className="num">{num0(extra)}</span></div>
                    <div className="gd-kv t"><span>Tổng giá vốn</span><span className="num" data-testid="gd-cost">{num0(total)}đ</span></div>
                  </div>
                  {noCost.length > 0 && <div className="gd-note warn" style={{ marginTop: 10 }}>Chưa có giá vốn cho: {noCost.map((r) => r.name).join(", ")}. Hãy nhập hàng trước khi áp giá.</div>}
                </Card>

                <Card title="Đặt giá bán">
                  <Segmented className="gd-seg" value={pr.mode} onChange={(v) => patchPr({ mode: v })} options={[{ v: "margin", label: "Biên lãi" }, { v: "markup", label: "Hệ số" }, { v: "manual", label: "Nhập giá" }]} />
                  {pr.mode === "margin" && (
                    <div className="gd-ctl">
                      <div className="gd-line"><span className="muted">Biên lãi mục tiêu</span><b className="num" data-testid="gd-margin">{pct(pr.marginBp, 0)}</b></div>
                      <input type="range" className="gd-range" aria-label="Biên lãi mục tiêu" min={1000} max={6000} step={100} value={Math.min(6000, Math.max(1000, pr.marginBp))} onChange={(e) => patchPr({ marginBp: Number(e.target.value) })} />
                      <div className="gd-ticks"><span>10%</span><span>25%</span><span>40%</span><span>60%</span></div>
                    </div>
                  )}
                  {pr.mode === "markup" && <div className="gd-ctl"><DecInput label="Hệ số nhân giá vốn" value={pr.markupMilli / 1000} onChange={(n) => patchPr({ markupMilli: Math.max(1000, Math.round(n * 1000)) })} /></div>}
                  {pr.mode === "manual" && <div className="gd-ctl"><MoneyInput label="Giá bán (₫)" value={pr.manualPrice} onChange={(n) => patchPr({ manualPrice: n })} /></div>}
                  {pr.mode !== "manual" && (
                    <div className="gd-line wrap" style={{ marginTop: 12 }}>
                      <span className="muted">Làm tròn lên</span>
                      <Segmented className="gd-seg sm" value={String(pr.roundTo)} onChange={(v) => patchPr({ roundTo: Number(v) })} options={[{ v: "1000", label: "1.000" }, { v: "10000", label: "10.000" }, { v: "50000", label: "50.000" }]} />
                    </div>
                  )}
                  <div className="small muted" style={{ marginTop: 14 }}>Giá bán đề xuất</div>
                  <div className="gd-bigprice num" data-testid="gd-price">{price != null ? num0(price) + "đ" : "—"}</div>
                  {sug && pr.mode !== "manual" && <div className="small muted">Giá tính ra {num0(sug.raw)}đ{sug.price !== sug.raw ? " → làm tròn lên" : ""}</div>}
                  <div className="gd-opts">
                    <div className="gd-opt"><span className="small muted">Lãi/giỏ</span><b className="num">{sug ? num0(sug.profit) : "—"}</b></div>
                    <div className="gd-opt on"><span className="small muted">Biên thực</span><b className="num" data-testid="gd-real">{sug ? pct(sug.realMarginBp) : "—"}</b></div>
                    <div className="gd-opt"><span className="small muted">Hệ số</span><b className="num">{sug ? times(sug.markupMilli) : "—"}</b></div>
                  </div>
                  {retailFruit != null && (
                    <div className="gd-cmp">
                      <div className="gd-line"><span className="small muted">Khách mua lẻ trái cây</span><b className="num">{num0(retailFruit)}đ</b></div>
                      <div className="gd-line"><span className="small muted">Phần giỏ + gói quà</span><b className="num">{price != null ? num0(price - retailFruit) + "đ" : "—"}</b></div>
                    </div>
                  )}
                  {curPrice != null && <div className="gd-line small" style={{ marginTop: 10 }}><span className="muted">Giá đang bán</span><span className="num"><b>{num0(curPrice)}đ</b> · biên {pct(curMargin)}</span></div>}
                  {canPrice && <div className="gd-minrow"><Input label="Ngưỡng cảnh báo biên của giỏ này (%)" type="text" inputMode="decimal" placeholder={String((view.pricing?.effectiveMinMarginBp ?? 3000) / 100) + " (mặc định)"} value={pr.minPct} onChange={(e) => patchPr({ minPct: e.target.value.replace(/[^\d.,]/g, "") })} /></div>}
                  {!canPrice && <div className="hint" style={{ marginTop: 10 }}>Cần quyền sửa giá để áp giá bán.</div>}
                </Card>

                {belowMin && <div className="gd-note danger" role="alert"><span aria-hidden="true">⚠</span><div><b>Biên thực {pct(curMargin)} thấp hơn ngưỡng {pct(minBp, 0)}</b> — giá vốn thành phần đã tăng. Giá bán vẫn là {num0(curPrice)}đ, hệ thống không tự đổi; chỉnh giá ở trên rồi “Lưu &amp; áp giá bán” nếu cần.</div></div>}
              </>
            ) : (
              <Card title="Giá vốn & giá bán"><div className="hint">Giá vốn và định giá chỉ hiện cho người có quyền xem giá vốn.</div></Card>
            )}

            {(view.assemble.expiringComponents ?? []).length > 0 && (
              <div className="gd-note warn"><span aria-hidden="true">⚠</span><div>{view.assemble.expiringComponents.map((x: any, i: number) => <span key={x.productId}>{i > 0 && "; "}<b>{x.name} HSD {fmtDate(x.expiresAt)}</b></span>)} — giỏ đóng hôm nay hạn tối đa {fmtDate(view.assemble.expiresAt)}. Đổi lô hoặc thay thành phần để bán lâu hơn.</div></div>
            )}
            <div className="gd-note info"><span aria-hidden="true">ⓘ</span><div>Khi giá vốn thành phần tăng làm biên thực &lt; <b>{pct(minBp, 0)}</b>, hệ thống báo trên màn này và ở danh sách giỏ — giá bán không tự đổi.</div></div>
            <Button size="lg" block disabled={maxQty < 1 || !can("inventory.write") || dirtyD} onClick={() => onAssemble(pid, maxQty)}>{maxQty > 0 ? `Đóng ${maxQty} giỏ ngay từ kho` : "Chưa đủ hàng để đóng giỏ"}</Button>
            {dirtyD && <div className="hint">Lưu thiết kế trước khi đóng giỏ.</div>}
          </section>
        </div>
      )}

      {/* thanh chốt trên điện thoại */}
      {view && seeCost && (
        <div className="gd-mob" aria-label="Tóm tắt giá">
          <div className="gd-mm"><div><span>Giá vốn</span><b className="num">{num0(total)}</b></div><div><span>Giá bán</span><b className="num">{price != null ? num0(price) : "—"}</b></div><div><span>Biên</span><b className="num" style={{ color: sug && sug.realMarginBp < minBp ? "var(--danger)" : "var(--accent)" }}>{sug ? pct(sug.realMarginBp) : "—"}</b></div></div>
          {canPrice ? <Button loading={busy} disabled={!sug || noCost.length > 0 || !rows.length} onClick={onApply}>Lưu &amp; áp giá</Button> : canEdit ? <Button loading={busy} disabled={!dirtyD} onClick={onSave}>Lưu</Button> : null}
        </div>
      )}

      <NewSheet open={sheet === "new"} onClose={() => setSheet("")} onDone={(id) => { setSheet(""); reloadList(); setPid(id); }} />
      <VariantSheet open={sheet === "variant"} baseName={curTpl?.name ?? view?.name ?? ""} pid={pid} dirty={dirtyD} onClose={() => setSheet("")} onDone={(id) => { setSheet(""); reloadList(); setPid(id); }} />
      <DupSheet open={sheet === "dup"} tpl={curTpl} onClose={() => setSheet("")} onDone={(id) => { setSheet(""); reloadList(); setPid(id); }} />
    </div>
  );
}

function CompTable({ title, rows, total, seeCost, canEdit, onQty, onDel }: { title: string; rows: any[]; total: number; seeCost: boolean; canEdit: boolean; onQty: (id: number, q: number) => void; onDel: (id: number) => void }) {
  if (!rows.length) return null;
  return (
    <>
      <div className="gd-sec">{title}</div>
      <table className="gd-table">
        <thead><tr><th>Mặt hàng</th><th>Số lượng</th>{seeCost && <th className="r hide-m hide-n">Vốn/đv</th>}{seeCost && <th className="r">Giá vốn</th>}{seeCost && <th className="hide-m">Tỷ trọng</th>}<th /></tr></thead>
        <tbody>
          {rows.map((r) => {
            const share = total > 0 ? Math.round((r.line * 100) / total) : 0;
            return (
              <tr key={r.productId}>
                <td className="nm"><b>{r.name}</b>{r.vc?.expiresSoon && <div className="small"><Badge tone="warn">HSD {fmtDate(r.vc.earliestExpiresAt).slice(0, 5)}</Badge></div>}{r.vc && r.vc.availableMilli < Math.round(r.qty * 1000) && <div className="small"><Badge tone="danger">Tồn thiếu</Badge></div>}</td>
                <td className="qc">
                  {canEdit ? <QtyStepper label={`Số lượng ${r.name}`} value={r.qty} step={r.unit === "kg" ? 0.1 : 1} decimal onChange={(n) => onQty(r.productId, n)} /> : <b>{r.qty}</b>} <span className="small muted">{unitLabel(r.unit)}</span>
                </td>
                {seeCost && <td className="r num hide-m hide-n">{r.unitCost == null ? "—" : num0(r.unitCost)}</td>}
                {seeCost && <td className="r num">{r.unitCost == null ? "—" : num0(r.line)}</td>}
                {seeCost && <td className="hide-m sh"><span className="gd-bar"><i style={{ width: `${share}%` }} /></span><span className="small">{share}%</span></td>}
                <td>{canEdit && <button type="button" className="gd-x" aria-label={`Bỏ ${r.name}`} onClick={() => onDel(r.productId)}>×</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function NewSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (productId: number) => void }) {
  const [name, setName] = useState(""); const [size, setSize] = useState("M"); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    try { const r = await post("/gift/templates", { name: name.trim(), sizeLabel: size.trim() || "M" }, { silent: true }); toast(`Đã tạo giỏ “${name.trim()}”`, "ok"); setName(""); onDone(r.productId); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Giỏ mới" footer={<div className="stack" style={{ width: "100%" }}>{err && <div className="err" role="alert">{err}</div>}<Button block size="lg" loading={busy} disabled={name.trim().length < 2} onClick={go}>Tạo giỏ</Button></div>}>
      <div className="stack">
        <Input label="Tên mẫu giỏ (vd Giỏ Tết Phú Quý)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <Input label="Size đầu tiên" value={size} maxLength={20} onChange={(e) => setSize(e.target.value)} hint="Mỗi size là một sản phẩm giỏ quà riêng, có giá, thành phần và tồn riêng." />
      </div>
    </Sheet>
  );
}

function VariantSheet({ open, onClose, onDone, pid, baseName, dirty }: { open: boolean; onClose: () => void; onDone: (id: number) => void; pid: number; baseName: string; dirty: boolean }) {
  const [size, setSize] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    try { const r = await post(`/gift/designs/${pid}/variants`, { sizeLabel: size.trim() }, { silent: true }); toast(`Đã tạo biến thể size ${size.trim()}`, "ok"); setSize(""); onDone(r.productId); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Thêm biến thể size" footer={<div className="stack" style={{ width: "100%" }}>{err && <div className="err" role="alert">{err}</div>}<Button block size="lg" loading={busy} disabled={!size.trim()} onClick={go}>Tạo biến thể</Button></div>}>
      <div className="stack">
        <Banner tone="info">Tạo sản phẩm giỏ quà mới trong mẫu “{baseName}”, sao chép thành phần và chi phí khác của giỏ đang xem (giá bán chưa có, hãy đặt giá riêng).</Banner>
        {dirty && <Banner>Bạn có thay đổi chưa lưu — biến thể chỉ sao chép bản đã lưu.</Banner>}
        <Input label="Tên size (vd S, L, Lớn)" value={size} maxLength={20} onChange={(e) => setSize(e.target.value)} autoFocus />
      </div>
    </Sheet>
  );
}

function DupSheet({ open, onClose, onDone, tpl }: { open: boolean; onClose: () => void; onDone: (id: number) => void; tpl: any }) {
  const [name, setName] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const prev = useRef(""); useEffect(() => { if (open && prev.current !== tpl?.name) { setName(tpl ? tpl.name + " (bản sao)" : ""); prev.current = tpl?.name ?? ""; } }, [open, tpl]);
  const go = async () => {
    setBusy(true); setErr("");
    try { const r = await post(`/gift/templates/${tpl.id}/duplicate`, { name: name.trim() }, { silent: true }); toast(`Đã nhân bản thành “${name.trim()}”`, "ok"); onDone(r.firstProductId); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Nhân bản mẫu" footer={<div className="stack" style={{ width: "100%" }}>{err && <div className="err" role="alert">{err}</div>}<Button block size="lg" loading={busy} disabled={name.trim().length < 2 || !tpl} onClick={go}>Nhân bản</Button></div>}>
      <div className="stack">
        <Banner tone="info">Sao chép mọi biến thể size của mẫu “{tpl?.name}”: thành phần, chi phí khác và cách đặt giá. Giá bán và tồn không sao chép.</Banner>
        <Input label="Tên mẫu mới" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
    </Sheet>
  );
}
