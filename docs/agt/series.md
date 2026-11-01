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
3. O próximo número é atribuído em transacção (`SELECT … FOR UPDATE` na série) com `UNIQUE (tenant_id, agt_document_no)`.
4. Ao aproximar-se do `lastDocumentNo`, alertar para pedir extensão (regras FE-RNG-082/083 por publicar).
5. Sincronizar periodicamente com `listarSeries` (estado A/U/F) — reconciliação, não fonte de numeração.
6. Pedido de série exige permissão de administrador da empresa e fica em auditoria.

## Pendente
- Campos exactos da `jwsSignature` (I-07, I-08) → bloqueado em produção.
- URL de homologação de `solicitarSerie` (I-01).
