import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import stylex from "@stylexjs/unplugin";
import { slimAstryxTheme } from "./scripts/vite-slim-astryx-theme";
import { pruneStylexCss } from "./scripts/vite-prune-stylex-css";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("./src/shop/web"),
  resolve: { alias: { "intl-messageformat": here("./src/shop/web/lib/mini-icu.ts") } },
  plugins: [slimAstryxTheme(), stylex.vite(), react(), cloudflare({ configPath: here("./wrangler.shop.jsonc") }), pruneStylexCss()],
  build: { outDir: here("./dist-shop"), emptyOutDir: true, sourcemap: !!process.env.SHOP_MAP },
});
