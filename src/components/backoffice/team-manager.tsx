"use client";

import { useState, type FormEvent } from "react";
import { Mail, UserPlus } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect, GlassTextarea } from "@/components/ui/field";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassModal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { PLATFORM_ROLE_LABELS, PLATFORM_ROLES, type PlatformRole } from "@/modules/platform-admin/domain/permissions";
import type { TeamChange } from "@/modules/platform-admin/domain/team";
import type { TeamRow } from "@/modules/platform-admin/team-store";
import { inviteTeamMember, updateTeamMember } from "@/app/backoffice/(staff)/equipa/actions";

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

type Pending = { member: TeamRow; kind: TeamChange["kind"] };

const KIND_COPY: Record<TeamChange["kind"], { title: string; button: string; text: string }> = {
  role: { title: "Mudar o papel", button: "Mudar o papel", text: "O novo papel vale a partir do próximo clique desta pessoa." },
  deactivate: { title: "Desactivar a conta", button: "Desactivar", text: "A pessoa sai já de todas as sessões e deixa de conseguir entrar. A conta não se apaga." },
  reactivate: { title: "Reactivar a conta", button: "Reactivar", text: "A pessoa volta a conseguir entrar com a senha e o código da aplicação." },
  reset_two_factor: {
    title: "Repor a verificação em dois passos",
    button: "Repor",
    text: "Use quando a pessoa perdeu o telemóvel. Sai de todas as sessões e, ao entrar, activa a verificação com o telemóvel novo.",
  },
  send_link: { title: "Enviar o link da senha", button: "Enviar", text: "Enviamos para o email da pessoa um link para definir a senha, válido 24 horas." },
};

export function TeamManager({ team, you }: { team: TeamRow[]; you: string }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <InviteCard onDone={setMessage} />
      {message && (
        <p role="status" className="rounded-control bg-emerald-50/90 px-3 py-2 text-xs font-semibold text-success-ink">
          {message}
        </p>
      )}
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Pessoa</th>
              <th className="px-4 py-3 font-semibold">Papel</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">Último acesso</th>
              <th className="px-4 py-3 font-semibold">
                <span className="sr-only">Acções</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {team.map((member) => {
              const isYou = member.id === you;
              return (
                <tr key={member.id} className="border-b border-white/40 last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">
                      {member.name}
                      {isYou && <span className="ml-1 text-ink-subtle">(você)</span>}
                    </p>
                    <p className="text-ink-subtle">{member.email}</p>
                  </td>
                  <td className="px-4 py-3 text-ink">{PLATFORM_ROLE_LABELS[member.role]}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {!member.active ? (
                        <StatusBadge tone="neutral">Desactivada</StatusBadge>
                      ) : !member.hasPassword ? (
                        <StatusBadge tone="info">Convite enviado</StatusBadge>
                      ) : member.twoFactorEnabled ? (
                        <StatusBadge tone="success">Activa</StatusBadge>
                      ) : (
                        <StatusBadge tone="warning">Falta o 2FA</StatusBadge>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-muted">{member.lastSeenAt ? DATE_TIME.format(new Date(member.lastSeenAt)) : "Nunca"}</td>
                  <td className="px-4 py-3">
                    {!isYou && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {member.active ? (
                          <>
                            <GlassButton size="sm" onClick={() => setPending({ member, kind: "role" })}>
                              Papel
                            </GlassButton>
                            <GlassButton size="sm" onClick={() => setPending({ member, kind: "send_link" })}>
                              Enviar link
                            </GlassButton>
                            {member.twoFactorEnabled && (
                              <GlassButton size="sm" onClick={() => setPending({ member, kind: "reset_two_factor" })}>
                                Repor 2FA
                              </GlassButton>
                            )}
                            <GlassButton size="sm" variant="danger" onClick={() => setPending({ member, kind: "deactivate" })}>
                              Desactivar
                            </GlassButton>
                          </>
                        ) : (
                          <GlassButton size="sm" onClick={() => setPending({ member, kind: "reactivate" })}>
                            Reactivar
                          </GlassButton>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </GlassCard>
      {pending && (
        <ChangeDialog
          pending={pending}
          onClose={() => setPending(null)}
          onDone={(text) => {
            setPending(null);
            setMessage(text);
          }}
        />
      )}
    </div>
  );
}

function InviteCard({ onDone }: { onDone: (message: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<PlatformRole>("SUPPORT");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    const result = await inviteTeamMember({ name, email, role });
    setLoading(false);
    if (!result.ok) return setError(result.error);
    onDone(`Convite enviado para ${email.trim()}. A pessoa define a senha pelo link e depois activa a verificação em dois passos.`);
    setName("");
    setEmail("");
  }

  return (
    <GlassCard>
      <SectionHeader icon={<UserPlus className="size-5" />} title="Convidar para a equipa" description="A pessoa recebe um link para definir a senha. Só entra depois de activar a verificação em dois passos." />
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] sm:items-end" noValidate>
        <Field label="Nome">{({ id }) => <GlassInput id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}</Field>
        <Field label="Email">
          {({ id }) => <GlassInput id={id} type="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label="Papel">
          {({ id }) => (
            <GlassSelect id={id} value={role} onChange={(e) => setRole(e.target.value as PlatformRole)}>
              {PLATFORM_ROLES.map((r) => (
                <option key={r} value={r}>
                  {PLATFORM_ROLE_LABELS[r]}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <GlassButton type="submit" variant="accent" loading={loading}>
          Convidar
        </GlassButton>
        {error && (
          <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink sm:col-span-4">
            {error}
          </p>
        )}
      </form>
    </GlassCard>
  );
}

function ChangeDialog({ pending, onClose, onDone }: { pending: Pending; onClose: () => void; onDone: (message: string) => void }) {
  const { member, kind } = pending;
  const copy = KIND_COPY[kind];
  const [reason, setReason] = useState("");
  const [newRole, setNewRole] = useState<PlatformRole>(member.role);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsReason = kind !== "send_link";

  async function confirm() {
    setLoading(true);
    setError(null);
    const result = await updateTeamMember({ targetId: member.id, kind, newRole: kind === "role" ? newRole : undefined, reason: needsReason ? reason : undefined });
    setLoading(false);
    if (!result.ok) return setError(result.error);
    onDone(kind === "send_link" ? `Link enviado para ${member.email}.` : `Feito: ${copy.title.toLowerCase()} de ${member.name}.`);
  }

  return (
    <GlassModal
      open
      onClose={onClose}
      size="sm"
      title={copy.title}
      description={`${member.name} · ${member.email}`}
      footer={
        <>
          <GlassButton onClick={onClose}>Cancelar</GlassButton>
          <GlassButton variant={kind === "deactivate" ? "danger" : "accent"} loading={loading} onClick={confirm}>
            {copy.button}
          </GlassButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-relaxed text-ink-muted">{copy.text}</p>
        {kind === "role" && (
          <Field label="Novo papel">
            {({ id }) => (
              <GlassSelect id={id} value={newRole} onChange={(e) => setNewRole(e.target.value as PlatformRole)}>
                {PLATFORM_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {PLATFORM_ROLE_LABELS[r]}
                  </option>
                ))}
              </GlassSelect>
            )}
          </Field>
        )}
        {needsReason && (
          <Field label="Motivo">{({ id }) => <GlassTextarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Fica no registo de auditoria." />}</Field>
        )}
        {error && (
          <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
            {error}
          </p>
        )}
      </div>
    </GlassModal>
  );
}
