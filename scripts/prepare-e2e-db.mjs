// Recria a base descartável dos e2e e aplica as migrações, antes de o Playwright ligar o servidor.
// Só uma base local *_e2e (e2e/env.ts). Os documentos emitidos são imutáveis por desenho; por isso a
// base inteira é deitada fora em cada execução, em vez de se apagarem linhas.
import { execFileSync } from "node:child_process";
import { assertDisposableE2eDatabase, e2eDatabaseUrl } from "../e2e/env.ts";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";

const url = e2eDatabaseUrl();
if (!url) throw new Error("Falta DATABASE_URL (ou E2E_DATABASE_URL) no .env.local.");
assertDisposableE2eDatabase(url);

const target = new URL(url);
const name = decodeURIComponent(target.pathname.slice(1));
if (!/^[a-z0-9_]+$/.test(name)) throw new Error("Nome da base dos e2e inválido.");
const maintenance = new URL(url);
maintenance.pathname = "/postgres";

const admin = createPrismaClient(maintenance.toString());
try {
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
} finally {
  await admin.$disconnect();
}

// O prisma.config.ts lê o .env.local, mas não substitui variáveis já definidas: aqui vale a base dos e2e.
execFileSync("npx", ["prisma", "migrate", "deploy"], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, DATABASE_URL: url } });
console.log(`Base dos e2e pronta (${name}).`);
