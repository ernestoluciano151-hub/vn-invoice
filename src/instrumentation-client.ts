/**
 * Sentry no browser (guia oficial do @sentry/nextjs, «Manual Setup»). Só com NEXT_PUBLIC_SENTRY_DSN na
 * construção da imagem. Os eventos passam por /sentry-tunnel (nosso servidor), com a mesma limpeza do
 * servidor; sem rastreio, logs nem replays. As variáveis NEXT_PUBLIC_ têm de aparecer escritas por extenso
 * para o Next.js as substituir na construção.
 */
import * as Sentry from "@sentry/nextjs";
import { clientSentryOptions } from "./modules/observability/sentry-options";

const options = clientSentryOptions({
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  SENTRY_ENVIRONMENT: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
});
if (options) Sentry.init(options);

// Pedido pelo SDK para as navegações do App Router; sem rastreio ligado não envia nada.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
