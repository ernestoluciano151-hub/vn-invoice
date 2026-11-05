/**
 * Sentry no runtime Edge (guia oficial). Hoje nada corre em Edge (o proxy.ts corre em Node no Next.js 16);
 * fica para o caso de uma rota passar a Edge, com as mesmas opções e a mesma limpeza.
 */
import * as Sentry from "@sentry/nextjs";
import { serverSentryOptions } from "./modules/observability/sentry-options";

const options = serverSentryOptions(process.env);
if (options) Sentry.init(options);
