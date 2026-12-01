import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

const neutralDir = dirname(createRequire(import.meta.url).resolve("@astryxdesign/theme-neutral/built"));

/**
 * Cắt phần chạy của theme Astryx mà website không dùng (~45 kB minify, ~14 kB gzip):
 *  - `<Theme>` chỉ sinh CSS lúc chạy cho theme chưa build; theme của website đã build
 *    (`__built`, CSS nằm sẵn trong rauhuyhungshop.css) nên bỏ generateThemeCSS và defineTheme.
 *  - Theme dựng sẵn chỉ lấy `icons` từ theme-neutral; không nạp cả cấu hình neutral.
 * Nếu nâng Astryx mà đoạn cần thay đổi, plugin báo lỗi build thay vì lặng lẽ bỏ qua.
 */
const NEUTRAL = "\0slim-neutral-built";
export function slimAstryxTheme(): Plugin {
  return {
    name: "slim-astryx-theme",
    apply: "build",
    enforce: "pre",
    resolveId(id) { return id === "@astryxdesign/theme-neutral/built" ? NEUTRAL : null; },
    load(id) {
      if (id !== NEUTRAL) return null;
      return `import { neutralIconRegistry } from ${JSON.stringify(join(neutralDir, "icons.mjs"))};\nexport const neutralTheme = { icons: neutralIconRegistry };`;
    },
    transform(code, id) {
      // Theme dựng sẵn: Theme không đọc `tokens` lúc chạy (giá trị đã nằm trong CSS), chỉ cần khoá tồn tại.
      if (/src\/shop\/web\/themes\/[^/]+\/[^/]+\.js$/.test(id) && code.includes("__built: true")) {
        const out = code.replace(/\n  tokens: \{[\s\S]*?\n  \},\n/, "\n  tokens: {},\n");
        if (out === code) this.error("slim-astryx-theme: không tìm thấy khối tokens của theme");
        return out;
      }
      if (!/@astryxdesign\/core\/dist\/theme\/Theme\.js$/.test(id)) return null;
      const a = 'import { isDefinedTheme } from "./defineTheme.js";';
      const b = 'import { generateThemeCSS } from "./generateThemeRules.js";';
      if (!code.includes(a) || !code.includes(b)) this.error("slim-astryx-theme: Theme.js đổi cấu trúc, cập nhật plugin");
      return code
        .replace(a, "const isDefinedTheme = (t) => typeof t === 'object' && t !== null && 'name' in t && 'tokens' in t && !('styles' in t);")
        .replace(b, "const generateThemeCSS = () => '';");
    },
  };
}
