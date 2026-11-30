import { useEffect, useState } from "react";
import { api, type Card, type Home } from "../lib/api";
import { Link, usePageMeta } from "../lib/router";
import { useSite } from "../lib/site";
import { Empty, ErrorBox, Loading, ProductCard } from "../ui";

/** Giỏ quà biếu: các sản phẩm thuộc nhóm "quà" (hoặc khớp từ khoá "giỏ quà"), đặt qua giỏ hàng như hàng thường. */
export function GiftPage() {
  usePageMeta("Giỏ quà biếu", "Giỏ quà trái cây tươi biếu tặng, giao tận nơi tại TP. Hà Nội.");
  const site = useSite();
  const [items, setItems] = useState<Card[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const h = await api<Home>("/home");
        const menu = site?.menu.map((m) => ({ id: m.groupId, name: m.label })) ?? [];
        const g = [...menu, ...h.groups].find((x) => /quà/i.test(x.name));
        const r = await api<{ items: Card[] }>(g ? `/products?groupId=${g.id}` : `/products?q=${encodeURIComponent("giỏ quà")}`);
        if (live) setItems(r.items);
      } catch (e) { if (live) setError(e); }
    })();
    return () => { live = false; };
  }, [site?.menu]);
  return (
    <div className="wrap page">
      <nav className="crumbs" aria-label="Đường dẫn"><Link to="/">Trang chủ</Link><span aria-hidden="true">/</span><span>Giỏ quà biếu</span></nav>
      <section className="gift-hero">
        <div>
          <h1>Giỏ quà biếu</h1>
          <p>Giỏ quà trái cây tươi chọn kỹ, giao tận nơi.{site?.hotline ? ` Cần in thiệp hoặc đặt số lượng lớn, gọi ${site.hotline}.` : ""}</p>
        </div>
        <Link to="/san-pham" className="btn ghost">Xem tất cả sản phẩm</Link>
      </section>
      {error ? <ErrorBox error={error} /> : items === null ? <Loading /> : items.length === 0 ? (
        <Empty title="Chưa có giỏ quà nào" art><p>Cửa hàng đang cập nhật các giỏ quà. Bạn có thể xem trái cây lẻ để tự chọn.</p><Link to="/san-pham" className="btn">Xem sản phẩm</Link></Empty>
      ) : (
        <div className="grid g4">{items.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} />)}</div>
      )}
    </div>
  );
}
