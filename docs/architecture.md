# VN INVOICE — Arquitectura

> **Actualização 01/11/2026:** Stack, deploy e autenticação substituídos por [`consolidacao/01-arquitectura-geral.md`](consolidacao/01-arquitectura-geral.md). Mantém-se como histórico do modelo multi-tenant e das camadas.

> Documento da Fase P0. Nada aqui foi implementado ainda.
> Versão 0.1 — 04/09/2026

---

## 1. Resultado da análise do projecto existente

| Item verificado | Resultado |
|---|---|
| Pasta do projecto | `~/Documents/VN INVOICE` |
| Conteúdo | **Vazia** — 0 ficheiros, 0 subpastas |
| Stack existente | Nenhuma |
| Base de dados existente | Nenhuma |
| Sistema de autenticação existente | Nenhum |
| Integrações existentes | Nenhuma |
| Ficheiros de configuração | Nenhum |
| Repositório Git | Não inicializado |
| Conflitos arquitecturais | Nenhum — não há código legado a preservar |

**Conclusão:** trata-se de um projecto *greenfield*. Aplica-se a regra 4.1 do prompt mestre: *"Se o projecto estiver vazio, cria a arquitectura inicial."* Não há risco de quebrar funcionalidades existentes, mas também não há nada aproveitável — todas as decisões estruturais são tomadas agora e serão caras de reverter depois da Fase P4.

---

## 2. Stack aprovada

| Camada | Tecnologia | Justificação |
|---|---|---|
| Framework | **Next.js 15 (App Router)** + TypeScript `strict` | Uma só codebase para UI e API; Server Components reduzem JS no cliente (relevante para ligações móveis em Angola); Route Handlers dão API REST versionada para futura app mobile. |
| ORM | **Prisma** | Migrations versionadas, type-safety ponta a ponta, extensões de cliente para forçar isolamento por tenant. |
| Base de dados | **PostgreSQL (Supabase)** | Transacções ACID (obrigatório para numeração de documentos), `SELECT … FOR UPDATE`, constraints parciais, backups geridos. |
| Autenticação | **Supabase Auth (GoTrue)** | Hashing, verificação de email, recuperação de password e MFA já resolvidos e auditados. A camada de negócio (tenants, papéis) é nossa. |
| UI | Tailwind CSS + shadcn/ui + Radix | Componentes acessíveis, sem dependência de biblioteca pesada; tema próprio VN. |
| Validação | **Zod** | Um só esquema partilhado entre formulário, Server Action e Route Handler. |
| Estado servidor | TanStack Query (apenas em vistas interactivas) | Cache e revalidação em listas e dashboards. |
| PDF | React-PDF ou Puppeteer/Chromium em worker | Decidido na Fase P4 após medir tempo de geração. |
| Email | Provider abstraído (`EmailService`) + Resend/SMTP por env | Troca de fornecedor sem tocar no domínio. |
| Testes | Vitest (unitário/integração) + Playwright (e2e) | |
| Deploy | Vercel + Supabase, CI no GitHub Actions | |
| Observabilidade | Sentry (erros) + logs estruturados (pino) | |

### Porque não outra coisa

- **Não** um backend NestJS separado nesta fase: duplica autenticação, DTOs e deploy sem benefício real enquanto o único cliente for a web. A API REST versionada (`/api/v1/...`) fica desde já desenhada, por isso extrair o backend mais tarde é um refactor localizado, não uma reescrita.
- **Não** RLS do Postgres como *única* linha de defesa: o Prisma liga-se com um utilizador de serviço e as políticas RLS **não** se aplicam a essa ligação. Ver secção 5.

---

## 3. Camadas

```text
app/                      Next.js App Router (UI + rotas)
├── (marketing)/          páginas públicas, preços
├── (auth)/               login, registo, recuperação
├── (app)/                aplicação autenticada por tenant
│   ├── dashboard/
│   ├── facturacao/
│   ├── clientes/
│   ├── produtos/
│   ├── pagamentos/
│   ├── relatorios/
│   ├── subscricao/
│   └── definicoes/
├── (admin)/              área do Super Admin da plataforma
└── api/v1/               Route Handlers (REST) + webhooks

src/
├── modules/              um módulo por domínio (ver 4)
│   └── <modulo>/
│       ├── domain/       entidades, value objects, regras puras
│       ├── application/  casos de uso (services), sem I/O directo
│       ├── infra/        repositórios Prisma, adaptadores externos
│       └── ui/           componentes específicos do módulo
├── shared/
│   ├── auth/             sessão, guardas, contexto de tenant
│   ├── db/               cliente Prisma + extensão de tenancy
│   ├── errors/           tipos de erro e mapeamento HTTP
│   ├── money/            aritmética monetária e arredondamento
│   ├── audit/            registo de eventos
│   └── validation/       esquemas Zod partilhados
└── config/               leitura e validação de variáveis de ambiente

prisma/                   schema.prisma + migrations + seeds
tests/                    unit, integration, e2e
docs/                     esta documentação
```

**Regra de dependência:** `ui → application → domain`. `infra` implementa interfaces declaradas em `application`. `domain` não importa nada de `infra` nem de Next.js. Isto é o que permite testar cálculos de factura e transições de subscrição sem base de dados.

---

## 4. Módulos

| Módulo | Responsabilidade | Fase |
|---|---|---|
| `identity` | Utilizadores, sessões, convites, perfis | P1 |
| `tenancy` | Empresas, membros, contexto de tenant | P1 |
| `authorization` | Papéis, permissões, verificação de acesso | P1 |
| `billing-plans` | Planos, preços, limites, funcionalidades | P2 |
| `subscriptions` | Subscrições, trial, estados, renovação, quotas | P2 |
| `payments` | Pedidos de pagamento, referências, providers, reconciliação | P3 |
| `customers` | Clientes da empresa | P4 |
| `catalog` | Produtos e serviços, unidades, impostos | P4 |
| `invoicing` | Documentos, linhas, séries, numeração, cálculos, PDF | P4 |
| `receivables` | Recebimentos, estado de pagamento dos documentos | P4 |
| `reporting` | Relatórios e exportações | P4 |
| `platform-admin` | Área do Super Admin | P5 |
| `notifications` | Email e notificações internas | P2→P6 |
| `audit` | Registo imutável de eventos | P1 |

Cada módulo expõe uma API pública num `index.ts`. Módulos não importam ficheiros internos uns dos outros.

---

## 5. Multi-tenancy

**Modelo escolhido:** base de dados única, esquema partilhado, coluna `tenant_id` em todas as tabelas de negócio.

Alternativas descartadas: um esquema por empresa (migrations tornam-se O(n) no número de clientes) e uma base por empresa (custo e operação incomportáveis nesta escala).

### Três barreiras, não uma

1. **Contexto de pedido.** Cada pedido autenticado resolve `{ userId, tenantId, role, permissions }` no servidor, a partir da sessão e de `tenant_users`. O `tenantId` **nunca** vem do corpo do pedido, de um query param ou de um cabeçalho enviado pelo cliente.

2. **Extensão do cliente Prisma.** Todas as leituras e escritas passam por um cliente derivado que injecta `tenant_id` nos `where` e nos `data`. Modelos marcados como tenant-scoped que sejam consultados sem contexto de tenant lançam erro em tempo de execução — falha ruidosa, não silenciosa.

```ts
// esboço conceptual
const db = prisma.$extends(withTenant(ctx.tenantId));
// db.invoice.findMany() => WHERE tenant_id = ctx.tenantId, sempre
```

3. **Constraints e RLS.** Chaves únicas compostas incluem `tenant_id` (ex.: `(tenant_id, series_id, number)`). RLS fica activa em todas as tabelas de negócio para proteger qualquer acesso feito via `supabase-js` com o JWT do utilizador (Storage, futuras funções edge). **Nota honesta:** com o Prisma a ligar-se por ligação directa com utilizador de serviço, o RLS não é aplicado — por isso a barreira 2 é a que realmente protege no dia-a-dia, e é ela que tem de ser testada.

### Teste obrigatório

Suite `tenant-isolation` que, para cada entidade de negócio, cria dois tenants e verifica que o tenant B recebe 404/403 — nunca dados — em leitura, escrita, actualização e eliminação de recursos do tenant A. Sem esta suite verde, nenhum módulo é considerado concluído.

---

## 6. Fluxos principais

### 6.1 Registo → trial

```text
Registo (email + password)
    ↓
Verificação de email
    ↓
Criação da empresa (nome, NIF, morada, moeda, regime)
    ↓
tenant + tenant_user(role=OWNER) + subscription(status=trialing, 30 dias)
    ↓
Série de documentos por defeito + definições fiscais por defeito
    ↓
Dashboard
```

Tudo dentro de uma transacção. Se qualquer passo falhar, não fica meia empresa criada.

### 6.2 Subscrição e pagamento por referência

```text
Escolha de plano → PaymentIntent (pending) → referência gerada
    → utilizador paga no Multicaixa/ATM
    → confirmação recebida (callback ou conciliação manual)
    → validação e idempotência
    → subscrição activada/renovada + transacção registada + email
```

Detalhe em `subscriptions.md` e `payments.md`.

### 6.3 Emissão de documento

```text
Rascunho (sem número) → validação → EMISSÃO
    → número atribuído dentro de transacção com lock na série
    → documento fica imutável
    → evento em document_events
    → PDF gerado e guardado
    → envio opcional por email
```

Correcções após emissão fazem-se por nota de crédito/débito ou anulação registada — nunca por edição do documento emitido. Detalhe em `invoicing.md`.

---

## 7. Decisões que ficam registadas

| # | Decisão | Motivo | Custo de reverter |
|---|---|---|---|
| D1 | Next.js full-stack em vez de backend separado | Velocidade; um só deploy; API v1 desenhada desde já | Médio |
| D2 | `tenant_id` partilhado em vez de esquema por empresa | Migrations e custo operacional | Alto |
| D3 | Supabase Auth para identidade, domínio próprio para tenancy/RBAC | Não reimplementar criptografia de sessões | Médio |
| D4 | Isolamento aplicado na camada de dados (extensão Prisma), RLS como reforço | Prisma não respeita RLS na ligação de serviço | Alto |
| D5 | Valores monetários em `Decimal`, nunca em `float` | Erros de arredondamento em documentos fiscais são inaceitáveis | Alto |
| D6 | Documento emitido é imutável | Requisito de qualquer sistema de facturação sério | Alto |
| D7 | Pagamentos atrás de uma interface `PaymentProvider` | EMIS entra como implementação, não como reescrita | Baixo |
| D8 | Nada de integração EMIS por suposição | Sem documentação oficial, qualquer código seria ficção | — |

---

## 8. O que esta arquitectura **não** faz

- Não declara conformidade fiscal nem certificação AGT. Existem campos e ganchos preparados (ver `invoicing.md` §7), mas as regras concretas só entram com a documentação oficial.
- Não implementa integração EMIS. Ver `emis-integration.md`.
- Não inclui app mobile. A API v1 fica desenhada para a suportar.
- Não inclui gestão de stock. O catálogo é de produtos/serviços para facturação; inventário é decisão pós-P6.
