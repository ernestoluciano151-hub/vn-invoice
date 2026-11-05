/**
 * Túnel do Sentry (opção `tunnelRoute` do withSentryConfig, next.config.ts). Esta rota faz o SDK reencaminhar
 * só o corpo do evento, sem os cabeçalhos do visitante (IP, cookies), e só para o DSN do Sentry do servidor:
 * com o Sentry do servidor desligado, recusa tudo. Fica fora do proxy.ts (matcher).
 */
export { POST } from "@sentry/nextjs/tunnel";
