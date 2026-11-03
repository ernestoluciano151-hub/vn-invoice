"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { CheckCircle2, Mail, MapPin, Pencil, Phone, Search, User, UserPlus, X } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import { CustomerFormModal } from "@/components/customers/customers-manager";
import { customerInitials, type Customer } from "@/modules/customers/types";

/**
 * Cliente do documento. Escolhe-se da lista de clientes ou cria-se aqui mesmo.
 * O documento guarda uma cópia dos dados; "Alterar dados" actualiza o cliente
 * na lista e a cópia deste rascunho.
 */
export function CustomerSection({
  customer,
  customers,
  onSelect,
  onSaveCustomer,
  error,
  locked,
}: {
  customer: Customer | null;
  customers: Customer[];
  onSelect: (c: Customer | null) => void;
  /** Grava na lista de clientes; false se o armazenamento falhar. */
  onSaveCustomer: (c: Customer) => Promise<boolean>;
  error?: string;
  /** Nota de crédito/débito: o cliente é o do documento de origem. */
  locked?: boolean;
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

  const sorted = useMemo(() => [...customers].sort((a, b) => a.name.localeCompare(b.name, "pt")), [customers]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((c) => c.name.toLowerCase().includes(q) || c.taxId.toLowerCase().includes(q));
  }, [sorted, query]);

  const editingId = editing && editing !== "new" ? editing.id : null;
  const existingTaxIds = useMemo(
    () => new Set(customers.filter((c) => c.id !== editingId && c.taxId).map((c) => c.taxId.toUpperCase())),
    [customers, editingId],
  );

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
        title="Cliente"
        description={locked ? "O mesmo do documento de origem" : "A quem se destina o documento"}
        action={
          locked ? undefined : (
            <GlassButton onClick={() => openForm("new")}>
              <UserPlus aria-hidden className="size-4 text-primary" />
              Novo cliente
            </GlassButton>
          )
        }
      />

      <div className={cn("relative", locked && "hidden")}>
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
          placeholder={customer ? "Trocar de cliente…" : "Pesquisar cliente por nome ou NIF…"}
          className="glass-input min-h-11 w-full rounded-control py-2.5 pl-10 pr-10 text-sm font-semibold sm:text-xs"
        />
        {customer && <CheckCircle2 aria-hidden className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-success" />}
        {open && results.length === 0 && (
          <p role="status" className="glass animate-fade absolute inset-x-0 top-full z-20 mt-2 rounded-control px-3 py-3 text-xs text-ink-subtle">
            {customers.length === 0 ? "Ainda não tem clientes. Carregue em Novo cliente para criar o primeiro." : "Não encontrámos esse cliente. Carregue em Novo cliente para o criar."}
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
                  <span className="text-ink-subtle">{c.taxId ? `NIF ${c.taxId}` : "Consumidor final"}</span>
                </span>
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
                {customer.taxId ? (
                  <span className="tabular rounded-lg border border-white/90 bg-white/70 px-2 py-0.5 text-[11px] font-bold text-ink-muted">NIF {customer.taxId}</span>
                ) : (
                  <StatusBadge tone="info">Consumidor final</StatusBadge>
                )}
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
          <div className={cn("flex shrink-0 items-center gap-1 self-end sm:flex-col sm:items-end sm:self-start", locked && "hidden")}>
            <GlassButton size="sm" variant="ghost" onClick={() => openForm(customers.find((c) => c.id === customer.id) ?? customer)}>
              <Pencil aria-hidden className="size-3.5" />
              Alterar dados
            </GlassButton>
            <GlassButton size="sm" variant="danger" onClick={() => onSelect(null)}>
              <X aria-hidden className="size-3.5" />
              Remover
            </GlassButton>
          </div>
        </div>
      )}

      <CustomerFormModal
        key={formVersion}
        target={editing}
        existingTaxIds={existingTaxIds}
        onClose={() => setEditing(null)}
        onSave={async (c) => {
          if (!(await onSaveCustomer(c))) return;
          onSelect(c);
          setEditing(null);
        }}
      />
    </GlassCard>
  );
}
