# Brevo: plano de implementação (D-10)

> Estado a 04/12/2026: **B1 aprovada pelo responsável e construída, desligada** (`BREVO_ENABLED=false`, nenhum pedido sai para a Brevo). Por rever antes de entrar na `main`. B2 e B3 por fazer. Conta, domínio e remetente prontos. O envio fica desligado até à resposta do jurista (J-06) e à abertura ao público.
> Desenho geral: `docs/consolidacao/05-servicos-externos.md` §4 a §6. Decisão: D-10 em `00-indice-e-decisoes.md`.

## 1. O que já está feito

- **Conta:** criada pelo responsável a 04/12/2026, plano Free.
- **Domínio de envio:** `news.vninvoice.co.ao`, autenticado na Brevo (código Brevo, DKIM 1 e 2, DMARC). O transaccional continua no Resend, com a sua própria reputação.
- **Remetente:** `VN INVOICE <novidades@news.vninvoice.co.ao>`, verificado. As respostas vão para `suporte@vninvoice.co.ao`, indicado em cada envio.
- **Chave da API:** adiada. A Brevo apaga uma chave com 90 dias sem uso, por isso cria-se no dia de ligar.
- **Na app:** consentimentos «comercial» e «newsletter» por pessoa, com prova só de acrescentar (`consent_events`) e versão do texto (`src/modules/communications/domain/consent.ts`). Nada sai para a Brevo.

## 2. Regras que o código tem de cumprir

1. Só entra na Brevo quem tem o consentimento **comercial** em vigor (`effectiveConsents`). Um «sim» a um texto antigo conta como «não».
2. A app é a origem: as listas geram-se a partir da app, nunca se importam à mão.
3. Dados mínimos: email, primeiro nome, nome da empresa, plano e estado da subscrição. **Nada fiscal**, nem NIF, nem valores, nem documentos.
4. A saída num lado vale para todos: retirar o consentimento na app tira o contacto da Brevo; sair pelo link da Brevo grava o «não» na app.
5. Conta eliminada: o contacto sai da Brevo (J-04 diz o mínimo que fica).
6. Desligado, não há nenhuma chamada à rede, e o backoffice mostra o estado real.
7. A chave da API fica só no servidor, como Docker secret (`BREVO_API_KEY_FILE`), nunca no código, no frontend nem nos logs.

## 3. Etapas

### B1. Construir desligado (pode começar já)

1. **Ler a documentação oficial da Brevo** da API v3 (contactos, atributos, listas, eventos e webhooks). Registar no doc. 05 §4 o que se confirma, sobretudo **como se autentica um webhook** da Brevo. Não se escreve código sobre o que não estiver documentado.
2. **Configuração:** `BREVO_ENABLED`, `BREVO_API_KEY_FILE`, o identificador da lista de contactos comerciais e o segredo do webhook. Validados no arranque e recusados em falta quando ligado.
3. **Interface** `MarketingContacts` em `src/modules/communications/marketing/`:
   - criar ou actualizar um contacto;
   - tirar um contacto;
   - registar um evento.
   Três implementações: Brevo real, falsa para os testes, e desligada.
4. **Fila de sincronização** na base de dados, como a `email_outbox`:
   - uma linha por mudança, com chave de idempotência e novas tentativas;
   - nada se envia dentro da transacção de negócio.
   - Entram na fila: consentimento dado ou retirado, `trial_started`, `plan_purchased`, `subscription_expired` e conta eliminada. Cada linha confere o consentimento outra vez antes de sair.
5. **Webhook de entrada** (`/api/webhooks/brevo`): só descadastramento e queixa. Grava o «não» como `consent_event` com uma origem nova, `brevo_webhook`. É idempotente.
6. **Registo de comunicações:** cada sincronização e cada campanha ficam registadas, com finalidade, ferramenta e data.
7. **Backoffice:** cartão com o estado (desligado, ligado, último envio e erros), sem dados pessoais.
8. **Testes que bloqueiam a conclusão:**
   - sem consentimento, um contacto nunca chega à Brevo;
   - retirar o consentimento tira o contacto; sair pela Brevo grava o «não» na app;
   - a mesma mudança duas vezes dá uma só chamada;
   - o que vai para a Brevo não tem dados fiscais;
   - um webhook sem autenticação válida é recusado;
   - desligado, 0 chamadas à rede.

#### O que ficou feito na B1 (04/12/2026)

- **Documentação da Brevo:** o que se confirmou, com os endereços, está no doc. 05 §4. A Brevo não assina os webhooks; dos três meios que documenta, usa-se o cabeçalho próprio com o segredo, comparado em tempo constante.
- **Código:** `src/modules/communications/marketing/` (domínio puro em `domain/`; configuração; cliente da Brevo; implementações falsa e desligada; fila; webhook). Ligação ao servidor em `src/lib/server/marketing.ts`; rota em `src/app/api/webhooks/brevo/route.ts`; cartão «Brevo (comercial)» na Monitorização do backoffice.
- **Base de dados:** migração só de acrescentar `20261204130000_marketing_sync` (tabelas `marketing_sync_outbox` e `communication_log`, esta só de acrescentar por trigger). O registo de comunicações ficou numa tabela própria, como pede o doc. 05 §6, em vez da auditoria, que serve para operações sensíveis da empresa e da plataforma.
- **Dados enviados:** email, primeiro nome, nome da empresa, plano (código do nível ou `TRIAL`) e estado da subscrição. A Brevo identifica o contacto pelo email; o id interno da pessoa não sai.
- **Retirar o consentimento, sair pela Brevo ou eliminar a conta:** o contacto é apagado da Brevo pelo endereço com que lá ficou; depois disso, o endereço deixa de ficar guardado na fila.
- **Conta eliminada:** a função existe (`enqueueAccountDeleted`) mas ainda ninguém a chama, porque a eliminação de contas espera por J-04.
- **Testes:** `tests/communications/marketing.test.ts` e `tests/integration/marketing-sync.int.ts` (os seis testes do passo 8, com um espião da rede).

### B2. Ligar (depois de J-06 e da abertura ao público)

1. O responsável aprova os textos das primeiras campanhas e automações.
2. Criar a chave da API, restrita a Contactos e Webhooks. O responsável copia-a para o servidor.
3. Activar na Brevo o bloqueio de IPs não autorizados, com o IP do servidor.
4. Configurar o webhook de saída na Brevo (tipo `marketing`, eventos `unsubscribed` e `spam`, sem `batched`) para `<BETTER_AUTH_URL>/api/webhooks/brevo`, com o cabeçalho próprio `x-vninvoice-webhook-secret` igual a `BREVO_WEBHOOK_SECRET`. Antes: criar os atributos `COMPANY_NAME`, `PLAN` e `SUBSCRIPTION_STATUS` (texto), confirmar `FIRSTNAME`, e criar a lista comercial (`BREVO_LIST_ID`). Depois: uma saída de ensaio confirma o nome do evento que chega.
5. `BREVO_ENABLED=true` e deploy.
6. Sincronização inicial dos contactos com consentimento comercial; conferir o número na Brevo.
7. Envio de ensaio para uma lista interna antes da primeira campanha real.

### B3. Automações (quando forem precisas)

- Conversão do trial (por exemplo, dia 3 «primeira factura» e dia 20 «planos») e reactivação de contas pausadas.
- Pedem o plano Standard (18 USD por mês, ou 16,17 USD por mês no anual, segundo a página de preços da Brevo a 04/12/2026) e textos aprovados pelo responsável.

## 4. Dependências e pendências

| Código | O que falta | Bloqueia |
|---|---|---|
| J-06 | Requisitos de recolha, prova e saída do consentimento para marketing | B2 |
| J-07 | Transferência de dados para a Brevo (UE) e lista de subcontratantes | B2 |
| J-08 | Política de privacidade com a Brevo | B2 |
| Abertura ao público | Decisão do responsável | B2 |
| Textos | Campanhas e automações aprovadas pelo responsável | B2 e B3 |

## 5. Decisões pedidas ao responsável

1. Aprovar o arranque da etapa B1, construída e desligada.
2. Que eventos entram primeiro na Brevo: a proposta é os quatro do doc. 05 §4.
