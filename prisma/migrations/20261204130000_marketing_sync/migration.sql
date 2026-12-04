-- Brevo, etapa B1 (docs/brevo.md): fila de sincronização e registo de comunicações. Só acrescenta tabelas;
-- não altera nem apaga nada do que existe. Com BREVO_ENABLED=false nada sai desta fila.
-- CreateTable
CREATE TABLE "marketing_sync_outbox" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "action" TEXT,
    "contact_email" TEXT,
    "payload_hash" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "marketing_sync_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_log" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" TEXT,
    "purpose" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT,
    "outcome" TEXT NOT NULL,
    "sync_id" UUID,

    CONSTRAINT "communication_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketing_sync_outbox_idempotency_key_key" ON "marketing_sync_outbox"("idempotency_key");

-- CreateIndex
CREATE INDEX "marketing_sync_outbox_status_next_attempt_at_idx" ON "marketing_sync_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "marketing_sync_outbox_user_id_processed_at_idx" ON "marketing_sync_outbox"("user_id", "processed_at");

-- CreateIndex
CREATE INDEX "communication_log_tool_occurred_at_idx" ON "communication_log"("tool", "occurred_at");

-- CreateIndex
CREATE INDEX "communication_log_user_id_occurred_at_idx" ON "communication_log"("user_id", "occurred_at");


-- Valores fechados, como na email_outbox.
ALTER TABLE "marketing_sync_outbox" ADD CONSTRAINT "marketing_sync_outbox_status_check" CHECK ("status" IN ('pending', 'sending', 'sent', 'failed'));
ALTER TABLE "marketing_sync_outbox" ADD CONSTRAINT "marketing_sync_outbox_kind_check" CHECK ("kind" IN ('consent_given', 'consent_withdrawn', 'trial_started', 'plan_purchased', 'subscription_expired', 'account_deleted'));
ALTER TABLE "marketing_sync_outbox" ADD CONSTRAINT "marketing_sync_outbox_action_check" CHECK ("action" IS NULL OR "action" IN ('upsert', 'remove', 'none'));
ALTER TABLE "communication_log" ADD CONSTRAINT "communication_log_outcome_check" CHECK ("outcome" IN ('sent', 'failed'));

-- O registo de comunicações é só de acrescentar: nem a app nem o backoffice o alteram ou apagam.
CREATE FUNCTION communication_log_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'communication_log é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER communication_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "communication_log"
  FOR EACH ROW EXECUTE FUNCTION communication_log_reject_change();

CREATE TRIGGER communication_log_no_truncate
  BEFORE TRUNCATE ON "communication_log"
  FOR EACH STATEMENT EXECUTE FUNCTION communication_log_reject_change();
