import Decimal from "decimal.js";
import { isValidMerchantTransactionId } from "../domain/merchant-transaction-id.ts";
import { EasyPayConfigError, isEasyPayWidgetReady, type EasyPayConfig } from "./config.ts";

/**
 * Atributos do widget AppyPay Charges v2 [DOC: appypay.stoplight.io, «Widget»].
 * O valor e o identificador vêm sempre do servidor. O widget corre no browser e pode ser alterado,
 * por isso a activação compara de novo com a API (verifyProviderCharge).
 */
export type WidgetPayment = {
  merchantTransactionId: string;
  amount: string;
  description: string;
};

export type WidgetConfig = {
  scriptUrl: string;
  attributes: Record<string, string>;
};

export function buildWidgetConfig(config: EasyPayConfig, payment: WidgetPayment): WidgetConfig {
  if (!isEasyPayWidgetReady(config)) {
    throw new EasyPayConfigError("Pagamentos EasyPay indisponíveis: configuração em falta ou desligada.");
  }
  if (!isValidMerchantTransactionId(payment.merchantTransactionId)) {
    throw new EasyPayConfigError("merchantTransactionId inválido (até 15 letras e números).");
  }
  const amount = new Decimal(payment.amount);
  if (!amount.isFinite() || amount.lte(0)) throw new EasyPayConfigError("O valor do pagamento tem de ser positivo.");

  const attributes: Record<string, string> = {
    id: "appyPay-charges-widget-v2",
    "data-merchant-name": config.merchantName ?? "",
    "data-api-key": config.secrets.widgetApiKey ?? "",
    "data-client-id": config.secrets.widgetClientId ?? "",
    // async: o resultado chega por webhook, que é reconsultado na API antes de activar.
    "data-request-type": "async",
    "data-payment-amount": amount.toFixed(2),
    "data-payment-description": payment.description,
    "data-merchant-tx-id": payment.merchantTransactionId,
    "data-lang": "pt-PT",
  };
  if (config.widget.redirectUri) attributes["data-redirect-uri"] = config.widget.redirectUri;

  return { scriptUrl: config.widget.scriptUrl, attributes };
}

/** Origens a autorizar na CSP da página de pagamento: o script oficial e as extra confirmadas (E-10). */
export function widgetCspOrigins(config: EasyPayConfig): string[] {
  return [...new Set([new URL(config.widget.scriptUrl).origin, ...config.widget.cspExtraOrigins])];
}
