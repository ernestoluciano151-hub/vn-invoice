"use server";

import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import QRCode from "qrcode";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { recordConsents } from "@/modules/communications/consent-store";
import { enqueueConsentSync } from "@/lib/server/marketing";
import { parseConsentChoices, type ConsentChoices } from "@/modules/communications/domain/consent";
import { parsePushChoices, type PushChoices } from "@/modules/communications/push/domain/categories";
import { parseSubscription } from "@/modules/communications/push/domain/payload";
import { pushConfig, pushScheduler, pushStore } from "@/lib/server/push";
import { auth } from "@/modules/identity/auth";
import { isOwnTotpUri } from "@/modules/identity/domain/totp-uri";
import { getSession } from "@/modules/identity/session";
import { refresh } from "next/cache";
import { prisma } from "@/lib/server/prisma";
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { parseDeletionReason } from "@/modules/tenancy/domain/deletion-request";
import { cancelDeletionRequest, createDeletionRequest } from "@/modules/tenancy/deletion-requests-store";

/**
 * Código QR (SVG em data URL) do endereço `otpauth://` da própria conta, gerado no servidor (D-15).
 * Devolve `null` sem sessão ou para um endereço que não seja o desta conta.
 */
export async function twoFactorQrCode(uri: string): Promise<string | null> {
  const session = await getSession();
  if (!session || !isOwnTotpUri(uri, session.user.email)) return null;
  const svg = await QRCode.toString(uri, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Muda as escolhas de comunicação da própria conta; fica a prova de cada mudança. */
export async function updateCommunicationPreferences(choices: ConsentChoices): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const recorded = await recordConsents(session.user.id, "preferences", parseConsentChoices(choices), await requestIp());
  // Fila da Brevo, depois da transacção (docs/brevo.md B1): «sim» entra, «não» tira o contacto.
  await enqueueConsentSync(session.user.id, "preferences", recorded);
  return true;
}

async function requestIp() {
  return hashIp(getIP(await headers(), auth.options), auditHashKey());
}

export type PushActionResult = { ok: true } | { ok: false; error: string };

/** Activa as notificações neste dispositivo (a subscrição vem do browser) e grava as escolhas. */
export async function enablePushOnDevice(subscription: unknown, choices: PushChoices): Promise<PushActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "A sessão terminou. Entre de novo." };
  if (!pushConfig.enabled) return { ok: false, error: "As notificações ainda não estão disponíveis." };
  const parsed = parseSubscription(subscription);
  if (!parsed) return { ok: false, error: "Este browser devolveu uma subscrição que não reconhecemos." };
  await pushStore.subscribe(session.user.id, parsed, (await headers()).get("user-agent"));
  await pushStore.savePreferences(session.user.id, parsePushChoices(choices), await requestIp());
  return { ok: true };
}

/** Muda o que a pessoa quer receber (vale para todos os dispositivos dela); fica a prova de cada mudança. */
export async function updatePushPreferences(choices: PushChoices): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  await pushStore.savePreferences(session.user.id, parsePushChoices(choices), await requestIp());
  return true;
}

/** Desliga um dispositivo da própria pessoa (pelo endereço deste browser ou pelo id da lista). */
export async function removePushDevice(target: { endpoint?: string; id?: string }): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  if (target.endpoint) return pushStore.unsubscribe(session.user.id, target.endpoint);
  if (target.id) return pushStore.removeDevice(session.user.id, target.id);
  return false;
}

/** Envia uma notificação de teste para os dispositivos da própria pessoa (no máximo uma por minuto). */
export async function sendTestPush(): Promise<PushActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "A sessão terminou. Entre de novo." };
  if (!pushScheduler) return { ok: false, error: "As notificações ainda não estão disponíveis." };
  const outcome = await pushScheduler.sendTest(session.user.id);
  if (outcome === "sent") return { ok: true };
  if (outcome === "already_sent") return { ok: false, error: "Acabámos de enviar uma. Espere um minuto e tente de novo." };
  if (outcome === "no_device") return { ok: false, error: "Ainda não activou as notificações em nenhum dispositivo." };
  return { ok: false, error: "O serviço de notificações do browser não respondeu. Tente de novo dentro de momentos." };
}

/**
 * Pedido de eliminação da conta da empresa activa (decisões de 04/11/2026, §3), feito em «A minha conta».
 * Só o proprietário, mesmo com a conta pausada (a guarda da subscrição não pára com a pausa). O motivo é
 * opcional e fica só no pedido; a auditoria diz apenas se havia motivo. O tratamento é interno (Fase 6).
 */
export async function requestAccountDeletion(input: { choice?: unknown; comment?: unknown }): Promise<ActionResult> {
  const guard = await tenantAction("subscription", "close_account");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const parsed = parseDeletionReason(input);
  if (!parsed.ok) return failure(parsed.error);
  const id = await createDeletionRequest(prisma, tenantId, userId, parsed.reason);
  if (!id) return failure("Já existe um pedido de eliminação em aberto para esta empresa.");
  await recordAudit({
    action: "account.deletion_requested",
    tenantId,
    actorId: userId,
    targetType: "account_deletion_request",
    targetId: id,
    metadata: { withReason: parsed.reason !== null },
  });
  refresh();
  return ok(undefined);
}

export async function cancelAccountDeletion(): Promise<ActionResult> {
  const guard = await tenantAction("subscription", "close_account");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const id = await cancelDeletionRequest(prisma, tenantId, userId);
  if (!id) return failure("Não há nenhum pedido de eliminação em aberto.");
  await recordAudit({ action: "account.deletion_cancelled", tenantId, actorId: userId, targetType: "account_deletion_request", targetId: id });
  refresh();
  return ok(undefined);
}
