-- CreateTable
CREATE TABLE "plans" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "public" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "plan_versions" (
    "id" UUID NOT NULL,
    "plan_code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "tenant_id" TEXT,
    "limits" JSONB,
    "features" JSONB NOT NULL DEFAULT '[]',
    "decided_at" TEXT,
    "published_at" TIMESTAMPTZ(3),
    "published_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "plan_version_id" UUID NOT NULL,
    "duration" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AOA',

    CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("plan_version_id","duration")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "tenant_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "trial_started_at" TIMESTAMPTZ(3) NOT NULL,
    "trial_ends_at" TIMESTAMPTZ(3) NOT NULL,
    "current_contract_id" UUID,
    "period_ends_at" TIMESTAMPTZ(3),
    "status_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "subscription_contracts" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "plan_version_id" UUID NOT NULL,
    "duration" TEXT NOT NULL,
    "base_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "promo_code" TEXT,
    "paid_amount" DECIMAL(18,2) NOT NULL,
    "limits_snapshot" JSONB NOT NULL,
    "features_snapshot" JSONB NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "payment_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "tenant_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "documents_issued" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("tenant_id","month")
);

-- CreateTable
CREATE TABLE "trial_claims" (
    "tax_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "claimed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trial_claims_pkey" PRIMARY KEY ("tax_id")
);

-- CreateTable
CREATE TABLE "subscription_notices" (
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_notices_pkey" PRIMARY KEY ("tenant_id","kind")
);

-- CreateIndex
CREATE UNIQUE INDEX "plan_versions_plan_code_version_key" ON "plan_versions"("plan_code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_current_contract_id_key" ON "subscriptions"("current_contract_id");

-- CreateIndex
CREATE INDEX "subscriptions_status_trial_ends_at_idx" ON "subscriptions"("status", "trial_ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_contracts_payment_id_key" ON "subscription_contracts"("payment_id");

-- CreateIndex
CREATE INDEX "subscription_contracts_tenant_id_ends_at_idx" ON "subscription_contracts"("tenant_id", "ends_at");

-- CreateIndex
CREATE INDEX "trial_claims_tenant_id_idx" ON "trial_claims"("tenant_id");

-- AddForeignKey
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "plans"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_current_contract_id_fkey" FOREIGN KEY ("current_contract_id") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_contracts" ADD CONSTRAINT "subscription_contracts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_contracts" ADD CONSTRAINT "subscription_contracts_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Regras guardadas pela base de dados (doc. 04 §4 e §8).
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "plan_versions"
  ADD CONSTRAINT "plan_versions_status_check" CHECK ("status" IN ('draft', 'published', 'retired')),
  ADD CONSTRAINT "plan_versions_version_check" CHECK ("version" >= 1);

ALTER TABLE "plan_prices"
  ADD CONSTRAINT "plan_prices_duration_check" CHECK ("duration" IN ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL')),
  ADD CONSTRAINT "plan_prices_amount_check" CHECK ("amount" > 0),
  ADD CONSTRAINT "plan_prices_currency_check" CHECK ("currency" = 'AOA');

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_status_check" CHECK ("status" IN ('trialing', 'active', 'past_due', 'expired', 'suspended', 'cancelled')),
  ADD CONSTRAINT "subscriptions_trial_check" CHECK ("trial_ends_at" >= "trial_started_at");

ALTER TABLE "subscription_contracts"
  ADD CONSTRAINT "subscription_contracts_duration_check" CHECK ("duration" IN ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL')),
  ADD CONSTRAINT "subscription_contracts_amounts_check" CHECK (
    "base_amount" > 0 AND "discount_amount" >= 0 AND "paid_amount" > 0 AND "paid_amount" = "base_amount" - "discount_amount"
  ),
  ADD CONSTRAINT "subscription_contracts_period_check" CHECK ("ends_at" > "starts_at");

ALTER TABLE "usage_counters"
  ADD CONSTRAINT "usage_counters_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "usage_counters_documents_check" CHECK ("documents_issued" >= 0);

-- Uma versão publicada nunca muda: só pode passar a «retired». Um rascunho muda e pode apagar-se.
CREATE FUNCTION plan_versions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'draft' THEN
      RAISE EXCEPTION 'Uma versão de plano publicada não se apaga.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'draft' THEN
    RETURN NEW;
  END IF;
  IF OLD."status" = 'published' AND NEW."status" = 'retired'
     AND NEW."plan_code" = OLD."plan_code" AND NEW."version" = OLD."version"
     AND NEW."tenant_id" IS NOT DISTINCT FROM OLD."tenant_id"
     AND NEW."limits" IS NOT DISTINCT FROM OLD."limits" AND NEW."features" = OLD."features"
     AND NEW."published_at" IS NOT DISTINCT FROM OLD."published_at" AND NEW."published_by" IS NOT DISTINCT FROM OLD."published_by" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Uma versão de plano publicada não muda; crie uma versão nova.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER plan_versions_guard
  BEFORE UPDATE OR DELETE ON "plan_versions"
  FOR EACH ROW EXECUTE FUNCTION plan_versions_guard();

-- Os preços só mudam enquanto a versão é rascunho, e cada nível só tem as durações permitidas (D-02).
CREATE FUNCTION plan_prices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_status TEXT;
  v_plan TEXT;
  row_ RECORD;
BEGIN
  row_ := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  SELECT "status", "plan_code" INTO v_status, v_plan FROM "plan_versions" WHERE "id" = row_."plan_version_id";
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Os preços de uma versão publicada não mudam; crie uma versão nova.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'DELETE' AND NOT (
    (v_plan = 'START' AND NEW."duration" = 'MONTHLY') OR
    (v_plan IN ('ESSENCIAL', 'PRO', 'MAX') AND NEW."duration" IN ('QUARTERLY', 'SEMIANNUAL', 'ANNUAL'))
  ) THEN
    RAISE EXCEPTION 'Duração % não permitida no nível %.', NEW."duration", v_plan USING ERRCODE = '23514';
  END IF;
  RETURN row_;
END;
$$;

CREATE TRIGGER plan_prices_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "plan_prices"
  FOR EACH ROW EXECUTE FUNCTION plan_prices_guard();

-- Contratos: só se acrescentam.
CREATE FUNCTION subscription_contracts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Um contrato de subscrição não se altera nem se apaga.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER subscription_contracts_guard
  BEFORE UPDATE OR DELETE ON "subscription_contracts"
  FOR EACH ROW EXECUTE FUNCTION subscription_contracts_guard();

CREATE TRIGGER subscription_contracts_no_truncate
  BEFORE TRUNCATE ON "subscription_contracts"
  FOR EACH STATEMENT EXECUTE FUNCTION subscription_contracts_guard();

-- O trial não reinicia (D-08): o início nunca muda e o fim só pode chegar mais cedo. A linha só sai com a
-- empresa (cascata), que a aplicação nunca apaga (disableOrganizationDeletion).
CREATE FUNCTION subscriptions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."tenant_id" <> OLD."tenant_id" OR NEW."trial_started_at" <> OLD."trial_started_at" OR NEW."trial_ends_at" > OLD."trial_ends_at" THEN
    RAISE EXCEPTION 'O trial não reinicia nem se prolonga.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER subscriptions_guard
  BEFORE UPDATE ON "subscriptions"
  FOR EACH ROW EXECUTE FUNCTION subscriptions_guard();

-- ---------------------------------------------------------------------------------------------
-- Catálogo decidido pelo responsável a 01/11/2026 (D-01, D-01a, D-02), versão 1 em rascunho:
-- não se publica antes da resposta sobre o IVA (D-04).
-- ---------------------------------------------------------------------------------------------
INSERT INTO "plans" ("code", "name", "public") VALUES
  ('START', 'Start', true),
  ('ESSENCIAL', 'Essencial', true),
  ('PRO', 'Pro', true),
  ('MAX', 'Max', true),
  ('ENTERPRISE', 'Enterprise', false);

INSERT INTO "plan_versions" ("id", "plan_code", "version", "status", "limits", "decided_at") VALUES
  ('8d1c5b0e-0001-4000-8000-000000000001', 'START', 1, 'draft', '{"users": 1, "documentsPerMonth": 5}', '2026-11-01'),
  ('8d1c5b0e-0002-4000-8000-000000000001', 'ESSENCIAL', 1, 'draft', '{"users": 2, "documentsPerMonth": 50}', '2026-11-01'),
  ('8d1c5b0e-0003-4000-8000-000000000001', 'PRO', 1, 'draft', '{"users": 4, "documentsPerMonth": 200}', '2026-11-01'),
  ('8d1c5b0e-0004-4000-8000-000000000001', 'MAX', 1, 'draft', '{"users": 8, "documentsPerMonth": 500}', '2026-11-01'),
  ('8d1c5b0e-0005-4000-8000-000000000001', 'ENTERPRISE', 1, 'draft', NULL, '2026-11-01');

INSERT INTO "plan_prices" ("plan_version_id", "duration", "amount") VALUES
  ('8d1c5b0e-0001-4000-8000-000000000001', 'MONTHLY', 6500),
  ('8d1c5b0e-0002-4000-8000-000000000001', 'QUARTERLY', 20000),
  ('8d1c5b0e-0002-4000-8000-000000000001', 'SEMIANNUAL', 38000),
  ('8d1c5b0e-0002-4000-8000-000000000001', 'ANNUAL', 72000),
  ('8d1c5b0e-0003-4000-8000-000000000001', 'QUARTERLY', 24000),
  ('8d1c5b0e-0003-4000-8000-000000000001', 'SEMIANNUAL', 45600),
  ('8d1c5b0e-0003-4000-8000-000000000001', 'ANNUAL', 86400),
  ('8d1c5b0e-0004-4000-8000-000000000001', 'QUARTERLY', 30000),
  ('8d1c5b0e-0004-4000-8000-000000000001', 'SEMIANNUAL', 57000),
  ('8d1c5b0e-0004-4000-8000-000000000001', 'ANNUAL', 108000);

-- Empresas que já existiam: trial de 30 dias a contar de hoje (decisão do responsável, 03/11/2026),
-- e os NIF já gravados ficam com a empresa que os tem.
INSERT INTO "subscriptions" ("tenant_id", "status", "trial_started_at", "trial_ends_at")
  SELECT "id", 'trialing', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days' FROM "organization";

INSERT INTO "trial_claims" ("tax_id", "tenant_id")
  SELECT upper(trim("tax_id")), "tenant_id" FROM "company_profile" WHERE "tax_id" IS NOT NULL AND trim("tax_id") <> ''
  ON CONFLICT DO NOTHING;
