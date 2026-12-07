import { loadAgtConfig, type AgtEnvironment } from "@/modules/agt/config/environments";
import { agtIssueEnvironment } from "@/modules/agt/emission/issue-mode";
import { getSession, restoreActiveTenant } from "@/modules/identity/session";

/** Estado real da integração. O cliente só recebe o nome do ambiente, nunca a configuração. */
export function currentAgtEnvironment(): AgtEnvironment {
  try {
    return loadAgtConfig(process.env).environment;
  } catch (e) {
    // Configuração inválida: a integração fica desligada e o erro vai para os logs do servidor (sem segredos).
    console.error("[agt] configuração inválida:", (e as Error).message);
    return "disabled";
  }
}

/**
 * A empresa activa pode emitir documentos fiscais com número da AGT (homologação e lista do ensaio, D-41).
 * Só serve para o editor mostrar o caminho certo: quem decide na gravação é o servidor, outra vez.
 */
export async function fiscalIssueOpen(): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const tenantId = await restoreActiveTenant(session);
  return tenantId !== null && agtIssueEnvironment(process.env, tenantId) !== null;
}
