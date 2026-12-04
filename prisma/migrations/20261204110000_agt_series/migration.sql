-- Séries electrónicas da AGT (Fase 9, preparado e desligado; decisão D-31 com nota de 04/12/2026).
-- Só acrescenta tabelas: não altera nem apaga dados existentes. Fontes: docs/agt/series.md,
-- docs/agt/technical-analysis.md §6.5 e §6.6, DE683-SERIE-01 e RJF-SERIE-01 (tax-rules-register.md).
-- Uma série nunca é criada pelo VN INVOICE: só existe com o pedido `solicitarSerie` que a devolveu,
-- feito a um ambiente real da AGT (homologação ou produção). `mock` e `disabled` nunca chegam aqui.

-- CreateTable
CREATE TABLE "agt_series_request" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "service" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "submission_uuid" UUID,
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "request_body" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "http_status" INTEGER,
    "response_body" JSONB,

    CONSTRAINT "agt_series_request_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateTable
CREATE TABLE "agt_series" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "environment" TEXT NOT NULL,
    "tax_registration_number" TEXT NOT NULL,
    "series_code" TEXT NOT NULL,
    "document_type" CHAR(2) NOT NULL,
    "series_year" INTEGER NOT NULL,
    "establishment_number" TEXT NOT NULL,
    "contingency" BOOLEAN NOT NULL,
    "authorized_quantity" BIGINT NOT NULL,
    "first_document_no" BIGINT NOT NULL,
    "last_document_no" BIGINT NOT NULL,
    "agt_status" CHAR(1),
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agt_series_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agt_series_request_submission_uuid_key" ON "agt_series_request"("submission_uuid");

-- CreateIndex
CREATE INDEX "agt_series_request_tenant_id_requested_at_idx" ON "agt_series_request"("tenant_id", "requested_at");

-- CreateIndex
CREATE INDEX "agt_series_tenant_id_document_type_series_year_idx" ON "agt_series"("tenant_id", "document_type", "series_year");

-- CreateIndex
CREATE UNIQUE INDEX "agt_series_tenant_id_series_code_key" ON "agt_series"("tenant_id", "series_code");

-- AddForeignKey
ALTER TABLE "agt_series_request" ADD CONSTRAINT "agt_series_request_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agt_series" ADD CONSTRAINT "agt_series_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agt_series" ADD CONSTRAINT "agt_series_tenant_id_request_id_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "agt_series_request"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Pedido: só os dois serviços de séries documentados e só os ambientes reais da AGT. O resultado é o do
-- transporte (AgtHttpResult): com resposta HTTP há código; sem resposta (rede, tempo esgotado), não.
ALTER TABLE "agt_series_request"
  ADD CONSTRAINT "agt_series_request_service_check" CHECK ("service" IN ('solicitarSerie', 'listarSeries')),
  ADD CONSTRAINT "agt_series_request_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  ADD CONSTRAINT "agt_series_request_outcome_check" CHECK ("outcome" IN ('ok', 'agt_error', 'network_error', 'timeout')),
  ADD CONSTRAINT "agt_series_request_http_check" CHECK (("outcome" IN ('ok', 'agt_error')) = ("http_status" IS NOT NULL)),
  ADD CONSTRAINT "agt_series_request_body_check" CHECK (jsonb_typeof("request_body") = 'object'),
  ADD CONSTRAINT "agt_series_request_actor_check" CHECK (length(btrim("requested_by")) > 0);

-- Série: códigos da lista oficial de documentType (AGT-FE v2), código alfanumérico de 3 a 60 caracteres
-- (buildDocumentNo), intervalo autorizado coerente e estados A/U/F de listarSeries.
ALTER TABLE "agt_series"
  ADD CONSTRAINT "agt_series_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  ADD CONSTRAINT "agt_series_code_check" CHECK ("series_code" ~ '^[A-Za-z0-9]{3,60}$'),
  ADD CONSTRAINT "agt_series_document_type_check" CHECK ("document_type" IN (
    'FA', 'FT', 'FR', 'FG', 'GF', 'AC', 'AR', 'TV', 'RC', 'RG', 'RE', 'ND', 'NC', 'AF', 'RP', 'RA', 'CS', 'LD')),
  ADD CONSTRAINT "agt_series_year_check" CHECK ("series_year" BETWEEN 1000 AND 9999),
  ADD CONSTRAINT "agt_series_establishment_check" CHECK (length(btrim("establishment_number")) > 0),
  ADD CONSTRAINT "agt_series_nif_check" CHECK (length(btrim("tax_registration_number")) > 0),
  ADD CONSTRAINT "agt_series_range_check" CHECK (
    "first_document_no" >= 1 AND "last_document_no" >= "first_document_no" AND "authorized_quantity" >= 1),
  ADD CONSTRAINT "agt_series_status_check" CHECK ("agt_status" IS NULL OR "agt_status" IN ('A', 'U', 'F'));

-- O pedido é só de acrescentar: guarda-se o que foi enviado e o que veio, sem retoques.
CREATE FUNCTION agt_series_request_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_series_request é só de acrescentar: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_series_request_no_update_delete
  BEFORE UPDATE OR DELETE ON "agt_series_request"
  FOR EACH ROW EXECUTE FUNCTION agt_series_request_reject_change();

CREATE TRIGGER agt_series_request_no_truncate
  BEFORE TRUNCATE ON "agt_series_request"
  FOR EACH STATEMENT EXECUTE FUNCTION agt_series_request_reject_change();

-- A série confere com o pedido que a originou: o que se pediu (request_body) e o que a AGT devolveu
-- (response_body.seriesFEResult). Depois de gravada, os dados autorizados não mudam; só o estado A/U/F da
-- reconciliação. Uma série nunca se apaga (há documentos numerados nela, ou pode vir a haver).
CREATE FUNCTION agt_series_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r "agt_series_request"%ROWTYPE;
  answer jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'agt_series: a série % não se apaga', OLD.series_code USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT * INTO r FROM "agt_series_request" WHERE "tenant_id" = NEW.tenant_id AND "id" = NEW.request_id;
    IF NOT FOUND OR r.service <> 'solicitarSerie' OR r.outcome <> 'ok' OR r.environment <> NEW.environment THEN
      RAISE EXCEPTION 'agt_series: a série % não tem um pedido solicitarSerie aceite no mesmo ambiente', NEW.series_code
        USING ERRCODE = 'check_violation';
    END IF;
    answer := r.response_body->'seriesFEResult';
    IF answer IS NULL
       OR answer->>'seriesCode' IS DISTINCT FROM NEW.series_code
       OR answer->>'firstDocumentNo' IS DISTINCT FROM NEW.first_document_no::text
       OR answer->>'lastDocumentNo' IS DISTINCT FROM NEW.last_document_no::text
       OR answer->>'authorizedQuantity' IS DISTINCT FROM NEW.authorized_quantity::text
       OR r.request_body->>'taxRegistrationNumber' IS DISTINCT FROM NEW.tax_registration_number
       OR r.request_body->>'seriesYear' IS DISTINCT FROM NEW.series_year::text
       OR r.request_body->>'documentType' IS DISTINCT FROM NEW.document_type
       OR r.request_body->>'establishmentNumber' IS DISTINCT FROM NEW.establishment_number
       OR r.request_body->>'seriesContingencyIndicator' IS DISTINCT FROM (CASE WHEN NEW.contingency THEN 'C' ELSE 'N' END) THEN
      RAISE EXCEPTION 'agt_series: a série % não coincide com o pedido e a resposta da AGT', NEW.series_code
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.environment IS DISTINCT FROM OLD.environment
     OR NEW.tax_registration_number IS DISTINCT FROM OLD.tax_registration_number
     OR NEW.series_code IS DISTINCT FROM OLD.series_code
     OR NEW.document_type IS DISTINCT FROM OLD.document_type
     OR NEW.series_year IS DISTINCT FROM OLD.series_year
     OR NEW.establishment_number IS DISTINCT FROM OLD.establishment_number
     OR NEW.contingency IS DISTINCT FROM OLD.contingency
     OR NEW.authorized_quantity IS DISTINCT FROM OLD.authorized_quantity
     OR NEW.first_document_no IS DISTINCT FROM OLD.first_document_no
     OR NEW.last_document_no IS DISTINCT FROM OLD.last_document_no
     OR NEW.request_id IS DISTINCT FROM OLD.request_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    -- Alargar o intervalo seria o estenderSerie, ainda sem especificação (P-AGT-18).
    RAISE EXCEPTION 'agt_series: os dados autorizados da série % não mudam', OLD.series_code
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_series_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "agt_series"
  FOR EACH ROW EXECUTE FUNCTION agt_series_guard();

CREATE FUNCTION agt_series_reject_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'agt_series: TRUNCATE não é permitido' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER agt_series_no_truncate
  BEFORE TRUNCATE ON "agt_series"
  FOR EACH STATEMENT EXECUTE FUNCTION agt_series_reject_truncate();
