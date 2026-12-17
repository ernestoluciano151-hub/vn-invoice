/**
 * Envio de uma notificação push (RFC 8030, cifragem RFC 8291 aes128gcm, identificação VAPID RFC 8292).
 * A biblioteca web-push (guia oficial do Next.js, «Progressive Web Apps») cifra e assina; o pedido sai com
 * fetch, para ter prazo próprio e para os testes o poderem receber sem rede.
 */
import webpush from "web-push";
import type { PushSubscriptionInput } from "./domain/payload.ts";
import type { PushGroup } from "./domain/policy.ts";
import { PUSH_TTL_SECONDS } from "./domain/policy.ts";

export class PushSendError extends Error {
  override name = "PushSendError";
  /** A subscrição já não existe (404/410): apaga-se e não se tenta mais. */
  readonly gone: boolean;
  /** Código HTTP do serviço de push; sem resposta, fica vazio. */
  readonly status: number | null;
  constructor(message: string, gone: boolean, status: number | null = null) {
    super(message);
    this.gone = gone;
    this.status = status;
  }
}

export interface PushSender {
  send(subscription: PushSubscriptionInput, payload: string, group: PushGroup): Promise<void>;
}

export type Vapid = { publicKey: string; privateKey: string; subject: string };

const TIMEOUT_MS = 10_000;

export function createWebPushSender(vapid: Vapid, fetchImpl: typeof fetch = fetch): PushSender {
  return {
    async send(subscription, payload, group) {
      const request = webpush.generateRequestDetails(subscription, payload, {
        vapidDetails: vapid,
        TTL: PUSH_TTL_SECONDS[group],
        contentEncoding: "aes128gcm",
        // «normal» em todos (revisão de 16/12/2026): pela RFC 8030 §5.3, «low» só chega com o dispositivo na
        // corrente ou em Wi-Fi, e num telemóvel com dados móveis e bateria o marketing expirava sem chegar.
        urgency: "normal",
        // Uma nova do mesmo grupo substitui a que ainda não chegou ao dispositivo.
        topic: group,
      });
      let response: Response;
      try {
        response = await fetchImpl(request.endpoint, {
          method: "POST",
          // O web-push devolve alguns cabeçalhos como números (TTL); o fetch quer texto.
          headers: Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name, String(value)])),
          body: new Uint8Array(request.body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        throw new PushSendError(`sem resposta do serviço de push (${error instanceof Error ? error.name : "erro"})`, false);
      }
      if (response.status === 404 || response.status === 410) throw new PushSendError(`subscrição expirada (${response.status})`, true, response.status);
      if (!response.ok) throw new PushSendError(`serviço de push respondeu ${response.status}`, false, response.status);
    },
  };
}
