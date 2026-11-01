"use client";

import { useState } from "react";
import { BookOpen, Info, ListOrdered, Plus, Trash2 } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { DemoBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import type { CatalogItem } from "@/modules/products/types";
import type { DraftLine } from "@/modules/invoicing/domain/draft";
import type { LineResult } from "@/modules/invoicing/domain/calculate";
import type { LineErrors } from "@/modules/invoicing/domain/validate";
import { formatMoney } from "@/modules/invoicing/domain/money";
import type { TaxRate } from "@/modules/invoicing/config/tax-rates";

type Props = {
  lines: DraftLine[];
  results: LineResult[];
  lineErrors: Record<string, LineErrors>;
  showErrors: boolean;
  taxRates: readonly TaxRate[];
  fiscalConfigured: boolean;
  catalog: CatalogItem[];
  onUpdate: (key: string, patch: Partial<Omit<DraftLine, "key">>) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
  onImport: (items: CatalogItem[]) => void;
  listError?: string;
};

const NUM = "glass-input tabular w-full rounded-xl px-2 py-1.5 text-right text-sm font-semibold sm:text-xs min-h-9";

function NumberCell({
  id,
  value,
  onChange,
  label,
  error,
  className,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
  error?: string;
  className?: string;
}) {
  const errId = `${id}-err`;
  return (
    <>
      <input
        id={id}
        inputMode="decimal"
        aria-label={label}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errId : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(NUM, className)}
      />
      {error && (
        <span id={errId} className="mt-1 block text-right text-[10.5px] font-semibold normal-case leading-tight tracking-normal text-danger-ink">
          {error}
        </span>
      )}
    </>
  );
}

function TaxSelect({ value, onChange, rates, label }: { value: string; onChange: (v: string) => void; rates: readonly TaxRate[]; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="glass-input min-h-9 w-full cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-medium"
    >
      {rates.map((r) => (
        <option key={r.id} value={r.id} disabled={!r.confirmed}>
          {r.kind === "none" ? "Sem imposto" : r.label}
        </option>
      ))}
    </select>
  );
}

export function LinesSection(props: Props) {
  const { lines, results, lineErrors, showErrors, taxRates, onUpdate, onRemove } = props;
  const [catalogOpen, setCatalogOpen] = useState(false);
  const errs = (key: string): LineErrors => (showErrors ? lineErrors[key] ?? {} : {});

  return (
    <GlassCard aria-labelledby="lines-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="lines-title"
        tone="cyan"
        icon={<ListOrdered className="size-5" />}
        title="Linhas de facturação"
        description="Produtos e serviços com quantidades, preços e taxas configuradas"
        action={
          <GlassButton onClick={() => setCatalogOpen(true)}>
            <BookOpen aria-hidden className="size-4 text-primary" />
            Importar do catálogo
          </GlassButton>
        }
      />

      {!props.fiscalConfigured && (
        <p className="flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-[11px] leading-relaxed text-warning-ink">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Regime fiscal por configurar: nenhuma taxa de imposto está confirmada, por isso não é calculado imposto.
          As taxas serão activadas depois de validadas (registo de conformidade, P-LEG-03).
        </p>
      )}

      {/* Desktop / tablet: tabela */}
      <div className="hidden overflow-x-auto rounded-control border border-white/80 bg-white/35 md:block">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <caption className="sr-only">Linhas do documento</caption>
          <thead>
            <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              <th scope="col" className="min-w-[11rem] px-3 py-2.5">Artigo / descrição</th>
              <th scope="col" className="w-16 px-1.5 py-2.5 text-right">Qtd</th>
              <th scope="col" className="w-28 px-1.5 py-2.5 text-right">P. unit. (Kz)</th>
              <th scope="col" className="w-16 px-1.5 py-2.5 text-right">Desc. %</th>
              <th scope="col" className="w-24 px-1.5 py-2.5">Imposto</th>
              <th scope="col" className="w-28 px-2 py-2.5 text-right">Total líq.</th>
              <th scope="col" className="w-10 px-2 py-2.5"><span className="sr-only">Acções</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/60 text-xs">
            {lines.map((line, i) => {
              const e = errs(line.key);
              const n = i + 1;
              return (
                <tr key={line.key} className="align-top transition-colors hover:bg-white/50">
                  <td className="px-3 py-3">
                    <input
                      aria-label={`Descrição da linha ${n}`}
                      aria-invalid={Boolean(e.description) || undefined}
                      value={line.description}
                      onChange={(ev) => onUpdate(line.key, { description: ev.target.value })}
                      placeholder="Descrição do produto ou serviço"
                      maxLength={200}
                      className={cn(
                        "focus-ring w-full rounded-lg bg-transparent px-1 py-1 font-display text-sm font-bold text-ink placeholder:font-sans placeholder:font-medium placeholder:text-ink-faint focus:bg-white/80",
                        e.description && "ring-1 ring-danger",
                      )}
                    />
                    <span className="block px-1 text-[11px] text-ink-faint">
                      {line.code ? `${line.code} · ${line.unit}` : "Linha livre — sem produto do catálogo"}
                    </span>
                    {e.description && <span className="block px-1 text-[11px] font-semibold text-danger-ink">{e.description}</span>}
                  </td>
                  <td className="px-1.5 py-3">
                    <NumberCell id={`${line.key}-qty-d`} label={`Quantidade da linha ${n}`} value={line.quantity} error={e.quantity} onChange={(v) => onUpdate(line.key, { quantity: v })} />
                  </td>
                  <td className="px-1.5 py-3">
                    <NumberCell id={`${line.key}-price-d`} label={`Preço unitário da linha ${n}`} value={line.unitPrice} error={e.unitPrice} onChange={(v) => onUpdate(line.key, { unitPrice: v })} />
                  </td>
                  <td className="px-1.5 py-3">
                    <NumberCell
                      id={`${line.key}-disc-d`}
                      label={`Desconto percentual da linha ${n}`}
                      value={line.discountPercent}
                      error={e.discountPercent}
                      onChange={(v) => onUpdate(line.key, { discountPercent: v })}
                      className={line.discountPercent && line.discountPercent !== "0" ? "text-danger-ink" : undefined}
                    />
                  </td>
                  <td className="px-1.5 py-3">
                    <TaxSelect label={`Imposto da linha ${n}`} rates={taxRates} value={line.taxRateId} onChange={(v) => onUpdate(line.key, { taxRateId: v })} />
                  </td>
                  <td className="tabular whitespace-nowrap px-2 py-3 pt-4 text-right font-bold text-ink">{formatMoney(results[i]?.base ?? "0")}</td>
                  <td className="px-2 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => onRemove(line.key)}
                      aria-label={`Remover linha ${n}`}
                      className="focus-ring rounded-lg p-1.5 text-ink-faint transition-colors hover:bg-red-50 hover:text-danger"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile: cartões */}
      <ul className="flex flex-col gap-3 md:hidden" aria-label="Linhas do documento">
        {lines.map((line, i) => {
          const e = errs(line.key);
          const n = i + 1;
          return (
            <li key={line.key} className="glass-subtle flex flex-col gap-3 rounded-control bg-white/40 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">Linha {n}</span>
                <button
                  type="button"
                  onClick={() => onRemove(line.key)}
                  aria-label={`Remover linha ${n}`}
                  className="focus-ring -m-1 rounded-lg p-2 text-ink-faint hover:text-danger"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div>
                <input
                  aria-label={`Descrição da linha ${n}`}
                  aria-invalid={Boolean(e.description) || undefined}
                  value={line.description}
                  onChange={(ev) => onUpdate(line.key, { description: ev.target.value })}
                  placeholder="Descrição do produto ou serviço"
                  maxLength={200}
                  className="glass-input min-h-11 w-full rounded-xl px-3 py-2 text-sm font-semibold"
                />
                {e.description && <span className="mt-1 block text-[11px] font-semibold text-danger-ink">{e.description}</span>}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                  Qtd
                  <NumberCell id={`${line.key}-qty-m`} label={`Quantidade da linha ${n}`} value={line.quantity} error={e.quantity} onChange={(v) => onUpdate(line.key, { quantity: v })} className="min-h-11" />
                </label>
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                  Preço (Kz)
                  <NumberCell id={`${line.key}-price-m`} label={`Preço unitário da linha ${n}`} value={line.unitPrice} error={e.unitPrice} onChange={(v) => onUpdate(line.key, { unitPrice: v })} className="min-h-11" />
                </label>
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                  Desc. %
                  <NumberCell id={`${line.key}-disc-m`} label={`Desconto da linha ${n}`} value={line.discountPercent} error={e.discountPercent} onChange={(v) => onUpdate(line.key, { discountPercent: v })} className="min-h-11" />
                </label>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="w-40">
                  <TaxSelect label={`Imposto da linha ${n}`} rates={taxRates} value={line.taxRateId} onChange={(v) => onUpdate(line.key, { taxRateId: v })} />
                </div>
                <span className="tabular text-sm font-bold text-ink">{formatMoney(results[i]?.base ?? "0")}</span>
              </div>
            </li>
          );
        })}
      </ul>

      {props.listError && lines.length === 0 && (
        <p role="alert" className="text-xs font-semibold text-danger-ink">
          {props.listError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <GlassButton onClick={props.onAdd}>
          <Plus aria-hidden className="size-4 text-primary" />
          Adicionar linha
        </GlassButton>
        <span className="text-[11px] text-ink-faint">Descontos globais e encargos: por implementar.</span>
      </div>

      <CatalogModal
        open={catalogOpen}
        catalog={props.catalog}
        onClose={() => setCatalogOpen(false)}
        onImport={(items) => {
          props.onImport(items);
          setCatalogOpen(false);
        }}
      />
    </GlassCard>
  );
}

function CatalogModal({
  open,
  catalog,
  onClose,
  onImport,
}: {
  open: boolean;
  catalog: CatalogItem[];
  onClose: () => void;
  onImport: (items: CatalogItem[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <GlassModal
      open={open}
      onClose={() => {
        setSelected(new Set());
        onClose();
      }}
      title="Importar do catálogo"
      description={
        <span className="inline-flex items-center gap-2">
          Catálogo de demonstração <DemoBadge />
        </span>
      }
      footer={
        <>
          <GlassButton onClick={onClose}>Cancelar</GlassButton>
          <GlassButton
            variant="accent"
            disabled={selected.size === 0}
            onClick={() => {
              onImport(catalog.filter((c) => selected.has(c.id)));
              setSelected(new Set());
            }}
          >
            Importar {selected.size > 0 ? `(${selected.size})` : ""}
          </GlassButton>
        </>
      }
    >
      <ul className="flex flex-col gap-2">
        {catalog.map((item) => (
          <li key={item.id}>
            <label className="glass-subtle flex cursor-pointer items-center gap-3 rounded-control p-3 hover:bg-white/70">
              <input
                type="checkbox"
                checked={selected.has(item.id)}
                onChange={() => toggle(item.id)}
                className="size-4 accent-[var(--vn-primary)]"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{item.name}</span>
                <span className="text-[11px] text-ink-subtle">
                  {item.code} · {item.type === "service" ? "Serviço" : "Produto"} · por {item.unit}
                </span>
              </span>
              <span className="tabular text-xs font-bold">{formatMoney(item.unitPrice)}</span>
            </label>
          </li>
        ))}
      </ul>
    </GlassModal>
  );
}
