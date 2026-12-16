import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUDIT_ACTIONS } from "../../src/modules/audit/domain/audit-entry.ts";
import { AUDIT_ACTION_LABELS, auditActionLabel } from "../../src/modules/platform-admin/domain/labels.ts";

describe("nomes das acções na auditoria do backoffice", () => {
  test("as acções da chave AGT têm nome por extenso", () => {
    assert.equal(auditActionLabel("agt.taxpayer_key_stored"), "Chave AGT guardada");
    assert.equal(auditActionLabel("agt.taxpayer_key_replaced"), "Chave AGT substituída");
    assert.equal(auditActionLabel("agt.taxpayer_key_revoked"), "Chave AGT retirada");
  });

  test("uma acção sem nome devolve null (a página mostra o código)", () => {
    assert.equal(auditActionLabel("team.role_changed"), null);
    assert.equal(auditActionLabel(""), null);
  });

  test("as acções AGT que a empresa também regista estão na lista oficial e têm nome", () => {
    const agt = AUDIT_ACTIONS.filter((a) => a.startsWith("agt."));
    assert.deepEqual([...agt].sort(), ["agt.submission_released", "agt.taxpayer_key_replaced", "agt.taxpayer_key_revoked", "agt.taxpayer_key_stored"]);
    for (const action of agt) assert.ok(AUDIT_ACTION_LABELS[action], action);
  });

  test("todas as acções AGT escritas no backoffice estão na lista oficial", () => {
    const source = ["agt-keys-store.ts", "agt-release-store.ts"].map((f) => readFileSync(`src/modules/platform-admin/${f}`, "utf8")).join("\n");
    const written = new Set(source.match(/"agt\.[a-z_]+"/g)?.map((s) => s.slice(1, -1)) ?? []);
    assert.ok(written.size > 0);
    for (const action of written) assert.ok((AUDIT_ACTIONS as readonly string[]).includes(action), action);
  });

  test("os nomes não levam travessões", () => {
    for (const label of Object.values(AUDIT_ACTION_LABELS)) assert.doesNotMatch(label, /[—–]/);
  });
});
