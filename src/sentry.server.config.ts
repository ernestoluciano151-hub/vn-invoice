/**
 * Sentry no servidor Node (guia oficial do @sentry/nextjs, «Manual Setup»). Importado por instrumentation.ts.
 * Desligado sem SENTRY_ENABLED=true; opções e limpeza em src/modules/observability.
 */
import * as Sentry from "@sentry/nextjs";
import { serverSentryOptions } from "./modules/observability/sentry-options";

const options = serverSentryOptions(process.env);
if (options) Sentry.init(options);
