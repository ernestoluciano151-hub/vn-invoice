import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";

/**
 * Cliente Prisma com o adaptador pg. A sessão da base fica em UTC: o adaptador envia as datas em UTC
 * sem indicar o fuso e, com o fuso do servidor (Africa/Luanda), as colunas timestamptz ficavam uma hora
 * atrasadas. As datas fiscais (AAAA-MM-DD, Africa/Luanda) são calculadas na aplicação, não na base.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, options: "-c TimeZone=UTC" }) });
}
