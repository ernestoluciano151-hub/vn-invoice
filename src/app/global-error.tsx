"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/**
 * Último recurso quando o próprio layout falha (guia oficial do Next.js 16, «Error Handling»: substitui o
 * layout, por isso traz o seu html e body e estilos próprios). Envia o erro ao Sentry, já limpo, quando está
 * ligado (guia oficial do @sentry/nextjs).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="pt-AO">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#0b1120", color: "#e2e8f0", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>Algo correu mal do nosso lado</h1>
          <p style={{ margin: "0 0 20px", lineHeight: 1.5, color: "#94a3b8" }}>
            Tente outra vez dentro de momentos. Se continuar a acontecer, fale connosco.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ padding: "10px 18px", borderRadius: 10, border: 0, background: "#2563eb", color: "#fff", fontSize: 15, cursor: "pointer" }}
          >
            Tentar outra vez
          </button>
        </main>
      </body>
    </html>
  );
}
