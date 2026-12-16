// «Voltar a enviar» um pedido abandonado antes de chegar à AGT (puro). npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RELEASE_CHECK_MAX_AGE_MS, RELEASE_MESSAGES, releaseEligibility, type ReleaseCandidate } from "../../src/modules/agt/submission/release.ts";

const now = new Date("2026-12-15T12:00:00.000Z");
const abandonedAt = new Date("2026-12-14T08:00:00.000Z");
const check = (id: string, decision: string, at: Date) => ({ id, decision, createdAt: at });
const after = new Date("2026-12-15T09:00:00.000Z");

const candidate = (over: Partial<ReleaseCandidate> = {}): ReleaseCandidate => ({
  status: "gave_up",
  requestId: null,
  abandonedAt,
  documents: [
    { documentId: "d1", documentNo: "FT A/1", agtState: "issued_pending_submission", released: false, latestCheck: check("c1", "unknown", after) },
    { documentId: "d2", documentNo: "FT A/2", agtState: "issued_pending_submission", released: false, latestCheck: check("c2", "unknown", after) },
  ],
  ...over,
});

test("liberta os documentos à espera quando cada um tem um E93 recente, depois do abandono", () => {
  assert.deepEqual(releaseEligibility(candidate(), now), {
    ok: true,
    documents: [
      { documentId: "d1", documentNo: "FT A/1", checkId: "c1" },
      { documentId: "d2", documentNo: "FT A/2", checkId: "c2" },
    ],
  });
});

test("ignora os documentos que já não estão à espera ou já foram libertados", () => {
  const c = candidate();
  c.documents[0] = { ...c.documents[0], agtState: "validated", latestCheck: null };
  c.documents.push({ documentId: "d3", documentNo: "FT A/3", agtState: "issued_pending_submission", released: true, latestCheck: null });
  const r = releaseEligibility(c, now);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ok && r.documents.map((d) => d.documentId), ["d2"]);
});

test("só pedidos abandonados e sem número de pedido da AGT", () => {
  assert.deepEqual(releaseEligibility(candidate({ status: "to_send" }), now), { ok: false, reason: RELEASE_MESSAGES.notAbandoned });
  assert.deepEqual(releaseEligibility(candidate({ requestId: "202600000000001" }), now), { ok: false, reason: RELEASE_MESSAGES.reachedAgt });
});

test("nada à espera: não há o que libertar", () => {
  const c = candidate();
  for (const d of c.documents) d.released = true;
  assert.deepEqual(releaseEligibility(c, now), { ok: false, reason: RELEASE_MESSAGES.nothingWaiting });
});

test("sem prova de que a AGT não os tem, não se liberta nenhum", () => {
  const cases: ReleaseCandidate["documents"][number]["latestCheck"][] = [
    null,
    check("c", "validated", after),
    check("c", "unexpected", after),
    check("c", "retry", after),
    check("c", "config_error", after),
    check("c", "unknown", abandonedAt), // no momento do abandono não conta
    check("c", "unknown", new Date(abandonedAt.getTime() - 1)),
    check("c", "unknown", new Date(now.getTime() - RELEASE_CHECK_MAX_AGE_MS)), // mais de 24 horas
  ];
  for (const latestCheck of cases) {
    const c = candidate();
    c.documents[1] = { ...c.documents[1], latestCheck };
    assert.deepEqual(releaseEligibility(c, now), { ok: false, reason: RELEASE_MESSAGES.needsCheck }, JSON.stringify(latestCheck));
  }
});

test("as mensagens não levam travessões", () => {
  for (const m of Object.values(RELEASE_MESSAGES)) assert.doesNotMatch(m, /[—–]/);
});
