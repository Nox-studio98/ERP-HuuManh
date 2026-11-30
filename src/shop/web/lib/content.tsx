import { Markdown as AxMarkdown } from "@astryxdesign/core/Markdown";

/** Nội dung CMS (markdown) hiển thị bằng Astryx. "#" trong bài thành h2 vì h1 là tiêu đề trang. */
export function Content({ source }: { source: string }) {
  return <AxMarkdown headingLevelStart={2} contentWidth="100%">{source}</AxMarkdown>;
}
