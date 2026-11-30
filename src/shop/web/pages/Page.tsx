import { VStack } from "@astryxdesign/core/Layout";
import { Heading } from "@astryxdesign/core/Text";
import { api } from "../lib/api";
import { Content } from "../lib/content";
import { usePageMeta } from "../lib/router";
import { Crumbs, ErrorBox, Loading, Page, useAsync } from "../kit";

interface StaticPage { slug: string; title: string; bodyMd: string; updatedAt: string | null }

/** Trang tĩnh do cửa hàng soạn trong ERP (chính sách giao hàng, đổi trả, bảo mật…). */
export function StaticPage({ slug }: { slug: string }) {
  const { data, error, loading, reload } = useAsync(() => api<StaticPage>(`/pages/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(data?.title ?? "Trang thông tin");
  if (loading) return <Page><Loading /></Page>;
  if (error || !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>;
  return (
    <Page width={800} gap={5}>
      <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: data.title }]} />
      <VStack gap={4} role="article" aria-label={data.title}>
        <Content source={data.bodyMd} />
      </VStack>
    </Page>
  );
}
