// Força da senha no registo e na nova senha (src/modules/identity/domain/password-strength.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { passwordStrength } from "../../src/modules/identity/domain/password-strength.ts";

const MIN = 6;

test("fraca: abaixo do mínimo, um só tipo de caracter, padrões óbvios e senhas muito usadas", () => {
  for (const p of ["Ab1!", "abcdefgh", "12345678", "aaaaaaaa", "abcdef", "654321", "Senha123", "angola123", "PASSWORD1"]) {
    assert.equal(passwordStrength(p, MIN), "weak", p);
  }
});

test("forte: dois tipos, ou os três ainda curtos", () => {
  for (const p of ["kianda7", "mesa-azul", "Kz2026!", "loja2030"]) assert.equal(passwordStrength(p, MIN), "strong", p);
});

test("segura: letras, números e símbolos com 10 ou mais, ou uma frase longa", () => {
  for (const p of ["Kianda#2026", "m3sa-Azul!9", "a minha loja abre cedo", "vendo-pao-todos-os-dias"]) {
    assert.equal(passwordStrength(p, MIN), "secure", p);
  }
});

test("uma frase longa só de letras é forte, não fraca", () => {
  assert.equal(passwordStrength("aminhalojaabrecedo", MIN), "strong");
});

test("com o mínimo de 6: abaixo é fraca, a partir de 6 conta o que a senha mistura", () => {
  assert.equal(passwordStrength("ab1!", MIN), "weak");
  assert.equal(passwordStrength("kz12!x", MIN), "strong");
});
