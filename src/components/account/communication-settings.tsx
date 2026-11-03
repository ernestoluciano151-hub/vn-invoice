"use client";

import { useState } from "react";
import { AlertTriangle, Mail } from "lucide-react";
import { updateCommunicationPreferences } from "@/app/app/conta/actions";
import { GlassButton } from "@/components/ui/button";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { useToast } from "@/components/ui/toast";
import { CONSENT_NOTICE, CONSENT_PURPOSES, CONSENT_TEXTS, type ConsentPurpose, type EffectiveConsents } from "@/modules/communications/domain/consent";

export function CommunicationSettings({ choices: initial, needsRenewal }: EffectiveConsents) {
  const [saved, setSaved] = useState(initial);
  const [choices, setChoices] = useState(initial);
  const [renew, setRenew] = useState<ConsentPurpose[]>(needsRenewal);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const changed = CONSENT_PURPOSES.some((p) => choices[p] !== saved[p]);

  async function save() {
    setBusy(true);
    const ok = await updateCommunicationPreferences(choices).catch(() => false);
    setBusy(false);
    if (!ok) return toast({ tone: "error", title: "Não foi possível guardar", description: "Tente de novo dentro de momentos." });
    setSaved(choices);
    setRenew([]);
    toast({ tone: "success", title: "Escolhas guardadas" });
  }

  return (
    <GlassCard>
      <SectionHeader
        icon={<Mail className="size-5" />}
        title="Comunicações"
        description={CONSENT_NOTICE}
      />
      <div className="mt-5 flex flex-col gap-3">
        {renew.length > 0 && (
          <p role="status" className="flex items-start gap-1.5 rounded-control bg-warning/15 p-3 text-xs font-semibold leading-relaxed text-warning-ink">
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            Mudámos o texto {renew.length > 1 ? "destas autorizações" : "desta autorização"}. Enquanto não a voltar a marcar, não lhe enviamos estes emails. Se quiser continuar a recebê-los, marque de novo e guarde.
          </p>
        )}
        {CONSENT_PURPOSES.map((purpose) => (
          <label key={purpose} className="flex items-start gap-2 text-sm text-ink-muted">
            <input
              type="checkbox"
              checked={choices[purpose]}
              onChange={(e) => setChoices((c) => ({ ...c, [purpose]: e.target.checked }))}
              className="mt-0.5 size-4 accent-blue-600"
            />
            <span>
              {CONSENT_TEXTS[purpose]}
              {renew.includes(purpose) && <span className="ml-1 font-semibold text-warning-ink">(texto novo, por confirmar)</span>}
            </span>
          </label>
        ))}
        <GlassButton variant="accent" className="self-start" onClick={save} loading={busy} disabled={!changed}>
          Guardar escolhas
        </GlassButton>
      </div>
    </GlassCard>
  );
}
