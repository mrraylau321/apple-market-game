import { build } from "esbuild-wasm";
import { mkdir, readFile, writeFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/main.jsx"],
  bundle: true,
  minify: true,
  outdir: "dist/assets",
  format: "esm",
  target: ["es2022"],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
});
const html = await readFile("index.html", "utf8");
await writeFile(
  "dist/index.html",
  html.replace(
    '<script type="module" src="/src/main.jsx"></script>',
    '<link rel="stylesheet" href="/assets/main.css"/><script type="module" src="/assets/main.js"></script>',
  ),
);
