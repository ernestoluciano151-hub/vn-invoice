"use client";

import { useEffect } from "react";
import { scrubUrl } from "@/modules/observability/domain/scrub";

/**
 * Script do Umami (documentação oficial «Tracker configuration»), inserido no browser como o do Turnstile:
 * corre pela CSP com 'strict-dynamic'. Sem query nem fragmento, respeita «Do Not Track», só conta nos
 * endereços de `domains`, e antes de cada envio tira tokens do caminho e da origem (`data-before-send`).
 */
type Props = { scriptUrl: string; websiteId: string; hostUrl: string; domains: string };

type Payload = { url?: string; referrer?: string };
const BEFORE_SEND = "vnUmamiBeforeSend";

declare global {
  interface Window {
    vnUmamiBeforeSend?: (type: string, payload: Payload) => Payload;
  }
}

export function Umami({ scriptUrl, websiteId, hostUrl, domains }: Props) {
  useEffect(() => {
    if (document.querySelector(`script[data-website-id="${websiteId}"]`)) return;
    window[BEFORE_SEND] = (_type, payload) => ({
      ...payload,
      ...(payload.url ? { url: scrubUrl(payload.url) } : {}),
      ...(payload.referrer ? { referrer: scrubUrl(payload.referrer) } : {}),
    });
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
