import { defineConfig } from "vitest/config";
import path from "node:path";

// Behaviour evals against the real model (network, costs tokens): `npm run eval`. Not part of `npm test`.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: { include: ["evals/**/*.eval.ts"], environment: "node", testTimeout: 240_000, hookTimeout: 60_000, fileParallelism: false },
});
