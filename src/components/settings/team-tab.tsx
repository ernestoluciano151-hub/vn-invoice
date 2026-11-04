"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Mail, RotateCw, Send, Trash2, Users, X } from "lucide-react";
import {
  cancelTeamInvitation,
  changeTeamMemberRole,
  inviteTeamMember,
  loadTeam,
  removeTeamMember,
  resendTeamInvitation,
  type TeamMember,
  type TeamView,
} from "@/app/app/(workspace)/settings/team-actions";
import { GlassCard, GlassPanel, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { INVITABLE_ROLES, TENANT_ROLE_DESCRIPTIONS, TENANT_ROLE_LABELS } from "@/modules/authorization/domain/permissions";
import { looksLikeEmail } from "@/modules/identity/messages";

type InvitableRole = (typeof INVITABLE_ROLES)[number];

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", timeZone: "Africa/Luanda" });

/**
 * Utilizadores e perfis da empresa: quem está na equipa, os convites por aceitar e o limite do plano.
 * O servidor decide tudo (permissões, limite, proprietário); aqui só se antecipa e se mostra o resultado.
 */
export function TeamTab() {
  const toast = useToast();
  const [team, setTeam] = useState<TeamView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TeamMember | null>(null);

  const reload = useCallback(async () => {
    const result = await loadTeam();
    if (result.ok) {
      setTeam(result.value);
      setLoadError(null);
    } else setLoadError(result.error);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadTeam().then((result) => {
      if (cancelled) return;
      if (result.ok) setTeam(result.value);
      else setLoadError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(key: string, action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
    setBusy(key);
    const result = await action();
    setBusy(null);
    if (!result.ok) {
      toast({ tone: "error", title: "Não foi possível concluir", description: result.error });
      return false;
    }
    toast({ tone: "success", title: success });
    await reload();
    return true;
  }

  if (loadError) {
    return (
      <GlassCard className="flex flex-col gap-2">
        <SectionHeader icon={<Users className="size-5" />} title="Utilizadores e perfis" />
        <p className="text-sm text-ink-muted sm:text-xs">{loadError}</p>
      </GlassCard>
    );
  }
  if (!team) {
    return (
      <GlassCard>
        <p className="text-sm text-ink-subtle sm:text-xs">A carregar a equipa…</p>
      </GlassCard>
    );
  }

  const full = team.seats.used >= team.seats.limit;

  return (
    <div className="flex flex-col gap-4">
      <GlassCard className="flex flex-col gap-4">
        <SectionHeader
          icon={<Users className="size-5" />}
          title="Utilizadores e perfis"
          description="Quem trabalha nesta empresa no VN INVOICE e o que cada pessoa pode fazer."
          action={
            <StatusBadge tone={full ? "warning" : "neutral"} dot={false}>
              {team.seats.used} de {team.seats.limit} lugares
            </StatusBadge>
          }
        />
        <ul className="flex flex-col gap-2" aria-label="Equipa">
          {team.members.map((m) => (
            <MemberRow
              key={m.id}
              member={m}
              canChangeRole={team.can.changeRole && m.role !== "owner" && !m.isYou}
              canRemove={team.can.remove && m.role !== "owner" && !m.isYou}
              busy={busy === `role:${m.id}`}
              onRole={(role) => run(`role:${m.id}`, () => changeTeamMemberRole({ memberId: m.id, role }), `${m.name} passou a ${TENANT_ROLE_LABELS[role]}`)}
              onRemove={() => setRemoving(m)}
            />
          ))}
        </ul>
        <p className="text-[11px] text-ink-subtle">Contam para o limite as pessoas da equipa e os convites por aceitar.</p>
      </GlassCard>

      {(team.invitations.length > 0 || team.can.invite) && (
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader icon={<Mail className="size-5" />} tone="indigo" title="Convites" description="O convite segue por email e vale 7 dias. A pessoa entra com esse mesmo email." />
          {team.can.invite && <InviteForm full={full} onInvite={(email, role) => run("invite", () => inviteTeamMember({ email, role }), `Convite enviado para ${email}`)} />}
          {team.invitations.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Convites por aceitar">
              {team.invitations.map((i) => (
                <li key={i.id}>
                  <GlassPanel className="flex flex-wrap items-center justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink sm:text-xs">{i.email}</span>
                      <span className="text-[11px] text-ink-subtle">
                        {TENANT_ROLE_LABELS[i.role]} · por aceitar até {DATE.format(new Date(i.expiresAt))}
                      </span>
                    </span>
                    {team.can.invite && (
                      <span className="flex gap-1.5">
                        <GlassButton size="sm" loading={busy === `resend:${i.id}`} onClick={() => run(`resend:${i.id}`, () => resendTeamInvitation(i.id), `Convite reenviado para ${i.email}`)}>
                          <RotateCw aria-hidden className="size-3.5" />
                          Reenviar
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          variant="danger"
                          aria-label={`Cancelar o convite de ${i.email}`}
                          loading={busy === `cancel:${i.id}`}
                          onClick={() => run(`cancel:${i.id}`, () => cancelTeamInvitation(i.id), "Convite cancelado")}
                        >
                          <X aria-hidden className="size-3.5" />
                          Cancelar
                        </GlassButton>
                      </span>
                    )}
                  </GlassPanel>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const done = await run(`remove:${removing.id}`, () => removeTeamMember(removing.id), `${removing.name} saiu da equipa`);
          if (done) setRemoving(null);
        }}
        loading={removing !== null && busy === `remove:${removing.id}`}
        title={removing ? `Retirar ${removing.name} da equipa?` : ""}
        description="Deixa de entrar nesta empresa a partir de agora. Os documentos que emitiu ficam guardados, tal como estão. Pode voltar a convidá-la mais tarde."
        confirmLabel="Retirar"
        tone="dark"
      />
    </div>
  );
}

function MemberRow({
  member,
  canChangeRole,
  canRemove,
  busy,
  onRole,
  onRemove,
}: {
  member: TeamMember;
  canChangeRole: boolean;
  canRemove: boolean;
  busy: boolean;
  onRole: (role: InvitableRole) => void;
  onRemove: () => void;
}) {
  return (
    <li>
      <GlassPanel className="flex flex-wrap items-center justify-between gap-3 p-3">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-semibold text-ink sm:text-xs">
            <span className="truncate">{member.name}</span>
            {member.isYou && (
              <StatusBadge tone="info" dot={false}>
                Você
              </StatusBadge>
            )}
          </span>
          <span className="block truncate text-[11px] text-ink-subtle">{member.email}</span>
        </span>
        <span className="flex items-center gap-1.5">
          {canChangeRole ? (
            <GlassSelect
              aria-label={`Papel de ${member.name}`}
              value={member.role}
              disabled={busy}
              onChange={(e) => onRole(e.target.value as InvitableRole)}
              className="min-w-36"
            >
              {INVITABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {TENANT_ROLE_LABELS[r]}
                </option>
              ))}
            </GlassSelect>
          ) : (
            <StatusBadge tone={member.role === "owner" ? "success" : "neutral"} dot={false}>
              {TENANT_ROLE_LABELS[member.role]}
            </StatusBadge>
          )}
          {canRemove && (
            <GlassButton size="sm" variant="danger" aria-label={`Retirar ${member.name} da equipa`} onClick={onRemove}>
              <Trash2 aria-hidden className="size-3.5" />
            </GlassButton>
          )}
        </span>
      </GlassPanel>
    </li>
  );
}

function InviteForm({ full, onInvite }: { full: boolean; onInvite: (email: string, role: InvitableRole) => Promise<boolean> }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitableRole>("operator");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!looksLikeEmail(email.trim())) return setError("Este email não parece válido.");
    const sent = email.trim();
    setError(null);
    setSending(true);
    const done = await onInvite(sent, role);
    setSending(false);
    // A lista recarrega antes de chegar aqui: não apaga o que entretanto se começou a escrever.
    if (done) setEmail((current) => (current.trim() === sent ? "" : current));
  }

  if (full) {
    return (
      <p className="rounded-control bg-amber-50/80 px-3 py-2 text-xs text-warning-ink">
        Chegou ao limite de utilizadores do seu plano. Para convidar outra pessoa, cancele um convite ou retire alguém da equipa.
      </p>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_12rem_auto]">
      <Field label="Email da pessoa" error={error ?? undefined}>
        {(p) => (
          <GlassInput
            id={p.id}
            type="email"
            autoComplete="off"
            aria-describedby={p.describedBy}
            invalid={p.invalid}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder="nome@empresa.ao"
          />
        )}
      </Field>
      <Field label="Papel">
        {(p) => (
          <GlassSelect id={p.id} aria-describedby="invite-role-description" value={role} onChange={(e) => setRole(e.target.value as InvitableRole)}>
            {INVITABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {TENANT_ROLE_LABELS[r]}
              </option>
            ))}
          </GlassSelect>
        )}
      </Field>
      <GlassButton type="submit" variant="accent" loading={sending} className="sm:mt-6">
        <Send aria-hidden className="size-3.5" />
        Enviar convite
      </GlassButton>
      <p id="invite-role-description" className="text-[11px] text-ink-subtle sm:col-span-3">
        {TENANT_ROLE_DESCRIPTIONS[role]}
      </p>
    </form>
  );
}
