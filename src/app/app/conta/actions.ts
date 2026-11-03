"use server";

import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import QRCode from "qrcode";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey } from "@/modules/audit/recorder";
import { recordConsents } from "@/modules/communications/consent-store";
import { parseConsentChoices, type ConsentChoices } from "@/modules/communications/domain/consent";
import { auth } from "@/modules/identity/auth";
import { isOwnTotpUri } from "@/modules/identity/domain/totp-uri";
import { getSession } from "@/modules/identity/session";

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
  const ip = hashIp(getIP(await headers(), auth.options), auditHashKey());
  await recordConsents(session.user.id, "preferences", parseConsentChoices(choices), ip);
  return true;
}
