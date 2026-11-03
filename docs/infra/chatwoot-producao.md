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
- A caixa `suporte@` (adiada a 03/11/2026).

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
