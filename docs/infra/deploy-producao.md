# Deploy de produção (Fase 8)

> Criado a 05/11/2026, revisto no mesmo dia (Sentry, Umami, publicação dos planos, pasta do código). Servidor: [`servidor-contabo.md`](servidor-contabo.md). Segredos: [`segredos-producao.md`](segredos-producao.md).
> Ficheiros: `Dockerfile`, `.dockerignore` e `deploy/production/` (`compose.yaml`, `Caddyfile`, `app.env.example`, `tools-entrypoint.sh`, `backup.sh`).
> **Quem corre os comandos no servidor é o responsável.** O assistente prepara e revê, não entra no servidor nem vê segredos.

## 0. O que fica no ar e o que não fica

| Endereço | O quê |
|---|---|
| `https://vninvoice.co.ao` | Entrada, registo e área de cliente (`/app`) |
| `https://admin.vninvoice.co.ao` | Backoffice da equipa (D-33). Registo DNS `admin` (A → 173.249.41.218) criado a 05/11/2026 |
| `https://tickets.vninvoice.co.ao` | VN Tickets & Events, **outro produto** no mesmo servidor (`/srv/vn-tickets`). Aqui só existe o encaminhamento no `Caddyfile`, preparado a 29/12/2026 e **por aplicar** (§3.1). Registo DNS `tickets` por criar |
| ~~`https://pagamentos-teste.vninvoice.co.ao`~~ | Saiu do `Caddyfile` a 24/11/2026 (o webhook da EasyPay é `https://vninvoice.co.ao/api/webhooks/easypay`); o registo DNS apaga-se na Cloudflare depois de o `Caddyfile` novo estar no servidor |

- **Indexação só das páginas públicas (D-35, revisto a 05/11/2026).** O `robots.txt` abre entrar, registar, recuperar a senha e termos e proíbe o resto; as outras páginas levam `noindex, nofollow`; o backoffice leva sempre `X-Robots-Tag`. Nenhuma página afirma certificação ou homologação da AGT.
- **AGT desligada** (`AGT_ENVIRONMENT=disabled`): a emissão fiscal continua bloqueada até à Fase 9.
- **EasyPay desligada** até o segredo estar no servidor; o ensaio real (D-34) liga-a com autorização.
- **Planos:** a semente traz a versão 1 em rascunho. Publica-se no backoffice depois do primeiro arranque (passo 10; D-04 decidido a 05/11/2026: preços sem IVA, com o Imposto do Selo já incluído).
- **Sentry e Umami** ligam-se no `app.env` (passo 5). Os eventos do Sentry vão limpos (sem utilizador, IP, cabeçalhos, cookies, corpos, NIF, email ou tokens); o Umami só conta as páginas públicas em `vninvoice.co.ao`.

## 1. Passo a passo do primeiro deploy

Os passos 1 a 3 correm uma vez. Cada bloco é para copiar inteiro. Onde aparece `<...>`, substitui-se pelo valor indicado.

### Passo 1. Preparar o servidor

No Mac:

```bash
ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218
```

No servidor:

```bash
sudo apt-get update && sudo apt-get install -y age rclone
mkdir -p /srv/vn-invoice/backups && chmod 700 /srv/vn-invoice/backups
dig +short admin.vninvoice.co.ao @8.8.8.8
```

O `dig` tem de mostrar `173.249.41.218`.

### Passo 2. Segredos gerados no servidor

Nunca aparecem no ecrã. O `noclobber` impede que se escreva por cima de um ficheiro que já exista: voltar a gerar a senha do Postgres depois de a base estar criada deixava a aplicação sem acesso.

```bash
cd /srv/vn-invoice/secrets
umask 077
set -o noclobber
openssl rand -hex 32 > postgres_password
printf 'postgresql://vninvoice:%s@db:5432/vninvoice' "$(cat postgres_password)" > database_url
openssl rand -base64 48 | tr -d '\n' > better_auth_secret
openssl rand -base64 48 | tr -d '\n' > platform_auth_secret
set +o noclobber
wc -c postgres_password database_url better_auth_secret platform_auth_secret
```

O `wc -c` mostra só os tamanhos: 65 (a senha e uma quebra de linha, que o Postgres ignora), cerca de 105, 64 e 64.

### Passo 3. Chave do Resend e confirmação do Turnstile

**Resend:** em resend.com, «Domains», o `vninvoice.co.ao` tem de estar «Verified» (os registos DNS já existem). Em «API Keys» cria-se uma chave «Sending access» só para o domínio `vninvoice.co.ao` e copia-se. No servidor:

```bash
cd /srv/vn-invoice/secrets
install -m 600 /dev/null resend_api_key
read -rs K && printf '%s' "$K" > resend_api_key && unset K
wc -c resend_api_key
```

O `read -rs` não mostra o que se cola; carrega-se Enter no fim. Depois copia-se outro texto qualquer no Mac, para a chave sair da área de transferência.

**Turnstile:** a chave secreta já está no servidor. Confirma-se sem a mostrar:

```bash
curl -s https://challenges.cloudflare.com/turnstile/v0/siteverify --data-urlencode "secret@/srv/vn-invoice/secrets/turnstile_secret_key" --data-urlencode "response=teste" | grep -o '"error-codes":\[[^]]*\]'
```

Tem de aparecer `invalid-input-response`. Na Cloudflare, o widget «VN INVOICE produção» tem de ter os nomes `vninvoice.co.ao` e `admin.vninvoice.co.ao` na lista de hostnames.

**Token do Sentry para os source maps (pilhas de erro legíveis).** Só se usa durante a construção da imagem: envia os mapas do código para o Sentry e apaga-os logo a seguir; nunca fica na imagem. Em sentry.io, organização `vn-invoice`, Settings, «Auth Tokens» (tokens da organização), «Create New Token», com o nome «build VN INVOICE». Copia-se o token (só aparece uma vez). No servidor:

```bash
cd /srv/vn-invoice/secrets
install -m 600 /dev/null sentry_auth_token
read -rs K && printf '%s' "$K" > sentry_auth_token && unset K
wc -c sentry_auth_token
```

Sem token, cria-se o ficheiro vazio (`install -m 600 /dev/null /srv/vn-invoice/secrets/sentry_auth_token`): o build corre na mesma, sem mapas. O token entra na construção por uma variável de ambiente só desse comando (passo 6): o Compose recente constrói com o Bake, que recusa ler o ficheiro fora da pasta do projecto («additional privileges requested: … fs.read», visto a 06/11/2026).

**Leitura pelos contentores.** O Compose (sem Swarm) liga cada segredo ao contentor com as permissões que o ficheiro tem no servidor, e a aplicação e as ferramentas correm como o utilizador `node` da imagem (uid 1000), enquanto o `deploy` é o uid 1001. Com 600, o contentor não lê e a aplicação não arranca («Não foi possível ler o ficheiro de DATABASE_URL_FILE», visto a 06/11/2026). No servidor, o uid 1000 é a conta `ubuntu` da imagem do Contabo, por isso não se dá leitura ao uid. Cria-se um grupo sem membros, `vn-secrets` (gid 10001), que só os contentores `app` e `tools` recebem (`group_add` no `compose.yaml`), e os ficheiros que a aplicação lê passam a 640 desse grupo:

```bash
getent group 10001 || echo "gid 10001 livre"
sudo groupadd --gid 10001 vn-secrets
cd /srv/vn-invoice/secrets
sudo chgrp vn-secrets database_url better_auth_secret platform_auth_secret resend_api_key turnstile_secret_key
chmod 640 database_url better_auth_secret platform_auth_secret resend_api_key turnstile_secret_key
ls -ln
```

O primeiro comando tem de dizer «gid 10001 livre». No fim, os cinco ficheiros mostram `-rw-r----- 1 1001 10001`; o `postgres_password` e o `sentry_auth_token` ficam `1001 1001` em 600 (o Postgres lê o seu como root e o token só passa na construção). A pasta continua 700, por isso ninguém no servidor chega aos ficheiros pelo grupo. Um segredo novo (`vapid_private_key`, `easypay_client_secret`) ou um ficheiro recriado com `install` leva o mesmo `chgrp` e `chmod 640`.

### Passo 4. Enviar o código

O código vem sempre da `main` no GitHub, já revista. No Mac, na pasta do projecto:

```bash
cd ~/Documents/"VN INVOICE" && git fetch origin
```

```bash
git rev-parse --short origin/main
```

Anota-se o resultado: é a versão (`APP_VERSION`).

```bash
git archive --format=tar.gz -o /tmp/vn-invoice.tar.gz origin/main
```

```bash
scp -i ~/.ssh/vn_invoice_contabo /tmp/vn-invoice.tar.gz deploy@173.249.41.218:/tmp/
```

No servidor (o código fica numa pasta própria, separada da página provisória em `/srv/vn-invoice/app/placeholder`):

```bash
mkdir -p /srv/vn-invoice/code && tar -xzf /tmp/vn-invoice.tar.gz -C /srv/vn-invoice/code && rm /tmp/vn-invoice.tar.gz
```

### Passo 5. Variáveis públicas (`app.env`)

```bash
cd /srv/vn-invoice/code/deploy/production
cp -n app.env.example app.env && chmod 600 app.env
nano app.env
```

Preencher (só valores públicos; os segredos estão nos ficheiros do passo 2 e 3):

| Variável | Valor |
|---|---|
| `APP_VERSION` | a versão anotada no passo 4 |
| `TURNSTILE_SITE_KEY` | a *site key* do widget «VN INVOICE produção» (pública) |
| `SENTRY_ENABLED` | `true` |
| `SENTRY_DSN` e `NEXT_PUBLIC_SENTRY_DSN` | os dois iguais: o DSN do projecto Sentry (Settings, Projects, `javascript-nextjsvn-invoice-app`, Client Keys) . O do browser fica dentro da imagem: para desligar o Sentry de todo, `SENTRY_ENABLED=false`, os dois DSN vazios e construir de novo (passo 6) |
| `UMAMI_ENABLED` | `true` |
| `UMAMI_WEBSITE_ID` | `effa5e22-cc0b-4d46-a469-d5f03b74abdc` (site «VN INVOICE» no Umami Cloud) |

Gravar com Ctrl+O, Enter, Ctrl+X. O resto fica como vem do exemplo.

### Passo 6. Construir e arrancar

```bash
cd /srv/vn-invoice/code/deploy/production
SENTRY_AUTH_TOKEN="$(cat /srv/vn-invoice/secrets/sentry_auth_token)" docker compose --env-file app.env build
```

O token passa só para este comando: não fica no histórico (fica lá o `$(cat …)`), nem na imagem.

Demora alguns minutos. Depois:

```bash
docker compose --env-file app.env up -d db
docker compose --env-file app.env run --rm tools migrate
docker compose --env-file app.env up -d app
sleep 10 && curl -s http://127.0.0.1:3000/api/health
```

Tem de responder `{"status":"ok"}`. Se não, `docker compose --env-file app.env logs app` mostra porquê (sem valores de segredos).

### Passo 7. Trocar o Caddy da página provisória pelo de produção

Os dois usam as portas 80 e 443, por isso um sai antes de o outro entrar:

```bash
docker compose -f /srv/vn-invoice/app/placeholder/compose.yaml down
docker compose --env-file app.env up -d caddy
docker compose --env-file app.env logs -f caddy
```

Espera-se por «certificate obtained successfully» para os nomes do Caddyfile e sai-se com Ctrl+C. Para voltar atrás: `docker compose --env-file app.env stop caddy` e `docker compose -f /srv/vn-invoice/app/placeholder/compose.yaml up -d`.

### Passo 7b. Cloudflare à frente (feito a 07/11/2026)

**Porquê.** Medido a 06 e 07/11/2026 a partir de Luanda: o servidor entrega um ficheiro de 370 KB em 15 ms localmente, mas a rota até Angola dá 7–50 KB/s e corta ligações SSH. Na Hetzner (Alemanha e Finlândia) mediu-se o mesmo, por isso mudar de servidor não resolve. A Cloudflare tem um ponto em Luanda («LAD»): a ligação e os ficheiros estáticos ficam perto de quem visita.

**Como ficou.**

- Zona `vninvoice.co.ao` na conta Cloudflare do responsável, plano gratuito. Os registos foram copiados um a um da Interweb (importação de ficheiro de zona, sem proxy) e só depois se trocaram os nameservers na Interweb («Gestão de Nameservers»). Sem DNSSEC.
- SSL/TLS «Full (strict)»: a Cloudflare liga à origem por HTTPS e exige o certificado válido do Caddy. TLS mínimo 1.2.
- Proxy (nuvem laranja) só em `@`, `www` e `admin`. O `tickets` (VN Tickets, §3.1) também o leva, quando for criado. O `pagamentos-teste` estava em «DNS only» e sai (24/11/2026). Os registos do Resend nunca levam proxy.
- Desligados: «Email Address Obfuscation» (reescreve o HTML e choca com a CSP) e «Bot Preference Sync» (acrescenta ao `robots.txt` um bloco `User-agent: *` / `Allow: /` que anula o `Disallow: /` decidido a 05/11/2026). «Always Use HTTPS» fica desligado: o Caddy já redirecciona e a porta 80 tem de chegar ao Caddy para renovar os certificados.
- O Caddy só aceita o IP do visitante (`CF-Connecting-IP`) quando a ligação vem dos endereços da Cloudflare (`trusted_proxies` no `Caddyfile`, lista de cloudflare.com/ips-v4 e ips-v6) e passa-o à aplicação em `X-Forwarded-For`, que o Better Auth usa nos limites de tentativas. Conferir:

```bash
docker compose --env-file app.env logs caddy --since 10m | grep -oE '"(client_ip|remote_ip)":"[^"]*"' | paste - - | sort | uniq -c | sort -rn | head
```

Com proxy, o `remote_ip` é da Cloudflare e o `client_ip` é o do visitante; um `client_ip` da Cloudflare (`104.16`–`104.23`, `172.64`–`172.71`, `162.158`, `108.162`, …) quer dizer que a lista ou o cabeçalho falharam.

**Verificar depois de mexer na Cloudflare:** `curl -s https://vninvoice.co.ao/robots.txt | head -2` começa por `User-Agent: *` (sem texto da Cloudflare); `curl -sI https://vninvoice.co.ao/entrar | grep -i cf-ray` termina em `-LAD`.

**Voltar atrás:** desligar o proxy dos três registos (nuvem cinzenta) deixa tudo como antes, com o DNS na Cloudflare. Para tirar a Cloudflare de vez: repor os nameservers `dns1`–`dns4.interweb.ao` na Interweb (os registos lá continuam iguais).

**Renovação dos certificados com o proxy ligado.** Verificado a 24/11/2026, de fora: os certificados do Caddy (Let's Encrypt) valem de 06/11/2026 a 04/02/2027, e um pedido HTTP a `/.well-known/acme-challenge/…` através da Cloudflare chega ao Caddy (a mesma resposta `308` do Caddy, não o `301` da Cloudflare). O desafio HTTP-01 tem, por isso, caminho. A primeira renovação real acontece perto de 05/01/2027 (um terço da validade por gastar); **confirmar nessa altura** com `echo | openssl s_client -connect 173.249.41.218:443 -servername vninvoice.co.ao 2>/dev/null | openssl x509 -noout -dates` (data nova em `notAfter`) ou procurar «certificate obtained successfully» no registo do Caddy. Se falhar, usa-se o certificado de origem da Cloudflare no Caddy.

### Passo 8. Primeiro administrador do backoffice

```bash
docker compose --env-file app.env run --rm tools bootstrap --email ernestoluciano151@outlook.com --name "Ernesto Luciano"
```

Cria a conta sem senha. Em `https://admin.vninvoice.co.ao`: «Esqueceu a senha ou recebeu um convite?», o link chega ao email, define-se a senha e activa-se a verificação em dois passos.

### Passo 9. Verificar

- `https://vninvoice.co.ao/api/health` responde `ok`; `https://vninvoice.co.ao/robots.txt` mostra `Allow` para `/entrar`, `/registar`, `/recuperar-senha` e `/termos` e `Disallow: /`.
- `curl -sI https://admin.vninvoice.co.ao/backoffice/entrar | grep -i x-robots-tag` mostra `noindex, nofollow`.
- Registo, entrada e nova senha mostram o Turnstile e aceitam um envio real; os emails chegam.
- `https://admin.vninvoice.co.ao` abre a entrada da equipa; `https://admin.vninvoice.co.ao/app` dá 404.
- `sudo ss -tlnp` mostra a 3000 só em `127.0.0.1` e o Postgres sem portas.
- **Sentry:** `docker compose --env-file app.env run --rm tools sentry-check` envia um erro de ensaio com dados inventados. No Sentry, em Issues, o erro aparece com `[email]`, `[número]`, `[iban]`, `[telefone]` e `[token]` no lugar dos dados, sem utilizador nem cabeçalhos. Marca-se como resolvido. Com o token do passo 3, em Releases aparece a versão `APP_VERSION` e os erros do browser mostram o código original nas pilhas.
- **Umami:** abrir `https://vninvoice.co.ao/entrar` num browser normal (sem «Do Not Track»); a visita aparece em cloud.umami.is, site «VN INVOICE», em poucos minutos.

### Passo 10. Publicar os planos (D-04)

No backoffice, em Comercial, Catálogo de planos: «Publicar» em cada rascunho (Start, Essencial, Pro, Max e Enterprise), com o motivo, por exemplo «Preços sem IVA, com o Imposto do Selo incluído, decididos pelo responsável a 05/11/2026 (D-04)». Cada publicação fica na auditoria e **não se desfaz**: uma versão publicada não muda, um preço novo pede uma versão nova. Os pedidos de plano só funcionam com a EasyPay ligada (ensaio D-34).

## 2. Cópias de segurança cifradas

Uma vez, **no Mac**:

```bash
age-keygen -o ~/vn-invoice-backup.key
```

A chave privada fica com o responsável, nunca no servidor: o conteúdo do ficheiro vai para as notas do item `vn-invoice-backup.key` na app Palavras-passe do Mac (sincronizada pelo iCloud) e a linha `AGE-SECRET-KEY-1…` para o porta-chaves «início de sessão» (serviço `vn-invoice-backup-age`, comando abaixo), **antes** de a pública ir para o servidor. Sem ela nenhuma cópia abre. O comando mostra a linha `Public key: age1…`; essa vai para o servidor:

```bash
printf '%s\n' '<age1... a chave pública>' > /srv/vn-invoice/secrets/backup_recipient.txt
```

Cron do utilizador `deploy` (`crontab -e`), todos os dias às 04:15 de Luanda:

```
15 3 * * * /srv/vn-invoice/code/deploy/production/backup.sh >> /srv/vn-invoice/backups/backup.log 2>&1
```

Correr uma vez à mão para confirmar: `/srv/vn-invoice/code/deploy/production/backup.sh && ls -l /srv/vn-invoice/backups`.

O script cifra o `pg_dump` sem o deixar em claro no disco, grava o SHA-256 e, com `rclone.conf`, envia para fora do servidor. Sem `rclone.conf`, a cópia fica só no servidor e o log diz isso.

**Destino fora do servidor: Backblaze B2 (D-39).** Uma vez, no site da Backblaze:

- Criar a conta escolhendo a região **EU Central** (escolhe-se no registo e não se muda depois).
- Criar um contentor (*bucket*) **privado** com o nome `vn-invoice-backups`, com **Object Lock** ligado e a cifra do lado da Backblaze ligada. Se o nome estiver ocupado, escolhe-se outro e usa-se no cron (abaixo).
- Nas definições do contentor: retenção por omissão em modo **Compliance**, **30 dias** (nenhuma cópia pode ser apagada antes disso, nem por quem tiver a chave); regras de ciclo de vida personalizadas: esconder os ficheiros 90 dias depois de enviados e apagá-los 1 dia depois de escondidos. Os 90 dias são provisórios até ao J-04.
- Em «Application Keys», criar uma chave só para esse contentor, com acesso «Read and Write» e o nome «vn-invoice-servidor». Copiar o `keyID` e a `applicationKey` (só aparece uma vez).

No servidor, a chave entra sem aparecer no ecrã nem no histórico. O comando pede cada valor pelo nome e não grava nada se algum vier vazio: em `keyID:` cola-se o `keyID` da chave do contentor (25 caracteres, não o da *Master Application Key*) e Enter; em `applicationKey:` cola-se a chave **antes** de carregar Enter (não aparece nada no ecrã). Tem de aparecer «gravado»; se não aparecer, repete-se o comando e **nunca** se cola a chave na linha de comandos (ficaria no histórico; nesse caso: `history -c`, confirmar que `grep -c '^K003' ~/.bash_history` dá 0 e apagar a chave na Backblaze).

```bash
cd /srv/vn-invoice/secrets && install -m 600 /dev/null rclone.conf
cd /srv/vn-invoice/secrets && read -rp 'keyID: ' ID && read -rsp 'applicationKey: ' K && echo && [ -n "$ID" ] && [ -n "$K" ] && printf '[offsite]\ntype = b2\naccount = %s\nkey = %s\nhard_delete = false\n' "$ID" "$K" > rclone.conf && echo "gravado" ; unset ID K
awk -F' = ' 'NF==2 {printf "%s: %d caracteres\n", $1, length($2)}' /srv/vn-invoice/secrets/rclone.conf
rclone --config /srv/vn-invoice/secrets/rclone.conf ls offsite:vn-invoice-backups
```

O `awk` mostra só os tamanhos (`account` 25, `key` 31). O `ls` não mostra nada (contentor vazio) e não dá erro; «account not found» quer dizer credenciais vazias ou erradas. Depois, a cópia à mão (acima) tem de terminar com «enviada para offsite:vn-invoice-backups» e o ficheiro aparece no contentor, na Backblaze. Com outro nome de contentor, o cron leva-o à frente: `15 3 * * * BACKUP_REMOTE=offsite:<nome> /srv/vn-invoice/code/deploy/production/backup.sh >> ...`.

Para o teste de restauro, a cópia (`.dump.age` e `.sha256`) descarrega-se do contentor no site da Backblaze para a pasta `backups/` do projecto no Mac (fora do git), e confere-se: `shasum -a 256 vn-invoice-….dump.age` tem de dar o valor do `.sha256`.

Guardar a chave no porta-chaves (uma vez; o `security` pede-a duas vezes sem a mostrar; cola-se só a linha `AGE-SECRET-KEY-1…`):

```bash
security add-generic-password -a vn-invoice -s vn-invoice-backup-age -l "VN INVOICE, chave age das cópias" -w
```

Com ela no porta-chaves, o restauro lê-a directamente (o macOS pede autorização na primeira vez):

```bash
security find-generic-password -s vn-invoice-backup-age -w | age-keygen -y
security find-generic-password -s vn-invoice-backup-age -w | age -d -i - -o backups/prod.dump backups/vn-invoice-AAAAMMDD-HHMMSS.dump.age && ls -l backups/prod.dump
```

Sem o porta-chaves, a chave entra pelo `read` do zsh (não aparece no ecrã nem passa por ficheiro): corre-se o comando e **só depois** se copia, nas notas, a linha `AGE-SECRET-KEY-1…` (74 caracteres) e se cola. Copiar o comando depois da chave substitui a área de transferência (foi o que falhou a 04/12/2026). O `age-keygen -y` tem de mostrar a mesma `age1…` que `secrets/backup_recipient.txt` no servidor; o `age -d` corre na mesma janela.

**Teste de restauro (antes de abrir e depois todos os meses), no Mac:**

```bash
read -rs 'K?Chave age: ' && echo && printf '%s\n' "$K" | age-keygen -y
printf '%s\n' "$K" | age -d -i - -o backups/prod.dump backups/vn-invoice-AAAAMMDD-HHMMSS.dump.age && ls -l backups/prod.dump; unset K
pbcopy < /dev/null
```

```bash
(cd backups && shasum -a 256 prod.dump > prod.dump.sha256) && RESTORE_CHECK_OFFLINE=1 npm run db:restore-check backups/prod.dump
```

Restaura numa base temporária do Postgres local, confere cada PDF com o SHA-256, confirma os triggers e apaga a base temporária. Apagar `backups/prod.dump` no fim (dados reais).

## 3. Actualizar e voltar atrás

Cada versão entra numa pasta nova, para não ficarem ficheiros apagados da versão anterior dentro da imagem.

1. No Mac, numa janela do Terminal que não seja a do `ssh`: passo 4 até ao `scp` (com a `main` nova). Antes, anota-se a versão que está no ar (`grep ^APP_VERSION /srv/vn-invoice/code/deploy/production/app.env` no servidor): é a de voltar atrás.
2. No servidor, cópia de segurança antes de tudo:

```bash
/srv/vn-invoice/code/deploy/production/backup.sh
```

3. Código novo numa pasta limpa, com o `app.env` de antes (e o `APP_VERSION` novo):

```bash
rm -rf /srv/vn-invoice/code.new && mkdir /srv/vn-invoice/code.new && tar -xzf /tmp/vn-invoice.tar.gz -C /srv/vn-invoice/code.new && rm /tmp/vn-invoice.tar.gz
cp /srv/vn-invoice/code/deploy/production/app.env /srv/vn-invoice/code.new/deploy/production/app.env
rm -rf /srv/vn-invoice/code.prev && mv /srv/vn-invoice/code /srv/vn-invoice/code.prev && mv /srv/vn-invoice/code.new /srv/vn-invoice/code
cd /srv/vn-invoice/code/deploy/production && sed -i 's/^APP_VERSION=.*/APP_VERSION=<versão nova>/' app.env && grep -E '^(APP_VERSION|AGT_ENVIRONMENT|AGT_TRIAL)' app.env
```

O `grep` tem de mostrar a versão nova e `AGT_ENVIRONMENT=disabled`, sem nenhuma linha `AGT_TRIAL`.

4. Construir (não toca na base) e ver as migrações por aplicar (só lê):

```bash
SENTRY_AUTH_TOKEN="$(cat /srv/vn-invoice/secrets/sentry_auth_token)" docker compose --env-file app.env build
```

```bash
docker compose --env-file app.env run --rm tools status
```

As pendentes têm de ser só as revistas para esta versão. Depois, migrar (altera a base de produção: só com autorização) e trocar a aplicação:

```bash
docker compose --env-file app.env run --rm tools migrate
```

```bash
docker compose --env-file app.env up -d app && sleep 20 && curl -s http://127.0.0.1:3000/api/health
```

No fim, `tools status` diz «Database schema is up to date!» e `https://vninvoice.co.ao/api/health` responde `{"status":"ok"}`.

5. Voltar atrás sem migrações novas: repor o `APP_VERSION` anterior no `app.env` e `docker compose --env-file app.env up -d app` (a imagem antiga continua no servidor). Com migrações, nunca se desfazem: faz-se uma migração correctiva.

O projecto do compose chama-se sempre `vn-invoice` (`name:` no `compose.yaml`), por isso a base, os certificados e as imagens são os mesmos qualquer que seja a pasta.

### 3.1 Aplicar um `Caddyfile` novo

Os passos acima trocam a aplicação e **não** o Caddy. O contentor tem o `Caddyfile` montado como ficheiro: quando a pasta do código é trocada, continua a ver o ficheiro antigo, e um `caddy reload` normal volta a ler esse. A 29/12/2026 confirmou-se, só a ler, que o Caddy no ar ainda corria a configuração anterior a 24/11/2026: com o `pagamentos-teste` e **sem o filtro do registo de erros**.

Sempre que o `Caddyfile` mudar, no servidor, em `/srv/vn-invoice/code/deploy/production`. Validar o ficheiro novo (não toca no que está no ar):

```bash
docker run --rm -v "$PWD/Caddyfile":/etc/caddy/Caddyfile:ro caddy:2.10-alpine caddy validate --config /etc/caddy/Caddyfile
```

Aplicar sem parar o Caddy, entregando o ficheiro pela entrada do comando:

```bash
docker exec -i vn-invoice-caddy-1 caddy reload --config - --adapter caddyfile < Caddyfile
```

Se a configuração for recusada, o Caddy mantém a que está no ar. Conferir o que ficou activo (só nomes, sem segredos):

```bash
curl -s http://127.0.0.1:2019/config/ | grep -oE '"host":\[[^]]*\]'
```

Voltar atrás: o mesmo comando com o `Caddyfile` anterior (`< /srv/vn-invoice/code.prev/deploy/production/Caddyfile`, ou uma cópia feita antes). Se o contentor ou o servidor reiniciarem, o Caddy lê o ficheiro que estiver nesta pasta.

**O `tickets` (29/12/2026).** Primeiro cria-se na Cloudflare o registo `A` `tickets` → 173.249.41.218, com proxy, e só depois se aplica o `Caddyfile`, para o certificado sair à primeira. O mesmo `reload` activa também as alterações de 24/11/2026, se um reinício não o tiver feito antes.

Ensaiado a 29/12/2026 num contentor isolado (`caddy:2.10-alpine`, certificados locais), a partir da configuração anterior a 24/11: o `reload` pela entrada trocou os sites, uma configuração inválida foi recusada sem mexer na activa, e os erros de `/recuperar/`, `/convite/` e da query saíram sem tokens nem cookies.

**Versões postas no servidor** (a mais recente em cima):

| Data | Versão | Vinha de | Migrações aplicadas | Notas |
|---|---|---|---|---|
| 30/12/2026 | `472ede6` | `4eee07c` | `20261230100000_payment_provider_incidents` (só aditiva: a tabela nova e vazia `payment_provider_incidents`; a única pendente no `status`), autorizada pelo responsável | Cópia `20261230-084035` enviada para a Backblaze antes. Exportação dos documentos em JSON e alerta de avarias da EasyPay. O `Caddyfile` desta versão já estava no servidor desde o reinício da Contabo (30/12, 1h25 de Luanda) e não mudou. `status` «up to date»; saúde `ok`, página inicial e entrada 200, relatórios e backoffice 307 para a entrada, conferidos de fora; paragem de cerca de 6 segundos. O alerta provou-se com a avaria real da EasyPay (`find_charge`, HTTP 401): primeira falha às 9h49 de Luanda, segunda às 9h59 e um email enviado no mesmo minuto. Voltar atrás: `APP_VERSION=4eee07c` (a tabela nova fica) |
| 19/12/2026 | `4eee07c` | `af211a7` | `20261216100000_push_subscription_removals` (só aditiva: a tabela nova e vazia `push_subscription_removals`; a única pendente no `status`), autorizada pelo responsável | Cópia `20261219-100136` enviada para a Backblaze antes. Notificações push: renovação da subscrição pelo service worker (`/api/push/subscription`), urgência normal em todos os envios e motivo de cada saída de dispositivo. `status` «up to date»; saúde `ok`, página inicial, entrada, `sw.js` (com `pushsubscriptionchange`) e `GET /api/push/subscription` 200, `POST` sem sessão 401, backoffice 307 para a entrada, conferidos de fora; sem erros no registo. Voltar atrás: `APP_VERSION=af211a7` (a tabela nova fica) |
| 16/12/2026 | `af211a7` | `cc3662a` | `20261215100000_agt_submission_release_and_pause` (só aditiva: duas colunas com valor por omissão em `agt_submission`, a tabela nova e vazia `agt_submission_release` e nova versão do `agt_submission_document_guard`; a única pendente no `status`), autorizada pelo responsável | Cópia `20261216-072608` enviada para a Backblaze antes. «Voltar a enviar» na Revisão AGT e envios parados por configuração, sem efeito porque a AGT continua desligada (`AGT_ENVIRONMENT=disabled`, sem `AGT_TRIAL_TENANT_IDS` nem `AGT_WORKER_ENABLED`). `status` «up to date»; saúde `ok`, página inicial, entrada e logótipo da AGT 200, backoffice 307 para a entrada, conferidos de fora; sem erros no registo. Voltar atrás: `APP_VERSION=cc3662a` (as colunas e a tabela novas ficam) |
| 15/12/2026 | `cc3662a` | `9a0b77a` | Nenhuma (`status` «up to date» antes e depois) | Cópia `20261215-073401` enviada para a Backblaze antes. Auditoria do backoffice com o grupo «AGT» e nomes por extenso; logótipo oficial da AGT no QR (SHA-256 `cd025c57…ec8e` servido em `/agt/agt-logo.png`, conferido de fora). A AGT continua desligada (`AGT_ENVIRONMENT=disabled`). Saúde `ok`, página inicial e entrada 200, backoffice 307 para a entrada; sem erros no registo. Voltar atrás: `APP_VERSION=9a0b77a` |
| 14/12/2026 | `9a0b77a` | `b6dcac5` | `20261214100000_agt_document_list_check` (só aditiva: uma tabela nova e vazia; a única pendente no `status`), autorizada pelo responsável | Cópia `20261214-145756` enviada para a Backblaze antes. Reconciliação diária com `listarFacturas` (F8 parte 2), página «Revisão AGT» no backoffice e QR da AGT no documento, todos sem efeito porque a AGT continua desligada (`AGT_ENVIRONMENT=disabled`, sem `AGT_TRIAL_TENANT_IDS` nem `AGT_WORKER_ENABLED`). `status` «up to date»; saúde `ok`, página inicial, entrada e logótipo da AGT 200, backoffice 307 para a entrada, conferidos de fora; sem erros no registo. Voltar atrás: `APP_VERSION=b6dcac5` (a tabela nova fica, vazia) |
| 13/12/2026 | `b6dcac5` | `8867f27` | `20261210100000_agt_document_check` e `20261211100000_agt_taxpayer_credential` (só aditivas: duas tabelas novas e vazias, só de acrescentar; as únicas pendentes no `status`), autorizadas pelo responsável | Cópia `20261213-144112` enviada para a Backblaze antes. Emails do sistema no desenho Eco-Suave (D-40); consulta na AGT (F8) e cofre das chaves (F6) sem efeito, porque a AGT continua desligada (`AGT_ENVIRONMENT=disabled`, sem `AGT_TRIAL_TENANT_IDS` nem `AGT_WORKER_ENABLED`). `status` «up to date»; saúde `ok`, página inicial, entrada e logótipo dos emails 200, backoffice 307 para a entrada, conferidos de fora; sem erros no registo. Voltar atrás: `APP_VERSION=8867f27` (as tabelas novas ficam, vazias) |
| 08/12/2026 | `8867f27` | `a05a126` | `20261208100000_document_agt_correction` (só aditiva: coluna vazia, índice, chave estrangeira, verificação e nova versão do `document_guard`; a única pendente no `status`) | Cópia com o `backup.sh` antes. «Informação fiscal» (F9) e correcção de um rejeitado (F7); nada aparece porque nenhum documento tem número da AGT (`AGT_ENVIRONMENT=disabled`). `status` «up to date» no servidor; saúde `ok`, página inicial e entrada 200, conferidas de fora. Voltar atrás: `APP_VERSION=a05a126` |
| 08/12/2026 | `a05a126` | `1a4bd55` | `20261207100000_agt_submissions` (só aditiva; a única pendente no `status`) | Cópia `20261208-064212` enviada para a Backblaze antes. Rodapé com `suporte@` e `info@` (D-36) e emissão AGT de homologação (fica fechada: `AGT_ENVIRONMENT=disabled`). Saúde `ok` e rodapé conferidos de fora. Voltar atrás: `APP_VERSION=1a4bd55` |

## 4. Pendente nesta fase

- ~~Backblaze e primeiro restauro real~~: feito a 04/12/2026 (§2). Repetir o teste de restauro todos os meses. ~~Criar a conta do UptimeRobot (§5)~~: conta criada a 08/11/2026 e avisos por email a chegar ao responsável (visto a 29/12/2026 numa captura: ensaio de falha e reposição e um aviso de falha do monitor «aplicação e base», todos de 08/11/2026).
- Termos e privacidade publicados (J-08, J-13): à espera do jurista; o inventário dos dados está em `docs/compliance/inventario-dados-pessoais.md`. A Cloudflare (proxy desde 07/11/2026) passa a ser subcontratante e entra no inventário e na política.
- ~~Os avisos do `reverse_proxy` no registo do Caddy mostram o caminho completo~~: resolvido a 24/11/2026. Ensaiado com o `caddy:2.10-alpine`: o registo de erros (`http.log.error`) levava o pedido inteiro, com o token no caminho e todos os cabeçalhos (incluindo cookies). O `log default` das opções globais passou a ter o mesmo filtro do registo de acessos.
- Confirmar perto de 05/01/2027 a primeira renovação dos certificados atrás da Cloudflare (passo 7b).

## 5. Monitorização externa e página de estado (D-38)

Depois do passo 9, em uptimerobot.com, conta no plano gratuito, com os avisos para o email do responsável. Três monitores, de 5 em 5 minutos:

| Nome | Tipo | Endereço | Falha quando |
|---|---|---|---|
| VN INVOICE · aplicação e base | Keyword | `https://vninvoice.co.ao/api/health` | a palavra `"status":"ok"` não aparece (a base não responde ou o site caiu) |
| VN INVOICE · entrada | HTTP(s) | `https://vninvoice.co.ao/entrar` | a página não responde com sucesso |
| VN INVOICE · backoffice | HTTP(s) | `https://admin.vninvoice.co.ao/backoffice/entrar` | a página não responde com sucesso |

Se o plano o deixar, junta-se o aviso de expiração do certificado e do domínio `vninvoice.co.ao`.

**Página de estado:** «Status pages», nova página com o nome «VN INVOICE» e só os dois primeiros monitores (o backoffice fica de fora). O texto não fala de certificação nem de homologação. O endereço pode dar-se aos clientes mais tarde.

**Ensaio:** com tudo no ar, `docker compose --env-file app.env stop app` no servidor; em menos de 10 minutos chega o email de falha; `docker compose --env-file app.env up -d app` e chega o de reposição.

