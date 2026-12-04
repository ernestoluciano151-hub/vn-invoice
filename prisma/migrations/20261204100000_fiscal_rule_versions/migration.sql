-- Versões das regras fiscais (doc. 06 §4, Fase 9, decisão D-31 com nota de 04/12/2026). Só acrescenta uma
-- tabela: não altera nem apaga dados existentes. Regras globais da plataforma, sem empresa
-- (docs/fiscal-engine/data-model.md). Gravar uma versão não activa nenhuma regra.

-- CreateTable
CREATE TABLE "fiscal_rule_versions" (
    "id" UUID NOT NULL,
    "rule_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "author" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "fiscal_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_rule_versions_rule_id_version_key" ON "fiscal_rule_versions"("rule_id", "version");

-- O retrato é a regra dessa versão: o id, a versão e um estado conhecido têm de coincidir com as colunas.
ALTER TABLE "fiscal_rule_versions"
  ADD CONSTRAINT "fiscal_rule_versions_version_check" CHECK ("version" >= 1),
  ADD CONSTRAINT "fiscal_rule_versions_author_check" CHECK (length(btrim("author")) > 0),
  ADD CONSTRAINT "fiscal_rule_versions_reason_check" CHECK (length(btrim("reason")) > 0),
  ADD CONSTRAINT "fiscal_rule_versions_snapshot_check" CHECK (
    jsonb_typeof("snapshot") = 'object'
    AND "snapshot"->>'id' = "rule_id"
    AND "snapshot"->'version' = to_jsonb("version")
    AND "snapshot"->>'status' IN ('draft', 'in_review', 'confirmed', 'active', 'suspended', 'expired', 'superseded', 'rejected')
  );

-- Só de acrescentar, como a auditoria: alterar uma regra é gravar uma versão nova.
CREATE FUNCTION fiscal_rule_versions_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'fiscal_rule_versions é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER fiscal_rule_versions_no_update_delete
  BEFORE UPDATE OR DELETE ON "fiscal_rule_versions"
  FOR EACH ROW EXECUTE FUNCTION fiscal_rule_versions_reject_change();

CREATE TRIGGER fiscal_rule_versions_no_truncate
  BEFORE TRUNCATE ON "fiscal_rule_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION fiscal_rule_versions_reject_change();
