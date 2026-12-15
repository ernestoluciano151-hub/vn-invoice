-- Pedidos abandonados antes de chegar à AGT e envios parados por configuração (F8, docs/agt/plano-homologacao.md;
-- decisões do responsável a 15/12/2026: «opção 1», botão «Voltar a enviar» na Revisão AGT, e «tratar os erros de
-- configuração» no envio).
--
-- Só ACRESCENTA: duas colunas em agt_submission (com valores por omissão), uma tabela nova só de acrescentar e uma
-- regra nova na função que guarda os documentos dos pedidos. Não altera nem apaga dados existentes; os pedidos
-- abandonados continuam abandonados (a tabela nova só diz que os documentos podem sair noutro pedido).
--
-- Reversão (antes de existir alguma libertação real): repor a função agt_submission_document_guard da migração
-- 20261207100000_agt_submissions, apagar a tabela agt_submission_release, o trigger agt_submission_pause_guard e as
-- duas colunas. Com libertações gravadas, não se reverte.

-- 1. Envios parados por configuração. Um envio que volta com 401, 403, 404 ou um erro de assinatura ou de NIF não é
--    culpa dos documentos: o pedido fica por enviar e tenta de 30 em 30 minutos, sem contar para o limite de
--    tentativas e sem ser abandonado. `config_pauses` conta essas voltas; `paused_reason` diz porquê, enquanto durar.
ALTER TABLE "agt_submission"
  ADD COLUMN "config_pauses" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "paused_reason" TEXT;

ALTER TABLE "agt_submission"
  ADD CONSTRAINT "agt_submission_config_pauses_check" CHECK ("config_pauses" >= 0 AND "config_pauses" <= "send_attempts"),
  ADD CONSTRAINT "agt_submission_paused_reason_check" CHECK ("paused_reason" IS NULL OR ("status" = 'to_send' AND length(btrim("paused_reason")) > 0));

-- As pausas não descem e não mudam depois de o pedido acabar.
CREATE FUNCTION agt_submission_pause_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.config_pauses < OLD.config_pauses THEN
    RAISE EXCEPTION 'agt_submission: as pausas do pedido % não descem', OLD.submission_uuid
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status IN ('done', 'refused', 'cancelled', 'gave_up')
     AND (NEW.config_pauses IS DISTINCT FROM OLD.config_pauses OR NEW.paused_reason IS DISTINCT FROM OLD.paused_reason) THEN
    RAISE EXCEPTION 'agt_submission: o pedido % já acabou', OLD.submission_uuid USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_submission_pause_guard
  BEFORE UPDATE ON "agt_submission"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_pause_guard();

-- 2. Documentos libertados de um pedido abandonado antes de chegar à AGT, para saírem num pedido novo.
CREATE TABLE "agt_submission_release" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "document_id" TEXT NOT NULL,
    "document_no" TEXT NOT NULL,
    "check_id" UUID NOT NULL,
    "released_by" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agt_submission_release_pkey" PRIMARY KEY ("tenant_id","id")
);

CREATE UNIQUE INDEX "agt_submission_release_tenant_id_submission_id_document_id_key" ON "agt_submission_release"("tenant_id", "submission_id", "document_id");
CREATE INDEX "agt_submission_release_tenant_id_document_id_idx" ON "agt_submission_release"("tenant_id", "document_id");

ALTER TABLE "agt_submission_release" ADD CONSTRAINT "agt_submission_release_tenant_id_submission_id_fkey" FOREIGN KEY ("tenant_id", "submission_id") REFERENCES "agt_submission"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "agt_submission_release" ADD CONSTRAINT "agt_submission_release_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "agt_submission_release" ADD CONSTRAINT "agt_submission_release_tenant_id_check_id_fkey" FOREIGN KEY ("tenant_id", "check_id") REFERENCES "agt_document_check"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "agt_submission_release"
  ADD CONSTRAINT "agt_submission_release_no_check" CHECK (length(btrim("document_no")) > 0),
  ADD CONSTRAINT "agt_submission_release_by_check" CHECK (length(btrim("released_by")) > 0),
  ADD CONSTRAINT "agt_submission_release_reason_check" CHECK (length(btrim("reason")) > 0);

-- Só se liberta um documento que: está nesse pedido, com o mesmo número; continua à espera de submissão; vem de um
-- pedido abandonado sem requestID (nunca chegou à AGT); e tem uma consulta posterior ao abandono, das últimas 24
-- horas, em que a AGT disse não o conhecer (E93, decisão `unknown`).
CREATE FUNCTION agt_submission_release_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  sub "agt_submission"%ROWTYPE;
BEGIN
  SELECT * INTO sub FROM "agt_submission" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.submission_id;
  IF NOT FOUND OR sub.status <> 'gave_up' OR sub.request_id IS NOT NULL THEN
    RAISE EXCEPTION 'agt_submission_release: só se libertam documentos de um pedido abandonado antes de chegar à AGT'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "agt_submission_document" sd
    WHERE sd.tenant_id = NEW.tenant_id AND sd.submission_id = NEW.submission_id
      AND sd.document_id = NEW.document_id AND sd.document_no = NEW.document_no
  ) THEN
    RAISE EXCEPTION 'agt_submission_release: o documento % não está neste pedido', NEW.document_no
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "document" d
    WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.agt_state = 'issued_pending_submission'
  ) THEN
    RAISE EXCEPTION 'agt_submission_release: o documento % já não está à espera de submissão', NEW.document_no
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "agt_document_check" c
    WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.check_id AND c.document_id = NEW.document_id
      AND c.decision = 'unknown' AND c.created_at > sub.updated_at AND c.created_at > now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'agt_submission_release: falta uma consulta recente em que a AGT diz não conhecer o documento %', NEW.document_no
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_submission_release_insert_guard
  BEFORE INSERT ON "agt_submission_release"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_release_insert_guard();

CREATE FUNCTION agt_submission_release_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_submission_release é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_submission_release_no_update_delete
  BEFORE UPDATE OR DELETE ON "agt_submission_release"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_release_reject_change();

CREATE TRIGGER agt_submission_release_no_truncate
  BEFORE TRUNCATE ON "agt_submission_release" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();

-- 3. A regra dos documentos dos pedidos passa a aceitar um documento libertado do pedido abandonado. Tudo o resto
--    fica igual ao da migração 20261207100000_agt_submissions.
CREATE OR REPLACE FUNCTION agt_submission_document_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  sub "agt_submission"%ROWTYPE;
  doc "document"%ROWTYPE;
  ser "agt_series"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'agt_submission_document: o documento % não sai do pedido', OLD.document_no
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.document_status IS NOT NULL OR NEW.errors IS NOT NULL THEN
      RAISE EXCEPTION 'agt_submission_document: o documento % entra sem resultado', NEW.document_no
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO sub FROM "agt_submission" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.submission_id;
    IF NOT FOUND OR sub.status <> 'to_send' OR sub.send_attempts <> 0 THEN
      RAISE EXCEPTION 'agt_submission_document: só se juntam documentos a um pedido que ainda não saiu'
        USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(NEW.tenant_id || ':agt-submission-doc:' || NEW.document_id));
    SELECT * INTO doc FROM "document" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.document_id;
    IF NOT FOUND OR doc.agt_state IS DISTINCT FROM 'issued_pending_submission'
       OR doc.agt_document_no IS DISTINCT FROM NEW.document_no THEN
      RAISE EXCEPTION 'agt_submission_document: o documento % não está à espera de submissão', NEW.document_no
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO ser FROM "agt_series" WHERE "tenant_id" = NEW.tenant_id AND "id" = doc.agt_series_id;
    IF NOT FOUND OR ser.environment <> sub.environment OR ser.tax_registration_number <> sub.tax_registration_number THEN
      RAISE EXCEPTION 'agt_submission_document: o documento % é de outro ambiente ou de outro NIF', NEW.document_no
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "agt_submission_document" sd
      JOIN "agt_submission" s ON s.tenant_id = sd.tenant_id AND s.id = sd.submission_id
      WHERE sd.tenant_id = NEW.tenant_id AND sd.document_id = NEW.document_id
        AND sd.submission_id <> NEW.submission_id
        AND (s.status IN ('to_send', 'to_poll')
             OR (s.status = 'gave_up' AND NOT EXISTS (
               SELECT 1 FROM "agt_submission_release" r
               WHERE r.tenant_id = sd.tenant_id AND r.submission_id = sd.submission_id AND r.document_id = sd.document_id)))
    ) THEN
      RAISE EXCEPTION 'agt_submission_document: o documento % já está noutro pedido por acabar', NEW.document_no
        USING ERRCODE = 'unique_violation';
    END IF;
    IF (SELECT count(*) FROM "agt_submission_document" WHERE "tenant_id" = NEW.tenant_id AND "submission_id" = NEW.submission_id) >= 30 THEN
      RAISE EXCEPTION 'agt_submission_document: um pedido leva no máximo 30 documentos' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
     OR NEW.document_id IS DISTINCT FROM OLD.document_id
     OR NEW.document_no IS DISTINCT FROM OLD.document_no
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.document_status IS NOT NULL AND NEW.document_status IS DISTINCT FROM OLD.document_status)
     OR (OLD.errors IS NOT NULL AND NEW.errors IS DISTINCT FROM OLD.errors) THEN
    RAISE EXCEPTION 'agt_submission_document: o resultado do documento % já está gravado', OLD.document_no
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
