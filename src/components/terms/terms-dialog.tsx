"use client";

import { useState } from "react";
import { GlassButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { TERMS_UPDATED_AT } from "@/modules/terms/domain/terms";
import { TermsText } from "./terms-text";

/**
 * Link que abre os Termos e Condições numa janela por cima da página (D-23), para ler sem sair do registo nem
 * perder o que já foi escrito. Fechar a janela não marca a caixa: a aceitação é sempre da própria pessoa.
 */
export function TermsDialogLink({ label = "Ler os Termos e Condições" }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="font-bold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
      >
        {label}
      </button>
      <GlassModal
        open={open}
        onClose={() => setOpen(false)}
        title="Termos e Condições"
        description={`Versão de ${TERMS_UPDATED_AT}`}
        size="lg"
        footer={<GlassButton onClick={() => setOpen(false)}>Fechar</GlassButton>}
      >
        <TermsText hideVersion />
      </GlassModal>
    </>
  );
}
