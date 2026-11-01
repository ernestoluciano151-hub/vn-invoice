"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, CircleHelp } from "lucide-react";
import { GlassModal } from "./modal";
import { GlassButton } from "./button";

export type FaqItem = { question: string; answer: ReactNode };

/** Botão "?" ao lado do título que abre as dúvidas frequentes da página. */
export function FaqButton({ items, title = "Dúvidas frequentes" }: { items: readonly FaqItem[]; title?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GlassButton
        size="icon"
        onClick={() => setOpen(true)}
        aria-label={title}
        aria-haspopup="dialog"
        title={title}
        className="size-8 rounded-full"
      >
        <CircleHelp aria-hidden className="size-4" />
      </GlassButton>
      <GlassModal
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={title}
        footer={<GlassButton onClick={() => setOpen(false)}>Fechar</GlassButton>}
      >
        <div className="flex flex-col gap-1">
          {items.map((item) => (
            <details key={item.question} className="group rounded-control px-3 py-2 open:bg-white/60">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-semibold text-ink sm:text-xs [&::-webkit-details-marker]:hidden">
                {item.question}
                <ChevronDown aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-faint transition-transform group-open:rotate-180" />
              </summary>
              <div className="pt-2 text-sm leading-relaxed text-ink-muted sm:text-xs">{item.answer}</div>
            </details>
          ))}
        </div>
      </GlassModal>
    </>
  );
}
