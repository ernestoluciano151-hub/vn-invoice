import { safeUmamiConfig } from "@/modules/observability/umami-config";
import { Umami } from "./umami";

/** Estatísticas das páginas públicas (Umami), só quando ligadas no servidor (UMAMI_ENABLED). */
export function SiteAnalytics() {
  const config = safeUmamiConfig(process.env);
  if (!config) return null;
  return <Umami scriptUrl={config.scriptUrl} websiteId={config.websiteId} hostUrl={config.hostUrl} domains={config.domains} />;
}
