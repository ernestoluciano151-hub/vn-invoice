# 01 · Arquitectura geral

> 01/11/2026 · Substitui `docs/architecture.md` (P0) na stack, no deploy e na autenticação. Mantém da P0: o modelo multi-tenant, as camadas e as regras de domínio.

## 1. Posicionamento

O VN INVOICE é uma plataforma SaaS de facturação para o mercado angolano. Cada empresa subscritora gere os seus clientes, produtos, documentos, recebimentos e relatórios num espaço isolado. Moeda principal: Kwanza (Kz).

O produto tem três superfícies:

| Superfície | Quem usa | Domínio proposto |
|---|---|---|
| **Site público** | Visitantes | `vninvoice.co.ao` |
| **Área de cliente** | Utilizadores das empresas subscritoras | `vninvoice.co.ao/app` |
| **Backoffice** | Equipa da Versão de Negócios | `admin.vninvoice.co.ao` (doc. 03) |

## 2. Stack aprovada

| Camada | Tecnologia | Estado |
|---|---|---|
| Framework | Next.js 16 (App Router; `proxy.ts` em vez de middleware) · React 19 · TypeScript estrito | Em uso |
| Estilo | Tailwind CSS 4 · design system Liquid Glass | Em uso |
| Cálculo monetário | decimal.js (nunca `number`) | Em uso |
| Base de dados | PostgreSQL (versão estável actual) em Docker | Fase 1 |
| ORM | Prisma 7 com `@prisma/adapter-pg` e cliente gerado em `src/generated/prisma` | Fase 1 |
| Autenticação | **Better Auth** (adaptador Prisma; plugins de organização, admin, 2FA e captcha) | Fase 2 |
| Emails transaccionais | **Resend** | Fase 2 |
| Anti-bots | **Cloudflare Turnstile**, validado no servidor | Fase 2 |
| Suporte | **Chatwoot** | Fase 7 |
| Comunicação comercial | **Brevo** | Fase 7 |
| Newsletters | **Listmonk** | Fase 7, depois do Brevo (D-10) |
| Erros e desempenho | **Sentry** (cloud) | Fase 8 |
| Estatísticas | **Umami** (instalação própria). O Plausible fica só como alternativa | Fase 8 |
| Testes | `node:test` (domínio e integração). Playwright 1.64.1 para e2e | Em uso |
| Infraestrutura | Contabo VPS · Ubuntu 24.04 · Docker Compose · Caddy (HTTPS) | Servidor pronto, app por publicar |

Nenhuma tecnologia nova entra sem: (a) leitura da documentação oficial, (b) registo na matriz (doc. 02) e (c) aprovação.

## 3. Camadas

```
UI (Server/Client Components)        src/app, src/components
   │  chama
Casos de uso (Server Actions / Route Handlers)
   │  verificam: sessão → empresa activa → permissão → estado da subscrição/quota
Domínio (puro, testável, sem I/O)     src/modules/*/domain
   │  usa
Fiscal Engine (único cálculo fiscal)  src/modules/fiscal-engine
   │
Infra (Prisma, Resend, AGT, Brevo…)   src/modules/*/infra, src/lib
```

Regras:
- O domínio não importa infraestrutura.
- Os serviços externos ficam atrás de interfaces (`EmailSender`, `PaymentProvider`, `SupportGateway`, `MarketingSync`), para se poderem trocar sem tocar no domínio.
- Cada módulo expõe uma API pública e não lê ficheiros internos de outro módulo.

## 4. Módulos

| Módulo | Responsabilidade | Estado |
|---|---|---|
| `identity` | Contas, sessões, verificação de email, recuperação, 2FA (sobre o Better Auth) | Fase 2 |
| `tenancy` | Empresas, membros, convites, empresa activa | Fase 2 |
| `authorization` | Papéis e permissões da empresa e da plataforma | Fase 2 |
| `plans` | Catálogo versionado de planos, preços e limites | Fase 4 |
| `subscriptions` | Contratos, trial, estados, quotas, renovação | Fase 4 |
| `payments` | Pedidos, referências, evidência, conciliação, fornecedores | Fase 5 |
| `customers`, `products`, `company` | Dados da empresa subscritora | Existe (local) → servidor na Fase 3 |
| `invoicing`, `documents` | Documentos, séries, numeração, ciclo de vida, saldos | Existe (local) → servidor na Fase 3 |
| `fiscal-engine` | Regras fiscais e cálculo | Existe (M1) |
| `agt` | Facturação electrónica AGT | Existe (só local, sem homologação) |
| `reporting` | Relatórios e exportações (incluindo SAF-T quando houver XSD) | Fase 3+ |
| `platform-admin` | Backoffice | Fase 6 |
| `communications` | Consentimentos, preferências, registo de envios, ligação a Resend, Brevo e Listmonk | Fases 2 e 7 |
| `support` | Ligação ao Chatwoot | Fase 7 |
| `observability` | Sentry, Umami, saúde dos serviços | Fase 8 |
| `audit` | Registo imutável de eventos | Fase 1 |

## 5. Multi-tenancy

- **Modelo:** uma base de dados, esquema partilhado e `tenant_id` em todas as tabelas de negócio (mantido da P0).
- **Organização no Better Auth = empresa (tenant).** O `activeOrganizationId` da sessão é a empresa activa. É resolvido no servidor e nunca vem do URL, do corpo do pedido nem de um cabeçalho do cliente.
- **Três barreiras:**
  1. contexto do pedido resolvido no servidor;
  2. cliente Prisma com extensão que injecta e exige `tenant_id`;
  3. chaves únicas compostas com `tenant_id`.
- **Teste obrigatório:** suite de acesso cruzado, em que a empresa B nunca obtém dados da empresa A, em leitura, escrita, actualização e eliminação.
- **Implementado (02/11/2026):** a barreira 2 é `scopedToTenant(prisma, tenantId)` (`src/modules/tenancy/tenant-client.ts`), usada através de `tenantDb(ctx.tenantId)`. Junta o `tenantId` a todas as operações dos modelos em `TENANT_SCOPED_MODELS`, recusa um `tenantId` diferente vindo do código e recusa operações sem regra. O cliente base fica para o Better Auth e para a plataforma. SQL directo (`$queryRaw`) não passa pela extensão e não deve ser usado em tabelas de negócio.
- **Enterprise:** condições individuais vivem em registos do próprio tenant (contrato e versão de plano privada). Nunca há partilha de tabelas de configuração entre tenants.
- **Equipa da plataforma:** é outra classe de utilizador (doc. 03). Não é membro de empresas e passa por guardas próprias.

## 6. Autenticação (Better Auth)

| Aspecto | Configuração proposta | Fonte |
|---|---|---|
| Montagem | `src/app/api/auth/[...all]/route.ts` com `toNextJsHandler(auth)` | better-auth.com/docs/integrations/next |
| Protecção de rotas | `proxy.ts` só faz o redireccionamento optimista pelo cookie. **Cada página, acção e rota valida a sessão** com `auth.api.getSession` | idem |
| Cookies em Server Actions | Plugin `nextCookies()` em último lugar | idem |
| Base de dados | `prismaAdapter(prisma, { provider: "postgresql" })`. O esquema é gerado pela CLI e a migração aplicada pelo Prisma, com revisão prévia | better-auth.com/docs/adapters/prisma |
| Empresas | Plugin `organization`, com papéis próprios `OWNER`, `ADMIN`, `OPERATOR` e `ACCOUNTANT` (matriz de `docs/authorization.md` §3) e convites de 7 dias | better-auth.com/docs/plugins/organization |
| Equipa da plataforma | Plugin `admin`, com papéis próprios (doc. 03). Personificação desligada (D-07) | better-auth.com/docs/plugins/admin |
| Anti-bots | Plugin `captcha` com `provider: "cloudflare-turnstile"` em `/sign-up/email`, `/sign-in/email` e `/request-password-reset`. Validado no servidor contra o `siteverify` | better-auth.com/docs/plugins/captcha |
| Limite de tentativas | Activo, guardado na **base de dados** (sobrevive a reinícios), com regras mais apertadas para login, registo e recuperação | better-auth.com/docs/concepts/rate-limit |
| 2FA | TOTP opcional para clientes, **obrigatório para a equipa da plataforma** | plugin `twoFactor` |
| Emails | Os callbacks de verificação, recuperação e convite chamam o `EmailSender` (Resend) | doc. 05 |

Regras próprias por cima do Better Auth (não duplicam o que ele faz):
- Não se cria empresa sem email verificado.
- **NIF único entre empresas activas**, com um só trial por NIF (doc. 04).
- Domínios de email descartáveis recusados no registo.
- Ao mudar a senha, todas as sessões terminam e chega um email de aviso.

**Implementado (02/11/2026)**, em `src/modules/identity/auth.ts`:
- **Ao mudar a senha**, terminam as sessões, chega o aviso e os outros links de nova senha da conta deixam de valer (R-27).
- **Convites:** só dão `admin`, `operator` ou `accountant`, e o mesmo vale ao mudar o papel de um membro (`isInvitableRole`). A página `/convite/[id]` mostra a empresa, quem convidou, o papel e o prazo. Quem não tem conta regista-se e volta ao convite depois de confirmar o email.
- **Auditoria:** um hook `after` do Better Auth traduz cada pedido num evento (`describeAuthEvent`, função pura e testada). Ficam registados:
  - login, falha de login e pedido do segundo passo;
  - saída;
  - nova senha e email confirmado;
  - activação e desactivação do 2FA;
  - criação, alteração e troca de empresa;
  - convites, entradas, mudanças de papel e saídas de membros.
  O IP e o email das falhas ficam em hash HMAC, com uma chave derivada do `BETTER_AUTH_SECRET`. Os metadados perdem qualquer campo com nome de segredo.
- **Turnstile:** `loadTurnstileConfig`. Desligado sem `TURNSTILE_ENABLED=true`. Ligado sem chaves, a app não arranca. As chaves de teste da Cloudflare são recusadas em produção. Com chaves reais, o domínio do token é verificado.
- **2FA:**
  - página «A minha conta» (`/app/conta`), com activação por senha, chave para a aplicação autenticadora e 10 códigos de recuperação;
  - segundo passo do login em `/entrar/dois-passos`, com a opção «confiar neste dispositivo» durante 30 dias;
  - bloqueio de 15 minutos após 5 códigos errados.
- **Empresa activa:** se o Better Auth a limpar (pedido recusado para uma empresa alheia), `restoreActiveTenant` repõe no servidor a primeira empresa de que a pessoa é membro (R-26).

## 7. Infraestrutura

| Servidor | Conteúdo | Notas |
|---|---|---|
| **Principal** (Contabo, existente) | Caddy, app Next.js, PostgreSQL da app, tarefas agendadas | Só o Caddy publica portas; a base de dados fica na rede interna |
| **Auxiliar** (proposto, D-05) | Chatwoot (com Postgres e Redis próprios), Listmonk, Umami | Uma falha ou pico aqui não afecta a facturação |
| **Fora dos nossos servidores** | Resend, Brevo, Sentry, Cloudflare Turnstile, EasyPay (pagamentos), monitorização de disponibilidade, cópias dos backups | Fornecedores externos (doc. 05) |

As tarefas agendadas (expirar trials, avisos, referências) correm num contentor de agendamento que chama rotas internas protegidas por segredo. Todas são idempotentes.

## 8. O que esta arquitectura não faz

- Não emite documentos fiscais electrónicos válidos enquanto o software não for validado pela AGT e as séries não forem atribuídas.
- Não gera referências EasyPay nem activa subscrições enquanto não houver credenciais de teste, webhook configurado e respostas E-01 a E-10 (doc. 05 §9). Não há pagamentos manuais.
- Não activa regras fiscais sem validação profissional.
- Não envia dados fiscais nem segredos para ferramentas de suporte, marketing, estatísticas ou monitorização.
