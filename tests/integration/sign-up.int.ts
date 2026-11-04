// Registo com NIF e sem duplicados (D-26), pelas rotas do Better Auth. Precisa do servidor local a correr
// (npm run dev) e de INTEGRATION_BASE_URL. Cria contas descartáveis na base de desenvolvimento e apaga-as no
// fim (a auditoria e as provas dos Termos ficam, são só de acrescentar).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { TERMS_VERSION } from "../../src/modules/terms/domain/terms.ts";
import { resetLocalRateLimits } from "./local-rate-limit.ts";
import { testTaxId } from "./test-tax-id.ts";

const BASE = process.env.INTEGRATION_BASE_URL;
const DB = process.env.DATABASE_URL;
const CAPTCHA = { "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" };

class Client {
  private cookies = new Map<string, string>();
  async call(path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const response = await fetch(`${BASE}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: BASE!,
        "content-type": "application/json",
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, ...rest] = pair.split("=");
      this.cookies.set(name.trim(), rest.join("="));
    }
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: response.status, json: json as Record<string, unknown> | null };
  }
}

describe("registo com NIF e sem duplicados (D-26)", { skip: (!BASE || !DB) && "sem INTEGRATION_BASE_URL" }, () => {
  const run = randomBytes(4).toString("hex");
  const password = `Registo-${randomBytes(8).toString("hex")}`;
  const addr = (label: string) => `delivered+${label}-${run}@resend.dev`;
  const taxId = testTaxId();
  let db: PrismaClient;
  let orgId = "";

  const signUp = (client: Client, label: string, extra: Record<string, unknown>) =>
    client.call("/sign-up/email", { name: `Teste ${label}`, email: addr(label), password, acceptTerms: TERMS_VERSION, ...extra }, CAPTCHA);
  const code = (res: { json: Record<string, unknown> | null }) => (res.json as { code?: string } | null)?.code;
  const verify = (label: string) => db.user.update({ where: { email: addr(label) }, data: { emailVerified: true } });
  // O alerta ao dono não é aguardado pela resposta: espera-se um pouco pela auditoria.
  async function alertsFor(label: string, expected: number) {
    const user = await db.user.findUniqueOrThrow({ where: { email: addr(label) }, select: { id: true } });
    const where = { action: "auth.existing_account_alert", targetId: user.id };
    for (let i = 0; i < 20 && (await db.auditLog.count({ where })) < expected; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    return db.auditLog.count({ where });
  }
  async function signIn(client: Client, label: string) {
    const res = await client.call("/sign-in/email", { email: addr(label), password }, CAPTCHA);
    assert.equal(res.status, 200, `entrada ${label}: ${JSON.stringify(res.json)}`);
  }

  before(async () => {
    db = createPrismaClient(DB!);
    await resetLocalRateLimits(db, DB!);
  });

  after(async () => {
    if (!db) return;
    if (orgId) await db.organization.deleteMany({ where: { id: orgId } });
    await db.user.deleteMany({ where: { email: { endsWith: `-${run}@resend.dev` } } });
    await db.emailOutbox.deleteMany({ where: { kind: "security", toAddress: { endsWith: `-${run}@resend.dev` } } });
    await db.$disconnect();
  });

  test("sem NIF, ou com um NIF que não serve, a conta não se cria", async () => {
    const stranger = new Client();
    for (const [extra, expected] of [
      [{}, "TAX_ID_REQUIRED"],
      [{ taxId: "!!" }, "TAX_ID_INVALID"],
      [{ taxId: "999999999" }, "TAX_ID_INVALID"],
    ] as const) {
      const res = await signUp(stranger, "sem-nif", extra);
      assert.equal(res.status, 400);
      assert.equal(code(res), expected);
    }
    assert.equal(await db.user.count({ where: { email: addr("sem-nif") } }), 0);
  });

  test("o NIF fica com a pessoa, já na forma guardada; o mesmo email não abre outra conta", async () => {
    const first = new Client();
    const res = await signUp(first, "primeira", { taxId: ` ${taxId.toLowerCase()} ` });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const user = await db.user.findUniqueOrThrow({ where: { email: addr("primeira") }, select: { signupTaxId: true } });
    assert.equal(user.signupTaxId, taxId.toUpperCase());

    const again = await new Client().call(
      "/sign-up/email",
      { name: "Outra vez", email: addr("primeira").toUpperCase(), password, acceptTerms: TERMS_VERSION, taxId: testTaxId() },
      CAPTCHA,
    );
    assert.equal(again.status, 400);
    assert.equal(code(again), "EMAIL_TAKEN");
    // O email ainda não foi confirmado: ninguém recebe o alerta.
    assert.equal(await alertsFor("primeira", 0), 0);
  });

  test("um registo por confirmar não prende o NIF; depois de confirmado, o NIF tem conta", async () => {
    // A primeira pessoa ainda não confirmou o email: outra pode registar-se com o mesmo NIF.
    const second = await signUp(new Client(), "segunda", { taxId });
    assert.equal(second.status, 200, JSON.stringify(second.json));
    await verify("primeira");
    const third = await signUp(new Client(), "terceira", { taxId });
    assert.equal(third.status, 400);
    assert.equal(code(third), "TAX_ID_TAKEN");
    assert.equal(await db.user.count({ where: { email: addr("terceira") } }), 0);

    // O dono do NIF recebe o alerta (na fila de emails, só para ele); uma nova tentativa no mesmo dia, mesmo
    // com o email, não repete o alerta.
    assert.equal(await alertsFor("primeira", 1), 1);
    const queued = await db.emailOutbox.findMany({ where: { kind: "security", toAddress: { in: [addr("primeira"), addr("terceira")] } }, select: { toAddress: true } });
    assert.deepEqual(queued.map((q) => q.toAddress), [addr("primeira")]);
    const again = await new Client().call(
      "/sign-up/email",
      { name: "Outra vez", email: addr("primeira"), password, acceptTerms: TERMS_VERSION, taxId: testTaxId() },
      CAPTCHA,
    );
    assert.equal(code(again), "EMAIL_TAKEN");
    assert.equal(await alertsFor("primeira", 2), 1);
  });

  test("a empresa nasce com o NIF do registo e conta o trial desse NIF; o segundo pedido com o mesmo NIF é recusado", async () => {
    const first = new Client();
    await signIn(first, "primeira");
    const org = await first.call("/organization/create", { name: `Empresa Registo ${run}`, slug: `registo-${run}` });
    assert.equal(org.status, 200, JSON.stringify(org.json));
    orgId = String(org.json?.id);
    const profile = await db.companyProfile.findUniqueOrThrow({ where: { tenantId: orgId } });
    assert.equal(profile.taxId, taxId);
    assert.equal((profile.data as { taxId?: string }).taxId, taxId);
    assert.equal((await db.trialClaim.findUniqueOrThrow({ where: { taxId } })).tenantId, orgId);

    // A segunda pessoa registou o mesmo NIF antes de a primeira confirmar: ao criar a empresa, é recusada.
    await verify("segunda");
    const second = new Client();
    await signIn(second, "segunda");
    const refused = await second.call("/organization/create", { name: `Empresa Dupla ${run}`, slug: `dupla-${run}` });
    assert.equal(refused.status, 400);
    assert.equal(code(refused), "TAX_ID_TAKEN");
    assert.equal(await db.organization.count({ where: { slug: `dupla-${run}` } }), 0);
  });

  test("quem vem por convite não indica NIF, mas o convite tem de ser seu; sem NIF não cria empresa", async () => {
    const owner = new Client();
    await signIn(owner, "primeira");
    await owner.call("/organization/set-active", { organizationId: orgId });
    const invite = await owner.call("/organization/invite-member", { organizationId: orgId, email: addr("convidada"), role: "operator" });
    assert.equal(invite.status, 200, JSON.stringify(invite.json));
    const invitationId = String(invite.json?.id);

    // O convite é para outro email: não dispensa o NIF.
    const wrong = await signUp(new Client(), "intrusa", { invitationId });
    assert.equal(code(wrong), "TAX_ID_REQUIRED");

    const invited = new Client();
    const res = await signUp(invited, "convidada", { invitationId });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const user = await db.user.findUniqueOrThrow({ where: { email: addr("convidada") }, select: { signupTaxId: true } });
    assert.equal(user.signupTaxId, null);

    await verify("convidada");
    await signIn(invited, "convidada");
    const org = await invited.call("/organization/create", { name: `Empresa Sem NIF ${run}`, slug: `sem-nif-${run}` });
    assert.equal(org.status, 400);
    assert.equal(code(org), "TAX_ID_REQUIRED");
  });
});
