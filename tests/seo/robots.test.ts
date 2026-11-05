// Indexação (decisão do responsável a 05/11/2026): só as páginas públicas, o resto proibido.
import { test } from "node:test";
import assert from "node:assert/strict";
import robots from "../../src/app/robots.ts";
import { INDEXABLE_PATHS, indexable, matchesPath } from "../../src/lib/seo.ts";

test("robots.txt: abre o endereço principal, as páginas públicas e o que precisam para se desenhar; proíbe o resto", () => {
  const { rules } = robots();
  assert.ok(!Array.isArray(rules));
  assert.equal(rules.userAgent, "*");
  assert.equal(rules.disallow, "/");
  const allow = rules.allow as string[];
  for (const path of ["/$", "/entrar", "/registar", "/recuperar-senha", "/termos", "/_next/static/", "/favicon.ico"]) {
    assert.ok(allow.includes(path), path);
  }
  for (const path of ["/app", "/backoffice", "/api", "/nova-senha", "/convite", "/criar-empresa", "/aceitar-termos", "/sentry-tunnel"]) {
    assert.equal(allow.some((a) => a !== "/$" && path.startsWith(a.replace(/\/$/, ""))), false, path);
  }
});

test("nenhuma página privada ou com tokens é indexável", () => {
  for (const path of ["/", "/app", "/backoffice", "/api", "/nova-senha", "/convite", "/criar-empresa", "/aceitar-termos", "/sentry-tunnel"]) {
    assert.equal(matchesPath(INDEXABLE_PATHS, path), false, path);
  }
});

test("a variante com query de uma página pública não se indexa", () => {
  assert.deepEqual(indexable(), { robots: { index: true, follow: true } });
  assert.deepEqual(indexable(true), {});
});
