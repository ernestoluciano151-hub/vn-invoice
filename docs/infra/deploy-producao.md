# Deploy de produção (Fase 8)

> Criado a 05/11/2026, revisto no mesmo dia (Sentry, Umami, publicação dos planos, pasta do código). Servidor: [`servidor-contabo.md`](servidor-contabo.md). Segredos: [`segredos-producao.md`](segredos-producao.md).
> Ficheiros: `Dockerfile`, `.dockerignore` e `deploy/production/` (`compose.yaml`, `Caddyfile`, `app.env.example`, `tools-entrypoint.sh`, `backup.sh`).
> **Quem corre os comandos no servidor é o responsável.** O assistente prepara e revê, não entra no servidor nem vê segredos.

## 0. O que fica no ar e o que não fica

| Endereço | O quê |
|---|---|
| `https://vninvoice.co.ao` | Entrada, registo e área de cliente (`/app`) |
| `https://admin.vninvoice.co.ao` | Backoffice da equipa (D-33). Registo DNS `admin` (A → 173.249.41.218) criado a 05/11/2026 |
| `https://pagamentos-teste.vninvoice.co.ao` | Só o webhook do ensaio em desenvolvimento (túnel); sai quando deixar de ser preciso |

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

Sem token, cria-se o ficheiro vazio (`install -m 600 /dev/null /srv/vn-invoice/secrets/sentry_auth_token`): o build corre na mesma, sem mapas. O compose pede que o ficheiro exista.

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
docker compose --env-file app.env build
```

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

A chave privada fica no Mac (com cópia num cofre), nunca no servidor. O comando mostra a linha `Public key: age1…`; essa vai para o servidor:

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

No servidor, a chave entra sem aparecer no ecrã nem no histórico (primeiro cola-se o `keyID` e Enter, depois a `applicationKey` e Enter):

```bash
cd /srv/vn-invoice/secrets
install -m 600 /dev/null rclone.conf
read -r ID && read -rs K && printf '[offsite]\ntype = b2\naccount = %s\nkey = %s\nhard_delete = false\n' "$ID" "$K" > rclone.conf && unset ID K
rclone --config /srv/vn-invoice/secrets/rclone.conf ls offsite:vn-invoice-backups
```

O `ls` não mostra nada (contentor vazio) e não dá erro. Depois, a cópia à mão (acima) tem de terminar com «enviada para offsite:vn-invoice-backups» e o ficheiro aparece no contentor, na Backblaze. Com outro nome de contentor, o cron leva-o à frente: `15 3 * * * BACKUP_REMOTE=offsite:<nome> /srv/vn-invoice/code/deploy/production/backup.sh >> ...`.

Para o teste de restauro, a cópia descarrega-se do contentor no site da Backblaze para a pasta `backups/` do projecto no Mac.

**Teste de restauro (antes de abrir e depois todos os meses), no Mac:**

```bash
age -d -i ~/vn-invoice-backup.key -o backups/prod.dump vn-invoice-AAAAMMDD-HHMMSS.dump.age
```

```bash
(cd backups && shasum -a 256 prod.dump > prod.dump.sha256) && RESTORE_CHECK_OFFLINE=1 npm run db:restore-check backups/prod.dump
```

Restaura numa base temporária do Postgres local, confere cada PDF com o SHA-256, confirma os triggers e apaga a base temporária. Apagar `backups/prod.dump` no fim (dados reais).

## 3. Actualizar e voltar atrás

Cada versão entra numa pasta nova, para não ficarem ficheiros apagados da versão anterior dentro da imagem.

1. No Mac, passo 4 até ao `scp` (com a `main` nova).
2. No servidor, cópia de segurança antes de tudo:

```bash
/srv/vn-invoice/code/deploy/production/backup.sh
```

3. Código novo numa pasta limpa, com o `app.env` de antes (e o `APP_VERSION` novo):

```bash
rm -rf /srv/vn-invoice/code.new && mkdir /srv/vn-invoice/code.new && tar -xzf /tmp/vn-invoice.tar.gz -C /srv/vn-invoice/code.new && rm /tmp/vn-invoice.tar.gz
cp /srv/vn-invoice/code/deploy/production/app.env /srv/vn-invoice/code.new/deploy/production/app.env
rm -rf /srv/vn-invoice/code.prev && mv /srv/vn-invoice/code /srv/vn-invoice/code.prev && mv /srv/vn-invoice/code.new /srv/vn-invoice/code
cd /srv/vn-invoice/code/deploy/production && nano app.env
```

4. Construir, migrar e trocar a aplicação:

```bash
docker compose --env-file app.env build && docker compose --env-file app.env run --rm tools migrate && docker compose --env-file app.env up -d app
```

5. Voltar atrás sem migrações novas: repor o `APP_VERSION` anterior no `app.env` e `docker compose --env-file app.env up -d app` (a imagem antiga continua no servidor). Com migrações, nunca se desfazem: faz-se uma migração correctiva.

O projecto do compose chama-se sempre `vn-invoice` (`name:` no `compose.yaml`), por isso a base, os certificados e as imagens são os mesmos qualquer que seja a pasta.

## 4. Pendente nesta fase

- Criar as contas do UptimeRobot (§5) e da Backblaze (§2) e o primeiro restauro real de uma cópia de produção.
- Termos e privacidade publicados (J-08, J-13): à espera do jurista; o inventário dos dados está em `docs/compliance/inventario-dados-pessoais.md`.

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

