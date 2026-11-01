import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Indicador simples: rótulo, número e uma linha de contexto. O número fica na
 * cor do texto; o alerta (quando existe) leva ícone e texto, nunca só cor.
 */
export function StatTile({
  label,
  value,
  hint,
  tone,
  action,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: "danger" | "warning";
  action?: ReactNode;
}) {
  return (
    <section aria-label={label} className="glass glass-specular flex flex-col gap-1.5 rounded-glass p-5">
      <h2 className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">{label}</h2>
      <p className="tabular font-display text-2xl font-extrabold leading-tight text-ink">{value}</p>
      {hint && (
        <p className={cn("flex items-start gap-1.5 text-xs", tone === "danger" ? "font-semibold text-danger-ink" : tone === "warning" ? "font-semibold text-warning-ink" : "text-ink-subtle")}>
          {tone && <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />}
          <span>{hint}</span>
        </p>
      )}
      {action && <div className="mt-auto pt-2">{action}</div>}
    </section>
  );
}
