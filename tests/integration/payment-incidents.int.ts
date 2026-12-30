// Avarias do fornecedor de pagamentos na base de testes (docs/infra/plano-alerta-pagamentos.md). Fornecedor e email
// falsos: nada sai para a rede. O que se prova: só a segunda falha abre, falhas ao mesmo tempo dão um email, um
// aviso por dia, o fecho com e sem prova, e que funciona sem nenhuma cobrança na base.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import type { AlertMessage } from "../../src/modules/payments/domain/incident.ts";
import { EasyPayApiError } from "../../src/modules/payments/easypay/client.ts";
import { createAccessMonitor, openIncidents, reportReferenceCreated, reportReferenceError } from "../../src/modules/payments/incident-store.ts";

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;

describe("avarias nos pagamentos", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const used: string[] = [];
  before(() => {
    base = createPrismaClient(url!);
  });
  after(async () => {
    await base?.paymentProviderIncident.deleteMany({ where: { provider: { in: used } } });
    await base?.$disconnect();
  });

  /** Um fornecedor próprio por teste, para não se cruzarem. */
  function setup() {
    const provider = `fake-${randomUUID()}`;
    used.push(provider);
    const sent: AlertMessage[] = [];
    let failing: EasyPayApiError | null = null;
    let probes = 0;
    const deps = { provider, notify: async (m: AlertMessage) => void sent.push(m) };
    const check = async () => {
      probes += 1;
      if (failing) throw failing;
    };
    return {
      provider,
      deps,
      sent,
      monitor: createAccessMonitor(base, check, deps),
      fail: (status: number | null = 401) => (failing = new EasyPayApiError("find_charge", status)),
      recover: () => (failing = null),
      probes: () => probes,
      subjects: () => sent.map((m) => m.subject),
      rows: () => base.paymentProviderIncident.findMany({ where: { provider }, orderBy: { startedAt: "asc" } }),
    };
  }
  const t0 = new Date("2026-12-30T10:00:00Z");
  const plus = (minutes: number) => new Date(t0.getTime() + minutes * MIN);

  test("uma falha curta não avisa; duas seguidas abrem a avaria, com um email, e o fecho dá outro", async () => {
    const s = setup();
    assert.equal(await s.monitor.tick(t0), "ok");
    assert.equal(await s.monitor.tick(plus(5)), "idle");
    s.fail();
    assert.equal(await s.monitor.tick(plus(60)), "suspect");
    s.recover();
    assert.equal(await s.monitor.tick(plus(70)), "ok");
    assert.equal((await s.rows()).length, 0);

    s.fail();
    assert.equal(await s.monitor.tick(plus(130)), "suspect");
    assert.equal(await s.monitor.tick(plus(135)), "idle");
    assert.equal(await s.monitor.tick(plus(140)), "down");
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar"]);
    const [incident] = await openIncidents(base, s.provider);
    assert.equal(incident.startedAt.getTime(), plus(130).getTime(), "conta desde a primeira falha");
    assert.deepEqual(incident.failure, { step: "find_charge", status: 401 });

    assert.equal(await s.monitor.tick(plus(150)), "down");
    assert.equal(s.sent.length, 1, "continuar a falhar não repete o email");
    s.recover();
    assert.equal(await s.monitor.tick(plus(160)), "ok");
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar", "Os pagamentos voltaram a funcionar"]);
    assert.deepEqual((await s.rows()).map((r) => [r.closedBy, r.failures]), [["probe", 2]]);
  });

  test("um aviso por dia, mesmo com o processo reiniciado a meio", async () => {
    const s = setup();
    s.fail(null);
    await s.monitor.tick(t0);
    await s.monitor.tick(plus(10));
    // Um processo novo não tem memória: a avaria aberta está na base.
    const other = createAccessMonitor(base, async () => { throw new EasyPayApiError("find_charge", null); }, s.deps);
    assert.equal(await other.tick(plus(20)), "down");
    assert.equal(s.sent.length, 1);
    await other.tick(new Date("2026-12-31T06:55:00Z"));
    assert.equal(s.sent.length, 1, "antes das 8h de Luanda");
    await other.tick(new Date("2026-12-31T07:00:00Z"));
    await other.tick(new Date("2026-12-31T15:00:00Z"));
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar", "Os pagamentos continuam a falhar"]);
  });

  test("clientes a falhar ao mesmo tempo dão uma avaria e um email, sem esperar pelo teste", async () => {
    const s = setup();
    const error = new EasyPayApiError("find_charge", 401);
    await Promise.all(Array.from({ length: 8 }, () => reportReferenceError(base, s.deps, error, t0)));
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar"]);
    assert.deepEqual((await s.rows()).map((r) => [r.kind, r.failures]), [["access", 8]]);
    assert.equal(await reportReferenceError(base, s.deps, new Error("base em baixo"), t0), false, "um erro nosso não é uma avaria da EasyPay");
    assert.equal(s.probes(), 0);
  });

  test("só a criação da referência falha: o teste a responder não a dá como resolvida", async () => {
    const s = setup();
    await reportReferenceError(base, s.deps, new EasyPayApiError("create_charge", 500), t0);
    assert.equal(await s.monitor.tick(plus(1)), "ok");
    assert.equal((await openIncidents(base, s.provider)).length, 1);
    assert.equal(await reportReferenceCreated(base, s.deps, plus(30)), 1);
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar", "Os pagamentos voltaram a funcionar"]);
    assert.equal(await reportReferenceCreated(base, s.deps, plus(31)), 0, "sem avaria não há email");

    await reportReferenceError(base, s.deps, new EasyPayApiError("create_charge", 500), plus(60));
    await s.monitor.tick(plus(60 + 24 * 60));
    assert.equal(s.sent.length, 3, "fechar por falta de notícias não diz que voltou a funcionar");
    assert.deepEqual((await s.rows()).map((r) => r.closedBy), ["reference", "quiet"]);
  });

  test("o acesso volta mas a referência continua a falhar: não há email de resolvido", async () => {
    const s = setup();
    await reportReferenceError(base, s.deps, new EasyPayApiError("find_charge", 401), t0);
    await reportReferenceError(base, s.deps, new EasyPayApiError("create_charge", 500), t0);
    const before = s.sent.length;
    assert.equal(await s.monitor.tick(plus(10)), "ok");
    assert.equal(s.sent.length, before);
    assert.deepEqual((await openIncidents(base, s.provider)).map((i) => i.kind), ["reference"]);
  });

  test("se o email falhar, o aviso volta a ficar por enviar", async () => {
    const s = setup();
    const broken = { ...s.deps, notify: async () => { throw new Error("fila em baixo"); } };
    await assert.rejects(reportReferenceError(base, broken, new EasyPayApiError("token", 401), t0));
    assert.equal((await openIncidents(base, s.provider))[0].lastAlertAt, null);
    s.fail();
    await s.monitor.tick(plus(5));
    assert.deepEqual(s.subjects(), ["Os pagamentos estão a falhar"]);
  });
});
