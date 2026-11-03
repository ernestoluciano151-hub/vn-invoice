// Content Security Policy: nonce por pedido, sem 'unsafe-inline' nos scripts, terceiros só quando ligados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TURNSTILE_ORIGIN, buildCsp, newNonce, originOf } from "../src/lib/security/csp.ts";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

test("produção: scripts só com o nonce, sem eval nem inline, e sem molduras de fora", () => {
  const csp = buildCsp({ nonce: "abc", dev: false });
  const scripts = directive(csp, "script-src");
  assert.match(scripts, /'nonce-abc' 'strict-dynamic'/);
  assert.ok(!scripts.includes("unsafe-inline") && !scripts.includes("unsafe-eval"));
  assert.ok(scripts.includes(TURNSTILE_ORIGIN));
  assert.equal(directive(csp, "object-src"), "object-src 'none'");
  assert.equal(directive(csp, "frame-ancestors"), "frame-ancestors 'none'");
  assert.ok(csp.endsWith("upgrade-insecure-requests"));
});

test("desenvolvimento: eval para o React, sem promover http para https", () => {
  const csp = buildCsp({ nonce: "abc", dev: true });
  assert.ok(directive(csp, "script-src").includes("'unsafe-eval'"));
  assert.ok(!csp.includes("upgrade-insecure-requests"));
});

test("Chatwoot e EasyPay só entram quando configurados", () => {
  const off = buildCsp({ nonce: "n", dev: false });
  assert.ok(!off.includes("chatwoot") && !off.includes("appypay"));
  const on = buildCsp({ nonce: "n", dev: false, chatwootOrigin: "https://suporte.exemplo.test", easypayOrigins: ["https://widget.appypay.co.ao"] });
  for (const name of ["script-src", "frame-src", "connect-src"]) {
    assert.ok(directive(on, name).includes("https://suporte.exemplo.test"), name);
    assert.ok(directive(on, name).includes("https://widget.appypay.co.ao"), name);
  }
});

test("nonce novo em cada pedido; origem só de endereços http(s)", () => {
  assert.notEqual(newNonce(), newNonce());
  assert.equal(Buffer.from(newNonce(), "base64").length, 16);
  assert.equal(originOf("https://suporte.exemplo.test/caminho"), "https://suporte.exemplo.test");
  assert.equal(originOf("javascript:alert(1)"), null);
  assert.equal(originOf(undefined), null);
});
