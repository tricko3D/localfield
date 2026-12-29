import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const gate = `http://127.0.0.1:${process.env.GATE_PORT ?? 8787}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { host: "127.0.0.1", proxy: { "/api": gate, "/admin/api": gate, "/favicon.ico": gate } },
});
