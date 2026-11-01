# VN INVOICE — API

> Fase P0 · proposta · Versão 0.1

## 1. Estratégia

Dois caminhos, propositadamente:

- **Server Actions** para as operações feitas pela própria interface web. Menos boilerplate, validação Zod partilhada, sem endpoints públicos desnecessários.
- **REST `/api/v1`** para o que tem de ser consumido de fora: webhooks de pagamento, cron jobs, futura app mobile e futuro acesso por API dos clientes (funcionalidade de plano).

Ambos passam pelos **mesmos casos de uso**. A regra de negócio nunca vive na rota.

## 2. Convenções REST

- Base: `/api/v1`. Versão no caminho; `v1` só quebra com `v2`.
- Autenticação: cookie de sessão (web) ou `Authorization: Bearer <api_key>` (acesso programático, a introduzir depois de P4).
- Tenant resolvido pela sessão/chave. **Nunca aceite por parâmetro.**
- Paginação por cursor: `?limit=50&cursor=...`.
- Erros normalizados:

```json
{ "error": { "code": "SUBSCRIPTION_EXPIRED",
             "message": "A subscrição expirou.",
             "details": null,
             "requestId": "01J..." } }
```

| HTTP | Uso |
|---|---|
| 400 | validação |
| 401 | não autenticado |
| 402 | subscrição expirada / pagamento necessário |
| 403 | sem permissão |
| 404 | inexistente **ou** de outro tenant (nunca revelar a diferença) |
| 409 | conflito (limite de plano, estado inválido, duplicação) |
| 422 | regra de negócio violada |
| 429 | rate limit |
| 500 | erro interno (detalhe só no log) |

- Idempotência em POST sensíveis via cabeçalho `Idempotency-Key`.
- `X-Request-Id` em todas as respostas, propagado para os logs.

## 3. Superfície prevista

```
Autenticação      POST /auth/register · /auth/login · /auth/logout
                       /auth/forgot-password · /auth/reset-password
Empresa           GET|PATCH /tenants/me · GET /tenants/me/users
                  POST /tenants/me/invitations
Subscrição        GET /subscription · GET /plans
                  POST /subscription/change-plan
Pagamentos        POST /payments · GET /payments · GET /payments/:id
                  POST /payments/callbacks/:provider      (público, validado)
Clientes          GET|POST /customers · GET|PATCH|DELETE /customers/:id
Produtos          GET|POST /products · GET|PATCH|DELETE /products/:id
Documentos        GET|POST /documents · GET|PATCH /documents/:id
                  POST /documents/:id/issue
                  POST /documents/:id/cancel
                  POST /documents/:id/credit-note
                  POST /documents/:id/send
                  GET  /documents/:id/pdf
Recebimentos      GET|POST /receipts · DELETE /receipts/:id
Relatórios        GET /reports/sales · /reports/receivables · /reports/customers
Cron              POST /cron/expire-trials · /cron/mark-past-due
                       /cron/expire-references · /cron/notify   (segredo obrigatório)
Plataforma        GET /admin/tenants · /admin/subscriptions · /admin/payments
                  PATCH /admin/tenants/:id/status
                  POST /admin/payments/:id/confirm
```

## 4. Documentação

Esquemas Zod como fonte única, exportados para OpenAPI 3.1 e publicados numa página interna. A documentação é gerada, não escrita à mão — assim não fica desactualizada.
