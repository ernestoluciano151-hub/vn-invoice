"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BookOpen, ListOrdered, Plus, Search, Trash2 } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";
import { selectableTaxRates } from "@/modules/invoicing/config/document-tax-rates";
import { AGT_EXEMPTION_REASONS } from "@/modules/fiscal-engine/catalog/agt-exemption-reasons";
import type { CatalogItem } from "@/modules/products/types";
import type { DraftLine } from "@/modules/invoicing/domain/draft";
import type { LineResult } from "@/modules/invoicing/domain/calculate";
import type { LineErrors } from "@/modules/invoicing/domain/validate";
import { formatMoney } from "@/modules/invoicing/domain/money";
import type { TaxRate } from "@/modules/invoicing/config/tax-rates";
import { OPERATION_TYPES, OPERATION_TYPE_LABELS, isOperationType } from "@/modules/agt/mapping/operation-types";

type Props = {
  lines: DraftLine[];
  results: LineResult[];
  lineErrors: Record<string, LineErrors>;
  showErrors: boolean;
  /** Todas as taxas aplicáveis na data do documento (Fiscal Engine). */
  taxRates: readonly TaxRate[];
  /** Aviso não bloqueante (ex.: IVA 14% num regime que não liquida IVA). */
  warning?: string | null;
  catalog: CatalogItem[];
  onUpdate: (key: string, patch: Partial<Omit<DraftLine, "key">>) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
  onImport: (items: CatalogItem[]) => void;
  listError?: string;
  /** Nota de crédito: só as linhas da origem; muda-se a quantidade e o preço, ou retira-se a linha. */
  locked?: boolean;
  /** Texto de ajuda por linha (ex.: quanto falta creditar). */
  lineHints?: Record<string, string>;
  /** Factura global: data da operação em cada linha. */
  operationDates?: boolean;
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

/** Factura global: data em que a operação da linha aconteceu (dentro do período). */
function OperationDate({ id, n, value, error, onChange }: { id: string; n: number; value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-1.5 flex flex-col gap-1">
      <label htmlFor={id} className="px-1 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
        Data da operação
      </label>
      <input
        id={id}
        type="date"
        aria-label={`Data da operação da linha ${n}`}
        aria-invalid={Boolean(error) || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("glass-input tabular min-h-9 w-full rounded-xl px-2 py-1.5 text-[11px] font-semibold", error && "ring-1 ring-danger")}
      />
      {error && <span className="px-1 text-[10.5px] font-semibold leading-tight text-danger-ink">{error}</span>}
    </div>
  );
}

const REASON_GROUPS = [...new Set(AGT_EXEMPTION_REASONS.map((r) => r.group))];

/** Linha escrita à mão: o tipo de operação da AGT escolhe-se aqui (nas do catálogo vem do artigo). */
function OperationTypeSelect({ n, value, error, onChange }: { n: number; value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-1.5">
      <select
        aria-label={`Tipo de operação da linha ${n}`}
        aria-invalid={Boolean(error) || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("glass-input min-h-9 w-full cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-medium", error && "ring-1 ring-danger")}
      >
        <option value="">Tipo de operação…</option>
        {OPERATION_TYPES.map((code) => (
          <option key={code} value={code}>
            {OPERATION_TYPE_LABELS[code]}
          </option>
        ))}
      </select>
      {error && <span className="mt-1 block text-[10.5px] font-semibold leading-tight text-danger-ink">{error}</span>}
    </div>
  );
}

function TaxSelect({
  value,
  onChange,
  rates,
  label,
  error,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  rates: readonly TaxRate[];
  label: string;
  error?: string;
  disabled?: boolean;
}) {
  const options = selectableTaxRates(rates);
  const current = rates.find((r) => r.id === value);
  return (
    <>
      <select
        aria-label={label}
        aria-invalid={Boolean(error) || undefined}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn("glass-input min-h-9 w-full cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-medium disabled:cursor-default disabled:opacity-80", error && "ring-1 ring-danger")}
      >
        {/* Rascunhos antigos podem ter "sem imposto": mostra-se para o utilizador escolher a taxa certa. */}
        {current && !options.includes(current) && <option value={current.id}>Escolha a taxa</option>}
        {options.map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ))}
      </select>
      {error && <span className="mt-1 block text-[10.5px] font-semibold leading-tight text-danger-ink">{error}</span>}
    </>
  );
}

function ExemptionSelect({
  value,
  onChange,
  label,
  error,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <div className="mt-1.5">
      <select
        aria-label={label}
        aria-invalid={Boolean(error) || undefined}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn("glass-input min-h-9 w-full cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-medium disabled:cursor-default disabled:opacity-80", error && "ring-1 ring-danger")}
      >
        <option value="">Motivo de isenção…</option>
        {REASON_GROUPS.map((g) => (
          <optgroup key={g} label={g}>
            {AGT_EXEMPTION_REASONS.filter((r) => r.group === g).map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} · {r.mention}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {error && <span className="mt-1 block text-[10.5px] font-semibold leading-tight text-danger-ink">{error}</span>}
    </div>
  );
}

export function LinesSection(props: Props) {
  const { lines, results, lineErrors, showErrors, taxRates, onUpdate, onRemove, locked } = props;
  const [catalogOpen, setCatalogOpen] = useState(false);
  const errs = (key: string): LineErrors => (showErrors ? lineErrors[key] ?? {} : {});
  const needsReason = (line: DraftLine) => Boolean(taxRates.find((r) => r.id === line.taxRateId)?.requiresExemptionReason);
  // Mudar a taxa limpa o motivo; voltar a isento obriga a escolhê-lo de novo.
  const setTax = (key: string, taxRateId: string) => onUpdate(key, { taxRateId, exemptionCode: null });
  const freeLine = (line: DraftLine) => !locked && !line.catalogItemId;
  const setOperationType = (key: string, v: string) => onUpdate(key, { operationType: isOperationType(v) ? v : undefined });

  return (
    <GlassCard aria-labelledby="lines-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="lines-title"
        tone="cyan"
        icon={<ListOrdered className="size-5" />}
        title="Itens"
        description={locked ? "Linhas do documento de origem. Ajuste a quantidade ou o preço a creditar, ou retire a linha." : "O que vende neste documento"}
        action={
          locked ? undefined : (
            <GlassButton onClick={() => setCatalogOpen(true)}>
              <BookOpen aria-hidden className="size-4 text-primary" />
              Escolher do catálogo
            </GlassButton>
          )
        }
      />

      {props.warning && (
        <p role="status" className="flex items-start gap-1.5 rounded-control bg-warning/15 p-3 text-[11px] font-semibold leading-relaxed text-warning-ink">
          <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {props.warning}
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
              <th scope="col" className="w-32 px-1.5 py-2.5">IVA</th>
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
                      readOnly={locked}
                      onChange={(ev) => onUpdate(line.key, { description: ev.target.value })}
                      placeholder="Descrição do produto ou serviço"
                      maxLength={200}
                      className={cn(
                        "focus-ring w-full rounded-lg bg-transparent px-1 py-1 font-display text-sm font-bold text-ink placeholder:font-sans placeholder:font-medium placeholder:text-ink-faint focus:bg-white/80",
                        e.description && "ring-1 ring-danger",
                      )}
                    />
                    <span className="block px-1 text-[11px] text-ink-faint">
                      {line.code ? `${line.code}${line.unit ? ` · ${line.unit}` : ""}` : "Escrito à mão, fora do catálogo"}
                    </span>
                    {e.description && <span className="block px-1 text-[11px] font-semibold text-danger-ink">{e.description}</span>}
                    {props.lineHints?.[line.key] && <span className="block px-1 text-[11px] text-ink-subtle">{props.lineHints[line.key]}</span>}
                    {needsReason(line) && (
                      <ExemptionSelect
                        label={`Motivo de isenção da linha ${n}`}
                        value={line.exemptionCode ?? ""}
                        error={e.exemptionCode}
                        disabled={locked}
                        onChange={(v) => onUpdate(line.key, { exemptionCode: v || null })}
                      />
                    )}
                    {freeLine(line) && <OperationTypeSelect n={n} value={line.operationType ?? ""} error={e.operationType} onChange={(v) => setOperationType(line.key, v)} />}
                    {props.operationDates && (
                      <OperationDate
                        id={`${line.key}-op-d`}
                        n={n}
                        value={line.operationDate ?? ""}
                        error={e.operationDate}
                        onChange={(v) => onUpdate(line.key, { operationDate: v })}
                      />
                    )}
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
                    <TaxSelect label={`IVA da linha ${n}`} rates={taxRates} value={line.taxRateId} error={e.taxRateId} disabled={locked} onChange={(v) => setTax(line.key, v)} />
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
                  readOnly={locked}
                  onChange={(ev) => onUpdate(line.key, { description: ev.target.value })}
                  placeholder="Descrição do produto ou serviço"
                  maxLength={200}
                  className="glass-input min-h-11 w-full rounded-xl px-3 py-2 text-sm font-semibold"
                />
                {e.description && <span className="mt-1 block text-[11px] font-semibold text-danger-ink">{e.description}</span>}
                {props.lineHints?.[line.key] && <span className="mt-1 block text-[11px] text-ink-subtle">{props.lineHints[line.key]}</span>}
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
              <div className="flex items-start justify-between gap-3">
                <div className="w-44">
                  <TaxSelect label={`IVA da linha ${n}`} rates={taxRates} value={line.taxRateId} error={e.taxRateId} disabled={locked} onChange={(v) => setTax(line.key, v)} />
                </div>
                <span className="tabular pt-2 text-sm font-bold text-ink">{formatMoney(results[i]?.base ?? "0")}</span>
              </div>
              {needsReason(line) && (
                <ExemptionSelect
                  label={`Motivo de isenção da linha ${n}`}
                  value={line.exemptionCode ?? ""}
                  error={e.exemptionCode}
                  disabled={locked}
                  onChange={(v) => onUpdate(line.key, { exemptionCode: v || null })}
                />
              )}
              {freeLine(line) && <OperationTypeSelect n={n} value={line.operationType ?? ""} error={e.operationType} onChange={(v) => setOperationType(line.key, v)} />}
              {props.operationDates && (
                <OperationDate
                  id={`${line.key}-op-m`}
                  n={n}
                  value={line.operationDate ?? ""}
                  error={e.operationDate}
                  onChange={(v) => onUpdate(line.key, { operationDate: v })}
                />
              )}
            </li>
          );
        })}
      </ul>

      {props.listError && lines.length === 0 && (
        <p role="alert" className="text-xs font-semibold text-danger-ink">
          {props.listError}
        </p>
      )}

      {!locked && (
        <div className="flex flex-wrap items-center gap-3">
          <GlassButton onClick={props.onAdd}>
            <Plus aria-hidden className="size-4 text-primary" />
            Adicionar linha
          </GlassButton>
        </div>
      )}

      <CatalogModal
        open={catalogOpen}
        catalog={props.catalog}
        taxRates={taxRates}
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
  taxRates,
  onClose,
  onImport,
}: {
  open: boolean;
  catalog: CatalogItem[];
  taxRates: readonly TaxRate[];
  onClose: () => void;
  onImport: (items: CatalogItem[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const close = () => {
    setSelected(new Set());
    setQuery("");
    onClose();
  };
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...catalog].sort((a, b) => a.name.localeCompare(b.name, "pt"));
    return q ? sorted.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)) : sorted;
  }, [catalog, query]);
  const taxLabel = (item: CatalogItem) => taxRates.find((r) => r.id === item.taxRuleId)?.label;

  return (
    <GlassModal
      open={open}
      onClose={close}
      title="Escolher do catálogo"
      description="Pode escolher vários itens de uma vez."
      footer={
        <>
          <GlassButton onClick={close}>Cancelar</GlassButton>
          <GlassButton
            variant="accent"
            disabled={selected.size === 0}
            onClick={() => {
              onImport(catalog.filter((c) => selected.has(c.id)));
              setSelected(new Set());
              setQuery("");
            }}
          >
            Adicionar {selected.size > 0 ? `(${selected.size})` : ""}
          </GlassButton>
        </>
      }
    >
      {catalog.length === 0 ? (
        <p className="text-sm text-ink-muted">
          Ainda não tem itens no catálogo.{" "}
          <Link href="/app/products" className="font-semibold text-primary-strong hover:underline">
            Criar itens em Produtos e serviços
          </Link>
          , ou escreva a linha à mão com Adicionar linha.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="relative">
            <span className="sr-only">Pesquisar no catálogo</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar por nome ou código…"
              className="glass-input min-h-10 w-full rounded-control py-2 pl-9 pr-3 text-sm sm:text-xs"
            />
          </label>
          {results.length === 0 && <p className="text-xs text-ink-subtle">Nenhum item com esse nome ou código.</p>}
          <ul className="flex flex-col gap-2">
            {results.map((item) => (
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
                      {item.code} · {item.type === "service" ? "Serviço" : "Produto"}
                      {taxLabel(item) ? ` · ${taxLabel(item)}` : ""}
                      {item.exemptionCode ? ` ${item.exemptionCode}` : ""}
                    </span>
                  </span>
                  <span className="tabular text-xs font-bold">{formatMoney(item.unitPrice)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </GlassModal>
  );
}
