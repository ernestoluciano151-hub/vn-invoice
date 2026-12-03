/**
 * Resumo de um erro dos pagamentos para os registos e para a conciliação. Diz o nome do erro e, nos erros da
 * API do fornecedor (`EasyPayApiError`: `step` e `status`), o passo e o código HTTP, que mostram onde falhou
 * sem expor nada. A mensagem de outros erros nunca entra, porque pode trazer dados (Prisma, rede).
 * Visto em produção a 03/12/2026: só com o nome («EasyPayApiError») não se sabia que passo tinha falhado.
 */
export function paymentErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return "erro desconhecido";
  const { step, status } = error as { step?: unknown; status?: unknown };
  if (typeof step !== "string" || !/^[a-z_]{1,32}$/.test(step)) return error.name;
  if (status === null) return `${error.name} ${step} sem resposta`;
  if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) return `${error.name} ${step} HTTP ${status}`;
  return error.name;
}
