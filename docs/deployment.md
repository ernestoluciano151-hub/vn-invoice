# VN INVOICE — Deploy e operação

> **Actualização 01/11/2026:** Infraestrutura e serviços: [`infra/servidor-contabo.md`](infra/servidor-contabo.md) e [`consolidacao/01-arquitectura-geral.md`](consolidacao/01-arquitectura-geral.md) §7.

> Fase P0 · proposta · Versão 0.1
>
> **Desactualizado quanto à infraestrutura:** Vercel/Supabase foram substituídos por Contabo VPS + Docker Compose (29/10/2026). Estado real do servidor: [`docs/infra/servidor-contabo.md`](infra/servidor-contabo.md).

## 1. Ambientes

| Ambiente | Onde | Base de dados | Propósito |
|---|---|---|---|
| Local | máquina do programador | Postgres em Docker ou projecto Supabase de dev | desenvolvimento |
| Preview | Vercel (por PR) | projecto Supabase de staging | revisão de cada alteração |
| Staging | Vercel | Supabase staging | testes e homologação de pagamentos |
| Produção | Vercel | Supabase produção | clientes reais |

Nenhum ambiente partilha base de dados com outro. Credenciais separadas por ambiente.

## 2. Variáveis de ambiente

```
DATABASE_URL=                      # Postgres (pooled) para a aplicação
DIRECT_URL=                        # ligação directa para migrations
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=         # apenas no servidor
NEXT_PUBLIC_APP_URL=
APP_TIMEZONE=Africa/Luanda
DEFAULT_CURRENCY=AOA

EMAIL_PROVIDER=                    # resend | smtp
EMAIL_FROM=
RESEND_API_KEY=
SMTP_HOST= SMTP_PORT= SMTP_USER= SMTP_PASSWORD=

PAYMENT_PROVIDER=internal_reference
PAYMENT_REFERENCE_TTL_HOURS=72
EMIS_BASE_URL=                     # vazio — aguarda documentação oficial
EMIS_CLIENT_ID=
EMIS_CLIENT_SECRET=
EMIS_CALLBACK_SECRET=

CRON_SECRET=
SENTRY_DSN=
PLATFORM_ADMIN_EMAIL=
```

`.env.example` versionado com estas chaves e sem valores. `.env` nunca entra no Git.

## 3. Pipeline

```
push → GitHub Actions (lint, typecheck, testes, build)
     → Preview na Vercel (PR)
     → merge em main
     → migrations aplicadas (passo explícito, nunca automático em produção)
     → deploy de produção
     → smoke tests
```

Migrations: `prisma migrate deploy` num passo controlado, com backup imediatamente antes. Migrations destrutivas exigem aprovação e plano de reversão escrito.

## 4. Tarefas agendadas (Vercel Cron)

| Expressão | Endpoint |
|---|---|
| `0 2 * * *` | `/api/v1/cron/expire-trials` |
| `0 3 * * *` | `/api/v1/cron/mark-past-due` |
| `0 4 * * *` | `/api/v1/cron/notify` |
| `0 * * * *` | `/api/v1/cron/expire-references` |
| `0 1 1 * *` | `/api/v1/cron/reset-usage-counters` |

Todos protegidos por `CRON_SECRET` e idempotentes.

## 5. Operação

- **Backups**: automáticos diários + PITR no Supabase. Restauro testado antes do lançamento e depois trimestralmente.
- **Monitorização**: Sentry para erros, logs estruturados com `requestId`, alertas para taxa de erro, falhas de callback de pagamento e falhas de cron.
- **Saúde**: `/api/health` verifica aplicação e base de dados.
- **Rollback**: deploy anterior na Vercel em um clique; base de dados por PITR. Nunca se faz rollback de migration por reversão automática — usa-se migration correctiva.

## 6. Checklist de produção (Fase P6)

Suite de isolamento verde · matriz de autorização verde · numeração concorrente testada em carga · backups e restauro validados · CSP e cabeçalhos activos · rate limiting activo · Sentry a receber · cron a correr e verificado · emails a chegar (SPF/DKIM/DMARC configurados) · domínio e TLS · página de estado e contacto de suporte · política de privacidade e termos publicados · dados de teste removidos da base de produção · Super Admin criado com password forte e MFA · preços dos planos confirmados pelo proprietário.
