-- AlterTable
ALTER TABLE "email_outbox" ADD COLUMN     "attachment_name" TEXT,
ADD COLUMN     "attachment_pdf_id" UUID,
ADD COLUMN     "reply_to" TEXT,
ADD COLUMN     "tenant_id" TEXT;

-- CreateTable
CREATE TABLE "document_pdf" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "document_id" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "mime_type" TEXT NOT NULL DEFAULT 'application/pdf',
    "template_version" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "document_pdf_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_pdf_tenant_id_document_id_key" ON "document_pdf"("tenant_id", "document_id");

-- AddForeignKey
ALTER TABLE "document_pdf" ADD CONSTRAINT "document_pdf_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_pdf" ADD CONSTRAINT "document_pdf_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Arquivo dos PDFs originais (pedido do responsável, 03/11/2026). A base confirma o conteúdo:
-- tipo, tamanho, SHA-256 e assinatura «%PDF-». Um original por documento, nunca de um rascunho.
ALTER TABLE "document_pdf"
  ADD CONSTRAINT "document_pdf_mime_check" CHECK ("mime_type" = 'application/pdf'),
  ADD CONSTRAINT "document_pdf_size_check" CHECK ("size_bytes" > 0 AND "size_bytes" = octet_length("content")),
  ADD CONSTRAINT "document_pdf_sha256_check" CHECK ("sha256" = encode(sha256("content"), 'hex')),
  ADD CONSTRAINT "document_pdf_magic_check" CHECK (substring("content" from 1 for 5) = '\x255044462d'::bytea),
  ADD CONSTRAINT "document_pdf_template_check" CHECK (length("template_version") BETWEEN 1 AND 40);

-- Só se acrescenta: nada de alterar nem apagar o original, nem por TRUNCATE.
CREATE FUNCTION document_pdf_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "document" d
      WHERE d."tenant_id" = NEW."tenant_id" AND d."id" = NEW."document_id" AND d."status" <> 'draft'
    ) THEN
      RAISE EXCEPTION 'Só um documento emitido tem PDF original.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'O PDF original de um documento emitido não pode ser alterado nem apagado.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER document_pdf_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "document_pdf"
  FOR EACH ROW EXECUTE FUNCTION document_pdf_guard();

CREATE FUNCTION document_pdf_reject_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O arquivo dos PDFs originais não pode ser esvaziado.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER document_pdf_no_truncate
  BEFORE TRUNCATE ON "document_pdf"
  FOR EACH STATEMENT EXECUTE FUNCTION document_pdf_reject_truncate();

-- Envio de documentos pela fila: o anexo é uma referência ao original (nada se copia).
ALTER TABLE "email_outbox"
  ADD CONSTRAINT "email_outbox_attachment_check" CHECK ("attachment_pdf_id" IS NULL OR ("tenant_id" IS NOT NULL AND "attachment_name" IS NOT NULL)),
  ADD CONSTRAINT "email_outbox_attachment_fkey" FOREIGN KEY ("tenant_id", "attachment_pdf_id")
    REFERENCES "document_pdf"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
