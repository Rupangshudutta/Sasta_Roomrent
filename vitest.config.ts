import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, ".") },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    // `.claude/` holds local agent worktrees, each a full checkout with its own node_modules.
    exclude: ["node_modules", ".next", ".claude/**", "tests/e2e/**", "docs/**"],
  },
});
