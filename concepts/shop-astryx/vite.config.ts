import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import stylex from '@stylexjs/unplugin';

// Concept độc lập: không dùng chung cấu hình với website bán hàng hiện tại.
export default defineConfig({
  base: './',
  plugins: [stylex.vite(), react()],
  build: {chunkSizeWarningLimit: 1500},
});
