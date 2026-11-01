# VN INVOICE — Autenticação

> **Actualização 01/11/2026:** Supabase Auth substituído por **Better Auth** — ver [`consolidacao/01-arquitectura-geral.md`](consolidacao/01-arquitectura-geral.md) §6. Os fluxos (registo, login, recuperação, convites) mantêm-se como requisitos.

> Fase P0 · proposta · Versão 0.1

## 1. Modelo

Identidade delegada ao **Supabase Auth (GoTrue)**; tudo o resto é nosso.

| Responsabilidade | Onde |
|---|---|
| Hashing de password (bcrypt/argon2), rotação de refresh tokens | Supabase Auth |
| Verificação de email, recuperação de password, magic link | Supabase Auth |
| TOTP/MFA | Supabase Auth (activado em P6) |
| Sessão no servidor (cookies httpOnly, SameSite=Lax, Secure) | `@supabase/ssr` + middleware Next.js |
| Empresa activa, papel, permissões, quotas | VN INVOICE (`tenant_users`, `subscriptions`) |

Razão: criptografia de sessões e fluxos de recuperação são código onde erros são caros e invisíveis. Não se reescreve isso para um MVP.

## 2. Fluxos

### Registo
```
email + password + nome
   → conta criada (estado: email não verificado)
   → email de verificação
   → verificação
   → formulário "Criar empresa" (nome, denominação social, NIF, morada, moeda)
   → transacção: tenant + tenant_user(OWNER) + subscription(trialing, 30d)
                 + série por defeito + taxa por defeito
   → dashboard
```
Sem email verificado não se cria empresa nem se emite documento. Isto também trava criação em massa de trials.

### Login
Email + password → sessão → resolução das empresas do utilizador.
- 1 empresa: entra directamente.
- N empresas: ecrã de escolha; a empresa activa fica na sessão do servidor, nunca num valor manipulável pelo cliente.

### Recuperação de password
Pedido → email com token de uso único e curta validade → nova password → **invalidação de todas as sessões activas** → email de aviso "a sua password foi alterada".

### Convite de utilizador
`OWNER`/`ADMIN` convida por email e papel → registo em `tenant_users` com estado `invited` → email com token → aceitação liga a conta (existente ou nova) ao tenant. Convites expiram em 7 dias. Convidar consome quota `max_users` do plano.

### Logout
Termina a sessão actual. Opção "terminar sessão em todos os dispositivos" no perfil.

## 3. Protecção de rotas

Três camadas, porque só a primeira não chega:

1. **Middleware** (`middleware.ts`): rejeita não autenticados nas rotas `(app)` e `(admin)`; redirecciona.
2. **Layout de servidor**: resolve `RequestContext { userId, tenantId, role, permissions, subscriptionStatus }` e injecta-o. Uma página nunca lê o tenant de um parâmetro de URL.
3. **Caso de uso**: cada service verifica a permissão necessária antes de agir. É esta camada que protege a API — a UI apenas esconde botões.

```ts
// padrão obrigatório em cada Server Action / Route Handler
const ctx = await requireContext();            // 401 se não autenticado
requirePermission(ctx, 'invoice.issue');       // 403 se sem permissão
requireActiveSubscription(ctx, 'invoice.issue'); // 402 se trial expirado
const db = tenantDb(ctx.tenantId);             // isolamento
```

## 4. Segurança

- Rate limiting: login (5/min/IP + 10/h/email), recuperação de password, envio de convites, geração de referências, endpoints públicos. Implementação com contador em Postgres ou Upstash; decidido em P1.
- Bloqueio temporário progressivo após tentativas falhadas.
- Registo em `audit_logs`: login, logout, falha de login, alteração de password, alteração de papel, criação/remoção de utilizador, mudança de empresa activa.
- Nenhum segredo no cliente. Chave `service_role` do Supabase só no servidor; `anon key` apenas onde for necessária.
- Mensagens de erro genéricas em login e recuperação ("credenciais inválidas"), para não revelar se um email existe.
- CSRF: Server Actions do Next.js validam origem; Route Handlers que mudam estado exigem cabeçalho de origem e cookie `SameSite`.
- MFA: campo `mfa_enabled` e ecrãs previstos desde P1, activação efectiva em P6.
