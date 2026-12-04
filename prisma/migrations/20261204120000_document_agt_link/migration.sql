-- Ligação dos documentos às séries da AGT (Fase 9, preparado e desligado; decisão D-31 com nota de
-- 04/12/2026, autorizada pelo responsável: o site não está aberto ao público e a produção tem 0 documentos
-- emitidos). Só ACRESCENTA colunas anuláveis: os documentos existentes ficam com elas a NULL, a numeração
-- local (série «PP 2026», bloqueio por empresa e série, UNIQUE (tenant_id, series, sequence)) não muda.
--
-- Reversão (se for preciso, antes de existirem documentos com série AGT): repor a função document_guard da
-- migração 20261103090000_business_tables e apagar as colunas, os índices, as verificações e as funções
-- acrescentadas aqui.

-- AlterTable
ALTER TABLE "document" ADD COLUMN     "agt_document_no" TEXT,
ADD COLUMN     "agt_number" BIGINT,
ADD COLUMN     "agt_series_id" UUID,
ADD COLUMN     "agt_state" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "document_tenant_id_agt_series_id_agt_number_key" ON "document"("tenant_id", "agt_series_id", "agt_number");

-- CreateIndex
CREATE UNIQUE INDEX "document_tenant_id_agt_document_no_key" ON "document"("tenant_id", "agt_document_no");

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_agt_series_id_fkey" FOREIGN KEY ("tenant_id", "agt_series_id") REFERENCES "agt_series"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Estados internos face à AGT (src/modules/agt/submission/state-machine.ts, sem «draft»: um rascunho não
-- tem número). As quatro colunas andam juntas: ou todas nulas, ou todas preenchidas num documento
-- numerado que não é pró-forma (a pró-forma não consta da lista oficial de documentType, FIS-DOC-01).
ALTER TABLE "document"
  ADD CONSTRAINT "document_agt_state_check" CHECK ("agt_state" IS NULL OR "agt_state" IN (
    'issued_pending_submission', 'submitted', 'pending_validation', 'validated', 'rejected', 'correction_required', 'cancelled')),
  ADD CONSTRAINT "document_agt_link_check" CHECK (
    ("agt_series_id" IS NULL AND "agt_number" IS NULL AND "agt_document_no" IS NULL AND "agt_state" IS NULL)
    OR ("agt_series_id" IS NOT NULL AND "agt_number" > 0 AND "agt_document_no" IS NOT NULL AND "agt_state" IS NOT NULL
        AND "status" <> 'draft' AND "type" <> 'proforma'));

-- Transições permitidas do estado AGT: cópia da tabela TRANSITIONS de state-machine.ts (a partir de
-- «issued_pending_submission»). O teste de integração compara as duas, par a par.
CREATE FUNCTION agt_state_transition_allowed(from_state text, to_state text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (from_state, to_state) IN (
    ('issued_pending_submission', 'submitted'),
    ('issued_pending_submission', 'correction_required'),
    ('issued_pending_submission', 'cancelled'),
    ('submitted', 'pending_validation'),
    ('submitted', 'validated'),
    ('submitted', 'rejected'),
    ('submitted', 'issued_pending_submission'),
    ('pending_validation', 'pending_validation'),
    ('pending_validation', 'validated'),
    ('pending_validation', 'rejected'),
    ('pending_validation', 'issued_pending_submission'),
    ('validated', 'cancelled'),
    ('correction_required', 'issued_pending_submission'),
    ('correction_required', 'cancelled')
  );
$$;

-- Tipo interno → documentType AGT: cópia de MAP em src/modules/agt/mapping/document-types.ts (nulo = não
-- se comunica). O teste de integração compara as duas.
CREATE FUNCTION agt_document_type_for(internal_type text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE internal_type
    WHEN 'invoice' THEN 'FT'
    WHEN 'invoice_receipt' THEN 'FR'
    WHEN 'credit_note' THEN 'NC'
    WHEN 'debit_note' THEN 'ND'
    WHEN 'advance_invoice' THEN 'FA'
    WHEN 'global_invoice' THEN 'FG'
    WHEN 'self_billing' THEN 'AF'
    ELSE NULL
  END;
$$;

-- Imutabilidade (P-LEG-02, FIS-DOC-01), versão de 04/12/2026. Igual à da migração 20261103090000, mais:
-- (1) a ligação à série AGT só nasce uma vez, na numeração, e tem de conferir com a série autorizada
--     (tipo, ano, intervalo, documentNo sem zeros à esquerda, série não fechada) e começar em
--     «issued_pending_submission»;
-- (2) depois de numerado, a série, o número e o documentNo AGT não mudam;
-- (3) o estado AGT só muda pelas transições da máquina de estados (nunca salta para «validated»).
CREATE OR REPLACE FUNCTION document_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  s "agt_series"%ROWTYPE;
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
     OR NEW.sequence IS DISTINCT FROM (NEW.data->>'sequence')::int THEN
    RAISE EXCEPTION 'document: as colunas não coincidem com o registo %', NEW.id USING ERRCODE = 'check_violation';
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
       OR NEW.agt_document_no IS DISTINCT FROM OLD.agt_document_no THEN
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
