// Arranque da tarefa de submissão à AGT com o cofre (F6): quando nasce, o que diz quando não nasce, o log sem
// repetições e as voltas sem sobreposição. Nenhum pedido sai daqui. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { agtWorkerPlan, oneAtATime, throttledLog } from "../../src/modules/agt/submission/worker-startup.ts";

const MASTER = randomBytes(32).toString("base64");
const READY = {
  AGT_WORKER_ENABLED: "true",
  NODE_ENV: "development",
  AGT_ENVIRONMENT: "homologation",
  AGT_BASE_URL: "https://agt-falsa.invalid",
  AGT_USERNAME: "teste",
  AGT_PASSWORD: "senha-de-teste",
  AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0",
  AGT_SOFTWARE_PRIVATE_KEY_PATH: "/nao/usado/nos/testes.pem",
  AGT_SIGNATURE_VERSION: "1",
  AGT_TRIAL_TENANT_IDS: " empresa-a , empresa-b ,",
  AGT_KEY_ENCRYPTION_KEY: MASTER,
};

test("com tudo pronto, nasce em homologação e só para as empresas do ensaio", () => {
  const plan = agtWorkerPlan(READY);
  assert.equal(plan.run, true);
  assert.ok(plan.run);
  assert.equal(plan.config.environment, "homologation");
  assert.deepEqual(plan.tenantIds, ["empresa-a", "empresa-b"]);
});

test("interruptor desligado: não nasce e não diz nada", () => {
  for (const value of [undefined, "", "false", "TRUE", "1"]) {
    assert.deepEqual(agtWorkerPlan({ ...READY, AGT_WORKER_ENABLED: value }), { run: false, reason: null });
  }
});

test("cada condição em falta impede o arranque com um motivo sem valores secretos", () => {
  const cases: [Record<string, string | undefined>, RegExp][] = [
    [{ NODE_ENV: "production" }, /produção/],
    [{ AGT_ENVIRONMENT: "disabled" }, /só corre em homologação \(AGT_ENVIRONMENT=disabled\)/],
    [{ AGT_ENVIRONMENT: "mock" }, /AGT_ENVIRONMENT=mock/],
    [{ AGT_ENVIRONMENT: "production", AGT_ALLOW_PRODUCTION: "true" }, /configuração da AGT inválida/],
    [{ AGT_ENVIRONMENT: "nada" }, /configuração da AGT inválida/],
    [{ AGT_PASSWORD: "" }, /AGT_USERNAME e AGT_PASSWORD/],
    [{ AGT_SOFTWARE_VALIDATION_NUMBER: "" }, /AGT_SOFTWARE_VALIDATION_NUMBER/],
    [{ AGT_BASE_URL: "https://sifp.minfin.gov.ao" }, /servidor de produção/],
    [{ AGT_TRIAL_TENANT_IDS: "" }, /AGT_TRIAL_TENANT_IDS está vazio/],
    [{ AGT_TRIAL_TENANT_IDS: " , " }, /AGT_TRIAL_TENANT_IDS está vazio/],
    [{ AGT_KEY_ENCRYPTION_KEY: undefined }, /AGT_KEY_ENCRYPTION_KEY falta ou é inválida/],
    [{ AGT_KEY_ENCRYPTION_KEY: randomBytes(16).toString("base64") }, /AGT_KEY_ENCRYPTION_KEY falta ou é inválida/],
  ];
  for (const [change, reason] of cases) {
    const plan = agtWorkerPlan({ ...READY, ...change });
    assert.equal(plan.run, false, JSON.stringify(change));
    assert.ok(!plan.run && plan.reason);
    assert.match(plan.reason, reason);
    for (const secret of [MASTER, "senha-de-teste", "/nao/usado/nos/testes.pem"]) assert.ok(!plan.reason.includes(secret), "o motivo não leva segredos");
  }
});

test("o mesmo motivo só aparece uma vez em cada janela; motivos diferentes aparecem sempre", () => {
  const out: string[] = [];
  let clock = 0;
  const log = throttledLog((m) => out.push(m), 60_000, () => clock);
  log("empresa-a sem chave");
  log("empresa-a sem chave");
  log("empresa-b sem chave");
  clock = 59_999;
  log("empresa-a sem chave");
  clock = 60_000;
  log("empresa-a sem chave");
  assert.deepEqual(out, ["empresa-a sem chave", "empresa-b sem chave", "empresa-a sem chave"]);
});

test("uma volta não começa enquanto a anterior não acabar, e um erro não a prende", async () => {
  let release!: () => void;
  let runs = 0;
  let fail = false;
  const turn = oneAtATime(async () => {
    runs += 1;
    if (fail) throw new Error("falhou");
    await new Promise<void>((resolve) => (release = resolve));
    return runs;
  });
  const first = turn();
  assert.equal(await turn(), undefined, "a segunda não começa");
  release();
  assert.equal(await first, 1);
  fail = true;
  await assert.rejects(turn(), /falhou/);
  fail = false;
  const third = turn();
  release();
  assert.equal(await third, 3, "depois do erro volta a correr");
});
