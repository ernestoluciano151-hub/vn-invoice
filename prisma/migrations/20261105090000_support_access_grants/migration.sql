-- Acesso assistido (D-07, doc. 03 §5): a empresa autoriza a equipa a ver os seus documentos, só em leitura,
-- durante 1 hora. A autorização não se apaga; só pode terminar mais cedo, uma vez.

-- CreateTable
CREATE TABLE "support_access_grants" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "granted_by" TEXT NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" TEXT,

    CONSTRAINT "support_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_access_grants_tenant_id_expires_at_idx" ON "support_access_grants"("tenant_id", "expires_at");

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- No máximo 1 hora; terminar mais cedo pede quem e quando.
ALTER TABLE "support_access_grants"
  ADD CONSTRAINT "support_access_grants_window_check" CHECK ("expires_at" > "granted_at" AND "expires_at" <= "granted_at" + INTERVAL '1 hour'),
  ADD CONSTRAINT "support_access_grants_revoked_check" CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL));

CREATE FUNCTION support_access_grants_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Uma autorização de acesso assistido não se apaga.' USING ERRCODE = '42501';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."tenant_id" <> OLD."tenant_id" OR NEW."granted_by" <> OLD."granted_by"
     OR NEW."granted_at" <> OLD."granted_at" OR NEW."expires_at" <> OLD."expires_at"
     OR OLD."revoked_at" IS NOT NULL THEN
    RAISE EXCEPTION 'Uma autorização de acesso assistido só pode terminar mais cedo, uma vez.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER support_access_grants_guard
  BEFORE UPDATE OR DELETE ON "support_access_grants"
  FOR EACH ROW EXECUTE FUNCTION support_access_grants_guard();

CREATE TRIGGER support_access_grants_no_truncate
  BEFORE TRUNCATE ON "support_access_grants"
  FOR EACH STATEMENT EXECUTE FUNCTION support_access_grants_guard();
