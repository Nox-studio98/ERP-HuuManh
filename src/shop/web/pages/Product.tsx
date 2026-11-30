import { useEffect, useState } from "react";
import { api, type ProductDetail } from "../lib/api";
import { money, num, unitName } from "../lib/format";
import { useSite } from "../lib/site";
import { Markdown } from "../lib/md";
import { Link, navigate, usePageMeta } from "../lib/router";
import { cartActions, stepInUnit, unitPriceOf, useCart, itemFromCard } from "../lib/store";
import { Empty, ErrorBox, Icon, Img, Loading, Notice, ProductCard, Stepper, useAsync } from "../ui";

function Gallery({ images, name }: { images: string[]; name: string }) {
  const [i, setI] = useState(0);
  const list = images.length ? images : [null];
  return (
    <div className="gallery">
      <Img src={list[i]} alt={images.length ? `${name} — ảnh ${i + 1}` : name} seed={name} className="gal-main" eager />
      {list.length > 1 && (
        <div className="thumbs" role="group" aria-label="Ảnh sản phẩm">
          {list.map((src, k) => (
            <button key={k} className={k === i ? "on" : ""} onClick={() => setI(k)} aria-label={`Xem ảnh ${k + 1}`} aria-pressed={k === i}>
              <Img src={src} alt="" seed={name} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Gợi ý khối lượng nhanh theo đơn vị đang chọn: 500 g / 1 kg / 2 kg cho hàng cân, còn lại 1 / 2 / 4 bước đặt. */
function quickPicks(unit: string, step: number): number[] {
  const raw = unit === "kg" && step <= 500 ? [500, 1000, 2000] : [step, step * 2, step * 4];
  return [...new Set(raw.filter((m) => m >= step && m % step === 0))];
}
const pickLabel = (m: number, unit: string) => (unit === "kg" && m < 1000 ? `${m} g` : `${num(m / 1000)} ${unitName(unit)}`);

function InfoTabs({ p }: { p: ProductDetail }) {
  const tabs = [
    ...(p.description ? [{ k: "desc", t: "Mô tả" }] : []),
    { k: "info", t: "Thông tin" },
  ];
  const [tab, setTab] = useState(tabs[0].k);
  const rows: [string, string][] = [
    ...(p.groupName ? [["Nhóm hàng", p.groupName] as [string, string]] : []),
    ...(p.origin ? [["Xuất xứ", p.origin] as [string, string]] : []),
    ["Đơn vị bán", p.units.map((u) => unitName(u.unit)).join(", ") || unitName(p.baseUnit)],
    ["Cách tính giá", p.sellByWeight ? "Theo cân, chốt theo khối lượng thực tế" : "Theo đơn vị bán"],
  ];
  return (
    <section className="pd-tabs" aria-label="Chi tiết sản phẩm">
      <div role="tablist">
        {tabs.map((t) => <button key={t.k} role="tab" type="button" id={`tab-${t.k}`} aria-selected={tab === t.k} aria-controls="pd-panel" onClick={() => setTab(t.k)}>{t.t}</button>)}
      </div>
      <div role="tabpanel" id="pd-panel" aria-labelledby={`tab-${tab}`} className="desc">
        {tab === "desc" ? <Markdown source={p.description} /> : (
          <dl className="info">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        )}
      </div>
    </section>
  );
}

export function ProductPage({ slug }: { slug: string }) {
  const { data: p, error, loading, reload } = useAsync(() => api<ProductDetail>(`/products/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(p?.name ?? "Sản phẩm", p ? `${p.name}${p.origin ? " — " + p.origin : ""}. ${money(p.price)}/${unitName(p.baseUnit)}. Giao tận nhà tại TP. Hà Nội.` : undefined);
  const cart = useCart();
  const site = useSite();
  const [unit, setUnit] = useState<string>("");
  const [qty, setQty] = useState<number | null>(null);
  useEffect(() => { if (p) { setUnit(p.units[0]?.unit ?? p.baseUnit); setQty(null); } }, [p]);
  if (loading) return <div className="wrap page"><Loading /></div>;
  if (error || !p) {
    const nf = (error as { status?: number })?.status === 404;
    return <div className="wrap page">{nf ? <Empty title="Không tìm thấy sản phẩm" art><p>Sản phẩm có thể đã ngừng bán.</p><Link to="/san-pham" className="btn">Xem sản phẩm khác</Link></Empty> : <ErrorBox error={error} onRetry={reload} />}</div>;
  }
  const base = itemFromCard(p, unit);
  const step = stepInUnit(base);
  const q = qty ?? step;
  const item = { ...base, qtyMilli: q };
  const inCart = cart.find((c) => c.productId === p.id && c.unit === unit);
  const soldOut = !p.inStock && !p.allowPreorder;
  const pricePer = unitPriceOf(base);
  const total = Math.round((pricePer * q) / 1000);
  const picks = quickPicks(unit, step);
  return (
    <div className="wrap page product">
      <nav className="crumbs" aria-label="Đường dẫn">
        <Link to="/">Trang chủ</Link><span aria-hidden="true">/</span><Link to="/san-pham">Sản phẩm</Link>
        {p.groupName && <><span aria-hidden="true">/</span><span>{p.groupName}</span></>}
      </nav>
      <div className="pd-grid">
        <Gallery images={p.images} name={p.name} />
        <div className="pd-info">
          {(p.groupName || p.origin) && <p className="eyebrow">{[p.groupName, p.origin].filter(Boolean).join(" · ")}</p>}
          <h1>{p.name}</h1>
          <p className="pd-price"><strong>{money(pricePer)}</strong><span>/{unitName(unit)}</span></p>
          {p.sellByWeight && <p className="weight-note"><Icon n="info" size={16} /> Giá tạm tính, chốt theo cân thực tế khi đóng gói.</p>}

          {p.inStock ? <p className="stock ok"><Icon n="check" size={16} /> Còn hàng{p.availableMilli < 99000 ? ` (còn khoảng ${num(p.availableMilli / 1000)} ${unitName(p.baseUnit)})` : ""}</p>
            : p.allowPreorder ? <p className="stock pre"><Icon n="clock" size={16} /> Tạm hết — nhận đặt trước, giao khi hàng về</p>
            : <p className="stock out"><Icon n="alert" size={16} /> Tạm hết hàng</p>}

          {p.units.length > 1 && (
            <div className="unit-pick" role="radiogroup" aria-label="Đơn vị mua">
              {p.units.map((u) => (
                <label key={u.unit} className={u.unit === unit ? "on" : ""}>
                  <input type="radio" name="unit" checked={u.unit === unit} onChange={() => { setUnit(u.unit); setQty(null); }} />{unitName(u.unit)}
                </label>
              ))}
            </div>
          )}

          <div className="buy">
            <Stepper item={item} onChange={(m) => setQty(Math.max(step, m))} />
            <div className="unit-pick" role="group" aria-label="Chọn nhanh khối lượng" style={{ margin: 0 }}>
              {picks.map((m) => (
                <button key={m} type="button" className={`fchip ${m === q ? "on" : ""}`} aria-pressed={m === q} onClick={() => setQty(m)}>{pickLabel(m, unit)}</button>
              ))}
            </div>
            <p className="buy-total"><span className="muted small">Tạm tính</span><strong>{money(total)}</strong></p>
          </div>
          <div className="buy-actions">
            <button className="btn lg accent" disabled={soldOut} onClick={() => cartActions.add(p, unit, q)}>
              <Icon n="cart" size={20} /> {inCart ? "Thêm nữa vào giỏ" : "Thêm vào giỏ"}
            </button>
            <button className="btn lg ghost" disabled={soldOut} onClick={() => { if (!inCart) cartActions.add(p, unit, q); navigate("/gio-hang"); }}>Mua ngay</button>
          </div>
          {inCart && <p className="muted small" role="status">Trong giỏ: {num(inCart.qtyMilli / 1000)} {unitName(inCart.unit)}</p>}
          {!p.inStock && p.allowPreorder && <Notice kind="info">Đây là hàng đặt trước. Bạn sẽ xác nhận đồng ý ở bước thanh toán; cửa hàng liên hệ khi hàng về.</Notice>}

          <ul className="perks">
            <li><Icon n="truck" size={18} /> Giao theo khung giờ bạn chọn</li>
            <li><Icon n="leaf" size={18} /> Chọn kỹ, đổi trả nếu không hài lòng</li>
            {site?.hotline && <li><Icon n="info" size={18} /> Cần tư vấn: {site.hotline}</li>}
          </ul>
        </div>
      </div>

      <InfoTabs p={p} />

      {p.related.length > 0 && (
        <section aria-labelledby="h-rel" className="panel flat-m">
          <div className="sec-head"><h2 id="h-rel">Sản phẩm liên quan</h2></div>
          <div className="grid g5">{p.related.map((r) => <ProductCard key={r.id} p={r} />)}</div>
        </section>
      )}

      <div className="buybar">
        <span className="bb-t"><span>Tạm tính</span><strong>{money(total)}</strong></span>
        <button className="btn accent" disabled={soldOut} onClick={() => cartActions.add(p, unit, q)}>{inCart ? "Thêm nữa vào giỏ" : "Thêm vào giỏ"}</button>
        <button className="btn ghost" disabled={soldOut} onClick={() => { if (!inCart) cartActions.add(p, unit, q); navigate("/gio-hang"); }}>Mua ngay</button>
      </div>
    </div>
  );
}
