# AGT — Séries

> Fonte: AGT-FE-v1 "Solicitar Criação de Série" e "Listar Séries" (29/10/2026). Código: `src/modules/agt/series/series-policy.ts`, `buildRequestSeriesRequest`.

## Confirmado [DOC]
- A série electrónica é pedida com `solicitarSerie` e o **código é atribuído pela AGT** (`seriesFEResult.seriesCode`) com `authorizedQuantity`, `firstDocumentNo`, `lastDocumentNo`.
- `seriesYear`: até 15 de Dezembro só o ano do sistema; depois, também o seguinte.
- `establishmentNumber` previamente registado no Portal do Contribuinte (`"SEDE"` em sandbox/localização única).
- `seriesContingencyIndicator`: `N` normal, `C` contingência.
- Estados em `listarSeries`: A aberta, U em utilização, F fechada.
- Erros: E31 série já em uso, E32 mal construída, E33 ano, E34 inexistente, E35 não electrónica, E36 outro software, E37 outro tipo, E38 outro ano, E48 estabelecimento desconhecido, E49 estabelecimento diferente.

## Regras do VN INVOICE [ARQ]
1. **Nunca** criar ou marcar uma série como aprovada sem `seriesFEResult` real; guardar a resposta bruta.
2. Uma série pertence a um tenant **e** a um NIF; `assertNumberUsable` verifica titularidade, tipo, ano e intervalo.
3. O próximo número é atribuído em transacção, depois de um bloqueio consultivo por empresa e série (`pg_advisory_xact_lock(hashtext('<empresa>:agt-series:<série>'))`, o mesmo método da numeração local em `src/modules/documents/repository.ts`), e não `SELECT … FOR UPDATE` como esta página dizia antes de 04/12/2026. A base confirma com `UNIQUE (tenant_id, agt_series_id, agt_number)` e `UNIQUE (tenant_id, agt_document_no)`.
4. Ao aproximar-se do `lastDocumentNo`, alertar para pedir extensão (regras FE-RNG-082/083 por publicar).
5. Sincronizar periodicamente com `listarSeries` (estado A/U/F) — reconciliação, não fonte de numeração.
6. Pedido de série exige permissão de administrador da empresa e fica em auditoria.

## Preparado e desligado (04/12/2026, Fase 9, D-31)

Autorizado pelo responsável a 04/12/2026: o site não está aberto ao público e a produção tem 0 documentos emitidos. **Nada disto fala com a AGT nem emite facturas**: a emissão fiscal continua bloqueada (`FISCAL_ISSUE_BLOCKED`) e `AGT_ENVIRONMENT` fica `disabled` por omissão.

| Peça | Onde | O que faz |
|---|---|---|
| `agt_series_request` | migração `20261204110000_agt_series` | Pedido e resposta de `solicitarSerie`/`listarSeries` tal como foram. Só de acrescentar (trigger). Só aceita `homologation` e `production`: `mock` e `disabled` nunca ficam registados |
| `agt_series` | idem | Série devolvida pela AGT. O trigger `agt_series_guard` recusa a série se não coincidir com o pedido (NIF, ano, tipo, estabelecimento, contingência) e com o `seriesFEResult` guardado, ou se o pedido não foi aceite. Depois de gravada só muda o estado A/U/F; não se apaga. Alargar o intervalo (`estenderSerie`) fica recusado (P-AGT-18) |
| Colunas `agt_series_id`, `agt_number`, `agt_document_no`, `agt_state` em `document` | migração `20261204120000_document_agt_link` | Ligação do documento à série. Nulas na pró-forma e nos rascunhos. O trigger `document_guard` confere a ligação quando nasce (tipo pela tabela de `document-types.ts`, ano, intervalo, `documentNo` sem zeros à esquerda, série não fechada, estado inicial `issued_pending_submission`), impede mudar série, número e `documentNo` depois de numerado e só deixa mudar o estado pelas transições de `state-machine.ts` |
| `nextAgtNumber` | `src/modules/agt/series/allocator.ts` | Puro: número seguinte dentro do intervalo, com `assertNumberUsable` (titularidade, E37, E38). Recusa série esgotada, fechada (F, decisão [ARQ] conservadora), de outro ambiente, e tipos que não se comunicam (pró-forma; recibo enquanto o código não estiver decidido, AGT-DOC-05) |
| `allocateAgtNumber` | `src/modules/agt/series/series-repository.ts` | Bloqueio por empresa e série, leitura do maior `agt_number` gravado e `nextAgtNumber`. O documento grava-se na mesma transacção com `agtDocumentColumns` |
| `requestSeries`, `listSeries`, `extendSeries` | `src/modules/agt/series/series-service.ts` | Sem transporte HTTP. `disabled`: «A integração com a AGT está desligada». `mock`: recusa (uma série só existe com a resposta real). Homologação e produção: recusa com a pendência: `solicitarSerie` P-AGT-03 e P-AGT-09 (mais P-AGT-05 em homologação); `listarSeries` P-AGT-09 e P-AGT-12; `estenderSerie` P-AGT-18 |

Testes: `tests/agt/series.test.ts` (unidade, com espião da rede) e `tests/integration/agt-series.int.ts` (base de testes: 10 emissões em simultâneo, esgotamento, E37/E38, isolamento entre empresas, triggers, pró-forma igual, nada sai para a rede).

## Pendente
- Campos exactos da `jwsSignature` de `solicitarSerie` (I-07, P-AGT-03) → recusado em todos os ambientes.
- URL de homologação de `solicitarSerie` (I-01, P-AGT-05).
- Guarda e uso da chave do contribuinte num SaaS (P-AGT-09, J-09): sem ela nada é assinado.
- Envelope de `listarSeries` sem `submissionUUID` documentado (I-22, P-AGT-12).
- `estenderSerie` sem especificação (P-AGT-18).
- Ligar `allocateAgtNumber` à emissão só quando a emissão fiscal for desbloqueada (Fase 9, depois da certificação).
