-- Pedidos de eliminação da conta da empresa (decisão do responsável, documento «Decisões fiscais, comerciais
-- e operacionais», §3, recebido a 04/11/2026). Só se regista o pedido, com motivo opcional; o procedimento
-- interno (backoffice, Fase 6) trata dele. Nenhum documento fiscal se apaga por causa de um pedido.

-- CreateTable
CREATE TABLE "account_deletion_requests" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by" TEXT,

    CONSTRAINT "account_deletion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_deletion_requests_tenant_id_created_at_idx" ON "account_deletion_requests"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "account_deletion_requests" ADD CONSTRAINT "account_deletion_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regras guardadas pela base.
ALTER TABLE "account_deletion_requests"
  ADD CONSTRAINT "account_deletion_requests_status_check" CHECK ("status" IN ('pending', 'cancelled')),
  ADD CONSTRAINT "account_deletion_requests_reason_check" CHECK ("reason" IS NULL OR char_length("reason") BETWEEN 1 AND 1000),
  ADD CONSTRAINT "account_deletion_requests_closed_check" CHECK (("status" = 'pending') = ("closed_at" IS NULL AND "closed_by" IS NULL));

-- Um pedido em aberto de cada vez, por empresa.
CREATE UNIQUE INDEX "account_deletion_requests_one_pending" ON "account_deletion_requests" ("tenant_id") WHERE "status" = 'pending';

-- O pedido não muda depois de feito: só passa, uma vez, de em aberto a cancelado (com data e autor). A linha
-- sai apenas com a empresa (cascata), que a aplicação nunca apaga.
CREATE FUNCTION account_deletion_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'pending' AND NEW."status" = 'cancelled'
     AND (to_jsonb(NEW) - 'status' - 'closed_at' - 'closed_by') = (to_jsonb(OLD) - 'status' - 'closed_at' - 'closed_by') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Um pedido de eliminação não muda depois de feito; só pode ser cancelado enquanto está em aberto.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER account_deletion_requests_guard
  BEFORE UPDATE ON "account_deletion_requests"
  FOR EACH ROW EXECUTE FUNCTION account_deletion_requests_guard();
