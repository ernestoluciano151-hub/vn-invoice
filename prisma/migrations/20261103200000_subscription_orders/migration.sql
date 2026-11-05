-- CreateTable
CREATE TABLE "promo_codes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "max_uses" INTEGER NOT NULL,
    "max_uses_per_tenant" INTEGER NOT NULL DEFAULT 1,
    "first_purchase_only" BOOLEAN NOT NULL DEFAULT false,
    "plan_codes" TEXT[],
    "durations" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMPTZ(3),
    "deactivated_by" TEXT,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_orders" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "plan_version_id" UUID NOT NULL,
    "duration" TEXT NOT NULL,
    "base_amount" DECIMAL(18,2) NOT NULL,
    "days_discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remaining_days" INTEGER,
    "total_days" INTEGER,
    "current_contract_id" UUID,
    "promo_code_id" UUID,
    "promo_percent" INTEGER,
    "promo_discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "amount_due" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "subscription_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

-- CreateIndex
CREATE INDEX "subscription_orders_tenant_id_created_at_idx" ON "subscription_orders"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "subscription_orders_status_expires_at_idx" ON "subscription_orders"("status", "expires_at");

-- CreateIndex
CREATE INDEX "subscription_orders_promo_code_id_idx" ON "subscription_orders"("promo_code_id");

-- AddForeignKey
ALTER TABLE "subscription_orders" ADD CONSTRAINT "subscription_orders_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_orders" ADD CONSTRAINT "subscription_orders_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_orders" ADD CONSTRAINT "subscription_orders_current_contract_id_fkey" FOREIGN KEY ("current_contract_id") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_orders" ADD CONSTRAINT "subscription_orders_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Regras guardadas pela base (doc. 04 §6, decididas pelo responsável a 03/11/2026)
-- ---------------------------------------------------------------------------------------------

-- Códigos promocionais: só 10, 15, 25 ou 30%, nunca para o ENTERPRISE.
ALTER TABLE "promo_codes"
  ADD CONSTRAINT "promo_codes_percent_check" CHECK ("percent" IN (10, 15, 25, 30)),
  ADD CONSTRAINT "promo_codes_code_check" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9-]{3,31}$'),
  ADD CONSTRAINT "promo_codes_window_check" CHECK ("valid_until" > "valid_from"),
  ADD CONSTRAINT "promo_codes_uses_check" CHECK ("max_uses" >= 1 AND "max_uses_per_tenant" >= 1 AND "max_uses_per_tenant" <= "max_uses"),
  ADD CONSTRAINT "promo_codes_plans_check" CHECK (
    "plan_codes" IS NOT NULL AND cardinality("plan_codes") >= 1 AND "plan_codes" <@ ARRAY['START', 'ESSENCIAL', 'PRO', 'MAX']::TEXT[]
  ),
  ADD CONSTRAINT "promo_codes_durations_check" CHECK (
    "durations" IS NOT NULL AND cardinality("durations") >= 1 AND "durations" <@ ARRAY['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL']::TEXT[]
  ),
  ADD CONSTRAINT "promo_codes_active_check" CHECK (
    ("active" AND "deactivated_at" IS NULL AND "deactivated_by" IS NULL)
    OR (NOT "active" AND "deactivated_at" IS NOT NULL AND "deactivated_by" IS NOT NULL)
  );

-- Um código não se apaga nem muda: só se desactiva, uma vez.
CREATE FUNCTION promo_codes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."active" AND NOT NEW."active"
     AND (to_jsonb(NEW) - 'active' - 'deactivated_at' - 'deactivated_by') = (to_jsonb(OLD) - 'active' - 'deactivated_at' - 'deactivated_by') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Um código promocional não se apaga nem muda; só se desactiva.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER promo_codes_guard
  BEFORE UPDATE OR DELETE ON "promo_codes"
  FOR EACH ROW EXECUTE FUNCTION promo_codes_guard();

CREATE TRIGGER promo_codes_no_truncate
  BEFORE TRUNCATE ON "promo_codes"
  FOR EACH STATEMENT EXECUTE FUNCTION promo_codes_guard();

-- Pedidos: valores coerentes e congelados; nada se acumula com o desconto dos dias que faltam.
ALTER TABLE "subscription_orders"
  ADD CONSTRAINT "subscription_orders_kind_check" CHECK ("kind" IN ('purchase', 'renewal', 'upgrade')),
  ADD CONSTRAINT "subscription_orders_status_check" CHECK ("status" IN ('pending', 'cancelled', 'expired', 'paid')),
  ADD CONSTRAINT "subscription_orders_duration_check" CHECK ("duration" IN ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL')),
  ADD CONSTRAINT "subscription_orders_amounts_check" CHECK (
    "base_amount" > 0 AND "days_discount" >= 0 AND "promo_discount" >= 0 AND "amount_due" > 0
    AND "amount_due" = "base_amount" - "days_discount" - "promo_discount"
  ),
  ADD CONSTRAINT "subscription_orders_upgrade_check" CHECK (
    CASE WHEN "kind" = 'upgrade'
      THEN "promo_code_id" IS NULL AND "current_contract_id" IS NOT NULL
           AND "total_days" > 0 AND "remaining_days" >= 0 AND "remaining_days" <= "total_days"
      ELSE "days_discount" = 0 AND "remaining_days" IS NULL AND "total_days" IS NULL
    END
  ),
  ADD CONSTRAINT "subscription_orders_renewal_check" CHECK ("kind" <> 'renewal' OR "current_contract_id" IS NOT NULL),
  ADD CONSTRAINT "subscription_orders_promo_check" CHECK (
    ("promo_code_id" IS NULL AND "promo_percent" IS NULL AND "promo_discount" = 0)
    OR ("promo_code_id" IS NOT NULL AND "promo_percent" IN (10, 15, 25, 30))
  ),
  ADD CONSTRAINT "subscription_orders_closed_check" CHECK (("status" = 'pending') = ("closed_at" IS NULL));

-- Um pedido por pagar de cada vez, por empresa.
CREATE UNIQUE INDEX "subscription_orders_one_pending" ON "subscription_orders" ("tenant_id") WHERE "status" = 'pending';

-- Só o estado muda, e só uma vez: pending → cancelled, expired ou paid. A linha sai apenas com a empresa
-- (cascata), que a aplicação nunca apaga.
CREATE FUNCTION subscription_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'pending' AND NEW."status" IN ('cancelled', 'expired', 'paid')
     AND (to_jsonb(NEW) - 'status' - 'closed_at') = (to_jsonb(OLD) - 'status' - 'closed_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Um pedido de plano não muda depois de feito; só passa de por pagar a cancelado, expirado ou pago.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER subscription_orders_guard
  BEFORE UPDATE ON "subscription_orders"
  FOR EACH ROW EXECUTE FUNCTION subscription_orders_guard();
