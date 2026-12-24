import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { fonts } from "./vite/fonts";

const apiTarget = process.env.VITE_API_TARGET || "http://localhost:3000";

/** 文字でできたファイルは、作るときに圧縮しておく。サーバーは .br と .gz があればそのまま送る。 */
const precompress: Plugin = {
  name: "precompress",
  apply: "build",
  async writeBundle({ dir }, bundle) {
    const texts = Object.values(bundle).filter((file) =>
      /\.(js|css|html|svg)$/.test(file.fileName),
    );
    await Promise.all(
      texts.flatMap((file) => {
        const path = join(dir ?? "dist", file.fileName);
        const body = Buffer.from(file.type === "chunk" ? file.code : file.source);
        return [
          promisify(brotliCompress)(body).then((packed) => writeFile(`${path}.br`, packed)),
          promisify(gzip)(body, { level: 9 }).then((packed) => writeFile(`${path}.gz`, packed)),
        ];
      }),
    );
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), fonts(), precompress],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/healthz": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/readyz": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/ws": {
        target: apiTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // 既定では小さなフォント断片が CSS に埋め込まれ、使わない文字まで毎回読み込まれる
    assetsInlineLimit: 0,
  },
});
