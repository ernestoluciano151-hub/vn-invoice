import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { recordPlatformAudit } from "./audit";
import { platformAuth } from "./auth";
import { isPlatformHost, loadPlatformConfig } from "./domain/config";
import { isPlatformRole, PLATFORM_NOT_ALLOWED, platformCan, type PlatformPermission, type PlatformRole } from "./domain/permissions";
import { isIdle, shouldRecordActivity } from "./domain/session-policy";

/**
 * Guardas do backoffice (doc. 03 §1, D-33). Separadas das da empresa: `requireTenantContext` não serve aqui e
 * estas não servem na área de cliente. Cada página e cada acção chama uma delas; o proxy só encaminha.
 *
 * Por ordem: o pedido veio pelo endereço do backoffice; há sessão da equipa; a conta está activa e tem um papel
 * válido; a sessão não está parada há 30 minutos; o 2FA está activo (sem ele só abre a página de activação);
 * e o papel tem a permissão pedida.
 */
export const PLATFORM_HOME = "/backoffice";
export const PLATFORM_SIGN_IN = "/backoffice/entrar";
export const PLATFORM_ENROL = "/backoffice/activar-dois-passos";

export type PlatformContext = {
  userId: string;
  name: string;
  email: string;
  role: PlatformRole;
  sessionId: string;
  twoFactorEnabled: boolean;
  can: (permission: PlatformPermission) => boolean;
};

export type Resolution =
  | { kind: "ok"; context: PlatformContext }
  | { kind: "not_found" }
  | { kind: "signed_out"; reason?: "idle" | "inactive" }
  | { kind: "needs_two_factor"; context: PlatformContext };

/** O pedido chegou pelo endereço do backoffice? Fora dele, o backoffice não existe (404). */
export async function onPlatformHost(): Promise<boolean> {
  return isPlatformHost(loadPlatformConfig(process.env), (await headers()).get("host"));
}

/** Estado da sessão da equipa neste pedido, sem redireccionar (para acções que decidem sozinhas). */
export async function resolvePlatformSession(): Promise<Resolution> {
  return resolve();
}

/** Uma vez por pedido: o layout e a página partilham o resultado (sem gravar nem auditar duas vezes). */
const resolve = cache(async (): Promise<Resolution> => {
  if (!(await onPlatformHost())) return { kind: "not_found" };
  const requestHeaders = await headers();
  const session = await platformAuth().api.getSession({ headers: requestHeaders });
  if (!session) return { kind: "signed_out" };

  const [user, row] = await Promise.all([
    prisma.platformUser.findUnique({ where: { id: session.user.id }, select: { role: true, active: true, twoFactorEnabled: true, name: true, email: true } }),
    prisma.platformSession.findUnique({ where: { id: session.session.id }, select: { lastActivityAt: true } }),
  ]);
  if (!user || !row || !user.active || !isPlatformRole(user.role)) {
    await prisma.platformSession.deleteMany({ where: { id: session.session.id } });
    return { kind: "signed_out", reason: "inactive" };
  }

  const now = new Date();
  if (isIdle(row.lastActivityAt, now)) {
    // Só quem apagou a sessão regista o fim (dois pedidos ao mesmo tempo não duplicam a auditoria).
    const { count } = await prisma.platformSession.deleteMany({ where: { id: session.session.id } });
    if (count) {
      await recordPlatformAudit({ action: "platform.session_idle_expired", actorId: session.user.id, actorRole: user.role, targetType: "platform_session", targetId: session.session.id });
    }
    return { kind: "signed_out", reason: "idle" };
  }
  if (shouldRecordActivity(row.lastActivityAt, now)) {
    await prisma.$transaction([
      prisma.platformSession.update({ where: { id: session.session.id }, data: { lastActivityAt: now } }),
      prisma.platformUser.update({ where: { id: session.user.id }, data: { lastSeenAt: now } }),
    ]);
  }

  const role = user.role;
  const context: PlatformContext = {
    userId: session.user.id,
    name: user.name,
    email: user.email,
    role,
    sessionId: session.session.id,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    can: (permission) => platformCan(role, permission),
  };
  return context.twoFactorEnabled ? { kind: "ok", context } : { kind: "needs_two_factor", context };
});

function signInPath(reason?: "idle" | "inactive"): string {
  return reason === "idle" ? `${PLATFORM_SIGN_IN}?motivo=inactividade` : PLATFORM_SIGN_IN;
}

/** Para páginas: sessão completa (com 2FA). Sem ela, vai para a entrada ou para a activação do 2FA. */
export async function requirePlatformSession(): Promise<PlatformContext> {
  const result = await resolve();
  if (result.kind === "not_found") notFound();
  if (result.kind === "signed_out") redirect(signInPath(result.reason));
  if (result.kind === "needs_two_factor") redirect(PLATFORM_ENROL);
  return result.context;
}

/** Para a página de activação do 2FA: sessão com senha, ainda sem 2FA. */
export async function requirePlatformEnrolment(): Promise<PlatformContext> {
  const result = await resolve();
  if (result.kind === "not_found") notFound();
  if (result.kind === "signed_out") redirect(signInPath(result.reason));
  if (result.kind === "ok") redirect(PLATFORM_HOME);
  return result.context;
}

/** Para páginas que precisam de uma permissão: sem ela, a página não existe para este papel. */
export async function requirePlatformPermission(permission: PlatformPermission): Promise<PlatformContext> {
  const context = await requirePlatformSession();
  if (!context.can(permission)) notFound();
  return context;
}

/** Para as páginas de entrada: no endereço errado não existem; com sessão completa, vão para o painel. */
export async function requirePlatformGuest(): Promise<void> {
  const result = await resolve();
  if (result.kind === "not_found") notFound();
  if (result.kind === "ok") redirect(PLATFORM_HOME);
  if (result.kind === "needs_two_factor") redirect(PLATFORM_ENROL);
}

export type PlatformActionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
export const platformOk = <T,>(value: T): PlatformActionResult<T> => ({ ok: true, value });
export const platformFailure = (error: string): PlatformActionResult<never> => ({ ok: false, error });

export const PLATFORM_NO_SESSION = "A sua sessão do backoffice terminou. Entre outra vez para continuar.";

/** Para acções do servidor: nunca lança para o cliente; devolve o contexto ou o motivo da recusa. */
export async function platformAction(permission: PlatformPermission): Promise<PlatformActionResult<PlatformContext>> {
  const result = await resolve();
  if (result.kind === "not_found") return platformFailure(PLATFORM_NOT_ALLOWED);
  if (result.kind !== "ok") return platformFailure(PLATFORM_NO_SESSION);
  if (!result.context.can(permission)) return platformFailure(PLATFORM_NOT_ALLOWED);
  return platformOk(result.context);
}

/** IP e user agent do pedido actual, para a auditoria (o IP grava-se em hash). */
export async function platformRequestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip");
  return { ip: forwarded || null, userAgent: requestHeaders.get("user-agent") };
}

/** Quem faz a acção, para os registos: a guarda da permissão e os dados do pedido (o IP grava-se em hash). */
export type PlatformActor = { userId: string; role: PlatformRole; ip: string | null; userAgent: string | null };

export async function platformActor(permission: PlatformPermission): Promise<PlatformActionResult<PlatformActor>> {
  const guard = await platformAction(permission);
  if (!guard.ok) return guard;
  return platformOk({ userId: guard.value.userId, role: guard.value.role, ...(await platformRequestMeta()) });
}
