"use client";

import type { SupportIdentity } from "@/modules/support/domain/identity";

/**
 * Ligação ao SDK do widget do Chatwoot, segundo o guia oficial «How to send additional user information
 * to Chatwoot using SDK»: chatwootSettings antes do script, chatwootSDK.run, e setUser com
 * identifier_hash e setCustomAttributes depois do evento chatwoot:ready.
 */
type ChatwootApi = {
  hasLoaded?: boolean;
  setUser(identifier: string, user: { name?: string; identifier_hash?: string }): void;
  setCustomAttributes(attributes: Record<string, string>): void;
  setLocale(locale: string): void;
  toggle(state?: "open" | "close"): void;
  toggleBubbleVisibility(state: "show" | "hide"): void;
  reset(): void;
};

declare global {
  interface Window {
    $chatwoot?: ChatwootApi;
    chatwootSDK?: { run(options: { websiteToken: string; baseUrl: string }): void };
    chatwootSettings?: Record<string, unknown>;
  }
}

export type ChatState = "loading" | "ready" | "error";

const SCRIPT_ID = "chatwoot-sdk";
const LOAD_TIMEOUT_MS = 15_000;

/** Carrega o widget (uma vez por página), identifica a pessoa e devolve uma função que o esconde. */
export function startChatwoot(
  options: { baseUrl: string; websiteToken: string; identity: SupportIdentity },
  onState: (state: ChatState) => void,
): () => void {
  let settled = false;
  let timer = 0;
  const settle = (state: ChatState) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    onState(state);
  };

  const identify = () => {
    const api = window.$chatwoot;
    if (!api) return settle("error");
    api.setUser(options.identity.identifier, {
      name: options.identity.name,
      identifier_hash: options.identity.identifierHash,
    });
    api.setCustomAttributes(options.identity.attributes);
    api.toggleBubbleVisibility("show");
    settle("ready");
  };
  const onError = () => settle("error");

  window.addEventListener("chatwoot:ready", identify);
  window.addEventListener("chatwoot:error", onError);
  timer = window.setTimeout(() => settle("error"), LOAD_TIMEOUT_MS);

  if (window.$chatwoot?.hasLoaded) {
    identify();
  } else if (!document.getElementById(SCRIPT_ID)) {
    window.chatwootSettings = {
      hideMessageBubble: false,
      position: "right",
      locale: "pt",
      type: "standard",
      darkMode: "light",
      launcherTitle: "Fale connosco",
    };
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = `${options.baseUrl}/packs/js/sdk.js`;
    script.async = true;
    script.onload = () => {
      if (!window.chatwootSDK) return settle("error");
      window.chatwootSDK.run({ websiteToken: options.websiteToken, baseUrl: options.baseUrl });
    };
    script.onerror = onError;
    document.body.appendChild(script);
  }

  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("chatwoot:ready", identify);
    window.removeEventListener("chatwoot:error", onError);
    // O widget só aparece na página de ajuda: ao sair dela, fecha e esconde-se.
    window.$chatwoot?.toggle("close");
    window.$chatwoot?.toggleBubbleVisibility("hide");
  };
}

export function openChat() {
  window.$chatwoot?.toggle("open");
}

/** Ao terminar a sessão: a conversa e a identidade não ficam no browser para a pessoa seguinte. */
export function resetChat() {
  try {
    window.$chatwoot?.reset();
  } catch {
    // Sem widget carregado não há nada a limpar.
  }
}
