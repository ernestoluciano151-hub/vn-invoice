"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy } from "lucide-react";
import { grantSupportAccess, loadSupportAccess, revokeSupportAccess, type SupportAccessView } from "@/app/app/(workspace)/settings/support-access-actions";
import { GlassButton } from "@/components/ui/button";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { ConfirmDialog } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";

const TIME = new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

/**
 * Acesso assistido (D-07): a empresa deixa a equipa do VN INVOICE ver os documentos, só em leitura, durante 1
 * hora, e vê aqui tudo o que a equipa abriu. Ninguém da equipa entra como cliente nem altera nada.
 */
export function SupportAccessCard() {
  const toast = useToast();
  const [view, setView] = useState<SupportAccessView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const result = await loadSupportAccess();
    if (result.ok) {
      setView(result.value);
      setError(null);
    } else setError(result.error);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadSupportAccess().then((result) => {
      if (cancelled) return;
      if (result.ok) setView(result.value);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function grant() {
    setBusy(true);
    const result = await grantSupportAccess();
    setBusy(false);
    setConfirming(false);
    if (!result.ok) return toast({ tone: "error", title: "Não foi possível concluir", description: result.error });
    toast({ tone: "success", title: `Acesso autorizado até às ${TIME.format(new Date(result.value.expiresAt))}` });
    await reload();
  }

  async function revoke() {
    setBusy(true);
    const result = await revokeSupportAccess();
    setBusy(false);
    if (!result.ok) return toast({ tone: "error", title: "Não foi possível concluir", description: result.error });
    toast({ tone: "success", title: "Acesso do suporte terminado" });
    await reload();
  }

  return (
    <GlassCard className="mt-5">
      <SectionHeader
        icon={<LifeBuoy className="size-5" />}
        title="Acesso do suporte"
        description="Se pedir ajuda, pode deixar a nossa equipa ver os seus documentos durante 1 hora, só para consulta. Ninguém altera nada nem entra com a sua conta, e tudo o que for aberto aparece aqui."
      />
      {error && <p className="mt-3 text-xs font-semibold text-danger-ink">{error}</p>}
      {view && (
        <div className="mt-4 flex flex-col gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {view.active ? (
              <>
                <StatusBadge tone="info">Autorizado até às {TIME.format(new Date(view.active.expiresAt))}</StatusBadge>
                {view.canManage && (
                  <GlassButton size="sm" variant="danger" loading={busy} onClick={revoke}>
                    Terminar agora
                  </GlassButton>
                )}
              </>
            ) : (
              <>
                <StatusBadge tone="neutral">Sem acesso</StatusBadge>
                {view.canManage && (
                  <GlassButton size="sm" variant="accent" onClick={() => setConfirming(true)}>
                    Autorizar durante 1 hora
                  </GlassButton>
                )}
              </>
            )}
            {!view.canManage && <span className="text-ink-subtle">Só o proprietário ou um administrador pode autorizar.</span>}
          </div>

          <div>
            <p className="mb-2 font-semibold text-ink">O que a equipa abriu</p>
            {view.views.length ? (
              <ul className="flex flex-col gap-1">
                {view.views.map((v) => (
                  <li key={v.id} className="flex flex-wrap justify-between gap-2">
                    <span className="text-ink">
                      {v.who} · {v.what}
                    </span>
                    <span className="text-ink-subtle">{DATE_TIME.format(new Date(v.at))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-subtle">A equipa ainda não abriu nada da sua empresa.</p>
            )}
          </div>

          {view.grants.length > 0 && (
            <div>
              <p className="mb-2 font-semibold text-ink">Autorizações</p>
              <ul className="flex flex-col gap-1">
                {view.grants.map((g) => (
                  <li key={g.id} className="flex flex-wrap justify-between gap-2">
                    <span className="text-ink">
                      {DATE_TIME.format(new Date(g.grantedAt))} por {g.grantedBy}
                    </span>
                    <span className="text-ink-subtle">
                      {g.active ? `até às ${TIME.format(new Date(g.expiresAt))}` : g.revokedAt ? `terminada por ${g.revokedBy} às ${TIME.format(new Date(g.revokedAt))}` : "terminou ao fim de 1 hora"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={grant}
        loading={busy}
        title="Autorizar o acesso do suporte?"
        description="Durante 1 hora, a equipa do VN INVOICE pode ver os seus documentos, sem os alterar. Pode terminar antes, aqui mesmo."
        confirmLabel="Autorizar"
      />
    </GlassCard>
  );
}
