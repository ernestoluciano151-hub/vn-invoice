-- Avarias do fornecedor de pagamentos (docs/infra/plano-alerta-pagamentos.md, aprovado a 30/12/2026).
-- Só aditiva: uma tabela nova e vazia; nada muda nas existentes. Não guarda chaves, clientes nem valores.
-- Para reverter: DROP TABLE "payment_provider_incidents";

CREATE TABLE "payment_provider_incidents" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "step" TEXT,
    "status_code" INTEGER,
    "failures" INTEGER NOT NULL DEFAULT 1,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "last_failure_at" TIMESTAMPTZ(3) NOT NULL,
    "last_alert_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "closed_by" TEXT,

    CONSTRAINT "payment_provider_incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_provider_incidents_kind_check" CHECK ("kind" IN ('access', 'reference')),
    CONSTRAINT "payment_provider_incidents_status_check" CHECK ("status_code" IS NULL OR "status_code" BETWEEN 100 AND 599),
    CONSTRAINT "payment_provider_incidents_closed_check" CHECK (("closed_at" IS NULL) = ("closed_by" IS NULL)),
    CONSTRAINT "payment_provider_incidents_closed_by_check" CHECK ("closed_by" IS NULL OR "closed_by" IN ('probe', 'reference', 'quiet'))
);

-- Uma avaria aberta por fornecedor e tipo: duas falhas ao mesmo tempo dão uma só (índice parcial, que o
-- schema do Prisma não descreve).
CREATE UNIQUE INDEX "payment_provider_incidents_open_key" ON "payment_provider_incidents"("provider", "kind") WHERE "closed_at" IS NULL;
CREATE INDEX "payment_provider_incidents_started_at_idx" ON "payment_provider_incidents"("started_at");
