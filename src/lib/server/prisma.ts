import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Um só cliente Prisma por processo (Prisma 7, adaptador pg). Em desenvolvimento o HMR recarrega
 * módulos, por isso a instância fica no globalThis para não abrir ligações a mais.
 * Só para código de servidor.
 */
const globalForPrisma = globalThis as unknown as { vnPrisma?: PrismaClient };

function createPrisma(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não está definida.");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export const prisma = globalForPrisma.vnPrisma ?? createPrisma();
if (process.env.NODE_ENV !== "production") globalForPrisma.vnPrisma = prisma;
