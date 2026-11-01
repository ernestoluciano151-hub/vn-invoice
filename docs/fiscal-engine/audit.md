# Fiscal Engine — Auditoria do projecto (Fase 0)

> 29/10/2026 · Leitura do repositório **sem alterações de código de produção nem migrations**.
> Legenda: [DOC] requisito técnico oficial AGT · [LEG] requisito legal confirmado · [ARQ] decisão de arquitectura · [PEND] por confirmar.

## 1. Estado actual em resumo

| Componente pedido no brief | Estado |
|---|---|
| `CLAUDE.md`, `INSTRUCOES_OBRIGATORIAS.md` | Existem; regras de conformidade em vigor. |
| `package.json` | Next.js 16.4.3, React 19.3, TypeScript estrito, Tailwind 4, `decimal.js` 10.6, `lucide-react`. Testes com `node:test` (68 a passar). Sem Prisma, sem ORM, sem servidor de BD. |
| Schema Prisma | **Não existe.** Modelo de dados só proposto em `docs/database.md` e `docs/agt/architecture.md` §4 (não aplicado). |
| Empresas / utilizadores / multi-tenant | **Não existem em código.** Só fixtures `DEMO_COMPANY`/`DEMO_USER` (`src/lib/demo/fixtures.ts`). |
| Permissões (RBAC) | **Não existem.** Matriz só em `docs/authorization.md`. |
| Auditoria | **Não existe** em código. Proposta `AgtEvent` (docs). |
| Produtos e serviços | Tipo `CatalogItem` (`src/modules/products/types.ts`) + catálogo demo; sem cadastro. Campos `importedTaxNote`/`importedExemptionNote` apenas informativos. |
| Facturas / recibos / pagamentos / notas de crédito | Só o **editor de rascunho** (`/app/invoices/new`). Sem persistência, sem emissão, sem recibos, sem pagamentos, sem NC. Modelo de leitura `DocumentView` (`src/modules/documents/types.ts`) definido mas sem uso. |
| Cálculos monetários | `decimal.js` com arredondamento por linha (ver §3). |
| APIs / serviços | Nenhuma rota de API. Módulo AGT só servidor, sem chamadas reais. |
| UI Liquid Glass | Componentes em `src/components/ui`, `layout`, `invoicing`. |
| Integração AGT | `src/modules/agt/` testável localmente; não homologada; serviços com payload ambíguo bloqueados em produção. |
| Testes | 68 (`tests/agt`, `tests/invoicing`, `tests/import`). Nenhum teste de BD, multi-tenant ou permissões (não há BD). |

**Conclusão:** o Fiscal Engine nasce quase em terreno limpo. A lógica fiscal hoje é pequena, está concentrada em poucos ficheiros e por isso é fácil de migrar.

## 2. Funcionalidades existentes com impacto fiscal

1. Editor de rascunho: linhas, quantidades, preços, desconto por linha, selector de "imposto" (só "Sem imposto"), totais, extenso, pré-visualização. **Não emite.**
2. Validação de rascunho (`validate.ts`): datas, quantidades, preços, desconto 0–100, taxa existente e `confirmed`.
3. Mapeamento AGT (`agt/mapping/register-invoice.ts`): converte um documento emitido em `document` oficial (taxes, taxContribution, debit/credit, isenção exige `taxExemptionCode`).
4. Importação FactPlus (`import/factplus.ts`): taxas e motivos de isenção dos artigos guardados como **notas**, sem efeito fiscal.

## 3. Mapa dos cálculos e regras fiscais existentes

| Local | O que faz | Classificação | Observação |
|---|---|---|---|
| `invoicing/domain/money.ts` `round2` | Arredonda 2 casas, meio-para-cima | [ARQ] | Bruto e desconto da linha. |
| `invoicing/domain/money.ts` `roundUp2` | Arredonda por excesso ao cêntimo | [DOC] AGT-DOC-06 | Imposto por linha (regra de `taxContribution`). |
| `invoicing/domain/calculate.ts` | bruto → desconto → base → imposto → total; agregação por taxa | [ARQ] + [DOC] | **Núcleo a migrar para o Fiscal Engine.** |
| `invoicing/config/tax-rates.ts` | Lista de taxas; só `NO_TAX` activa | [ARQ] | Sem vigência, sem versão, sem base legal. |
| `invoicing/domain/validate.ts` | Rejeita taxa inexistente ou `confirmed=false` | [ARQ] | Validação fiscal mínima; sem motivo de isenção. |
| `agt/mapping/register-invoice.ts` | `toJsonNumber`, débito/crédito por tipo, isenção exige código | [DOC] | Consome valores calculados; não calcula imposto. |
| `components/invoicing/financial-summary.tsx` | Mostra totais; "Retenções: Por configurar" | UI | Só apresenta resultados de `calculateDocument`. ✔ |
| `components/invoicing/document-preview.tsx` | Mostra totais por linha | UI | Idem. ✔ |
| `components/invoicing/notes-section.tsx` | Interruptor de retenção desactivado | UI | Sem lógica. ✔ |
| `customers/types.ts` `vatWithheldFlag` | Marca "IVA cativo" | [PEND] | Sem efeito. |

## 4. Inconsistências e duplicações encontradas

| # | Problema | Risco | Acção proposta |
|---|---|---|---|
| D-1 | **Mapeamento de tipo de documento → código AGT em dois sítios**: `invoicing/config/document-types.ts` (`agtCode`) e `agt/mapping/document-types.ts` (`MAP`). | Divergência silenciosa. | Fonte única no Fiscal Engine (catálogo de tipos documentais); o módulo AGT consome-a. |
| D-2 | Taxa (`TaxRate`) não tem vigência, versão, base legal, código AGT (`taxType`/`taxCode`) nem motivo de isenção. | Impossível explicar/históricos. | Substituir por `FiscalTreatment` versionado (ver `architecture.md`). |
| D-3 | O cálculo vive em `invoicing/domain` e o mapeamento AGT recebe `taxContribution` já calculado por outro caminho (contrato informal). | Dois cálculos possíveis no futuro (UI vs emissão). | O mesmo `calculateDocument` do motor gera a UI, a emissão e o payload AGT. |
| D-4 | Desconto global, retenções, IVA incluído no preço, IVA cativo: **inexistentes**. | Funcionalidades esperadas (FactPlus) sem base. | Só após regras confirmadas (`tax-rules-register.md`). |
| D-5 | `validate.ts` mistura validação de formulário (datas, descrição) com validação fiscal (taxa confirmada). | Regras fiscais fora do motor. | Separar: formulário fica no módulo de facturação; fiscal passa ao motor. |
| D-6 | Política de arredondamento mista (meio-para-cima no bruto/desconto, excesso no imposto) documentada só em comentários. | Divergência com relatórios futuros. | Documentar em `calculation-rules.md` e expor `RoundingPolicy` versionada. |
| D-7 | Dados reais importados (FactPlus) indicam a configuração real da empresa — Regime Geral, taxas "Isento 0%" e "Taxa14 14%", isenções "art. 12.º n.º 1 al. d) CIVA" em 72/78 artigos — mas são **fonte secundária**. | Tentação de activar estas regras sem confirmação. | Ficam como pistas no registo; activação só com fonte oficial. |

## 5. Riscos

1. **Legal:** activar taxas/isenções sem fonte oficial → documentos inválidos. Mitigação: estado `active` só via processo de revisão (§7 do brief).
2. **Histórico:** sem BD, não há retratos fiscais; quando existirem documentos, alterar uma taxa não pode reescrever o passado.
3. **Multi-tenant/RBAC:** inexistentes; qualquer API fiscal criada antes da Fase 4 seria insegura → o motor fica puro e sem API pública até existir autenticação.
4. **Duplicação futura:** relatórios e SAF-T a recalcular impostos por conta própria → proibido por regra (CLAUDE.md).

## 6. Dependências

- Fase 3 (PostgreSQL + Prisma) para catálogo persistido, perfis fiscais, retratos e auditoria.
- Fase 4 (autenticação, tenants, RBAC) para APIs e gestão de configuração.
- Investigação legal (`legal-analysis.md`) para activar qualquer regra além de "não sujeito/sem imposto".
- Esclarecimentos AGT (P-AGT-07: códigos de isenção; anexos 6.1–6.6).

## 7. Componentes que devem passar a usar o Fiscal Engine

| Consumidor | Hoje | Depois |
|---|---|---|
| Editor de facturas (UI) | `calculateDocument` + `CONFIGURED_TAX_RATES` | `fiscalEngine.calculateDocument(context, lines)` + avisos |
| Validação de rascunho | `validate.ts` (parte fiscal) | `fiscalEngine.validateDocument` |
| Emissão (backend, Fase 5) | — | recalcula com o motor; grava retrato |
| Mapeamento AGT | recebe valores soltos | recebe `FiscalSnapshot` do documento |
| Cadastro de artigos | — | `fiscalEngine.validateItemConfig` |
| Recibos/pagamentos | — | usam o retrato da factura; **não recalculam** impostos |
| Relatórios / SAF-T | — | lêem retratos persistidos |
| Importação FactPlus | notas | mapeamento de notas → tratamentos **confirmados** (revisão humana) |

## 8. Plano de migração gradual (resumo — detalhe em `migration-plan.md`)

1. Criar `src/modules/fiscal-engine/domain` com tipos, catálogo versionado e cálculo **equivalente** ao actual (testes de equivalência: os 13 testes de `calculate.test.ts` têm de produzir os mesmos resultados).
2. Fazer `invoicing/domain/calculate.ts` delegar no motor (fachada), sem mudar resultados.
3. Unificar D-1 (tipos documentais) e D-5 (validação fiscal).
4. Só depois: novas regras (desconto global, retenções, IVA incluído) — cada uma atrás de uma regra do catálogo em estado `active` com base legal.
5. Persistência e APIs nas Fases 3–4.
