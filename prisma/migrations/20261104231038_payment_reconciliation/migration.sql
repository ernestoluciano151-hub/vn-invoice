-- Conciliação diária com a EasyPay (doc. 03 §3.2, doc. 05 §9 regra 5). Só compara: não muda pagamentos.

-- CreateTable
CREATE TABLE "payment_reconciliation_runs" (
    "id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'easypay',
    "status" TEXT NOT NULL DEFAULT 'running',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "checked" INTEGER NOT NULL DEFAULT 0,
    "differences" INTEGER NOT NULL DEFAULT 0,
    "not_checked" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "payment_reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reconciliation_items" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "attempt_id" UUID NOT NULL,
    "merchant_transaction_id" TEXT NOT NULL,
    "provider_charge_id" TEXT NOT NULL,
    "our_status" TEXT NOT NULL,
    "our_amount" DECIMAL(18,2) NOT NULL,
    "provider_state" TEXT,
    "provider_amount" DECIMAL(18,2),
    "fee_amount" DECIMAL(18,2),
    "result" TEXT NOT NULL,
    "kind" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reconciliation_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_reconciliation_runs_day_key" ON "payment_reconciliation_runs"("day");

-- CreateIndex
CREATE INDEX "payment_reconciliation_items_tenant_id_idx" ON "payment_reconciliation_items"("tenant_id");

-- CreateIndex
CREATE INDEX "payment_reconciliation_items_run_id_result_idx" ON "payment_reconciliation_items"("run_id", "result");

-- CreateIndex
CREATE UNIQUE INDEX "payment_reconciliation_items_run_id_attempt_id_key" ON "payment_reconciliation_items"("run_id", "attempt_id");

-- AddForeignKey
ALTER TABLE "payment_reconciliation_items" ADD CONSTRAINT "payment_reconciliation_items_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payment_reconciliation_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reconciliation_items" ADD CONSTRAINT "payment_reconciliation_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reconciliation_items" ADD CONSTRAINT "payment_reconciliation_items_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Valores fechados.
ALTER TABLE "payment_reconciliation_runs"
  ADD CONSTRAINT "payment_reconciliation_runs_status_check" CHECK ("status" IN ('running', 'done', 'failed')),
  ADD CONSTRAINT "payment_reconciliation_runs_day_check" CHECK ("day" ~ '^\d{4}-\d{2}-\d{2}$');
ALTER TABLE "payment_reconciliation_items"
  ADD CONSTRAINT "payment_reconciliation_items_result_check" CHECK ("result" IN ('match', 'difference', 'not_checked'));

-- Voltas: não se apagam; uma volta fechada não volta a abrir nem muda.
CREATE FUNCTION payment_reconciliation_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD."status" <> 'running' OR NEW."id" <> OLD."id" OR NEW."day" <> OLD."day" THEN
    RAISE EXCEPTION 'As voltas da conciliação não se apagam nem mudam depois de fechadas.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_reconciliation_runs_guard
  BEFORE UPDATE OR DELETE ON "payment_reconciliation_runs"
  FOR EACH ROW EXECUTE FUNCTION payment_reconciliation_runs_guard();

CREATE TRIGGER payment_reconciliation_runs_no_truncate
  BEFORE TRUNCATE ON "payment_reconciliation_runs"
  FOR EACH STATEMENT EXECUTE FUNCTION payment_reconciliation_runs_guard();

-- Linhas: só de acrescentar.
CREATE FUNCTION payment_reconciliation_items_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'As linhas da conciliação não se alteram nem se apagam.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER payment_reconciliation_items_append_only
  BEFORE UPDATE OR DELETE ON "payment_reconciliation_items"
  FOR EACH ROW EXECUTE FUNCTION payment_reconciliation_items_append_only();

CREATE TRIGGER payment_reconciliation_items_no_truncate
  BEFORE TRUNCATE ON "payment_reconciliation_items"
  FOR EACH STATEMENT EXECUTE FUNCTION payment_reconciliation_items_append_only();
