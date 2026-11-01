# AGT — Erros

> Fonte: AGT-FE-v1, tabelas de erros de cada serviço (29/10/2026). Código: `src/modules/agt/errors/`.

## Estruturas [DOC]
- `errorList[]` com `idError`, `descriptionError`, `documentNo` (registo, séries, consulta de factura).
- `errorEntry` / `errorList[]` com `errorCode`, `errorDescription` (estado, validar documento).
- HTTP: 200 sucesso · 400 erros de estrutura/dados (`errorList`; E93 documento desconhecido em Consultar Factura; E96 erro de estrutura) · 422 erros de chamada (E94, E95, E96 "em processamento" só em `obterEstado`, E97) · 429 E98.
- E96 é classificado como **estrutura, não repetível**; só passa a transitório quando chega com HTTP 422 (`normalizeErrorItem`).

## Normalização [ARQ]
`extractErrors` aceita os dois formatos e devolve `{ code, description, documentNo, category, retryable, raw }`. **A descrição é sempre a devolvida pela AGT**; o catálogo (`catalog.ts`) só classifica (estrutura, assinatura, contribuinte, documento, série, duplicado, limite, processamento). `raw` é guardado na auditoria.

## Apresentação
- Utilizador autorizado: `E46 — <descrição oficial>` e o documento afectado. Nada de mensagens genéricas que escondam a informação.
- Nunca mostrar: stack traces, cabeçalhos, payloads assinados, caminhos de chaves, credenciais.

## Conflitos na documentação (I-16)
E06, E96, E31/E39 têm significados diferentes consoante o serviço. A classificação usa a categoria mais segura (`retryable` só para E97, E98 e E96 com HTTP 422).

## Códigos
Lista completa em `src/modules/agt/errors/catalog.ts` (E01–E49, E93–E99), com regra FE-RNG de origem em `technical-analysis.md` §6.
