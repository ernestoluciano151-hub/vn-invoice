# CLAUDE.md — VN INVOICE

@AGENTS.md

> Documento principal de orientação. Actualizado a 01/11/2026 (consolidação da arquitectura, `docs/consolidacao/`).
> **Princípio fundamental: a teoria vem primeiro, depois a prática.**

## Regra n.º 1 (obrigatória, não opcional)

No início de **cada** sessão e de **cada** tarefa, antes de qualquer alteração:

1. Ler este ficheiro.
2. Ler **[`INSTRUCOES_OBRIGATORIAS.md`](INSTRUCOES_OBRIGATORIAS.md)** — documento central e vinculativo (as dez regras do §0).
3. Ler a documentação do módulo a alterar (`docs/consolidacao/`, `docs/`, `docs/agt/`, `docs/fiscal-engine/`, `docs/compliance/`).
4. Consultar as fontes oficiais aplicáveis (legislação, AGT, documentação oficial das tecnologias).
5. Verificar o estado actual do repositório e das funcionalidades (não duplicar o que já existe).
6. Apresentar a análise e o plano (fases A–E de `INSTRUCOES_OBRIGATORIAS.md` §5) e só depois implementar o que estiver autorizado.

Se `INSTRUCOES_OBRIGATORIAS.md` não existir: parar e recriá-lo antes de implementar.

## Objectivo e posicionamento

SaaS multi-empresa de facturação para o mercado angolano (Kwanza). Cada empresa subscritora trabalha num espaço isolado. Modelo comercial: trial de 30 dias e subscrição nos níveis START, ESSENCIAL, PRO, MAX e ENTERPRISE (matriz decidida a 01/11/2026, publicação pendente do IVA, `docs/consolidacao/04`); pagamentos só pela EasyPay, com confirmação automática (widget, API e webhooks). **Não está certificado nem homologado pela AGT.**

## Arquitectura (resumo)

- Três superfícies: site público, área de cliente (`/app`), backoffice (`admin.vninvoice.co.ao`, doc. 03).
- Camadas: UI → casos de uso (Server Actions / Route Handlers com guardas) → domínio puro → Fiscal Engine → infraestrutura atrás de interfaces.
- Detalhe: [`docs/consolidacao/01-arquitectura-geral.md`](docs/consolidacao/01-arquitectura-geral.md). Índice e decisões pendentes: [`docs/consolidacao/00-indice-e-decisoes.md`](docs/consolidacao/00-indice-e-decisoes.md).

## Tecnologias aprovadas

| Em uso | Aprovadas, por implementar (fase) |
|---|---|
| Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript estrito, Tailwind CSS 4, decimal.js, lucide-react, `node:test`, Web Push (`web-push`, D-19), Sentry cloud UE (`@sentry/nextjs`, Fase 8), Umami Cloud UE (Fase 8), GitHub Actions (CI Fase 1: lint, typecheck e testes de domínio) | PostgreSQL + Prisma 7 (1) · Better Auth (2) · Resend (2) · Cloudflare Turnstile (2) · Chatwoot (7) · Brevo e Listmonk (7) · EasyPay/AppyPay, referências Multicaixa (5) · Docker Compose + Caddy no Contabo (8) |

Responsabilidades de cada uma: [`docs/consolidacao/02-matriz-tecnologias.md`](docs/consolidacao/02-matriz-tecnologias.md). Nenhuma tecnologia nova sem documentação oficial lida, registo na matriz e aprovação. Não substituir tecnologias existentes sem justificação técnica escrita. Não reimplementar o que o Better Auth já faz.

## Estrutura dos módulos

`src/modules/<módulo>/` com `domain/` (puro, sem I/O), configuração e infraestrutura separadas. Existentes: `invoicing`, `documents`, `customers`, `products`, `company`, `exchange-rates`, `taxpayer-lookup`, `import`, `fiscal-engine`, `agt`, `payments` (só a preparação EasyPay), `plans` (catálogo na base), `subscriptions` (trial, estados, quotas), `observability` (Sentry e Umami, limpeza dos dados). Previstos: `identity`, `tenancy`, `authorization`, `platform-admin`, `communications`, `support`, `audit`. Um módulo não importa ficheiros internos de outro.

## Padrões de desenvolvimento

- Valores monetários em `decimal.js` (strings canónicas), nunca `number`. Datas fiscais em `AAAA-MM-DD`, fuso Africa/Luanda.
- Next.js 16: `params`/`searchParams` são Promises; ler `node_modules/next/dist/docs/` antes de usar APIs novas.
- Código e identificadores em inglês; textos e documentação em português (angolano/europeu). Textos da UI humanizados, sem travessões; ajuda em FAQ atrás do botão «?».
- Serviços externos atrás de interfaces e com interruptor `*_ENABLED`; desligados, a UI mostra o estado real.

## Segurança e multi-tenancy

- `tenant_id` em todas as tabelas de negócio; empresa activa resolvida no servidor (nunca do URL/corpo/cabeçalho do cliente); extensão Prisma de isolamento; suite de acesso cruzado obrigatória.
- Sessão validada em cada página e acção (o `proxy.ts` só redirecciona). RBAC com menor privilégio; guardas da plataforma separadas das da empresa.
- Segredos só no servidor (env/Docker secrets). Nada de dados fiscais, senhas, tokens ou chaves para Sentry, Chatwoot, Brevo, Listmonk ou Umami.
- Auditoria só de acrescentar para operações administrativas sensíveis.

## Fiscal Engine (obrigatório)

Facturação, recibos/pagamentos, notas de crédito e débito, cadastro de artigos e serviços, relatórios, SAF-T e integração AGT **consomem** o Fiscal Engine (`src/modules/fiscal-engine/` — núcleo M1 implementado e equivalente ao cálculo actual; ver `docs/fiscal-engine/`). Nenhum destes módulos calcula impostos, retenções ou totais fiscais por conta própria, nem guarda taxas/códigos fiscais no código. Desde a migração M2 (03/11/2026, autorizada), `src/modules/invoicing/domain/calculate.ts` é uma fachada do motor e, na emissão, o servidor recalcula os totais com o motor (`fiscal-engine/issuance.ts`) e recusa os que não batem; qualquer alteração ao cálculo tem de manter `tests/fiscal-engine/equivalence.test.ts` a passar (referência congelada em `tests/fiscal-engine/reference/`). Só regras `active` são aplicadas; as taxas de IVA confirmadas estão no catálogo como `confirmed` (inactivas) até revisão profissional. **Do contabilista só há uma resposta (F-21, vias impressas, 04/12/2026, transmitida pelo responsável); do jurista, uma (J-11, notificações push, 07/12/2026, transmitida pelo responsável)** — pendências em [`docs/consolidacao/06-pendencias-fiscais-juridicas.md`](docs/consolidacao/06-pendencias-fiscais-juridicas.md).

## Estratégia de testes

Domínio com `node:test` (`tests/`); e2e com Playwright a partir da Fase 2. Bloqueiam a conclusão: isolamento entre empresas, matrizes de permissões, numeração concorrente, imutabilidade, equivalência fiscal, quotas na fronteira, idempotência de pagamentos, limpeza de dados enviados a terceiros. Matriz completa: [`docs/consolidacao/08-riscos-e-testes.md`](docs/consolidacao/08-riscos-e-testes.md).

## Processo de implementação

Ordem: `LER → INVESTIGAR → ANALISAR → DOCUMENTAR → VALIDAR → PLANEAR → IMPLEMENTAR → TESTAR → REVER → HOMOLOGAR`. Fases e critérios de saída: [`docs/consolidacao/07-plano-implementacao.md`](docs/consolidacao/07-plano-implementacao.md). Nenhuma fase arranca sem aprovação. Migrações destrutivas, operações com dados reais e alterações críticas exigem autorização explícita. Commit e push só quando o responsável pedir.

## Regras para agentes

- Estas regras aplicam-se a **todos** os agentes, incluindo agentes secundários e workflows: cada um lê `CLAUDE.md`, `INSTRUCOES_OBRIGATORIAS.md` e a documentação do módulo antes de executar código.
- O prompt de um agente secundário inclui as restrições aplicáveis (fiscais, segurança, não simular integrações) e o âmbito exacto; agentes de pesquisa não alteram ficheiros.
- O resultado de um agente é verificado pelo agente principal antes de ser apresentado como facto.

## Procedimentos de revisão

Relatório no fim de cada tarefa relevante (`INSTRUCOES_OBRIGATORIAS.md` §12): análise, fontes, alterações, ficheiros, testes executados com resultados reais, pendências, riscos e estado real da homologação. Alterações fiscais, de segurança ou de base de dados são revistas antes de entrar na `main`.

## Nunca

- Inventar endpoints, códigos, taxas, isenções, prazos ou regras fiscais.
- Activar isenções, reduções ou benefícios (por região, actividade ou tipo de entidade) sem validação profissional.
- Simular uma integração externa (AGT, EasyPay, Multicaixa/EMIS, email, pagamentos) como se estivesse funcional.
- Marcar um pagamento como confirmado sem evidência do mecanismo autorizado.
- Copiar conteúdo fiscal português do protótipo (`design-reference/`).
- Afirmar certificação, homologação, "Validado pela AGT" ou pagamento confirmado sem prova real.
- Colocar segredos ou chaves privadas no código, no frontend, em logs ou em imagens Docker.
- Apagar ou editar documentos emitidos, submissões ou auditoria (nem pelo backoffice).
- Usar credenciais ou ambiente de produção da AGT em testes.

## Comandos

```bash
npm run dev          # desenvolvimento
npm run lint
npm run typecheck
npm test             # testes de domínio e AGT (node:test)
```

## Idioma

Português (variante angolana/europeia): "factura", "facturação", "actualizar". Código e identificadores em inglês.
