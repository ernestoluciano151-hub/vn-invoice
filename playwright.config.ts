import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_PORT, assertDisposableE2eDatabase, e2eDatabaseUrl } from "./e2e/env.ts";

/**
 * Testes de ponta a ponta (Fase 2, doc. 08). Correm contra um servidor próprio (porta 3200, pasta
 * .next-e2e) ligado a uma base descartável *_e2e, recriada antes de cada execução por
 * `npm run test:e2e`. A base de desenvolvimento não é tocada. Nunca contra produção.
 * Os emails vão só para endereços de teste do Resend (`delivered+…@resend.dev`).
 */
const databaseUrl = e2eDatabaseUrl();
if (databaseUrl) assertDisposableE2eDatabase(databaseUrl);

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: E2E_BASE_URL,
    locale: "pt-AO",
    timezoneId: "Africa/Luanda",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${E2E_PORT}`,
    url: E2E_BASE_URL,
    // Sempre um servidor novo: um antigo podia estar ligado a outra base.
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: databaseUrl ?? "",
      BETTER_AUTH_URL: E2E_BASE_URL,
      // Pasta própria: o Next.js não deixa dois servidores de desenvolvimento na mesma.
      NEXT_DIST_DIR: ".next-e2e",
      EMAIL_OUTBOX_WORKER: "false",
    },
  },
});
