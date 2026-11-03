"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Cloudflare Turnstile no browser (renderização explícita, documentação oficial).
 * O token é de uso único: depois de cada envio o widget é reposto. A validação é sempre do servidor.
 */
type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile_script"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export type CaptchaConfig = { siteKey: string } | null;

export function useCaptcha(config: CaptchaConfig) {
  const siteKey = config?.siteKey ?? null;
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "light",
          size: "flexible",
          callback: (value: string) => {
            setFailed(false);
            setToken(value);
          },
          "error-callback": () => {
            setToken(null);
            setFailed(true);
          },
          "expired-callback": () => setToken(null),
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey]);

  const reset = useCallback(() => {
    setToken(null);
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, []);

  const element = siteKey ? (
    <div>
      <div ref={containerRef} className="min-h-[65px]" />
      {failed && (
        <p role="alert" className="mt-1 text-[11px] text-danger-ink">
          A verificação de segurança não carregou. Verifique a ligação à internet e recarregue a página.
        </p>
      )}
    </div>
  ) : null;

  return {
    element,
    /** Ligado e ainda sem token: o formulário espera. */
    waiting: Boolean(siteKey) && !token,
    fetchOptions: token ? { headers: { "x-captcha-response": token } } : undefined,
    reset,
  };
}
