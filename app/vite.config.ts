import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths, so the build works both at a domain root and under a
  // GitHub Pages project subpath (user.github.io/<repo>/) without knowing the
  // repository name at build time.
  base: "./",
  test: {
    globals: true,
    environment: "node",
  },
} as never);
