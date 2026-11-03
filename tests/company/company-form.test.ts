import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMAIL_MESSAGE_MAX,
  EMPTY_COMPANY,
  applyDocumentPrefs,
  applyEmailMessages,
  defaultEmailMessage,
  emailMessageValues,
  validateEmailMessages,
  applyProfile,
  documentPrefsValues,
  isAllowedDefaultTax,
  vatRegimeWarning,
  profileValues,
  validateCompanyProfile,
  validateDocumentPrefs,
  validateLogo,
} from "../../src/modules/company/domain/company-form.ts";
import { toCsv } from "../../src/lib/csv.ts";

const ok = { ...profileValues(EMPTY_COMPANY), name: "Empresa Teste, Lda", taxId: "5000000000", vatRegime: "simplified" as const, address: "Rua de teste, 1", province: "Luanda", phone: "+244 923 000 000" };

test("empresa: obrigatórios nome, NIF, endereço, província e telefone", () => {
  assert.deepEqual(Object.keys(validateCompanyProfile(profileValues(EMPTY_COMPANY))).sort(), ["address", "name", "phone", "province", "taxId", "vatRegime"]);
  assert.deepEqual(validateCompanyProfile(ok), {});
});

test("empresa: o NIF genérico do consumidor final não serve como NIF do emitente", () => {
  assert.ok(validateCompanyProfile({ ...ok, taxId: "999999999" }).taxId);
  assert.ok(validateCompanyProfile({ ...ok, taxId: "500 000" }).taxId);
});

test("empresa: formatos opcionais e gravação normalizada", () => {
  assert.ok(validateCompanyProfile({ ...ok, email: "x" }).email);
  assert.ok(validateCompanyProfile({ ...ok, address: "x".repeat(121) }).address);
  const c = applyProfile(EMPTY_COMPANY, { ...ok, taxId: "abc-1", website: "  " }, "t");
  assert.equal(c.taxId, "ABC-1");
  assert.equal(c.website, undefined);
  assert.equal(c.country, "Angola");
});

test("documentos: até 3 contas, número obrigatório e nome quando é «Outro»", () => {
  const base = documentPrefsValues(EMPTY_COMPANY);
  assert.deepEqual(validateDocumentPrefs(base), {});
  const e = validateDocumentPrefs({ ...base, bankAccounts: [{ kind: "iban", value: "" }, { kind: "other", value: "123" }] });
  assert.ok(e.bank0 && e.bankLabel1);
  const four = Array.from({ length: 4 }, () => ({ kind: "nib" as const, value: "1" }));
  assert.ok(validateDocumentPrefs({ ...base, bankAccounts: four }).bankAccounts);
  const saved = applyDocumentPrefs(EMPTY_COMPANY, { ...base, footer: " Rodapé ", bankAccounts: [{ kind: "iban", value: "ao06 0000", label: "x" }] }, "t");
  assert.deepEqual(saved.bankAccounts, [{ kind: "iban", value: "AO06 0000", label: undefined }]);
  assert.equal(saved.documents.footer, "Rodapé");
});

test("impostos: a taxa predefinida só pode ser uma regra activa do cadastro", () => {
  assert.equal(EMPTY_COMPANY.defaultTaxRuleId, "IVA-ISENTO");
  assert.ok(isAllowedDefaultTax("IVA-RATE-01", "2026-11-01"));
  assert.equal(isAllowedDefaultTax("IVA-RATE-04", "2026-11-01"), false);
});

test("logótipo: PNG/JPEG, 300 KB, 550 × 420 px", () => {
  assert.equal(validateLogo({ type: "image/png", size: 1000 }, { width: 550, height: 420 }), null);
  assert.ok(validateLogo({ type: "image/gif", size: 1000 }));
  assert.ok(validateLogo({ type: "image/jpeg", size: 300 * 1024 + 1 }));
  assert.ok(validateLogo({ type: "image/png", size: 1000 }, { width: 600, height: 100 }));
});

test("CSV: separador ;, aspas, BOM e protecção contra fórmulas", () => {
  const csv = toCsv(["A", "B"], [["x;y", 'diz "olá"'], ["=SOMA(1)", null]]);
  assert.equal(csv, '﻿A;B\r\n"x;y";"diz ""olá"""\r\n\'=SOMA(1);\r\n');
});

test("regime de IVA: aviso (sem bloquear) ao escolher IVA 14% fora do regime geral", () => {
  assert.ok(vatRegimeWarning("simplified", "subject"));
  assert.ok(vatRegimeWarning("exclusion", "subject"));
  assert.equal(vatRegimeWarning("general", "subject"), null);
  assert.equal(vatRegimeWarning("simplified", "exempt"), null);
  assert.equal(vatRegimeWarning("", "subject"), null);
});

test("mensagens de email: opcionais, até 1000 caracteres, separadas para documentos e recibos", () => {
  assert.deepEqual(emailMessageValues(EMPTY_COMPANY), { documents: "", receipts: "" });
  assert.deepEqual(validateEmailMessages({ documents: "", receipts: "" }), {});
  assert.deepEqual(Object.keys(validateEmailMessages({ documents: "a".repeat(EMAIL_MESSAGE_MAX + 1), receipts: "ok" })), ["documents"]);
  assert.deepEqual(validateEmailMessages({ documents: `  ${"a".repeat(EMAIL_MESSAGE_MAX)}  `, receipts: "" }), {});

  const saved = applyEmailMessages(EMPTY_COMPANY, { documents: "  Obrigado pela preferência.  ", receipts: "" }, "2026-11-03T10:00:00.000Z");
  assert.deepEqual(saved.emailMessages, { documents: "Obrigado pela preferência.", receipts: undefined });
  assert.equal(saved.updatedAt, "2026-11-03T10:00:00.000Z");
  assert.equal(defaultEmailMessage(saved, "document"), "Obrigado pela preferência.");
  assert.equal(defaultEmailMessage(saved, "receipt"), "");

  // Apagar os dois textos não deixa um objecto vazio guardado.
  assert.equal(applyEmailMessages(saved, { documents: " ", receipts: "" }, "2026-11-03T11:00:00.000Z").emailMessages, undefined);
  assert.equal(defaultEmailMessage({ ...EMPTY_COMPANY, emailMessages: { receipts: "Pagamento recebido." } }, "receipt"), "Pagamento recebido.");
});
