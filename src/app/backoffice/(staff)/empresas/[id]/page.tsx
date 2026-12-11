import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AgtKeyPanel } from "@/components/backoffice/agt-key-panel";
import { CompanyActions, CompanyNoteForm } from "@/components/backoffice/company-actions";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { prisma } from "@/lib/server/prisma";
import { agtKeyPanel } from "@/modules/platform-admin/agt-keys-store";
import { assistedGrant } from "@/modules/platform-admin/assisted-view";
import { companyFile } from "@/modules/platform-admin/companies-store";
import { DURATION_LABELS, MEMBER_ROLE_LABELS, PAYMENT_STATUS_LABELS, STATUS_LABELS, STATUS_TONES } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Ficha da empresa" };

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Luanda" });
const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const day = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "Sem data");
const TIME = new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const moment = (iso: string | null) => (iso ? DATE_TIME.format(new Date(iso)) : "Nunca");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const context = await requirePlatformPermission("company.read");
  const { id } = await params;
  const file = await companyFile(id, (permission) => context.can(permission));
  if (!file) notFound();
  const sub = file.subscription;
  const canAssist = context.can("company.assisted_read");
  const grant = canAssist ? await assistedGrant(file.id) : null;
  const agtKey = context.can("agt.keys.manage") ? await agtKeyPanel(prisma, file.id, process.env) : null;

  return (
    <>
      <PageHeader
        title={file.name}
        description={
          <>
            <Link href="/backoffice/empresas" className="text-slate-300 hover:underline">
              Empresas
            </Link>{" "}
            · {file.taxId ? `NIF ${file.taxId}` : "Sem NIF"} · criada a {day(file.createdAt)}
          </>
        }
        actions={<CompanyActions tenantId={file.id} suspended={sub?.stored === "suspended"} can={{ suspend: context.can("company.suspend"), revoke: context.can("company.revoke_sessions") }} />}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Identificação">
          <Facts
            items={[
              ["NIF", file.taxId ?? "Por indicar"],
              ["Email", file.email ?? "Por indicar"],
              ["Telefone", file.phone ?? "Por indicar"],
              ["Local", file.place ?? "Por indicar"],
            ]}
          />
          {file.sameNameCount > 0 && (
            <p className="mt-3 rounded-control bg-amber-50/85 px-3 py-2 text-xs font-semibold text-warning-ink">
              Há {file.sameNameCount} {file.sameNameCount === 1 ? "outra empresa" : "outras empresas"} com o mesmo nome. É só um sinal para rever, nada é bloqueado.
            </p>
          )}
        </Section>

        <Section title="Subscrição">
          {sub ? (
            <>
              <div className="mb-3 flex flex-wrap gap-2">
                {sub.status && <StatusBadge tone={STATUS_TONES[sub.status]}>{STATUS_LABELS[sub.status]}</StatusBadge>}
                {sub.stored !== sub.status && <StatusBadge tone="neutral">Gravado: {STATUS_LABELS[sub.stored] ?? sub.stored}</StatusBadge>}
              </div>
              <Facts
                items={[
                  ["Plano", sub.planName ?? "Nenhum"],
                  ["Experiência", `${day(sub.trialStartedAt)} a ${day(sub.trialEndsAt)}`],
                  ["Fim do período pago", day(sub.periodEndsAt)],
                  ["Último estado desde", day(sub.statusChangedAt)],
                ]}
              />
            </>
          ) : (
            <p className="text-xs text-ink-subtle">Esta empresa ainda não tem subscrição.</p>
          )}
        </Section>

        <Section title="Pessoas">
          <ul className="flex flex-col gap-2 text-xs">
            {file.members.map((m) => (
              <li key={m.email} className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <span className="font-semibold text-ink">{m.name}</span> <span className="text-ink-subtle">{m.email}</span>
                </span>
                <span className="text-ink-muted">
                  {MEMBER_ROLE_LABELS[m.role] ?? m.role} · {m.twoFactorEnabled ? "com 2FA" : "sem 2FA"} · última entrada {moment(m.lastSignInAt)}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Documentos emitidos por mês">
          <p className="mb-2 text-[11px] text-ink-subtle">Só a contagem. O conteúdo dos documentos não aparece no backoffice.</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {file.usage.map((u) => (
              <div key={u.month} className="rounded-control bg-white/60 px-2 py-2 text-center">
                <p className="text-[11px] text-ink-subtle">{u.month}</p>
                <p className="font-display text-lg font-bold text-ink">{u.documents}</p>
              </div>
            ))}
          </div>
        </Section>

        {file.contracts && (
          <Section title="Contratos">
            {file.contracts.length ? (
              <ul className="flex flex-col gap-2 text-xs">
                {file.contracts.map((c) => (
                  <li key={c.id} className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {c.planName} · {DURATION_LABELS[c.duration] ?? c.duration}
                    </span>
                    <span className="text-ink-muted">
                      {day(c.startsAt)} a {day(c.endsAt)} · {formatMoney(c.paidAmount)}
                      {c.promoCode ? ` · código ${c.promoCode}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-subtle">Ainda sem contratos pagos.</p>
            )}
          </Section>
        )}

        {file.payments && (
          <Section title="Pagamentos">
            {file.payments.length ? (
              <ul className="flex flex-col gap-2 text-xs">
                {file.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2">
                    <span className="text-ink">
                      {formatMoney(p.amount)} · ref. {p.reference ?? "sem referência"}
                    </span>
                    <span className="text-ink-muted">
                      {PAYMENT_STATUS_LABELS[p.status] ?? p.status} · {moment(p.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-subtle">Sem pagamentos.</p>
            )}
          </Section>
        )}

        <Section title="Suspensões">
          {file.suspensions.length ? (
            <ul className="flex flex-col gap-3 text-xs">
              {file.suspensions.map((s) => (
                <li key={s.id}>
                  <p className="font-semibold text-ink">
                    Suspensa a {moment(s.suspendedAt)} por {s.suspendedBy}
                  </p>
                  <p className="text-ink-muted">Motivo: {s.reason}</p>
                  {s.liftedAt ? (
                    <p className="text-ink-muted">
                      Reactivada a {moment(s.liftedAt)} por {s.liftedBy} ({STATUS_LABELS[s.restoredStatus ?? ""] ?? s.restoredStatus}). Motivo: {s.liftReason}
                    </p>
                  ) : (
                    <StatusBadge tone="danger">Em curso</StatusBadge>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-subtle">Nunca foi suspensa.</p>
          )}
        </Section>

        {file.deletionRequests && (
          <Section title="Pedidos de eliminação">
            {file.deletionRequests.length ? (
              <ul className="flex flex-col gap-1 text-xs">
                {file.deletionRequests.map((d) => (
                  <li key={d.id} className="flex justify-between gap-2">
                    <Link href={`/backoffice/eliminacoes/${d.id}`} className="font-semibold text-primary hover:underline">
                      Pedido de {day(d.createdAt)}
                    </Link>
                    <span className="text-ink-muted">{d.status === "pending" ? "Por tratar" : "Cancelado pelo cliente"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-subtle">Nenhum pedido.</p>
            )}
          </Section>
        )}

        {canAssist && (
          <Section title="Acesso assistido">
            {grant ? (
              <>
                <p className="text-xs text-ink">
                  A empresa autorizou a consulta dos documentos até às {TIME.format(new Date(grant.expiresAt))}. Só leitura, e a empresa vê o que for aberto.
                </p>
                <Link href={`/backoffice/empresas/${file.id}/documentos`} className="mt-3 inline-block text-xs font-semibold text-primary hover:underline">
                  Ver os documentos
                </Link>
              </>
            ) : (
              <p className="text-xs text-ink-subtle">
                Sem autorização. Para ver os documentos, a empresa tem de autorizar em Configurações, Utilizadores, durante 1 hora.
              </p>
            )}
          </Section>
        )}

        {agtKey && (
          <Section title="Chave AGT">
            <AgtKeyPanel tenantId={file.id} panel={agtKey} />
          </Section>
        )}

        <Section title="Notas internas" className="lg:col-span-2">
          {context.can("company.notes") && <CompanyNoteForm tenantId={file.id} />}
          <ul className="mt-4 flex flex-col gap-3 text-xs">
            {file.notes.map((n) => (
              <li key={n.id} className="rounded-control bg-white/60 px-3 py-2">
                <p className="whitespace-pre-wrap text-ink">{n.body}</p>
                <p className="mt-1 text-ink-subtle">
                  {n.author} · {moment(n.createdAt)}
                </p>
              </li>
            ))}
            {!file.notes.length && <li className="text-ink-subtle">Ainda sem notas.</li>}
          </ul>
        </Section>
      </div>
    </>
  );
}

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <GlassCard className={className}>
      <h2 className="mb-3 font-display text-base font-bold text-ink">{title}</h2>
      {children}
    </GlassCard>
  );
}

function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-subtle">{label}</dt>
          <dd className="font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
