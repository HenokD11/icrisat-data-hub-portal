import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

const api = process.env.API_ORIGIN ?? "http://localhost:8000";

// In development the browser reaches the API through this proxy, as it does through the
// reverse proxy in production: one origin, so the host-only session cookie works.
export default defineConfig({
  plugins: [reactRouter()],
  // Never inline assets as data: URLs: the CSP loads fonts only from this origin (font-src falls back to 'self').
  build: { assetsInlineLimit: 0 },
  server: { proxy: { "/api/v1": api, "/mcp": api, "/docs": api, "/openapi.json": api } },
});
