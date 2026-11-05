// Indexação (decisão do responsável a 05/11/2026): só as páginas públicas, o resto proibido.
import { test } from "node:test";
import assert from "node:assert/strict";
import robots from "../../src/app/robots.ts";
import { INDEXABLE, INDEXABLE_PATHS } from "../../src/lib/seo.ts";

test("robots.txt: abre só as páginas públicas e proíbe o resto", () => {
  const { rules } = robots();
  assert.ok(!Array.isArray(rules));
  assert.equal(rules.userAgent, "*");
  assert.equal(rules.disallow, "/");
  assert.deepEqual(rules.allow, ["/entrar", "/registar", "/recuperar-senha", "/termos"]);
});

test("nenhuma página privada ou com tokens entra na lista", () => {
  for (const path of ["/", "/app", "/backoffice", "/api", "/nova-senha", "/convite", "/criar-empresa", "/aceitar-termos", "/sentry-tunnel"]) {
    assert.equal(INDEXABLE_PATHS.some((p) => path === p || path.startsWith(`${p}/`)), false, path);
  }
  assert.deepEqual(INDEXABLE.robots, { index: true, follow: true });
});
