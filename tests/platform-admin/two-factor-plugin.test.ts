// O 2FA da equipa usa a tabela própria sem alterar o 2FA dos clientes (D-33: contas separadas).
import { test } from "node:test";
import assert from "node:assert/strict";
import { twoFactor } from "better-auth/plugins/two-factor";
import { isolatedTwoFactor, PLATFORM_TWO_FACTOR_MODEL } from "../../src/modules/platform-admin/two-factor-plugin.ts";

const modelOf = (plugin: { schema?: unknown }) => (plugin.schema as { twoFactor: { modelName?: string } }).twoFactor.modelName;

test("o plugin da equipa aponta para a tabela própria e o dos clientes continua na sua", () => {
  const customer = twoFactor({ issuer: "VN INVOICE" });
  const platform = isolatedTwoFactor({ issuer: "VN INVOICE Backoffice" }, PLATFORM_TWO_FACTOR_MODEL);
  assert.equal(modelOf(platform), "platformTwoFactor");
  assert.notEqual(modelOf(customer), "platformTwoFactor");
  // Um plugin de clientes criado depois também não herda o nome da equipa.
  assert.notEqual(modelOf(twoFactor({ issuer: "VN INVOICE" })), "platformTwoFactor");
  assert.equal(platform.id, customer.id);
});

test("prova de que a opção modelName do Better Auth 1.7.15 muda o esquema partilhado (por isso não se usa)", () => {
  const customer = twoFactor({ issuer: "VN INVOICE" });
  const before = modelOf(customer);
  twoFactor({ issuer: "x", schema: { twoFactor: { modelName: "contaminado" } } });
  const leaked = modelOf(customer) === "contaminado";
  // Repor o objecto partilhado para não afectar outros testes neste processo.
  twoFactor({ issuer: "x", schema: { twoFactor: { modelName: before ?? "twoFactor" } } });
  assert.equal(leaked, true, "se o Better Auth deixar de partilhar o esquema, este teste avisa e o isolamento pode ser revisto");
});
