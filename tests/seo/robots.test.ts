// Indexação (decisão do responsável a 05/11/2026): só as páginas públicas, o resto proibido.
import { test } from "node:test";
import assert from "node:assert/strict";
import robots from "../../src/app/robots.ts";
import sitemap from "../../src/app/sitemap.ts";
import { INDEXABLE_PATHS, indexable, matchesPath, publicPage, SITE_URL } from "../../src/lib/seo.ts";

test("robots.txt: abre o endereço principal, as páginas públicas e o que precisam para se desenhar; proíbe o resto", () => {
  const { rules } = robots();
  assert.ok(!Array.isArray(rules));
  assert.equal(rules.userAgent, "*");
  assert.equal(rules.disallow, "/");
  const allow = rules.allow as string[];
  for (const path of ["/$", "/entrar", "/registar", "/recuperar-senha", "/termos", "/_next/static/", "/favicon.ico"]) {
    assert.ok(allow.includes(path), path);
  }
  assert.equal(robots().sitemap, "https://vninvoice.co.ao/sitemap.xml");
  for (const path of ["/opengraph-image", "/sitemap.xml"]) assert.ok(allow.includes(path), path);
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

test("sitemap: o endereço principal e as páginas públicas, no domínio de produção, e mais nada", () => {
  assert.deepEqual(
    sitemap().map((e) => e.url),
    [SITE_URL, `${SITE_URL}/entrar`, `${SITE_URL}/registar`, `${SITE_URL}/recuperar-senha`, `${SITE_URL}/termos`],
  );
  assert.equal(SITE_URL, "https://vninvoice.co.ao");
});

test("publicPage: endereço canónico, partilha (Open Graph) e indexação conforme a query", () => {
  const meta = publicPage({ path: "/termos", title: "Termos", description: "Os termos." });
  assert.deepEqual(meta.alternates, { canonical: "/termos" });
  assert.deepEqual(meta.robots, { index: true, follow: true });
  assert.equal((meta.openGraph as { url?: string }).url, "/termos");
  assert.equal((meta.openGraph as { locale?: string }).locale, "pt_AO");
  assert.equal(meta.description, "Os termos.");
  // Com query (ex.: ?voltar=), a variante não se indexa, mas o canónico aponta para a página limpa.
  const withQuery = publicPage({ path: "/entrar", title: "Entrar", description: "x", hasQuery: true });
  assert.equal(withQuery.robots, undefined);
  assert.deepEqual(withQuery.alternates, { canonical: "/entrar" });
});
