# Fiscal Engine — Arquitectura proposta

> 29/10/2026 · **Proposta (Fase 2). Nada implementado.** Aguarda revisão.

## 1. Princípios [ARQ]

1. **Fonte única.** Nenhum módulo calcula impostos, retenções ou totais fiscais fora do motor.
2. **Puro e determinístico.** O domínio não faz I/O, não lê o relógio nem a BD: recebe `FiscalContext` + catálogo **já resolvido para a data fiscal** e devolve o mesmo resultado para a mesma entrada.
3. **Regras como dados, não como código.** Taxas, códigos e bases legais vivem no catálogo versionado; o código só conhece *tipos de tratamento* (sujeito, isento, não sujeito, retenção).
4. **Nunca escolher em silêncio.** Dados insuficientes ou regra não activa → resultado com `errors`/`warnings`, nunca um tratamento por omissão.
5. **Explicável.** Cada valor traz a regra (id + versão), base legal, fórmula, intermédios e arredondamentos.
6. **Histórico imutável.** Documentos guardam um `FiscalSnapshot`; o catálogo actual não reescreve o passado.
7. **Sem sobre-engenharia.** Segue o padrão já usado em `src/modules/agt` e `src/modules/invoicing` (domínio puro + config + testes `node:test`).

## 2. Estrutura

```
src/modules/fiscal-engine/
├── domain/                 puro, sem I/O
│   ├── types.ts            FiscalContext, FiscalRule, Treatment, LineInput, Result, Explanation
│   ├── catalog.ts          resolução de regras por data/estado/tenant (função pura sobre uma lista)
│   ├── rounding.ts         política de arredondamento versionada (move money.ts round2/roundUp2)
│   ├── determine.ts        enquadramento: contexto + artigo + operação → tratamento candidato
│   ├── calculate.ts        linha e documento (substitui invoicing/domain/calculate.ts)
│   ├── validate.ts         erros impeditivos vs avisos
│   └── explain.ts          trilho de cálculo legível
├── application/            casos de uso (orquestram domínio + repositórios)
│   ├── calculate-document.ts
│   ├── validate-before-issue.ts
│   ├── validate-item-config.ts
│   └── manage-rules.ts     propor / rever / activar / suspender (com auditoria)
├── infrastructure/         Fase 3+
│   ├── prisma-rule-repository.ts
│   ├── prisma-profile-repository.ts
│   └── seed/               regras CONFIRMADAS (com fonte), carregadas por migration de dados revista
└── api/                    Fase 4+: server actions/route handlers com RBAC + tenant
```

Os testes ficam em `tests/fiscal-engine/` (convenção actual do projecto), não dentro do módulo.

## 3. Conceitos do domínio

| Conceito | Descrição |
|---|---|
| `FiscalRule` | Entrada do catálogo: id imutável, versão, imposto (`IVA`, `IS`, `IEC`, `CEOC`, `NS`, retenções), tipo de tratamento, percentagem/método, código oficial (ex.: `taxCode` AGT `NOR/INT/RED/ISE/OUT`, código de isenção), base legal, condições, vigência, estado, fonte, revisão. |
| `FiscalTreatment` | O que a linha recebe: `subject` (taxa x%), `exempt` (motivo obrigatório), `not_subject`, mais zero ou mais `withholding`. Não são mutuamente exclusivos com retenções. |
| `CompanyFiscalProfile` | Regime, enquadramento IVA, actividades, benefícios com comprovativos e vigência, estado de validação. |
| `FiscalContext` | Empresa (perfil), cliente (país, NIF, flags relevantes), tipo de documento, data fiscal relevante, moeda, regras resolvidas. |
| `FiscalResult` | Linhas calculadas, totais por categoria fiscal (para `taxes[]` AGT e relatórios), retenções, total, a pagar, `errors[]`, `warnings[]`, `explanations[]`, `rulesUsed[]` (id+versão). |
| `FiscalSnapshot` | Cópia imutável de `FiscalContext` relevante + `FiscalResult` + hash, gravada no documento emitido. |

## 4. Estados de uma regra (ciclo de vida)

```
draft ─▶ in_review ─▶ confirmed ─▶ active ─▶ (suspended | expired | superseded)
                 └──▶ rejected
```

- `confirmed` = fonte oficial verificada e registada em `tax-rules-register.md`.
- `active` = confirmada **e** dentro da vigência **e** activada por alguém com permissão de gestão de regras globais (dois revisores: técnico + fiscal). Inserir na BD não activa.
- O motor só aplica automaticamente regras `active` cuja vigência cobre a data fiscal. `suspended`/`expired`/`superseded` continuam legíveis para explicar documentos antigos.

## 5. Fluxo de emissão (consumidores)

1. UI recolhe dados → `calculateDocument` (pré-visualização; resultado não vinculativo).
2. Emissão no backend → `validateBeforeIssue` volta a resolver regras para a data fiscal e recalcula; se divergir do enviado pela UI, usa o do servidor e devolve aviso.
3. Transacção: número, `FiscalSnapshot`, documento imutável, outbox AGT.
4. Recibos, pagamentos, relatórios e SAF-T lêem o snapshot. **Nunca recalculam** impostos do documento original.

## 6. O que fica fora do motor

- Validação de formulário não fiscal (descrição vazia, datas mal formadas) → módulo de facturação.
- Numeração e séries → módulo de facturação + AGT.
- Comunicação AGT → módulo AGT (consome o snapshot). Desde 07/12/2026, `src/modules/agt/mapping/from-stored-document.ts` lê os totais congelados e, da regra de cada linha, `tax`, `officialCode` e `ratePercent`; não recalcula, só verifica contra as fórmulas da AGT e recusa o documento que não bate (P-AGT-17). Por isso, nesse dia, o IVA-RATE-01 recebeu `officialCode: "NOR"` (registarFactura v2, tabela de cenários, cenário 1: IVA NOR com 14% em AO). Só o código mudou: estado, taxa, vigência e cálculo ficam iguais (`catalog-frozen.test.ts` e `equivalence.test.ts` a passar).
