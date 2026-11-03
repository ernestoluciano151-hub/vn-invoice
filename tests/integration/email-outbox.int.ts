// Fila dos emails (doc. 05 §1) na base de testes, com um remetente falso e um relógio controlado.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { createEmailOutbox } from "../../src/modules/communications/email/outbox.ts";
import { EmailSendError, type EmailMessage, type EmailSender } from "../../src/modules/communications/email/sender.ts";

const url = process.env.TEST_DATABASE_URL;
const startedAt = new Date();

class FakeSender implements EmailSender {
  sent: EmailMessage[] = [];
  failures: Error[] = [];
  async send(message: EmailMessage) {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.sent.push(message);
    return { id: `fake-${this.sent.length}` };
  }
}

describe("fila dos emails", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let db: PrismaClient;
  let clock: Date;
  let sender: FakeSender;
  const now = () => clock;
  const message = (): EmailMessage => ({
    to: `delivered+fila-${randomUUID()}@resend.dev`,
    subject: "Confirme o seu email",
    html: "<p>Link: https://exemplo.ao/verificar?token=segredo</p>",
    text: "Link: https://exemplo.ao/verificar?token=segredo",
  });

  before(() => {
    db = createPrismaClient(url!);
  });
  beforeEach(async () => {
    // Relógio no futuro de cada execução, para não apanhar linhas de execuções anteriores.
    clock = new Date(Date.now() + 365 * 24 * 3600_000 * (1 + Math.random()));
    sender = new FakeSender();
    // Linhas de execuções anteriores não interferem: ficam fechadas. As de outros ficheiros a correr
    // ao mesmo tempo (criadas depois do arranque deste) não se tocam.
    await db.emailOutbox.updateMany({ where: { status: { in: ["pending", "sending"] }, createdAt: { lt: startedAt } }, data: { status: "failed" } });
  });
  after(async () => {
    await db?.$disconnect();
  });

  test("envia logo, com o id da linha como chave de idempotência, e apaga o corpo com o link", async () => {
    const outbox = createEmailOutbox(db, sender, now);
    const id = await outbox.enqueue("verification", message());
    const row = await db.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "sent");
    assert.equal(row.attempts, 1);
    assert.equal(sender.sent[0].idempotencyKey, id);
    assert.equal(row.html, null);
    assert.equal(row.text, null);
    assert.equal(row.subject, null);
  });

  test("uma falha passageira volta a ser tentada mais tarde e acaba por sair", async () => {
    const outbox = createEmailOutbox(db, sender, now);
    sender.failures.push(new EmailSendError("O Resend recusou o envio: rate_limit_exceeded."));
    const id = await outbox.enqueue("password_reset", message());
    let row = await db.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "pending");
    assert.ok(row.html, "o corpo fica até sair");
    assert.equal(row.nextAttemptAt.getTime(), clock.getTime() + 60_000);

    // Antes da hora, nada acontece.
    assert.deepEqual(await outbox.processDue(), { sent: 0, retried: 0, failed: 0, expired: 0 });
    clock = new Date(clock.getTime() + 61_000);
    assert.equal((await outbox.processDue()).sent, 1);
    row = await db.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "sent");
    assert.equal(row.attempts, 2);
    assert.equal(sender.sent.length, 1);
  });

  test("uma recusa definitiva não se repete e o corpo sai", async () => {
    const outbox = createEmailOutbox(db, sender, now);
    sender.failures.push(new EmailSendError("O Resend recusou o envio: validation_error.", true));
    const id = await outbox.enqueue("invitation", message());
    const row = await db.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "failed");
    assert.equal(row.html, null);
    assert.match(row.lastError ?? "", /validation_error/);
  });

  test("depois de o link expirar, desiste sem enviar", async () => {
    const outbox = createEmailOutbox(db, sender, now);
    sender.failures.push(new Error("rede em baixo"));
    const id = await outbox.enqueue("verification", message());
    clock = new Date(clock.getTime() + 2 * 3600_000);
    const result = await outbox.processDue();
    assert.equal(result.expired, 1);
    const row = await db.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "failed");
    assert.equal(row.text, null);
    assert.equal(sender.sent.length, 0);
  });

  test("dois processadores ao mesmo tempo nunca enviam o mesmo email duas vezes", async () => {
    const failing = new FakeSender();
    failing.failures.push(...Array.from({ length: 10 }, () => new Error("rede em baixo")));
    const first = createEmailOutbox(db, failing, now);
    const ids = await Promise.all(Array.from({ length: 10 }, () => first.enqueue("password_changed", message())));
    clock = new Date(clock.getTime() + 61_000);

    const a = new FakeSender();
    const b = new FakeSender();
    await Promise.all([createEmailOutbox(db, a, now).processDue(), createEmailOutbox(db, b, now).processDue()]);
    const keys = [...a.sent, ...b.sent].map((m) => m.idempotencyKey);
    assert.equal(keys.length, 10);
    assert.deepEqual(new Set(keys), new Set(ids));
  });
});
