# VN INVOICE — Autorização (RBAC)

> **Actualização 01/11/2026:** A matriz de papéis da empresa (§3) mantém-se. Papéis da equipa da plataforma: [`consolidacao/03-backoffice.md`](consolidacao/03-backoffice.md) §2.

> Fase P0 · proposta · Versão 0.1

## 1. Princípios

- Papéis fixos em P1, permissões granulares preparadas no esquema (`roles`, `permissions`, `role_permissions`) para não exigir migração destrutiva mais tarde.
- Autorização verificada **sempre no servidor**, no caso de uso. Esconder um botão não é autorização.
- Negação por defeito: o que não está explicitamente permitido é negado.
- Três eixos, verificados por esta ordem: **autenticação** → **permissão do papel** → **estado da subscrição/quota do plano**.

## 2. Papéis

| Papel | Âmbito | Descrição |
|---|---|---|
| `PLATFORM_ADMIN` | Plataforma | Super Admin da VN INVOICE. Não é membro de tenants. |
| `OWNER` | Tenant | Proprietário da empresa. Único por tenant. Gere subscrição e utilizadores. |
| `ADMIN` | Tenant | Gestão operacional completa, sem subscrição nem transferência de propriedade. |
| `OPERATOR` | Tenant | Emite e consulta documentos, gere clientes e produtos. |
| `ACCOUNTANT` | Tenant | Leitura de documentos, pagamentos e relatórios. Exporta. Não emite nem configura. |

## 3. Matriz de permissões

Legenda: ✔ permitido · — negado

| Permissão | OWNER | ADMIN | OPERATOR | ACCOUNTANT |
|---|:--:|:--:|:--:|:--:|
| `tenant.view` | ✔ | ✔ | ✔ | ✔ |
| `tenant.update` | ✔ | ✔ | — | — |
| `tenant.transfer_ownership` | ✔ | — | — | — |
| `user.view` | ✔ | ✔ | — | — |
| `user.invite` / `user.update_role` / `user.disable` | ✔ | ✔ | — | — |
| `subscription.view` | ✔ | ✔ | — | ✔ |
| `subscription.change_plan` / `subscription.pay` | ✔ | — | — | — |
| `subscription.close_account` (pedir a eliminação da conta, D-28) | ✔ | — | — | — |
| `customer.view` | ✔ | ✔ | ✔ | ✔ |
| `customer.create` / `customer.update` | ✔ | ✔ | ✔ | — |
| `customer.delete` | ✔ | ✔ | — | — |
| `product.view` | ✔ | ✔ | ✔ | ✔ |
| `product.create` / `product.update` | ✔ | ✔ | ✔ | — |
| `product.delete` | ✔ | ✔ | — | — |
| `invoice.view` | ✔ | ✔ | ✔ | ✔ |
| `invoice.create` (rascunho) | ✔ | ✔ | ✔ | — |
| `invoice.issue` | ✔ | ✔ | ✔ | — |
| `invoice.cancel` | ✔ | ✔ | — | — |
| `invoice.credit_note` | ✔ | ✔ | — | — |
| `invoice.send` / `invoice.download` | ✔ | ✔ | ✔ | ✔ |
| `payment.view` | ✔ | ✔ | ✔ | ✔ |
| `payment.register` | ✔ | ✔ | ✔ | — |
| `payment.delete` | ✔ | ✔ | — | — |
| `report.view` / `report.export` | ✔ | ✔ | — | ✔ |
| `settings.view` | ✔ | ✔ | — | — |
| `settings.update` (séries, impostos, documentos) | ✔ | ✔ | — | — |
| `audit.view` | ✔ | — | — | — |

Permissões de plataforma (`platform.*`) pertencem exclusivamente a `PLATFORM_ADMIN` e são verificadas por uma guarda separada, nunca pela mesma função que resolve tenants.

## 4. Estado da subscrição

Segundo eixo, independente do papel. Uma acção só passa se o papel a permitir **e** o estado da subscrição a permitir.

| Estado | Emitir documentos | Criar clientes/produtos | Ler e exportar | Gerir subscrição |
|---|:--:|:--:|:--:|:--:|
| `trialing` | ✔ (dentro dos limites) | ✔ | ✔ | ✔ |
| `active` | ✔ | ✔ | ✔ | ✔ |
| `past_due` (em tolerância) | ✔ com aviso | ✔ | ✔ | ✔ |
| `expired` | — | — | ✔ | ✔ |
| `suspended` | — | — | ✔ | ✔ |
| `cancelled` | — | — | ✔ | ✔ |

**Dados nunca são apagados por expiração.** O utilizador continua a poder consultar, exportar e descarregar o que já emitiu, e a pagar para reactivar.

## 5. Limites do plano

**Utilizadores (aplicado a 03/11/2026):** o gancho `beforeCreateInvitation` do Better Auth conta membros e convites pendentes dentro do prazo e recusa o convite que passaria o limite; ao aceitar, o `membershipLimit` volta a verificar. Vale também para quem chama a API directamente. A gestão está em Configurações › Utilizadores (`src/app/app/settings/team-actions.ts`): cada acção passa pela guarda da matriz (`user.view`, `user.invite`, `user.update_role`, `user.disable`) e depois pelo Better Auth, que impede mexer no proprietário e audita (`member.invited`, `member.invitation_cancelled`, `member.joined`, `member.role_changed`, `member.removed`). Ninguém se retira a si próprio por esse ecrã.

Terceiro eixo: `plan_limits` verificado antes de criar utilizador, cliente, produto ou documento. Ao atingir 80% do limite, aviso na UI; ao atingir 100%, bloqueio da criação com sugestão de upgrade — nunca com perda de dados.

## 6. Implementação

```ts
type RequestContext = {
  userId: string;
  tenantId: string;
  role: TenantRole;
  permissions: Set<Permission>;
  subscription: { status: SubscriptionStatus; planId: string; limits: PlanLimits };
  isPlatformAdmin: boolean;
};
```

- `requirePermission(ctx, perm)` → `ForbiddenError` (403)
- `requireActiveSubscription(ctx, action)` → `PaymentRequiredError` (402)
- `requireWithinLimit(ctx, 'max_documents_per_month')` → `LimitExceededError` (409)

Erros de domínio são mapeados para HTTP num único lugar, para não haver stack traces a chegar ao cliente.

### Equipa da plataforma (backoffice, D-33)

Separada da matriz das empresas: outras contas, outra sessão, outra guarda (`requirePlatformPermission`, em `src/modules/platform-admin/guards.ts`). Sem a permissão, a página dá 404. Matriz em `src/modules/platform-admin/domain/permissions.ts`:

| Permissão | PLATFORM_ADMIN | OPERATOR | SUPPORT | FINANCE | TECHNICAL |
|---|:-:|:-:|:-:|:-:|:-:|
| `company.read` | ✅ | ✅ | ✅ | ✅ | |
| `company.suspend`, `company.revoke_sessions` | ✅ | ✅ | | | |
| `company.notes` | ✅ | ✅ | ✅ | | |
| `company.assisted_read` (acesso assistido, só com autorização activa da empresa) | ✅ | | ✅ | | |
| `subscription.read` | ✅ | ✅ | ✅ | ✅ | |
| `payment.read`, `payment.recheck`, `payment.export` | ✅ | | | ✅ | |
| `plan.read`, `settings.read` | ✅ | ✅ | | ✅ | |
| `deletion.read` | ✅ | ✅ | ✅ | | |
| `deletion.notes` | ✅ | ✅ | | | |
| `support.read` (indicadores do Chatwoot) | ✅ | ✅ | ✅ | | |
| `monitoring.read` | ✅ | | | | ✅ |
| `team.manage`, `audit.read`, `promo.manage` | ✅ | | | | |

Não existe permissão para confirmar pagamentos (D-06), editar documentos emitidos, prolongar o trial (D-33) nem entrar como cliente (D-07). O acesso assistido não é entrar como cliente: só leitura dos documentos, durante a hora que a empresa autorizou, e a empresa vê cada abertura.

## 7. Testes obrigatórios

Para cada permissão da matriz: um teste que confirma o ✔ e um que confirma o —. Mais a suite de isolamento entre tenants descrita em `architecture.md` §5.
