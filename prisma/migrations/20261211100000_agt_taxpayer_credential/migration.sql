-- Cofre das chaves privadas dos contribuintes (F6, docs/agt/plano-homologacao.md e docs/agt/authentication.md §3;
-- aprovado pelo responsável a 10/12/2026 com as decisões «chave-mestra num Docker secret», «carregamento só pela
-- equipa no backoffice» e «a chave substituída deixa de existir»).
-- Só ACRESCENTA uma tabela: não altera nem apaga dados existentes. Nada aqui fala com a AGT.
--
-- Cada linha guarda a chave privada cifrada em envelope (src/modules/agt/keys/envelope.ts): o cifrado e a chave de
-- dados cifrada com a chave-mestra, que vive fora da base. Sem a chave-mestra, estes bytes não abrem.
-- Por agora só homologação: produção espera pela P-AGT-09 e pela J-09 (a restrição tira-se numa migração própria).
--
-- Reversão (se for preciso): apagar a tabela e as funções criadas aqui. As chaves de teste carregam-se de novo.

-- CreateTable
CREATE TABLE "agt_taxpayer_credential" (
    "tenant_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "tax_registration_number" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "public_key_fingerprint" CHAR(64) NOT NULL,
    "modulus_bits" INTEGER NOT NULL,
    "master_key_id" TEXT NOT NULL,
    "wrapped_dek" BYTEA,
    "ciphertext" BYTEA,
    "uploaded_by" TEXT NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" TEXT,

    CONSTRAINT "agt_taxpayer_credential_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE INDEX "agt_taxpayer_credential_tenant_id_uploaded_at_idx" ON "agt_taxpayer_credential"("tenant_id", "uploaded_at");

-- AddForeignKey
ALTER TABLE "agt_taxpayer_credential" ADD CONSTRAINT "agt_taxpayer_credential_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Uma só chave em uso por empresa e ambiente.
CREATE UNIQUE INDEX "agt_taxpayer_credential_one_active" ON "agt_taxpayer_credential"("tenant_id", "environment") WHERE "revoked_at" IS NULL;

ALTER TABLE "agt_taxpayer_credential"
  ADD CONSTRAINT "agt_taxpayer_credential_environment_check" CHECK ("environment" IN ('homologation', 'production')),
  -- P-AGT-09 e J-09 por responder: só chaves de teste.
  ADD CONSTRAINT "agt_taxpayer_credential_homologation_only" CHECK ("environment" = 'homologation'),
  ADD CONSTRAINT "agt_taxpayer_credential_nif_check" CHECK (length(btrim("tax_registration_number")) > 0),
  ADD CONSTRAINT "agt_taxpayer_credential_fingerprint_check" CHECK ("public_key_fingerprint" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "agt_taxpayer_credential_bits_check" CHECK ("modulus_bits" >= 2048),
  -- Em uso: os dois cifrados estão lá. Retirada: os dois foram apagados e fica quem e quando.
  ADD CONSTRAINT "agt_taxpayer_credential_state_check" CHECK (
    ("revoked_at" IS NULL AND "revoked_by" IS NULL AND "wrapped_dek" IS NOT NULL AND "ciphertext" IS NOT NULL)
    OR ("revoked_at" IS NOT NULL AND "revoked_by" IS NOT NULL AND "wrapped_dek" IS NULL AND "ciphertext" IS NULL)
  );

-- A única alteração permitida é retirar uma chave em uso: apaga os cifrados e regista quem e quando. O resto não muda
-- e uma chave retirada não volta. Nada se apaga.
CREATE FUNCTION agt_taxpayer_credential_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'agt_taxpayer_credential: não se apaga; retira-se'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'agt_taxpayer_credential: uma chave retirada não muda'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tax_registration_number IS DISTINCT FROM OLD.tax_registration_number
     OR NEW.environment IS DISTINCT FROM OLD.environment
     OR NEW.public_key_fingerprint IS DISTINCT FROM OLD.public_key_fingerprint
     OR NEW.modulus_bits IS DISTINCT FROM OLD.modulus_bits
     OR NEW.master_key_id IS DISTINCT FROM OLD.master_key_id
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
     OR NEW.revoked_at IS NULL
     OR NEW.wrapped_dek IS NOT NULL
     OR NEW.ciphertext IS NOT NULL THEN
    RAISE EXCEPTION 'agt_taxpayer_credential: só se pode retirar a chave'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agt_taxpayer_credential_guard
  BEFORE UPDATE OR DELETE ON "agt_taxpayer_credential"
  FOR EACH ROW EXECUTE FUNCTION agt_taxpayer_credential_guard();

CREATE TRIGGER agt_taxpayer_credential_no_truncate
  BEFORE TRUNCATE ON "agt_taxpayer_credential" FOR EACH STATEMENT EXECUTE FUNCTION agt_submission_reject_truncate();
