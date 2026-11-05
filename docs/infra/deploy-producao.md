# Deploy de produção (Fase 8)

> Criado a 05/11/2026. Servidor: [`servidor-contabo.md`](servidor-contabo.md). Segredos: [`segredos-producao.md`](segredos-producao.md).
> Ficheiros: `Dockerfile`, `.dockerignore` e `deploy/production/` (`compose.yaml`, `Caddyfile`, `app.env.example`, `tools-entrypoint.sh`, `backup.sh`).
> **Quem corre os comandos no servidor é o responsável.** O assistente prepara e revê, não entra no servidor nem vê segredos.

## 0. O que fica no ar e o que não fica

| Endereço | O quê |
|---|---|
| `https://vninvoice.co.ao` | Site público e área de cliente (`/app`) |
| `https://admin.vninvoice.co.ao` | Backoffice da equipa (D-33). Precisa do registo DNS `admin` (A → 173.249.41.218) no interweb.ao |
| `https://pagamentos-teste.vninvoice.co.ao` | Só o webhook do ensaio em desenvolvimento (túnel); sai quando deixar de ser preciso |

- **Sem divulgação nem indexação até à certificação da AGT (D-35).** `robots.txt` proíbe tudo, as páginas levam `noindex, nofollow` e o Caddy acrescenta `X-Robots-Tag` em todas as respostas.
- **AGT desligada** (`AGT_ENVIRONMENT=disabled`): a emissão fiscal continua bloqueada até à Fase 9.
- **EasyPay desligada** até o segredo estar no servidor; o ensaio real (D-34) liga-a com autorização.
- **Planos:** as versões do catálogo estão em rascunho. Só se vendem depois de publicadas no backoffice, o que espera pela decisão do IVA nos preços (D-04).

## 1. Preparar o servidor (uma vez)

```bash
ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218
sudo apt-get update && sudo apt-get install -y age rclone
```

Registo DNS no interweb.ao: `admin` tipo A para `173.249.41.218` (como o `pagamentos-teste`). Confirmar com `dig +short admin.vninvoice.co.ao @8.8.8.8` antes do passo 4.

## 2. Segredos

Todos em `/srv/vn-invoice/secrets/` (pasta 700, ficheiros 600). Os gerados aqui nunca aparecem no ecrã:

```bash
cd /srv/vn-invoice/secrets
umask 077
openssl rand -hex 32 > postgres_password
printf 'postgresql://vninvoice:%s@db:5432/vninvoice' "$(cat postgres_password)" > database_url
openssl rand -base64 48 | tr -d '\n' > better_auth_secret
openssl rand -base64 48 | tr -d '\n' > platform_auth_secret
wc -c postgres_password database_url better_auth_secret platform_auth_secret
```

Os de fornecedores copiam-se com o procedimento de [`segredos-producao.md`](segredos-producao.md) (`read -rs`): `resend_api_key` (chave de produção do Resend, com o domínio `vninvoice.co.ao` verificado) e `turnstile_secret_key` (já no servidor; confirmar com o `curl` à Cloudflare desse documento). Opcionais, cada um com o seu interruptor: `vapid_private_key`, `easypay_client_secret`, `chatwoot_hmac_secret`, `chatwoot_reports_token` (descomentar as linhas respectivas no `compose.yaml`).

Cópias de segurança: `backup_recipient.txt` com a chave **pública** do age (ver §6) e, quando o destino estiver decidido, `rclone.conf`.

## 3. Enviar o código

No Mac, a partir da `main` já revista (nada de alterações locais por enviar):

```bash
git archive --format=tar.gz -o /tmp/vn-invoice.tar.gz main
```

```bash
scp -i ~/.ssh/vn_invoice_contabo /tmp/vn-invoice.tar.gz deploy@173.249.41.218:/tmp/
```

No servidor:

```bash
mkdir -p /srv/vn-invoice/app && tar -xzf /tmp/vn-invoice.tar.gz -C /srv/vn-invoice/app && rm /tmp/vn-invoice.tar.gz
cd /srv/vn-invoice/app/deploy/production
cp -n app.env.example app.env && chmod 600 app.env
```

Preencher no `app.env` só valores públicos: `APP_VERSION` (o commit curto, `git rev-parse --short main` no Mac) e `TURNSTILE_SITE_KEY`.

## 4. Primeiro arranque

```bash
cd /srv/vn-invoice/app/deploy/production
docker compose --env-file app.env build
docker compose --env-file app.env up -d db
docker compose --env-file app.env run --rm tools migrate
docker compose --env-file app.env up -d app
curl -s http://127.0.0.1:3000/api/health
```

Deve responder `{"status":"ok"}`. Depois troca-se o Caddy da página provisória pelo de produção (os dois usam as portas 80/443):

```bash
docker compose -f /srv/vn-invoice/app/placeholder/compose.yaml down
docker compose --env-file app.env up -d caddy
docker compose --env-file app.env logs -f caddy
```

Reversão do Caddy: `docker compose --env-file app.env stop caddy` e `docker compose -f /srv/vn-invoice/app/placeholder/compose.yaml up -d`.

Primeiro administrador do backoffice (sem senha; a pessoa define-a pelo link do email e activa os dois passos):

```bash
docker compose --env-file app.env run --rm tools bootstrap --email <email> --name "<nome>"
```

## 5. Verificar

- `https://vninvoice.co.ao/api/health` responde `ok`; `https://vninvoice.co.ao/robots.txt` diz `Disallow: /`.
- `curl -sI https://vninvoice.co.ao | grep -i x-robots-tag` mostra `noindex, nofollow`.
- Registo, entrada e nova senha mostram o Turnstile e aceitam um envio real; os emails chegam (SPF, DKIM e DMARC do Resend).
- `https://admin.vninvoice.co.ao` abre a entrada da equipa; `https://admin.vninvoice.co.ao/app` dá 404.
- `docker compose --env-file app.env logs app` sem valores de segredos (a aplicação nunca os escreve).
- Nenhuma porta nova de fora: `sudo ss -tlnp` mostra 3000 só em `127.0.0.1` e o Postgres sem portas.

## 6. Cópias de segurança cifradas

Uma vez, **no Mac**: `age-keygen -o ~/vn-invoice-backup.key` (chave privada; guardar fora do servidor, com cópia num cofre). A linha `# public key: age1…` vai para o servidor:

```bash
printf '%s\n' 'age1...' > /srv/vn-invoice/secrets/backup_recipient.txt
```

Cron do utilizador `deploy` (`crontab -e`), todos os dias às 04:15 de Luanda:

```
15 3 * * * /srv/vn-invoice/app/deploy/production/backup.sh >> /srv/vn-invoice/backups/backup.log 2>&1
```

O script cifra o `pg_dump` sem o deixar em claro no disco, grava o SHA-256 e, com `rclone.conf`, envia para fora do servidor. **Destino por decidir** (lista de custos). Sem ele, a cópia fica só no servidor e o log diz isso.

**Teste de restauro (antes de abrir e depois todos os meses), no Mac:**

```bash
age -d -i ~/vn-invoice-backup.key -o backups/prod.dump vn-invoice-AAAAMMDD-HHMMSS.dump.age
```

```bash
(cd backups && shasum -a 256 prod.dump > prod.dump.sha256) && RESTORE_CHECK_OFFLINE=1 npm run db:restore-check backups/prod.dump
```

Restaura numa base temporária do Postgres local, confere cada PDF com o SHA-256, confirma os triggers e apaga a base temporária. Apagar `backups/prod.dump` no fim (dados reais).

## 7. Actualizar e voltar atrás

1. Na `main` revista: passo 3 com o novo código e `APP_VERSION` novo no `app.env`.
2. Cópia de segurança antes de qualquer migração: `./backup.sh`.
3. `docker compose --env-file app.env build && docker compose --env-file app.env run --rm tools migrate && docker compose --env-file app.env up -d app`.
4. Voltar atrás sem migrações novas: repor o `APP_VERSION` anterior e `docker compose --env-file app.env up -d app` (a imagem antiga continua no servidor). Com migrações, nunca se desfazem: migração correctiva.

## 8. Pendente nesta fase

- Sentry (cloud) com limpeza de dados e teste do `beforeSend`; Umami (D-05).
- Monitorização externa e página de estado (serviço por escolher).
- Destino das cópias fora do servidor.
- Termos e privacidade publicados (J-08, J-13).
