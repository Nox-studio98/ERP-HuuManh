import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { api } from "../lib/api";
import { Content } from "../lib/content";
import { fmtDate } from "../lib/format";
import { usePageMeta } from "../lib/router";
import { Crumbs, ErrorBox, Img, Page, s, useAsync, useMobile } from "../kit";
import { SkArticle } from "../kit-skeleton";

interface Post { slug: string; title: string; excerpt: string | null; bodyMd: string; coverUrl: string | null; publishedAt: string | null }

export function PostPage({ slug }: { slug: string }) {
  const mobile = useMobile();
  const { data, error, loading, reload } = useAsync(() => api<Post>(`/posts/${encodeURIComponent(slug)}`), [slug]);
  usePageMeta(data?.title ?? "Bài viết", data?.excerpt ?? undefined);
  if (loading) return <SkArticle label="Đang tải bài viết" />;
  if (error || !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>;
  return (
    <Page width={860} gap={5}>
      <Crumbs items={[{ label: "Trang chủ", href: "/" }, { label: "Bài viết" }]} />
      <Card padding={mobile ? 4 : 7} xstyle={s.catCard}>
        <VStack gap={5} role="article" aria-label={data.title}>
          <VStack gap={2}>
            <Heading level={1} type="display-3">{data.title}</Heading>
            {data.publishedAt && <Text color="secondary" type="supporting" size="sm">{fmtDate(data.publishedAt)}</Text>}
          </VStack>
          {data.coverUrl && <Img src={data.coverUrl} alt="" ratio={16 / 9} eager />}
          <Divider />
          <Content source={data.bodyMd} />
          <Divider />
          <HStack>
            <Button label="Chọn rau củ quả ngay" variant="primary" size="lg" href="/san-pham" />
          </HStack>
        </VStack>
      </Card>
    </Page>
  );
}
