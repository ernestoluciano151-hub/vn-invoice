# AGT — Análise técnica da API de Facturação Electrónica

> Estado: **análise** · Data: 29/10/2026 · Autor: sessão de desenvolvimento VN INVOICE
> Esta análise **não** constitui certificação nem homologação. Nada aqui foi testado contra os servidores da AGT.
> Revista em 29/10/2026 por verificação adversarial contra o texto oficial (correcções: I-20 a I-27, §6, §7).

## 0. Legenda de classificação

| Etiqueta | Significado |
|---|---|
| **[DOC]** | Requisito técnico confirmado pela documentação oficial da API (citado). |
| **[AMB]** | A documentação é ambígua ou contraditória — **não implementar como facto**; precisa de esclarecimento. |
| **[ARQ]** | Decisão interna de arquitectura do VN INVOICE (não é obrigação). |
| **[HIP]** | Hipótese técnica por confirmar. |
| **[FALTA]** | Informação referida pela documentação mas não publicada / não acessível. |

## 1. Fonte e versão

> **Actualização (05/11/2026): a v2 foi lida na íntegra e passa a ser a referência do código.** As diferenças para a v1 estão em `v2-diferencas.md`; o que este documento diz das páginas que não mudaram continua válido.

> **Nota (05/11/2026):** a mesma documentação v1 está publicada em `https://portaldoparceiro.minfin.gov.ao/doc-agt/faturacao-electronica/1/`. Lida aí a página «Gestão de Certificados e Chaves» (RSA mínimo 2048, PEM, portais de testes e produção). Registo do software: `registo-portal-parceiro.md`.

> **Nota (05/11/2026):** a AGT tem também o DS.120 v1.1 (06/11/2025), especificação em PDF com REST e SOAP e os anexos que aqui faltam. Contradiz esta análise em vários pontos, incluindo o sentido de `unitPrice` e `unitPriceBase`. A v2 web, publicada em `portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/`, concorda com esta análise nesses pontos, o que indica que o DS.120 é anterior. Ver `ds120-especificacao-tecnica.md` e P-AGT-16. Os anexos estão na página «Anexos» da v2 (P-AGT-07). Esta análise continua a ser a referência do código.

> **Correcção (29/10/2026):** existe uma documentação **v2** em `https://quiosqueagt.minfin.gov.ao/doc-agt/doc-agt/2/` (com anexos, incluindo a tabela oficial de isenções 6.4). A afirmação abaixo de que a "versão 2" não tinha conteúdo resultou de um caminho errado (`/doc-agt/2/`). Esta análise cobre **apenas a v1**; a v2 está por analisar (P-AGT-13).

| Item | Valor |
|---|---|
| URL | https://quiosqueagt.minfin.gov.ao/doc-agt/faturacao-electronica/1/index.html |
| Identificação | "Facturação Electrónica 1" no selector de versão. **A página não indica número de versão nem data de publicação.** |
| Caminho dos serviços | `/sigt/fe/v1/…` |
| `schemaVersion` nos exemplos | `"2.0"` |
| Data de consulta | 29/10/2026 (13 páginas lidas na íntegra) |
| "Facturação Electrónica 2" | O link (`/doc-agt/2/index.html`) devolve a aplicação genérica do Portal do Contribuinte, **sem conteúdo técnico**. Não foi tratado como especificação. Não se combinam versões. |
| Schemas JSON / ficheiros técnicos | **[FALTA]** Nenhum schema JSON, OpenAPI ou XSD está ligado nas páginas. O único ficheiro descarregável é o logótipo AGT (página "Especificações do QR Code"). |
| Anexos referidos | **[FALTA]** Anexo 6.1 (códigos de actividade/`eacCode`), 6.2 (códigos pautais IEC), 6.3 (verbas IS), 6.4–6.6 (motivos de isenção IVA/IS/IEC); secções 4.1.5, 5.1.2.1, 5.1.2.2, 5.5.5; regras FE-RNG-082/083. A documentação web parece ser extraída de uma especificação maior que não está publicada. |

Páginas lidas: Introdução · Autenticação & Autorização · Estrutura das Assinaturas Digitais · Solicitar Criação de Série · Listar Séries · Registar Factura · Consultar Estado da Factura · Consultar Factura · Listar Facturas · Validar Documento · Modelo de Processamento Assíncrono · Gestão de Certificados e Chaves · Especificações do QR Code.

## 2. Visão geral

- **[DOC]** Comunicação de documentos fiscais por *softwares de facturação certificados*, com assinatura JWS e controlo de séries (Introdução).
- **[DOC]** Modelo **assíncrono**: o envio devolve `requestID` "confirmando apenas receção"; a validação é feita em fila; o contribuinte consulta por *polling*. *Callback* "disponível nas próximas versões" — **não existe hoje** (Introdução; Modelo de Processamento Assíncrono).
- **[DOC] + [AMB]** No envio, "a API valida apenas a estrutura JSON"; validações fiscais, regras tributárias, série e integridade são feitas depois (Modelo). Mas "Gestão de Certificados e Chaves" descreve validação do JWS na recepção, com erro de assinatura antes do processamento — ver I-21.

## 3. Incoerências encontradas na documentação oficial

Estes pontos **bloqueiam** a implementação definitiva da parte afectada até esclarecimento (ver `docs/compliance/REGISTO_DE_CONFORMIDADE.md`, pendências P-AGT-*).

| # | Onde | Incoerência |
|---|---|---|
| I-01 | Solicitar Série | URL de homologação indicado é `https://sifphml.minfin.gov.ao/sigt/fe/ws/v1/registarFactura` (caminho de outro serviço e com `/ws/`); produção é `…/sigt/fe/v1/solicitarSerie`. |
| I-02 | Listar Facturas | Homologação `…/sigt/fe/ws/v1/listarFacturas` (com `/ws/`), produção `…/sigt/fe/v1/listarFacturas` (sem). Os restantes serviços não têm `/ws/`. |
| I-03 | Estrutura JWS | Texto: cabeçalho `{"alg":"RS256","typ":"JWT"}`. Exemplos de `jwsSoftwareSignature`/`jwsDocumentSignature` descodificam para `{"typ":"JOSE","alg":"RS256"}`. |
| I-04 | Estrutura JWS | Canonicalização é apenas "recomendada" (sem espaços, sem quebras, aspas duplas). **Não define ordem das chaves**, nem formato de números decimais, nem escapes Unicode. Mas a secção "Como a API valida" diz que o servidor "reconstrói o JSON canónico". |
| I-06 | Solicitar Série / Registar | `jwsSoftwareSignature` e `jwsDocumentSignature` com atributos `"minlength": 256, "maxlength": 256` — incompatível com um JWS compacto RS256 (bem mais longo). Noutro sítio diz "tamanho variável". |
| I-07 | Solicitar Série | Tabela: campos assinados em `jwsSignature` = NIF, `establishmentNumber`, `seriesYear`, `documentType`. Bloco "Payload assinatura": inclui também `seriesContingencyIndicator`. |
| I-08 | Listar Séries | Tabela diz que `jwsSignature` assina `taxRegistrationNumber` + `documentNo` (campo que não existe neste serviço). Bloco "Payload assinatura" só tem `taxRegistrationNumber`. A tabela descreve `documentListResult` (de outro serviço). **Resolvida na v2** (só `taxRegistrationNumber`). |
| I-09 | Vários | Tipos inconsistentes: `seriesYear` "integer" mas exemplos em string; `establishmentNumber` "string" mas exemplo `10` numérico; `seriesStatus` com `minlength 2` mas valores de 1 carácter (`A`,`U`,`F`); `resultCode` integer vs `"1"`/`"2"` em string nos exemplos.; `authorizedQuantity` "integer" mas string no exemplo. |
| I-10 | Listar Séries | Exemplo de resposta tem `seriresInfo` (gralha) vs `seriesInfo` na tabela. |
| I-11 | Consultar Factura | Exemplo do pedido usa `invoiceNo`; tabela e payload de assinatura usam `documentNo`. |
| I-12 | Listar Facturas | Exemplo usa `submissionGUID` (outros serviços: `submissionUUID`); `submissionUUID` não está na tabela deste serviço. `queryEndDate` descrito como "Data inicial". |
| I-13 | Registar Factura | Exemplo de resposta com chavetas duplicadas `{ { … } }` (JSON inválido). |
| I-14 | Registar Factura | Exemplo não inclui `operationType` (obrigatório "Sim" na tabela) nem `signatureVersion` (obrigatório em `softwareInfoDetail`), que também não aparece no payload da `jwsSoftwareSignature`. |
| I-15 | Registar Factura | `currency.currencyCode = "AOA"` "será assumido que se trata de uma factura de exportação" — semântica a confirmar. |
| I-16 | Erros | Mesmos códigos com significados diferentes: E06 (contribuinte não aderiu / data do pedido fora do período), E96 (erro de estrutura / ainda em processamento), E31 e E39 (em "Listar Facturas" descritos de forma diferente dos restantes serviços). |
| I-17 | Erros | Erros referem parâmetros que não existem no payload: `creationDate`, `softwareValidationNo`, `netPayable`, `grossPayable`, `taxIDNumber`, `taxIDCountry`.. E12 fala da numeração das linhas de artigo mas nomeia `lineNo` — campo que existe só nos itens de `paymentReceipt`; as linhas de artigo usam `lineNumber`. E23/E24 nomeiam `netPayable`/`grossPayable`, não `netTotal`/`grossTotal`. |
| I-18 | Autenticação | Exemplo HTTP usa `Host: https://sifphml.minfin.gov.ao` (inválido em HTTP) — irrelevante na prática, mas sinal de que os exemplos não são normativos. |
| I-19 | Exemplos | `submissionUUID` de exemplo não é um UUID válido (contém `g`, `h`, `i`, `j`, `k`). O texto exige UUID RFC 4122. |
| I-20 | Registar Factura | `jwsSignature` **não consta** da tabela de entrada nem do exemplo (todos os outros serviços a listam), mas o erro E40 (FE-RNG-031) refere-a e "Gestão" diz "jwsSignature (se aplicável)". A própria presença do campo neste serviço está por confirmar. |
| I-21 | Modelo vs Gestão | "Modelo": no envio "a API valida apenas a estrutura JSON". "Gestão — Como a API valida a assinatura": valida o JWS na recepção e "retorna erro de assinatura" antes do processamento. Não se sabe se E08/E39/E40 chegam como 400 síncrono ou via `obterEstado`. |
| I-22 | Vários | `submissionUUID` só está na tabela **e** no exemplo de `registarFactura` e `solicitarSerie`; em `obterEstado` e `consultarFactura` só no exemplo; `listarFacturas` usa `submissionGUID` só no exemplo; `listarSeries` e `validarDocumento` não o têm em lado nenhum. |
| I-23 | Consultar Factura | Linha 200 diz tipo `statusResult` mas descreve `statusFEResult`; o exemplo de resposta tem `documentNo`, `documentStatus`, `document`, `documentStatusList`, `errorList[{idError,…}]`, diferente da tabela (`documentNo`, `validationStatus`, `documents[]`). |
| I-24 | Validar Documento | Exemplo e bloco "Payload assinatura" preenchem `deductibleVATPercentage` **e** `nonDeductibleAmount`, o que a tabela ("Só um dos campos…") e E47 proíbem; tabela lista 2 campos assinados, o bloco 5; linha 200 diz `statusFEResult` mas o tipo é `confirmRejectResult`. |
| I-25 | Registar Factura | Exemplo envia `debitAmount: 0` **e** `creditAmount: 500`, mas o texto só permite um preenchido. `paymentReceipt`: o array chama-se `sourceDocuments` numa tabela e `sourceDocumentList` na seguinte. |
| I-26 | Solicitar Série | Exemplo de resposta de sucesso traz `resultCode` e `errorList` no topo, fora de `seriesFEResult`. Janela do ano: "até 15 de Dezembro" (inclusivo) vs E33 "anteriores a 15 de Dezembro" (exclusivo) — o dia 15 é ambíguo. |
| I-27 | Consultar Estado | Exemplo de resposta tem `requestErrorList` (não está na tabela de `statusResult`) e é JSON inválido (falta vírgula). |
| I-28 | Listar Facturas (v2) | Os campos assinados passam a incluir `requestedPage`, mas o parâmetro de entrada chama-se `page`. |
| I-29 | Registar Factura (v2) | `debitAmount` arredondado por excesso e `creditAmount` truncado, com exemplos sob o cabeçalho «Valor do taxContribution». A lista de tipos tem uma nota (*) sobre o Regime de Caixa sem asterisco em nenhum código (na página «Listar Facturas» está no RC, «Recibo de Caixa»). |
| I-30 | Registar Factura (v2, lida a 10/12/2026) | A tabela de cenários tem o imposto «CET» (NOR 5%, cenários 17 e 18), que não consta dos valores do `taxType` (IVA, IS, IEC, CEOC, NS) nem é explicado. |
| I-31 | Registar Factura (v2, lida a 10/12/2026) | `currencyAmount`: arredondamento «matemático» (100,125 → 100,13); secção «divisas»: ISO 80000-1, meio para o par (100,125 → 100,12). |
| I-32 | QR Code (v2, relida a 14/12/2026) | Pede a versão 4 (33×33) com correcção M, que leva no máximo 62 bytes; o endereço de consulta que manda codificar tem mais de 100 (117 com o exemplo oficial «FT FT6325S2C/10006»), o que exige a versão 6 ou 7. Também não diz que endereço usar em homologação nem se o QR só vai em documentos validados. |

**Nota sobre `iat` [HIP]** (antes I-05): o texto pede um objecto "contendo apenas os campos exigidos"; os exemplos usam bibliotecas JWT genéricas, algumas das quais acrescentam claims como `iat` por omissão. A doc. não diz se claims extra são toleradas — a implementação assina só os campos listados.

**Decisão [ARQ]:** seguir sempre o **texto das tabelas** quando conflita com exemplos, excepto onde o próprio texto se contradiz (I-04, I-06, I-07, I-08, I-20, I-24) — aí a funcionalidade fica configurável e **bloqueada em produção** até esclarecimento escrito da AGT.

## 4. Autenticação e autorização

| Item | Conteúdo | Classif. |
|---|---|---|
| Mecanismo | HTTP Basic Authentication em **todas** as chamadas a serviços protegidos: `Authorization: Basic base64(username:password)` | [DOC] |
| Credenciais | Emitidas pela entidade gestora da Facturação Electrónica **para o produtor de software**. Pedido por email para `produtores.dfe.dcrr.agt@minfin.gov.ao` com nome e NIF da empresa. | [DOC] |
| Cabeçalhos | `Content-Type: application/json`, `Accept: application/json` | [DOC] (exemplos) |
| Âmbito | Credenciais do **produtor** (VN INVOICE), não de cada contribuinte. A autenticação forte por contribuinte é a `jwsSignature`. | [DOC] + [HIP] quanto a usar o mesmo par para todos os tenants |
| Armazenamento | `AGT_USERNAME`/`AGT_PASSWORD` como segredos de servidor, um par por ambiente. | [ARQ] |

## 5. Assinaturas digitais (JWS)

| Item | Conteúdo | Classif. |
|---|---|---|
| Algoritmo | **RS256** (RSA + SHA-256). | [DOC] (PKCS#1 v1.5 vem da definição de RS256 no RFC 7518, não do texto AGT) |
| Tamanho da chave | RSA **≥ 2048 bits**; recomenda-se 4096. Formato **recomendado**: PEM. | [DOC] |
| Serialização | JWS Compact: `base64url(header).base64url(payload).base64url(signature)`; **Base64URL sem padding**. | [DOC] |
| Payload | O **objecto JSON completo** indicado para cada assinatura — nunca concatenação de campos. | [DOC] |
| Canonicalização | "Recomendada": sem quebras de linha, sem espaços/indentação, aspas duplas, números sem formatação. Ordem das chaves não definida. | [DOC] + [AMB] I-04 |
| `typ` | `JWT` (texto) vs `JOSE` (exemplos). | [AMB] I-03 — configurável, por omissão `JWT` (texto) |

### 5.1 Tipos de assinatura

| Assinatura | Chave | Objecto assinado | Classif. |
|---|---|---|---|
| `jwsSoftwareSignature` | Chave privada do **produtor de software** (gerada por nós; pública registada no Portal do Parceiro) | `{"productId","productVersion","softwareValidationNumber"}` — conteúdo de `softwareInfoDetail` | [DOC]; `signatureVersion` [AMB] I-14 |
| `jwsDocumentSignature` | Chave privada do **contribuinte emissor** (emitida pela AGT, portal do contribuinte) | `{"documentNo","taxRegistrationNumber","documentType","documentDate","customerTaxID","customerCountry","companyName","documentTotals":{"taxPayable","netTotal","grossTotal"}}` | [DOC]; `companyName` = nome do **cliente** no exemplo, "nome do contribuinte" na tabela → [AMB] |
| `jwsSignature` (pedido) | Chave privada do **contribuinte** | Varia por serviço — ver §6 | [DOC] com [AMB] I-07, I-08 |

### 5.2 Gestão de chaves

- **[DOC]** As chaves dos contribuintes (para `jwsDocumentSignature` e `jwsSignature`) são **geradas pela AGT** e disponibilizadas no portal do contribuinte.
- **[DOC]** As chaves do software **não** são emitidas pela AGT: o produtor gera o par, mantém a privada e submete a pública no Portal do Parceiro (homologação: `portaldoparceiro.hml.minfin.gov.ao`; produção: `portaldoparceiro.minfin.gov.ao`).
- **[DOC]** `signatureVersion`: o produtor pode ter várias chaves activas (rotação).
- **[DOC]** Comprometimento: revogar no portal, gerar novo par, actualizar a pública. Documentos já aceites mantêm-se válidos; novas submissões com a chave revogada são recusadas.
- **[HIP]** Formato exacto em que a AGT entrega a chave privada do contribuinte (PEM PKCS#8? cifrada? com passphrase?) — **por confirmar**.

## 6. Serviços

**Campos comuns** (com as excepções de I-20 e I-22):  `schemaVersion`, `submissionUUID` (UUID RFC 4122, único por submissão), `taxRegistrationNumber` (≤ 15), `submissionTimeStamp` (ISO 8601), `softwareInfo` {`softwareInfoDetail`, `jwsSoftwareSignature`}, `jwsSignature`. Método: **POST** em todos. `submissionUUID` só é documentado (tabela + exemplo) em `registarFactura` e `solicitarSerie` — nos restantes é [AMB] (I-22). `jwsSignature` não é documentado em `registarFactura` (I-20).

Base URLs [DOC]: homologação `https://sifphml.minfin.gov.ao`, produção `https://sifp.minfin.gov.ao`.

### 6.1 Registar Factura — `POST /sigt/fe/v1/registarFactura`

| Item | Conteúdo |
|---|---|
| Payload | Comum + `numberOfEntries` (integer) + `documents[]` (**máximo 30**). Erro E04 se `numberOfEntries` ≠ nº de documentos. |
| `document` | `documentNo` (8–60; "código interno + espaço + série + / + nº sequencial", ex.: `FT FT6325S2C/10006`), `documentStatus` (`N` normal / `C` correcção de documento rejeitado), `rejectedDocumentNo` (obrigatório se `C`), `jwsDocumentSignature`, `documentDate` (date), `documentType`, `eacCode` (5, opcional, anexo 6.1 [FALTA]), `systemEntryDate` (date-time, "no momento da assinatura"), `customerCountry` (ISO 3166-1 alfa-2; `AO` doméstico), `customerTaxID` (1–50; NIF; **`999999999`** para comprador doméstico sem identificação), `companyName` (1–200), `lines[]`, `paymentReceipt`, `documentTotals`, `withholdingTaxList[]`. |
| `lines` | Obrigatório excepto AR, RC, RG (aí `paymentReceipt`). `lineNumber` (1, +1), `operationType` (SE, SS, STP, SR, SIF, SHS, ST, SG, TB, AS, QT, RD), `operationDate` (obrigatório GF/FG), `productCode`, `productDescription` (≤ 200), `quantity`, `unitOfMeasure`, `unitPriceBase` (sem descontos/impostos), `unitPrice` (já deduzido de descontos, sem impostos), `referenceInfo` {`reference`, `reason`} (obrigatório em **NC**), `debitAmount` **ou** `creditAmount` (montante sem impostos, descontado), `taxes[]`, `settlementAmount` (descontos da linha, incluindo quota do desconto global). **[AMB] I-25**: enviamos só o campo não nulo de `debitAmount`/`creditAmount`. |
| `taxes` | `taxType` (IVA, IS, IEC, CEOC, NS), `taxCountryRegion` (ISO ou `AO-CAB`), `taxCode` (IVA: NOR/INT/RED/ISE/OUT; IS: verba anexo 6.3 [FALTA]; IEC: pautal 6.2 [FALTA]; CEOC: NOR "10% para colectivos", RED "2,5% para singulares"), `taxBase`, `taxPercentage` (ex.: 14 = 14%; 0 se isento), `taxAmount` (valor fixo IS), `taxContribution` (≤ 2 casas, **arredondado por excesso ao cêntimo seguinte**: 23,144 → 23,15; 0,001844 → 0,01), `taxExemptionCode` (3; obrigatório se `ISE` ou `NS`; anexos 6.4–6.6 [FALTA]). |
| `documentTotals` | `taxPayable` (≤ 2 casas), `netTotal`, `grossTotal` (precisão não especificada; arredondamos a 2 casas por decisão [ARQ]), `currency` {`currencyCode`, `currencyAmount`, `exchangeRate`} — **omitir** para transacções nacionais em Kwanzas; arredondamento "matemático" (meio-para-cima) nas conversões. |
| `withholdingTaxList` | `withholdingTaxType` (IRT, II, IS, IVA, IP, IAC, OU, IRPC, IRPS), `withholdingTaxDescription`, `withholdingTaxAmount`. |
| Assinatura do pedido | **[AMB] I-20** — a página não lista sequer o campo `jwsSignature` neste serviço (só E40 o refere), nem o objecto assinado; o bloco "Payload assinatura Registar Factura" corresponde à `jwsDocumentSignature`. O exemplo de "Estrutura" sugere `{"taxRegistrationNumber","requestID"}` — impossível no registo (o `requestID` ainda não existe). |
| Resposta 200 | `requestID` (≤ 15). Também devolvido em erro de requisição duplicada, com o `requestID` original. |
| Resposta 400 | `errorList[]` {`idError`, `descriptionError`, `documentNo`}. |
| Erros | E01–E29, E39, E40, E41–E43, **E46** (número de documento rejeitado não pode ser reutilizado: "as correcções … deverão ser efectuadas com a utilização de um novo número de documento"), E99. Ver `errors.md`. |

### 6.2 Consultar Estado — `POST /sigt/fe/v1/obterEstado`

| Item | Conteúdo |
|---|---|
| Payload | Comum + `requestID`. `jwsSignature` sobre `{"taxRegistrationNumber","requestID"}`. |
| Resposta 200 `statusResult` | `requestID`, `resultCode`, `successRequestID` (requestID onde o documento foi validado, no caso E09), `taxRegistrationNumber`, `documentStatusList[]` {`documentNo`, `documentStatus` **V** válida / **I** inválida, `errorList[]` {`errorCode`, `errorDescription`}}. |
| `resultCode` | **0** concluído sem inválidas · **1** concluído com válidas e inválidas · **2** concluído sem válidas · **7** prematura/repetitiva, aguardar período mínimo · **8** ainda em curso · **9** cancelado. |
| Erros HTTP | 422 E96 (ainda em processamento) · 422 E97 (prematura) · 422 E95 (NIF emissor diferente) · 429 E98 (demasiadas solicitações) · 400 E96 (estrutura). |
| Período mínimo de polling | **[FALTA]** não indicado. |

### 6.3 Consultar Factura — `POST /sigt/fe/v1/consultarFactura`

> **[AMB] I-23** — resposta descrita de duas formas incompatíveis; o parser segue a tabela e tolera campos extra.

`documentNo` (≤ 60). `jwsSignature` sobre `{"taxRegistrationNumber","documentNo"}`. Resposta `statusFEResult`: `documentNo`, `validationStatus` (**V** válida; **P** válida com penalização — "enviada com mais de 24h de atraso e sem contingência aprovada"), `documents[]` (pode haver mais de um se anulada). Erros: 400 E93 desconhecido, 422 E94, 429 E98.

### 6.4 Listar Facturas — `POST /sigt/fe/v1/listarFacturas`

`queryStartDate`, `queryEndDate`, `tipoListagem` (EMITIDAS/RECEBIDAS), `page` (≥ 0), `size` (≥ 1). `jwsSignature` sobre `{"taxRegistrationNumber","queryStartDate","queryEndDate"}`. Resposta `documentListResult` {`documentResultCount`, `documentResultList[]` {`documentNo`, `documentDate`}}. Uso no VN INVOICE: **reconciliação**.

### 6.5 Solicitar Série — `POST /sigt/fe/v1/solicitarSerie` (produção)

`seriesYear` (1 Jan–15 Dez só o ano corrente; depois também o seguinte — **[AMB] I-26** quanto ao dia 15; implementação conservadora: 15/12 conta como "até"), `documentType`, `establishmentNumber` (estabelecimento registado no Portal do Contribuinte; `"SEDE"` em sandbox ou localização única), `seriesContingencyIndicator` (`N` normal / `C` contingência). `jwsSignature` — ver I-07. Resposta 200 `seriesFEResult` {`seriesCode`, `authorizedQuantity`, `firstDocumentNo`, `lastDocumentNo`}; 400 `errorList`. Erros E08, E39, E40, E30, E06, E31–E38, E48, E49. O código da série é **atribuído pela AGT**.

### 6.6 Listar Séries — `POST /sigt/fe/v1/listarSeries`

Filtros opcionais `seriesCode`, `seriesYear`, `documentType`, `seriesStatus` (A aberta / U em utilização / F fechada); `establishmentNumber` obrigatório. Resposta `seriesListResult` {`seriesResultCount`, `seriesInfo[]` {`seriesCode`, `seriesYear`, `documentType`, `seriesStatus`, `seriesCreationDate`, `firstDocumentApproved`, `lastDocumentApproved`, `firstDocumentCreated`, `lastDocumentCreated`, `invoicingMethod` (FEPC/FESF/SF), `seriesContingencyIndicator`}}. Erros 422 E94, 429 E98, 400 E96.

### 6.7 Validar Documento — `POST /sigt/fe/v1/validarDocumento`

> **[AMB] I-24** — payload e resposta contraditórios; serviço bloqueado em produção.

Usado pelo **adquirente** para confirmar (`C`) ou rejeitar (`R`) um documento em que é cliente; `deductibleVATPercentage` **ou** `nonDeductibleAmount`. Resposta `confirmRejectResult` {`actionResultCode` C_OK/R_OK/C_NOK/R_NOK, `documentStatusCode` S_A/S_C/S_I/S_RG/S_RJ/S_V, `errorList`}. Erros E44, E45, E47. **Fora do âmbito da primeira fase** (o VN INVOICE emite; a recepção de facturas de fornecedores é um módulo futuro).

## 7. QR Code (documentos impressos)

[DOC] QR Code Model 2, versão 4 (33×33), correcção M, modo Byte, UTF-8, PNG 350×350 px. URL: `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=<nifEmissor>&document=<documentNo>`, espaços do `documentNo` como `%20`. Logótipo AGT (descarregável na própria página) < 20% da imagem.
[ARQ, revisto a 14/12/2026] Decisões do responsável: o QR vai no documento **desde a emissão** (o PDF original é arquivado na emissão e não muda; o endereço passa a responder quando a AGT registar o documento) e usa a **versão mínima** onde o endereço cabe, com tudo o resto como está escrito (I-32). Só nos documentos com número da AGT (hoje só em homologação). Perguntas à AGT em P-AGT-20. Implementação: `src/modules/agt/mapping/qr-code.ts`.

## 8. Mapa funcional

| Funcionalidade | Endpoint | Auth | Assinaturas | Estados | Dependências | Testes |
|---|---|---|---|---|---|---|
| Registar documentos | `registarFactura` | Basic | software + documento + pedido [AMB] (I-04, I-06, I-20) | requestID | série AGT activa, chaves, `softwareValidationNumber` | mapeamento, assinatura, ≤ 30 docs, E04, idempotência por `submissionUUID` |
| Estado | `obterEstado` | Basic | software + pedido | resultCode 0/1/2/7/8/9; V/I | requestID | máquina de estados, backoff, E96/E97/E98 |
| Consultar documento | `consultarFactura` | Basic | software + pedido | V/P | — | reconciliação |
| Listar documentos | `listarFacturas` | Basic | software + pedido | — | — | paginação |
| Solicitar série | `solicitarSerie` | Basic | software + pedido (I-07) | sucesso/erro | estabelecimento registado | resposta guardada, nunca simulada |
| Listar séries | `listarSeries` | Basic | software + pedido (I-08) | A/U/F | — | sincronização |
| Validar documento (adquirente) | `validarDocumento` | Basic | software + pedido | C_OK… | — | fase futura |

## 9. Pontos a confirmar junto da AGT (resumo)

1. Regras exactas de canonicalização (ordem de chaves, números, Unicode) e se o servidor valida sobre o JSON enviado ou sobre um JSON reconstruído (I-04).
2. `typ` do cabeçalho: `JWT` ou `JOSE` (I-03); se claims extra como `iat` são aceites (nota após §3).
3. Se `registarFactura` leva `jwsSignature` (I-20) e com que objecto; objecto em `solicitarSerie` (I-07), `listarSeries` (I-08) e `validarDocumento` (I-24). Quando são validadas as assinaturas — recepção ou processamento (I-21)?
4. Papel de `signatureVersion` e se integra a `jwsSoftwareSignature` (I-14).
5. URLs correctos de homologação de `solicitarSerie` e `listarFacturas` (I-01, I-02).
6. `companyName` — nome do emissor ou do adquirente?
7. Anexos 6.1–6.6 e regras FE-RNG-082/083.
8. Período mínimo entre consultas de estado (resultCode 7 / E97) e limites de taxa (E98).
9. Formato de entrega da chave privada do contribuinte e procedimento para um produtor SaaS assinar em nome de múltiplos contribuintes.
10. Âmbito legal: que contribuintes estão obrigados, desde quando, prazos de comunicação (a doc. menciona penalização acima de 24h — base legal por identificar) e regime de contingência.
11. Tratamento de documentos não fiscais (proforma) e de tipos não listados.
12. Se `submissionUUID` é obrigatório nos serviços onde não está documentado (I-22); nome do array de `paymentReceipt` (I-25); regra do dia 15 de Dezembro (I-26).
13. Procedimento de homologação/certificação e obtenção do `softwareValidationNumber`.

## 10. SAF-T (AO)

A documentação da API apenas refere que o `documentNo` segue o formato "em conformidade com o documento SAF-T(AO)". **Nenhum requisito SAF-T foi confirmado nesta análise.** Ver `saft-ao.md`.
