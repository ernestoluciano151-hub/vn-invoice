-- Fase 5 · Pagamentos da subscrição pela EasyPay (D-06, doc. 05 §9). Só acrescenta tabelas.

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'easypay',
    "channel" TEXT NOT NULL,
    "merchant_transaction_id" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AOA',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "discrepancy_reason" TEXT,
    "provider_charge_id" TEXT,
    "reference_number" TEXT,
    "reference_entity" TEXT,
    "reference_due_at" TEXT,
    "fee_amount" DECIMAL(18,2),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checked_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "provider" TEXT NOT NULL DEFAULT 'easypay',
    "kind" TEXT NOT NULL DEFAULT 'webhook',
    "merchant_transaction_id" TEXT NOT NULL,
    "provider_charge_id" TEXT NOT NULL,
    "status" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "summary" JSONB NOT NULL,
    "tenant_id" TEXT,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_merchant_transaction_id_key" ON "payment_attempts"("merchant_transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_provider_charge_id_key" ON "payment_attempts"("provider_charge_id");

-- CreateIndex
CREATE INDEX "payment_attempts_tenant_id_created_at_idx" ON "payment_attempts"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_attempts_status_checked_at_idx" ON "payment_attempts"("status", "checked_at");

-- CreateIndex
CREATE INDEX "payment_events_merchant_transaction_id_received_at_idx" ON "payment_events"("merchant_transaction_id", "received_at");

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "subscription_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Regras guardadas pela base
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "payment_attempts_provider_check" CHECK ("provider" = 'easypay'),
  ADD CONSTRAINT "payment_attempts_channel_check" CHECK ("channel" IN ('reference', 'widget')),
  -- Regra da AppyPay: até 15 letras e números.
  ADD CONSTRAINT "payment_attempts_mtid_check" CHECK ("merchant_transaction_id" ~ '^[A-Za-z0-9]{1,15}$'),
  ADD CONSTRAINT "payment_attempts_amount_check" CHECK ("amount" > 0),
  ADD CONSTRAINT "payment_attempts_currency_check" CHECK ("currency" = 'AOA'),
  ADD CONSTRAINT "payment_attempts_status_check" CHECK ("status" IN ('pending', 'paid', 'failed', 'expired', 'discrepancy')),
  ADD CONSTRAINT "payment_attempts_discrepancy_check" CHECK (("status" = 'discrepancy') = ("discrepancy_reason" IS NOT NULL)),
  ADD CONSTRAINT "payment_attempts_closed_check" CHECK (("status" = 'pending') = ("closed_at" IS NULL)),
  ADD CONSTRAINT "payment_attempts_fee_check" CHECK ("fee_amount" IS NULL OR "fee_amount" >= 0);

-- Uma tentativa por pagar de cada vez, por pedido.
CREATE UNIQUE INDEX "payment_attempts_one_pending" ON "payment_attempts" ("order_id") WHERE "status" = 'pending';

-- O que identifica a tentativa nunca muda; os dados da EasyPay entram uma vez; o estado só anda para a frente.
-- Nenhuma linha se apaga. Marcar como pago só acontece no servidor, depois da reconsulta na API (D-06).
CREATE FUNCTION payment_attempts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Uma tentativa de pagamento não se apaga.' USING ERRCODE = '42501';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."tenant_id" <> OLD."tenant_id" OR NEW."order_id" <> OLD."order_id"
     OR NEW."provider" <> OLD."provider" OR NEW."channel" <> OLD."channel"
     OR NEW."merchant_transaction_id" <> OLD."merchant_transaction_id"
     OR NEW."amount" <> OLD."amount" OR NEW."currency" <> OLD."currency"
     OR NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'Os dados de uma tentativa de pagamento não mudam.' USING ERRCODE = '42501';
  END IF;
  IF (OLD."provider_charge_id" IS NOT NULL AND NEW."provider_charge_id" IS DISTINCT FROM OLD."provider_charge_id")
     OR (OLD."reference_number" IS NOT NULL AND NEW."reference_number" IS DISTINCT FROM OLD."reference_number")
     OR (OLD."reference_entity" IS NOT NULL AND NEW."reference_entity" IS DISTINCT FROM OLD."reference_entity")
     OR (OLD."reference_due_at" IS NOT NULL AND NEW."reference_due_at" IS DISTINCT FROM OLD."reference_due_at")
     OR (OLD."fee_amount" IS NOT NULL AND NEW."fee_amount" IS DISTINCT FROM OLD."fee_amount") THEN
    RAISE EXCEPTION 'Os dados devolvidos pela EasyPay entram uma vez e não mudam.' USING ERRCODE = '42501';
  END IF;
  IF NEW."status" = OLD."status" THEN
    IF NEW."closed_at" IS DISTINCT FROM OLD."closed_at" OR NEW."discrepancy_reason" IS DISTINCT FROM OLD."discrepancy_reason" THEN
      RAISE EXCEPTION 'O fecho de uma tentativa de pagamento não muda.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (OLD."status" = 'pending' AND NEW."status" IN ('paid', 'failed', 'expired', 'discrepancy'))
     OR (OLD."status" IN ('failed', 'expired') AND NEW."status" = 'discrepancy') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Uma tentativa de pagamento não volta atrás (% para %).', OLD."status", NEW."status" USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER payment_attempts_guard
  BEFORE UPDATE OR DELETE ON "payment_attempts"
  FOR EACH ROW EXECUTE FUNCTION payment_attempts_guard();

CREATE TRIGGER payment_attempts_no_truncate
  BEFORE TRUNCATE ON "payment_attempts"
  FOR EACH STATEMENT EXECUTE FUNCTION payment_attempts_guard();

ALTER TABLE "payment_events"
  ADD CONSTRAINT "payment_events_provider_check" CHECK ("provider" = 'easypay'),
  ADD CONSTRAINT "payment_events_kind_check" CHECK ("kind" IN ('webhook')),
  ADD CONSTRAINT "payment_events_summary_check" CHECK (jsonb_typeof("summary") = 'object');

-- Eventos: só de acrescentar.
CREATE FUNCTION payment_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Os eventos de pagamento não se alteram nem se apagam.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER payment_events_append_only
  BEFORE UPDATE OR DELETE ON "payment_events"
  FOR EACH ROW EXECUTE FUNCTION payment_events_append_only();

CREATE TRIGGER payment_events_no_truncate
  BEFORE TRUNCATE ON "payment_events"
  FOR EACH STATEMENT EXECUTE FUNCTION payment_events_append_only();
