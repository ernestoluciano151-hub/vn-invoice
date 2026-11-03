# Comportamento fiscal actual (referência de equivalência)

> 29/10/2026 · Fonte: `src/modules/invoicing/domain/calculate.ts`, `money.ts`, `config/tax-rates.ts`, `validate.ts`.
> O novo núcleo (`src/modules/fiscal-engine/`) tem de reproduzir **exactamente** estes resultados (testes em `tests/fiscal-engine/equivalence.test.ts`).
>
> **03/11/2026 (M2):** `calculate.ts` é agora uma fachada do motor. O cálculo descrito aqui ficou congelado em `tests/fiscal-engine/reference/legacy-calculate.ts`, que é a referência da equivalência; os consumidores abaixo não mudaram.

## Funcionalidades que usam o cálculo

| Consumidor | Função usada |
|---|---|
| Editor (`invoice-editor.tsx`) | `calculateDocument(lines.map(toLineInput), CONFIGURED_TAX_RATES)` |
| Resumo financeiro e extenso (`financial-summary.tsx`) | resultado acima |
| Pré-visualização A4 (`document-preview.tsx`) | resultado acima (`lines[i].base`, totais) |
| Validação (`validate.ts`) | `parseDecimalInput`, `CONFIGURED_TAX_RATES` (taxa existe e `confirmed`) |
| Mapeamento AGT (`agt/mapping/register-invoice.ts`) | não calcula; recebe valores (sem consumidor real ainda) |

Não existem documentos emitidos nem dados persistidos: o comportamento a preservar é o do cálculo em memória.

## Regras exactas (por linha)

1. `gross = round_half_up_2(quantity × unitPrice)`
2. `discount = round_half_up_2(gross × discountPercent / 100)` — calculado sobre o **bruto já arredondado**
3. `base = gross − discount`
4. `tax = round_up_2(base × ratePercent / 100)` — `ROUND_UP` do decimal.js (afasta de zero; para negativos, -0,033 → -0,04)
5. `total = base + tax`
6. **Taxa inexistente** (id não encontrado): `tax = 0`, **sem erro** no cálculo (o erro aparece só em `validate.ts`).

## Regras exactas (documento)

- `subtotal = Σ gross`, `discountTotal = Σ discount`, `netTotal = Σ base`, `taxTotal = Σ tax`, `total = netTotal + taxTotal`.
- Quadro de impostos (`taxes`): agrupado por `taxRateId` pela **ordem da primeira ocorrência**; **exclui** taxas inexistentes e taxas `kind: "none"`; inclui `exempt` (imposto 0).
- Todos os valores devolvidos como string com 2 casas (`toFixed(2)`).
- Precisão do `decimal.js`: 40 dígitos, meio-para-cima por omissão.

## Validação fiscal actual

- Taxa tem de existir em `CONFIGURED_TAX_RATES` e ter `confirmed: true`.
- Única taxa configurada: `none` — "Sem imposto (regime fiscal por configurar)", 0%.
