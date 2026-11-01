# VN INVOICE — Fase P0 · Sumário executivo

> **Nota (29/10/2026):** a stack de infraestrutura foi alterada para PostgreSQL próprio + Docker Compose num Contabo VPS (em vez de Supabase + Vercel); a autenticação deixa de depender do Supabase Auth e será definida na Fase 4. As regras de domínio deste documento mantêm-se. Ver `README.md` e `INSTRUCOES_OBRIGATORIAS.md`.

> Data: 04/09/2026 · Versão 0.1 · **Aguarda aprovação para iniciar a Fase P1**

## 1. Análise do projecto existente

A pasta `~/Documents/VN INVOICE` está **vazia**: sem código, sem base de dados, sem autenticação, sem integrações, sem Git. Não há stack a identificar nem conflitos arquitecturais a resolver — o projecto começa do zero, e todas as decisões estruturais são tomadas agora.

## 2. Stack decidida

Next.js 15 (App Router) + TypeScript · Prisma · PostgreSQL no Supabase · Supabase Auth para identidade · Tailwind + shadcn/ui · Zod · Vitest e Playwright · deploy na Vercel.

## 3. Arquitectura em uma página

- **SaaS multi-tenant** com base única e `tenant_id`, isolado em três camadas: contexto resolvido no servidor, extensão do cliente Prisma que injecta o tenant em todas as consultas, e constraints na base de dados. O RLS fica activo como reforço, com a ressalva honesta de que não se aplica à ligação do Prisma — por isso a camada de aplicação é a que tem de ser testada.
- **Módulos por domínio** com dependência `ui → application → domain`; regras de negócio testáveis sem base de dados.
- **14 módulos** mapeados por fase, de `identity` a `platform-admin`.
- **17 grupos de entidades** definidos, com chaves, índices e constraints críticas — em especial `UNIQUE (tenant_id, series_id, number)` e `UNIQUE (payment_id)` em `subscription_periods`.

## 4. Os quatro pontos onde este sistema pode falhar gravemente

1. **Mistura de dados entre empresas** → três barreiras + suite de isolamento obrigatória.
2. **Números de documento duplicados** → lock de série em transacção + constraint única + teste de concorrência.
3. **Activação dupla de subscrição** → idempotência garantida na base de dados, não só no código.
4. **Alteração de documento emitido** → imutabilidade após emissão; correcções por nota de crédito.

Tudo o resto é trabalho; estes quatro são os que destroem a credibilidade do produto.

## 5. Trial e subscrições

Trial de 30 dias iniciado na criação da **empresa**, com datas gravadas na base de dados — nunca calculado a partir do cliente ou da sessão. Estados: `trialing`, `active`, `past_due`, `expired`, `suspended`, `cancelled`. Após a expiração o acesso às funcionalidades pagas fecha, mas **nada é apagado**: o utilizador continua a consultar, exportar e descarregar, e pode pagar para reactivar.

## 6. Pagamentos e EMIS

Camada `PaymentService` sobre uma interface `PaymentProvider`, com três implementações previstas: interna (funcional em P3), Multicaixa e EMIS (esqueletos). A confirmação manual feita pelo Super Admin passa **pelo mesmo caminho de código** que a confirmação automática passará — quando a integração oficial chegar, o fluxo de activação já está testado em produção.

**Nada da EMIS foi inventado.** Sem documentação oficial, credenciais e ambiente de testes, não há endpoints, formatos nem afirmações de certificação. O que existe é o encaixe.

## 7. Roadmap

| Fase | Conteúdo | Estimativa |
|---|---|---|
| P1 | Fundação: schema, auth, multi-tenancy, RBAC, layout | ~2 sem |
| P2 | Planos, trial de 30 dias, estados de subscrição | ~1,5 sem |
| P3 | Pagamentos, referências, idempotência, reconciliação | ~2 sem |
| P4 | Clientes, produtos, documentos, numeração, PDF, recebimentos, relatórios | ~3,5 sem |
| P5 | Área administrativa da plataforma | ~1,5 sem |
| P6 | Qualidade, segurança, produção | ~2 sem |
| | **Total** | **~12,5 sem** |

A integração EMIS não está no caminho crítico: entram +1 a 2 semanas quando houver documentação.

## 8. Riscos principais

Requisitos fiscais desconhecidos (R3, o mais provável de causar retrabalho) · atraso da documentação EMIS (R4) · crescimento do âmbito (R10) · um só programador (R14). Lista completa em `risks.md`.

## 9. Preciso de ti — três decisões antes da Fase P4

1. Requisitos fiscais oficiais aplicáveis à facturação em Angola (fonte oficial, não suposição).
2. Preços e limites concretos de cada plano, em AOA.
3. Documentação técnica e credenciais da EMIS, quando as tiveres.

Nenhuma delas bloqueia o arranque de P1.

## 10. Pedido de aprovação

Se aprovares esta arquitectura, a Fase P1 entrega: repositório inicializado, `schema.prisma` completo com a primeira migration, autenticação a funcionar, criação de empresa em transacção, RBAC com a matriz definida, isolamento entre tenants com a respectiva suite de testes, layout base e CI.

**Diz apenas "aprovado P1" — ou o que queres alterar antes.**

---

### Documentos desta fase

| Ficheiro | Conteúdo |
|---|---|
| `00-p0-sumario.md` | este documento |
| `architecture.md` | análise, stack, camadas, módulos, multi-tenancy, decisões |
| `database.md` | modelo de dados completo |
| `authentication.md` | fluxos de identidade e sessão |
| `authorization.md` | papéis e matriz de permissões |
| `subscriptions.md` | planos, trial de 30 dias, máquina de estados |
| `payments.md` | referências, providers, idempotência, reconciliação |
| `emis-integration.md` | preparação e checklist para a integração oficial |
| `invoicing.md` | documentos, numeração, cálculos, imutabilidade |
| `api.md` | superfície REST e convenções |
| `security.md` | modelo de ameaças e controlos |
| `testing.md` | estratégia e testes que bloqueiam merge |
| `deployment.md` | ambientes, variáveis, pipeline, checklist |
| `roadmap.md` | fases, entregáveis e critérios de aceitação |
| `risks.md` | registo de riscos |
