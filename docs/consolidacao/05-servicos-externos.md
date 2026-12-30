# 05 · Integração dos serviços externos

> 01/11/2026 · Proposta técnica. Nenhuma conta foi criada nem nenhuma chave configurada nesta etapa. Cada integração entra desligada (`*_ENABLED=false`) e só se liga em homologação interna, com testes.
> Regra comum: **nada se simula como funcional.** Sem chave ou com o serviço em falha, a app mostra o estado real.

## 1. Resend (transaccional)

| Item | Proposta |
|---|---|
| Domínio de envio | `mail.vninvoice.co.ao` (subdomínio próprio, para isolar a reputação), com SPF, DKIM e DMARC na Interweb |
| Região de envio | `eu-west-1` (Irlanda). **Nota:** os dados de conta e os registos ficam nos EUA, segundo a documentação do Resend → J-07 |
| Interface | `EmailSender.send({ template, to, data, idempotencyKey })` em `src/modules/communications` |
| Modelos | Verificação, recuperação, aviso de senha alterada, convite, avisos de trial (15/7/3/1), referência de pagamento, pagamento confirmado, subscrição a expirar ou expirada, documento enviado ao cliente |
| Fiabilidade | Fila na base de dados (`email_outbox`) com novas tentativas e chave de idempotência; nada se envia dentro da transacção de negócio. **Feito 03/11/2026:** envio imediato e, se falhar, até 5 tentativas (1, 5, 15 e 60 min) feitas por um processador no servidor a cada 60 s (`EMAIL_OUTBOX_WORKER=false` desliga-o). Desiste quando o link já expirou (verificação e nova senha 1 h, convite 7 dias) ou numa recusa definitiva do Resend. Depois do envio ou da desistência, o assunto e o corpo (com o link) são apagados; fica o tipo, o destinatário, o estado e o id do Resend
| Documentos aos clientes (03/11/2026) | Botão «Enviar por email» nos documentos emitidos (permissão `invoice:send`). A mensagem entra na mesma fila (tipo `document`, válida 7 dias) com o **PDF original** anexado: a fila guarda só a referência (`attachment_pdf_id`, chave estrangeira para `document_pdf`) e confere o SHA-256 antes de enviar. Responder vai para o email da empresa (`reply_to`). Máximo 5 envios por documento e hora; auditoria `document.emailed` com o destinatário em hash; evento «Enviado» no histórico. Texto neutro, sem afirmar validação pela AGT |
| Registo | `communication_log`: tipo, modelo, destinatário (com hash em relatórios), estado devolvido, data. Sem o corpo completo de documentos |
| Webhooks | Bounce e queixa → marcam o endereço e suspendem os envios não essenciais |
| Segredos | `RESEND_API_KEY` só no servidor |

## 2. Cloudflare Turnstile

| Item | Proposta |
|---|---|
| Onde | Registo, login, pedido de recuperação (via plugin `captcha` do Better Auth); formulários públicos (contacto, pedido Enterprise) com validação própria |
| Validação | Sempre no servidor: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` com `secret` e `response` |
| Regras oficiais | Token válido 300 s e de **uso único**. Verificar `hostname` (e `action`, se usada). Opcional: `remoteip` e `idempotency_key` |
| Segredos | `TURNSTILE_SECRET_KEY` só no servidor; a *site key* é pública |
| Testes | Validação simulada nos testes automáticos (identificada como teste); chaves de teste oficiais da Cloudflare em desenvolvimento |
| Estado (03/11/2026) | Implementado no registo, login e nova senha, **desligado por omissão** (`TURNSTILE_ENABLED`). Widget de produção «VN INVOICE produção» criado na Cloudflare (D-16); chave secreta rodada; as chaves vão só para os segredos do servidor de produção, copiadas pelo responsável (procedimento em `docs/infra/segredos-producao.md`; a app lê `TURNSTILE_SECRET_KEY_FILE`). A CSP autoriza `https://challenges.cloudflare.com` em `script-src` e `frame-src`, como pede a documentação da Cloudflare. Os testes de integração enviam o token de teste oficial `XXXX.DUMMY.TOKEN.XXXX`. Em desenvolvimento (desde 03/11/2026) está ligado com as chaves de teste oficiais da Cloudflare (`1x00000000000000000000AA` e `1x0000000000000000000000000000000AA`, passam sempre; a app recusa-as em produção); a chave secreta real não fica no `.env.local`. Os e2e correm com o widget a sério: esperam pelo token antes de enviar e provam que o servidor recusa um login sem token (400). O widget é removido com o elemento (ref com limpeza do React 19), porque os formulários trocam os campos por um aviso sem desmontar |

## 3. Chatwoot (suporte)

| Item | Proposta |
|---|---|
| Alojamento | Servidor auxiliar (mínimo oficial: 4 GB RAM, 4 núcleos recomendados, Redis ≥ 7, Postgres próprio) **ou** Chatwoot Cloud (D-05) |
| Canais | Widget na app e no site; caixa de email `suporte@vninvoice.co.ao`; WhatsApp Business (exige conta Meta Business e número próprio; a confirmar ao configurar) |
| Identidade | O widget recebe um identificador interno do utilizador e o nome, com verificação de identidade HMAC do lado do servidor, para ninguém se fazer passar por outro cliente |
| Atributos enviados | ID interno da empresa, nome da empresa, plano, estado da subscrição, papel do utilizador. **Nunca** dados de documentos, NIF de clientes finais, chaves ou tokens |
| Ligação ao backoffice | Leitura de relatórios e do estado da conta pela API (token só no servidor); ligação para a conversa a partir da ficha da empresa |
| Equipas e regras de distribuição | Geridas no Chatwoot. Não se duplicam no backoffice |
| Estado (03/11/2026) | **Desenvolvimento:** Chatwoot 4.19.1 edição comunitária em Docker (`compose.chatwoot.yaml`, a partir do `docker-compose.production.yaml` oficial), em 127.0.0.1:3100, Postgres (pgvector pg16) e Redis 7 próprios sem portas abertas, registo público desligado (`ENABLE_ACCOUNT_SIGNUP=false`), telemetria desligada. Segredos gerados por `npm run support:setup` em `.env.chatwoot.local` (ignorado pelo Git). Conta de administrador criada pelo responsável na página de instalação. **Na app:** página «Ajuda e suporte» carrega o SDK (`/packs/js/sdk.js`) só com `CHATWOOT_ENABLED=true`; `setUser` com o id interno e `identifier_hash` (HMAC-SHA256 com a chave da caixa, calculado no servidor; `CHATWOOT_HMAC_SECRET` nunca vai ao browser); `setCustomAttributes` só com `empresa_id`, `empresa` e `papel`; `reset()` ao terminar a sessão. **Produção:** servidor auxiliar (D-05), HTTPS obrigatório (a configuração recusa http). Ficheiros preparados em `deploy/chatwoot/` (compose a partir do oficial, Caddy com HTTPS automático e WebSockets, `FORCE_SSL=true`, SMTP do Resend `smtp.resend.com:587` com chave própria, segredos em `./secrets/chatwoot.env` fora do Git) e procedimento em `docs/infra/chatwoot-producao.md`. A CSP da app autoriza a origem do Chatwoot (script, iframe, ligações) só quando ligado. Por fazer: o servidor auxiliar, o domínio do suporte (por decidir) e a ligação da caixa `suporte@` (caixa partilhada no Microsoft 365, criada a 07/12/2026, D-36). **Indicadores no backoffice (05/11/2026):** página Suporte, pela API de relatórios (`/api/v2/accounts/{id}/reports/summary` e `/reports/conversations`, `Authorization: Bearer`); unidades confirmadas no código do Chatwoot 4.19.1 (datas e tempos em segundos; só um administrador do Chatwoot lê relatórios). Precisa de `CHATWOOT_ACCOUNT_ID` e `CHATWOOT_REPORTS_TOKEN` (secreto, Docker secret em produção), de um utilizador administrador do Chatwoot criado só para isto. Ainda não ligado nem ensaiado contra o Chatwoot real |

## 4. Brevo (comercial)

| Item | Proposta |
|---|---|
| Uso | Campanhas promocionais; automações de conversão do trial (ex.: dia 3 «primeira factura», dia 20 «planos») e de reactivação de expirados |
| Contactos | Só contas com **consentimento comercial** registado na app |
| Sincronização | App → Brevo por eventos (`trial_started`, `plan_purchased`, `subscription_expired`, `consent_changed`). Brevo → app só por webhook de descadastramento ou queixa |
| Dados | Email, nome, empresa, plano, estado. Sem dados fiscais |
| Localização | UE (França, Alemanha, Bélgica), segundo a ajuda oficial; confirmar a lista de subcontratantes → J-07 |
| Decisão (04/12/2026) | D-10 aprovada: plano Free para os ensaios, Standard quando forem precisas automações. Código com `BREVO_ENABLED=false` até à resposta do jurista (J-06) e à abertura ao público |
| Conta (04/12/2026) | Criada pelo responsável. Remetente inicial `VN INVOICE` num endereço Gmail (a Brevo avisa que um domínio gratuito não serve para enviar): substituir por um endereço do subdomínio depois de autenticado. Domínio de envio `news.vninvoice.co.ao` acrescentado no modo manual, sem subdomínio de marca nos links. Registos a criar na Cloudflare, só DNS (sem proxy): TXT `news` com o código Brevo; CNAME `brevo1._domainkey.news` e `brevo2._domainkey.news` para os alvos DKIM indicados pela Brevo; TXT `_dmarc.news` com `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com`. **Registos criados pelo responsável e domínio autenticado a 04/12/2026** (os quatro registos conferidos pela Brevo; estado «Authenticated», sem marca nos links). Remetente `VN INVOICE <novidades@news.vninvoice.co.ao>` criado e verificado a 04/12/2026 (verificação automática pelo domínio autenticado, sem caixa de correio); as respostas vão para `suporte@vninvoice.co.ao`, indicado em cada envio. **Chave da API adiada por decisão do responsável (04/12/2026):** a Brevo apaga uma chave com 90 dias sem uso, por isso cria-se no dia de ligar, restrita (Contactos e Webhooks) e guardada só no servidor. Bloqueio de IPs não autorizados por activar nesse dia, com o IP do servidor |
| API v3 confirmada (04/12/2026, B1) | Documentação oficial lida a 04/12/2026; nenhum pedido feito à Brevo. Base `https://api.brevo.com/v3`, chave no cabeçalho `api-key`. **Criar ou actualizar contacto:** `POST /contacts` com `email`, `attributes` (nomes em maiúsculas, «têm de existir na conta»), `listIds`, `updateEnabled`; 201 quando cria, 204 quando actualiza um que já existe (https://developers.brevo.com/reference/create-contact, https://developers.brevo.com/docs/synchronise-contact-lists). **Tirar contacto:** `DELETE /contacts/{identifier}` com o email codificado e `identifierType=email_id`; 204 apagado, 404 não existe, 405 «não é permitido apagar um contacto de email registado» (https://developers.brevo.com/reference/delete-contact). **Actualizar:** `PUT /contacts/{identifier}`, com `emailBlacklisted` e `unlinkListIds` (https://developers.brevo.com/reference/update-contact); não usado no B1. **Atributos:** `POST /contacts/attributes/{categoria}/{nome}`, categoria `normal`, tipo `text` (https://developers.brevo.com/reference/create-attribute). **Eventos:** `POST /events` com `event_name` (letras, números, `-` e `_`) e `identifiers.email_id`; 204 (https://developers.brevo.com/reference/create-event); a página não diz se o plano Free os aceita |
| Webhook: autenticação (04/12/2026) | A Brevo **não assina** os avisos (nenhuma menção a assinatura ou HMAC). A página «Secure webhook calls» (https://developers.brevo.com/docs/secured-webhooks) documenta três formas: utilizador e senha no URL; um objecto `auth` com `type: "bearer"` e `token`, **sem dizer em que cabeçalho o token chega**; e cabeçalhos próprios (`headers`, pares `key`/`value`), «usados para autenticação». A página «Getting started» (https://developers.brevo.com/docs/how-to-use-webhooks) recomenda ainda aceitar só os IPs da Brevo (lista em https://help.brevo.com/hc/en-us/articles/15127404548498). **Decisão B1:** cabeçalho próprio `x-vninvoice-webhook-secret` com `BREVO_WEBHOOK_SECRET` (mínimo 32 caracteres), comparado em tempo constante; sem ele, 401. O «bearer» não foi usado por o cabeçalho não estar documentado. Por ser um segredo partilhado (não uma assinatura), o endereço só funciona por HTTPS e o segredo roda-se como os outros |
| Webhook: eventos (04/12/2026) | Tipo `marketing` em «Create a webhook»: `spam`, `opened`, `click`, `hardBounce`, `softBounce`, `unsubscribed`, `listAddition`, `delivered`, `contactUpdated`, `contactDeleted` (https://developers.brevo.com/reference/create-webhook). Os exemplos de «Marketing webhooks» trazem `event: "unsubscribe"` ou `"spam"` e `email` (https://developers.brevo.com/docs/marketing-webhooks). A app aceita `unsubscribe`, `unsubscribed` e `spam`; tudo o resto responde 200 e é ignorado (só o nome do evento vai para o log). Corpo em lista (`batched`) recusado: o formato não está documentado |
| B1 construída e desligada (04/12/2026) | Módulo `src/modules/communications/marketing/`: interface `MarketingContacts` (Brevo real, falsa, desligada), fila `marketing_sync_outbox` (chave de idempotência, até 5 tentativas a 1, 5, 15 e 60 min, linhas da mesma pessoa por ordem, consentimento conferido outra vez antes de cada envio, um contacto igual ao último enviado não sai outra vez), registo `communication_log` (só de acrescentar), webhook `/api/webhooks/brevo` (origem nova `brevo_webhook` nos `consent_events`) e cartão no backoffice (Monitorização). Sai só email, primeiro nome, nome da empresa, plano e estado da subscrição. Entram na fila: consentimento comercial dado ou retirado, `trial_started` (empresa criada), `plan_purchased` (pagamento confirmado), `subscription_expired` (pelas datas e pelo trial terminado por NIF repetido). Conta eliminada: preparado, sem chamador, porque a eliminação de contas ainda não existe (J-04). **`BREVO_ENABLED=false`: nenhum pedido sai** |
| Em aberto para a B2 | Criar na Brevo os atributos `COMPANY_NAME`, `PLAN` e `SUBSCRIPTION_STATUS` (texto) e confirmar que `FIRSTNAME` existe por omissão; criar a lista comercial e pôr o número em `BREVO_LIST_ID`; criar o webhook de marketing com o cabeçalho próprio e confirmar, com uma saída de ensaio, o nome exacto do evento que chega; confirmar se o plano Free aceita `POST /events`; decidir se a queixa de spam deve manter o contacto na lista de bloqueio da Brevo em vez de o apagar (hoje apaga-se, como na retirada do consentimento) |

## 5. Listmonk (newsletters)

| Item | Proposta |
|---|---|
| Uso | Newsletter de produto e listas editoriais (novidades, guias, alterações legais explicadas) |
| Alojamento | Servidor auxiliar, Postgres ≥ 12 próprio, Docker Compose oficial |
| Envio | O Listmonk envia por SMTP. Proposta: **SMTP do Brevo** como relay (um só fornecedor de envio de marketing, reputação separada do Resend). Alternativa: Amazon SES |
| Entrada | Depois do Brevo, quando houver newsletter regular (D-10). Até lá, a newsletter pode sair pelo Brevo |

### Fronteira Brevo / Listmonk (sem duplicação)

| Tipo de comunicação | Ferramenta | Base de consentimento |
|---|---|---|
| Necessária ao serviço (contas, segurança, subscrição, documentos) | Resend | Execução do contrato (sem opção de saída, mas mínima) |
| Comercial, promoções, automações de venda | Brevo | Consentimento «comercial» |
| Newsletter e conteúdos | Listmonk | Consentimento «newsletter» |

Um contacto só existe numa ferramenta de marketing se tiver o consentimento correspondente. **As listas são sempre geradas a partir da app**, nunca importadas à mão de outro lado.

## 6. Política central de consentimento e preferências

> As bases legais e as obrigações dependem do jurista (J-05 e J-06). A estrutura técnica é esta.

- **Origem única:** tabelas `communication_preferences` (por conta: comercial, newsletter) e `consent_events` (só de acrescentar).
  - Cada evento guarda: o quê, valor, origem (registo, página de preferências, link de saída, webhook), texto mostrado (versão), IP e data.
- **Recolha:** caixas **por marcar** no registo e na página de preferências, uma por finalidade. Dupla confirmação por email para a newsletter.
- **Página de preferências** na conta (e por link assinado nos emails), com um clique para sair de tudo o que é marketing.
- **Saída:**
  - link em todos os emails de marketing;
  - o webhook de qualquer ferramenta actualiza a app;
  - a app propaga às outras ferramentas;
  - lista de supressão central.
- **Registo de comunicações:** `communication_log` para tudo o que sai (Resend, Brevo, Listmonk), com finalidade, ferramenta, modelo ou campanha e data.
  - **Feito 04/12/2026 (Brevo, B1):** tabela `communication_log` só de acrescentar (trigger), uma linha por pedido à Brevo (contacto posto, tirado ou evento), enviado ou falhado, sem endereços nem conteúdo. O Resend e o Listmonk ainda não escrevem aqui.
  - **Webhook da Brevo (04/12/2026):** a saída pelo link ou a queixa grava o «não» comercial com a origem `brevo_webhook`, sem IP (o pedido vem da Brevo); a newsletter não muda.
- **Contas eliminadas:** saem de todas as ferramentas; fica só o mínimo exigido pela lei (J-04).

## 7. Sentry

| Item | Proposta |
|---|---|
| Alojamento | Cloud (o self-hosted pede 16 GB de RAM e 4 núcleos, segundo a doc. oficial); região UE se disponível (D-11) |
| SDK | `@sentry/nextjs` (cliente, servidor e edge), versão fixada na instalação |
| Privacidade | `sendDefaultPii: false`; `Sentry.setUser({ id })` só com o ID interno; `beforeSend` e `beforeSendTransaction` retiram cabeçalhos `authorization` e `cookie`, corpos de pedidos, query strings com tokens, emails, NIF e valores de documentos; limpeza também activa no lado do Sentry |
| Testes | Teste unitário do `beforeSend` com um evento que contém segredos de exemplo |
| Amostragem | Desempenho com amostragem baixa (ex.: 10%) para controlar o custo |

## 8. Umami

| Item | Proposta |
|---|---|
| Alojamento | Servidor auxiliar (Node ≥ 20.19, Postgres ≥ 12.14, imagem oficial) |
| Integração | Script no site e na app, em `stats.vninvoice.co.ao` (mesmo domínio, menos bloqueios) |
| Privacidade | Sem cookies; URLs da app normalizadas (sem IDs de documentos nem dados na query) |
| Eventos | Funil: visita → registo → email verificado → empresa criada → primeiro documento → plano comprado (só contagens) |
| Plausible | Não instalado. Só se a análise técnica mostrar uma vantagem concreta |

## 9. EasyPay (pagamento das subscrições)

> Decisão D-06 (01/11/2026): todos os pagamentos de subscrição são por referência Multicaixa da EasyPay. **Não há pagamento manual.**
> Fonte: documentação oficial AppyPay Payment Gateway (appypay.stoplight.io, API v2.0), lida a 01/11/2026. A EasyPay (Banco BCS) usa esta plataforma.

### Estado da conta (visto no portal a 01/11/2026, só leitura)
- Conta de comerciante da Versão de Negócios **verificada** («pronta para realizar transacções»).
- Conta bancária de liquidação registada, mas ainda **pendente** de verificação.
- Nada foi alterado no portal. Não foram vistas, copiadas nem criadas credenciais, aplicações ou webhooks.

### Estado da conta (visto no portal a 04/11/2026, sessão aberta pelo responsável, só leitura)
- Página de credenciais com `client_id` e um `client_secret` válido até 29/07/2027, e a chave do widget.
- Aplicações «VN COMMERCE» e «VERSAO REF BCS» (Referência), cada uma com o separador Programador («Activar webhook» e a chave do método).
- Lista de webhooks vazia. O formulário «Novo webhook» pede Adesão, Nome, URL, Método HTTP e Tipo (Transaccional).
- A página de widgets diz que «chegam em breve».
- **Estas credenciais são de produção** (o portal é o de produção). Criam cobranças reais, por isso **não se usam em desenvolvimento nem em testes**. Pedem-se à EasyPay as credenciais do ambiente de teste (E-03). Nada foi copiado nem alterado.

### Como funciona
| Item | O que diz a documentação |
|---|---|
| Método | **REF**: referência paga no Multicaixa Express, ATM ou internet banking. Pagável no Express e no internet banking 5 minutos depois de criada |
| Alternativa futura | **GPO**: o cliente aprova no app Multicaixa Express pelo número de telefone, em 60 s. Fica fora do âmbito inicial |
| Autenticação | OAuth2 *client credentials* no Microsoft Entra: `POST https://login.microsoftonline.com/<tenant>/oauth2/token` com `grant_type`, `client_id`, `client_secret` e `resource`. Tenant de teste `appypaydev.onmicrosoft.com`, de produção `auth.appypay.co.ao`. `resource` de produção `bee57785-7a19-4f1c-9c8d-aa03f2f0e333` e de teste `2aed7612-de64-46b5-9e59-1f48f8902d14` (guia «07 - Gerir e criar Client Secret & Client ID» do portal EasyPay do Banco BCS (`easypay.bancobcs.ao`), enviado pelo banco ao responsável e recebido a 03/12/2026; o `resource` mal preenchido dá `AADSTS90013`, visto em produção a 09/11/2026). Responde `access_token` e `expires_in` (3599 s); guardado em cache no servidor (verificado a 04/11/2026) |
| Ambientes | Teste `https://gwy-api-tst.appypay.co.ao/v2.0`; produção `https://gwy-api.appypay.co.ao/v2.0`. **Em desenvolvimento só o de teste** |
| Criar cobrança | `POST /charges` com `amount`, `currency: "AOA"`, `description`, `merchantTransactionId`, `paymentMethod` (`REF_<chave>` criada na conta do comerciante), `notify` opcional (SMS ou email ao cliente) |
| Resposta | Número de referência, entidade e data-limite. A AppyPay gera a referência; o prazo define-se no portal EasyPay, de 1 segundo a 100 anos (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026). Ficam 24 horas, iguais às do pedido (E-06, 04/12/2026) |
| Consultar | `GET /charges/{id}` devolve `{payment: {...}}`; `GET /charges?merchantTransactionId=` devolve `{payments: [...]}`. Estados: `Requested`, `Pending`, `Success`, `Failed` e `Expired` (referência que passou o prazo sem ser paga, código 245; resposta da AppyPay (Edson Fonseca) por email a 03/12/2026). `Expired` fecha a tentativa como expirada, sem revisão; se o pedido ainda estiver aberto, a página oferece outra referência. Inclui `applicationFeeAmount` |
| Limites | Valor por referência de 3 Kz a 30 000 000 Kz; `description` até 50 caracteres (o cliente corta aos 50); sem limite de pedidos por minuto (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026) |
| Simular pagamento (só teste) | `/mocks/referenceProcessing` paga uma referência no ambiente de teste. Serve para o ensaio de ponta a ponta, nunca em produção |
| Webhook | Obrigatório para REF. POST JSON com `id`, `merchantTransactionId`, `amount`, `reference` (número, entidade, NIB, terminal, data do pagamento) e `responseStatus` (`status`, `code`, `source`). Chega duas vezes: ao criar a referência (`Pending`, código 101) e no desfecho (`Success`, código 100, ou `Expired`, código 245). Autenticação possível por lista de IPs de origem ou por cabeçalhos configurados no portal, por exemplo uma assinatura (E-01, resposta da AppyPay (Edson Fonseca) por email a 03/12/2026) |
| Reembolsos | Só existem para GPO e UMM, não para REF |

### As três peças: widget, API e webhooks

A confirmação é **sempre automática** e usa as três peças da EasyPay em conjunto:

| Peça | Para que serve no VN INVOICE | O que diz a documentação |
|---|---|---|
| **Widget (iframe)** | O cliente escolhe como pagar dentro da página de pagamento da app: gerar referência, ou aprovar no Multicaixa Express (GPO) | Script `https://widget.appypay.co.ao/main.js` com `data-api-key`, `data-client-id` e `data-merchant-name` (obrigatórios); opcionais `data-request-type` (`sync`/`async`), `data-redirect-uri`, `data-payment-amount`, `data-payment-description`, `data-merchant-tx-id` (só letras e números), `data-phone-number`, `data-merchant-logo-url`, `data-options`, `data-lang` (`pt-PT`/`en`). Métodos: GPO, UMM e referência |
| **API** | Criar cobranças pelo servidor (renovações, reenvio de referência), consultar o estado antes de activar, conciliação | `POST /charges`, `GET /charges/{id}`, lista de cobranças |
| **Webhooks** | Saber que um pagamento mudou de estado | Configurados no portal («Webhook configurations»). Com `data-request-type="async"` o widget também devolve o resultado por webhook |

Como encaixam:
1. O servidor cria a tentativa de pagamento: calcula o valor a partir do contrato e gera o `merchantTransactionId`.
2. A página de pagamento abre o widget com esse valor e esse identificador, em modo `async`.
3. O cliente paga (referência no Express, ATM ou internet banking, ou aprovação GPO).
4. Chega o webhook. O servidor regista-o e consulta a cobrança na API.
5. Só com `Success`, o mesmo valor e o mesmo identificador, o contrato é activado.

**O widget corre no browser, por isso tudo o que lá está pode ser alterado por quem paga.** O valor e o identificador que contam são os do servidor; um pagamento com valor diferente vira discrepância.

### O que o sistema tem de estar preparado para receber

| Configuração | Onde fica | Quem altera |
|---|---|---|
| Client ID e Client Secret da API (OAuth2) | Variáveis do servidor / Docker secrets | Técnico, no deploy |
| Endereço do servidor de tokens (Microsoft Entra) e `resource` | Variáveis do servidor | Técnico |
| Ambiente: teste ou produção | Variável do servidor; **produção só aceite no ambiente de produção** | Técnico |
| API key e Client ID do widget | Variáveis do servidor; entregues à página de pagamento só quando ela abre | Técnico |
| Segredo do webhook (se a EasyPay o fornecer, E-01) | Variáveis do servidor | Técnico |
| Chave do método REF (`REF_<chave>`) e métodos activos (REF, GPO) | Backoffice, `payment.settings` | `PLATFORM_ADMIN`, com auditoria |
| Nome comercial e logótipo mostrados no widget | Backoffice | `PLATFORM_ADMIN` |
| Prazo da referência, notificação por SMS ou email da EasyPay | Backoffice | `PLATFORM_ADMIN` |
| Ligar e desligar pagamentos (`EASYPAY_ENABLED`) | Variável do servidor | Técnico |

Os segredos **nunca** passam pelo backoffice nem pela base de dados: assim não aparecem em ecrãs, exportações ou cópias de segurança. O backoffice mostra só o estado de cada configuração («definido», «em falta», «ambiente de teste») e o último webhook recebido.

URLs que nós damos à EasyPay ao configurar a conta:
- webhook (rota criada na Fase 5): `https://vninvoice.co.ao/api/webhooks/easypay`. O subdomínio `pagamentos-teste` (04/11/2026) servia o ensaio a partir do Mac; com a aplicação em produção deixou de ser preciso (revisão de 08/11/2026, `docs/infra/ensaio-pagamento-real.md`). A 08/11/2026 um `POST` de cliente de servidor chegou à rota através da Cloudflare sem desafio;
- regresso do widget (`data-redirect-uri`): `https://vninvoice.co.ao/app/pagamentos/retorno`.

A página de pagamento precisa de autorizar o script do widget na política de segurança de conteúdos (CSP). Os outros domínios que o widget carrega só se conhecem no ambiente de teste; não se adivinham.

### Preparação já feita (01/11/2026)

O sistema já recebe a configuração, sem contactar a EasyPay:

| Peça | Ficheiro |
|---|---|
| Configuração lida das variáveis: `disabled` por omissão, `test`, `production` só com autorização e `NODE_ENV=production`; teste nunca aponta para produção; lista do que falta; versão sem segredos | `src/modules/payments/easypay/config.ts` |
| Atributos do widget (modo `async`, valor e identificador do servidor) e origens para a CSP | `src/modules/payments/easypay/widget.ts` |
| Tradução dos estados da AppyPay; desconhecido nunca vira pago | `src/modules/payments/easypay/charge-status.ts` |
| Interface `PaymentProvider`, identificador da transacção e regra de activação | `src/modules/payments/domain/` |
| Rota protegida `POST /api/payments/easypay/widget-config`: mesmo site, sessão obrigatória, JSON, `no-store`. Sem autenticação (Fase 2) recusa tudo com 401 | `src/app/api/payments/easypay/widget-config/route.ts`, `src/modules/payments/http/widget-config-guard.ts` |
| Variáveis vazias | `.env.example` (no Git) e `.env.local` (local, ignorado pelo Git) |
| 17 testes | `tests/payments/easypay.test.ts` |

### Decisões do responsável a 04/11/2026 (D-24 alterada, D-32, D-34)

- **Só referência.** A referência gera-se quando o cliente escolhe o plano, no botão «Gerar referência», e vale **72 horas** (24 horas desde 04/12/2026, E-06); depois expira, e o pedido com ela. O widget e o Multicaixa Express ficam em espera («o que a EasyPay está a desenvolver não podemos incluir»).
- **Nenhuma confirmação à mão.** Não há botão «Já paguei»: quando a referência é paga, o webhook (confirmado na API) activa o plano na hora; a página actualiza-se sozinha. A reconsulta de 5 em 5 minutos cobre um webhook perdido.
- **Margem de 15 minutos** depois do prazo para confirmar um pagamento feito no último minuto (a AppyPay só aceita pagar dentro da validade da referência).
- **Ensaio com valores reais** em vez do ambiente de teste (D-34): guia em `docs/infra/ensaio-pagamento-real.md`. As credenciais de produção ficam num `.env.production.local` que só o modo de produção lê.

### Fase 5 implementada com fornecedor falso (04/11/2026)

Escrita e testada **sem contactar a EasyPay**: os testes usam um fornecedor falso. Nada foi ensaiado com a API real, que precisa das credenciais de teste (E-03).

| Peça | Ficheiro |
|---|---|
| Cliente da API: token com `resource`, em cache até 60 s antes do fim e partilhado por pedidos simultâneos; `POST /charges`, `GET /charges/{id}`, procura por `merchantTransactionId`; 30 s de limite; erros sem corpo de resposta nem segredos | `src/modules/payments/easypay/client.ts` |
| Configuração: API e widget prontos em separado (`apiReady`, `widgetReady`); fora de produção, um token de produção é recusado | `src/modules/payments/easypay/config.ts` |
| Webhook: até 16 KB, JSON, registado em `payment_events` só com um resumo (sem NIB nem telefone), resposta imediata e reconsulta depois da resposta | `src/modules/payments/easypay/webhook.ts`, `src/modules/payments/http/webhook-handler.ts`, `src/app/api/webhooks/easypay/route.ts` |
| Tentativas de pagamento: uma por pedido de cada vez; o primeiro canal escolhido fica; valor e identificador do servidor; referência gerada uma vez | `src/modules/payments/store.ts`, tabela `payment_attempts` |
| Decisão: só a API decide; uma pista do webhook só serve se for do nosso identificador; `Success` com o mesmo valor activa; valor diferente, pedido já fechado ou estado desconhecido vão para revisão | `settleAttempt` em `src/modules/payments/store.ts` |
| Activação idempotente: contrato com `payment_id` único, tentativa bloqueada durante a decisão; compra e upgrade começam no pagamento (o trial acaba aí); renovação começa no fim do período e passa a vigorar nesse dia; conta suspensa continua suspensa | `src/modules/subscriptions/activation.ts` |
| Reconsulta de 5 em 5 minutos das tentativas não vistas há 10 minutos; as de pedidos fora do prazo fecham como expiradas | `reconsultAttempts`, `src/instrumentation-node.ts` |
| Protecções na base: tentativas sem apagar, sem voltar atrás, dados do fornecedor escritos uma vez; eventos só de acrescentar (42501) | `prisma/migrations/20261104120000_payment_attempts/` |
| Página da subscrição: «Gerar referência» grava o pedido e gera a referência no mesmo clique (se a EasyPay falhar, o pedido é cancelado); entidade, referência, valor e prazo; depois da confirmação, email «Pagamento recebido» ao proprietário, uma vez por pagamento (texto aprovado a 03/12/2026; `subscriptions/payment-received-notifier.ts`, chamado pelo `onPaid` de `settleAttempt`); enquanto espera e com a página à vista, pergunta de 5 em 5 segundos (e logo ao voltar à página) se o pedido já foi pago, e só então volta a ler a página e diz «Pagamento recebido» (03/12/2026: antes relia a página de 15 em 15 segundos); cancelar deixa de ser possível depois de gerada a referência. Sem botão «Já paguei» nem widget (D-32) | `src/components/subscription/order-payment.tsx`, `src/app/app/subscription/actions.ts` |

Testes: `tests/payments/easypay-client.test.ts` (9) e `tests/integration/payments.int.ts` (10).

**Ensaio D-34 feito a 03/12/2026** (`docs/infra/ensaio-pagamento-real.md`, «Resultado»): o START pago no Multicaixa Express activou-se pelo webhook, verificado na API, 9 segundos depois do pagamento; comissão de 25,00 Kz; a referência veio com 24 horas de prazo (`dueDate`), não 72. A AppyPay explicou que o prazo se define no portal; o responsável escolheu 72 horas (E-06). Falta: ecrã de estado e configuração no backoffice. O widget (E-10) fica em espera. A referência pública da AppyPay (`appypay.stoplight.io`) só mostrava a página de entrada a 08/11/2026; o ensaio confirma contra a API real o que foi lido a 01/11 e 04/11.

**Conciliação diária (05/11/2026, desenvolvimento):** de hora a hora o servidor vê se a volta do dia já correu; a partir das 6h de Luanda compara cada cobrança dos últimos 30 dias com `GET /charges/{id}` e grava o resultado (`payment_reconciliation_runs` e `payment_reconciliation_items`, só de acrescentar). Não muda pagamentos nem activa planos: um pagamento que a EasyPay dá como pago e nós não continua a ser decidido pela reconsulta automática. Backoffice: `/backoffice/pagamentos/conciliacao`, com exportação CSV. Testes: `tests/payments/reconcile.test.ts` e `tests/integration/reconciliation.int.ts`. Limite: sem E-11, só as cobranças criadas pela app. Uma volta que falha não ocupa o dia: a hora seguinte tenta outra vez, até três falhas (índice único parcial, só para as voltas em curso ou concluídas).

**Alerta de avaria (30/12/2026, desenvolvimento, por publicar):** de hora a hora o servidor faz uma consulta só de leitura à EasyPay. Duas falhas seguidas, ou um cliente que não consegue gerar a referência, enviam um email às contas activas do backoffice que podem ver pagamentos; repete um por dia e avisa quando volta. Nenhum pagamento muda. Análise, decisões e limites: [`../infra/plano-alerta-pagamentos.md`](../infra/plano-alerta-pagamentos.md).

**Webhook público sem assinatura (E-01), protecção (05/11/2026):** o mesmo aviso (identificador, cobrança e estado) repetido em dez minutos não se guarda outra vez nem provoca outra consulta à API; avisos com identificadores que não são nossos ficam limitados a 200 por hora. A reconsulta agendada continua a decidir as tentativas.

### Regras do VN INVOICE
1. **Interface:** `EasyPayProvider` implementa `PaymentProvider` (`docs/payments.md`). O domínio não conhece a AppyPay.
2. **Chave de idempotência:** `merchantTransactionId` gerado por nós, único, até 15 caracteres alfanuméricos. Dupla submissão devolve a mesma referência.
3. **Webhook nunca é confiado sozinho.** Recebe-se, regista-se em `payment_events` e responde-se logo. Depois o servidor consulta `GET /charges/{id}` e só activa se a API disser `Success` com o mesmo valor e o mesmo `merchantTransactionId`.
4. **Sem webhook, há reconsulta:** uma tarefa agendada consulta as referências pendentes perto do prazo, para não depender só do webhook.
5. **Conciliação diária** com a lista de cobranças da API. Diferenças viram discrepância no backoffice.
6. **Segredos** (`client_id`, `client_secret`) só em variáveis do servidor ou Docker secrets. Nunca no frontend, no Git, nos logs ou no Sentry.
7. **Interruptor** `EASYPAY_ENABLED`. Desligado, o ecrã de pagamento diz que o pagamento ainda não está disponível. Nunca se mostra uma referência inventada.
8. **Notificação:** o email com a referência sai pelo Resend (modelo «referência de pagamento»). O SMS da AppyPay (`notify`) é opcional e decide-se na configuração.

### Perguntas para a EasyPay antes da Fase 5
| ID | Pergunta |
|---|---|
| E-01 ✅ **Decidido pelo responsável a 04/12/2026:** o cabeçalho secreto é opcional e não se implementa; a segurança continua a vir da reconsulta à API antes de activar | Como se autentica o webhook? **Respondido** (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026): lista de IPs de origem (os endereços não foram dados) ou cabeçalhos próprios configurados no portal, por exemplo uma assinatura. Validar um cabeçalho secreto no servidor fica para decisão do responsável. Até lá, o webhook só diz que cobrança reconsultar; um webhook forjado não activa nada nem estraga a tentativa (testado) |
| E-02 ⏳ | O webhook é reenviado se falhar? **Em parte** (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026): chega duas vezes, ao criar a referência e no desfecho (paga ou expirada). Os reenvios em caso de falha não foram respondidos; a reconsulta agendada cobre essa falta |
| E-03 | Credenciais e acesso ao ambiente de teste (`gwy-api-tst`). **Não vai ser pedido** (responsável, 04/11/2026): o ensaio faz-se com valores reais (D-34) |
| E-04 | Qual é a chave do método REF da nossa conta (`REF_<chave>`) e quem a cria? |
| E-05 ⏳ | Comissões por transacção e prazo de liquidação. **Liquidação:** o dinheiro entra na conta da empresa em 24 horas (regras da EMIS); se não entrar, fala-se com o gestor de conta do banco, área de compensação (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026). **Comissões:** sem tabela; no ensaio D-34 foram 25,00 Kz sobre 6 500,00 Kz |
| E-06 ✅ **04/12/2026:** o responsável informa que a EasyPay actualizou o prazo no portal para **24 horas**, e só isso. **Alinhado a 04/12/2026** (aprovado pelo responsável): o pedido, os textos e os Termos (versão 2026-12-04) passam a 24 horas | Prazo de uma referência. **Resolvido pelo responsável a 04/11/2026:** o pedido passa a valer as mesmas 72 horas da referência (D-24). O ensaio real confirma o prazo que a EasyPay devolve; se for diferente, a página mostra o mais cedo dos dois. **Reaberto a 03/12/2026:** no ensaio D-34 a EasyPay devolveu 24 horas. A página já mostra esse prazo, mas o pedido espera 72 horas e os textos e os Termos dizem 72. **Resolvido a 03/12/2026:** o prazo define-se no portal EasyPay, de 1 segundo a 100 anos (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026); o responsável escolheu 72 horas, iguais às do pedido, e configura-as no portal. Textos e Termos ficam como estão. Até ser configurado, as referências novas valem 24 horas e a página mostra esse prazo |
| E-07 ✅ | Estado da verificação da conta bancária de liquidação. **Verificada** (resposta da AppyPay (Edson Fonseca) por email a 03/12/2026) |
| E-08 ✅ | As chaves do widget dão acesso à API? **Não** (resposta do responsável, 01/11/2026). Mesmo assim só chegam à página por uma rota protegida, nunca pelo bundle |
| E-09 ✅ | O valor e o `merchantTransactionId` definidos por nós chegam iguais ao webhook? **Sim** (resposta do responsável, 01/11/2026). A reconsulta na API mantém-se |
| E-10 | Os domínios que o widget carrega entram na CSP (confirmado). Falta a **lista exacta**, observada no ambiente de teste e posta em `EASYPAY_WIDGET_CSP_EXTRA`; e se há um widget de teste |
| E-11 | Como se lista as cobranças da conta por data (parâmetros de `GET /charges` além de `merchantTransactionId`, paginação)? Sem isto, a conciliação diária compara só as cobranças criadas pela app; uma cobrança criada fora dela não aparece |

A AppyPay também anuncia um serviço de «documentos fiscais». É informação do fornecedor, **não** uma fonte oficial da AGT, e não entra na arquitectura fiscal (`docs/agt/`).

## 10. Variáveis de ambiente previstas (sem valores)

```
BETTER_AUTH_SECRET, BETTER_AUTH_URL
DATABASE_URL
RESEND_API_KEY, EMAIL_FROM, RESEND_WEBHOOK_SECRET
TURNSTILE_SITE_KEY (pública), TURNSTILE_SECRET_KEY
CHATWOOT_ENABLED, CHATWOOT_BASE_URL, CHATWOOT_WEBSITE_TOKEN (pública), CHATWOOT_HMAC_SECRET, CHATWOOT_API_TOKEN (backoffice, mais tarde)
BREVO_API_KEY, BREVO_WEBHOOK_SECRET
LISTMONK_URL, LISTMONK_API_USER, LISTMONK_API_TOKEN
SENTRY_DSN, SENTRY_AUTH_TOKEN (só no build)
UMAMI_WEBSITE_ID (pública), UMAMI_URL
PUSH_ENABLED, VAPID_PUBLIC_KEY (pública), VAPID_PRIVATE_KEY, VAPID_SUBJECT
EASYPAY_ENVIRONMENT (disabled|test|production), EASYPAY_API_URL, EASYPAY_TOKEN_URL, EASYPAY_TOKEN_RESOURCE, EASYPAY_CLIENT_ID, EASYPAY_CLIENT_SECRET, EASYPAY_REF_METHOD
EASYPAY_MERCHANT_NAME, EASYPAY_WIDGET_API_KEY, EASYPAY_WIDGET_CLIENT_ID, EASYPAY_WIDGET_REDIRECT_URI, EASYPAY_WIDGET_CSP_EXTRA, EASYPAY_WEBHOOK_SECRET (se existir)
*_ENABLED para cada integração
```

Brevo (04/12/2026, B1): `BREVO_ENABLED`, `BREVO_API_KEY`, `BREVO_LIST_ID`, `BREVO_WEBHOOK_SECRET`; as duas secretas aceitam `<NOME>_FILE`.

Vão para o `.env.example` vazias, quando cada fase começar. Em produção ficam em Docker secrets, nunca na imagem: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `CHATWOOT_HMAC_SECRET`, `VAPID_PRIVATE_KEY` e os segredos da EasyPay aceitam `<NOME>_FILE` (`docs/infra/segredos-producao.md`).

## 11. Notificações push (Web Push, D-19)

| Aspecto | Decisão |
|---|---|
| Para quê | Avisos no dispositivo, mesmo com a app fechada: lembretes da conta (facturas por terminar), dicas e piadinhas, ofertas e planos |
| Como | O browser subscreve o seu serviço de push (Google no Chrome e no Android, Apple no Safari, Mozilla no Firefox, Microsoft no Edge) com a nossa chave pública VAPID; o servidor cifra e assina cada mensagem com a biblioteca `web-push` e envia-a por `fetch` (`src/modules/communications/push/`). Service worker só para push (`public/sw.js`), sem cache de páginas; `manifest` em `src/app/manifest.ts` |
| Escolhas | Três caixas em «A minha conta», uma por categoria; antes de escolher só os lembretes vêm marcados. Cada mudança fica em `consent_events` (`push_reminders`, `push_tips`, `push_offers`) com a versão do texto. O browser só pede autorização depois de a pessoa carregar em «Activar neste dispositivo». Lista de dispositivos com «Desligar» e «Enviar notificação de teste» |
| Quando | Horas de Luanda: lembretes das 8h às 21h, marketing das 10h às 19h. Marketing no máximo 1 por dia e 3 por semana; ofertas no máximo 1 por semana; lembretes no máximo 1 por dia e um por rascunho (parado há mais de 24 horas e com menos de 30 dias). A vaga diária é única na base (`push_deliveries`), por isso vários processos não enviam a dobrar. Volta de 10 em 10 minutos (`instrumentation-node.ts`) |
| Quem recebe lembretes | Quem pode criar facturas na empresa (proprietário, administrador, operador); o contabilista não |
| Conteúdo | Só título, texto curto e um caminho da app. Nunca valores, clientes, NIF ou números de documentos (a mensagem atravessa o serviço de push do browser): `buildPayload` recusa-os. As mensagens de marketing levam emoji; os lembretes não. Catálogo em `push/domain/catalog.ts`: falam só do que a app já faz, sem impostos, prazos, preços ou descontos (D-04). **Cada mensagem só sai depois de aprovada pelo responsável** (`approved`); a gestão passa para o backoffice na Fase 6 |
| Segurança | A chave privada VAPID só no servidor (`VAPID_PRIVATE_KEY_FILE` em produção). Só se aceitam subscrições dos serviços de push conhecidos, em https (impede o servidor de ser usado para chamar endereços internos). Subscrições recusadas com 404/410, ou com 10 falhas seguidas, são apagadas e o motivo fica em `push_subscription_removals` (desde 16/12/2026). A renovação pelo browser (`/api/push/subscription`) só aceita pedidos do próprio site, com sessão e em JSON. O service worker só abre caminhos `/app`. A CSP das páginas tem `worker-src 'self'` e `manifest-src 'self'`; `/sw.js` tem a sua própria CSP e não fica em cache |
| Limitações | No iPhone e no iPad só com a app no ecrã principal (iOS 16.4 ou mais recente). Ninguém recebe enquanto a app não estiver no servidor (Fase 8) |
| Estado (03/11/2026) | Implementado e ligado em desenvolvimento (`PUSH_ENABLED=true`, chaves geradas por `npm run push:keys`). Testado: cifragem e assinatura reais decifradas com a biblioteca de referência; regras e conteúdo; envios na base (empresas, papéis, limites, concorrência, subscrições expiradas); no browser, a secção da conta, o service worker sob a CSP e a notificação mostrada. Um browser automatizado não consegue subscrever o serviço de push da Google, por isso a entrega real verifica-se à mão num Chrome normal. Catálogo de 17 mensagens aprovado pelo responsável a 03/11/2026 |
| Produção (04/12/2026) | **Ligar autorizado pelo responsável** («pode ligar»). O `compose.yaml` passa a montar `vapid_private_key`. Passos abaixo |
| 07/12/2026 | J-11 respondido pelo jurista (transmitido pelo responsável): as comunicações dependem do consentimento do titular, que a app já pede por categoria. Texto de «tip-help» revisto e aprovado: sem a frase do suporte, porque o chat ainda não está ligado em produção |
| 07/12/2026 | Diagnóstico em produção (Chrome no macOS): as mensagens chegavam e o service worker mostrava-as, mas uma nova com a etiqueta de outra ainda guardada substituía-a em silêncio. O `sw.js` passa a usar `renotify` quando há etiqueta (WHATWG Notifications API; MDN, `showNotification`); o e2e das notificações prova-o |
| 16/12/2026 | Revisão pedida pelo responsável («ainda continua instável»). Em produção havia uma pessoa com escolhas guardadas e nenhum dispositivo: os envios pararam a 10/12 e o motivo não ficou guardado. Correcções autorizadas no mesmo dia (A a D): o `sw.js` trata `pushsubscriptionchange` (W3C Push API) e avisa `/api/push/subscription`, que só troca o endereço se o antigo for da pessoa da sessão (registado, ou saído há menos de 30 dias por expirar ou falhar); urgência `normal` em todos os envios, porque `low` só chega com o dispositivo na corrente ou em Wi-Fi (RFC 8030 §5.3); cada saída fica em `push_subscription_removals` com o motivo (`expired`, `failures`, `user`, `limit`, `replaced`, `moved`) e o código HTTP, só com o resumo SHA-256 do endereço, apagada ao fim de 90 dias; em «A minha conta», um browser que o servidor perdeu mostra porquê e «Activar neste dispositivo» começa sempre com uma subscrição nova. Migração `20261216100000_push_subscription_removals`, só aditiva. Falta a verificação à mão num Chrome normal, em produção |

**Ligar em produção** (servidor, na pasta `deploy/production`, **depois do `build`** da versão nova, que cria a imagem das ferramentas, e **antes do `up -d app`**). O par de chaves é **próprio da produção** e gera-se no servidor; a privada vai direita para o ficheiro e nunca aparece no ecrã:

```bash
test -e /srv/vn-invoice/secrets/vapid_private_key || install -m 600 /dev/null /srv/vn-invoice/secrets/vapid_private_key
docker compose --env-file app.env run --rm --no-deps -T --entrypoint node tools -e 'const k=require("web-push").generateVAPIDKeys();console.log("VAPIDPUB="+k.publicKey);console.log("VAPIDPRIV="+k.privateKey)' 2>/dev/null | { OUT=$(cat); PUB=$(printf '%s\n' "$OUT" | sed -n 's/^VAPIDPUB=//p'); PRIV=$(printf '%s\n' "$OUT" | sed -n 's/^VAPIDPRIV=//p'); unset OUT; if [ ${#PUB} -eq 87 ] && [ ${#PRIV} -eq 43 ]; then printf '%s' "$PRIV" > /srv/vn-invoice/secrets/vapid_private_key && sed -i "s|^VAPID_PUBLIC_KEY=.*|VAPID_PUBLIC_KEY=$PUB|; s|^PUSH_ENABLED=.*|PUSH_ENABLED=true|" app.env && echo feito; else echo "chaves invalidas, nada mudou"; fi; unset PRIV; }
sudo chgrp vn-secrets /srv/vn-invoice/secrets/vapid_private_key && chmod 640 /srv/vn-invoice/secrets/vapid_private_key
wc -c /srv/vn-invoice/secrets/vapid_private_key && grep -E '^(PUSH_ENABLED|VAPID_PUBLIC_KEY|VAPID_SUBJECT)=' app.env
```

**Feito a 04/12/2026 (versão 5877179).** Na primeira tentativa o `run` construiu a imagem das ferramentas e as linhas de progresso foram lidas como chaves: o ficheiro ficou com texto do build e a app não arrancou (500 em tudo, `PushConfigError`). O comando acima só aceita as linhas marcadas com 87 e 43 caracteres; se não, não muda nada. O ficheiro tem 43 caracteres; `PUSH_ENABLED=true` e a chave pública (87 caracteres) aparecem no `app.env`. Se o `grep` não mostrar as três linhas, acrescentam-se à mão antes do `build` (ver `app.env.example`). Trocar o par mais tarde invalida as subscrições dos browsers: as pessoas têm de voltar a activar. Depois, a entrega verifica-se à mão num Chrome normal («Enviar notificação de teste» em «A minha conta»).
