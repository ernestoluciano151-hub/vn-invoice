-- Backoffice, Fase 6.2 (D-33). Revista à mão: sem as mudanças às chaves estrangeiras de document_pdf e
-- email_outbox que o Prisma volta a propor (criadas em SQL na migração 20261103150000).
-- CreateTable
CREATE TABLE "company_suspensions" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "previous_status" TEXT NOT NULL,
    "previous_period_ends_at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "suspended_by" TEXT NOT NULL,
    "suspended_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMPTZ(3),
    "lifted_by" TEXT,
    "lift_reason" TEXT,
    "restored_status" TEXT,

    CONSTRAINT "company_suspensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_notes" (
    "id" UUID NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_suspensions_tenant_id_suspended_at_idx" ON "company_suspensions"("tenant_id", "suspended_at");

-- CreateIndex
CREATE INDEX "platform_notes_target_type_target_id_created_at_idx" ON "platform_notes"("target_type", "target_id", "created_at");

-- CreateIndex
CREATE INDEX "platform_notes_tenant_id_created_at_idx" ON "platform_notes"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "company_suspensions" ADD CONSTRAINT "company_suspensions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Uma suspensão aberta de cada vez por empresa.
CREATE UNIQUE INDEX "company_suspensions_one_open" ON "company_suspensions" ("tenant_id") WHERE "lifted_at" IS NULL;
ALTER TABLE "company_suspensions"
  ADD CONSTRAINT "company_suspensions_previous_status_check" CHECK ("previous_status" IN ('trialing', 'active', 'past_due', 'expired', 'cancelled')),
  ADD CONSTRAINT "company_suspensions_restored_status_check" CHECK ("restored_status" IS NULL OR "restored_status" IN ('trialing', 'active', 'past_due', 'expired', 'cancelled')),
  ADD CONSTRAINT "company_suspensions_reason_check" CHECK (char_length("reason") BETWEEN 5 AND 500),
  ADD CONSTRAINT "company_suspensions_lift_check" CHECK (
    ("lifted_at" IS NULL AND "lifted_by" IS NULL AND "lift_reason" IS NULL AND "restored_status" IS NULL)
    OR ("lifted_at" IS NOT NULL AND "lifted_by" IS NOT NULL AND char_length("lift_reason") BETWEEN 5 AND 500 AND "restored_status" IS NOT NULL)
  );

-- A suspensão não se apaga e, depois de fechada, não muda; aberta, só se fecha (os dados da suspensão ficam).
CREATE FUNCTION company_suspensions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Uma suspensão não se apaga.' USING ERRCODE = '42501';
  END IF;
  IF OLD."lifted_at" IS NOT NULL
     OR NEW."tenant_id" <> OLD."tenant_id" OR NEW."previous_status" <> OLD."previous_status"
     OR NEW."previous_period_ends_at" IS DISTINCT FROM OLD."previous_period_ends_at"
     OR NEW."reason" <> OLD."reason" OR NEW."suspended_by" <> OLD."suspended_by" OR NEW."suspended_at" <> OLD."suspended_at" THEN
    RAISE EXCEPTION 'Uma suspensão só se fecha; o resto não muda.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER company_suspensions_guard BEFORE UPDATE OR DELETE ON "company_suspensions"
  FOR EACH ROW EXECUTE FUNCTION company_suspensions_guard();
CREATE TRIGGER company_suspensions_no_truncate BEFORE TRUNCATE ON "company_suspensions"
  FOR EACH STATEMENT EXECUTE FUNCTION company_suspensions_guard();

-- Notas internas só de acrescentar.
ALTER TABLE "platform_notes"
  ADD CONSTRAINT "platform_notes_target_check" CHECK ("target_type" IN ('company', 'deletion_request')),
  ADD CONSTRAINT "platform_notes_body_check" CHECK (char_length("body") BETWEEN 1 AND 2000);
CREATE FUNCTION platform_notes_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'platform_notes é só de acrescentar: % não é permitido', TG_OP USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER platform_notes_no_update_delete BEFORE UPDATE OR DELETE ON "platform_notes"
  FOR EACH ROW EXECUTE FUNCTION platform_notes_reject_change();
CREATE TRIGGER platform_notes_no_truncate BEFORE TRUNCATE ON "platform_notes"
  FOR EACH STATEMENT EXECUTE FUNCTION platform_notes_reject_change();
