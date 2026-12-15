# Plano para a homologação na AGT: o que existe, o que falta e por que ordem

> Escrito a 07/12/2026, a pedido do responsável («avança com o ponto 1»), enquanto se espera pela resposta da AGT ao seguimento de 07/12/2026. **É análise e plano: nada foi implementado, nada fala com a AGT e não é homologação nem certificação.** Segue as fases A a E de `INSTRUCOES_OBRIGATORIAS.md` §5.
>
> Lido para este plano: `INSTRUCOES_OBRIGATORIAS.md` §5 e §9; `docs/agt/architecture.md`, `series.md`, `authentication.md`, `status-polling.md`, `testing.md` e `registo-portal-parceiro.md`; `docs/compliance/REGISTO_DE_CONFORMIDADE.md` (P-AGT); `docs/compliance/esclarecimentos/2026-12-07-agt-produtores.md`; o código de `src/modules/agt/`, `src/modules/documents/domain/lifecycle.ts`, `prisma/schema.prisma` e `src/instrumentation-node.ts`.

## Estado (07/12/2026)

**Decisões D1, D2 e D3 aprovadas pelo responsável a 07/12/2026 («sim às três»), registadas como D-41** (`docs/consolidacao/00-indice-e-decisoes.md`).

**Passos 1 e 2 feitos a 07/12/2026 (F1, F2 e F3), só com testes locais; nada falou com a AGT:**

| Peça | Onde | O que faz |
|---|---|---|
| `agt_submission`, `agt_submission_document`, `agt_submission_event` | migração `20261207100000_agt_submissions` (só aditiva) | Pedido com o corpo assinado tal como sai; documentos do pedido com o resultado V/I e os erros oficiais; cada troca com a AGT (o que foi e o que veio), só de acrescentar. Triggers: nada se apaga; empresa, ambiente, NIF, UUID e corpo não mudam; o `requestID` e o resultado de cada documento gravam-se uma vez; o estado só segue as transições do código (comparadas par a par no teste); um documento só entra num pedido se estiver à espera, for do mesmo NIF e ambiente e não estiver noutro pedido por acabar; no máximo 30 por pedido |
| Decisões puras | `src/modules/agt/submission/outcomes.ts` | O que fazer depois de um envio e de uma consulta de estado (recebido, recusado, repetir, abrandar, cancelado, desistir) e o estado de cada documento no fim |
| Tarefa | `src/modules/agt/submission/submission-worker.ts` | `prepare` (pedidos de até 30 da mesma empresa e NIF), `processDue` (envio e consulta de estado), `tick`. Várias instâncias ao mesmo tempo sem duplicar (`FOR UPDATE SKIP LOCKED`, reserva `claimed_until`). Recusa nascer fora de homologação e produção, e em produção enquanto o P-AGT-03 estiver aberto. Aceita uma lista de empresas (`tenantIds`) para o ensaio levar só a empresa de teste |
| Isolamento | `src/modules/tenancy/domain/tenant-scope.ts` | As três tabelas entram na lista das tabelas de empresa |
| Testes | `tests/agt/submission-outcomes.test.ts` (14), `tests/integration/agt-submissions.int.ts` (12) | Com uma AGT falsa no próprio teste e respostas na forma da documentação; qualquer pedido à rede verdadeira falha o teste |

As três tabelas também existem na base de produção desde 08/12/2026 (versão `a05a126`), vazias: lá a AGT continua desligada e nada as usa. A versão `8867f27` (08/12/2026) levou para lá o F9 e o F7 com a migração `20261208100000_document_agt_correction`; a coluna da correcção fica vazia e o cartão não aparece, porque nenhum documento tem número da AGT.

**Ligada ao arranque do servidor desde 11/12/2026** (`src/instrumentation-node.ts`, `submission/worker-startup.ts`): só nasce com `AGT_WORKER_ENABLED=true` (interruptor próprio, desligado por omissão, para o ensaio começar quando o responsável quiser), num servidor que não seja de produção, com `AGT_ENVIRONMENT=homologation` e a configuração válida, com pelo menos uma empresa em `AGT_TRIAL_TENANT_IDS` e com a chave-mestra do cofre. Só as empresas do ensaio saem, cada uma assinada com a sua chave do cofre (F6), lida pelo cliente isolado da empresa; uma empresa do ensaio sem chave fica à espera, com o motivo no log uma vez por hora. Uma volta de minuto a minuto (`tick`) e a reconciliação de hora a hora, sem voltas sobrepostas. Sem alguma das condições, o servidor diz no arranque porque é que a tarefa não arrancou (só nomes de variáveis, nunca valores); com o interruptor desligado, não diz nada. Também fica parada com `EMAIL_OUTBOX_WORKER=false`, como os outros processadores. Em produção nem nasce. Hoje `loadAgtConfig` ainda exige `AGT_SOFTWARE_VALIDATION_NUMBER` em homologação (F11), por isso a tarefa só arranca depois de resolvido o F11.

**Leituras nossas acrescentadas neste passo [HIP], por confirmar em homologação:**
- 401, 403 e 404 no envio são problema de credenciais ou de caminho, não do documento: o mesmo pedido repete-se até esgotar, em vez de pôr os documentos em «correction_required».
- 200 sem `requestID` repete o mesmo pedido (a AGT devolve o `requestID` original de um pedido repetido [DOC]).
- O reenvio leva o corpo original, incluindo o `submissionTimeStamp` do primeiro envio.
- E09 («Factura já consta no repositório») com `documentStatus` I não marca o documento como rejeitado: fica para a reconciliação (F8), para não queimar um número que a AGT aceitou.
- Um documento que falta na `documentStatusList` fica como está, para a reconciliação.

**F4 dividido em duas partes pelo responsável a 07/12/2026 («avança com o F4», com as respostas «No artigo, sugerido», «Nome do cliente» e «Parte 1 agora»).** A parte 1 foi feita no mesmo dia, só com testes locais; a emissão não mudou e nada falou com a AGT.

| Peça | Onde | O que faz |
|---|---|---|
| Tipos de operação | `src/modules/agt/mapping/operation-types.ts` | Os 12 códigos e textos oficiais do `operationType` (AGT-FE v2, lido a 07/12/2026) |
| Tipo de operação no artigo | `products/types.ts`, `products/domain/item-form.ts`, `components/products/products-manager.tsx` | Campo obrigatório no formulário: sugere TB para unidade e SG para serviço, o utilizador muda; mudar a unidade não apaga uma escolha feita. Fica no JSON do item (sem migração). Itens antigos sem o campo recebem a sugestão |
| Tipo de operação na linha | `invoicing/domain/draft.ts`, `components/invoicing/lines-section.tsx` | A linha copia o tipo do artigo; numa linha escrita à mão escolhe-se no editor (começa vazia). Fica congelado no documento com as linhas |
| Código oficial da taxa de 14% | `fiscal-engine/catalog/catalog-v1.ts` | IVA-RATE-01 passa a ter `officialCode: "NOR"` (tabela de cenários do registarFactura v2, cenário 1: IVA NOR, 14, AO). Não muda estado, taxa nem cálculo; equivalência e catálogo congelado a passar |
| Conversão | `src/modules/agt/mapping/from-stored-document.ts` | Documento guardado → `IssuedDocumentForAgt`. Usa os valores congelados na emissão e os campos do imposto da regra do catálogo; verifica-os contra as fórmulas da AGT e recusa, com motivo, o que não bate (lista abaixo) |
| Fonte da tarefa | `src/modules/agt/submission/stored-document-source.ts` | `createStoredDocumentSource()`: lê os documentos e o número AGT da origem (notas de crédito e débito) na transacção da tarefa. Se algum não converte, a tarefa faz o pedido sem ele; esse fica à espera, com os códigos do problema no registo (sem dados do cliente) |
| Testes | `tests/agt/from-stored-document.test.ts` (13), `tests/fiscal-engine/item-form.test.ts` (+1), `tests/integration/agt-submissions.int.ts` (+1), `e2e/operation-type.spec.ts` (1) | Valores enviados, isenção com motivo, consumidor final, notas de crédito, factura global, recusas e o pedido assinado com a conversão verdadeira |

O que a conversão recusa (o documento não sai e não é acertado):
- **P-AGT-17:** montante da linha diferente de `quantity × unitPrice` truncado à 2.ª casa (o motor arredonda bruto e desconto ao meio; ex.: 10,005 ou 33,333% de desconto) e imposto diferente de `taxPercentage × valorBase` por excesso, com `valorBase` truncado à 10.ª casa (ex.: 10,004 × 14%).
- **I-29 na nota de crédito:** a página diz «arredondado por excesso» na descrição do `debitAmount` e «truncado» na secção do cálculo; só sai a NC em que as duas leituras dão o mesmo valor.
- Linhas sem tipo de operação, código (1 a 60), unidade (1 a 20) ou descrição (1 a 200). Hoje uma linha escrita à mão não tem código nem unidade, por isso não sai.
- Regra sem imposto configurado, regra não activa na data, regra sem código oficial, isenção sem motivo.
- Recibos, pró-formas, autofacturação, guias, encomendas, factura final com adiantamentos, moeda que não o kwanza, cliente de fora de Angola, empresa da região de Cabinda (AO-CAB), nota de crédito cuja origem não tem número da AGT, totais que não batem com as linhas.

Leituras [HIP] da conversão, a confirmar em homologação:
- `companyName` é o nome do cliente, como no exemplo oficial (P-AGT-06, decisão do responsável a 07/12/2026).
- `systemEntryDate` é a hora da emissão em UTC, com segundos e «Z», como no exemplo oficial («2025-11-04T11:15:30Z»); a descrição do campo diz «YYYY-MM-DDThh:mm:ss».
- `taxCountryRegion` é AO; `referenceInfo.reason` leva o motivo da nota cortado a 60 caracteres; a nota de débito leva a referência quando a origem tem número da AGT.

**F4 parte 2 feito a 07/12/2026 («avança com a parte 2 do F4», com as respostas «Só uma lista», «Só o da AGT», QR «Ainda não» e série «Automática»).** Só testes locais com séries de teste escritas à mão; nada falou com a AGT e a produção não mudou.

Quando abre a emissão fiscal (`src/modules/agt/emission/issue-mode.ts`, decidido no servidor em cada gravação): só se as três condições se cumprirem ao mesmo tempo. Fora disso continua `FISCAL_ISSUE_BLOCKED`, como antes.
- `AGT_ENVIRONMENT=homologation` com a configuração válida.
- A empresa activa está em `AGT_TRIAL_TENANT_IDS` (ids das empresas do ensaio, separados por vírgulas).
- `NODE_ENV` não é `production`, mesmo que alguém configure homologação por engano.

O `mock` não abre a emissão: uma série só existe com a resposta real da AGT e nunca se inventa uma. Por isso a emissão em `mock` prevista antes saiu do plano; os testes usam séries de teste gravadas à mão.

| Peça | Onde | O que faz |
|---|---|---|
| Modo de emissão | `src/modules/agt/emission/issue-mode.ts` | `agtIssueEnvironment(env, tenantId)`: devolve `homologation` ou nulo, pelas três condições acima |
| Número da AGT | `src/modules/agt/emission/issue-number.ts` | `allocateIssueNumber`: escolhe a série e dá o número seguinte com `allocateAgtNumber`, sob bloqueio, na transacção da gravação. `agtColumnsIfConvertible`: corre a conversão do F4 parte 1 antes de gravar; se o documento não sai, recusa e a transacção desfaz-se sem gastar número |
| Série automática | `issue-number.ts` | A única série do ambiente, do NIF da empresa, do tipo e do ano da data do documento, fora de contingência, não fechada (`F`) e não esgotada. Nenhuma: «Peça a série antes de emitir». Várias livres ou todas esgotadas: recusa, porque a escolha da série no editor ainda não existe |
| Número do documento | `documents/domain/persistence.ts` (`assignAgtNumber`), `documents/repository.ts` | O número da AGT passa a ser o número do documento: série «FT FT6325S2C», sequência = número da AGT, número «FT FT6325S2C/7», igual ao `documentNo`. O ecrã, o PDF, os emails e as listas mostram só esse número, sem mexer nos 46 sítios que mostram o número. As colunas AGT gravam-se com o documento, no estado `issued_pending_submission`, e o trigger `document_guard` confirma a ligação à série |
| Regras de emissão | `documents/domain/lifecycle.ts` | Com a emissão aberta, emitem FT, FR, FA, FG, NC e ND (`isAgtConvertibleType`); recibo e autofacturação continuam bloqueados. A ordem das datas confere-se na série da AGT |
| Editor | `invoice-editor.tsx`, `lines-section.tsx`, `invoicing/domain/validate.ts` (`validateForAgt`), páginas `invoices/new` e `invoices/[id]/edit` | Só com a emissão aberta: linha sem artigo do catálogo (sem código ou unidade), linha sem tipo de operação e cliente de fora de Angola ficam assinalados antes de emitir; a série mostra «Série da AGT (número dado na emissão)». O servidor volta a confirmar tudo |
| Testes | `tests/agt/issue-mode.test.ts` (4), `tests/integration/agt-issue.int.ts` (6) | Condições de abertura; bloqueios com e sem emissão aberta; número da AGT no documento e no histórico; validações do editor; na base de testes: número e colunas AGT gravados com o PDF, bloqueio sem emissão aberta, documento que não converte não gasta número, série de produção ignorada, sem série, várias livres, esgotada, cinco emissões em simultâneo sem repetir números, nota de crédito com a referência ao número AGT da factura. Nenhum pedido sai para a rede |

Desvio do texto da opção escolhida: a opção «Só o da AGT» falava em guardar internamente o número local. Não ficou nenhum número local, porque nunca houve documentos fiscais com numeração local (a emissão fiscal sempre esteve bloqueada) e um segundo número só criava confusão. Se o responsável quiser o número local guardado, acrescenta-se sem migração destrutiva.

Leituras [HIP] da parte 2, a confirmar em homologação:
- O ano da série é o ano da data do documento.
- As séries de contingência não entram na escolha automática (ficam para o modo de contingência).

**Passo 4, F9 feito a 08/12/2026 (aprovado pelo responsável com as decisões D1 a D4 do passo 4), só com testes locais; nada falou com a AGT:**

| Peça | Onde | O que faz |
|---|---|---|
| Decisões puras | `src/modules/agt/submission/fiscal-info.ts` | Monta a «Informação fiscal» a partir das linhas guardadas: estado, número da AGT, ambiente, cada pedido (data, `requestID`, estado em palavras, resultado V/I, erros oficiais só com código e descrição, tal como vieram) e as últimas 20 trocas. Nunca passa o corpo assinado, as assinaturas nem as respostas em bruto |
| Leituras | `src/modules/agt/submission/fiscal-info-repository.ts`, `src/app/app/agt-actions.ts` | `loadFiscalInfo` e `loadAgtStates`, com a guarda `invoice:view` e o cliente preso à empresa da sessão; só se pedem as colunas que se mostram |
| Interface | `src/components/documents/fiscal-info-card.tsx`, `document-detail.tsx`, `documents-manager.tsx` | Cartão «Informação fiscal» no detalhe, só em documentos com número da AGT, com a etiqueta «Ambiente de testes da AGT» em homologação e as dúvidas no «?»; etiqueta do estado na AGT na lista de documentos. Um documento por enviar diz «Ainda não foi enviado à AGT.» |
| Testes | `tests/agt/fiscal-info.test.ts` (6), `tests/integration/agt-submissions.int.ts` (+1), `e2e/fiscal-info.spec.ts` | Filtro do que se mostra, ordem e limite do histórico, isolamento entre empresas, documento sem série da AGT; no e2e, uma série e um pedido de teste escritos na base descartável pelas transições da tarefa |

Em produção nada muda: nenhum documento lá tem número da AGT, por isso o cartão e a etiqueta não aparecem. Decisões do passo 4 (08/12/2026): **D1** corrigir um rejeitado fica para o proprietário e o administrador; **D2** a ligação «corrige o documento X» guarda-se numa coluna nova (migração só aditiva, a mostrar antes de aplicar); **D3** notas de crédito e de débito sobre um rejeitado ficam recusadas até à resposta da AGT; **D4** pendências P-AGT-19 (`REGISTO_DE_CONFORMIDADE.md`) e F-22 (`docs/consolidacao/06`).

**F7, correcção de um rejeitado (feito a 08/12/2026):**

| Camada | Ficheiros | O que faz |
|---|---|---|
| Base | migração `20261208100000_document_agt_correction` (só aditiva) | Coluna `agt_corrects_document_id`, índice único por empresa (um rejeitado tem no máximo uma correcção), chave estrangeira composta para um documento da mesma empresa e nova versão do `document_guard`: a coluna coincide com o registo; enquanto rascunho e na numeração, o corrigido tem de estar `rejected` e ser do mesmo tipo; na numeração, a série da correcção é do mesmo ambiente e NIF que a do rejeitado; depois de numerada, a ligação não muda |
| Domínio | `documents/domain/lifecycle.ts` (`createCorrection`), `related.ts`, `invoicing/domain/draft.ts` | Rascunho novo do mesmo tipo, com o conteúdo do rejeitado e a data de hoje, ligado nos dois sentidos; o rejeitado não muda no que é fiscal, só ganha a ligação e o evento; emitida a correcção, o rejeitado aponta para o número dela; duplicar uma correcção não leva a ligação |
| Servidor | `documents/repository.ts`, `agt/emission/issue-number.ts`, `agt/submission/stored-document-source.ts`, `agt/mapping/from-stored-document.ts` | **D1**: só quem pode criar notas de crédito (proprietário e administrador) grava uma correcção; **D3**: nota de crédito ou de débito sobre um rejeitado é recusada. A correcção sai para a AGT com `documentStatus` C e `rejectedDocumentNo`; se o rejeitado não estiver rejeitado ou não tiver número, a conversão recusa (nunca sai como normal) |
| Interface | `fiscal-info-card.tsx`, `document-detail.tsx`, `agt-actions.ts` | Botão «Corrigir com um documento novo» no cartão, só num rejeitado sem correcção, a quem pode corrigir e com a emissão aberta para a empresa; ligações «Corrige o rejeitado» e «Corrigido por»; botões das notas desligados com o motivo |
| Testes | `tests/agt/correction.test.ts` (6), `tests/integration/agt-correction.int.ts` (5), `e2e/fiscal-info.spec.ts` (+2 passos) | Percurso completo até ao `documentStatus` C, recusas da base (não rejeitado, outro tipo, segunda correcção e duas em simultâneo, outra empresa, série de produção, ligação mudada depois de numerada), D1 e D3 |

O clique no botão só se exercita nos testes de domínio e de integração: o servidor dos e2e não tem a empresa do teste em `AGT_TRIAL_TENANT_IDS`, e o e2e confirma que aí o botão não aparece. Fica por responder a P-AGT-19 (o que a correcção pode mudar) e a F-22 (efeito do rejeitado na conta do cliente: até lá, o rejeitado continua a contar como emitido e por pagar).

**F8 parte 1, consulta com `consultarFactura` (feito a 10/12/2026):** aprovado pelo responsável com três decisões: o E93 («documento desconhecido») **fica como está e vai a revisão**; cada consulta fica numa **tabela nova, só de acrescentar**; há um **botão «Consultar na AGT», com o selo P**. Só testes locais com uma AGT falsa; nada falou com a AGT.

| Camada | Ficheiros | O que faz |
|---|---|---|
| Base | migração `20261210100000_agt_document_check` (só aditiva; aplicada nas bases locais de testes e de desenvolvimento) | Tabela `agt_document_check`: cada consulta tal como foi e veio, a decisão e o V/P; só de acrescentar (trigger), sem `TRUNCATE`; só para um documento com esse número da AGT e do mesmo ambiente da série; consulta manual com quem a pediu |
| Domínio | `src/modules/agt/submission/consult.ts` | `decideAfterConsult`: V ou P valida; E93 fica e vai a revisão; resposta sem V/P ou de outro documento fica por rever; E97, E98, 429, 5xx, 404 e rede tentam noutra volta; E94, E08, E39, E40, 401 e 403 são erro de configuração. `promotionSteps`: só «issued_pending_submission», «submitted» e «pending_validation» sobem a «validated», pelos passos da máquina de estados |
| Servidor | `submission/document-check.ts`, `submission/submission-worker.ts` (`reconcile`), `keys/key-provider.ts` | Consulta assinada com a chave do contribuinte, gravada e aplicada na mesma transacção, relendo o estado; a reconciliação consulta, no máximo uma vez por dia cada um, os documentos de pedidos abandonados e os que o resultado final deixou por resolver (E09 ou fora da lista), e pára a volta se a AGT pedir para abrandar. Até ao F6 não há chave do contribuinte no servidor: o botão diz-o (`UnavailableTaxpayerKeyProvider`) e nada sai |
| Interface | `fiscal-info.ts`, `fiscal-info-repository.ts`, `fiscal-info-card.tsx`, `agt-actions.ts` (`consultAtAgt`) | Botão «Consultar na AGT» só para o proprietário e o administrador e só com a emissão da AGT aberta para a empresa, no máximo uma consulta manual por minuto; selo «Válido com penalização» com o motivo oficial; selo «Em revisão» quando a última consulta não confirmou um documento à espera; consultas no histórico; duas perguntas novas no «?» |
| Testes | `tests/agt/consult.test.ts` (7), `tests/agt/fiscal-info.test.ts` (+3), `tests/integration/agt-submissions.int.ts` (+4), `e2e/fiscal-info.spec.ts` (+1 passo, 1 alterado) | Decisões, passos, P à vista, E93 em revisão e nova consulta só no dia seguinte, abrandar, isolamento entre empresas, sem chave nada sai, tabela só de acrescentar e guardas da base |

**Pedidos abandonados antes de chegar à AGT e envios parados por configuração (15/12/2026):** análise apresentada e decisões do responsável no mesmo dia: «opção 1» (botão na revisão, com uma pessoa a decidir) e «tratar os erros de configuração».
- **«Voltar a enviar».** Na Revisão AGT, só o administrador (`agt.submission.release`) e com motivo pode libertar os documentos de um pedido abandonado sem requestID.
  - Só os documentos ainda à espera. Cada um precisa de uma consulta posterior ao abandono, das últimas 24 horas, com E93 (a AGT não o conhece).
  - Saem num pedido novo, com outro submissionUUID. O pedido abandonado fica como estava.
  - Se a AGT afinal tiver algum, responde E09 e a reconciliação confirma-o. Um pedido que chegou à AGT (com requestID) nunca se liberta: a consulta diária resolve-o.
  - Tabela só de acrescentar `agt_submission_release`, com a mesma regra repetida na base.
  - Auditoria da plataforma (com o motivo) e da empresa (sem ele): `agt.submission_released`.
  - Código: `agt/submission/release.ts`, `platform-admin/agt-release-store.ts`.
- **Erros de configuração no envio.** 401, 403, 404, E08, E39, E40 e E94 deixam de ser falhas passageiras (que abandonavam o pedido ao fim de cerca de 10 horas) e deixam de ser recusas (que mandavam os documentos para correcção).
  - O pedido fica por enviar e tenta de 30 em 30 minutos, sem contar para o limite de tentativas.
  - Aparece na revisão como «Envios parados por configuração», com o motivo. Sai sozinho quando a configuração é corrigida.
  - Colunas `config_pauses` e `paused_reason` em `agt_submission`.
- **Base de dados.** Migração `20261215100000_agt_submission_release_and_pause`, só aditiva; aplicada nas bases locais. Em produção só com autorização.
- **Perguntas à AGT** em P-AGT-21 (ponto 10 do rascunho do email).

**F8 parte 2, reconciliação com `listarFacturas` (feita a 14/12/2026):** aprovada pelo responsável com três decisões: as diferenças só vão a revisão (nenhum estado muda pela lista, que não traz o V/P), tabela nova só de acrescentar e a página assinada como `requestedPage` por omissão (I-28, configurável em `AGT_LIST_SIGNATURE_PAGE_FIELD`). Lida a página v2 «Listar Facturas Electrónicas» a 14/12/2026: até 10 documentos por página, cada um em `documentInfo` com a aceitação do adquirente; erros E94, E96, E98 e assinatura do software (E08, E31, E39); em homologação o caminho tem `/ws/` (I-02), agora por omissão.

| Camada | Ficheiros | O que faz |
|---|---|---|
| Base | migração `20261214100000_agt_document_list_check` (só aditiva; aplicada nas bases locais de testes e de desenvolvimento) | Tabela `agt_document_list_check`: um dia de uma empresa, com as páginas tal como foram e vieram, o total da AGT e as diferenças; completo ou incompleto com o motivo; só de acrescentar (trigger), sem `TRUNCATE` |
| Domínio | `src/modules/agt/submission/document-list.ts` | `decideListPage` (v2 e v1; abrandar e rede tentam noutro dia; E94, E96, E08, E31, E39, 401 e 403 são configuração), `compareDay` (só na AGT, data diferente, validado que falta, rejeitado ou recusado que a AGT lista; pendentes não contam) e `daysToList` (dias assentes há 2 dias, até 7 para trás desde a primeira série, sem os feitos nem os tentados nas últimas 24 horas) |
| Servidor | `submission/document-list-check.ts`, `submission-worker.ts` (`reconcileLists`), `config/environments.ts`, `request-builder.ts`, `instrumentation-node.ts` | Páginas assinadas com a chave do contribuinte, até 20 por dia; pára a volta se a AGT pedir para abrandar e só a empresa num erro de configuração; corre depois da consulta diária, na mesma volta de hora a hora |
| Testes | `tests/agt/document-list.test.ts` (10), `tests/integration/agt-submissions.int.ts` (+3), `tests/tenancy/tenant-scope.test.ts` (+1) | Leitura das páginas, decisões, comparação, dias, assinatura nas três variantes, caminho com `/ws/`, duas páginas e diferenças gravadas sem mudar estados, isolamento entre empresas, abrandar e repetir no dia seguinte, E94, sem chave nada sai, tabela só de acrescentar |

Nada disto saiu para a AGT: a tarefa continua parada pelo F11 e sem chaves de teste.

**QR da AGT no documento (14/12/2026):** relida a página oficial «Especificações do QR Code» da v2. Decisões do responsável: a versão mínima onde o endereço cabe, porque a versão 4 pedida não o leva (I-32); o QR desde a emissão, no PDF arquivado e no papel do navegador; o logótipo oficial da AGT por cima do centro, a 18% do lado (`public/agt/agt-logo.png`: o ficheiro oficial de 300×300, copiado a 15/12/2026 do Chrome do responsável, onde a verificação contra robôs da página de descarga já estava feita; substitui a cópia de ecrã de 14/12). Com o logótipo, o QR continua a ler-se a 350, 150 e 104 px. Só nos documentos com número da AGT, por isso nada muda em produção. O QR foi lido por um leitor real (o do navegador) e devolve o endereço tal como a documentação o define. Perguntas à AGT em P-AGT-20; as menções impressas (frase do software validado) continuam por fazer.

**Revisão AGT no backoffice (14/12/2026):** os casos que a tarefa manda «para revisão» deixam de ficar só no registo do servidor. A página `/backoffice/agt` (só o administrador, `agt.review.read`, só leitura) junta, de todas as empresas, as diferenças da lista diária, os documentos à espera que a consulta não confirmou (com os erros oficiais tal como vieram), os envios sem resultado e os dias da lista por completar (`agt/submission/review.ts`, `platform-admin/agt-review-store.ts`). Um documento sai quando deixa de estar à espera; um dia, quando fica completo; as diferenças ficam, porque a tabela é só de acrescentar. É a página a abrir durante o ensaio. A tarefa está ligada ao arranque do servidor desde 11/12/2026 (ver acima). A documentação não diz o que a consulta devolve para um documento rejeitado; fica para a AGT.

**F6 parte 1, cofre das chaves dos contribuintes (feito a 10/12/2026):** aprovado pelo responsável com três decisões: chave-mestra num Docker secret, carregamento só pela equipa no backoffice e a chave substituída deixa de existir. Detalhe em `authentication.md` §4. Migração `20261211100000_agt_taxpayer_credential` (só aditiva; aplicada nas bases locais de testes e de desenvolvimento). Testes: `tests/agt/key-vault.test.ts` (6), `tests/integration/agt-taxpayer-keys.int.ts` (6) e `tests/integration/agt-submissions.int.ts` (+1, a consulta sai assinada com a chave do cofre). Nenhuma chave real foi carregada; a secção do backoffice foi verificada no navegador a 11/12/2026, no servidor de desenvolvimento com uma configuração de homologação falsa (endereço `.invalid`) e chaves geradas no momento: recusas (sem ficheiro, sem motivo, chave pública, menos de 2048 bits, cifrada sem senha ou com a senha errada), carregar, substituir com senha, retirar, histórico e auditoria; a impressão digital mostrada bate com a do openssl e, na base, a chave retirada fica sem cifrado e a activa abre e assina. Corrigida nessa verificação a mensagem que ficava presa depois de retirar a chave. Fica por fazer: carregar as chaves de teste quando o portal de homologação as der.

**F6 parte 2, tarefa de envio com o cofre (11/12/2026):** a tarefa de submissão, de consulta de estado e de reconciliação arranca com o servidor e assina com a chave de cada empresa tirada do cofre, nas condições descritas acima. Testes: `tests/agt/worker-startup.test.ts` (5: quando nasce, motivos sem segredos, log sem repetições, voltas sem sobreposição) e `tests/integration/agt-submissions.int.ts` (+1: a tarefa montada como no arranque assina o pedido com a chave do cofre, a empresa do ensaio sem chave fica à espera e a de fora nem é vista). Verificado que o servidor de desenvolvimento arranca sem erros com o interruptor desligado. Nada saiu para a AGT.

**Ainda por fazer depois do F4:** menções da AGT no PDF (adiado até ler os modelos de documentos do Portal do Parceiro de homologação; o QR fez-se a 14/12/2026, ver abaixo); pedido de séries no backoffice (F5, à espera do acesso ao portal); chave do contribuinte guardada (F6: o cofre está feito, faltam as chaves de teste); escolha da série no editor, se alguma empresa tiver mais de uma série livre.

## A. Análise

**O que muda com a resposta de 07/12/2026.** A AGT diz que a certificação se faz no novo modelo, pedindo as APIs e usando o Portal do Parceiro de homologação, que tem a documentação, os guias, as chaves e NIFs de teste e os modelos de documentos da certificação. Responde, na prática, à pergunta 2 do email de 05/11/2026 (`registo-portal-parceiro.md` §6 e §7): **a emissão em homologação tem de funcionar antes da certificação.** A decisão de 05/11/2026 («Fase 9 só depois da certificação») deixa de servir e precisa de ser revista pelo responsável (decisão D1 abaixo).

**O que já existe e está testado (local, sem a AGT):**

| Peça | Onde | Estado |
|---|---|---|
| Ambientes `disabled`, `mock`, `homologation` e `production`, com a produção bloqueada sem `AGT_ALLOW_PRODUCTION=true` e homologação impedida de apontar para o servidor de produção | `config/environments.ts` | Feito e testado |
| Cliente HTTP com Basic Auth, tempo limite e leitura das respostas (sem novas tentativas) | `http/client.ts` | Feito e testado com respostas fictícias |
| As três assinaturas JWS (RS256), JSON compacto, chave privada nunca exposta | `signing/` | Feito e testado. Objecto da `jwsSignature` por confirmar em quatro serviços (P-AGT-03) |
| Documento interno para o objecto `document` oficial, `documentNo`, QR, tipos de documento | `mapping/` | Feito e testado |
| Pedidos de `registarFactura` (até 30), `obterEstado`, `consultarFactura`, `listarFacturas`, `solicitarSerie` | `submission/request-builder.ts` | Montados e assinados; nunca enviados |
| Estados internos, códigos oficiais e correcção de rejeitados (`documentStatus C`, E46) | `submission/state-machine.ts` | Feito e testado |
| Política de consulta de estado (60 s, ×2, máximo 30 min, 24 tentativas) | `polling/backoff.ts` | Feito e testado; falta quem a execute |
| Catálogo de erros (dois formatos) | `errors/` | Feito e testado |
| Chave do software a partir de ficheiro; chave do contribuinte só em memória | `keys/key-provider.ts` | Interface feita; falta a guarda real da chave do contribuinte |
| Séries: tabelas só de acrescentar, colunas AGT no `document`, triggers, número seguinte sob bloqueio | migrações de 04/12/2026, `series/` | Feito e testado; os pedidos à AGT recusam com a pendência (P-AGT-03, 05, 09, 12, 18) |
| Selo de estado AGT na listagem | `components/invoicing/agt-status-badge.tsx` | Existe |
| Tarefas periódicas no servidor (`setInterval` no arranque) | `src/instrumentation-node.ts` | Padrão já usado nos pagamentos, avisos e emails |

**O que falta para a primeira factura de ponta a ponta em homologação:**

| # | Falta | Porquê | Depende da AGT? |
|---|---|---|---|
| F1 | Tabelas das submissões e do histórico AGT (`agt_submission`, `agt_submission_document`, `agt_event`), só de acrescentar onde for histórico | Guardar cada pedido e resposta, a idempotência por `submissionUUID` e o retomar depois de um reinício (`architecture.md` §4, ainda não aplicado) | Não |
| F2 | Tarefa de submissão: junta até 30 documentos da mesma empresa e NIF, assina, envia, guarda o `requestID`; perante uma falha de rede, reenvia o mesmo `submissionUUID` e o mesmo conteúdo | `architecture.md` §3 | Não (testável com `mock`) |
| F3 | Tarefa de consulta de estado com a política de `backoff.ts`, `FOR UPDATE SKIP LOCKED` e desistência com alerta | `status-polling.md` | Não; os intervalos reais são P-AGT-08 |
| F4 | Emissão ligada à série AGT: `allocateAgtNumber` na transacção da emissão e entrada na fila. Só em `homologation` e para as empresas de `AGT_TRIAL_TENANT_IDS`; em produção continua `FISCAL_ISSUE_BLOCKED` | Hoje toda a emissão fiscal recusa (`lifecycle.ts`) | Não. **Feito a 07/12/2026** (partes 1 e 2), sem o QR no PDF |
| F5 | Pedido e listagem de séries a funcionar em homologação | Sem série não há número | **Sim:** P-AGT-03 e P-AGT-05 (o portal de homologação deve trazer a documentação) |
| F6 | Chave do contribuinte de teste guardada no servidor, cifrada, por empresa e NIF | Assina o documento e o pedido | **Sim:** chaves e NIFs de teste do portal; em produção, P-AGT-09 e J-09. **Cofre feito a 10/12/2026** (parte 1, `authentication.md` §4); falta carregar as chaves de teste do portal. **Tarefa de envio com o cofre a 11/12/2026** (parte 2) |
| F7 | Correcção de um rejeitado (documento novo com `documentStatus C` e `rejectedDocumentNo`) a partir da interface | Passo do plano de homologação (`testing.md` 6) | Não. **Feito a 08/12/2026** (decisões D1 a D3) |
| F8 | `consultarFactura` e reconciliação diária com `listarFacturas` | Passo do plano de homologação; documentos sem estado final | **`consultarFactura` feito a 10/12/2026** (parte 1) e **`listarFacturas` a 14/12/2026** (parte 2). Por confirmar no ensaio: a assinatura da página (I-28) e o caminho com `/ws/` (I-02), P-AGT-03 e P-AGT-05 |
| F9 | Secção «Informação fiscal» no detalhe do documento (estado, `requestID`, mensagens oficiais, histórico), sem dados técnicos nem assinaturas | `architecture.md` §6 | Não |
| F10 | Guia do ensaio em homologação e pasta de evidências sem segredos (`docs/compliance/homologacao/`) | `testing.md` 7 | Não. **Feito a 08/12/2026** (`docs/compliance/homologacao/`) |
| F11 | Configuração de homologação: hoje `loadAgtConfig` exige `AGT_SOFTWARE_VALIDATION_NUMBER` fora de `mock`, mas esse número só vem com a certificação | Pode impedir o arranque em homologação | **Sim:** ver no portal o que se usa em testes; não se inventa um valor. Pergunta preparada a 12/12/2026, por enviar (`registo-portal-parceiro.md` §6, ponto 2) |

## B. Análise legal e fiscal

- **Requisito técnico oficial:** o fluxo das APIs (registo, estado, consulta, séries, assinaturas, 30 documentos, E46) está na documentação web v1 e v2 (`technical-analysis.md`, `v2-diferencas.md`).
- **Indicação da AGT (07/12/2026, resposta assinada «IA»):** a certificação faz-se pelas APIs em homologação. É orientação, não decisão formal (`2026-12-07-agt-produtores.md`).
- **Decisão interna de arquitectura:** tabelas, tarefas, guarda das chaves e interface (F1 a F4, F7, F9, F10).
- **Questões a esclarecer:** P-AGT-01, 02, 03, 05, 08, 09, 11, 12, 14, 16, 17 e 18, e o `softwareValidationNumber` em testes (F11). A primeira coisa a fazer com o acesso ao portal de homologação é ler a documentação de lá e ver quais fecham.
- **Impacto no cálculo fiscal:** nenhum. Os totais continuam a vir do Fiscal Engine; nenhuma regra é activada; o teste de equivalência continua obrigatório.

## C. Segurança e impacto

- **Produção:** fica como está. `AGT_ENVIRONMENT=disabled` no servidor e a emissão fiscal bloqueada. Os ensaios correm **no Mac do responsável**, com a base local e as credenciais de homologação, nunca com as de produção (`INSTRUCOES_OBRIGATORIAS.md` §9).
- **Chaves:** a do software de testes fica no Mac (`registo-portal-parceiro.md` §3); a do contribuinte de teste só no servidor de desenvolvimento, cifrada. Nada no Git, no frontend, em logs ou no Sentry.
- **Base de dados:** F1 é uma migração **nova e só aditiva** (tabelas novas, sem mexer em dados). Mesmo assim, é uma alteração à base e precisa de revisão e autorização (§8).
- **Numeração e imutabilidade:** F4 usa o `allocateAgtNumber` e os triggers de 04/12/2026, já testados com 10 emissões em simultâneo.
- **Isolamento entre empresas:** cada submissão leva uma só empresa e um só NIF; a suite de acesso cruzado ganha casos para as tabelas novas.
- **Funcionalidades existentes:** pró-formas, rascunhos, recibos, relatórios e PDF não mudam.

## D. Plano (por ordem, cada passo com testes)

Primeiro o que **não depende da AGT**, testado com `mock` e fixtures identificadas, para que, quando as credenciais chegarem, falte pouco mais do que configuração:

1. **F1:** migração das submissões e do histórico, repositório e testes de isolamento e de só acrescentar. *Precisa de autorização (base de dados).*
2. **F2 e F3:** tarefas de submissão e de consulta de estado no `instrumentation-node.ts`, desligadas quando `AGT_ENVIRONMENT=disabled` (ligadas a 11/12/2026, só com `AGT_WORKER_ENABLED=true` e em homologação). Testes: idempotência, reenvio com o mesmo UUID, dois trabalhadores ao mesmo tempo, retomar depois de reiniciar, desistência.
3. **F4:** emissão ligada à série em `homologation`, só para as empresas do ensaio; produção sem alteração. Testes: a produção continua bloqueada, o número sai da série, nada sai para a rede. Feito a 07/12/2026; o `mock` ficou de fora porque não tem séries verdadeiras.
4. **F9 e F7:** «Informação fiscal» no detalhe e correcção de um rejeitado. Testes e2e na base descartável (o `mock` não tem séries). F9 e F7 feitos a 08/12/2026.
5. **F10:** guia do ensaio e modelo das evidências. Feito a 08/12/2026: `docs/compliance/homologacao/README.md` (o que nunca entra na pasta e o comando que o verifica, onde corre o ensaio, pré-requisitos com o estado, passos E1 a E10 com o que se confirma e que P-AGT podem fechar) e `modelo-evidencia.md`. O ensaio não começou.

Depois, **com o acesso ao portal de homologação**:

6. Ler a documentação do portal, actualizar `REGISTO_DE_CONFORMIDADE.md` e ajustar `payloads.ts` e os caminhos (P-AGT-03, 05, 12, F11).
7. **F5 e F6:** séries e chave do contribuinte de teste.
8. Ensaio pela ordem de `testing.md` 6: `listarSeries`, `solicitarSerie`, uma factura, `obterEstado` até ao fim, `consultarFactura`, um rejeitado corrigido, um lote de 30, erros forçados. Cada passo com evidência.
9. **F8:** reconciliação.

**Critérios de aceitação:** lint, typecheck, `npm test` e as suites de integração e e2e a passar; produção com a AGT desligada (verificado); nenhuma regra fiscal activada; equivalência fiscal a passar.

**Riscos:**
- Construir antes de ler a documentação do portal pode obrigar a refazer partes. Fica contido porque tudo o que é incerto (campos assinados, caminhos, `typ`) já é configurável e os passos 1 a 5 não dependem disso.
- A resposta «IA» pode não reflectir o procedimento formal.

## E. Decisões do responsável

- **D1 (revê a decisão de 05/11/2026):** a Fase 9 passa a correr **em homologação antes da certificação**, só no Mac e com credenciais de teste, e a produção continua desligada até haver certificação.
- **D2:** autorizar a migração F1 (tabelas novas, só aditiva) quando chegar o passo 1.
- **D3:** começar já os passos 1 a 5 (sem a AGT) ou esperar pelo acesso ao portal e começar pelo passo 6.
