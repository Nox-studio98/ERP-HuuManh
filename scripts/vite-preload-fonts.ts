import type { Plugin } from "vite";

/**
 * Thêm `<link rel="preload" as="font">` cho font tiêu đề (Fraunces: bộ latin + vietnamese, đủ cho h1 tiếng Việt)
 * vào index.html, đúng tên file đã băm của bản build. Có preload, h1 trang chủ không đổi dáng khi font về muộn (CLS).
 * Không đổi bundle JS/CSS tải ngay (font không tính vào ngân sách 200 kB).
 */
export function preloadFonts(patterns: RegExp[]): Plugin {
  return {
    name: "preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const names = Object.keys(ctx.bundle ?? {});
        const tags = patterns.map((re) => {
          const f = names.find((n) => re.test(n));
          if (!f) throw new Error(`preload-fonts: không thấy font khớp ${re}`);
          return { tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: "/" + f }, injectTo: "head" as const };
        });
        return { html, tags };
      },
    },
  };
}
