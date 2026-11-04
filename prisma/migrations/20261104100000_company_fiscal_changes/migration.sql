-- Histórico das alterações ao perfil fiscal da empresa (documento «Decisões fiscais, comerciais e
-- operacionais», §5, recebido a 04/11/2026): quem mudou, quando, o valor anterior e o novo. Só de
-- acrescentar, como a auditoria: sem chave para a empresa, para o histórico ficar mesmo que ela saia.

-- CreateTable
CREATE TABLE "company_fiscal_changes" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "changed_by" TEXT NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changes" JSONB NOT NULL,

    CONSTRAINT "company_fiscal_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_fiscal_changes_tenant_id_changed_at_idx" ON "company_fiscal_changes"("tenant_id", "changed_at");

ALTER TABLE "company_fiscal_changes"
  ADD CONSTRAINT "company_fiscal_changes_changes_check" CHECK (jsonb_typeof("changes") = 'array' AND jsonb_array_length("changes") > 0);

CREATE FUNCTION company_fiscal_changes_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'company_fiscal_changes é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER company_fiscal_changes_no_update_delete
  BEFORE UPDATE OR DELETE ON "company_fiscal_changes"
  FOR EACH ROW EXECUTE FUNCTION company_fiscal_changes_reject_change();

CREATE TRIGGER company_fiscal_changes_no_truncate
  BEFORE TRUNCATE ON "company_fiscal_changes"
  FOR EACH STATEMENT EXECUTE FUNCTION company_fiscal_changes_reject_change();
