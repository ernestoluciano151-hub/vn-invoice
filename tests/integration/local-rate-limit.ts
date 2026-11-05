// As suites que falam com o servidor local passam pelo limite de tentativas do Better Auth (por IP, na base).
// Antes de cada uma, limpam-se só os contadores do próprio computador, e só numa base local: assim as suites
// não dependem da ordem nem do que correu há minutos. Corra-as uma de cada vez (--test-concurrency=1).
import type { PrismaClient } from "../../src/generated/prisma/client.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const LOOPBACK_KEYS = ["0000:0000:0000:0000:0000:0000:0000:0000|", "127.0.0.1|", "::1|"];

export async function resetLocalRateLimits(db: PrismaClient, databaseUrl: string) {
  if (!LOCAL_HOSTS.has(new URL(databaseUrl).hostname)) throw new Error("Só se limpam limites numa base local.");
  await db.rateLimit.deleteMany({ where: { OR: LOOPBACK_KEYS.map((prefix) => ({ key: { startsWith: prefix } })) } });
}
