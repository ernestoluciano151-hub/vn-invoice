import { defineConfig, env } from "prisma/config";

// O Prisma 7 não lê ficheiros .env. Em desenvolvimento usa-se o .env.local (ignorado pelo Git);
// em produção as variáveis vêm do ambiente do contentor.
try {
  process.loadEnvFile(".env.local");
} catch {
  // sem .env.local: usar o ambiente
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: env("DATABASE_URL") },
});
