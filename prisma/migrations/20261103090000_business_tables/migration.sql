-- Tabelas de negócio da Fase 3 (docs/consolidacao/07). Só acrescenta tabelas: não altera nem apaga dados existentes.
-- CreateTable
CREATE TABLE "company_profile" (
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_id" TEXT,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_profile_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "customer" (
    "tenant_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateTable
CREATE TABLE "catalog_item" (
    "tenant_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateTable
CREATE TABLE "document" (
    "tenant_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "series" TEXT,
    "sequence" INTEGER,
    "number" TEXT,
    "data" JSONB NOT NULL,
    "issued_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateTable
CREATE TABLE "deleted_draft" (
    "tenant_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "deleted_draft_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_profile_tax_id_key" ON "company_profile"("tax_id");

-- CreateIndex
CREATE INDEX "customer_tenant_id_name_idx" ON "customer"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_item_tenant_id_code_key" ON "catalog_item"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "document_tenant_id_status_idx" ON "document"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "document_tenant_id_series_sequence_key" ON "document"("tenant_id", "series", "sequence");

-- AddForeignKey
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_item" ADD CONSTRAINT "catalog_item_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deleted_draft" ADD CONSTRAINT "deleted_draft_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Estados conhecidos; um rascunho não tem número e um documento numerado tem sempre série, sequência e número.
ALTER TABLE "document" ADD CONSTRAINT "document_status_check" CHECK ("status" IN ('draft', 'issued', 'cancelled'));
ALTER TABLE "document" ADD CONSTRAINT "document_numbering_check" CHECK (
  ("status" = 'draft' AND "series" IS NULL AND "sequence" IS NULL AND "number" IS NULL)
  OR ("status" <> 'draft' AND "series" IS NOT NULL AND "sequence" > 0 AND "number" = "series" || '/' || "sequence")
);

-- Imutabilidade (P-LEG-02, FIS-DOC-01): depois de numerado, um documento nunca é apagado e os dados fiscais
-- (tipo, numeração, conteúdo, totais, empresa, pagamento) não mudam. Continuam a poder mudar a resposta à
-- pró-forma, as ligações, o histórico e a anulação (uma só vez). As colunas têm de coincidir com o registo.
CREATE FUNCTION document_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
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
       OR (OLD.data ? 'cancellation' AND NEW.data->'cancellation' IS DISTINCT FROM OLD.data->'cancellation') THEN
      RAISE EXCEPTION 'document: os dados fiscais do documento % não mudam depois de numerado', OLD.number
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER document_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "document"
  FOR EACH ROW EXECUTE FUNCTION document_guard();

CREATE FUNCTION document_reject_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document: TRUNCATE não é permitido' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER document_no_truncate
  BEFORE TRUNCATE ON "document"
  FOR EACH STATEMENT EXECUTE FUNCTION document_reject_truncate();
