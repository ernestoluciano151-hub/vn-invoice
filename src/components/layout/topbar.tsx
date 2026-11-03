"use client";

import { useState, type FormEvent } from "react";
import { Bell, Plus, Search, ShieldCheck, Wallet } from "lucide-react";
import Link from "next/link";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { EmptyState, InDevelopmentState } from "@/components/ui/states";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { initials } from "@/modules/identity/messages";
import { useAccount } from "./account-context";
import { BrandMark } from "./brand";
import { MobileNav } from "./mobile-nav";

function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (query.trim()) setSubmitted(query.trim());
  }

  return (
    <div className="relative w-full max-w-md">
      <form role="search" onSubmit={onSubmit}>
        <label htmlFor="global-search" className="sr-only">
          Pesquisar facturas, clientes, produtos e serviços
        </label>
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <input
          id="global-search"
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSubmitted(null);
          }}
          placeholder="Pesquisar facturas, clientes, NIF…"
          className="glass-input min-h-10 w-full rounded-control py-2 pl-10 pr-4 text-xs font-medium"
        />
      </form>
      {submitted && (
        <div role="status" className="glass animate-fade-up absolute left-0 right-0 top-full z-50 mt-2 rounded-control p-1">
          <InDevelopmentState
            phase="Fase 5"
            description={<>A pesquisa global por «{submitted}» ficará disponível quando os documentos e clientes forem persistidos.</>}
          />
        </div>
      )}
    </div>
  );
}

function NotificationCenter() {
  return (
    <Popover
      label="Notificações"
      trigger={({ toggle, aria }) => (
        <GlassButton size="icon" onClick={toggle} aria-label="Notificações" {...aria}>
          <Bell className="size-[18px]" />
        </GlassButton>
      )}
    >
      {() => (
        <div>
          <p className="px-3 pt-2 font-display text-sm font-bold">Notificações</p>
          <EmptyState title="Sem notificações" description="Os avisos de vencimentos, pagamentos e subscrição aparecerão aqui." className="py-6" />
        </div>
      )}
    </Popover>
  );
}

function UserMenu() {
  const account = useAccount();
  return (
    <Popover
      label="Conta"
      trigger={({ toggle, aria }) => (
        <button
          type="button"
          onClick={toggle}
          {...aria}
          aria-label={`Menu da conta de ${account.userName}`}
          className="focus-ring flex items-center gap-2.5 rounded-control border-l border-white/40 pl-2 sm:pl-3"
        >
          <span className="flex size-9 items-center justify-center rounded-control bg-gradient-to-br from-slate-700 to-slate-900 font-display text-xs font-bold text-white ring-2 ring-white">
            {initials(account.userName)}
          </span>
          <span className="hidden flex-col text-left xl:flex">
            <span className="font-display text-xs font-bold leading-tight text-ink">{account.userName}</span>
            <span className="text-[11px] font-medium leading-tight text-ink-subtle">{account.tenantName}</span>
          </span>
        </button>
      )}
    >
      {(close) => (
        <div className="p-2">
          <p className="font-display text-sm font-bold">{account.userName}</p>
          <p className="truncate text-xs text-ink-subtle">{account.userEmail}</p>
          <p className="mt-1 text-xs text-ink-subtle">
            {account.roleLabel} · {account.tenantName}
          </p>
          <div className="mt-3 flex flex-col gap-0.5 border-t border-white/50 pt-2">
            <Link
              href="/app/conta"
              onClick={close}
              className="focus-ring inline-flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-ink-muted hover:bg-white/70 hover:text-ink"
            >
              <ShieldCheck aria-hidden className="size-4" />
              A minha conta e segurança
            </Link>
            <SignOutButton className="w-full rounded-xl px-2.5 py-2 text-xs text-ink-muted hover:bg-red-50/70 hover:text-danger-ink" />
          </div>
        </div>
      )}
    </Popover>
  );
}

export function Topbar() {
  return (
    <header className="glass sticky top-3 z-30 mb-5 flex h-16 items-center justify-between gap-3 rounded-glass px-3 sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <MobileNav />
        <BrandMark className="lg:hidden" />
        <div className="hidden flex-1 md:block">
          <GlobalSearch />
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        <div
          className="glass-subtle hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink-muted sm:flex"
          title="Moeda principal: Kwanza angolano"
        >
          <Wallet aria-hidden className="size-3.5 text-primary" />
          <span className="tabular">AOA · Kz</span>
        </div>
        <GlassLinkButton href="/app/invoices/new" variant="accent" size="md" aria-label="Nova factura">
          <Plus aria-hidden className="size-4" />
          <span className="hidden sm:inline">Nova factura</span>
        </GlassLinkButton>
        <NotificationCenter />
        <UserMenu />
      </div>
    </header>
  );
}
