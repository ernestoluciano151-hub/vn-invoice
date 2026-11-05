"use server";

import QRCode from "qrcode";
import { isOwnTotpUri } from "@/modules/identity/domain/totp-uri";
import { TWO_FACTOR_ISSUER_NAME } from "@/modules/platform-admin/auth";
import { resolvePlatformSession } from "@/modules/platform-admin/guards";

/**
 * Código QR (SVG em data URL) do endereço `otpauth://` da própria conta da equipa, gerado no servidor.
 * Só durante a activação do 2FA e só para o endereço desta conta.
 */
export async function platformTwoFactorQr(uri: string): Promise<string | null> {
  const session = await resolvePlatformSession();
  if (session.kind !== "needs_two_factor" || !isOwnTotpUri(uri, session.context.email, TWO_FACTOR_ISSUER_NAME)) return null;
  const svg = await QRCode.toString(uri, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
