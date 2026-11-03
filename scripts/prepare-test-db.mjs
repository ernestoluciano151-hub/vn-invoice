// Cria (se faltar) e migra a base dos testes de integração. Recusa tudo o que não seja uma base *_test local.
import { execFileSync } from "node:child_process";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Falta TEST_DATABASE_URL no .env.local.");
const parsed = new URL(url);
if (!parsed.pathname.endsWith("_test") || !["127.0.0.1", "localhost"].includes(parsed.hostname)) {
  throw new Error("TEST_DATABASE_URL tem de ser uma base local com nome terminado em _test.");
}
if (url === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL não pode ser a base de desenvolvimento.");

// O prisma.config.ts lê o .env.local, mas não substitui variáveis já definidas: aqui vale a base de testes.
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
