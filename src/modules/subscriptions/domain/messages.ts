/** Código das recusas do Better Auth com a conta pausada (a frase é a do estado). */
export const SUBSCRIPTION_PAUSED = "SUBSCRIPTION_PAUSED";

/** Frases da subscrição para a pessoa (sem travessões). */
export const SUBSCRIPTION_EXPIRED =
  "A conta desta empresa está pausada até a subscrição ser regularizada. Os dados ficam guardados; para voltar a usar o VN INVOICE, escolha ou renove o plano em Subscrição.";
/** Texto aprovado pelo responsável a 04/11/2026: o cliente não vê o motivo interno da suspensão. */
export const SUBSCRIPTION_SUSPENDED = "A conta está suspensa. Fale connosco para saber mais.";
export const QUOTA_REACHED = (limit: number) =>
  `Chegou aos ${limit} documentos deste mês incluídos no seu plano. Notas de crédito e recibos continuam disponíveis; os outros documentos voltam no dia 1 do próximo mês, ou mais cedo se mudar para um plano maior.`;
