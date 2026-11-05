import { recordAudit } from "@/modules/audit/recorder";
import { createEasyPayProvider, type EasyPayProvider } from "@/modules/payments/easypay/client";
import { EasyPayConfigError, isEasyPayApiReady, loadEasyPayConfig, type EasyPayConfig } from "@/modules/payments/easypay/config";
import { runDailyReconciliation } from "@/modules/payments/reconciliation-store";
import { reconsultAttempts, settleAttempt, type SettlementOutcome } from "@/modules/payments/store";
import { prisma } from "./prisma";

/**
 * Pagamentos EasyPay no servidor (doc. 05 §9). A configuração lê-se na primeira utilização, depois de os
 * segredos `<NOME>_FILE` terem sido carregados no arranque. Desligada ou incompleta, não há fornecedor: a
 * página diz que o pagamento ainda não está disponível e nada é simulado.
 */
type State = { config: EasyPayConfig | null; provider: EasyPayProvider | null };
let state: State | null = null;

function load(): State {
  if (state) return state;
  try {
    const config = loadEasyPayConfig(process.env);
    state = { config, provider: isEasyPayApiReady(config) ? createEasyPayProvider(config) : null };
  } catch (error) {
    // Configuração inválida (a mensagem pode citar variáveis): pagamentos desligados.
    if (!(error instanceof EasyPayConfigError)) throw error;
    console.error("[pagamentos] configuração da EasyPay inválida; pagamentos desligados.");
    state = { config: null, provider: null };
  }
  return state;
}

export function easyPayConfig(): EasyPayConfig | null {
  return load().config;
}

/** Fornecedor com a API pronta, ou `null`. */
export function paymentProvider(): EasyPayProvider | null {
  return load().provider;
}

/**
 * Canais de pagamento abertos. Por agora só a referência (decidido pelo responsável a 04/11/2026): o widget da
 * EasyPay fica em espera, mesmo com as chaves definidas, até haver outra forma de pagamento aprovada.
 */
export function paymentChannels(): { reference: boolean; widget: false } {
  const config = load().config;
  return { reference: Boolean(config && isEasyPayApiReady(config)), widget: false };
}

/** Uma volta da reconsulta das tentativas por pagar (sem a API configurada, não faz nada). */
export async function reconsultPayments() {
  const provider = paymentProvider();
  if (!provider) return null;
  return reconsultAttempts(prisma, provider, { audit: recordAudit });
}

/**
 * Reconsulta de uma tentativa pedida pela equipa (FINANCE, doc. 03 §3.2). Pergunta à EasyPay e segue o mesmo
 * caminho automático e idempotente do webhook: só activa se a API devolver a cobrança paga, com o mesmo valor
 * e identificador. Não existe forma de marcar um pagamento como pago à mão (D-06).
 */
export async function recheckPaymentAttempt(attemptId: string): Promise<SettlementOutcome | "unavailable"> {
  const provider = paymentProvider();
  if (!provider) return "unavailable";
  return settleAttempt(prisma, provider, { attemptId }, { audit: recordAudit });
}

/** Conciliação do dia com a EasyPay (doc. 05 §9 regra 5), a partir das 6h de Luanda. Sem a API, não corre. */
export async function reconcilePayments() {
  const provider = paymentProvider();
  if (!provider) return null;
  return runDailyReconciliation(prisma, provider);
}
