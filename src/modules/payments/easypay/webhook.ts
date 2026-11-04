/**
 * Webhook de cobranças da AppyPay («Charges Webhook (Transactional Webhook)», appypay.stoplight.io, lida a
 * 04/11/2026). O corpo traz sempre `id`, `merchantTransactionId`, `amount` e `responseStatus`; o resto depende do
 * método (REF: `reference`; GPO: `gpo`). A documentação não descreve assinatura (pergunta E-01).
 *
 * O webhook nunca activa nada sozinho: só diz que cobrança reconsultar na API (verify-charge.ts). Daqui sai apenas
 * um resumo para guardar, sem o NIB, o telefone mascarado nem outros dados que não fazem falta.
 */
import { isValidMerchantTransactionId } from "../domain/merchant-transaction-id.ts";
import { decimalString } from "./client.ts";

/** Tamanho máximo aceite do corpo (os exemplos oficiais têm menos de 1 KB). */
export const WEBHOOK_MAX_BYTES = 16 * 1024;

export type WebhookNotice = {
  providerChargeId: string;
  merchantTransactionId: string;
  amount: string;
  /** `responseStatus.status` tal como veio (Success, Failed…); só informativo. */
  status: string | null;
  /** O que guardamos do corpo. */
  summary: {
    source: string | null;
    code: number | null;
    successful: boolean | null;
    referenceNumber: string | null;
    entity: string | null;
    terminalType: string | null;
    providerPaymentDateTime: string | null;
  };
};

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Lê o corpo já convertido de JSON. `null` quando não tem a forma documentada. */
export function parseWebhook(body: unknown): WebhookNotice | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.id !== "string" || !UUID.test(b.id)) return null;
  if (typeof b.merchantTransactionId !== "string" || !isValidMerchantTransactionId(b.merchantTransactionId)) return null;
  const amount = decimalString(b.amount);
  if (amount === null) return null;
  const rs = b.responseStatus && typeof b.responseStatus === "object" ? (b.responseStatus as Record<string, unknown>) : null;
  if (!rs) return null;
  const ref = b.reference && typeof b.reference === "object" ? (b.reference as Record<string, unknown>) : null;
  const text = (v: unknown, max = 64) => (typeof v === "string" && v.length <= max ? v : null);
  return {
    providerChargeId: b.id,
    merchantTransactionId: b.merchantTransactionId,
    amount,
    status: text(rs.status, 32),
    summary: {
      source: text(rs.source, 16),
      code: typeof rs.code === "number" && Number.isInteger(rs.code) ? rs.code : null,
      successful: typeof rs.successful === "boolean" ? rs.successful : null,
      referenceNumber: text(ref?.referenceNumber, 15),
      entity: text(ref?.entity, 10),
      terminalType: text(ref?.terminalType, 1),
      providerPaymentDateTime: text(ref?.providerPaymentDateTime, 32),
    },
  };
}
