"use client";

import { useId, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { localId } from "@/lib/id";
import { CheckCircle2, History, Mail, MapPin, Pencil, Phone, Search, User, UserPlus, X } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import { DemoBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import { EMPTY_CUSTOMER, customerInitials, type Customer } from "@/modules/customers/types";

export function CustomerSection({
  customer,
  customers,
  onSelect,
  onSaveCustomer,
  error,
}: {
  customer: Customer | null;
  customers: Customer[];
  onSelect: (c: Customer | null) => void;
  onSaveCustomer: (c: Customer) => void;
  error?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  // Incrementado a cada abertura: reinicia o formulário sem desmontar o <dialog> aberto.
  const [formVersion, setFormVersion] = useState(0);
  const listId = useId();
  const openForm = (c: Customer | "new") => {
    setFormVersion((v) => v + 1);
    setEditing(c);
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q) || c.taxId.toLowerCase().includes(q));
  }, [customers, query]);

  function choose(c: Customer) {
    onSelect(c);
    setQuery("");
    setOpen(false);
    setActiveIndex(-1);
  }

  // Padrão ARIA combobox: setas, Home/End, Enter e Escape.
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === "Enter") {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        e.preventDefault();
        choose(results[activeIndex]);
      }
      return;
    }
    const last = results.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = activeIndex >= last ? 0 : activeIndex + 1;
    else if (e.key === "ArrowUp") next = activeIndex <= 0 ? last : activeIndex - 1;
    else if (e.key === "Home" && open) next = 0;
    else if (e.key === "End" && open) next = last;
    if (next === null || last < 0) return;
    e.preventDefault();
    setOpen(true);
    setActiveIndex(next);
  }
  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <GlassCard aria-labelledby="customer-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="customer-title"
        icon={<User className="size-5" />}
        title="Dados do cliente"
        description="Entidade destinatária do documento"
        action={
          <GlassButton onClick={() => openForm("new")}>
            <UserPlus aria-hidden className="size-4 text-primary" />
            Novo cliente
          </GlassButton>
        }
      />

      <div className="relative">
        <label htmlFor={`${listId}-search`} className="sr-only">
          Pesquisar cliente por nome ou NIF
        </label>
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <input
          id={`${listId}-search`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-invalid={Boolean(error) || undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKey}
          placeholder="Pesquisar cliente existente por nome ou NIF…"
          className="glass-input min-h-11 w-full rounded-control py-2.5 pl-10 pr-10 text-sm font-semibold sm:text-xs"
        />
        {customer && <CheckCircle2 aria-hidden className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-success" />}
        {open && results.length === 0 && (
          <p role="status" className="glass animate-fade absolute inset-x-0 top-full z-20 mt-2 rounded-control px-3 py-3 text-xs text-ink-subtle">
            Nenhum cliente encontrado. Use «Novo cliente».
          </p>
        )}
        {open && results.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Clientes"
            className="glass animate-fade absolute inset-x-0 top-full z-20 mt-2 max-h-64 overflow-y-auto rounded-control p-1"
          >
            {results.map((c, i) => (
                <li
                  key={c.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === activeIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => choose(c)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs hover:bg-white/70",
                    i === activeIndex && "bg-white/80 ring-1 ring-blue-400/50",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-bold text-ink">{c.name}</span>
                    <span className="text-ink-subtle">{c.taxId ? `NIF ${c.taxId}` : "Sem NIF"}</span>
                  </span>
                  {c.isDemo && <DemoBadge />}
                </li>
              ))}
          </ul>
        )}
      </div>
      {error && !customer && (
        <p role="alert" className="-mt-2 text-[11px] font-semibold text-danger-ink">
          {error}
        </p>
      )}

      {customer && (
        <div className="glass-subtle flex flex-col justify-between gap-4 rounded-control bg-white/40 p-4 sm:flex-row sm:items-start">
          <div className="flex min-w-0 items-start gap-3.5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-control border border-white/40 bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 font-display text-sm font-extrabold text-white shadow-md shadow-blue-500/30">
              {customerInitials(customer.name)}
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-bold text-ink">{customer.name}</span>
                <span className="tabular rounded-lg border border-white/90 bg-white/70 px-2 py-0.5 text-[11px] font-bold text-ink-muted">
                  {customer.taxId ? `NIF ${customer.taxId}` : "Sem NIF"}
                </span>
                {customer.isDemo && <DemoBadge />}
              </div>
              {(customer.address || customer.municipality || customer.province) && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                  <MapPin aria-hidden className="size-3.5 shrink-0 text-ink-faint" />
                  <span className="truncate">
                    {[customer.address, customer.municipality, customer.province, customer.country].filter(Boolean).join(", ")}
                  </span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-subtle">
                {customer.email && (
                  <span className="flex items-center gap-1">
                    <Mail aria-hidden className="size-3.5 text-ink-faint" />
                    {customer.email}
                  </span>
                )}
                {customer.phone && (
                  <span className="flex items-center gap-1">
                    <Phone aria-hidden className="size-3.5 text-ink-faint" />
                    {customer.phone}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 self-end sm:flex-col sm:items-end sm:self-start">
            <GlassButton size="sm" variant="ghost" onClick={() => openForm(customer)}>
              <Pencil aria-hidden className="size-3.5" />
              Alterar dados
            </GlassButton>
            <GlassButton size="sm" variant="danger" onClick={() => onSelect(null)}>
              <X aria-hidden className="size-3.5" />
              Remover
            </GlassButton>
            <span className="flex items-center gap-1 px-3 text-[11px] text-ink-faint" title="Disponível na Fase 5">
              <History aria-hidden className="size-3.5" />
              Histórico em breve
            </span>
          </div>
        </div>
      )}

      <CustomerFormModal
        key={formVersion}
        initial={editing}
        onClose={() => setEditing(null)}
        onSave={(c) => {
          onSaveCustomer(c);
          onSelect(c);
          setEditing(null);
        }}
      />
    </GlassCard>
  );
}

type FormErrors = Partial<Record<"name" | "email" | "taxId", string>>;

function CustomerFormModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Customer | "new" | null;
  onClose: () => void;
  onSave: (c: Customer) => void;
}) {
  const [form, setForm] = useState<Omit<Customer, "id">>(() =>
    initial && initial !== "new" ? { ...initial, isDemo: initial.isDemo } : { ...EMPTY_CUSTOMER },
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const set = (k: keyof Omit<Customer, "id" | "isDemo">) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs: FormErrors = {};
    if (!form.name.trim()) errs.name = "Indique o nome ou denominação social.";
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errs.email = "Email inválido.";
    // Sem regra de formato de NIF até as regras angolanas serem confirmadas.
    if (form.taxId && !/^[A-Za-z0-9-]{1,50}$/.test(form.taxId.trim())) errs.taxId = "Use apenas letras, números e hífen.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const id = initial && initial !== "new" ? initial.id : localId("customer");
    onSave({ ...form, name: form.name.trim(), taxId: form.taxId.trim(), id });
  }

  const formId = useId();
  return (
    <GlassModal
      open={initial !== null}
      onClose={onClose}
      title={initial === "new" ? "Novo cliente" : "Alterar dados do cliente"}
      description="Guardado apenas nesta sessão até a persistência estar disponível (Fase 3)."
      footer={
        <>
          <GlassButton onClick={onClose}>Cancelar</GlassButton>
          <GlassButton variant="accent" type="submit" form={formId}>
            Guardar cliente
          </GlassButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <Field label="Nome ou denominação social *" error={errors.name} className="sm:col-span-2">
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={form.name} onChange={set("name")} autoComplete="organization" />}
        </Field>
        <Field label="NIF" error={errors.taxId} hint="Quando aplicável.">
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={form.taxId} onChange={set("taxId")} className="tabular" />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="email" value={form.email} onChange={set("email")} autoComplete="email" />}
        </Field>
        <Field label="Telefone">
          {(p) => <GlassInput id={p.id} type="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" />}
        </Field>
        <Field label="País">
          {(p) => <GlassInput id={p.id} value={form.country} onChange={set("country")} autoComplete="country-name" />}
        </Field>
        <Field label="Morada" className="sm:col-span-2">
          {(p) => <GlassInput id={p.id} value={form.address} onChange={set("address")} autoComplete="street-address" />}
        </Field>
        <Field label="Município">
          {(p) => <GlassInput id={p.id} value={form.municipality} onChange={set("municipality")} />}
        </Field>
        <Field label="Província">
          {(p) => <GlassInput id={p.id} value={form.province} onChange={set("province")} />}
        </Field>
        <p className={cn("text-[11px] text-ink-subtle sm:col-span-2")}>
          Outros dados fiscais ficarão configuráveis quando os requisitos forem confirmados.
        </p>
      </form>
    </GlassModal>
  );
}
