"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ScanSearch } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { VAT_REGIMES } from "@/modules/company/types";
import { isActiveTaxpayer, isLookupableTaxId, matchVatRegime, normalizeTaxId } from "@/modules/taxpayer-lookup/domain/suggest";
import type { TaxpayerInfo, TaxpayerLookup } from "@/modules/taxpayer-lookup/types";

type State = { status: "idle" } | { status: "loading" } | { status: "found"; taxpayer: TaxpayerInfo } | { status: "error"; message: string };

/**
 * Botão "Preencher pelo NIF" e o resultado da consulta no Portal do Contribuinte
 * (feita pelo servidor em /api/taxpayer-lookup). Só preenche o que o portal
 * devolve; o resto continua a ser escrito pelo utilizador.
 */
export function NifLookup({
  taxId,
  onFound,
  showVatRegime = false,
  className,
}: {
  taxId: string;
  onFound: (taxpayer: TaxpayerInfo) => void;
  /** Dados da empresa: mostra o regime de IVA que aparece no portal. */
  showVatRegime?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<State>({ status: "idle" });
  const requestId = useRef(0);
  const canLookup = isLookupableTaxId(taxId);

  async function lookup() {
    const id = ++requestId.current;
    setState({ status: "loading" });
    let next: State;
    try {
      const res = await fetch("/api/taxpayer-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taxId }),
        cache: "no-store",
      });
      const body = (await res.json()) as TaxpayerLookup;
      next = body.ok ? { status: "found", taxpayer: body.taxpayer } : { status: "error", message: body.reason };
    } catch {
      next = { status: "error", message: "Não foi possível fazer a consulta agora. Preencha os dados à mão." };
    }
    if (id !== requestId.current) return;
    setState(next);
    if (next.status === "found") onFound(next.taxpayer);
  }

  // O resultado deixa de se aplicar quando o NIF escrito muda.
  const found = state.status === "found" && state.taxpayer.taxId === normalizeTaxId(taxId) ? state.taxpayer : null;
  const error = state.status === "error" ? state.message : null;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <GlassButton size="sm" onClick={lookup} loading={state.status === "loading"} disabled={!canLookup} className="self-start">
        {state.status !== "loading" && <ScanSearch aria-hidden className="size-3.5" />}
        Preencher pelo NIF
      </GlassButton>
      <div aria-live="polite">
        {found && <FoundNotice taxpayer={found} showVatRegime={showVatRegime} />}
        {error && (
          <p className="flex items-start gap-1.5 rounded-control bg-warning/15 p-3 text-[11px] font-semibold leading-relaxed text-warning-ink">
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function FoundNotice({ taxpayer, showVatRegime }: { taxpayer: TaxpayerInfo; showVatRegime: boolean }) {
  const active = isActiveTaxpayer(taxpayer.status);
  const regime = matchVatRegime(taxpayer.vatRegime);
  const regimeLabel = VAT_REGIMES.find((r) => r.id === regime)?.label;
  return (
    <div className="glass-subtle flex flex-col gap-1 rounded-control p-3 text-[11px] leading-relaxed text-ink-muted">
      <span className="flex items-start gap-1.5 font-semibold text-ink">
        <CheckCircle2 aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-ink" />
        Encontrámos {taxpayer.name} no Portal do Contribuinte e preenchemos o nome.
      </span>
      {!active && taxpayer.status && (
        <span className="font-semibold text-warning-ink">O portal indica que este contribuinte está {taxpayer.status.toLowerCase()}.</span>
      )}
      {showVatRegime && taxpayer.vatRegime && (
        <span>
          Regime de IVA no portal: <strong className="text-ink">{taxpayer.vatRegime}</strong>.{" "}
          {regimeLabel ? `Seleccionámos ${regimeLabel}, confirme se está certo.` : "Escolha o regime que corresponde ao da sua empresa."}
        </span>
      )}
      <span>A morada e os contactos não vêm do portal, por isso tem de os escrever.</span>
    </div>
  );
}
