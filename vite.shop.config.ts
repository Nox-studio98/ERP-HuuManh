import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import stylex from "@stylexjs/unplugin";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("./src/shop/web"),
  plugins: [stylex.vite(), react(), cloudflare({ configPath: here("./wrangler.shop.jsonc") })],
  build: { outDir: here("./dist-shop"), emptyOutDir: true, sourcemap: !!process.env.SHOP_MAP },
});
