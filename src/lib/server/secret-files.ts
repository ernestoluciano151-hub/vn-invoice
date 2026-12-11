/**
 * Segredos por ficheiro (convenção dos Docker secrets): em produção, cada segredo pode vir de
 * `<NOME>_FILE`, o caminho de um ficheiro montado em /run/secrets, em vez de ficar no ambiente do
 * contentor ou na imagem. Lido uma vez no arranque (instrumentation.ts), antes do primeiro pedido.
 * Só os nomes desta lista; os valores nunca vão para o log.
 */
type Env = Record<string, string | undefined>;
type ReadFile = (path: string) => string;

export const FILE_SECRETS = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "PLATFORM_AUTH_SECRET",
  "RESEND_API_KEY",
  "TURNSTILE_SECRET_KEY",
  "CHATWOOT_HMAC_SECRET",
  "CHATWOOT_REPORTS_TOKEN",
  "EASYPAY_CLIENT_SECRET",
  "EASYPAY_WIDGET_API_KEY",
  "EASYPAY_WEBHOOK_SECRET",
  "VAPID_PRIVATE_KEY",
  "BREVO_API_KEY",
  "BREVO_WEBHOOK_SECRET",
  // Chave-mestra do cofre das chaves AGT dos contribuintes (F6, docs/agt/authentication.md §3).
  "AGT_KEY_ENCRYPTION_KEY",
] as const;

export class SecretFileError extends Error {
  override name = "SecretFileError";
}

/** Copia para `env` cada segredo dado por `<NOME>_FILE`. Devolve os nomes carregados. */
export function loadSecretFiles(env: Env, readFile: ReadFile): string[] {
  const loaded: string[] = [];
  for (const name of FILE_SECRETS) {
    const path = env[`${name}_FILE`]?.trim();
    if (!path) continue;
    // Os dois ao mesmo tempo deixariam a dúvida de qual vale: recusa em vez de escolher.
    if (env[name]?.trim()) throw new SecretFileError(`${name} e ${name}_FILE estão ambos definidos; deixe só um.`);
    let value: string;
    try {
      value = readFile(path);
    } catch {
      throw new SecretFileError(`Não foi possível ler o ficheiro de ${name}_FILE.`);
    }
    // Os ficheiros costumam acabar com uma quebra de linha, que não faz parte do segredo.
    value = value.replace(/[\r\n]+$/, "");
    if (!value.trim()) throw new SecretFileError(`O ficheiro de ${name}_FILE está vazio.`);
    env[name] = value;
    loaded.push(name);
  }
  return loaded;
}
