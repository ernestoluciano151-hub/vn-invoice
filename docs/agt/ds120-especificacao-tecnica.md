# DS.120: especificação técnica dos serviços de Facturação Electrónica (AGT)

> Criado a 05/11/2026. Fonte registada, **não aplicada:** nada no código nem no catálogo do Fiscal Engine muda por causa deste documento. A comparação com a documentação web (§1) indica que o DS.120 é uma versão anterior (P-AGT-16).

## 1. A fonte

| Item | Valor |
|---|---|
| Título | «OUM DS.120 Design Services Construction, Especificação Técnica de Serviço FE, Facturação Eletrónica» |
| Versão e data | 1.1, 06/11/2025 («Actualização das operações»). Criado a 01/10/2025 |
| Referência | «ENTIDADES EXTERNAS» |
| Entrega | PDF de 96 páginas entregue pelo responsável a 05/11/2026 (exportado do Safari). Não está no repositório; o responsável guarda o original |
| Leitura | Texto extraído do PDF a 05/11/2026; as comparações abaixo foram conferidas no texto. As tabelas dos anexos perdem formatação na extracção (sobretudo a 9.7) |

**Qual vale?** Verificado a 05/11/2026 em `portaldoparceiro.minfin.gov.ao`:

- A documentação web **v1** (`/doc-agt/faturacao-electronica/1/`) e a **v2** (`/doc-agt/doc-agt/2/`) estão publicadas com data de modificação de 03/09/2026 (cabeçalho `Last-Modified` do servidor, que é a data dos ficheiros e não uma data de versão declarada).
- No serviço de registo de factura, a v1 e a v2 **dizem o mesmo** em todos os pontos do §3: `unitPriceBase` sem descontos e `unitPrice` com descontos; `schemaVersion` «2.0»; `signatureVersion` e `operationType` existem; estados N e C, sem `documentCancelReason`; 18 tipos de documento, com GF.
- A v2 indica os endereços: homologação `sifphml.minfin.gov.ao` e produção `sifp.minfin.gov.ao`, ambos em `/sigt/fe/v1/` (REST). São os que já estão em `src/modules/agt/config/environments.ts`.

**Conclusão:** tudo indica que o DS.120 (11/2025) é uma versão anterior à documentação web. **O código continua a seguir a documentação web.** Pede-se à AGT só a confirmação escrita (P-AGT-16).

## 2. O que o DS.120 esclarece

- **Endpoints:** cada serviço existe em REST (`/sigt/fe/v1/<operação>`) e em SOAP (`/sigt/fe/ws/v1/<operação>`), no barramento Oracle OSB, com segurança OWSM. Isto explica os caminhos com `/ws/` da documentação web (I-01, I-02, P-AGT-05). Só aparece o host de homologação `sifphml.minfin.gov.ao`; o de produção não.
- **Autenticação:** cabeçalhos `Username` («Identificador do Usuário») e `Password` («Token de acesso ao serviço») em todos os serviços.
- **`softwareInfoDetail`:** `productId` é o «Nome do Software», `productVersion` a «Versão» e `softwareValidationNumber` o «Número de Certificação». Reforça a leitura de que o nome e a versão do registo no Portal do Parceiro são os valores enviados (`registo-portal-parceiro.md` §2).
- **Erros ligados à certificação:** E07 recusa software «não certificado»; E39 compara a assinatura com o que consta do processo de certificação; E36 liga cada série ao software que a criou.
- **Resolvidas segundo o DS.120:** I-10 (`seriesInfo`), I-19 (UUID do exemplo válido), I-27 (`requestErrorList` na tabela de `obterEstado`). Em parte: I-22 (`submissionUUID` obrigatório só em `registarFactura`; o array de recibos chama-se `sourceDocuments`).
- **Qualidade de serviço:** mensagens até 750 KB; «100 acesso por dia» como débito estimado (não diz se é limite, nem por quem); disponibilidade de 99 % em 24x7. Incidentes: `sifp@minfin.gov.ao`. Nada sobre intervalo de consulta do estado nem repetições.

## 3. Onde contradiz a documentação web v1

Cada linha é uma pergunta para a AGT (P-AGT-16). Nada muda no código antes da resposta.

| Tema | Documentação web v1 (o que o código segue) | DS.120 v1.1 |
|---|---|---|
| `unitPrice` e `unitPriceBase` | `unitPriceBase` sem descontos; `unitPrice` já com descontos | **Ao contrário:** `unitPrice` «sem descontos e sem impostos»; `unitPriceBase` «já deduzido de descontos» (p. 15). O erro E21 usa `quantity * unitPriceBase` |
| `schemaVersion` | «2.0» | Exemplo «1.0» |
| `signatureVersion` | Existe | Não existe |
| `operationType`, `operationDate`, CEOC | Existem | Não existem; `taxType` só IVA, IS, IEC e NS |
| `documentStatus` | N e C | N, S (autofacturação), A (anulado), R (resumo), C |
| Anulação | | Campo novo `documentCancelReason` (I ou N), obrigatório no estado A, com base nos n.ºs 8 e 9 do art. 8.º do Decreto Presidencial 71/25 |
| `documentType` em `registarFactura` | 18 códigos | 17, sem GF (GF aparece em `solicitarSerie` e `listarSeries`) |
| `currency` | | «Não preenchido se divisa for AOA» (I-15) |
| Tipos dos campos | Números e textos | Tudo String à entrada |
| `consultarFactura` | `documentNo` | `invoiceNo` (I-11) |
| `listarFacturas` | `documentListResult`, paginação | `statusResult` com `resultEntryList`; sem paginação |
| `listarSeries` | `firstDocumentApproved`, `lastDocumentApproved` | Não existem; entram `seriesStartTS` e `seriesEndTS` (séries de contingência) |
| Objecto assinado em `solicitarSerie`, `listarSeries`, `consultarFactura`, `validarDocumento` | Contraditório (I-07, I-08, I-24) | «taxRegistrationNumber, requestID», mas estes serviços não têm `requestID` (copiado de `obterEstado`). **Agrava** P-AGT-03 |
| `registarFactura` com `jwsSignature` | Contraditório (I-20) | Não tem, em nenhuma das três representações |

## 4. Anexos 9.1 a 9.7 (P-AGT-07)

São os anexos que a documentação web v1 cita como 6.1 a 6.6. **A v2 publica-os na página «Anexos»** (`/doc-agt/doc-agt/2/anexos.html`), com as mesmas contagens nas isenções (38 de IVA, S01 a S03, 16 de IEC) e mais uma tabela, «Sectores de Actividade Económica (Cadastro de Contribuinte)». **A fonte a usar é a página da v2**, que não perde a formatação; o DS.120 serve só para conferir. **Entram como fonte, não como regra:** nenhum código, taxa ou isenção é activado. O registo no catálogo do Fiscal Engine (estado `pending`, com página e fonte) faz-se só com autorização, e a revisão é do contabilista (P-LEG-07).

| Anexo | Conteúdo | Notas |
|---|---|---|
| 9.1 Isenções de IVA | 38 códigos (M00 a M93), com menção e artigo do CIVA | M12 repetido; M00, M02 e M04 sem descrição. Sem data nem versão do CIVA. A tabela 6.4 da v2 coincide com o catálogo actual (conferido a 06/11/2026, `v2-diferencas.md`) |
| 9.2 Isenções de IS | S01 a S03 | |
| 9.3 Isenções de IEC | I01 a I16 | |
| 9.4 Códigos de erro | E01 a E41 | Códigos repetidos com sentidos diferentes (E06, E08, E39, E40). Faltam os E42 a E49 e os E93 a E99 da documentação web |
| 9.5 CAE | Cerca de 574 códigos de 5 dígitos, «lista publicada pelo INE» | Para `eacCode`. Sem versão |
| 9.6 Verbas e taxas de IS | Verbas 1 a 24 com subverbas e taxa | Sem base legal nem data; a verba 21 sem taxa legível |
| 9.7 Taxas de IEC | 117 posições pautais com unidade e taxa | Tabela dos combustíveis (27xx) desfeita na extracção: conferir no PDF original |

## 5. O que não diz

Portal do Parceiro, chaves públicas, declarações, testes de certificação, intervalo de consulta do estado, contingência. As tabelas de pendências (§8) estão vazias.
