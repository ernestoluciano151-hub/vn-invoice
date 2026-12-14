-- Reconciliação diária com `listarFacturas` (F8 parte 2, docs/agt/plano-homologacao.md; aprovada pelo responsável a
-- 14/12/2026 com as decisões «as diferenças só vão a revisão», «tabela nova» e «assinatura com requestedPage»).
-- Só ACRESCENTA uma tabela: não altera nem apaga dados existentes. Fonte: AGT-FE v2 «Listar Facturas Electrónicas».
-- Nada aqui fala com a AGT: cada linha é um dia de uma empresa, com as páginas tal como foram e vieram e as
-- diferenças encontradas (evidência da homologação). Nenhum estado de documento muda por esta tabela.
--
-- Reversão (se for preciso, antes de existir alguma lista real): apagar a tabela e as funções criadas aqui. Com
-- listas gravadas, não se reverte.

-- CreateTable
CREATE TABLE "agt_document_list_check" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "environment" TEXT NOT NULL,
    "tax_registration_number" TEXT NOT NULL,
    "document_date" DATE NOT NULL,
    "outcome" TEXT NOT NULL,
    "stop_reason" TEXT,
    "pages" JSONB NOT NULL,
    "agt_count" INTEGER,
    "differences" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agt_document_list_check_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE INDEX "agt_document_list_check_tenant_id_environment_document_date_idx" ON "agt_document_list_check"("tenant_id", "environment", "document_date");

-- AddForeignKey
ALTER TABLE "agt_document_list_check" ADD CONSTRAINT "agt_document_list_check_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Só os ambientes reais. Um dia completo tem o total da AGT; um incompleto diz porque parou. As diferenças são as de
-- src/modules/agt/submission/document-list.ts (LIST_DIFFERENCE_KINDS) e só existem num dia completo.
ALTER TABLE "agt_document_list_check"
  ADD CONSTRAINT "agt_document_list_check_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  ADD CONSTRAINT "agt_document_list_check_nif_check" CHECK (length(btrim("tax_registration_number")) > 0),
  ADD CONSTRAINT "agt_document_list_check_outcome_check" CHECK (
    ("outcome" = 'complete' AND "stop_reason" IS NULL AND "agt_count" IS NOT NULL AND "agt_count" >= 0)
    OR ("outcome" = 'incomplete' AND "stop_reason" IS NOT NULL AND length(btrim("stop_reason")) > 0)),
  ADD CONSTRAINT "agt_document_list_check_pages_check" CHECK (jsonb_typeof("pages") = 'array' AND jsonb_array_length("pages") > 0),
  ADD CONSTRAINT "agt_document_list_check_differences_check" CHECK (
    jsonb_typeof("differences") = 'array'
    AND ("outcome" = 'complete' OR jsonb_array_length("differences") = 0)
    AND NOT jsonb_path_exists("differences",
      '$[*] ? (!(@.kind == "only_at_agt" || @.kind == "date_mismatch" || @.kind == "validated_missing" || @.kind == "listed_not_registered"))'));

-- Só de acrescentar: guarda-se o que foi e o que veio, sem retoques.
CREATE FUNCTION agt_document_list_check_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_document_list_check é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_document_list_check_no_update_delete
  BEFORE UPDATE OR DELETE ON "agt_document_list_check"
  FOR EACH ROW EXECUTE FUNCTION agt_document_list_check_reject_change();

CREATE TRIGGER agt_document_list_check_no_truncate
  BEFORE TRUNCATE ON "agt_document_list_check" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
