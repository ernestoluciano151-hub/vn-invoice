-- Submissões de facturas à AGT (Fase 9 em homologação antes da certificação, D-41, autorizada pelo responsável a
-- 07/12/2026; passo 1 de docs/agt/plano-homologacao.md). Só ACRESCENTA tabelas: não altera nem apaga dados
-- existentes. Fontes: docs/agt/architecture.md §3 e §4, docs/agt/status-polling.md e AGT-FE «Registar Factura» e
-- «Consultar Estado». Nada aqui fala com a AGT: as tabelas guardam o que a tarefa de submissão envia e recebe.
--
-- Reversão (se for preciso, antes de existir alguma submissão real): apagar as três tabelas e as funções criadas
-- aqui. Com submissões gravadas, não se reverte: são a evidência da homologação.

-- CreateTable
CREATE TABLE "agt_submission" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "environment" TEXT NOT NULL,
    "tax_registration_number" TEXT NOT NULL,
    "submission_uuid" UUID NOT NULL,
    "request_body" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "request_id" TEXT,
    "result_code" INTEGER,
    "send_attempts" INTEGER NOT NULL DEFAULT 0,
    "poll_attempts" INTEGER NOT NULL DEFAULT 0,
    "next_action_at" TIMESTAMPTZ(3) NOT NULL,
    "claimed_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agt_submission_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateTable
CREATE TABLE "agt_submission_document" (
    "tenant_id" TEXT NOT NULL,
    "submission_id" UUID NOT NULL,
    "document_id" TEXT NOT NULL,
    "document_no" TEXT NOT NULL,
    "document_status" CHAR(1),
    "errors" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agt_submission_document_pkey" PRIMARY KEY ("tenant_id","submission_id","document_id")
);

-- CreateTable
CREATE TABLE "agt_submission_event" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "service" TEXT NOT NULL,
    "request_body" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "http_status" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agt_submission_event_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agt_submission_submission_uuid_key" ON "agt_submission"("submission_uuid");

-- CreateIndex
CREATE INDEX "agt_submission_status_next_action_at_idx" ON "agt_submission"("status", "next_action_at");

-- CreateIndex
CREATE INDEX "agt_submission_document_tenant_id_document_id_idx" ON "agt_submission_document"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "agt_submission_event_tenant_id_submission_id_created_at_idx" ON "agt_submission_event"("tenant_id", "submission_id", "created_at");

-- AddForeignKey
ALTER TABLE "agt_submission" ADD CONSTRAINT "agt_submission_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agt_submission_document" ADD CONSTRAINT "agt_submission_document_tenant_id_submission_id_fkey" FOREIGN KEY ("tenant_id", "submission_id") REFERENCES "agt_submission"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "agt_submission_document" ADD CONSTRAINT "agt_submission_document_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "agt_submission_event" ADD CONSTRAINT "agt_submission_event_tenant_id_submission_id_fkey" FOREIGN KEY ("tenant_id", "submission_id") REFERENCES "agt_submission"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Pedido: só os ambientes reais da AGT (como as séries). O estado segue as transições da tarefa
-- (src/modules/agt/submission/outcomes.ts); para consultar o estado é preciso o requestID da recepção.
ALTER TABLE "agt_submission"
  ADD CONSTRAINT "agt_submission_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  ADD CONSTRAINT "agt_submission_status_check" CHECK ("status" IN ('to_send', 'to_poll', 'done', 'refused', 'cancelled', 'gave_up')),
  ADD CONSTRAINT "agt_submission_nif_check" CHECK (length(btrim("tax_registration_number")) > 0),
  ADD CONSTRAINT "agt_submission_body_check" CHECK (jsonb_typeof("request_body") = 'object'),
  ADD CONSTRAINT "agt_submission_request_id_check" CHECK ("request_id" IS NULL OR length("request_id") BETWEEN 1 AND 15),
  ADD CONSTRAINT "agt_submission_polling_check" CHECK ("status" NOT IN ('to_poll', 'done') OR "request_id" IS NOT NULL),
  ADD CONSTRAINT "agt_submission_result_check" CHECK ("result_code" IS NULL OR "result_code" IN (0, 1, 2, 9)),
  ADD CONSTRAINT "agt_submission_attempts_check" CHECK ("send_attempts" >= 0 AND "poll_attempts" >= 0);

ALTER TABLE "agt_submission_document"
  ADD CONSTRAINT "agt_submission_document_no_check" CHECK (length(btrim("document_no")) > 0),
  ADD CONSTRAINT "agt_submission_document_status_check" CHECK ("document_status" IS NULL OR "document_status" IN ('V', 'I')),
  ADD CONSTRAINT "agt_submission_document_errors_check" CHECK ("errors" IS NULL OR jsonb_typeof("errors") = 'array');

ALTER TABLE "agt_submission_event"
  ADD CONSTRAINT "agt_submission_event_service_check" CHECK ("service" IN ('registarFactura', 'obterEstado')),
  ADD CONSTRAINT "agt_submission_event_outcome_check" CHECK ("outcome" IN ('ok', 'agt_error', 'network_error', 'timeout')),
  ADD CONSTRAINT "agt_submission_event_http_check" CHECK (("outcome" IN ('ok', 'agt_error')) = ("http_status" IS NOT NULL)),
  ADD CONSTRAINT "agt_submission_event_body_check" CHECK (jsonb_typeof("request_body") = 'object');

-- Transições do pedido: cópia de SUBMISSION_TRANSITIONS em src/modules/agt/submission/outcomes.ts (o teste de
-- integração compara as duas). Os estados done, refused, cancelled e gave_up são finais.
CREATE FUNCTION agt_submission_transition_allowed(from_status text, to_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (from_status, to_status) IN (
    ('to_send', 'to_poll'),
    ('to_send', 'refused'),
    ('to_send', 'gave_up'),
    ('to_poll', 'done'),
    ('to_poll', 'cancelled'),
    ('to_poll', 'gave_up')
  );
$$;

-- O pedido nasce por enviar e não se apaga. O que foi assinado (empresa, ambiente, NIF, UUID e corpo) não muda,
-- para que um reenvio seja exactamente o mesmo pedido; o requestID grava-se uma vez; as tentativas não descem; um
-- pedido acabado só larga a reserva.
CREATE FUNCTION agt_submission_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'agt_submission: o pedido % não se apaga', OLD.submission_uuid USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'to_send' OR NEW.request_id IS NOT NULL OR NEW.result_code IS NOT NULL
       OR NEW.send_attempts <> 0 OR NEW.poll_attempts <> 0 THEN
      RAISE EXCEPTION 'agt_submission: um pedido novo nasce por enviar, sem resposta nem tentativas'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.environment IS DISTINCT FROM OLD.environment
     OR NEW.tax_registration_number IS DISTINCT FROM OLD.tax_registration_number
     OR NEW.submission_uuid IS DISTINCT FROM OLD.submission_uuid
     OR NEW.request_body IS DISTINCT FROM OLD.request_body
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.request_id IS NOT NULL AND NEW.request_id IS DISTINCT FROM OLD.request_id)
     OR NEW.send_attempts < OLD.send_attempts
     OR NEW.poll_attempts < OLD.poll_attempts THEN
    RAISE EXCEPTION 'agt_submission: o pedido % não muda depois de criado', OLD.submission_uuid
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT agt_submission_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'agt_submission: o pedido % não pode passar de % para %', OLD.submission_uuid, OLD.status, NEW.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF OLD.status IN ('done', 'refused', 'cancelled', 'gave_up')
     AND (NEW.request_id IS DISTINCT FROM OLD.request_id
          OR NEW.result_code IS DISTINCT FROM OLD.result_code
          OR NEW.send_attempts IS DISTINCT FROM OLD.send_attempts
          OR NEW.poll_attempts IS DISTINCT FROM OLD.poll_attempts
          OR NEW.next_action_at IS DISTINCT FROM OLD.next_action_at
          OR NEW.claimed_until IS NOT NULL) THEN
    RAISE EXCEPTION 'agt_submission: o pedido % já acabou', OLD.submission_uuid USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_submission_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "agt_submission"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_guard();

-- Documento num pedido. Entra só quando o pedido nasce (por enviar), até 30 por pedido, e só se: estiver
-- «issued_pending_submission», o documentNo coincidir, a série for do mesmo ambiente e do mesmo NIF que o pedido e
-- nenhum outro pedido com ele estiver por acabar (por enviar, à espera do estado ou abandonado, que a
-- reconciliação resolve). O bloqueio por documento serve para dois pedidos ao mesmo tempo não o levarem os dois.
-- Depois, só se grava uma vez o resultado da AGT (V ou I) e os erros.
CREATE FUNCTION agt_submission_document_guard() RETURNS trigger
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
        AND sd.submission_id <> NEW.submission_id AND s.status IN ('to_send', 'to_poll', 'gave_up')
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

CREATE TRIGGER agt_submission_document_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "agt_submission_document"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_document_guard();

-- As trocas com a AGT são só de acrescentar: guarda-se o que foi e o que veio, sem retoques.
CREATE FUNCTION agt_submission_event_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_submission_event é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_submission_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "agt_submission_event"
  FOR EACH ROW EXECUTE FUNCTION agt_submission_event_reject_change();

-- Nenhuma das três tabelas se esvazia de uma vez.
CREATE FUNCTION agt_submission_reject_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: TRUNCATE não é permitido', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_submission_no_truncate
  BEFORE TRUNCATE ON "agt_submission" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
CREATE TRIGGER agt_submission_document_no_truncate
  BEFORE TRUNCATE ON "agt_submission_document" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
CREATE TRIGGER agt_submission_event_no_truncate
  BEFORE TRUNCATE ON "agt_submission_event" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
