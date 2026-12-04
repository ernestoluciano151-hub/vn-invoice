import { test } from "node:test";
import assert from "node:assert/strict";
import { printCopyLabels } from "../../src/modules/documents/domain/print-copies.ts";

test("vias da impressão: segue o N.º de cópias da empresa", () => {
  assert.deepEqual(printCopyLabels("original"), ["Original"]);
  assert.deepEqual(printCopyLabels("duplicate"), ["Original", "Duplicado"]);
  assert.deepEqual(printCopyLabels("triplicate"), ["Original", "Duplicado", "Triplicado"]);
});

test("vias da impressão: as preferências próprias do cliente substituem as da empresa", () => {
  assert.deepEqual(printCopyLabels("duplicate", { useAccountDefaults: false, copies: "original" }), ["Original"]);
  assert.deepEqual(printCopyLabels("original", { useAccountDefaults: false, copies: "triplicate" }), ["Original", "Duplicado", "Triplicado"]);
});

test("vias da impressão: cliente sem preferências próprias usa as da empresa", () => {
  // useAccountDefaults em falta ou true: os campos do cliente são ignorados.
  assert.deepEqual(printCopyLabels("original", { copies: "triplicate" }), ["Original"]);
  assert.deepEqual(printCopyLabels("original", { useAccountDefaults: true, copies: "duplicate" }), ["Original"]);
  assert.deepEqual(printCopyLabels("duplicate", null), ["Original", "Duplicado"]);
  // Preferências próprias sem N.º de cópias: vale o da empresa.
  assert.deepEqual(printCopyLabels("duplicate", { useAccountDefaults: false }), ["Original", "Duplicado"]);
});

test("vias da impressão: valor em falta ou desconhecido dá só o original", () => {
  assert.deepEqual(printCopyLabels(undefined), ["Original"]);
  assert.deepEqual(printCopyLabels("quadruplicate" as never), ["Original"]);
});
