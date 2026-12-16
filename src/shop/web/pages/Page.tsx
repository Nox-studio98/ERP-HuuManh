import { VStack } from "@astryxdesign/core/VStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { api } from "../lib/api";
import { Content, tocOf } from "../lib/content";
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
    <Card padding={mobile ? 4 : 6} xstyle={s.catCard}>
      <VStack gap={4} role="article" aria-label={data.title}>
        <Heading level={1} type="display-3">{data.title}</Heading>
        <Divider />
        <Content source={data.bodyMd.replace(/^#\s+.*\n?/, "")} />
      </VStack>
    </Card>
  );
  return (
    <Page width={1040} gap={5}>
      <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: data.title }]} />
      {mobile ? body : (
        <Grid columns={2} gap={6} xstyle={s.tocCols} align="start">
          <VStack gap={0} xstyle={s.sticky} role="complementary" aria-label="Mục lục">
            <Card padding={4} xstyle={s.catCard}>
              <VStack gap={3}>
                {toc.length > 0 && (
                  <VStack gap={2}>
                    <Text type="label" weight="semibold">Trong trang này</Text>
                    {toc.map((t) => <Link key={t.id} href={`#${t.id}`} color="secondary" isStandalone>{t.text}</Link>)}
                  </VStack>
                )}
                {toc.length > 0 && others.length > 0 && <Divider />}
                {others.length > 0 && (
                  <VStack gap={2}>
                    <Text type="label" weight="semibold">Chính sách khác</Text>
                    {others.map((p) => <Link key={p.slug} href={`/trang/${p.slug}`} color="secondary" isStandalone>{p.title}</Link>)}
                  </VStack>
                )}
              </VStack>
            </Card>
          </VStack>
          {body}
        </Grid>
      )}
    </Page>
  );
}
