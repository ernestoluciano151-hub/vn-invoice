import { test } from "node:test";
import assert from "node:assert/strict";
import { CONSENT_TEXT_VERSION, consentEvents, effectiveConsents, parseConsentChoices } from "../../src/modules/communications/domain/consent.ts";

test("só um sim explícito conta como consentimento", () => {
  assert.deepEqual(parseConsentChoices(undefined), { commercial: false, newsletter: false });
  assert.deepEqual(parseConsentChoices({ commercial: "true", newsletter: 1 }), { commercial: false, newsletter: false });
  assert.deepEqual(parseConsentChoices({ commercial: true, extra: true }), { commercial: true, newsletter: false });
});

test("no registo ficam as duas escolhas, também o não, com a versão do texto", () => {
  const events = consentEvents("sign_up", { commercial: false, newsletter: true });
  assert.deepEqual(events.map((e) => [e.purpose, e.value, e.source]), [["commercial", false, "sign_up"], ["newsletter", true, "sign_up"]]);
  assert.ok(events.every((e) => e.textVersion === CONSENT_TEXT_VERSION));
});

test("nas preferências fica só o que mudou", () => {
  const previous = { commercial: true, newsletter: false };
  assert.deepEqual(consentEvents("preferences", previous, previous), []);
  const events = consentEvents("preferences", { commercial: false, newsletter: false }, previous);
  assert.deepEqual(events.map((e) => [e.purpose, e.value]), [["commercial", false]]);
});

test("um sim a um texto que mudou deixa de contar até ser renovado", () => {
  const latest = { commercial: { value: true, textVersion: CONSENT_TEXT_VERSION }, newsletter: { value: true, textVersion: "2026-01-01-antigo" } };
  const now = effectiveConsents({ commercial: true, newsletter: true }, latest);
  assert.deepEqual(now, { choices: { commercial: true, newsletter: false }, needsRenewal: ["newsletter"] });
  // Se o jurista confirmar que a mudança não altera o autorizado, a versão antiga volta a valer.
  const kept = effectiveConsents({ commercial: true, newsletter: true }, latest, { commercial: [CONSENT_TEXT_VERSION], newsletter: [CONSENT_TEXT_VERSION, "2026-01-01-antigo"] });
  assert.deepEqual(kept.needsRenewal, []);
});

test("sem prova do sim, ou com um não mais recente, não há consentimento", () => {
  assert.deepEqual(effectiveConsents({ commercial: true, newsletter: false }, {}), { choices: { commercial: false, newsletter: false }, needsRenewal: ["commercial"] });
  const refused = effectiveConsents({ commercial: true, newsletter: false }, { commercial: { value: false, textVersion: CONSENT_TEXT_VERSION } });
  assert.equal(refused.choices.commercial, false);
  // Quem disse não não é convidado a renovar.
  assert.deepEqual(effectiveConsents({ commercial: false, newsletter: false }, {}).needsRenewal, []);
});

test("renovar: voltar a marcar depois de um texto novo grava um evento com a versão actual", () => {
  const effective = effectiveConsents({ commercial: true, newsletter: false }, { commercial: { value: true, textVersion: "2026-01-01-antigo" } });
  const events = consentEvents("preferences", { commercial: true, newsletter: false }, effective.choices);
  assert.deepEqual(events.map((e) => [e.purpose, e.value, e.textVersion]), [["commercial", true, CONSENT_TEXT_VERSION]]);
});
