-- Consultas de documentos à AGT com `consultarFactura` (F8, docs/agt/plano-homologacao.md; aprovado pelo responsável a
-- 10/12/2026 com as decisões «E93 fica e vai a revisão», «tabela nova, só de acrescentar» e «botão com o selo P»).
-- Só ACRESCENTA uma tabela: não altera nem apaga dados existentes. Fonte: AGT-FE v2 «Consultar Factura».
-- Nada aqui fala com a AGT: a tabela guarda cada consulta tal como foi e veio (evidência da homologação).
--
-- Reversão (se for preciso, antes de existir alguma consulta real): apagar a tabela e as funções criadas aqui. Com
-- consultas gravadas, não se reverte.

-- CreateTable
CREATE TABLE "agt_document_check" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "document_id" TEXT NOT NULL,
    "document_no" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "requested_by" TEXT,
    "request_body" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "http_status" INTEGER,
    "response_body" JSONB,
    "decision" TEXT NOT NULL,
    "validation_status" CHAR(1),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agt_document_check_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE INDEX "agt_document_check_tenant_id_document_id_created_at_idx" ON "agt_document_check"("tenant_id", "document_id", "created_at");

-- AddForeignKey
ALTER TABLE "agt_document_check" ADD CONSTRAINT "agt_document_check_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agt_document_check" ADD CONSTRAINT "agt_document_check_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Só os ambientes reais; a decisão é uma das de src/modules/agt/submission/consult.ts (CONSULT_DECISIONS); V ou P
-- só quando a AGT validou; a consulta manual diz quem a pediu.
ALTER TABLE "agt_document_check"
  ADD CONSTRAINT "agt_document_check_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  ADD CONSTRAINT "agt_document_check_origin_check" CHECK (("origin" = 'automatic' AND "requested_by" IS NULL) OR ("origin" = 'manual' AND "requested_by" IS NOT NULL)),
  ADD CONSTRAINT "agt_document_check_no_check" CHECK (length(btrim("document_no")) > 0),
  ADD CONSTRAINT "agt_document_check_body_check" CHECK (jsonb_typeof("request_body") = 'object'),
  ADD CONSTRAINT "agt_document_check_outcome_check" CHECK ("outcome" IN ('ok', 'agt_error', 'network_error', 'timeout')),
  ADD CONSTRAINT "agt_document_check_http_check" CHECK (("outcome" IN ('ok', 'agt_error')) = ("http_status" IS NOT NULL)),
  ADD CONSTRAINT "agt_document_check_decision_check" CHECK ("decision" IN ('validated', 'unknown', 'unexpected', 'retry', 'config_error')),
  ADD CONSTRAINT "agt_document_check_validation_check" CHECK (("decision" = 'validated') = ("validation_status" IS NOT NULL) AND ("validation_status" IS NULL OR "validation_status" IN ('V', 'P')));

-- Uma consulta só se grava para um documento com número da AGT, com esse mesmo número e do mesmo ambiente da série.
CREATE FUNCTION agt_document_check_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc record;
  ser record;
BEGIN
  SELECT * INTO doc FROM "document" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.document_id;
  IF NOT FOUND OR doc.agt_document_no IS DISTINCT FROM NEW.document_no THEN
    RAISE EXCEPTION 'agt_document_check: o documento não tem o número da AGT %', NEW.document_no
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO ser FROM "agt_series" WHERE "tenant_id" = NEW.tenant_id AND "id" = doc.agt_series_id;
  IF NOT FOUND OR ser.environment <> NEW.environment THEN
    RAISE EXCEPTION 'agt_document_check: o documento % é de outro ambiente', NEW.document_no
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_document_check_insert_guard
  BEFORE INSERT ON "agt_document_check"
  FOR EACH ROW EXECUTE FUNCTION agt_document_check_insert_guard();

-- Só de acrescentar: guarda-se o que foi e o que veio, sem retoques.
CREATE FUNCTION agt_document_check_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_document_check é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_document_check_no_update_delete
  BEFORE UPDATE OR DELETE ON "agt_document_check"
  FOR EACH ROW EXECUTE FUNCTION agt_document_check_reject_change();

CREATE TRIGGER agt_document_check_no_truncate
  BEFORE TRUNCATE ON "agt_document_check" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
