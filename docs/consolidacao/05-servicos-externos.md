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
| Estado (03/11/2026) | **Desenvolvimento:** Chatwoot 4.19.1 edição comunitária em Docker (`compose.chatwoot.yaml`, a partir do `docker-compose.production.yaml` oficial), em 127.0.0.1:3100, Postgres (pgvector pg16) e Redis 7 próprios sem portas abertas, registo público desligado (`ENABLE_ACCOUNT_SIGNUP=false`), telemetria desligada. Segredos gerados por `npm run support:setup` em `.env.chatwoot.local` (ignorado pelo Git). Conta de administrador criada pelo responsável na página de instalação. **Na app:** página «Ajuda e suporte» carrega o SDK (`/packs/js/sdk.js`) só com `CHATWOOT_ENABLED=true`; `setUser` com o id interno e `identifier_hash` (HMAC-SHA256 com a chave da caixa, calculado no servidor; `CHATWOOT_HMAC_SECRET` nunca vai ao browser); `setCustomAttributes` só com `empresa_id`, `empresa` e `papel`; `reset()` ao terminar a sessão. **Produção:** servidor auxiliar (D-05), HTTPS obrigatório (a configuração recusa http). Ficheiros preparados em `deploy/chatwoot/` (compose a partir do oficial, Caddy com HTTPS automático e WebSockets, `FORCE_SSL=true`, SMTP do Resend `smtp.resend.com:587` com chave própria, segredos em `./secrets/chatwoot.env` fora do Git) e procedimento em `docs/infra/chatwoot-producao.md`. A CSP da app autoriza a origem do Chatwoot (script, iframe, ligações) só quando ligado. Por fazer: o servidor auxiliar, o domínio do suporte (por decidir), a caixa `suporte@` (adiada pelo responsável) e os indicadores no backoffice (Fase 6) |

## 4. Brevo (comercial)

| Item | Proposta |
|---|---|
| Uso | Campanhas promocionais; automações de conversão do trial (ex.: dia 3 «primeira factura», dia 20 «planos») e de reactivação de expirados |
| Contactos | Só contas com **consentimento comercial** registado na app |
| Sincronização | App → Brevo por eventos (`trial_started`, `plan_purchased`, `subscription_expired`, `consent_changed`). Brevo → app só por webhook de descadastramento ou queixa |
| Dados | Email, nome, empresa, plano, estado. Sem dados fiscais |
| Localização | UE (França, Alemanha, Bélgica), segundo a ajuda oficial; confirmar a lista de subcontratantes → J-07 |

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

### Como funciona
| Item | O que diz a documentação |
|---|---|
| Método | **REF**: referência paga no Multicaixa Express, ATM ou internet banking. Pagável no Express e no internet banking 5 minutos depois de criada |
| Alternativa futura | **GPO**: o cliente aprova no app Multicaixa Express pelo número de telefone, em 60 s. Fica fora do âmbito inicial |
| Autenticação | OAuth2 *client credentials* (Azure AD B2C); token válido 1 h, guardado em cache no servidor |
| Ambientes | Teste `https://gwy-api-tst.appypay.co.ao/v2.0`; produção `https://gwy-api.appypay.co.ao/v2.0`. **Em desenvolvimento só o de teste** |
| Criar cobrança | `POST /charges` com `amount`, `currency: "AOA"`, `description`, `merchantTransactionId`, `paymentMethod` (`REF_<chave>` criada na conta do comerciante), `notify` opcional (SMS ou email ao cliente) |
| Resposta | Número de referência, entidade e data-limite. A AppyPay gera a referência e o prazo (72 h por omissão) |
| Consultar | `GET /charges/{id}` ou por `merchantTransactionId`. Estados: `Requested`, `Pending`, `Success`, `Failed`. Inclui `applicationFeeAmount` |
| Webhook | Obrigatório para REF. Traz `id`, `merchantTransactionId`, `amount`, dados da referência e `responseStatus`. **A documentação não descreve assinatura** |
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
| Endereço do servidor de tokens (Azure AD B2C) e *scope* | Variáveis do servidor | Técnico |
| Ambiente: teste ou produção | Variável do servidor; **produção só aceite no ambiente de produção** | Técnico |
| API key e Client ID do widget | Variáveis do servidor; entregues à página de pagamento só quando ela abre | Técnico |
| Segredo do webhook (se a EasyPay o fornecer, E-01) | Variáveis do servidor | Técnico |
| Chave do método REF (`REF_<chave>`) e métodos activos (REF, GPO) | Backoffice, `payment.settings` | `PLATFORM_ADMIN`, com auditoria |
| Nome comercial e logótipo mostrados no widget | Backoffice | `PLATFORM_ADMIN` |
| Prazo da referência, notificação por SMS ou email da EasyPay | Backoffice | `PLATFORM_ADMIN` |
| Ligar e desligar pagamentos (`EASYPAY_ENABLED`) | Variável do servidor | Técnico |

Os segredos **nunca** passam pelo backoffice nem pela base de dados: assim não aparecem em ecrãs, exportações ou cópias de segurança. O backoffice mostra só o estado de cada configuração («definido», «em falta», «ambiente de teste») e o último webhook recebido.

URLs que nós damos à EasyPay ao configurar a conta (rotas nossas, por criar na Fase 5):
- webhook: `https://vninvoice.co.ao/api/webhooks/easypay`;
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

Falta para a Fase 5 (precisa da base de dados e da autenticação): cliente HTTP da API com token em cache, webhook, tentativas de pagamento, activação, página de pagamento e ecrã de configuração no backoffice.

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
| E-01 | Como se autentica o webhook (assinatura, segredo partilhado, IPs de origem)? |
| E-02 | O webhook é reenviado se falhar? Quantas vezes e com que intervalo? |
| E-03 | Credenciais e acesso ao ambiente de teste (`gwy-api-tst`) |
| E-04 | Qual é a chave do método REF da nossa conta (`REF_<chave>`) e quem a cria? |
| E-05 | Comissões por transacção e prazo de liquidação na conta bancária |
| E-06 | Prazo máximo configurável de uma referência e se pode ser definido por cobrança |
| E-07 | Estado da verificação da conta bancária de liquidação (hoje «pendente») |
| E-08 ✅ | As chaves do widget dão acesso à API? **Não** (resposta do responsável, 01/11/2026). Mesmo assim só chegam à página por uma rota protegida, nunca pelo bundle |
| E-09 ✅ | O valor e o `merchantTransactionId` definidos por nós chegam iguais ao webhook? **Sim** (resposta do responsável, 01/11/2026). A reconsulta na API mantém-se |
| E-10 | Os domínios que o widget carrega entram na CSP (confirmado). Falta a **lista exacta**, observada no ambiente de teste e posta em `EASYPAY_WIDGET_CSP_EXTRA`; e se há um widget de teste |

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
EASYPAY_ENV (test|production), EASYPAY_API_URL, EASYPAY_TOKEN_URL, EASYPAY_TOKEN_SCOPE, EASYPAY_CLIENT_ID, EASYPAY_CLIENT_SECRET
EASYPAY_WIDGET_API_KEY, EASYPAY_WIDGET_CLIENT_ID, EASYPAY_WEBHOOK_SECRET (se existir)
*_ENABLED para cada integração
```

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
| Segurança | A chave privada VAPID só no servidor (`VAPID_PRIVATE_KEY_FILE` em produção). Só se aceitam subscrições dos serviços de push conhecidos, em https (impede o servidor de ser usado para chamar endereços internos). Subscrições recusadas com 404/410, ou com 10 falhas seguidas, são apagadas. O service worker só abre caminhos `/app`. A CSP das páginas tem `worker-src 'self'` e `manifest-src 'self'`; `/sw.js` tem a sua própria CSP e não fica em cache |
| Limitações | No iPhone e no iPad só com a app no ecrã principal (iOS 16.4 ou mais recente). Ninguém recebe enquanto a app não estiver no servidor (Fase 8) |
| Estado (03/11/2026) | Implementado e ligado em desenvolvimento (`PUSH_ENABLED=true`, chaves geradas por `npm run push:keys`). Testado: cifragem e assinatura reais decifradas com a biblioteca de referência; regras e conteúdo; envios na base (empresas, papéis, limites, concorrência, subscrições expiradas); no browser, a secção da conta, o service worker sob a CSP e a notificação mostrada. Um browser automatizado não consegue subscrever o serviço de push da Google, por isso a entrega real verifica-se à mão num Chrome normal. Catálogo de 17 mensagens aprovado pelo responsável a 03/11/2026 |
