# AGT — Testes e homologação

> Testes locais ≠ homologação. Nada aqui foi executado contra servidores da AGT.

## Testes automatizados existentes (locais)
Executar: `node --test "tests/agt/*.test.ts"` (Node ≥ 23.6; sem dependências).

| Ficheiro | Cobre |
|---|---|
| `tests/agt/jws.test.ts` | Base64URL; estrutura JWS; `typ`; verificação; rejeição (chave errada, payload alterado, `alg: none`, formato); RSA < 2048 e não-RSA rejeitadas; chave privada nunca exposta; payloads oficiais. |
| `tests/agt/canonical-json.test.ts` | Serialização compacta, ordem, números, UTF-8, rejeição de valores não serializáveis, determinismo. |
| `tests/agt/qr-code.test.ts` | QR dos documentos impressos: endereço do quiosque com %20, PNG 350×350, correcção M, um segmento Byte em UTF-8, versão mínima (a 4 documentada não leva o endereço, I-32), o mesmo QR para o mesmo documento, recusa sem NIF ou número, logótipo abaixo de 20% e presente no repositório. |
| `tests/agt/workflow.test.ts` | Configuração (disabled por omissão, produção bloqueada, homologação ≠ produção, redacção de segredos); Basic Auth (exemplo oficial); estados e E46; `resultCode`; backoff; séries (janela, intervalo, titularidade); erros (dois formatos); mapeamento (tipos, `documentNo`, QR, números exactos, 999999999, validações); pedidos assinados verificáveis; limite de 30; isolamento de chaves entre empresas. |

Fixtures: chaves RSA geradas no momento do teste; NIF `000000000/000000001`; séries `TESTE…`; taxa fictícia de 10% identificada como tal.

Desde 07/12/2026 (D-41, `plano-homologacao.md` passos 1 e 2):

| Ficheiro | Cobre |
|---|---|
| `tests/agt/submission-outcomes.test.ts` | Decisões depois de um envio (recebido, pedido repetido com o `requestID` original, recusa 400/422, repetir, abrandar, desistir, parar por configuração com 401, 403, 404, E08, E39, E40 e E94 sem limite de tentativas) e de uma consulta (final documento a documento, 7, 8, E96, E97, E98, 429, 9, desconhecido); E09 fica para a reconciliação; erros de cada documento. |
| `tests/agt/submission-release.test.ts` | «Voltar a enviar»: só pedidos abandonados sem requestID, só documentos à espera e não libertados, e só com uma consulta E93 posterior ao abandono e das últimas 24 horas. |
| `tests/integration/agt-submissions.int.ts` | Base de testes com uma AGT falsa no teste: percurso completo assinado, 31 documentos em dois pedidos, empresas e NIFs separados, reenvio com o mesmo UUID e corpo, recusa, cancelamento, E09, desistência, duas tarefas ao mesmo tempo, reserva caída, isolamento entre empresas e guardas da base. Desde o F4 parte 1, também o pedido feito com a conversão verdadeira e um documento por converter que não prende os outros. Desde o F6, a tarefa montada como no arranque assina com a chave do cofre e deixa à espera a empresa sem chave. |
| `tests/agt/worker-startup.test.ts` | Arranque da tarefa (F6 parte 2): só nasce com o interruptor, em homologação, fora de produção, com empresas do ensaio e chave-mestra; motivos sem segredos; o mesmo motivo no log uma vez por hora; voltas sem sobreposição. |
| `tests/agt/from-stored-document.test.ts` | Conversão de um documento guardado (F4 parte 1): IVA 14% com NOR, isenção com motivo, desconto, consumidor final, nota de crédito com a referência da origem, factura global com a data da operação, e as recusas (P-AGT-17, I-29, linha sem código, unidade ou tipo, regra sem código oficial, tipos e casos fora desta versão). |
| `e2e/operation-type.spec.ts` | Tipo de operação no formulário do artigo (sugestão, troca de unidade, gravação) e na linha escrita à mão do editor. |
| `tests/agt/issue-mode.test.ts` | Emissão com número da AGT (F4 parte 2): quando abre (homologação, empresa do ensaio, nunca com `NODE_ENV=production`, nunca em `mock`), bloqueios com e sem a emissão aberta, número da AGT no documento e no histórico, validações do editor. |
| `tests/integration/agt-issue.int.ts` | Base de testes com séries de teste escritas à mão: número e colunas AGT gravados com o PDF, bloqueio sem a emissão aberta, documento que não converte não gasta número, série automática (sem série, série de produção, várias livres, esgotada), cinco emissões em simultâneo, nota de crédito com a referência ao número AGT da factura. Nenhum pedido sai para a rede. |
| `tests/agt/fiscal-info.test.ts` | «Informação fiscal» (F9): sem número da AGT não aparece; documento por enviar; rejeitado com pedidos do mais recente para o mais antigo, erros oficiais intactos e histórico resumido; nunca passa o corpo assinado, assinaturas ou respostas em bruto; limite de 20 trocas. |
| `tests/integration/agt-submissions.int.ts` (F9) | Leituras da «Informação fiscal» e dos estados da lista depois de um pedido com um válido e um rejeitado; outra empresa não vê nada, nem pelo id; documento sem série da AGT. |
| `e2e/fiscal-info.spec.ts` | Etiqueta da AGT na lista e cartão no detalhe (rejeitado com o erro oficial e o pedido; por enviar), com uma série e um pedido de teste escritos na base descartável dos e2e. F7: fora do ensaio não há botão «Corrigir»; notas de crédito e de débito desligadas no rejeitado (D3); rascunho de correcção ligado nos dois sentidos. |
| `tests/agt/correction.test.ts` | Correcção de um rejeitado (F7): rascunho novo ligado nos dois sentidos sem mudar o rejeitado, recusas (rascunho, pró-forma, segundo pedido, sem número da AGT), duplicação sem a ligação, efeito da emissão, `documentStatus` C com `rejectedDocumentNo` ou recusa, e quando aparece o botão. |
| `tests/integration/agt-correction.int.ts` | Base de testes com séries de teste: percurso até à correcção numerada e convertida com C; o `document_guard` recusa corrigir um documento não rejeitado, de outro tipo ou de outra empresa, uma segunda correcção (também em simultâneo), uma série de produção e mudar a ligação depois de numerada; D1 e D3 no servidor. Nenhum pedido sai para a rede. |

## Por implementar
menções da AGT no PDF (o QR está feito e testado; falta lê-lo no ensaio), chaves de teste carregadas no cofre (F6, o cofre e a ligação da tarefa ao arranque estão feitos), reconciliação contra a AGT verdadeira (F8: a consulta com `consultarFactura` e a lista com `listarFacturas` estão feitas e testadas com uma AGT falsa em `tests/agt/consult.test.ts`, `tests/agt/document-list.test.ts` e `tests/integration/agt-submissions.int.ts`), SAF-T.

## Plano de homologação
1. Pedir credenciais Basic Auth (email oficial) — **responsável do projecto**.
2. Gerar o par de chaves do software (homologação) e registar a pública no Portal do Parceiro de homologação.
3. Obter `softwareValidationNumber` / processo de certificação (P-AGT-10).
4. Obter uma conta de contribuinte de testes e a sua chave (P-AGT-09); registar estabelecimento ou usar "SEDE". A chave carrega-se no backoffice, na ficha da empresa do ensaio, secção «Chave AGT» (F6, `authentication.md` §4), com `AGT_KEY_ENCRYPTION_KEY` definida. A tarefa de envio só começa com `AGT_WORKER_ENABLED=true` e o servidor reiniciado.
5. Esclarecer P-AGT-01 a P-AGT-08 por escrito; ajustar `payloads.ts`/configuração.
6. Em homologação: `listarSeries` → `solicitarSerie` → `registarFactura` (1 documento) → `obterEstado` até final → `consultarFactura` → caso rejeitado e correcção com `documentStatus C` → lote de 30 → erros forçados (E04, E12, E22, assinatura inválida).
7. Guardar evidências (pedido sem segredos, resposta, data) em `docs/compliance/homologacao/`. Guia do ensaio, regras do que nunca entra e modelo do registo: `docs/compliance/homologacao/README.md` e `modelo-evidencia.md` (F10, 08/12/2026).
8. Só com aprovação oficial: configurar produção (`AGT_ALLOW_PRODUCTION=true`).

**Estado real: não iniciado.** O que existe, o que falta e a ordem proposta depois da resposta da AGT de 07/12/2026: `plano-homologacao.md`.
