// Ensaio com valores reais (D-34, autorizado pelo responsável a 04/11/2026): põe o plano START à venda só para
// a empresa do responsável, na base local, copiando os limites e o preço mensal da versão em rascunho do
// catálogo (doc. 04). O catálogo público continua em rascunho (D-04). Não paga nada nem fala com a EasyPay.
//
//   node --env-file=.env.local scripts/live-payment-start.ts --email <email do proprietário>
//
// Recusa bases que não sejam locais. Pode correr-se mais de uma vez: se a versão já existir, não cria outra.
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL no .env.local.");
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Só corre contra a base local de desenvolvimento.");

const at = process.argv.indexOf("--email");
const email = at > 0 ? process.argv[at + 1]?.trim().toLowerCase() : "";
if (!email) throw new Error("Indique o email do proprietário: --email <email>");

const db = createPrismaClient(url);
try {
  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error("Não há nenhuma conta com esse email na base local.");
  const owned = await db.member.findMany({ where: { userId: user.id, role: "owner" }, select: { organizationId: true, organization: { select: { name: true } } } });
  if (owned.length !== 1) throw new Error(`Esta conta é proprietária de ${owned.length} empresas; o ensaio precisa de exactamente uma.`);
  const tenantId = owned[0].organizationId;

  const existing = await db.planVersion.findFirst({ where: { planCode: "START", tenantId, status: "published" }, select: { id: true } });
  if (existing) {
    console.log(`O START já está à venda para ${owned[0].organization.name}. Nada mudou.`);
  } else {
    const draft = await db.planVersion.findFirst({
      where: { planCode: "START", tenantId: null },
      orderBy: { version: "desc" },
      include: { prices: { where: { duration: "MONTHLY" } } },
    });
    const price = draft?.prices[0];
    if (!draft || !price) throw new Error("O catálogo não tem o START mensal com preço.");
    const last = await db.planVersion.findFirst({ where: { planCode: "START" }, orderBy: { version: "desc" }, select: { version: true } });
    const version = await db.planVersion.create({
      data: { planCode: "START", version: (last?.version ?? 0) + 1, tenantId, limits: draft.limits ?? undefined, features: draft.features ?? [] },
    });
    await db.planPrice.create({ data: { planVersionId: version.id, duration: "MONTHLY", amount: price.amount } });
    await db.planVersion.update({ where: { id: version.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "ensaio-pagamento-real" } });
    console.log(`START mensal à venda só para ${owned[0].organization.name}: ${price.amount.toFixed(2)} Kz (versão privada ${version.version}).`);
  }
} finally {
  await db.$disconnect();
}
