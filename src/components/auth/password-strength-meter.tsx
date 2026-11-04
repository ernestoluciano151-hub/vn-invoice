"use client";

import { cn } from "@/lib/cn";
import { PASSWORD_ADVICE, PASSWORD_STRENGTH_LABEL, passwordStrength, type PasswordStrength } from "@/modules/identity/domain/password-strength";
import { MIN_PASSWORD_LENGTH } from "@/modules/identity/messages";

const LEVEL: Record<PasswordStrength, number> = { weak: 1, strong: 2, secure: 3 };
const BAR: Record<PasswordStrength, string> = { weak: "bg-danger", strong: "bg-warning", secure: "bg-success" };
const INK: Record<PasswordStrength, string> = { weak: "text-danger-ink", strong: "text-warning-ink", secure: "text-success-ink" };

/** Força da senha enquanto se escreve: vermelho (fraca), amarelo (forte) e verde (segura), sempre com o nome. */
export function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return <p className="text-[11px] text-ink-subtle">{PASSWORD_ADVICE}</p>;
  const strength = passwordStrength(password, MIN_PASSWORD_LENGTH);
  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="meter"
        aria-label="Força da senha"
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={LEVEL[strength]}
        aria-valuetext={PASSWORD_STRENGTH_LABEL[strength]}
        className="grid grid-cols-3 gap-1"
      >
        {[1, 2, 3].map((step) => (
          <span key={step} className={cn("h-1.5 rounded-full transition-colors", step <= LEVEL[strength] ? BAR[strength] : "bg-white/60")} />
        ))}
      </div>
      <p aria-live="polite" className="flex flex-wrap justify-between gap-x-3 text-[11px]">
        <span className={cn("font-bold", INK[strength])}>{PASSWORD_STRENGTH_LABEL[strength]}</span>
        {strength !== "secure" && <span className="text-ink-subtle">{PASSWORD_ADVICE}</span>}
      </p>
    </div>
  );
}
