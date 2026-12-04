import { useEffect, useMemo, useRef, useState } from "react";
import { get, put } from "../../api";
import { Badge, Button, Card, EmptyState, Input, Sheet, useDebounced } from "../../components/ui";
import { toast } from "../../components/toast";
import { money } from "../../format";
import { navigate } from "../../router";
import { DirtyBar, Handle, MoveButtons, Section, Switch, move, useDragSort } from "./cms-kit";
import { Img } from "./kit";
import { SkeletonPage, SkeletonRows } from "../../components/skeleton";

type Block = { key: string; enabled: boolean; config: any };
type Prod = { id: number; name: string; sku?: string; price: number | null; imageUrl: string | null; online?: boolean };
type MenuRow = { groupId: number; label: string; active: boolean };
type Group = { id: number; name: string };
type Home = { blocks: Block[]; dealProducts: Prod[]; menu: (MenuRow & { id: number })[]; groups: Group[]; stats: { activeBanners: number; publishedPosts: number; featuredProducts: number } };

const NAMES: Record<string, string> = { banner: "Banner", categories: "Danh mục", deals: "Giá tốt hôm nay", featured: "Sản phẩm nổi bật", reorder: "Mua lại nhanh", promises: "Cam kết", posts: "Bài viết" };
const MAX_DEALS = 10;
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Dòng menu mặc định: chưa cấu hình (bảng trống) = website dùng mọi nhóm hàng. Nhóm mới thêm sau vào menu đã cấu hình thì mặc định ẩn. */
function menuRowsOf(h: Home): MenuRow[] {
  if (!h.menu.length) return [...h.groups].sort((a, b) => a.name.localeCompare(b.name, "vi")).map((g) => ({ groupId: g.id, label: g.name, active: true }));
  const have = new Set(h.menu.map((m) => m.groupId));
  return [...h.menu.map((m) => ({ groupId: m.groupId, label: m.label, active: m.active })), ...h.groups.filter((g) => !have.has(g.id)).map((g) => ({ groupId: g.id, label: g.name, active: false }))];
}

/** Tab "Trang chủ & menu": khối trang chủ (kéo thả + bật/tắt), Giá tốt hôm nay, menu danh mục, 4 dòng cam kết. */
export function HomeTab({ go }: { go: (tab: "banners" | "posts" | "products") => void }) {
  const [home, setHome] = useState<Home | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [info, setInfo] = useState<Map<number, Prod>>(new Map());
  const [editing, setEditing] = useState("deals");
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const promRef = useRef<HTMLDivElement>(null);

  const apply = (h: Home) => {
    setHome(h); setBlocks(h.blocks.map((b) => ({ key: b.key, enabled: b.enabled, config: b.config })));
    setMenu(menuRowsOf(h)); setInfo(new Map(h.dealProducts.map((p) => [p.id, p])));
  };
  useEffect(() => { get("/cms/home").then(apply).catch(() => undefined); }, []);

  const baseBlocks = useMemo(() => home?.blocks ?? [], [home]);
  const baseMenu = useMemo(() => (home ? menuRowsOf(home) : []), [home]);
  const dnd = useDragSort((f, t) => setBlocks((b) => move(b, f, t)));
  const mdnd = useDragSort((f, t) => setMenu((m) => move(m, f, t)));
  const ddnd = useDragSort((f, t) => setBlocks((bs) => bs.map((b) => (b.key === "deals" ? { ...b, config: { ...b.config, productIds: move<number>(b.config.productIds ?? [], f, t) } } : b))));
  if (!home) return <SkeletonPage header={false} kpis={0} chart rows={4} cols={3} />;

  const upd = (key: string, patch: Partial<Block>) => setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  const cfg = (key: string) => blocks.find((b) => b.key === key)!.config;
  const deals = blocks.find((b) => b.key === "deals")!;
  const ids: number[] = deals.config.productIds ?? [];
  const setIds = (next: number[]) => upd("deals", { config: { ...deals.config, productIds: next } });

  // đếm thay đổi: thứ tự khối (1) + từng khối đổi bật/tắt/nội dung + menu (thứ tự 1 + từng nhóm đổi tên/ẩn)
  const orderChanged = !eq(blocks.map((b) => b.key), baseBlocks.map((b) => b.key));
  const blkChanged = blocks.filter((b) => { const o = baseBlocks.find((x) => x.key === b.key)!; return o.enabled !== b.enabled || !eq(o.config, b.config); }).length;
  const menuOrder = !eq(menu.map((m) => m.groupId), baseMenu.map((m) => m.groupId));
  const menuChanged = menu.filter((m) => { const o = baseMenu.find((x) => x.groupId === m.groupId); return !o || o.label !== m.label || o.active !== m.active; }).length;
  const blocksDirty = orderChanged || blkChanged > 0, menuDirty = menuOrder || menuChanged > 0;
  const count = (orderChanged ? 1 : 0) + blkChanged + (menuOrder ? 1 : 0) + menuChanged;

  const save = async () => {
    setBusy(true);
    try {
      let h = home;
      if (blocksDirty) h = await put("/cms/home/blocks", { blocks: blocks.map((b) => ({ key: b.key, enabled: b.enabled, config: b.key === "deals" ? { title: b.config.title, buttonLabel: b.config.buttonLabel ?? "", productIds: b.config.productIds ?? [] } : b.config })) });
      if (menuDirty) h = await put("/cms/menu", { items: menu.map((m) => ({ groupId: m.groupId, label: m.label.trim(), active: m.active })) });
      apply(h); toast("Đã lưu trang chủ và menu", "ok");
    } catch { /* toast */ } finally { setBusy(false); }
  };

  const sub = (b: Block) => {
    const st = home.stats;
    switch (b.key) {
      case "banner": return `Banner lớn đầu trang · ${st.activeBanners} banner đang chạy`;
      case "categories": return `Lối tắt tới nhóm hàng · lấy từ Menu danh mục (${menu.filter((m) => m.active).length} nhóm)`;
      case "deals": return `${ids.length}/${MAX_DEALS} sản phẩm · chọn tay`;
      case "featured": return `${st.featuredProducts} sản phẩm · theo cờ Nổi bật`;
      case "reorder": return "Khách đã đăng nhập thấy hàng từ đơn gần nhất";
      case "promises": return "4 dòng · sửa ở mục bên dưới";
      default: return `${st.publishedPosts} bài mới nhất${b.enabled ? "" : " · không hiện trên website"}`;
    }
  };
  const editBtn = (b: Block) => {
    if (b.key === "deals") return <Button size="sm" variant={editing === "deals" ? "primary" : "ghost"} onClick={() => setEditing("deals")}>{editing === "deals" ? "Đang sửa" : "Sửa"}</Button>;
    const to: Record<string, () => void> = {
      categories: () => menuRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      promises: () => promRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      banner: () => go("banners"), featured: () => go("products"), posts: () => go("posts"),
    };
    return to[b.key] ? <Button size="sm" variant="ghost" onClick={to[b.key]}>Sửa</Button> : null;
  };

  const prod = (id: number): Prod => info.get(id) ?? { id, name: `Sản phẩm #${id}`, price: null, imageUrl: null };
  const items: Prod[] = ids.map(prod);
  const moveDeal = (f: number, t: number) => setIds(move(ids, f, t));

  return (
    <div className="stack">
      <div className="cms-cols">
        <div className="stack">
          <Section title="Khối trên trang chủ" hint="Kéo tay nắm để đổi thứ tự; công tắc để bật hoặc ẩn khối.">
            <ol className="cms-rows" data-testid="block-list">
              {blocks.map((b, i) => (
                <li key={b.key} data-key={b.key} className={"cms-row" + (editing === b.key ? " sel" : "") + (!b.enabled ? " off" : "") + (dnd.over === i ? " over" : "")} {...dnd.rowProps(i)}>
                  <Handle {...dnd.handleProps(i)} />
                  <span className="cms-n" aria-hidden="true">{i + 1}</span>
                  <div className="grow"><div className="name">{NAMES[b.key]}</div><div className="cms-block-sub">{sub(b)}</div></div>
                  {editBtn(b)}
                  <MoveButtons i={i} n={blocks.length} onMove={(f, t) => setBlocks((x) => move(x, f, t))} what={`khối ${NAMES[b.key]}`} />
                  <Switch checked={b.enabled} onChange={(v) => upd(b.key, { enabled: v })} label={`${b.enabled ? "Ẩn" : "Hiện"} khối ${NAMES[b.key]}`} />
                </li>
              ))}
            </ol>
          </Section>

          {editing === "deals" && (
            <Section title="Sửa khối: Giá tốt hôm nay" hint={`Chọn sản phẩm hiện ở khối này. Tối đa ${MAX_DEALS} sản phẩm.`} aside={<Badge tone={ids.length >= MAX_DEALS ? "warn" : "info"}>{ids.length}/{MAX_DEALS} sản phẩm</Badge>}>
              <div className="grid2 cms-g2">
                <Input label="Tiêu đề khối" value={deals.config.title ?? ""} maxLength={60} onChange={(e) => upd("deals", { config: { ...deals.config, title: e.target.value } })} />
                <Input label="Chữ nút bên phải" value={deals.config.buttonLabel ?? ""} maxLength={30} onChange={(e) => upd("deals", { config: { ...deals.config, buttonLabel: e.target.value } })} />
              </div>
              <div className="field"><span className="lbl">Sản phẩm trong khối (kéo để đổi thứ tự)</span></div>
              {items.length === 0 ? <Card className="flat"><EmptyState title="Chưa chọn sản phẩm" hint="Khối sẽ không hiện trên website cho tới khi có sản phẩm." /></Card> : (
                <ol className="cms-rows" data-testid="deal-list">
                  {items.map((p, i) => (
                    <li key={p.id} className={"cms-row" + (ddnd.over === i ? " over" : "")} {...ddnd.rowProps(i)}>
                      <Handle {...ddnd.handleProps(i)} />
                      <span className="cms-n" aria-hidden="true">{i + 1}</span>
                      <div className="cms-deal grow"><Img src={p.imageUrl} size={40} /><div style={{ minWidth: 0 }}><div className="name truncate">{p.name}</div><div className="cms-block-sub">{p.price != null ? `${money(p.price)} · giá bán online hiện tại` : p.online === false ? "Không còn bán online" : "Chưa có giá online"}</div></div></div>
                      <MoveButtons i={i} n={items.length} onMove={moveDeal} what={`sản phẩm ${p.name}`} />
                      <button type="button" className="cms-mv" aria-label={`Bỏ ${p.name} khỏi khối`} onClick={() => setIds(ids.filter((x) => x !== p.id))}>✕</button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="row wrap"><Button variant="soft" disabled={ids.length >= MAX_DEALS} onClick={() => setPick(true)} data-testid="deal-add">+ Chọn nhiều sản phẩm</Button><span className="hint">Giá hiển thị là giá bán online hiện tại; khách đăng nhập thấy giá theo nhóm của họ.</span></div>
            </Section>
          )}

          <div ref={menuRef} className="cms-anchor">
            <Section title="Menu danh mục" hint="Chọn nhóm hàng hiện ở menu và khối Danh mục. Đổi tên hiển thị không đổi tên nhóm hàng trong kho.">
              {!menu.length ? <EmptyState title="Chưa có nhóm hàng" hint="Tạo nhóm hàng (danh mục) trước, rồi chọn nhóm hiện ở menu website." action={<Button onClick={() => navigate("/products?nhom=1")} data-testid="menu-create-groups">Tạo nhóm hàng</Button>} /> : (
                <ol className="cms-rows" data-testid="menu-list">
                  {menu.map((m, i) => {
                    const g = home.groups.find((x) => x.id === m.groupId);
                    return (
                      <li key={m.groupId} className={"cms-row cms-menu-row" + (!m.active ? " off" : "") + (mdnd.over === i ? " over" : "")} {...mdnd.rowProps(i)}>
                        <Handle {...mdnd.handleProps(i)} />
                        <span className="cms-n" aria-hidden="true">{i + 1}</span>
                        <span className="src truncate">{g?.name ?? `Nhóm #${m.groupId}`}</span>
                        <div className="lbl-in"><input className="input" style={{ width: "100%", minHeight: 40, padding: "0 10px", border: "1px solid var(--border)", borderRadius: "var(--r-md)", background: "var(--surface)" }} aria-label={`Tên hiển thị của ${g?.name}`} value={m.label} maxLength={40} onChange={(e) => setMenu((x) => x.map((r) => (r.groupId === m.groupId ? { ...r, label: e.target.value } : r)))} /></div>
                        <MoveButtons i={i} n={menu.length} onMove={(f, t) => setMenu((x) => move(x, f, t))} what={`nhóm ${g?.name}`} />
                        <Switch checked={m.active} onChange={(v) => setMenu((x) => x.map((r) => (r.groupId === m.groupId ? { ...r, active: v } : r)))} label={`${m.active ? "Ẩn" : "Hiện"} nhóm ${g?.name} ở menu`} />
                      </li>
                    );
                  })}
                </ol>
              )}
            </Section>
          </div>

          <div ref={promRef} className="cms-anchor">
            <Section title="4 dòng cam kết" hint="Hiện ở khối Cam kết trên trang chủ. Giữ tiêu đề ngắn, mô tả một câu.">
              {(cfg("promises").items ?? []).map((it: any, i: number) => (
                <div className="cms-prom" key={i}>
                  <Input label={`Dòng ${i + 1} · Tiêu đề`} value={it.title} maxLength={40} onChange={(e) => upd("promises", { config: { items: cfg("promises").items.map((x: any, j: number) => (j === i ? { ...x, title: e.target.value } : x)) } })} />
                  <Input label="Mô tả" value={it.desc} maxLength={140} onChange={(e) => upd("promises", { config: { items: cfg("promises").items.map((x: any, j: number) => (j === i ? { ...x, desc: e.target.value } : x)) } })} />
                </div>
              ))}
            </Section>
          </div>
        </div>

        <aside className="cms-aside" aria-label="Xem trước trang chủ">
          <div className="cms-prev" data-testid="home-preview">
            <div className="cms-prev-cap"><b>Xem trước trang chủ</b><span>Theo đúng thứ tự khối bên trái</span></div>
            <div className="cms-hp" style={{ padding: 12 }}>
              {blocks.map((b, i) => (
                <div key={b.key} className={`cms-hp-blk ${b.key}` + (!b.enabled ? " off" : "") + (editing === b.key ? " sel" : "")}>
                  <span className="cms-n" style={{ width: 20, height: 20, fontSize: ".7rem", background: "#eef1e9" }}>{i + 1}</span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="t">{b.key === "deals" ? deals.config.title || NAMES.deals : NAMES[b.key]}{!b.enabled && " · ẩn"}</div>
                    {b.key === "banner" && <div className="ban" />}
                    {b.key === "categories" && <div className="s">{menu.filter((m) => m.active).slice(0, 6).map((m) => <i key={m.groupId}>{m.label}</i>)}</div>}
                    {b.key === "deals" && <div className="s">{items.length ? items.slice(0, 4).map((p) => <i key={p.id}>{p.name}</i>) : "Chưa chọn sản phẩm"}</div>}
                    {b.key === "promises" && <div className="s">{(b.config.items ?? []).map((x: any, k: number) => <i key={k}>{x.title}</i>)}</div>}
                    {!["banner", "categories", "deals", "promises"].includes(b.key) && <div className="s">{sub(b)}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p className="hint">Khối bị ẩn (nét đứt) không hiện trên website. Thanh tiện ích, đầu trang và chân trang cố định.</p>
        </aside>
      </div>
      <DirtyBar count={count} saving={busy} onUndo={() => apply(home)} onSave={save} />
      {pick && <DealPicker have={ids} room={MAX_DEALS - ids.length} onClose={() => setPick(false)} onAdd={(ps) => { setInfo((m) => { const n = new Map(m); ps.forEach((p) => n.set(p.id, p)); return n; }); setIds([...ids, ...ps.map((p) => p.id)]); setPick(false); }} />}
    </div>
  );
}

function DealPicker({ have, room, onAdd, onClose }: { have: number[]; room: number; onAdd: (ps: Prod[]) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<Prod[] | null>(null);
  const [sel, setSel] = useState<Map<number, Prod>>(new Map());
  useEffect(() => { let live = true; get("/cms/online-products", { q: dq }, { silent: true }).then((r) => live && setRows(r.items ?? [])).catch(() => live && setRows([])); return () => { live = false; }; }, [dq]);
  const toggle = (p: Prod) => setSel((m) => { const n = new Map(m); if (n.has(p.id)) n.delete(p.id); else if (n.size < room) n.set(p.id, p); return n; });
  return (
    <Sheet open wide portal onClose={onClose} title="Chọn sản phẩm cho Giá tốt hôm nay"
      footer={<div className="row between wrap" style={{ width: "100%" }}><span><b>Đã chọn {sel.size}</b><span className="muted small"> · còn {room - sel.size} chỗ trong khối</span></span><span className="row"><Button variant="ghost" onClick={onClose}>Huỷ</Button><Button disabled={!sel.size} onClick={() => onAdd([...sel.values()])} data-testid="deal-confirm">Thêm {sel.size} sản phẩm</Button></span></div>}>
      <div className="stack">
        <Input label="Tìm sản phẩm đang bán online" placeholder="Tên hoặc mã hàng…" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
        {rows === null ? <SkeletonRows rows={4} height={48} /> : !rows.length ? <div className="hint">Không có sản phẩm phù hợp. Chỉ sản phẩm đã bật “Bán online” mới chọn được.</div> : (
          <div className="cms-pick" role="listbox" aria-multiselectable="true" aria-label="Sản phẩm bán online">
            {rows.map((p) => {
              const added = have.includes(p.id), on = sel.has(p.id);
              return (
                <button key={p.id} type="button" role="option" aria-selected={on} className={on ? "on" : ""} disabled={added || (!on && sel.size >= room)} onClick={() => toggle(p)} data-pid={p.id}>
                  <span className="cms-chk" aria-hidden="true">{on ? "✓" : ""}</span>
                  <Img src={p.imageUrl} size={40} />
                  <span style={{ flex: 1, minWidth: 0 }}><b className="truncate" style={{ display: "block" }}>{p.name}</b><span className="muted small">{p.sku} · {p.price != null ? money(p.price) : "chưa có giá"}</span></span>
                  {added && <Badge tone="info">Đã trong khối</Badge>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
