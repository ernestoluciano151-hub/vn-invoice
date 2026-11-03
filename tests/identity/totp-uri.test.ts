import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnTotpUri } from "../../src/modules/identity/domain/totp-uri.ts";

const email = "pessoa@example.com";
// Mesmo formato que o Better Auth gera (`@better-auth/utils/otp`).
const uri = (issuer = "VN INVOICE", account = email, secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP") =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?${new URLSearchParams({ secret, issuer, digits: "6", period: "30" })}`;

test("aceita o endereço TOTP do VN INVOICE da própria conta", () => {
  assert.equal(isOwnTotpUri(uri(), email), true);
});

test("recusa endereços de outra conta, de outro emissor ou de outro tipo", () => {
  assert.equal(isOwnTotpUri(uri("VN INVOICE", "outra@example.com"), email), false);
  assert.equal(isOwnTotpUri(uri("Outro"), email), false);
  assert.equal(isOwnTotpUri(uri().replace("otpauth://totp/", "otpauth://hotp/"), email), false);
  assert.equal(isOwnTotpUri("https://exemplo.ao/?secret=JBSWY3DPEHPK3PXP", email), false);
});

test("recusa chaves inválidas, textos longos e valores que não são texto", () => {
  assert.equal(isOwnTotpUri(uri("VN INVOICE", email, "curta"), email), false);
  assert.equal(isOwnTotpUri(uri("VN INVOICE", email, "minusculas234567abc"), email), false);
  assert.equal(isOwnTotpUri(`${uri()}&x=${"a".repeat(600)}`, email), false);
  assert.equal(isOwnTotpUri(undefined, email), false);
  assert.equal(isOwnTotpUri(uri(), ""), false);
});
