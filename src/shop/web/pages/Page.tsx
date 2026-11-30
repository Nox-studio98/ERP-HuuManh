import { api } from "../lib/api";
import { Markdown } from "../lib/md";
import { Link, usePageMeta } from "../lib/router";
import { ErrorBox, Loading, useAsync } from "../ui";

interface StaticPage { slug: string; title: string; bodyMd: string; updatedAt: string | null }

/** Trang tĩnh do cửa hàng soạn trong ERP (chính sách giao hàng, đổi trả, bảo mật…). */
export function StaticPage({ slug }: { slug: string }) {
  const { data, error, loading, reload } = useAsync(() => api<StaticPage>(`/pages/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(data?.title ?? "Trang thông tin");
  if (loading) return <div className="wrap page"><Loading /></div>;
  if (error || !data) return <div className="wrap page"><ErrorBox error={error} onRetry={reload} /></div>;
  return (
    <div className="wrap page narrow-lg"><article className="post-page static-page">
      <nav className="crumbs" aria-label="Đường dẫn"><Link to="/">Trang chủ</Link><span aria-hidden="true">/</span><span>{data.title}</span></nav>
      <Markdown source={data.bodyMd} />
    </article></div>
  );
}
