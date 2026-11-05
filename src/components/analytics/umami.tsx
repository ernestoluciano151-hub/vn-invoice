"use client";

import { useEffect } from "react";
import { scrubUrl } from "@/modules/observability/domain/scrub";
import { isPublicPath } from "@/modules/observability/umami-config";

/**
 * Script do Umami (documentação oficial «Tracker configuration»), inserido no browser como o do Turnstile:
 * corre pela CSP com 'strict-dynamic'. Sem query nem fragmento, respeita «Do Not Track», só conta nos
 * endereços de `domains`, e antes de cada envio tira tokens do caminho e da origem (`data-before-send`).
 * Fora das páginas públicas (depois de entrar, sem recarregar) o envio é cancelado: devolver null cancela.
 */
type Props = { scriptUrl: string; websiteId: string; hostUrl: string; domains: string };

type Payload = { url?: string; referrer?: string };
const BEFORE_SEND = "vnUmamiBeforeSend";

declare global {
  interface Window {
    vnUmamiBeforeSend?: (type: string, payload: Payload) => Payload | null;
  }
}

/** O pedido limpo, ou null para o cancelar (fora das páginas públicas). */
function beforeSend(_type: string, payload: Payload): Payload | null {
  // O Umami manda o endereço completo ou só o caminho, conforme a versão: lê-se o caminho dos dois.
  const path = new URL(payload.url ?? window.location.href, window.location.origin).pathname;
  if (!isPublicPath(path) || !isPublicPath(window.location.pathname)) return null;
  return {
    ...payload,
    ...(payload.url ? { url: scrubUrl(payload.url) } : {}),
    ...(payload.referrer ? { referrer: scrubUrl(payload.referrer) } : {}),
  };
}

export function Umami({ scriptUrl, websiteId, hostUrl, domains }: Props) {
  useEffect(() => {
    if (document.querySelector(`script[data-website-id="${websiteId}"]`)) return;
    window[BEFORE_SEND] = beforeSend;
    const script = document.createElement("script");
    script.defer = true;
    script.src = scriptUrl;
    script.dataset.websiteId = websiteId;
    script.dataset.hostUrl = hostUrl;
    script.dataset.domains = domains;
    script.dataset.excludeSearch = "true";
    script.dataset.excludeHash = "true";
    script.dataset.doNotTrack = "true";
    script.dataset.beforeSend = BEFORE_SEND;
    document.head.appendChild(script);
  }, [scriptUrl, websiteId, hostUrl, domains]);
  return null;
}
