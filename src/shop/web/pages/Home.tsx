import { useEffect, useRef, useState } from "react";
import { api, type Card, type Home as HomeData, type HomeBlock, type OrderView } from "../lib/api";
import { fmtDate, money, num, strHash, unitName } from "../lib/format";
import { Link, usePageMeta } from "../lib/router";
import { reorder } from "../lib/reorder";
import { brandName, useSite } from "../lib/site";
import { announce, cartActions, useAuth } from "../lib/store";
import { ErrorBox, Icon, Img, Loading, ProductCard, useAsync } from "../ui";

const DOT = ["#d23b3b", "#6a3f8f", "#a3172f", "#f08a24", "#e5b917", "#8aa33a", "#2f9a5c", "#c8962b", "#5b6656"];
const dotOf = (name: string) => DOT[strHash(name) % DOT.length];

type Group = { id: number; name: string };

function Sidebar({ title, groups }: { title: string; groups: Group[] }) {
  return (
    <nav className="cat-side" aria-label={title}>
      <h2>{title}</h2>
      {groups.map((g) => (
        <Link key={g.id} to={`/san-pham?groupId=${g.id}`}>
          <span className="cn"><span className="dot-c" style={{ background: dotOf(g.name) }} aria-hidden="true" /><span>{g.name}</span></span>
        </Link>
      ))}
      <Link to="/gio-qua"><span className="cn"><span className="dot-c" style={{ background: "#c8962b" }} aria-hidden="true" /><span>Giỏ quà biếu</span></span></Link>
    </nav>
  );
}

function CatRow({ groups }: { groups: Group[] }) {
  return (
    <nav className="cat-row m-only" aria-label="Nhóm sản phẩm">
      {groups.map((g) => (
        <Link key={g.id} to={`/san-pham?groupId=${g.id}`}>
          <span className="ci"><span style={{ background: dotOf(g.name) }} /></span>{g.name}
        </Link>
      ))}
      <Link to="/gio-qua"><span className="ci"><span style={{ background: "#c8962b" }} /></span>Giỏ quà</Link>
    </nav>
  );
}

const isHttp = (u: string) => /^https?:\/\//i.test(u);

function Slide({ b, first }: { b: HomeData["banners"][number]; first: boolean }) {
  return (
    <div className={`hero hero-mobile ${b.imageUrl ? "has-img" : ""}`}>
      {b.imageUrl && <img className="hero-img" src={b.imageUrl} alt="" loading={first ? "eager" : "lazy"} decoding="async" />}
      <div>
        <h2 className="hero-t">{b.title}</h2>
      </div>
      {b.linkUrl && (isHttp(b.linkUrl) ? <a className="cta" href={b.linkUrl} rel="noopener noreferrer nofollow">Mua ngay</a> : <Link className="cta" to={b.linkUrl}>Mua ngay</Link>)}
    </div>
  );
}

function BannerBlock({ banners }: { banners: HomeData["banners"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (k: number) => {
    const el = ref.current;
    if (!el) return;
    const n = banners.length;
    const t = (k + n) % n;
    el.scrollTo({ left: t * el.clientWidth, behavior: "smooth" });
    setI(t);
  };
  return (
    <div className="hero-grid">
      {banners.length ? (
        <section className="carousel" aria-roledescription="carousel" aria-label="Ưu đãi nổi bật">
          <div className="slides" ref={ref} onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / el.clientWidth)); }} tabIndex={0}>
            {banners.map((b, k) => (
              <div className="slide" key={b.id} role="group" aria-roledescription="slide" aria-label={`${k + 1} / ${banners.length}`}><Slide b={b} first={k === 0} /></div>
            ))}
          </div>
          {banners.length > 1 && (
            <>
              <button className="car-btn prev" onClick={() => go(i - 1)} aria-label="Ưu đãi trước"><Icon n="chevL" /></button>
              <button className="car-btn next" onClick={() => go(i + 1)} aria-label="Ưu đãi tiếp theo"><Icon n="chevR" /></button>
              <div className="dots">
                {banners.map((b, k) => <button key={b.id} className={k === i ? "on" : ""} onClick={() => go(k)} aria-label={`Ưu đãi ${k + 1}`} aria-current={k === i} />)}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="hero hero-mobile" aria-label="Giới thiệu">
          <div>
            <span className="tag">Giao trong ngày tại Hà Nội</span>
            <h2 className="hero-t">Trái cây tươi, chọn kỹ từng ký</h2>
            <p>Nhập mới mỗi sáng, cân đúng theo yêu cầu, giao đúng khung giờ bạn chọn.</p>
          </div>
          <Link className="cta" to="/san-pham">Mua ngay</Link>
        </section>
      )}
      <div className="promo-side">
        <Link to="/gio-qua" className="promo gift"><b>Giỏ quà biếu</b><span>Chọn giỏ quà, in thiệp, giao tận nơi</span><em>Xem giỏ quà →</em></Link>
        <Link to="/si" className="promo ship"><b>Mua sỉ</b><span>Giá sỉ, công nợ cho nhà hàng, quán</span><em>Vào trang mua sỉ →</em></Link>
      </div>
    </div>
  );
}

function Products({ id, title, products, more, moreLabel, deals }: { id: string; title: string; products: Card[]; more: string; moreLabel?: string; deals?: boolean }) {
  if (!products.length) return null;
  return (
    <section className={`panel flat-m ${deals ? "deals" : ""}`} aria-labelledby={id}>
      <div className="sec-head"><h2 id={id}>{title}</h2><Link to={more} className="more">{moreLabel || "Xem tất cả"}</Link></div>
      <div className="grid g5">{products.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
    </section>
  );
}

/** "Mua lại nhanh": chỉ cho khách đã đăng nhập, lấy từ đơn gần nhất qua API /me/orders có sẵn. */
function ReorderBlock({ title }: { title?: string }) {
  const { me } = useAuth();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  useEffect(() => {
    if (!me) { setOrder(null); return; }
    let live = true;
    api<OrderView[]>("/me/orders").then((r) => live && setOrder(r.find((o) => o.lines.length > 0) ?? null), () => {});
    return () => { live = false; };
  }, [me]);
  if (!me || !order) return null;
  const add = async (productId: number) => {
    setBusy(productId);
    try {
      const r = await api<{ items: { productId: number; slug: string }[] }>(`/me/orders/${encodeURIComponent(order.code)}/reorder`, { body: {} });
      const slug = r.items.find((x) => x.productId === productId)?.slug;
      const card = slug ? await api<Card>(`/products/${encodeURIComponent(slug)}`) : null;
      if (card && (card.inStock || card.allowPreorder)) cartActions.add(card, order.lines.find((l) => l.productId === productId)?.unit);
      else announce("Sản phẩm này hiện không còn bán hoặc đã hết hàng");
    } catch { announce("Chưa thêm được sản phẩm, vui lòng thử lại"); } finally { setBusy(null); }
  };
  return (
    <section className="panel flat-m" aria-labelledby="h-reorder">
      <div className="sec-head">
        <h2 id="h-reorder">{title ?? "Mua lại nhanh"}</h2>
        <span className="muted small">Theo đơn gần nhất của bạn, {fmtDate(order.createdAt)}</span>
      </div>
      <div className="reorder-list">
        {order.lines.slice(0, 4).map((l) => (
          <div className="reorder-item" key={l.productId}>
            <Img src={l.imageUrl} alt="" seed={l.name} />
            <div className="ri-t"><span>{l.name}</span><small>{num(l.orderedQty || l.qty)} {unitName(l.unit)} · {money(l.lineTotal)}</small></div>
            <button className="btn sm" disabled={busy === l.productId} onClick={() => add(l.productId)} aria-label={`Thêm lại ${l.name}`}><Icon n="plus" size={18} /></button>
          </div>
        ))}
      </div>
      <p style={{ margin: "12px 0 0" }}>
        <button className="btn ghost sm" onClick={async () => { try { const n = await reorder(order.code); announce(n ? "Đã thêm các mặt hàng vào giỏ" : "Các sản phẩm trong đơn này hiện không còn bán"); } catch { announce("Chưa mua lại được đơn này"); } }}>Mua lại cả đơn {order.code}</button>
      </p>
    </section>
  );
}

function Promises({ items }: { items: { title: string; desc: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="promises" style={{ listStyle: "none", padding: 0, margin: 0 }} aria-label="Cam kết">
      {items.map((t, i) => <li key={i} style={{ display: "contents" }}><div><b>{t.title}</b><span>{t.desc}</span></div></li>)}
    </ul>
  );
}

function Posts({ posts, title }: { posts: HomeData["posts"]; title?: string }) {
  if (!posts.length) return null;
  return (
    <section className="panel flat-m" aria-labelledby="h-posts">
      <div className="sec-head"><h2 id="h-posts">{title ?? "Góc trái cây"}</h2></div>
      <div className="posts">
        {posts.map((p) => (
          <Link key={p.slug} to={`/bai-viet/${encodeURIComponent(p.slug)}`} className="post">
            <Img src={p.coverUrl} alt="" seed={p.title} className="post-img" />
            <div>
              <h3>{p.title}</h3>
              {p.excerpt && <p>{p.excerpt}</p>}
              {p.publishedAt && <time dateTime={p.publishedAt}>{fmtDate(p.publishedAt)}</time>}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Khối cũ (API chưa có `blocks`): giữ thứ tự mặc định. */
const legacyBlocks = (d: HomeData): HomeBlock[] => [
  { key: "banner", data: { banners: d.banners } },
  { key: "categories", data: { groups: d.groups } },
  { key: "featured", data: { products: d.featured } },
  { key: "posts", data: { posts: d.posts } },
];

export function Home() {
  usePageMeta("Trái cây tươi giao tận nhà", "Trái cây tươi nhập mới mỗi ngày, cân đúng ký, giao đúng khung giờ tại TP. Hà Nội.");
  const { data, error, loading, reload } = useAsync(() => api<HomeData>("/home"), []);
  const site = useSite();
  const brand = brandName(site);
  if (loading) return <div className="wrap page"><Loading /></div>;
  if (error || !data) return <div className="wrap page"><ErrorBox error={error} onRetry={reload} /></div>;
  const blocks = data.blocks ?? legacyBlocks(data);
  const cat = blocks.find((b) => b.key === "categories");
  const groups: Group[] = site?.menu.length ? site.menu.map((m) => ({ id: m.groupId, name: m.label })) : (cat?.data.groups ?? []);
  return (
    <div className="wrap page home">
      <h1 className="sr-only">{brand}{site?.tagline ? ` — ${site.tagline}` : ""}</h1>
      <div className={`home-grid ${cat && groups.length ? "" : "no-side"}`}>
        {cat && groups.length > 0 && <Sidebar title={cat.title ?? "Danh mục"} groups={groups} />}
        <div className="home-main">
          {blocks.map((b) => {
            switch (b.key) {
              case "banner": return <BannerBlock key={b.key} banners={b.data.banners ?? []} />;
              case "categories": return groups.length ? <CatRow key={b.key} groups={groups} /> : null;
              case "deals": return <Products key={b.key} id="h-deals" title={b.title ?? "Giá tốt hôm nay"} products={b.data.products ?? []} more="/san-pham?sort=price_asc" moreLabel={b.data.buttonLabel} deals />;
              case "featured": return <Products key={b.key} id="h-feat" title={b.title ?? "Được yêu thích"} products={b.data.products ?? []} more="/san-pham" />;
              case "reorder": return <ReorderBlock key={b.key} title={b.title} />;
              case "promises": return <Promises key={b.key} items={b.data.items ?? []} />;
              case "posts": return <Posts key={b.key} posts={b.data.posts ?? []} title={b.title} />;
              default: return null;
            }
          })}
          {blocks.every((b) => b.key !== "featured" && b.key !== "deals") && <p className="muted">Sản phẩm đang được cập nhật.</p>}
        </div>
      </div>
    </div>
  );
}
