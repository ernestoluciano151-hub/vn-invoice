import Link from "next/link";
import { LogIn } from "lucide-react";
import type { ReactNode } from "react";
import { GlassLinkButton } from "@/components/ui/button";

/**
 * Aviso de que o email ou o NIF já têm conta (D-26), com o caminho directo para entrar nela. `action` substitui
 * o botão quando é preciso sair primeiro da sessão actual (ao criar a empresa).
 */
export function ExistingAccountNotice({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-control border border-warning/40 bg-warning/15 p-3">
      <p className="text-xs font-semibold leading-relaxed text-warning-ink">{message} Se a conta é sua, entre nela.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {action ?? (
          <GlassLinkButton href="/entrar" variant="accent" size="sm">
            <LogIn aria-hidden className="size-3.5" />
            Entrar na conta existente
          </GlassLinkButton>
        )}
        <Link href="/recuperar-senha" className="text-xs font-bold text-primary hover:underline">
          Não sabe a senha?
        </Link>
      </div>
    </div>
  );
}
