-- NIF da empresa indicado no registo (D-26): fica com a pessoa até a empresa ser criada, que o usa.
-- Sem unicidade aqui: um registo por confirmar não pode prender o NIF de outra empresa. A unicidade
-- final continua a ser a de "company_profile"."tax_id".
ALTER TABLE "user" ADD COLUMN "signup_tax_id" TEXT;
