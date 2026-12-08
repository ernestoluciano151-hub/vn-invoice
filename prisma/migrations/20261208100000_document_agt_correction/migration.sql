-- Correcção de um documento rejeitado pela AGT (F7, docs/agt/plano-homologacao.md passo 4; decisão D2 do
-- responsável a 08/12/2026). [DOC] E46: um documento rejeitado não volta a ser enviado com o mesmo número; corrige-se
-- com um documento NOVO, com outro número, `documentStatus` "C" e `rejectedDocumentNo` (AGT-DOC-03).
--
-- Só ACRESCENTA: uma coluna anulável, um índice único, uma chave estrangeira, uma verificação e uma versão nova do
-- document_guard, igual à da migração 20261204120000_document_agt_link mais as regras da correcção (marcadas com
-- «F7»). Os documentos existentes ficam com a coluna a NULL e nada mais muda neles.
--
-- Reversão (só antes de existirem correcções): repor o document_guard da migração 20261204120000 e apagar a
-- verificação, a chave estrangeira, o índice e a coluna acrescentados aqui.

-- AlterTable
ALTER TABLE "document" ADD COLUMN "agt_corrects_document_id" TEXT;

-- Um documento rejeitado tem no máximo uma correcção (rascunho ou emitida). Os NULL não contam para o índice.
-- CreateIndex
CREATE UNIQUE INDEX "document_tenant_id_agt_corrects_document_id_key" ON "document"("tenant_id", "agt_corrects_document_id");

-- A correcção aponta para um documento da MESMA empresa, que não se apaga enquanto a correcção existir.
-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_agt_corrects_document_id_fkey" FOREIGN KEY ("tenant_id", "agt_corrects_document_id") REFERENCES "document"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Não se corrige a si própria e só fica numerada com um número da AGT (nunca com a numeração local).
ALTER TABLE "document"
  ADD CONSTRAINT "document_agt_correction_check" CHECK (
    "agt_corrects_document_id" IS NULL
    OR ("agt_corrects_document_id" <> "id" AND ("status" = 'draft' OR "agt_series_id" IS NOT NULL)));

-- Imutabilidade (P-LEG-02, FIS-DOC-01), versão de 08/12/2026. Igual à de 04/12/2026, mais (F7):
-- (1) a coluna da correcção coincide com o registo (`draft.correction.documentId`), como as outras colunas;
-- (2) enquanto rascunho e na numeração, o documento corrigido tem de estar «rejected» e ser do mesmo tipo;
-- (3) na numeração, a série da correcção é do mesmo ambiente e do mesmo NIF que a do documento rejeitado;
-- (4) depois de numerado, a ligação não muda.
CREATE OR REPLACE FUNCTION document_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  s "agt_series"%ROWTYPE;
  target "document"%ROWTYPE;
  target_series "agt_series"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'document: o documento % está numerado e não se apaga', OLD.number USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.id IS DISTINCT FROM NEW.data->>'id'
     OR NEW.type IS DISTINCT FROM NEW.data->>'type'
     OR NEW.status IS DISTINCT FROM NEW.data->>'status'
     OR NEW.number IS DISTINCT FROM NEW.data->>'number'
     OR NEW.series IS DISTINCT FROM NEW.data->>'series'
     OR NEW.sequence IS DISTINCT FROM (NEW.data->>'sequence')::int
     -- F7 (1)
     OR NEW.agt_corrects_document_id IS DISTINCT FROM NEW.data->'draft'->'correction'->>'documentId' THEN
    RAISE EXCEPTION 'document: as colunas não coincidem com o registo %', NEW.id USING ERRCODE = 'check_violation';
  END IF;

  -- F7 (2): verifica-se em cada gravação do rascunho e na passagem a numerado.
  IF NEW.agt_corrects_document_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
    SELECT * INTO target FROM "document" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.agt_corrects_document_id;
    IF NOT FOUND OR target.agt_state IS DISTINCT FROM 'rejected' OR target.type IS DISTINCT FROM NEW.type THEN
      RAISE EXCEPTION 'document: o documento % só corrige um documento do mesmo tipo rejeitado pela AGT', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.agt_series_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.agt_series_id IS NULL) THEN
    SELECT * INTO s FROM "agt_series" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.agt_series_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'document: a série AGT do documento % não existe nesta empresa', NEW.id USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF s.document_type IS DISTINCT FROM agt_document_type_for(NEW.type)
       OR left(NEW.data->'draft'->>'issueDate', 4) IS DISTINCT FROM s.series_year::text
       OR NEW.agt_number < s.first_document_no OR NEW.agt_number > s.last_document_no
       OR NEW.agt_document_no IS DISTINCT FROM s.document_type || ' ' || s.series_code || '/' || NEW.agt_number::text
       OR s.agt_status IS NOT DISTINCT FROM 'F'
       OR NEW.agt_state IS DISTINCT FROM 'issued_pending_submission' THEN
      RAISE EXCEPTION 'document: o número AGT do documento % não confere com a série %', NEW.id, s.series_code
        USING ERRCODE = 'check_violation';
    END IF;
    -- F7 (3)
    IF NEW.agt_corrects_document_id IS NOT NULL THEN
      SELECT * INTO target_series FROM "agt_series" WHERE "tenant_id" = NEW.tenant_id AND "id" = target.agt_series_id;
      IF NOT FOUND
         OR target_series.environment IS DISTINCT FROM s.environment
         OR target_series.tax_registration_number IS DISTINCT FROM s.tax_registration_number THEN
        RAISE EXCEPTION 'document: a correcção % tem de sair no mesmo ambiente e NIF do documento rejeitado', NEW.id
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    IF NEW.status = 'draft'
       OR (OLD.status = 'cancelled' AND NEW.status <> 'cancelled')
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.series IS DISTINCT FROM OLD.series
       OR NEW.sequence IS DISTINCT FROM OLD.sequence
       OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
       OR NEW.data->'draft' IS DISTINCT FROM OLD.data->'draft'
       OR NEW.data->'totals' IS DISTINCT FROM OLD.data->'totals'
       OR NEW.data->'company' IS DISTINCT FROM OLD.data->'company'
       OR NEW.data->'payment' IS DISTINCT FROM OLD.data->'payment'
       OR NEW.data->'issuedAt' IS DISTINCT FROM OLD.data->'issuedAt'
       OR (OLD.data ? 'cancellation' AND NEW.data->'cancellation' IS DISTINCT FROM OLD.data->'cancellation')
       OR NEW.agt_series_id IS DISTINCT FROM OLD.agt_series_id
       OR NEW.agt_number IS DISTINCT FROM OLD.agt_number
       OR NEW.agt_document_no IS DISTINCT FROM OLD.agt_document_no
       -- F7 (4)
       OR NEW.agt_corrects_document_id IS DISTINCT FROM OLD.agt_corrects_document_id THEN
      RAISE EXCEPTION 'document: os dados fiscais do documento % não mudam depois de numerado', OLD.number
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.agt_state IS DISTINCT FROM OLD.agt_state
       AND NOT coalesce(agt_state_transition_allowed(OLD.agt_state, NEW.agt_state), false) THEN
      RAISE EXCEPTION 'document: o estado AGT do documento % não pode passar de % para %', OLD.number, OLD.agt_state, NEW.agt_state
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
