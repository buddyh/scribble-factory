import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.API_TARGET ?? 'http://127.0.0.1:4321';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Bound to all interfaces so the dev server is reachable from a phone on the
    // tailnet, not just from this machine.
    host: true,
    port: 5173,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    // Kept low so a stray oversized asset is noticed rather than silently shipped.
    chunkSizeWarningLimit: 700,
  },
});
