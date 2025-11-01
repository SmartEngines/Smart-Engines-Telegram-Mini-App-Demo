import { defineConfig } from "vite"
import copy from "rollup-plugin-copy"
import path from "node:path"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export default defineConfig({
  root: path.resolve(__dirname, "src"),
  publicDir: path.resolve(__dirname, "public"),
  css: {
    postcss: "./postcss.config.js",
  },
  server: {
    port: 3000,
    host: true,
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, "src/index.html"),
        "idengine/index": path.resolve(__dirname, "src/idengine/index.html"),
        "idengine/app": path.resolve(__dirname, "src/idengine/app.js"),
        "idengine/worker": path.resolve(__dirname, "src/idengine/worker.js"),
        "codeengine/index": path.resolve(__dirname, "src/codeengine/index.html"),
        "codeengine/app": path.resolve(__dirname, "src/codeengine/app.js"),
        "codeengine/worker": path.resolve(__dirname, "src/codeengine/worker.js"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name].js",
        assetFileNames: "[name].[ext]",
      },
      plugins: [
        copy({
          targets: [
            {
              src: "src/idengine/se-func.js",
              dest: "dist/idengine",
            },
            {
              src: "src/idengine/bin/simd.nothreads/idengine_wasm.js",
              dest: "dist/idengine/bin/simd.nothreads",
            },
            {
              src: "src/idengine/bin/simd.nothreads/idengine_wasm.wasm",
              dest: "dist/idengine/bin/simd.nothreads",
            },
            {
              src: "src/codeengine/se-func.js",
              dest: "dist/codeengine",
            },
            {
              src: "src/codeengine/bin/simd.nothreads/codeengine_wasm.js",
              dest: "dist/codeengine/bin/simd.nothreads",
            },
            {
              src: "src/codeengine/bin/simd.nothreads/codeengine_wasm.wasm",
              dest: "dist/codeengine/bin/simd.nothreads",
            },
          ],
          hook: "writeBundle",
        }),
      ],
    },
  },
})
