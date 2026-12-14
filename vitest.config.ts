import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/** Tests run inside the Workers runtime with a throwaway D1 that gets the real migrations first. */
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "drizzle")),
          BETTER_AUTH_URL: "http://localhost:5173",
          BETTER_AUTH_SECRET: "vitest-throwaway-secret-not-used-outside-tests",
          GOOGLE_CLIENT_ID: "vitest-client-id",
          GOOGLE_CLIENT_SECRET: "vitest-client-secret",
          // Wrangler also loads .dev.vars, which may hold a real Resend key. Tests must never send real email.
          RESEND_API_KEY: "",
          EMAIL_FROM: "",
        },
      },
    })),
  ],
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
