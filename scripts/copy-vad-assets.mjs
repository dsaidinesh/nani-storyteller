// Copies the browser VAD runtime (worklet, Silero model, onnxruntime wasm) into
// public/vad/, so it is served locally: no CDN at runtime, works offline and in
// Docker. Runs from postinstall and prebuild. The files are gitignored (~17 MB).
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "vad");
const vad = join(root, "node_modules", "@ricky0123", "vad-web", "dist");
const ort = join(root, "node_modules", "onnxruntime-web", "dist");

const FILES = [
  [vad, "vad.worklet.bundle.min.js"],
  [vad, "silero_vad_v5.onnx"],
  // vad-web loads onnxruntime-web/wasm, which fetches this loader + binary at runtime.
  [ort, "ort-wasm-simd-threaded.mjs"],
  [ort, "ort-wasm-simd-threaded.wasm"],
];

if (!existsSync(vad) || !existsSync(ort)) {
  // A partial install (packages missing): skip quietly. In Docker, the deps-stage
  // postinstall copy is discarded anyway; prebuild in the build stage is what ships.
  console.warn("copy-vad-assets: @ricky0123/vad-web or onnxruntime-web not installed, skipped");
  process.exit(0);
}

mkdirSync(out, { recursive: true });
let total = 0;
for (const [dir, name] of FILES) {
  const from = join(dir, name);
  copyFileSync(from, join(out, name));
  total += statSync(from).size;
}
console.log(`copy-vad-assets: ${FILES.length} files, ${(total / 1048576).toFixed(1)} MB -> public/vad/`);
