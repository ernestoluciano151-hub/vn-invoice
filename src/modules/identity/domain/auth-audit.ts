import type { AuditEntry } from "@/modules/audit/domain/audit-entry";

/**
 * Que evento de auditoria resulta de cada pedido ao Better Auth. Puro: recebe só dados simples,
 * tirados do contexto do pedido pelo hook em auth.ts.
 */
export type AuthRequestFacts = {
  path: string;
  ok: boolean;
  errorCode?: string | null;
  /** Corpo da resposta quando correu bem. */
  returned?: unknown;
  /** Sessão que já existia no pedido (rotas com sessão obrigatória). */
  sessionUserId?: string | null;
  sessionTenantId?: string | null;
  /** Sessão criada por este pedido (login). */
  newSessionUserId?: string | null;
  newSessionTenantId?: string | null;
  /** O pedido trazia o cookie do segundo passo do login (2FA). */
  inTwoFactorSignIn?: boolean;
  /** Email do pedido de login, já em hash. */
  emailHash?: string | null;
};

type Event = Omit<AuditEntry, "ip" | "userAgent">;

function field(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object") return null;
  const inner = (value as Record<string, unknown>)[key];
  return typeof inner === "string" ? inner : null;
}

function nested(value: unknown, key: string): unknown {
  return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : null;
}

export function describeAuthEvent(facts: AuthRequestFacts): Event | null {
  const { path, ok, returned } = facts;
  const actorId = facts.sessionUserId ?? null;

  switch (path) {
    case "/sign-up/email":
      return ok ? { action: "auth.sign_up", actorId: field(nested(returned, "user"), "id") } : null;

    case "/sign-in/email":
      if (!ok) {
        return {
          action: "auth.sign_in_failed",
          targetType: "email_hash",
          targetId: facts.emailHash ?? null,
          metadata: { reason: facts.errorCode ?? "unknown" },
        };
      }
      if (nested(returned, "twoFactorRedirect") === true) {
        return { action: "auth.sign_in_two_factor_required", targetType: "email_hash", targetId: facts.emailHash ?? null };
      }
      return {
        action: "auth.sign_in",
        actorId: facts.newSessionUserId ?? null,
        tenantId: facts.newSessionTenantId ?? null,
        metadata: { method: "password" },
      };

    case "/two-factor/verify-totp":
    case "/two-factor/verify-backup-code": {
      // A activação do 2FA (verify-totp com sessão) é registada pelo hook do utilizador.
      if (!facts.inTwoFactorSignIn) return null;
      const method = path.endsWith("totp") ? "totp" : "backup_code";
      if (!ok) return { action: "auth.two_factor_failed", metadata: { method, reason: facts.errorCode ?? "unknown" } };
      return {
        action: "auth.sign_in",
        actorId: facts.newSessionUserId ?? null,
        tenantId: facts.newSessionTenantId ?? null,
        metadata: { method: `password+${method}` },
      };
    }

    case "/two-factor/disable":
      return ok ? { action: "auth.two_factor_disabled", actorId, targetType: "user", targetId: actorId } : null;

    case "/two-factor/generate-backup-codes":
      return ok ? { action: "auth.backup_codes_regenerated", actorId, targetType: "user", targetId: actorId } : null;

    case "/organization/create":
    case "/organization/update": {
      if (!ok) return null;
      const tenantId = field(returned, "id");
      return {
        action: path.endsWith("create") ? "tenant.created" : "tenant.updated",
        actorId,
        tenantId,
        targetType: "tenant",
        targetId: tenantId,
      };
    }

    case "/organization/set-active": {
      if (!ok) return null;
      const tenantId = field(returned, "id");
      return { action: "tenant.switched", actorId, tenantId, targetType: "tenant", targetId: tenantId };
    }

    case "/organization/invite-member":
    case "/organization/cancel-invitation":
    case "/organization/reject-invitation": {
      if (!ok) return null;
      const invitation = path === "/organization/invite-member" ? returned : nested(returned, "invitation") ?? returned;
      const action =
        path === "/organization/invite-member"
          ? "member.invited"
          : path === "/organization/cancel-invitation"
            ? "member.invitation_cancelled"
            : "member.invitation_rejected";
      return {
        action,
        actorId,
        tenantId: field(invitation, "organizationId"),
        targetType: "invitation",
        targetId: field(invitation, "id"),
        metadata: { role: field(invitation, "role") },
      };
    }

    case "/organization/accept-invitation": {
      if (!ok) return null;
      const member = nested(returned, "member");
      return {
        action: "member.joined",
        actorId,
        tenantId: field(member, "organizationId"),
        targetType: "member",
        targetId: field(member, "id"),
        metadata: { role: field(member, "role"), invitationId: field(nested(returned, "invitation"), "id") },
      };
    }

    case "/organization/update-member-role":
    case "/organization/remove-member": {
      if (!ok) return null;
      const member = path.endsWith("role") ? returned : nested(returned, "member");
      return {
        action: path.endsWith("role") ? "member.role_changed" : "member.removed",
        actorId,
        tenantId: field(member, "organizationId"),
        targetType: "member",
        targetId: field(member, "id"),
        metadata: { role: field(member, "role") },
      };
    }

    default:
      return null;
  }
}
