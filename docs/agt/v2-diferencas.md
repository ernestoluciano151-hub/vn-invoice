# Documentação AGT de Facturação Electrónica: o que muda da v1 para a v2

> Criado a 05/11/2026 (fecha a leitura pedida em P-AGT-13). **Não é homologação nem certificação.** Compara o texto das duas versões publicadas no Portal do Parceiro, página a página, para saber o que o módulo `src/modules/agt/` tem de seguir.

## 1. Fontes e método

| | v1 | v2 |
|---|---|---|
| Endereço | `portaldoparceiro.minfin.gov.ao/doc-agt/faturacao-electronica/1/` | `portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/` |
| Páginas | 13 | 15 (mais «Serviços Especificados» e «Anexos») |
| Data dos ficheiros (`Last-Modified`) | 03/09/2026 | 03/09/2026 |
| Versão ou data declarada | Nenhuma | Nenhuma |

Descarregaram-se as 28 páginas a 05/11/2026. Extraiu-se o texto de cada uma e compararam-se as páginas equivalentes linha a linha. Os nomes das páginas de serviço mudam na v2 (por exemplo, `servicos/registar.html` passa a `servicos/servicos_solicitar_registo.html`), mas os serviços e os endpoints são os mesmos.

**Iguais nas duas versões:** Introdução, Autenticação, Estrutura das Assinaturas, Consultar Estado (`obterEstado`), Modelo Assíncrono, Gestão de Certificados e Chaves e QR Code. Tudo o que `technical-analysis.md` diz destas páginas vale para a v2.

**Decisão [ARQ]:** a partir de 05/11/2026, a referência do código é a **v2**. A v1 serve para o histórico, e o DS.120 (`ds120-especificacao-tecnica.md`) é uma versão anterior. A confirmação escrita fica pedida à AGT (P-AGT-16).

## 2. Diferenças, serviço a serviço

### Registar Factura (`registarFactura`)

- **`documentNo`:** «O número sequencial do documento não deverá conter dígitos “0” à esquerda». O código já cumpre: `buildDocumentNo` usa o número sem enchimento, como em `FT SERIE/7`.
- **RC sai das listas de recibos:** `lines`, `paymentReceipt`, `taxPayable`, `netTotal` e `withholdingTaxAmount` passam a referir só AR e RG. Na lista de tipos aparece a nota «(*) Tratamento similar a uma factura/recibo, só sendo utilizado por contribuintes enquadrados no Regime de Caixa do IVA», sem asterisco em nenhum código desta página; na página «Listar Facturas» o asterisco está no «RC - Recibo de Caixa», e o RG chama-se «Recibo Geral».
  - Aplicado: `usesPaymentReceipt` deixa de incluir o RC.
  - Por decidir: o código AGT do recibo de cada pagamento (AGT-DOC-05). A v2 aponta para RG; a decisão é do contabilista.
- **Arredondamento das linhas (novo):** `debitAmount` «deverá ser arredondado por excesso para o cêntimo seguinte» (23,144 → 23,15); `creditAmount` «deverá ser truncado» (23,144 → 23,14). Os exemplos copiam o cabeçalho «Valor do taxContribution» (I-29). **Não aplicado** (P-AGT-17): o Fiscal Engine arredonda o bruto e o desconto da linha meio-para-cima, e uma mudança no cálculo exige autorização, uma política de arredondamento nova e o teste de equivalência.
- **Totais:** `taxPayable` e `grossTotal` não podem ter mais de 2 casas decimais. O código já recusa mais de 2 casas (`documentTotalsForAgt`).
- **Retenções:** novo `withholdingTaxType` «CFQA - Contribuição para a formação de quadros angolanos». As retenções não são enviadas hoje (P-LEG-08); fica registado.
- **Validações:** «A lista de validações acima descrita não é exaustiva, podendo ser adicionadas outras validações tecnicamente pertinentes à posteriori», e os erros vêm em `errorList`.
- **Sem mudança:** `unitPriceBase` sem descontos e `unitPrice` com descontos; `schemaVersion` «2.0»; `signatureVersion`; `operationType`; estados N e C; 18 tipos de documento. O exemplo continua a enviar `debitAmount: 0` com `creditAmount` (I-25), e a `jwsSignature` continua sem constar da tabela (I-20).

### Listar Séries (`listarSeries`)

- **I-08 resolvida:** a `jwsSignature` assina só `taxRegistrationNumber` (a v1 referia também `documentNo`). Aplicado: a assinatura deste serviço passa a confirmada.
- O exemplo passa a `schemaVersion` «2.0». Desaparece um bloco `documentListResult` copiado de outro serviço.

### Solicitar Série (`solicitarSerie`)

- Só mudanças de texto (retiradas as remissões para as secções 5.1.2.1 e 5.5.5, nota do RC). **I-07 mantém-se:** o bloco «Payload assinatura» tem 5 campos e a tabela omite `seriesContingencyIndicator`.

### Listar Facturas (`listarFacturas`)

- **Resposta muito mais rica:** cada `documentResultList` (no máximo 10 por página) passa a ter `documentInfo` (o documento completo, com emissor, tipo, estado, recibo, totais, retenções), `referenceList` (notas de crédito e débito que o corrigem), `paymentList` (recibos que o incluem) e `customerAcceptance` (V confirmada, N por confirmar, R rejeitada).
- **I-28 (nova):** os campos assinados passam a «taxRegistrationNumber; queryStartDate; queryEndDate. requestedPage.», mas o parâmetro de entrada chama-se `page`. Aplicado: a assinatura deste serviço passa a **por confirmar** e fica bloqueada em produção.

### Consultar Factura (`consultarFactura`)

- A resposta ganha `customerAcceptance`, obrigatório quando `validationStatus` é V ou P, `referenceList` e `paymentList`.

### Validar Documento (`validarDocumento`)

- **Campos de dedução substituídos:** saem `deductibleVATPercentage` e `nonDeductibleAmount`, entram `deductAllVAT` (AD todas dedutíveis com pro-rata, ND nenhuma, LD conforme a lista; obrigatório na confirmação) e `deductibleVATLines[]` (`lineNo`, `deductLineVAT` S/N, `applyProRata` S/N).
- **I-24 agravada:** o exemplo e o bloco «Payload assinatura» continuam com os campos antigos. A tabela diz que se assinam o NIF do adquirente e `documentNo`.
- Continua fora da primeira fase (o VN INVOICE emite; não recebe facturas de fornecedores).

### Serviços Especificados (página nova)

Lista 12 serviços REST, todos síncronos. Os sete conhecidos e **cinco sem página nem especificação**:

| Serviço | Descrição na v2 |
|---|---|
| `anularFactura` | «Anular uma factura ou documento relevante remetido via serviço previamente aceite pela AGT» |
| `estenderSerie` | Estender a gama de números autorizados de uma série |
| `comunicarInventario` | Comunicar o inventário anual de existências |
| `submeterInventario` | Submeter o inventário anual de existências previamente comunicado |
| `comunicarServicosEstrangeiro` | Comunicar facturas de serviços adquiridos no estrangeiro |

Nenhum é implementado sem especificação (P-AGT-18). O `anularFactura` liga-se ao campo `documentCancelReason` do DS.120 e ao art. 8.º do DP 71/25: é o que mais importa para a certificação.

Requisitos técnicos da mesma página: REST e JSON; caracteres e formatos numéricos portugueses; registo de todos os eventos, erros e alterações; campos não obrigatórios podem faltar ou vir a `null`.

### Anexos (página nova)

Tem oito tabelas:
- CAE;
- taxas do IEC;
- verbas e taxas do Imposto do Selo;
- isenções de IVA (38 códigos, de M00 a M93);
- isenções de IS (S01 a S03);
- isenções de IEC (16 códigos);
- sectores de actividade económica do cadastro.

É a fonte oficial do P-AGT-07. Conferido a 06/11/2026:

- **Isenções de IVA:** já estão no código desde 01/11/2026 (`src/modules/fiscal-engine/catalog/agt-exemption-reasons.ts`, gerado desta mesma página no endereço `quiosqueagt.minfin.gov.ao`). Comparadas tabela a tabela com a página do Portal do Parceiro: os 38 códigos, as menções e as descrições são iguais. Nada a mudar. O utilizador escolhe o motivo; o sistema não decide o enquadramento.
- **CAE:** só serve o `eacCode` do `registarFactura`, que é **opcional** («Não» na coluna de obrigatoriedade). A aplicação não o envia nem o pede. Não é preciso para a ligação.
- **IS e IEC (taxas, verbas e isenções) e sectores:** a aplicação só trata o IVA. Estas tabelas ficam como fonte registada e **não entram no catálogo** enquanto o Imposto do Selo e o IEC não forem decididos com o contabilista (P-LEG-07). Nenhuma taxa nem isenção é activada.

## 3. O que mudou no código (05/11/2026)

A integração continua desligada (`AGT_ENVIRONMENT=disabled`). Nada de cálculo fiscal mudou.

| Ficheiro | Mudança |
|---|---|
| `src/modules/agt/mapping/document-types.ts` | `usesPaymentReceipt`: só AR e RG. Nota sobre RC e RG da v2 |
| `src/modules/agt/signing/payloads.ts` | `listarSeries` confirmado (I-08); `listarFacturas` por confirmar (I-28); nota da v2 no `validarDocumento` |
| `tests/agt/workflow.test.ts` | Dois testes novos (recibos e assinaturas por confirmar) |

## 4. Perguntas novas para a AGT

1. I-28: o campo assinado é `requestedPage` ou `page`?
2. I-29 e P-AGT-17: o arredondamento por excesso de `debitAmount` e o truncamento de `creditAmount` aplicam-se ao montante da linha? E o cálculo do bruto e do desconto (quantidade × preço) segue que regra?
3. P-AGT-18: quando sai a especificação do `anularFactura`, e se a certificação a exige.
4. RC e RG: confirmar que o recibo de pagamento de um contribuinte fora do Regime de Caixa do IVA é o RG.
