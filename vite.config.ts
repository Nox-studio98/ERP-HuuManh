import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import stylex from "@stylexjs/unplugin";

export default defineConfig({
  plugins: [stylex.vite(), react(), cloudflare()],
});
