"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { recheckPaymentAction } from "@/app/backoffice/(staff)/pagamentos/actions";

/** Pergunta outra vez à EasyPay. Não marca nada como pago: só a resposta da API activa o plano. */
export function RecheckButton({ attemptId }: { attemptId: string }) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <GlassButton
        size="sm"
        loading={loading}
        onClick={async () => {
          setLoading(true);
          const result = await recheckPaymentAction(attemptId);
          setLoading(false);
          setMessage(result.ok ? result.value : result.error);
        }}
      >
        <RefreshCw aria-hidden className="size-3.5" />
        Reconsultar
      </GlassButton>
      {message && (
        <span role="status" className="max-w-56 text-right text-[11px] text-ink-muted">
          {message}
        </span>
      )}
    </div>
  );
}
