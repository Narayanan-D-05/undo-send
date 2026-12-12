import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, here("."), "VITE_");
  return {
    plugins: [
      react(),
      wasm(),
      // Globals are set once in src/polyfill.ts: injected imports cannot resolve from the linked SDK.
      nodePolyfills({ globals: { Buffer: false, process: false, global: false } }),
    ],
    define: { global: "globalThis" },
    resolve: {
      // The linked SDK has its own node_modules: bundle one copy of Mesh, not two.
      dedupe: ["common", "core", "core-cst", "provider", "transaction", "wallet"].map((p) => `@meshsdk/${p}`),
      // The Settings instance to talk to: public chain data.
      alias: { "@deployment": here(env.VITE_DEPLOYMENT_JSON || "../off-chain/deployment.preprod.json") },
    },
    build: { target: "es2022" },
    server: { port: 5173 },
  };
});
