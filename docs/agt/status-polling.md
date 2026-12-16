# AGT — Consulta de estado (polling)

> Fonte: AGT-FE-v1 "Modelo de Processamento Assíncrono" e "Consultar Estado" (29/10/2026). Código: `src/modules/agt/polling/backoff.ts`.

## Confirmado [DOC]
- `registarFactura` devolve `requestID`; validação diferida; consulta por `obterEstado`. Callback **não disponível**.
- `resultCode`: 0/1/2 concluído · 7 prematuro/repetitivo ("aguardar período mínimo") · 8 em curso · 9 cancelado.
- Erros: 422 E96 em processamento, 422 E97 prematura, 429 E98 demasiadas solicitações.
- **Não publicado**: período mínimo entre consultas e limites (P-AGT-08).

## Política [ARQ] (configurável)

| Parâmetro | Valor |
|---|---|
| 1.ª consulta | 60 s após o registo |
| Multiplicador | ×2 por tentativa |
| Máximo entre consultas | 30 min |
| Penalização (7 / E97 / E98 / 429) | ×2 adicional |
| Jitter | ±20% |
| Tentativas máximas | 24 (≈ 10 h) → `give_up` + alerta + reconciliação |

## Garantias
- **Sem bloqueio do utilizador**: corre num worker; a UI mostra o estado actual.
- **Sem duplicados**: uma submissão tem um `submissionUUID` único; reenvio por falha de rede usa o mesmo UUID e payload (a AGT devolve o `requestID` original em duplicados [DOC]). Lock por linha (`FOR UPDATE SKIP LOCKED`) para que dois workers não consultem o mesmo pedido.
- **Erros de configuração no envio (15/12/2026)**: 401, 403, 404, E08, E39, E40 e E94 param o pedido em vez de o abandonar ou recusar; tenta de 30 em 30 minutos, sem contar para o limite de 24 tentativas, e aparece na Revisão AGT. Um pedido abandonado sem `requestID` só volta a sair num pedido novo, pela mão do administrador, depois de uma consulta com E93 (`submission/release.ts`).
- **Recuperação**: o agendamento (`nextPollAt`, `attempts`) está na BD; um reinício do worker retoma onde parou.
- **Registo**: cada consulta gera `AgtEvent` com `resultCode` e erros oficiais.
- **Reconciliação**: diariamente, `listarFacturas` (EMITIDAS) e `consultarFactura` para documentos sem estado final. **Feito a 10/12/2026 (F8 parte 1):** `consultarFactura` no máximo uma vez por dia por documento, nos pedidos abandonados e nos documentos que o resultado final deixou por resolver; só V ou P mudam o estado; o E93 vai a revisão (`submission/consult.ts`, `document-check.ts`). **Feito a 14/12/2026 (F8 parte 2):** `listarFacturas` uma vez por dia por empresa do ensaio, para cada dia já assente (há 2 dias, recuperando até 7 para trás desde a primeira série), página a página (10 por página, até 20 páginas); pára a volta se a AGT pedir para abrandar e a empresa num erro de configuração. Compara a lista com os nossos documentos desse dia e grava o dia em `agt_document_list_check`; as diferenças (número só na AGT, data diferente, validado que a AGT não lista, rejeitado que a AGT lista) vão a revisão e nenhum estado muda (`submission/document-list.ts`, `document-list-check.ts`). A assinatura da página (I-28) e o caminho com `/ws/` (I-02) continuam por confirmar no ensaio (P-AGT-03, P-AGT-05).
