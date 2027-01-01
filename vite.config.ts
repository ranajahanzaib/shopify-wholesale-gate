import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type UserConfig } from "vite";

// Normalize the Shopify CLI host for Vite when running behind a tunnel.
if (
  process.env.HOST &&
  (!process.env.SHOPIFY_APP_URL ||
    process.env.SHOPIFY_APP_URL === process.env.HOST)
) {
  process.env.SHOPIFY_APP_URL = process.env.HOST;
  delete process.env.HOST;
}

const host = new URL(process.env.SHOPIFY_APP_URL || "http://localhost")
  .hostname;

let hmrConfig;
if (host !== "localhost") {
  hmrConfig = {
    protocol: "wss",
    host,
    port: parseInt(process.env.FRONTEND_PORT || "8002"),
    clientPort: 443,
  };
}

export default defineConfig({
  server: {
    watch: {
      ignored: ["**/graphql/admin-2026-10.graphql", "**/app/generated/**"],
    },
    allowedHosts: [host],
    cors: {
      preflightContinue: true,
    },
    port: Number(process.env.PORT || 3000),
    hmr: hmrConfig,
    fs: {
      // See https://vitejs.dev/config/server-options.html#server-fs-allow for more information
      allow: ["app", "node_modules"],
    },
  },
  plugins: [reactRouter()],
  build: {
    assetsInlineLimit: 0,
  },
  optimizeDeps: {
    include: [
      "@shopify/app-bridge-react",
      "@shopify/shopify-app-react-router/react",
      "zod",
      "react",
      "react-dom",
      "react-router",
    ],
  },
}) satisfies UserConfig;
