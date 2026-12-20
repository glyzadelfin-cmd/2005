import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  build: {
    outDir: "dist/library-ui",
    rollupOptions: {
      input: fileURLToPath(new URL("./library-cta.tsx", import.meta.url)),
      output: { entryFileNames: "library-cta.js", assetFileNames: "library-cta[extname]" },
    },
  },
})
