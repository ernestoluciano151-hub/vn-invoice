/**
 * Peças do papel A4 no ecrã (factura e recibo), com o desenho «Eco-Suave Corporativa» do PDF
 * (src/modules/documents/pdf/template.ts). As cores vêm de src/lib/design/document-tokens.ts como variáveis
 * CSS (`docCssVariables`), aplicadas no elemento de topo do papel.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { CompanySnapshot } from "@/modules/documents/stored";

export const DRAFT_MARK = "RASCUNHO · SEM VALOR FISCAL";

export const LABEL = "text-[9px] font-semibold uppercase tracking-wider text-(--doc-subtle)";
export const PANEL = "rounded-[4px] border border-(--doc-line) bg-(--doc-panel)";

function companyLines(c: CompanySnapshot): string[] {
  return [
    [c.address, c.municipality, c.province].filter(Boolean).join(", "),
    c.phone ? `Tel.: ${c.phone}` : "",
    c.email ? `Email: ${c.email}` : "",
    c.website ?? "",
  ].filter(Boolean);
}

export function Watermark({ text, cancelled, compact }: { text: string | null; cancelled: boolean; compact?: boolean }) {
  if (!text) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
      <span
        className={cn(
          "-rotate-[28deg] whitespace-nowrap font-display font-extrabold tracking-widest",
          cancelled ? "text-(--doc-watermark-cancelled)" : "text-(--doc-watermark-draft)",
          compact ? "text-2xl" : "text-5xl",
        )}
      >
        {text}
      </span>
    </div>
  );
}

/** QR da AGT de um documento com número da AGT, com o logótipo da AGT por cima do centro (o mesmo do PDF). */
export type PaperAgtQr = { dataUrl: string; logoDataUrl: string | null };

/** Emitente à esquerda; QR da AGT (documentos com número da AGT) e destinatário à direita. */
export function PaperHeader({
  company,
  customerLabel,
  customerName,
  customerAddress,
  compact,
  agtQr,
}: {
  company: CompanySnapshot;
  customerLabel: string;
  customerName: string;
  customerAddress?: string;
  compact?: boolean;
  agtQr?: PaperAgtQr | null;
}) {
  return (
    <header className={cn("relative grid gap-4", compact ? "grid-cols-1" : "grid-cols-12")}>
      <div className={cn("min-w-0", !compact && "col-span-7")}>
        {!compact && company.logoDataUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- imagem local (data URL)
          <img src={company.logoDataUrl} alt="" className="mb-2 max-h-16 max-w-40 object-contain" />
        )}
        <p className={cn("font-display font-bold uppercase leading-tight text-(--doc-ink)", compact ? "text-sm" : "text-base")}>{company.name || "Nome da empresa por preencher"}</p>
        {!compact && companyLines(company).map((l) => <p key={l} className="text-[10.5px] leading-snug text-(--doc-muted)">{l}</p>)}
        <p className="tabular mt-0.5 text-[10.5px] font-semibold text-(--doc-ink)">{company.taxId ? `Contribuinte: ${company.taxId}` : "Contribuinte por preencher"}</p>
      </div>
      <div className={cn("min-w-0", !compact && "col-span-5")}>
        {!compact && agtQr && (
          <div className={cn(PANEL, "mb-2 ml-auto w-fit p-1.5")}>
            <div className="relative size-[104px]">
              {/* eslint-disable-next-line @next/next/no-img-element -- imagem gerada no servidor (data URL) */}
              <img src={agtQr.dataUrl} alt="Código QR de consulta do documento na AGT" className="size-full" />
              {agtQr.logoDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- logótipo da AGT (data URL)
                <img src={agtQr.logoDataUrl} alt="" className="absolute left-1/2 top-1/2 size-[18%] -translate-x-1/2 -translate-y-1/2 object-contain" />
              )}
            </div>
          </div>
        )}
        <div className={cn(PANEL, "px-3 py-2.5")}>
          <p className={LABEL}>{customerLabel}</p>
          <p className="font-display font-semibold leading-snug text-(--doc-ink)">{customerName}</p>
          {!compact && customerAddress && <p className="text-[10.5px] text-(--doc-muted)">{customerAddress}</p>}
        </div>
      </div>
    </header>
  );
}

export function PaperTitle({ title, number, cancelled, cancelledLabel, compact, copyLabel }: { title: string; number: string | null; cancelled: boolean; cancelledLabel: string; compact?: boolean; copyLabel?: string }) {
  return (
    <div className="relative">
      <div className="flex flex-wrap items-end justify-between gap-2 pb-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={cn("font-display font-bold leading-tight text-(--doc-ink)", compact ? "text-base" : "text-xl")}>
            {number ? (
              <>
                {title} n.º <span className="tabular">{number}</span>
              </>
            ) : (
              title
            )}
          </h2>
          {!number && <span className="text-[10px] text-(--doc-subtle)">Número atribuído na emissão</span>}
          {cancelled && <span className="rounded-[4px] border border-(--doc-danger) px-1.5 py-px text-[9px] font-bold uppercase text-(--doc-danger)">{cancelledLabel}</span>}
          {/* Via impressa (Original, Duplicado, Triplicado), pelo N.º de cópias configurado. */}
          {copyLabel && <span className="rounded-[4px] border border-(--doc-line-strong) px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-(--doc-muted)">{copyLabel}</span>}
        </div>
        {!compact && <span className={LABEL}>Moeda: Kwanza (Kz)</span>}
      </div>
      <div className="h-0.5 rounded-full bg-(--doc-line-strong)" />
    </div>
  );
}

/** Quadro de datas e referências: uma linha de rótulos, outra de valores. */
export function MetaTable({ cells }: { cells: readonly [string, ReactNode][] }) {
  return (
    <div className={cn(PANEL, "relative overflow-hidden")}>
      <table className="w-full table-fixed border-collapse text-left">
        <thead>
          <tr className="bg-(--doc-panel-strong)">
            {cells.map(([label]) => (
              <th key={label} scope="col" className={cn(LABEL, "px-3 py-1.5 font-semibold")}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {cells.map(([label, value]) => (
              <td key={label} className="tabular px-3 py-1.5 align-top text-(--doc-ink)">
                {value}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function NotesPanel({ label, lines }: { label: string; lines: readonly ReactNode[] }) {
  const shown = lines.filter((l) => (typeof l === "string" ? l.trim() : Boolean(l)));
  if (!shown.length) return null;
  return (
    <div className={cn(PANEL, "relative px-3 py-2")}>
      <p className={cn(LABEL, "mb-0.5")}>{label}</p>
      {shown.map((l, i) => (
        <p key={i} className="whitespace-pre-wrap text-(--doc-muted)">
          {l}
        </p>
      ))}
    </div>
  );
}

/** Caixa do total: fundo claro e um filete azul à esquerda (economia de tinta). */
export function TotalBox({ label, value, words, compact }: { label: string; value: string; words?: string | null; compact?: boolean }) {
  return (
    <div className="break-inside-avoid">
      <div className="flex items-center justify-between gap-3 rounded-[4px] border-l-[3px] border-(--doc-accent) bg-(--doc-panel-strong) px-3 py-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-(--doc-ink)">{label}</span>
        <span className={cn("tabular whitespace-nowrap font-display font-bold text-(--doc-ink)", compact ? "text-sm" : "text-lg")}>{value}</span>
      </div>
      {!compact && words && <p className="mt-1 text-right text-[10px] italic text-(--doc-muted)">{words}</p>}
    </div>
  );
}

/** Classes da tabela de linhas: cabeçalho claro com filete azul, que o navegador repete em cada página impressa. */
export const TABLE_HEAD_ROW = "border-b-[1.5px] border-(--doc-accent) bg-(--doc-panel-strong) text-[9px] font-bold uppercase tracking-wider text-(--doc-ink)";
export const TABLE_ROW = "break-inside-avoid border-b border-(--doc-line) align-top text-(--doc-ink)";

export function ClosingNotes({ footer, legal }: { footer?: string; legal: string }) {
  if (!footer && !legal) return null;
  return (
    <div className="relative break-inside-avoid">
      {footer && <p className="whitespace-pre-wrap text-[10px] text-(--doc-subtle)">{footer}</p>}
      {legal && <p className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-(--doc-faint)">{legal}</p>}
    </div>
  );
}
