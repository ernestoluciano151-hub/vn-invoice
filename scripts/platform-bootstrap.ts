// Primeira conta da equipa da plataforma (backoffice, D-33): cria o PLATFORM_ADMIN, sem senha. Depois, essa
// pessoa abre o backoffice, «Esqueceu a senha ou recebeu um convite?», recebe o link no email, define a senha e
// activa a verificação em dois passos. Os outros membros entram por convite, na página Equipa.
//
//   node --env-file=.env.local scripts/platform-bootstrap.ts --email <email> --name "<nome>"
//
// Recusa se já existir um administrador activo. Não envia emails nem mostra segredos.
import { randomUUID } from "node:crypto";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";

const TEAM_LOCK = 4_242_001; // o mesmo trinco da página Equipa (src/modules/platform-admin/team-store.ts)

function arg(name: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? (process.argv[at + 1] ?? "").trim() : "";
}

const email = arg("email").toLowerCase();
const name = arg("name").replace(/\s+/g, " ");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Indique o email: --email <email>");
if (name.length < 2) throw new Error('Indique o nome: --name "<nome>"');

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL.");

const db = createPrismaClient(url);
try {
  const result = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TEAM_LOCK})`;
    if (await tx.platformUser.count({ where: { role: "PLATFORM_ADMIN", active: true } })) return "exists" as const;
    if (await tx.platformUser.findUnique({ where: { email }, select: { id: true } })) return "email_taken" as const;
    const id = randomUUID();
    await tx.platformUser.create({ data: { id, name, email, role: "PLATFORM_ADMIN" } });
    await tx.platformAuditLog.create({
      data: { action: "team.bootstrap_admin", targetType: "platform_user", targetId: id, metadata: { source: "scripts/platform-bootstrap.ts" } },
    });
    return "created" as const;
  });
  if (result === "exists") console.log("Já existe um administrador activo. Os outros membros entram por convite, na página Equipa.");
  else if (result === "email_taken") console.log("Já existe uma conta da equipa com este email.");
  else console.log(`Administrador criado: ${email}. Abra o backoffice, escolha «Esqueceu a senha ou recebeu um convite?» e siga o link do email.`);
} finally {
  await db.$disconnect();
}
