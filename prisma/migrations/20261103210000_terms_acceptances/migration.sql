-- CreateTable
CREATE TABLE "terms_acceptances" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "terms_version" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ip" TEXT,
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terms_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "terms_acceptances_user_id_terms_version_key" ON "terms_acceptances"("user_id", "terms_version");

-- Termos e Condições (D-23): a prova da aceitação só se acrescenta.
ALTER TABLE "terms_acceptances"
  ADD CONSTRAINT "terms_acceptances_source_check" CHECK ("source" IN ('sign_up', 'renewal'));

CREATE FUNCTION terms_acceptances_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Uma aceitação dos Termos e Condições não se altera nem se apaga.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER terms_acceptances_guard
  BEFORE UPDATE OR DELETE ON "terms_acceptances"
  FOR EACH ROW EXECUTE FUNCTION terms_acceptances_guard();

CREATE TRIGGER terms_acceptances_no_truncate
  BEFORE TRUNCATE ON "terms_acceptances"
  FOR EACH STATEMENT EXECUTE FUNCTION terms_acceptances_guard();
