# VN INVOICE — Modelo de dados

> **Actualização 01/11/2026:** Tabelas de identidade passam a ser geradas pelo Better Auth; planos e contratos seguem [`consolidacao/04-planos-e-subscricoes.md`](consolidacao/04-planos-e-subscricoes.md) §8. Esquema final revisto antes de cada migração.

> Documento da Fase P0. Proposta para aprovação antes de escrever `schema.prisma`.
> PostgreSQL 15+ · Prisma · Versão 0.1

---

## 1. Convenções

- Chaves primárias: `uuid` (v7 quando disponível, para ordenação temporal e melhor localidade em índices).
- Todas as tabelas de negócio têm `tenant_id uuid NOT NULL` com FK para `tenants(id)`.
- Timestamps: `created_at`, `updated_at` (`timestamptz`, UTC). Apresentação em `Africa/Luanda`.
- Soft delete (`deleted_at`) apenas onde o negócio o exige: clientes, produtos, utilizadores, séries. **Documentos emitidos e pagamentos nunca são apagados**, nem logicamente.
- Dinheiro: `Decimal(18,2)` para totais e `Decimal(18,6)` para preços unitários e quantidades. **Nunca `float`/`double`.** Moeda em ISO-4217 (`AOA` por defeito).
- Enums em Postgres, espelhados em TypeScript.
- Nomes de tabelas em `snake_case`, plural.

---

## 2. Diagrama de relações (essencial)

```text
tenants ─┬─ tenant_users ─── users
         ├─ subscriptions ── plans
         │       └─ subscription_periods
         ├─ payments ─── payment_references
         │       └─ payment_events
         ├─ customers ─┐
         ├─ products   │
         ├─ tax_rates  │
         ├─ invoice_series ─┐
         └─ documents ──────┴─── document_items
                    ├── document_events
                    ├── document_payments ─── receipts
                    └── document_files (PDF)
audit_logs (transversal)   platform_settings (global)
```

---

## 3. Identidade e tenancy

### `users`
Identidade global da pessoa. Um utilizador pode pertencer a várias empresas.

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid PK | espelha `auth.users.id` do Supabase |
| email | citext UNIQUE | |
| full_name | text | |
| phone | text NULL | |
| locale | text | default `pt-AO` |
| is_platform_admin | boolean | default false — Super Admin |
| last_login_at | timestamptz NULL | |
| mfa_enabled | boolean | default false (preparação) |
| created_at / updated_at / deleted_at | | |

Password, verificação de email e recuperação vivem no Supabase Auth. Esta tabela **não** guarda password.

### `tenants`
A empresa.

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| name | text | designação comercial |
| legal_name | text | denominação social |
| tax_id | text | NIF |
| address_line, city, province, country | text | `country` default `AO` |
| email, phone, website | text NULL | |
| logo_url | text NULL | |
| default_currency | char(3) | default `AOA` |
| timezone | text | default `Africa/Luanda` |
| status | enum | `active`, `suspended`, `closed` |
| onboarding_completed_at | timestamptz NULL | |
| created_at / updated_at | | |

Índice único parcial: `UNIQUE (tax_id) WHERE tax_id IS NOT NULL AND status <> 'closed'` — impede duas contas activas com o mesmo NIF (ver anti-abuso de trial em `subscriptions.md`).

### `tenant_users`
Associação utilizador ↔ empresa, com papel.

| Campo | Tipo |
|---|---|
| id, tenant_id, user_id | uuid |
| role | enum `OWNER`, `ADMIN`, `OPERATOR`, `ACCOUNTANT` |
| status | enum `invited`, `active`, `disabled` |
| invited_by, invited_at, accepted_at | |
| created_at / updated_at / deleted_at | |

`UNIQUE (tenant_id, user_id)`. Cada tenant tem **exactamente um** `OWNER` activo — garantido por índice único parcial e verificado na aplicação antes de transferir propriedade.

### `roles` / `permissions` / `role_permissions`
Tabelas presentes desde P1 mas alimentadas por seed a partir da matriz fixa em `authorization.md`. Existem para permitir permissões granulares por tenant no futuro sem migração de dados destrutiva.

---

## 4. Planos e subscrições

### `plans`
| Campo | Tipo | Notas |
|---|---|---|
| id | uuid PK | global, não pertence a tenant |
| code | text UNIQUE | `trial`, `starter`, `professional`, `business`, `enterprise` |
| name, description | text | |
| price_monthly, price_yearly | Decimal(18,2) | |
| currency | char(3) | `AOA` |
| trial_days | int | default 30 |
| is_active, is_public | boolean | |
| sort_order | int | |

**Preços nunca no código.** O Super Admin edita-os na área administrativa.

### `plan_limits`
Chave-valor tipada por plano, para não migrar o esquema a cada limite novo.

| Campo | Tipo |
|---|---|
| plan_id | uuid |
| key | text (`max_users`, `max_documents_per_month`, `max_customers`, `max_products`, `storage_mb`) |
| value | int NULL (`NULL` = ilimitado) |

`UNIQUE (plan_id, key)`.

### `plan_features`
| plan_id | feature_key | enabled |
Ex.: `pdf_custom_logo`, `multi_series`, `api_access`, `credit_notes`, `export_excel`.

### `subscriptions`
Uma linha viva por tenant.

| Campo | Tipo | Notas |
|---|---|---|
| id, tenant_id | uuid | `UNIQUE (tenant_id)` para a subscrição corrente |
| plan_id | uuid | |
| status | enum `trialing`, `active`, `past_due`, `expired`, `suspended`, `cancelled` | |
| billing_cycle | enum `monthly`, `yearly` | |
| trial_started_at, trial_ends_at | timestamptz | fixados na criação da empresa |
| current_period_start, current_period_end | timestamptz | |
| grace_ends_at | timestamptz NULL | tolerância após vencimento |
| cancelled_at, cancel_at_period_end | | |
| created_at / updated_at | | |

### `subscription_periods`
Histórico append-only de cada período activado, com o pagamento que o originou.

| id | subscription_id | plan_id | starts_at | ends_at | payment_id NULL | source enum(`trial`,`payment`,`manual_admin`) | created_at |

`UNIQUE (payment_id)` — **a chave da idempotência**: um pagamento confirmado só pode gerar um período. Ver `payments.md` §5.

### `usage_counters`
Contadores de utilização por tenant e período, para aplicar `plan_limits` sem `COUNT(*)` em tabelas grandes.

| tenant_id | period_ym (`2026-09`) | key | value |

---

## 5. Pagamentos

### `payments`
| Campo | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid | |
| subscription_id, plan_id | uuid | |
| amount | Decimal(18,2) | |
| currency | char(3) | |
| billing_cycle | enum | |
| payment_method | enum `reference`, `bank_transfer`, `manual` | |
| provider | text | `internal_reference`, `multicaixa`, `emis` |
| status | enum `pending`, `processing`, `paid`, `failed`, `expired`, `cancelled`, `refunded` | |
| idempotency_key | text UNIQUE | evita duplicar pedidos |
| external_transaction_id | text NULL | `UNIQUE (provider, external_transaction_id)` |
| expires_at, paid_at, failed_reason | | |
| metadata | jsonb | resposta bruta do provider |
| created_at / updated_at | | |

### `payment_references`
| id | payment_id | entity | reference | amount | expires_at | status | created_at |

`UNIQUE (entity, reference)` enquanto activa. Uma referência pertence a exactamente um pagamento.

### `payment_events`
Append-only. Cada callback, mudança de estado ou acção manual.

| id | payment_id | event_type | provider_event_id NULL | payload jsonb | received_at | processed_at | result |

`UNIQUE (provider, provider_event_id)` — o mesmo callback reentregue não é processado duas vezes.

---

## 6. Facturação

### `customers`
| id | tenant_id | type enum(`individual`,`company`) | name | tax_id NULL | email | phone | address_line | city | province | country | is_international bool | notes | status enum(`active`,`inactive`) | created_at | updated_at | deleted_at |

Índices: `(tenant_id, name)`, `(tenant_id, tax_id)`, pesquisa `pg_trgm` em `name`.
`tax_id` não é obrigatório — há clientes particulares.

### `products`
| id | tenant_id | type enum(`product`,`service`) | code NULL | name | description | unit | unit_price Decimal(18,6) | tax_rate_id NULL | is_active | created_at | updated_at | deleted_at |

`UNIQUE (tenant_id, code) WHERE code IS NOT NULL`.
**Um documento pode ter linhas livres sem produto associado** — não se obriga o utilizador a criar catálogo para facturar um serviço pontual.

### `tax_rates`
| id | tenant_id | code | name | rate Decimal(6,3) | is_exemption bool | exemption_reason NULL | is_default | is_active |

As taxas e motivos de isenção são **configurados pelo utilizador/Super Admin**, não fixados no código: as regras fiscais concretas só entram com a documentação oficial aplicável.

### `invoice_series`
| id | tenant_id | document_type | code | prefix | year NULL | next_number bigint | is_default | is_active | created_at | updated_at |

`UNIQUE (tenant_id, document_type, code)`.

### `documents`
Tabela única para todos os tipos, com discriminador — os tipos partilham 90% da estrutura e diferem em regras, não em colunas.

| Campo | Tipo | Notas |
|---|---|---|
| id, tenant_id | uuid | |
| type | enum `invoice`, `invoice_receipt`, `proforma`, `credit_note`, `debit_note`, `receipt` | |
| status | enum `draft`, `issued`, `cancelled` | |
| series_id | uuid NULL | NULL enquanto rascunho |
| number | bigint NULL | atribuído na emissão |
| full_number | text NULL | ex.: `FT 2026/00042` |
| customer_id | uuid | |
| customer_snapshot | jsonb | dados do cliente **congelados** na emissão |
| issue_date, due_date | date | |
| currency, exchange_rate | | |
| subtotal, discount_total, tax_total, total | Decimal(18,2) | |
| amount_paid, amount_due | Decimal(18,2) | |
| payment_status | enum `unpaid`, `partially_paid`, `paid` | derivado, mantido em transacção |
| notes, terms | text | |
| related_document_id | uuid NULL | nota de crédito → factura de origem |
| cancelled_at, cancelled_by, cancel_reason | | |
| issued_at, issued_by | | |
| hash, previous_hash | text NULL | **reservado** para integridade encadeada; formato por confirmar com documentação oficial |
| created_at / updated_at | | |

Constraints críticas:

```sql
UNIQUE (tenant_id, series_id, number)                    -- nunca dois documentos com o mesmo número
CHECK  (status = 'draft' OR number IS NOT NULL)          -- emitido tem sempre número
CHECK  (total >= 0)
CHECK  (amount_paid <= total)
```

Índices: `(tenant_id, type, issue_date DESC)`, `(tenant_id, customer_id)`, `(tenant_id, payment_status)`, `(tenant_id, full_number)`.

### `document_items`
| id | tenant_id | document_id | line_no | product_id NULL | description | quantity Decimal(18,6) | unit | unit_price Decimal(18,6) | discount_percent | tax_rate_id NULL | tax_rate_snapshot Decimal(6,3) | line_subtotal | line_tax | line_total |

Snapshots de preço e taxa: alterar o produto amanhã não pode alterar uma factura emitida ontem.

### `document_events`
Append-only, sem update nem delete.

| id | tenant_id | document_id | event_type (`created`,`updated`,`issued`,`sent`,`viewed`,`paid`,`cancelled`,`pdf_generated`) | actor_user_id | payload jsonb | created_at |

### `receipts` / `document_payments`
| receipts | id | tenant_id | customer_id | method enum(`cash`,`transfer`,`multicaixa`,`cheque`,`other`) | amount | received_at | reference | notes |
| document_payments | id | tenant_id | document_id | receipt_id | amount |

Um recebimento pode liquidar várias facturas e uma factura pode ser liquidada por vários recebimentos. `amount_paid` do documento é recalculado dentro da mesma transacção.

### `document_files`
| id | tenant_id | document_id | kind (`pdf`) | storage_path | checksum | size_bytes | created_at |

---

## 7. Transversal

### `audit_logs`
| id | tenant_id NULL | actor_user_id NULL | action | entity_type | entity_id | before jsonb NULL | after jsonb NULL | ip_hash | user_agent | created_at |

`tenant_id` nulo em acções de plataforma. Sem update nem delete; particionamento mensal a partir do momento em que o volume o justifique.

### `platform_settings`
Configuração global do Super Admin: email, pagamentos, documentos, segurança, integrações. Segredos **não** ficam aqui — ficam em variáveis de ambiente; esta tabela guarda referências e opções não sensíveis.

### `email_log`
| id | tenant_id NULL | to | template | status | provider_message_id | error | sent_at |

---

## 8. Migrations e dados iniciais

- Toda a alteração de esquema é uma migration Prisma versionada. Sem `db push` em produção.
- Seed cria: planos por defeito (inactivos até o Super Admin confirmar preços), permissões, e o primeiro Super Admin a partir de variáveis de ambiente.
- Cada tenant novo recebe, na transacção de criação: série por defeito para factura, taxa por defeito e definições de documento.

## 9. Backups e retenção

- Backups automáticos diários do Postgres gerido + PITR.
- Restauro testado ao menos uma vez antes do lançamento (Fase P6, item de checklist).
- Documentos e ficheiros PDF em storage com versionamento; nunca sobrescritos.
