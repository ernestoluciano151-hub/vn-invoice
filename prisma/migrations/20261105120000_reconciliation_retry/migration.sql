-- Conciliação: uma volta que falhou já não ocupa o dia. Só uma volta em curso ou concluída por dia (índice
-- parcial, que o schema do Prisma não descreve); as falhadas ficam no histórico e o dia volta a tentar.
DROP INDEX "payment_reconciliation_runs_day_key";
CREATE UNIQUE INDEX "payment_reconciliation_runs_day_active_key" ON "payment_reconciliation_runs"("day") WHERE "status" IN ('running', 'done');
CREATE INDEX "payment_reconciliation_runs_day_idx" ON "payment_reconciliation_runs"("day");
