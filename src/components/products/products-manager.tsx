"use client";

import { useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import { ConfirmDialog, GlassModal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/layout/page-header";
import { localId } from "@/lib/id";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { AGT_EXEMPTION_REASONS, findExemptionReason } from "@/modules/fiscal-engine/catalog/agt-exemption-reasons";
import { CATALOG_V1 } from "@/modules/fiscal-engine/catalog/catalog-v1";
import {
  EMPTY_ITEM_FORM,
  formFromItem,
  isExemptRule,
  itemFromForm,
  itemPvp,
  itemTaxOptions,
  validateItemForm,
  withUnitKind,
  type ItemFormErrors,
  type ItemFormValues,
} from "@/modules/products/domain/item-form";
import type { CatalogItem } from "@/modules/products/types";
import { OPERATION_TYPES, OPERATION_TYPE_LABELS, type OperationType } from "@/modules/agt/mapping/operation-types";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { vatRegimeWarning } from "@/modules/company/domain/company-form";
import type { CompanySettings } from "@/modules/company/types";
import { useItemCatalog } from "./use-item-catalog";

const ITEM_FAQ: FaqItem[] = [
  {
    question: "Que taxa de IVA devo escolher?",
    answer:
      "Escolha 14% se a sua empresa cobra IVA neste produto ou serviço. Se não cobra, escolha Isento e indique o motivo. Em caso de dúvida, confirme com o seu contabilista.",
  },
  {
    question: "Como escolho o motivo de isenção?",
    answer:
      "A lista é a tabela oficial da AGT. Escolha o motivo que se aplica à sua empresa, porque é esse texto que aparece impresso na factura. Para o regime simplificado, a tabela tem o motivo M00.",
  },
  {
    question: "O que é o tipo de operação?",
    answer:
      "É a forma como a AGT classifica a venda: transmissão de bens, prestação de serviço geral, serviços de educação, de saúde e outros. Sugerimos transmissão de bens para produtos e prestação de serviço geral para serviços. Se a sua actividade tiver um tipo próprio na lista, escolha esse. Cada factura guarda o tipo de cada linha.",
  },
  {
    question: "O que é o PVP?",
    answer:
      "É o preço de uma unidade já com IVA. Calcula-se automaticamente a partir do preço e da taxa. Na factura, os valores voltam a ser calculados com as quantidades e os descontos.",
  },
  {
    question: "Tenho de criar o item antes do cliente?",
    answer: "Não. Comece pelo que lhe der mais jeito. Itens e clientes são independentes e só se juntam quando cria a factura.",
  },
  {
    question: "Posso alterar um item que já usei numa factura?",
    answer: "Pode. As facturas que já emitiu guardam uma cópia dos dados e não mudam.",
  },
  {
    question: "Onde ficam guardados os meus itens?",
    answer:
      "Por enquanto ficam neste navegador. Quando a sua conta passar a guardar os dados no servidor, vai poder vê-los em qualquer dispositivo.",
  },
];

const REASON_GROUPS = [...new Set(AGT_EXEMPTION_REASONS.map((r) => r.group))];

function ruleLabel(ruleId: string | undefined) {
  return CATALOG_V1.find((r) => r.id === ruleId)?.label ?? "—";
}

export function ProductsManager({ today }: { today: string }) {
  const { items, upsert, remove } = useItemCatalog();
  const { company } = useCompanySettings();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<CatalogItem | "new" | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [toDelete, setToDelete] = useState<CatalogItem | null>(null);
  const toast = useToast();

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...items]
      .filter((i) => !q || i.code.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "pt"));
  }, [items, query]);

  const open = (target: CatalogItem | "new") => {
    setFormVersion((v) => v + 1);
    setEditing(target);
  };

  return (
    <>
      <PageHeader
        title="Produtos e serviços"
        description="Guarde aqui o que vende, com o preço e a taxa de IVA de cada item."
        help={<FaqButton items={ITEM_FAQ} />}
        actions={
          <GlassButton variant="accent" onClick={() => open("new")}>
            <Plus aria-hidden className="size-4" />
            Novo item
          </GlassButton>
        }
      />

      <GlassCard className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <label htmlFor="item-search" className="sr-only">
              Pesquisar itens
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              id="item-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar por código ou descrição…"
              className="glass-input min-h-10 w-full rounded-control py-2 pl-10 pr-4 text-sm sm:text-xs font-medium"
            />
          </div>
          <span className="text-[11px] text-ink-subtle">
            {items.length} {items.length === 1 ? "item" : "itens"}
          </span>
        </div>

        {sorted.length === 0 ? (
          <EmptyState
            icon={<Package className="size-5" />}
            title={items.length ? "Nenhum item corresponde à pesquisa" : "Ainda não há itens"}
            description="Adicione o primeiro produto ou serviço que vende."
            action={
              !items.length && (
                <GlassButton variant="accent" onClick={() => open("new")}>
                  <Plus aria-hidden className="size-4" />
                  Novo item
                </GlassButton>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-control border border-white/80 bg-white/35">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <caption className="sr-only">Itens cadastrados</caption>
              <thead>
                <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  <th scope="col" className="px-3 py-2.5">Código</th>
                  <th scope="col" className="px-3 py-2.5">Descrição</th>
                  <th scope="col" className="px-3 py-2.5">Unidade</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Preço unitário</th>
                  <th scope="col" className="px-3 py-2.5">Taxa/IVA</th>
                  <th scope="col" className="px-3 py-2.5 text-right">PVP</th>
                  <th scope="col" className="px-3 py-2.5"><span className="sr-only">Acções</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {sorted.map((item) => {
                  const pvp = itemPvp({ unitPrice: item.unitPrice, taxRuleId: item.taxRuleId ?? "" }, today);
                  return (
                    <tr key={item.id} className="hover:bg-white/50">
                      <td className="tabular px-3 py-3 font-semibold text-ink">{item.code}</td>
                      <td className="max-w-[22rem] px-3 py-3 text-ink">{item.name}</td>
                      <td className="px-3 py-3 text-ink-muted">{item.type === "service" ? "Serviço" : "Unidade"}</td>
                      <td className="tabular whitespace-nowrap px-3 py-3 text-right">{formatMoney(item.unitPrice)}</td>
                      <td className="px-3 py-3">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-ink">{ruleLabel(item.taxRuleId)}</span>
                          {item.exemptionCode && (
                            <StatusBadge tone="neutral" dot={false} className="tabular">
                              {item.exemptionCode}
                            </StatusBadge>
                          )}
                        </span>
                      </td>
                      <td className="tabular whitespace-nowrap px-3 py-3 text-right font-bold text-ink">
                        {pvp ? formatMoney(pvp) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right">
                        <GlassButton size="sm" variant="ghost" onClick={() => open(item)} aria-label={`Editar ${item.code}`}>
                          <Pencil aria-hidden className="size-3.5" />
                        </GlassButton>
                        <GlassButton size="sm" variant="danger" onClick={() => setToDelete(item)} aria-label={`Remover ${item.code}`}>
                          <Trash2 aria-hidden className="size-3.5" />
                        </GlassButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <ItemFormModal
        key={formVersion}
        target={editing}
        today={today}
        defaultTaxRuleId={company.defaultTaxRuleId}
        vatRegime={company.vatRegime}
        existingCodes={new Set(items.filter((i) => editing === "new" || i.id !== (editing as CatalogItem | null)?.id).map((i) => i.code.toLowerCase()))}
        onClose={() => setEditing(null)}
        onSave={async (item) => {
          const saved = await upsert(item);
          if (saved.ok) {
            toast({ tone: "success", title: editing === "new" ? "Item criado" : "Item actualizado", description: `${item.name} (${item.code})` });
            setEditing(null);
          } else {
            toast({ tone: "error", title: "Não foi possível guardar", description: saved.error });
          }
        }}
      />

      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          const target = toDelete;
          setToDelete(null);
          if (!target) return;
          const removed = await remove(target.id);
          if (!removed.ok) toast({ tone: "error", title: "Não foi possível remover", description: removed.error });
        }}
        title="Remover item"
        confirmLabel="Remover"
        tone="dark"
        description={
          <>
            Quer remover <strong>{toDelete?.name}</strong> ({toDelete?.code})? As facturas que já emitiu não mudam, porque
            guardam uma cópia dos dados do item.
          </>
        }
      />
    </>
  );
}

function ItemFormModal({
  target,
  today,
  defaultTaxRuleId,
  vatRegime,
  existingCodes,
  onClose,
  onSave,
}: {
  target: CatalogItem | "new" | null;
  today: string;
  defaultTaxRuleId: string;
  vatRegime: CompanySettings["vatRegime"];
  existingCodes: ReadonlySet<string>;
  onClose: () => void;
  onSave: (item: CatalogItem) => void;
}) {
  const editingItem = target && target !== "new" ? target : null;
  const [values, setValues] = useState<ItemFormValues>(() => (editingItem ? formFromItem(editingItem) : { ...EMPTY_ITEM_FORM, taxRuleId: defaultTaxRuleId }));
  const [errors, setErrors] = useState<ItemFormErrors>({});
  const taxOptions = useMemo(() => itemTaxOptions(today), [today]);
  const exempt = isExemptRule(values.taxRuleId);
  const pvp = itemPvp(values, today);
  const reason = findExemptionReason(values.exemptionCode);
  const regimeWarning = vatRegimeWarning(vatRegime, CATALOG_V1.find((r) => r.id === values.taxRuleId)?.treatment);
  const set = <K extends keyof ItemFormValues>(k: K, v: ItemFormValues[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    // O erro do campo desaparece quando o utilizador o corrige.
    setErrors((e) => (k in e ? { ...e, [k]: undefined } : e));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateItemForm(values, today, existingCodes);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSave(itemFromForm(values, editingItem?.id ?? localId("item"), new Date().toISOString(), editingItem ?? undefined));
  }

  return (
    <GlassModal
      open={target !== null}
      onClose={onClose}
      size="md"
      title={editingItem ? "Editar item" : "Novo item"}
      description="* Campos obrigatórios"
      footer={
        <>
          <GlassButton onClick={onClose}>Cancelar</GlassButton>
          <GlassButton variant="accent" type="submit" form="item-form">
            Guardar
          </GlassButton>
        </>
      }
    >
      <form id="item-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <SectionHeader icon={<Package className="size-5" />} title="Detalhes" />
        <div className="hidden sm:block" />
        <Field label="Código *" error={errors.code}>
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.code} onChange={(e) => set("code", e.target.value)} className="tabular" maxLength={60} />}
        </Field>
        <Field label="Unidade">
          {(p) => (
            <GlassSelect id={p.id} value={values.unitKind} onChange={(e) => setValues((s) => withUnitKind(s, e.target.value as ItemFormValues["unitKind"]))}>
              <option value="service">Serviço</option>
              <option value="unit">Unidade</option>
            </GlassSelect>
          )}
        </Field>
        <Field label="Descrição *" error={errors.description} className="sm:col-span-2">
          {(p) => (
            <textarea
              id={p.id}
              aria-describedby={p.describedBy}
              aria-invalid={p.invalid || undefined}
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              maxLength={200}
              rows={2}
              className="glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold"
            />
          )}
        </Field>
        <Field label="Tipo de operação *" error={errors.operationType} className="sm:col-span-2" hint="Sugerido pela unidade. Mude se a sua actividade tiver um tipo próprio na lista.">
          {(p) => (
            <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.operationType} onChange={(e) => set("operationType", e.target.value as OperationType)}>
              {OPERATION_TYPES.map((code) => (
                <option key={code} value={code}>
                  {OPERATION_TYPE_LABELS[code]}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <Field label="Preço unitário (Kz) *" error={errors.unitPrice}>
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} inputMode="decimal" value={values.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} className="tabular" placeholder="0,00" />}
        </Field>
        <Field label="Retenção" hint="Registada no item; aplicação na factura em breve.">
          {(p) => (
            <GlassSelect id={p.id} aria-describedby={p.describedBy} value={values.retention} onChange={(e) => set("retention", e.target.value as ItemFormValues["retention"])}>
              <option value="none">Não aplicar</option>
              <option value="apply">Aplicar</option>
            </GlassSelect>
          )}
        </Field>
        <Field label="Taxa/IVA" error={errors.taxRuleId}>
          {(p) => (
            <GlassSelect
              id={p.id}
              aria-describedby={p.describedBy}
              invalid={p.invalid}
              value={values.taxRuleId}
              onChange={(e) => {
                setValues((s) => ({ ...s, taxRuleId: e.target.value, exemptionCode: isExemptRule(e.target.value) ? s.exemptionCode : "" }));
                setErrors((er) => ({ ...er, taxRuleId: undefined, exemptionCode: undefined }));
              }}
            >
              {taxOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <Field label="PVP (Kz)" hint="Calculado automaticamente: preço + IVA de uma unidade.">
          {(p) => (
            <output id={p.id} aria-describedby={p.describedBy} aria-live="polite" className="glass-input tabular flex min-h-10 w-full items-center rounded-control px-3 text-sm font-bold sm:text-xs opacity-90">
              {pvp ? formatMoney(pvp) : "—"}
            </output>
          )}
        </Field>
        {regimeWarning && (
          <p role="status" className="flex items-start gap-1.5 rounded-control bg-warning/15 p-3 text-[11px] font-semibold leading-relaxed text-warning-ink sm:col-span-2">
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {regimeWarning}
          </p>
        )}
        {exempt && (
          <Field label="Motivo de isenção *" error={errors.exemptionCode} className="sm:col-span-2" hint="Escolha o motivo em que a sua empresa se enquadra. A escolha é da sua responsabilidade.">
            {(p) => (
              <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.exemptionCode} onChange={(e) => set("exemptionCode", e.target.value)}>
                <option value="">Seleccione uma opção</option>
                {REASON_GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {AGT_EXEMPTION_REASONS.filter((r) => r.group === g).map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.code} · {r.mention}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </GlassSelect>
            )}
          </Field>
        )}
        {exempt && reason && (
          <div className="glass-subtle flex flex-col gap-1.5 rounded-control p-3 text-[11px] leading-relaxed text-ink-muted sm:col-span-2">
            <span className="font-bold text-ink">
              {reason.code} · menção na factura: «{reason.mention}»
            </span>
            {reason.description && <span>{reason.description}</span>}
            {reason.warning && (
              <span className="flex items-start gap-1.5 font-semibold text-warning-ink">
                <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {reason.warning}
              </span>
            )}
          </div>
        )}
      </form>
    </GlassModal>
  );
}
