"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ExternalLink, Pencil, Plus, ReceiptText, Search, Trash2, UserRound, Users } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import { ConfirmDialog, GlassModal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/layout/page-header";
import { localId } from "@/lib/id";
import { PAYMENT_METHODS, PAYMENT_TERMS } from "@/modules/invoicing/config/commercial-terms";
import { ANGOLA_PROVINCES, SELF_BILLING_DOC_TYPES, customerInitials, type Customer } from "@/modules/customers/types";
import {
  EMPTY_CUSTOMER_FORM,
  customerFromForm,
  formFromCustomer,
  isAngola,
  isConsumerFinal,
  selfBillingDocLabel,
  validateCustomerForm,
  type CustomerFormErrors,
  type CustomerFormValues,
} from "@/modules/customers/domain/customer-form";
import { FOREIGN_CURRENCIES, type ForeignCurrency } from "@/modules/exchange-rates/types";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { NifLookup } from "@/components/taxpayer/nif-lookup";
import { useCustomerBook } from "./use-customer-book";
import { useExchangeRates } from "./use-exchange-rates";

const CUSTOMER_FAQ: FaqItem[] = [
  {
    question: "O NIF é obrigatório?",
    answer:
      "Não. Se o cliente não tiver NIF ou preferir não o dar, deixe o campo em branco. Fica registado como consumidor final e, nas comunicações à AGT, o sistema usa o número genérico previsto para estes casos.",
  },
  {
    question: "Posso preencher o cliente a partir do NIF?",
    answer:
      "Sim, o nome. Escreva o NIF e carregue em Preencher pelo NIF. Vamos buscar o nome ao Portal do Contribuinte da AGT. A morada e os contactos não estão no portal, por isso tem de os escrever.",
  },
  {
    question: "Tenho de criar o cliente antes dos itens?",
    answer: "Não. Comece pelo que lhe der mais jeito. Clientes e itens são independentes e só se juntam quando cria a factura.",
  },
  {
    question: "Para que serve escolher USD ou EUR?",
    answer:
      "A factura é sempre emitida em kwanzas. Com USD ou EUR, a factura global mostra também quanto o valor representa nessa moeda, ao câmbio de venda do Banco Nacional de Angola do dia em que a emite.",
  },
  {
    question: "O que é a autofacturação?",
    answer:
      "É quando a sua empresa emite a factura em nome do fornecedor. Nesse caso indique o tipo e o número do documento de identificação dele.",
  },
  {
    question: "O que devo pôr em IVA cativo?",
    answer:
      "Indique se este cliente retém parte do IVA das suas facturas e em que percentagem. Por agora a informação fica apenas registada e não altera os valores da factura.",
  },
  {
    question: "Onde ficam guardados os meus clientes?",
    answer:
      "Por enquanto ficam neste navegador. Quando a sua conta passar a guardar os dados no servidor, vai poder vê-los em qualquer dispositivo.",
  },
];

/** Consulta oficial de NIF no Portal do Contribuinte (AGT). */
const NIF_LOOKUP_URL = "https://portaldocontribuinte.minfin.gov.ao/consultar-nif-do-contribuinte";

export function CustomersManager() {
  const { customers, upsert, remove } = useCustomerBook();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [toDelete, setToDelete] = useState<Customer | null>(null);
  const toast = useToast();

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...customers]
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.taxId.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "pt"));
  }, [customers, query]);

  const open = (target: Customer | "new") => {
    setFormVersion((v) => v + 1);
    setEditing(target);
  };

  const editingId = editing && editing !== "new" ? editing.id : null;
  const existingTaxIds = useMemo(
    () => new Set(customers.filter((c) => c.id !== editingId && c.taxId).map((c) => c.taxId.toUpperCase())),
    [customers, editingId],
  );

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Guarde aqui os dados das pessoas e empresas a quem vende."
        help={<FaqButton items={CUSTOMER_FAQ} />}
        actions={
          <GlassButton variant="accent" onClick={() => open("new")}>
            <Plus aria-hidden className="size-4" />
            Novo cliente
          </GlassButton>
        }
      />

      <GlassCard className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <label htmlFor="customer-search" className="sr-only">
              Pesquisar clientes
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              id="customer-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar por nome, NIF ou email…"
              className="glass-input min-h-10 w-full rounded-control py-2 pl-10 pr-4 text-sm sm:text-xs font-medium"
            />
          </div>
          <span className="text-[11px] text-ink-subtle">
            {customers.length} {customers.length === 1 ? "cliente" : "clientes"}
          </span>
        </div>

        {sorted.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5" />}
            title={customers.length ? "Nenhum cliente corresponde à pesquisa" : "Ainda não há clientes"}
            description="Adicione o primeiro cliente para o ter à mão sempre que for facturar."
            action={
              !customers.length && (
                <GlassButton variant="accent" onClick={() => open("new")}>
                  <Plus aria-hidden className="size-4" />
                  Novo cliente
                </GlassButton>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-control border border-white/80 bg-white/35">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <caption className="sr-only">Clientes cadastrados</caption>
              <thead>
                <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  <th scope="col" className="px-3 py-2.5">Nome</th>
                  <th scope="col" className="px-3 py-2.5">NIF / documento</th>
                  <th scope="col" className="px-3 py-2.5">Localidade</th>
                  <th scope="col" className="px-3 py-2.5">Contacto</th>
                  <th scope="col" className="px-3 py-2.5"><span className="sr-only">Acções</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {sorted.map((c) => (
                  <tr key={c.id} className="hover:bg-white/50">
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2.5">
                        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-white/70 text-[11px] font-bold text-ink-muted">
                          {customerInitials(c.name)}
                        </span>
                        <span className="flex flex-col">
                          <span className="font-semibold text-ink">{c.name}</span>
                          <span className="flex flex-wrap gap-1">
                            {c.kind === "self_billing" && <StatusBadge tone="neutral" dot={false}>Autofacturação</StatusBadge>}
                            {c.vatWithheldFlag && <StatusBadge tone="neutral" dot={false}>IVA cativo {c.vatWithheldPercent}%</StatusBadge>}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="tabular px-3 py-3">
                      {isConsumerFinal(c) ? (
                        <StatusBadge tone="neutral" dot={false}>Consumidor final</StatusBadge>
                      ) : (
                        <span className="flex flex-col">
                          <span className="font-semibold text-ink">{c.taxId}</span>
                          {c.kind === "self_billing" && <span className="text-[11px] text-ink-subtle">{selfBillingDocLabel(c.selfBillingDocType)}</span>}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-ink-muted">{[c.municipality, c.province, isAngola(c.country) ? "" : c.country].filter(Boolean).join(", ")}</td>
                    <td className="px-3 py-3 text-ink-muted">
                      <span className="flex flex-col">
                        {c.email && <span>{c.email}</span>}
                        {(c.mobile || c.phone) && <span className="tabular">{c.mobile || c.phone}</span>}
                        {!c.email && !c.mobile && !c.phone && "—"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right">
                      <GlassButton size="sm" variant="ghost" onClick={() => open(c)} aria-label={`Editar ${c.name}`}>
                        <Pencil aria-hidden className="size-3.5" />
                      </GlassButton>
                      <GlassButton size="sm" variant="danger" onClick={() => setToDelete(c)} aria-label={`Remover ${c.name}`}>
                        <Trash2 aria-hidden className="size-3.5" />
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <CustomerFormModal
        key={formVersion}
        target={editing}
        existingTaxIds={existingTaxIds}
        onClose={() => setEditing(null)}
        onSave={async (customer) => {
          const saved = await upsert(customer);
          if (saved.ok) {
            toast({ tone: "success", title: editing === "new" ? "Cliente criado" : "Cliente actualizado", description: customer.name });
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
        title="Remover cliente"
        confirmLabel="Remover"
        tone="dark"
        description={
          <>
            Remover <strong>{toDelete?.name}</strong>? As facturas já emitidas não são afectadas (guardam uma cópia dos
            dados do cliente).
          </>
        }
      />
    </>
  );
}

/** Câmbio actual do BNA para a moeda escolhida (informativo; a taxa é fixada na emissão da factura). */
function RateNotice({ currency }: { currency: ForeignCurrency }) {
  const state = useExchangeRates(true);
  const lookup = state.status === "ready" ? state.rates.find((r) => (r.ok ? r.rate.currency : r.currency) === currency) : undefined;
  return (
    <div role="status" className="glass-subtle flex flex-col gap-1 rounded-control p-3 text-[11px] leading-relaxed text-ink-muted sm:col-span-2">
      {state.status === "loading" && <span>A obter o câmbio do BNA…</span>}
      {(state.status === "error" || (lookup && !lookup.ok)) && (
        <span className="font-semibold text-warning-ink">
          Câmbio do BNA indisponível de momento{lookup && !lookup.ok ? ` (${lookup.reason})` : ""}. Na emissão poderá indicar a taxa manualmente.
        </span>
      )}
      {lookup?.ok && (
        <>
          <span className="tabular font-bold text-ink">
            1 {currency} = {Number(lookup.rate.rate).toLocaleString("pt-AO", { minimumFractionDigits: 3 })} Kz
          </span>
          <span>
            Taxa de referência de venda do BNA de {formatDateIso(lookup.rate.rateDate)}
            {lookup.stale ? ", a última que conseguimos obter porque o BNA não respondeu agora" : ""}. É actualizada
            automaticamente e, quando emitir a factura, a taxa desse dia fica gravada nela.
          </span>
        </>
      )}
    </div>
  );
}

function SubSection({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <fieldset className="grid grid-cols-1 gap-3.5 sm:col-span-2 sm:grid-cols-2">
      <legend className="sr-only">{title}</legend>
      <div className="sm:col-span-2">
        <SectionHeader icon={icon} title={title} />
      </div>
      {children}
    </fieldset>
  );
}

export function CustomerFormModal({
  target,
  existingTaxIds,
  onClose,
  onSave,
}: {
  target: Customer | "new" | null;
  existingTaxIds: ReadonlySet<string>;
  onClose: () => void;
  onSave: (c: Customer) => void;
}) {
  const editingCustomer = target && target !== "new" ? target : null;
  const [values, setValues] = useState<CustomerFormValues>(() =>
    editingCustomer ? formFromCustomer(editingCustomer) : { ...EMPTY_CUSTOMER_FORM },
  );
  const [errors, setErrors] = useState<CustomerFormErrors>({});
  const selfBilling = values.kind === "self_billing";
  const angola = isAngola(values.country);

  const set = <K extends keyof CustomerFormValues>(k: K, v: CustomerFormValues[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => (k in e ? { ...e, [k]: undefined } : e));
  };
  const text = (k: { [K in keyof CustomerFormValues]: CustomerFormValues[K] extends string ? K : never }[keyof CustomerFormValues]) =>
    (e: { target: { value: string } }) => set(k, e.target.value);

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateCustomerForm(values, existingTaxIds);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSave(customerFromForm(values, editingCustomer?.id ?? localId("customer"), new Date().toISOString(), editingCustomer ?? undefined));
  }

  return (
    <GlassModal
      open={target !== null}
      onClose={onClose}
      size="lg"
      title={editingCustomer ? "Editar cliente" : "Novo cliente"}
      description="* Campos obrigatórios"
      footer={
        <>
          <GlassButton onClick={onClose}>Cancelar</GlassButton>
          <GlassButton variant="accent" type="submit" form="customer-form">
            Guardar
          </GlassButton>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <SubSection icon={<Users className="size-5" />} title="Dados do cliente">
          <Field label="Tipo *">
            {(p) => (
              <GlassSelect
                id={p.id}
                value={values.kind}
                onChange={(e) => {
                  const kind = e.target.value as CustomerFormValues["kind"];
                  setValues((s) => ({ ...s, kind, selfBillingDocType: kind === "self_billing" ? s.selfBillingDocType : "" }));
                  setErrors((er) => ({ ...er, selfBillingDocType: undefined, taxId: undefined }));
                }}
              >
                <option value="normal">Normal</option>
                <option value="self_billing">Autofacturação</option>
              </GlassSelect>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="IVA cativo *" hint="Informativo: não altera o cálculo.">
              {(p) => (
                <GlassSelect
                  id={p.id}
                  aria-describedby={p.describedBy}
                  value={values.vatWithheld}
                  onChange={(e) => {
                    const v = e.target.value as CustomerFormValues["vatWithheld"];
                    setValues((s) => ({ ...s, vatWithheld: v, vatWithheldPercent: v === "yes" ? s.vatWithheldPercent : "" }));
                    setErrors((er) => ({ ...er, vatWithheldPercent: undefined }));
                  }}
                >
                  <option value="no">Não</option>
                  <option value="yes">Sim</option>
                </GlassSelect>
              )}
            </Field>
            {values.vatWithheld === "yes" && (
              <Field label="Percentagem *" error={errors.vatWithheldPercent}>
                {(p) => (
                  <GlassInput
                    id={p.id}
                    aria-describedby={p.describedBy}
                    invalid={p.invalid}
                    inputMode="numeric"
                    maxLength={3}
                    value={values.vatWithheldPercent}
                    onChange={text("vatWithheldPercent")}
                    className="tabular"
                    placeholder="%"
                  />
                )}
              </Field>
            )}
          </div>
          <Field label="Nome ou denominação social *" error={errors.name} className="sm:col-span-2">
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.name} onChange={text("name")} maxLength={200} autoComplete="organization" />}
          </Field>
          {selfBilling && (
            <Field label="Tipo de documento *" error={errors.selfBillingDocType}>
              {(p) => (
                <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.selfBillingDocType} onChange={(e) => set("selfBillingDocType", e.target.value as CustomerFormValues["selfBillingDocType"])}>
                  <option value="">Seleccione o tipo</option>
                  {SELF_BILLING_DOC_TYPES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </GlassSelect>
              )}
            </Field>
          )}
          <div className={selfBilling ? "" : "sm:col-span-2"}>
            <Field
              label={selfBilling ? "Número do documento *" : "Contribuinte (NIF)"}
              error={errors.taxId}
              hint={selfBilling ? undefined : "Pode ficar em branco se o cliente for consumidor final."}
            >
              {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.taxId} onChange={text("taxId")} maxLength={50} className="tabular uppercase" />}
            </Field>
            {(!selfBilling || values.selfBillingDocType === "nif") && (
              <NifLookup
                taxId={values.taxId}
                className="mt-2"
                onFound={(t) => {
                  setValues((s) => ({ ...s, name: t.name }));
                  setErrors((e) => ({ ...e, name: undefined }));
                }}
              />
            )}
            {!selfBilling && (
              <a href={NIF_LOOKUP_URL} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary-strong hover:underline">
                Consultar NIF no Portal do Contribuinte (AGT)
                <ExternalLink aria-hidden className="size-3" />
              </a>
            )}
          </div>
          <Field label="Endereço *" error={errors.address} className="sm:col-span-2">
            {(p) => (
              <textarea
                id={p.id}
                aria-describedby={p.describedBy}
                aria-invalid={p.invalid || undefined}
                value={values.address}
                onChange={text("address")}
                maxLength={120}
                rows={2}
                autoComplete="street-address"
                className="glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold"
              />
            )}
          </Field>
          <Field label="País *" error={errors.country}>
            {(p) => (
              <GlassInput
                id={p.id}
                aria-describedby={p.describedBy}
                invalid={p.invalid}
                value={values.country}
                onChange={(e) => {
                  set("country", e.target.value);
                  setErrors((er) => ({ ...er, province: undefined, municipality: undefined }));
                }}
                autoComplete="country-name"
              />
            )}
          </Field>
          {angola ? (
            <Field label="Província *" error={errors.province}>
              {(p) => (
                <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.province} onChange={(e) => set("province", e.target.value)}>
                  <option value="">Escolha uma opção</option>
                  {ANGOLA_PROVINCES.map((pr) => (
                    <option key={pr} value={pr}>
                      {pr}
                    </option>
                  ))}
                </GlassSelect>
              )}
            </Field>
          ) : (
            <Field label="Cidade *" error={errors.municipality}>
              {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.municipality} onChange={text("municipality")} autoComplete="address-level2" />}
            </Field>
          )}
          {angola && (
            <Field label="Município" error={errors.municipality}>
              {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.municipality} onChange={text("municipality")} autoComplete="address-level2" />}
            </Field>
          )}
          <Field label="Caixa postal" error={errors.postalCode}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.postalCode} onChange={text("postalCode")} maxLength={20} />}
          </Field>
          <Field label="Email" error={errors.email}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="email" value={values.email} onChange={text("email")} autoComplete="email" />}
          </Field>
          <Field label="Website" error={errors.website}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.website} onChange={text("website")} autoComplete="url" />}
          </Field>
          <Field label="Telefone" error={errors.phone}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.phone} onChange={text("phone")} placeholder="+244" className="tabular" autoComplete="tel" />}
          </Field>
          <Field label="Telemóvel" error={errors.mobile}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.mobile} onChange={text("mobile")} placeholder="+244" className="tabular" />}
          </Field>
          <Field label="Fax" error={errors.fax}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.fax} onChange={text("fax")} className="tabular" />}
          </Field>
        </SubSection>

        <SubSection icon={<UserRound className="size-5" />} title="Contacto preferencial">
          <Field label="Nome" error={errors.contactName}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.contactName} onChange={text("contactName")} autoComplete="name" />}
          </Field>
          <Field label="Email" error={errors.contactEmail}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="email" value={values.contactEmail} onChange={text("contactEmail")} />}
          </Field>
          <Field label="Telefone" error={errors.contactPhone}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.contactPhone} onChange={text("contactPhone")} placeholder="+244" className="tabular" />}
          </Field>
          <Field label="Telemóvel" error={errors.contactMobile}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.contactMobile} onChange={text("contactMobile")} placeholder="+244" className="tabular" />}
          </Field>
        </SubSection>

        <SubSection icon={<ReceiptText className="size-5" />} title="Preferências de facturação">
          <label className="flex items-center gap-2 text-xs font-semibold text-ink sm:col-span-2">
            <input type="checkbox" checked={values.useAccountDefaults} onChange={(e) => set("useAccountDefaults", e.target.checked)} className="size-4 accent-current" />
            Usar as definições da empresa
          </label>
          {!values.useAccountDefaults && (
            <>
              <Field label="N.º de cópias">
                {(p) => (
                  <GlassSelect id={p.id} value={values.copies} onChange={(e) => set("copies", e.target.value as CustomerFormValues["copies"])}>
                    <option value="original">Original</option>
                    <option value="duplicate">Em duplicado</option>
                    <option value="triplicate">Em triplicado</option>
                  </GlassSelect>
                )}
              </Field>
              <Field label="Vencimento">
                {(p) => (
                  <GlassSelect id={p.id} value={values.paymentTermId} onChange={(e) => set("paymentTermId", e.target.value as CustomerFormValues["paymentTermId"])}>
                    {PAYMENT_TERMS.filter((t) => t.days !== null).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </GlassSelect>
                )}
              </Field>
              <Field label="Meio de pagamento">
                {(p) => (
                  <GlassSelect id={p.id} value={values.paymentMethodId} onChange={(e) => set("paymentMethodId", e.target.value as CustomerFormValues["paymentMethodId"])}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </GlassSelect>
                )}
              </Field>
              <Field label="Moeda" hint="A factura é sempre em kwanzas. Na factura global pode mostrar também a equivalência em USD ou EUR.">
                {(p) => (
                  <GlassSelect id={p.id} aria-describedby={p.describedBy} value={values.currency} onChange={(e) => set("currency", e.target.value as CustomerFormValues["currency"])}>
                    <option value="AOA">Kwanza (AOA)</option>
                    {FOREIGN_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        Kwanza + equivalência em {c.code}
                      </option>
                    ))}
                  </GlassSelect>
                )}
              </Field>
              {values.currency !== "AOA" && <RateNotice currency={values.currency} />}
              <Field label="Observações" error={errors.notes} className="sm:col-span-2" hint="Pré-preenchidas nos documentos deste cliente.">
                {(p) => (
                  <textarea
                    id={p.id}
                    aria-describedby={p.describedBy}
                    aria-invalid={p.invalid || undefined}
                    value={values.notes}
                    onChange={text("notes")}
                    maxLength={200}
                    rows={2}
                    className="glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold"
                  />
                )}
              </Field>
            </>
          )}
        </SubSection>
      </form>
    </GlassModal>
  );
}
