# VN INVOICE

**Versão de Negócios Invoice** — plataforma SaaS de facturação para empresas, empresários e profissionais.

> **Estado (29/10/2026):** design system Liquid Glass e ecrã de emissão (dados de demonstração) implementados; análise da API de Facturação Electrónica da AGT e módulo de integração testável localmente. **Sem persistência, sem autenticação, não certificado nem homologado.**
>
> **Antes de qualquer alteração, ler [`INSTRUCOES_OBRIGATORIAS.md`](INSTRUCOES_OBRIGATORIAS.md).**

---

## O que é

Plataforma de facturação por subscrição, multi-tenant, onde cada empresa gere os seus clientes, produtos, documentos, recebimentos e relatórios num espaço isolado. Modelo comercial: 30 dias de período experimental, seguidos de subscrição paga por referência Multicaixa/ATM.

## Documentação

Começa por **[`docs/00-p0-sumario.md`](docs/00-p0-sumario.md)** — sumário executivo da fase de arquitectura.

| Documento | Conteúdo |
|---|---|
| [architecture.md](docs/architecture.md) | Análise, stack, camadas, módulos, multi-tenancy |
| [database.md](docs/database.md) | Modelo de dados |
| [authentication.md](docs/authentication.md) | Identidade e sessões |
| [authorization.md](docs/authorization.md) | Papéis e permissões |
| [subscriptions.md](docs/subscriptions.md) | Planos, trial, estados |
| [payments.md](docs/payments.md) | Pagamentos e idempotência |
| [emis-integration.md](docs/emis-integration.md) | Preparação para a EMIS |
| [invoicing.md](docs/invoicing.md) | Documentos e numeração |
| [api.md](docs/api.md) | API v1 |
| [security.md](docs/security.md) | Segurança e auditoria |
| [testing.md](docs/testing.md) | Testes |
| [deployment.md](docs/deployment.md) | Deploy e operação |
| [roadmap.md](docs/roadmap.md) | Fases P1–P6 |
| [risks.md](docs/risks.md) | Riscos |
| [agt/](docs/agt/) | Integração com a AGT (análise, arquitectura, assinaturas, séries, polling, erros, SAF-T, testes, deploy) |

## Stack

Next.js 16 (App Router) · React 19 · TypeScript estrito · Tailwind CSS 4 · decimal.js · lucide-react · PostgreSQL + Prisma (Fase 3) · Docker Compose em Contabo VPS (Ubuntu LTS).

> A stack da Fase P0 (Supabase + Vercel) foi substituída por PostgreSQL próprio + Docker no Contabo, por decisão do responsável do projecto (29/10/2026). As regras de domínio da P0 mantêm-se.

## Executar localmente

```bash
npm install
npm run dev        # http://localhost:3000 → /app/invoices/new
npm test           # testes de domínio e AGT (node:test, sem dependências)
npm run typecheck
npm run lint
```

Configuração: copiar `.env.example` para `.env.local`. A integração AGT está desligada por omissão.

## Documentação AGT e conformidade

- [`docs/agt/technical-analysis.md`](docs/agt/technical-analysis.md) — análise da API oficial, incoerências e pendências.
- [`docs/compliance/REGISTO_DE_CONFORMIDADE.md`](docs/compliance/REGISTO_DE_CONFORMIDADE.md) — requisitos, fontes e estado.

## Avisos

- A VN INVOICE **não está certificada** por qualquer entidade e este repositório não faz qualquer declaração de conformidade fiscal.
- A integração com a AGT **não está homologada** e a API ainda não foi contactada.
- A integração com a EMIS **não está implementada**. Existe apenas arquitectura preparada para a receber quando houver documentação oficial, credenciais e ambiente de testes.

---

© Versão de Negócios — Comércio Geral e Prestação de Serviços, Lda · NIF 5002174308 · Luanda, Angola
