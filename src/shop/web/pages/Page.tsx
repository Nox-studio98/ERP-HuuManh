import { VStack } from "@astryxdesign/core/VStack";
import { Heading } from "@astryxdesign/core/Text";
import { api } from "../lib/api";
import { Content, tocOf } from "../lib/content";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { useSite } from "../lib/site";
import { usePageMeta } from "../lib/router";
import { Crumbs, ErrorBox, Page, s, useAsync, useMobile } from "../kit";
import { SkArticle } from "../kit-skeleton";

interface StaticPage { slug: string; title: string; bodyMd: string; updatedAt: string | null }

/** Trang tĩnh do cửa hàng soạn trong ERP (chính sách giao hàng, đổi trả, bảo mật…). */
export function StaticPage({ slug }: { slug: string }) {
  const mobile = useMobile();
  const site = useSite();
  const { data, error, loading, reload } = useAsync(() => api<StaticPage>(`/pages/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(data?.title ?? "Trang thông tin");
  if (loading) return <SkArticle />;
  if (error || !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>;
  const toc = tocOf(data.bodyMd);
  const others = (site?.footerPages ?? []).filter((p) => p.slug !== slug);
  const body = (
    <VStack gap={4} role="article" aria-label={data.title}>
      <Heading level={1}>{data.title}</Heading>
      <Content source={data.bodyMd.replace(/^#\s+.*\n?/, "")} />
    </VStack>
  );
  return (
    <Page width={1000} gap={5}>
      <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: data.title }]} />
      {mobile ? body : (
        <Grid columns={2} gap={8} xstyle={s.tocCols} align="start">
          <VStack gap={3} xstyle={s.sticky} role="complementary" aria-label="Mục lục">
            {toc.length > 0 && <><Text type="label" weight="semibold">Trong trang này</Text>{toc.map((t) => <Link key={t.id} href={`#${t.id}`} color="secondary" isStandalone>{t.text}</Link>)}</>}
            {others.length > 0 && <><Text type="label" weight="semibold">Chính sách khác</Text>{others.map((p) => <Link key={p.slug} href={`/trang/${p.slug}`} color="secondary" isStandalone>{p.title}</Link>)}</>}
          </VStack>
          {body}
        </Grid>
      )}
    </Page>
  );
}
