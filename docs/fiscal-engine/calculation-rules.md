# Fiscal Engine — Regras de cálculo

> Distinção obrigatória: [DOC] requisito técnico AGT · [LEG] confirmado em lei (ver `tax-rules-register.md`) · [ARQ] decisão interna · [PEND].

## Ordem por linha (estado actual, a preservar na migração)

| Passo | Fórmula | Arredondamento | Classificação |
|---|---|---|---|
| Bruto | `quantidade × preço` | 2 casas, meio-para-cima | [ARQ] |
| Desconto de linha | `bruto × desc% / 100` | 2 casas, meio-para-cima | [ARQ] |
| Base | `bruto − desconto` | — | [ARQ] |
| Imposto | `base × taxa / 100` | **por excesso** ao cêntimo | [DOC] AGT `taxContribution` (AGT-DOC-06) |
| Total da linha | `base + imposto` | — | [ARQ] |
| Totais | somas das linhas já arredondadas | — | [DOC] E22–E24 (soma das linhas) |

## Novas capacidades (só com regra confirmada)

| Capacidade | Proposta | Dependência |
|---|---|---|
| Desconto global | Rateio proporcional pelas bases, resíduo na última linha (`docs/invoicing.md` §5); `settlementAmount` AGT = desconto linha + quota global [DOC] | [ARQ] — sem dependência legal conhecida; implementável |
| Preço com IVA incluído | `base = round(preço / (1 + taxa))` com reconciliação | [PEND] regra de arredondamento legal |
| Retenções na fonte | `withholding = round(base × taxa_ret)`; `payable = total − retenções` | [PEND] taxas/âmbito (`legal-analysis.md`) |
| IVA cativo | Não altera o imposto liquidado no documento; afecta o valor a receber | [PEND] |
| Moeda estrangeira | `currencyAmount` meio-para-cima [DOC]; câmbio | [PEND] fonte da taxa de câmbio |
| Imposto de Selo em recibos | — | [PEND] |

## Política de arredondamento versionada [ARQ]

`RoundingPolicy v1` = { linha: half_up(2), imposto: up(2), totais: soma }. Qualquer alteração cria `v2` com vigência; snapshots guardam a versão usada.
