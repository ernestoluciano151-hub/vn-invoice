# AGT — Documentos: ciclo de vida e mapeamento

> Fonte: AGT-FE-v1 "Registar Factura", "Consultar Estado", "Consultar Factura" (29/10/2026). Código: `src/modules/agt/submission/state-machine.ts`, `src/modules/agt/mapping/`.

## 1. Estados internos ↔ oficiais

Os estados internos são **propostas de arquitectura**, não códigos AGT.

| Estado interno | Etiqueta na UI | Entra quando | Código oficial que o justifica |
|---|---|---|---|
| `draft` | Rascunho | criado | — |
| `issued_pending_submission` | A aguardar submissão | emitido internamente (número atribuído) | — |
| `submitted` | Submetido | `registarFactura` devolve 200 + `requestID` | HTTP 200 — "confirmando apenas receção" [DOC] |
| `pending_validation` | A aguardar validação | `obterEstado` → `resultCode` 8 ou 7 | 8 em curso · 7 prematuro [DOC] |
| `validated` | Validado pela AGT | `documentStatus` **V** | V [DOC] (`consultarFactura`: V ou P "com penalização") |
| `rejected` | Rejeitado | `documentStatus` **I** — **terminal** | I [DOC]; E46 |
| `correction_required` | Correcção necessária | **só** recusa na recepção (400, sem `requestID`) | `errorList` [DOC] |
| `cancelled` | Anulado | anulação interna | regras legais por confirmar (P-LEG-02) |

`resultCode` 0/1/2 = processamento concluído; o estado de **cada** documento vem de `documentStatusList`. `resultCode` 9 = cancelado ([HIP] regressa a `issued_pending_submission`).

## 2. Rejeições [DOC]

1. Guardar estado, código, descrição **oficial**, data da resposta e `requestID`.
2. Mostrar ao utilizador autorizado `código — descrição` tal como devolvidos (`userFacingMessage`).
3. Indicar o campo quando o `errorList` traz `documentNo`/parâmetro.
4. O documento rejeitado **mantém-se** no histórico e o estado `rejected` é **terminal**: nenhuma transição leva de volta a `submitted` (teste de alcançabilidade em `tests/agt/workflow.test.ts`). O número não é reutilizado (E46).
5. Correcção: **novo documento**, novo número, `documentStatus: "C"`, `rejectedDocumentNo: <nº rejeitado>`. Na interface (F7, 08/12/2026): botão «Corrigir com um documento novo» na «Informação fiscal» do rejeitado; rascunho do mesmo tipo, ligado pela coluna `agt_corrects_document_id`, que a base confere (`plano-homologacao.md`, passo 4).

## 3. Mapeamento interno → `document`

| AGT | Origem interna |
|---|---|
| `documentNo` | `buildDocumentNo(tipo, seriesCode, n)` → "FT TESTE26/1" |
| `documentType` | `toAgtDocumentType`: invoice→FT, invoice_receipt→FR, credit_note→NC, debit_note→ND; recibo e proforma **sem mapeamento** (pendente / não fiscal) |
| `customerTaxID` | NIF do cliente; `999999999` se doméstico sem identificação [DOC]; estrangeiro sem NIF → erro |
| `lines[].operationType` | **escolha explícita**: campo do artigo (sugere TB para produto e SG para serviço, o utilizador muda) copiado para a linha; nas linhas escritas à mão, escolhido no editor. Não é deduzido da descrição (AGT-DOC-09, decisão de 07/12/2026) |
| `companyName` | nome do cliente, como no exemplo oficial [HIP, P-AGT-06] |
| `taxes[]` | da regra do Fiscal Engine da linha: `taxType` e `taxCode` (`officialCode`: NOR para IVA-RATE-01, ISE para IVA-ISENTO), `taxPercentage`, e o imposto congelado na emissão |
| `creditAmount` / `debitAmount` | crédito em FT/FR/ND; débito em NC (E16/E17) |
| `taxes[].taxContribution` | imposto da linha, **arredondado por excesso** (AGT-DOC-06) |
| `settlementAmount` | desconto da linha |
| `currency` | omitido (só AOA nacional) |
| Isenções | exigem `taxExemptionCode` (anexos por publicar → desactivado) |

A conversão do documento guardado está em `src/modules/agt/mapping/from-stored-document.ts` (F4 parte 1, 07/12/2026); o que recusa está em `plano-homologacao.md`. Na emissão em homologação (F4 parte 2), o `documentNo` passa a ser o número do próprio documento e a conversão corre antes de o número ficar gravado (`src/modules/agt/emission/`).

Ainda por implementar: `paymentReceipt` (AR/RC/RG), `withholdingTaxList`, `eacCode`, multi-moeda.
