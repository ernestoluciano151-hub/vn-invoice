/**
 * Configuração das notificações push (doc. 05 §11). A chave pública VAPID vai para o browser; a privada fica
 * só no servidor (em produção por VAPID_PRIVATE_KEY_FILE). Desligado (PUSH_ENABLED diferente de "true"), a
 * app diz que as notificações ainda não estão disponíveis e nada é enviado.
 */
type Env = Record<string, string | undefined>;

export type PushConfig =
  | { enabled: false }
  | { enabled: true; publicKey: string; privateKey: string; subject: string };

export class PushConfigError extends Error {
  override name = "PushConfigError";
}

/** Chave pública P-256 não comprimida (65 bytes) e privada (32 bytes), em base64url. */
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;
const PRIVATE_KEY = /^[A-Za-z0-9_-]{43}$/;

export function loadPushConfig(env: Env): PushConfig {
  if (env.PUSH_ENABLED !== "true") return { enabled: false };
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!PUBLIC_KEY.test(publicKey)) throw new PushConfigError("Push ligado mas VAPID_PUBLIC_KEY falta ou é inválida.");
  if (!PRIVATE_KEY.test(privateKey)) throw new PushConfigError("Push ligado mas VAPID_PRIVATE_KEY falta ou é inválida.");
  // O serviço de push usa este contacto se houver um problema com os nossos envios (RFC 8292).
  if (!/^mailto:[^@\s]+@[^@\s]+$/.test(subject) && !/^https:\/\//.test(subject)) {
    throw new PushConfigError("Push ligado mas VAPID_SUBJECT tem de ser mailto: ou https://.");
  }
  return { enabled: true, publicKey, privateKey, subject };
}

/** Só o que o browser precisa: a chave pública. */
export function publicPush(config: PushConfig): { publicKey: string } | null {
  return config.enabled ? { publicKey: config.publicKey } : null;
}
