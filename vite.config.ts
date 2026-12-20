import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
  base: "./",
  plugins: [tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  build: {
    outDir: "dist/library-ui",
    rollupOptions: {
      input: {
        "library-cta": fileURLToPath(new URL("./library-cta.tsx", import.meta.url)),
        footer: fileURLToPath(new URL("./footer.tsx", import.meta.url)),
      },
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "[name].js", assetFileNames: "library-cta[extname]" },
    },
  },
})
