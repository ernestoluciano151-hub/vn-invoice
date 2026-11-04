// NIF da empresa no registo, ao criar a empresa e nas Configurações (src/modules/company/domain/tax-id.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { companyTaxIdProblem, normalizeCompanyTaxId } from "../../src/modules/company/domain/tax-id.ts";

test("NIF da empresa: obrigatório, só letras, números e hífen, nunca o do consumidor final", () => {
  assert.equal(companyTaxIdProblem(""), "Indique o NIF.");
  assert.equal(companyTaxIdProblem("   "), "Indique o NIF.");
  for (const bad of ["!!", "500 000 000", "999999999", "x".repeat(51)]) assert.match(companyTaxIdProblem(bad)!, /não parece válido/, bad);
  for (const good of ["5000000000", "004512345LA041", " 5417-123 "]) assert.equal(companyTaxIdProblem(good), null, good);
});

test("NIF da empresa: guardado sem espaços à volta e em maiúsculas, para a unicidade valer", () => {
  assert.equal(normalizeCompanyTaxId(" 004512345la041 "), "004512345LA041");
});
