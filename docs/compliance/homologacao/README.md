# Ensaio de homologação na AGT: guia e evidências

> Escrito a 08/12/2026 (F10 de `docs/agt/plano-homologacao.md`, passo 5 da ordem). **Estado real: o ensaio não começou.** Nada aqui foi executado contra a AGT, nenhuma evidência existe ainda e isto não é homologação nem certificação.
>
> Fontes: `docs/agt/testing.md` §6 e §7 (ordem do ensaio e guarda das evidências), `docs/agt/plano-homologacao.md` (o que existe e o que falta), `docs/agt/status-polling.md` (`resultCode`), `docs/agt/registo-portal-parceiro.md` (portal e chaves), `INSTRUCOES_OBRIGATORIAS.md` §9 (nunca produção nos testes), `docs/compliance/REGISTO_DE_CONFORMIDADE.md` (P-AGT).

Este guia diz, para cada passo do ensaio, o que se faz, o que se confirma, o que se guarda como prova e que questão P-AGT o passo pode fechar. As provas ficam em `ensaios/`, uma pasta por passo, com o registo preenchido a partir de [`modelo-evidencia.md`](modelo-evidencia.md).

## 1. O que nunca entra nesta pasta

Nada disto vai para o Git, nem cortado, nem numa captura de ecrã:

- o utilizador e a senha da AGT (`AGT_USERNAME`, `AGT_PASSWORD`) e o cabeçalho `Authorization` de qualquer pedido;
- chaves privadas: a do software (`AGT_SOFTWARE_PRIVATE_KEY_PATH`) e a do contribuinte de teste, em qualquer formato (PEM, JWK, PKCS#12);
- o conteúdo do `.env.local` ou de qualquer ficheiro de segredos;
- senhas do Portal do Contribuinte ou do Portal do Parceiro, códigos de confirmação e cookies;
- credenciais, URLs ou dados do ambiente de **produção** da AGT;
- dados de clientes reais. No ensaio só se usam clientes fictícios e os NIF de teste que a AGT der.

**Pode entrar**, porque não é segredo e é o que prova o ensaio:

- o corpo do pedido tal como saiu, com as assinaturas JWS: verificam-se com a chave pública e não permitem assinar nada;
- a resposta da AGT tal como veio, com o `requestID`, o `resultCode`, os estados e os erros oficiais;
- o `submissionUUID`, as datas, o ambiente e a versão do VN INVOICE (commit);
- a chave **pública** do software;
- capturas do portal de homologação e da aplicação, sem senhas nem dados pessoais à vista.

Antes de cada commit, na raiz do projecto, este comando não pode mostrar nenhum ficheiro:

```bash
grep -rIlE -- "-----BEGIN [A-Z ]*PRIVATE KEY|[Aa]uthorization\"? *:|Basic [A-Za-z0-9+/=]{12,}|AGT_PASSWORD|AGT_USERNAME|\"d\" *: *\"" docs/compliance/homologacao/ensaios
```

O `"d":` apanha a parte privada de uma chave em JWK. Se o comando mostrar um ficheiro, ele sai do commit e corrige-se antes de continuar. O `.gitignore` do projecto já recusa `*.pem`, `*.key`, `.env*` e `secrets/`, mas não apanha segredos colados dentro de um `.json` ou de um `.md`.

## 2. Onde corre o ensaio

- **No Mac do responsável, com a base local.** Nunca no servidor de produção, nunca contra a base de produção (D-41, `INSTRUCOES_OBRIGATORIAS.md` §9).
- `AGT_ENVIRONMENT=homologation`, com as credenciais de homologação. `AGT_ALLOW_PRODUCTION` fica por definir.
- `AGT_TRIAL_TENANT_IDS` só com o id da empresa de ensaio. A emissão com número da AGT só abre para essa empresa e nunca com `NODE_ENV=production` (`src/modules/agt/emission/issue-mode.ts`).
- A empresa de ensaio tem o NIF de teste da AGT, artigos do catálogo com código, unidade e tipo de operação, e clientes fictícios. Usa as regras fiscais que o catálogo tiver activas; **nenhuma regra se activa para o ensaio**.
- Anota-se o commit em uso (`git rev-parse --short HEAD`): entra em cada registo.

## 3. O que falta antes de começar

| Pré-requisito | Depende de | Estado a 08/12/2026 |
|---|---|---|
| Acesso ao Portal do Parceiro de homologação (`portaldoparceiro.hml.minfin.gov.ao`) e à documentação de lá | AGT | Pendente |
| Credenciais de homologação (utilizador e senha) | AGT | Pendente |
| Par de chaves do software de testes, com a pública registada no portal | Responsável, `registo-portal-parceiro.md` §3 e §9 | Par gerado a 08/12/2026; falta registar a pública no portal de homologação |
| `softwareValidationNumber` em testes: hoje `loadAgtConfig` exige-o fora de `mock` (F11) | AGT | Pendente; não se inventa um valor |
| Contribuinte de teste: NIF e chave (P-AGT-09) | AGT | Pendente |
| Chave do contribuinte guardada no servidor de desenvolvimento, cifrada (F6) | Código, depois da chave | Por fazer |
| Pedido e listagem de séries (F5) | Código, depois da documentação do portal (P-AGT-03, P-AGT-05) | Por fazer |
| Tarefa de submissão ligada ao arranque, só em homologação e só para as empresas do ensaio | Código, com o F6 | Por fazer |
| `consultarFactura` e reconciliação (F8) | Código; `listarFacturas` depende de P-AGT-03 e P-AGT-05 | Por fazer |
| Forma de enviar pedidos deliberadamente errados, só em homologação, para os erros forçados (E9) | Decisão depois de ler a documentação do portal | Por decidir |

A primeira coisa a fazer com o acesso ao portal é ler a documentação de lá, actualizar o `REGISTO_DE_CONFORMIDADE.md` e ver quais P-AGT fecham (plano, passo 6).

## 4. Os passos

A ordem é a de `docs/agt/testing.md` §6. Um passo só começa quando o anterior tem a evidência guardada. Os valores de `resultCode` são os da documentação (0, 1 e 2 concluído; 7 consulta prematura; 8 em curso; 9 cancelado, `status-polling.md`).

| Passo | O que se faz | O que se confirma | Pode fechar | Precisa de |
|---|---|---|---|---|
| E1 `listarSeries` | Listar as séries do contribuinte de teste | Resposta 200 com a lista (vazia ou não), sem erro de assinatura nem de autenticação | P-AGT-01, P-AGT-02, P-AGT-04 (para este serviço) | Credenciais, chaves, F11 |
| E2 `solicitarSerie` | Pedir uma série FT do ano, estabelecimento «SEDE» | Série guardada com o código, o intervalo e a quantidade que vieram; aparece depois no `listarSeries` | P-AGT-03, P-AGT-05 | F5 |
| E3 `registarFactura` com um documento | Emitir na aplicação uma factura simples (um cliente fictício, um artigo, IVA conforme o catálogo) | Resposta 200 com `requestID`; o documento passa a «Submetido» na «Informação fiscal» | P-AGT-03, P-AGT-06, P-AGT-12, P-AGT-16, P-AGT-17 | F5, F6, tarefa ligada |
| E4 `obterEstado` até ao fim | Deixar a tarefa consultar o estado | `resultCode` final e `documentStatus` do documento; registar quanto tempo levou e se houve 7, E97 ou E98 | P-AGT-08, P-AGT-11 | E3 |
| E5 `consultarFactura` | Consultar o documento validado | O que a AGT guardou coincide com o que a aplicação enviou (número, data, totais) | P-AGT-16 | F8 |
| E6 Rejeitado e correcção | Um documento rejeitado e a correcção com o botão «Corrigir com um documento novo» (F7) | O rejeitado fica com o número queimado; a correcção sai com outro número, `documentStatus` C e `rejectedDocumentNo`, e é validada | P-AGT-19 | E3, E4 e um rejeitado (vem do E9 ou de um caso real do ensaio) |
| E7 Nota de crédito | Nota de crédito sobre a factura validada no E3 | `referenceInfo` aceite; arredondamento do `creditAmount` (I-29) | P-AGT-17 | E3, E4 |
| E8 Lote de 30 | 30 documentos da mesma empresa e NIF num só pedido | Um pedido com 30, um `requestID`; o 31.º vai num pedido seguinte | P-AGT-12 | E3, E4 |
| E9 Erros forçados | Pedidos com erros escolhidos: E04, E12, E22 e assinatura inválida | Cada erro vem com o código e a descrição oficiais e a aplicação mostra-o tal como veio; o documento fica `rejected` quando a AGT o diz | P-AGT-11 | Forma de enviar pedidos errados (secção 3) |
| E10 Reconciliação | `listarFacturas` das emitidas e `consultarFactura` dos documentos sem estado final | Nenhum documento fica sem estado final sem explicação | P-AGT-03, P-AGT-05 | F8 |

Em cada passo, se a AGT responder algo que o código não espera, **pára-se**. Guarda-se a evidência, regista-se a diferença no `REGISTO_DE_CONFORMIDADE.md` e corrige-se o código com testes antes de repetir. Nunca se acerta um valor à mão para fazer passar um passo.

## 5. Como guardar a evidência

Cada passo (e cada repetição) tem a sua pasta em `ensaios/`:

```
ensaios/AAAA-MM-DD-E<n>-<serviço>/
  registo.md        (a partir de modelo-evidencia.md)
  pedido.json       (corpo enviado, sem cabeçalhos)
  resposta.json     (corpo recebido)
  captura-*.png     (opcional, sem senhas nem dados pessoais)
```

O pedido e a resposta copiam-se da base local: a tarefa guarda cada troca, só com o corpo, sem cabeçalhos, na tabela `agt_submission_event` (colunas `request_body`, `response_body`, `http_status` e `created_at`). Os pedidos de séries ficam em `agt_series_request`. Não se reescreve nem se formata o pedido: as assinaturas valem para o texto exacto que saiu.

Um passo que falhou também se guarda, com o resultado «falhou» e o motivo. Uma evidência guardada não se apaga nem se edita: uma correcção é uma nota nova no fim do registo, com data.

## 6. Depois do ensaio

- Cada P-AGT fechado passa no `REGISTO_DE_CONFORMIDADE.md` a CONFIRMADO, com a pasta do ensaio como fonte.
- O resumo do ensaio (passos, datas, resultados, pastas) acrescenta-se aqui, numa secção nova.
- A configuração de produção (`AGT_ALLOW_PRODUCTION=true`) só com a aprovação oficial da AGT por escrito (`testing.md` §6, passo 8) e com autorização do responsável.
