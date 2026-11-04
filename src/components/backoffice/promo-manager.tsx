"use client";

import { useState, type FormEvent } from "react";
import { TicketPercent } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { DURATION_LABELS } from "@/modules/platform-admin/domain/labels";
import { PROMO_DURATIONS, PROMO_PLAN_CODES } from "@/modules/platform-admin/domain/promo";
import { createPromoAction, deactivatePromoAction } from "@/app/backoffice/(staff)/comercial/actions";
import { ReasonAction } from "./reason-action";

/** Criar um código promocional. O servidor volta a validar tudo e a base recusa o que fuja às regras (D-21). */
export function PromoCreateForm({ percents }: { percents: number[] }) {
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState(String(percents[0] ?? ""));
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [maxUses, setMaxUses] = useState("100");
  const [perTenant, setPerTenant] = useState("1");
  const [firstPurchaseOnly, setFirstPurchaseOnly] = useState(true);
  const [plans, setPlans] = useState<string[]>([...PROMO_PLAN_CODES]);
  const [durations, setDurations] = useState<string[]>([...PROMO_DURATIONS]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setDone(null);
    const result = await createPromoAction({ code, percent, validFrom, validUntil, maxUses, maxUsesPerTenant: perTenant, firstPurchaseOnly, planCodes: plans, durations });
    setLoading(false);
    if (!result.ok) return setError(result.error);
    setDone(`Código ${code.trim().toUpperCase()} criado.`);
    setCode("");
  }

  return (
    <GlassCard>
      <SectionHeader
        icon={<TicketPercent className="size-5" />}
        title="Criar um código promocional"
        description="Depois de criado, o código não se edita. Se for preciso mudar alguma coisa, desactive-o e crie outro."
      />
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-3" noValidate>
        <Field label="Código" hint="4 a 32 letras, números ou hífenes.">
          {({ id, describedBy }) => <GlassInput id={id} aria-describedby={describedBy} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" />}
        </Field>
        <Field label="Desconto">
          {({ id }) => (
            <GlassSelect id={id} value={percent} onChange={(e) => setPercent(e.target.value)}>
              {percents.map((p) => (
                <option key={p} value={p}>
                  {p}%
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Usos no total">{({ id }) => <GlassInput id={id} inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />}</Field>
          <Field label="Por empresa">{({ id }) => <GlassInput id={id} inputMode="numeric" value={perTenant} onChange={(e) => setPerTenant(e.target.value)} />}</Field>
        </div>
        <Field label="Primeiro dia">{({ id }) => <GlassInput id={id} type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />}</Field>
        <Field label="Último dia" hint="Vale até ao fim deste dia, hora de Luanda.">
          {({ id, describedBy }) => <GlassInput id={id} type="date" aria-describedby={describedBy} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />}
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-xs font-semibold text-ink">
          <input type="checkbox" checked={firstPurchaseOnly} onChange={(e) => setFirstPurchaseOnly(e.target.checked)} className="size-4 accent-current" />
          Só na primeira compra da empresa
        </label>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-muted">Planos</legend>
          <div className="flex flex-wrap gap-3">
            {PROMO_PLAN_CODES.map((p) => (
              <label key={p} className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <input type="checkbox" checked={plans.includes(p)} onChange={() => setPlans(toggle(plans, p))} className="size-4 accent-current" />
                {p}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-muted">Durações</legend>
          <div className="flex flex-wrap gap-3">
            {PROMO_DURATIONS.map((d) => (
              <label key={d} className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <input type="checkbox" checked={durations.includes(d)} onChange={() => setDurations(toggle(durations, d))} className="size-4 accent-current" />
                {DURATION_LABELS[d]}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink sm:col-span-3">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="rounded-control bg-emerald-50/90 px-3 py-2 text-xs font-semibold text-success-ink sm:col-span-3">
            {done}
          </p>
        )}
        <GlassButton type="submit" variant="accent" loading={loading} className="justify-self-start">
          Criar o código
        </GlassButton>
      </form>
    </GlassCard>
  );
}

export function PromoDeactivate({ id, code }: { id: string; code: string }) {
  return (
    <ReasonAction
      label="Desactivar"
      title={`Desactivar ${code}`}
      confirmLabel="Desactivar"
      danger
      text="O código deixa de ser aceite em pedidos novos. As referências já geradas com ele mantêm o desconto até expirarem. Não dá para voltar a activar."
      run={(reason) => deactivatePromoAction(id, reason)}
    />
  );
}
