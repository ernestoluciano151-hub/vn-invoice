// Pedido de eliminação da conta (decisões de 04/11/2026, §3): o motivo é opcional.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DELETION_COMMENT_MAX, DELETION_REASON_MAX, DELETION_REASONS, parseDeletionReason } from "../../src/modules/tenancy/domain/deletion-request.ts";
import { can } from "../../src/modules/authorization/domain/permissions.ts";

test("o pedido segue sem motivo; vazio ou só espaços fica nulo", () => {
  assert.deepEqual(parseDeletionReason(undefined), { ok: true, reason: null });
  assert.deepEqual(parseDeletionReason({}), { ok: true, reason: null });
  assert.deepEqual(parseDeletionReason({ choice: "", comment: "   " }), { ok: true, reason: null });
});

test("a escolha da lista e o comentário juntam-se no motivo guardado", () => {
  assert.deepEqual(parseDeletionReason({ choice: "price" }), { ok: true, reason: "O preço não me serve" });
  assert.deepEqual(parseDeletionReason({ comment: "  Fechámos a loja. " }), { ok: true, reason: "Fechámos a loja." });
  assert.deepEqual(parseDeletionReason({ choice: "other", comment: "Fechámos a loja." }), { ok: true, reason: "Outro motivo. Fechámos a loja." });
});

test("só motivos da lista, comentário até ao limite, e nunca passa do máximo da base", () => {
  assert.equal(parseDeletionReason({ choice: "inventado" }).ok, false);
  assert.equal(parseDeletionReason({ choice: "__proto__" }).ok, false);
  assert.equal(parseDeletionReason({ comment: 42 }).ok, false);
  assert.equal(parseDeletionReason({ comment: "a".repeat(DELETION_COMMENT_MAX + 1) }).ok, false);
  const longest = Math.max(...Object.values(DELETION_REASONS).map((l) => l.length));
  assert.ok(longest + 2 + DELETION_COMMENT_MAX <= DELETION_REASON_MAX);
});

test("só o proprietário pede a eliminação da conta", () => {
  assert.equal(can("owner", "subscription", "close_account"), true);
  for (const role of ["admin", "operator", "accountant"] as const) assert.equal(can(role, "subscription", "close_account"), false);
});
