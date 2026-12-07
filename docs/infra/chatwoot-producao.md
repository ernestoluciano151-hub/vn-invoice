# Chatwoot em produção (servidor auxiliar)

> Preparado a 03/11/2026. **Ainda não instalado:** o servidor auxiliar (D-05) não existe. Ficheiros em [`deploy/chatwoot/`](../../deploy/chatwoot/). Desenvolvimento: `compose.chatwoot.yaml` na raiz.

## Porquê um servidor à parte

O Chatwoot pede no mínimo 4 GB de RAM, mais Postgres e Redis próprios (doc. 00, C7). No mesmo servidor da facturação disputaria memória com ela. Por isso corre noutro VPS, com o mesmo endurecimento do servidor principal ([`servidor-contabo.md`](servidor-contabo.md): só chave SSH, UFW com 22/80/443, fail2ban, actualizações automáticas, Docker oficial).

## O que está nos ficheiros

| Ficheiro | Conteúdo |
|---|---|
| `compose.yaml` | Chatwoot 4.19.1 (edição comunitária, versão fixa) com `rails`, `sidekiq`, Postgres (pgvector pg16) e Redis 7, a partir do `docker-compose.production.yaml` oficial. Só o Caddy publica portas (80/443) |
| `Caddyfile` | HTTPS automático para `CHATWOOT_DOMAIN`, proxy para `rails:3000` (o Caddy passa os WebSockets e os `X-Forwarded-*` sem configuração extra), HSTS |
| `chatwoot.env.example` | Modelo do ficheiro de segredos, sem valores. Nomes conferidos no código do Chatwoot 4.19.1 (`FORCE_SSL` em `config/environments/production.rb`, `SMTP_*` em `config/initializers/mailer.rb`) e na página «Environment variables» oficial |

O guia oficial usa Nginx; aqui é o Caddy, já usado no servidor principal. O guia pede `underscores_in_headers on` no Nginx porque a API do Chatwoot usa cabeçalhos com `_`; o Caddy aceita-os sem configuração. Verificar mesmo assim, depois da instalação, com um pedido à API com `api_access_token`.

## Decisões em aberto (do responsável)

- O domínio do suporte (por exemplo, um subdomínio de `vninvoice.co.ao`). Não está escolhido; vai em `CHATWOOT_DOMAIN`.
- O fornecedor e o tamanho do servidor auxiliar.
- A ligação da caixa `suporte@` ao Chatwoot. A caixa já existe: caixa partilhada no Microsoft 365, criada a 07/12/2026 (D-36), com o alias `support@` e com o SMTP Autenticado desligado no tenant. O método de autenticação ainda não está escolhido (secção «Caixa de email `suporte@`»).

## Caixa de email `suporte@` (por decidir)

A caixa existe desde 07/12/2026: é uma **caixa partilhada** no Microsoft 365 (D-36), com o alias `support@`, e o SMTP Autenticado está desligado no tenant. Antes de a ligar ao Chatwoot, o responsável escolhe o método. O que se segue foi lido a 08/12/2026 no código do Chatwoot (ramo principal, commit `ca93631`) e nas páginas oficiais da Microsoft. **Conferir de novo na versão instalada (4.19.1) antes de configurar.**

**Ligação nativa à Microsoft (OAuth 2.0):**
- Precisa de uma aplicação registada no Entra ID: plataforma Web, redirect `https://<domínio do suporte>/microsoft/callback`, segredo de cliente e permissões delegadas `offline_access`, `openid`, `profile`, `email`, `IMAP.AccessAsUser.All` e `SMTP.Send`. No Chatwoot entram `AZURE_APP_ID` e `AZURE_APP_SECRET` ([guia oficial](https://developers.chatwoot.com/self-hosted/configuration/features/email-channel/azure-app-setup)).
- Lê por IMAP com XOAUTH2 (`outlook.office365.com:993`) e **envia por SMTP com XOAUTH2** (`smtp.office365.com:587`, `app/mailers/conversation_reply_mailer_helper.rb`), não pelo Microsoft Graph.
- **Precisa do SMTP Autenticado.** A Microsoft trata o SMTP AUTH como um só interruptor, para senha e para OAuth. Pode ligar-se só numa caixa (`Set-CASMailbox -SmtpClientAuthenticationDisabled $false`), com o tenant desligado. Com as Predefinições de segurança activas, fica bloqueado ([Microsoft Learn](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/authenticated-client-smtp-submission)).
- **Não liga uma caixa partilhada.** O Chatwoot cria a caixa com o email de quem inicia sessão (`app/controllers/oauth_callback_controller.rb`, `app/controllers/microsoft/callbacks_controller.rb`). Entrar com `ernestoluciano@` ligaria a caixa pessoal. Para usar este caminho, `suporte@` teria de passar a caixa de utilizador com licença própria.

**Reencaminhamento, sem SMTP Autenticado:**
- A caixa `suporte@` reencaminha para o endereço que o Chatwoot gera para a caixa. É preciso autorizar o reencaminhamento externo só para `suporte@`, numa política anti-spam de saída limitada a esse remetente; sem isso, o Exchange devolve o erro 5.7.520 ([Microsoft Learn](https://learn.microsoft.com/en-us/defender-office-365/outbound-spam-policies-external-email-forwarding)).
- O Chatwoot precisa de receber email: `MAILER_INBOUND_EMAIL_DOMAIN`, `RAILS_INBOUND_EMAIL_SERVICE` e `RAILS_INBOUND_EMAIL_PASSWORD`, um registo MX e um serviço de entrada (relay próprio com Postfix ou Exim, Mailgun, Mandrill, Postmark, SendGrid ou SES) ([guia oficial](https://developers.chatwoot.com/self-hosted/configuration/features/email-channel/forwarding-emails-to-chatwoot)). **Qualquer um destes é uma tecnologia nova:** precisa de registo na matriz e de aprovação.
- As respostas saem pelo SMTP da caixa ou pelo do Chatwoot (Resend, já previsto). Não ficam nos Itens Enviados do Exchange.

## Instalação (quando o servidor existir)

1. No DNS, apontar o domínio do suporte para o IP do servidor auxiliar.
2. Copiar `deploy/chatwoot/` para `/srv/vn-invoice-support/` e criar `.env` com `CHATWOOT_DOMAIN=<domínio>`.
3. Criar `secrets/chatwoot.env` a partir do modelo (`install -m 600`), gerar `SECRET_KEY_BASE`, `POSTGRES_PASSWORD` e `REDIS_PASSWORD` no próprio servidor (`openssl rand -hex …`) e pôr `FRONTEND_URL=https://<domínio>`.
4. SMTP: no Resend, criar uma chave API **só para o Chatwoot**, com permissão de envio e limitada ao domínio verificado; o responsável cola-a em `SMTP_PASSWORD` no servidor (como em [`segredos-producao.md`](segredos-producao.md)). Remetente em `MAILER_SENDER_EMAIL`, num domínio verificado no Resend.
5. `docker compose run --rm rails bundle exec rails db:chatwoot_prepare` (de novo depois de cada actualização da imagem, como diz o guia oficial) e `docker compose up -d`.
6. Abrir `https://<domínio>`, criar a conta de administrador (o registo público fica desligado), criar a caixa «Website» com o domínio da app e ligar a validação de identidade obrigatória.
7. Na app: `CHATWOOT_ENABLED=true`, `CHATWOOT_BASE_URL=https://<domínio>`, `CHATWOOT_WEBSITE_TOKEN` (público) e `CHATWOOT_HMAC_SECRET_FILE` com a chave da caixa. A CSP passa a autorizar a origem automaticamente.

## Verificação

- `curl -I https://<domínio>/api` responde 200; o certificado é válido.
- A página «Ajuda e suporte» identifica a pessoa (resposta 200 em `set_user`) e uma mensagem chega à caixa; uma identidade forjada recebe 401 (o mesmo que `e2e/support.spec.ts` verifica em local).
- O convite de um agente chega por email (SMTP).
- Cópias de segurança do volume do Postgres do Chatwoot, com restauro testado (Fase 8).
