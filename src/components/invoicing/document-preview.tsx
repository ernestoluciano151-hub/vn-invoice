"use client";

import { FileText, Printer, ShieldAlert } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { DocumentPaper, type DocumentPaperData } from "@/components/documents/document-paper";
import { PrintablePaper } from "@/components/documents/printable-paper";
import type { CopyLabel } from "@/modules/documents/domain/print-copies";

export function DocumentPreviewCard({ data, onOpen }: { data: DocumentPaperData; onOpen: () => void }) {
  return (
    <section aria-labelledby="preview-title" className="glass glass-specular flex flex-col gap-3 rounded-glass p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="preview-title" className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-ink-muted">
          <FileText aria-hidden className="size-4 text-primary" />
          Pré-visualização do documento
        </h2>
        <button type="button" onClick={onOpen} className="focus-ring glass-subtle rounded-full px-2.5 py-0.5 text-[10px] font-bold text-ink-muted hover:bg-white/80">
          A4 · abrir
        </button>
      </div>
      <DocumentPaper data={data} compact />
      <p className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-ink-subtle">
        <ShieldAlert aria-hidden className="size-3.5 text-warning" />
        O número só é atribuído quando o documento é emitido.
      </p>
    </section>
  );
}

/** `copies`: as vias da impressão (N.º de cópias do cliente ou da empresa). */
export function DocumentPreviewModal({ open, onClose, data, copies }: { open: boolean; onClose: () => void; data: DocumentPaperData; copies: readonly CopyLabel[] }) {
  return (
    <GlassModal
      open={open}
      onClose={onClose}
      size="lg"
      title="Pré-visualização A4"
      description="É assim que o documento vai sair, com os dados que escreveu."
      footer={
        <>
          <GlassButton onClick={onClose}>Fechar</GlassButton>
          <GlassButton variant="dark" onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" />
            Imprimir
          </GlassButton>
        </>
      }
    >
      <div className="mx-auto max-w-[680px]">
        <PrintablePaper copies={copies} render={(copy) => <DocumentPaper data={data} copyLabel={copy} />} />
      </div>
    </GlassModal>
  );
}
