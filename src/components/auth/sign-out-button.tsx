"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { authClient } from "@/modules/identity/auth-client";
import { resetChat } from "@/components/support/chatwoot";

/** Termina a sessão no servidor e volta à página de entrada. */
export function SignOutButton({ className, label = "Terminar sessão" }: { className?: string; label?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setLoading(true);
    setFailed(false);
    const { error } = await authClient.signOut();
    if (error) {
      setLoading(false);
      return setFailed(true);
    }
    resetChat();
    router.replace("/entrar");
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={signOut}
        disabled={loading}
        className={cn("focus-ring inline-flex items-center gap-2 font-semibold disabled:opacity-60", className)}
      >
        <LogOut aria-hidden className="size-4" />
        {loading ? "A terminar a sessão…" : label}
      </button>
      {failed && (
        <p role="alert" className="mt-2 text-[11px] text-danger">
          Não foi possível terminar a sessão. Tente outra vez.
        </p>
      )}
    </>
  );
}
