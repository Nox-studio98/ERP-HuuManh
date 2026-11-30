import { Fragment, type ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { safeHref } from "./md";

/**
 * Nội dung CMS (markdown tối giản) bằng thành phần Astryx nhẹ, không nạp bộ Markdown nặng.
 * Hỗ trợ: đoạn, tiêu đề #..####, **đậm**, *nghiêng*, danh sách -, 1., liên kết, trích dẫn >, ---.
 * "#" trong bài thành h2 vì h1 là tiêu đề trang. Liên kết chỉ http(s) hoặc nội bộ.
 */
const INLINE = /(\*\*([^*]+?)\*\*|__([^_]+?)__|\*([^*\s][^*]*?)\*|_([^_\s][^_]*?)_|`([^`]+?)`|\[([^\]]+?)\]\(([^)\s]+)\))/;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(rest); break; }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const k = `${key}-${n++}`;
    if (m[2] ?? m[3]) out.push(<Text key={k} type="inherit" weight="bold">{inline((m[2] ?? m[3])!, k)}</Text>);
    else if (m[4] ?? m[5]) out.push(<em key={k}>{inline((m[4] ?? m[5])!, k)}</em>);
    else if (m[6]) out.push(<code key={k}>{m[6]}</code>);
    else {
      const href = safeHref(m[8]);
      if (!href) out.push(<Fragment key={k}>{m[7]}</Fragment>);
      else out.push(<Link key={k} href={href} {...(/^https?:/i.test(href) ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>{inline(m[7], k)}</Link>);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

export const slugOf = (t: string) => "m-" + t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Mục lục (tiêu đề ## trở lên) của một bài markdown. */
export const tocOf = (src: string) => [...src.replace(/\r\n?/g, "\n").matchAll(/^#{1,3}\s+(.+)$/gm)].slice(1).map((m) => ({ text: m[1].trim(), id: slugOf(m[1].trim()) }));

export function Content({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let bi = 0;
  const isList = (l: string) => /^\s*[-*+]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${bi++}`;
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(<Heading key={key} id={slugOf(h[2].trim())} level={Math.min(h[1].length + 1, 5) as 2 | 3 | 4 | 5}>{inline(h[2].trim(), key)}</Heading>);
      i++; continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { blocks.push(<Divider key={key} />); i++; continue; }
    if (isList(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && isList(lines[i])) items.push(lines[i++].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
      blocks.push(
        <VStack key={key} gap={2} role="list">
          {items.map((t, j) => (
            <HStack key={j} gap={2} vAlign="start" role="listitem">
              <Text color="secondary" hasTabularNumbers>{ordered ? `${j + 1}.` : "•"}</Text>
              <Text>{inline(t, `${key}-${j}`)}</Text>
            </HStack>
          ))}
        </VStack>,
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push(<Text key={key} color="secondary">“{inline(q.join(" "), key)}”</Text>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*[-*+]\s+|\s*\d+[.)]\s+|\s*>)/.test(lines[i])) para.push(lines[i++].trim());
    blocks.push(<Text key={key} textWrap="pretty">{inline(para.join(" "), key)}</Text>);
  }
  return <VStack gap={4}>{blocks}</VStack>;
}
