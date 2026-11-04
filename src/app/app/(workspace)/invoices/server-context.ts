import { loadAgtConfig, type AgtEnvironment } from "@/modules/agt/config/environments";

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
