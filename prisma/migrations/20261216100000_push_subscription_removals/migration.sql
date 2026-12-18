-- Notificações push (D-19, revisão de 16/12/2026): porque é que um dispositivo deixou de receber.
-- Só aditiva: uma tabela nova e vazia; nada muda nas existentes.
-- Guarda o resumo SHA-256 do endereço (nunca o endereço nem as chaves), o nome curto do dispositivo, o
-- motivo e o código do serviço de push. Sai com a conta (ON DELETE CASCADE).
-- Para reverter: DROP TABLE "push_subscription_removals";

CREATE TABLE "push_subscription_removals" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "endpoint_hash" TEXT NOT NULL,
    "device_label" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status_code" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscription_removals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "push_subscription_removals_reason_check" CHECK ("reason" IN ('expired', 'failures', 'user', 'limit', 'replaced', 'moved')),
    CONSTRAINT "push_subscription_removals_hash_check" CHECK ("endpoint_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "push_subscription_removals_status_check" CHECK ("status_code" IS NULL OR "status_code" BETWEEN 100 AND 599)
);

CREATE INDEX "push_subscription_removals_user_id_created_at_idx" ON "push_subscription_removals"("user_id", "created_at");
CREATE INDEX "push_subscription_removals_endpoint_hash_idx" ON "push_subscription_removals"("endpoint_hash");

ALTER TABLE "push_subscription_removals" ADD CONSTRAINT "push_subscription_removals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
