# Segredos de produção (Docker secrets)

> Criado a 03/11/2026. Aplica-se ao servidor descrito em [`servidor-contabo.md`](servidor-contabo.md). O compose de produção está em `deploy/production/compose.yaml` (05/11/2026); a lista completa dos ficheiros a criar está em [`deploy-producao.md`](deploy-producao.md) §2.

## Regra

Os segredos de produção ficam **só** em ficheiros em `/srv/vn-invoice/secrets/` no servidor (pasta 700, ficheiros 600, dono `deploy`). Nunca no Git, no `.env.local`, na imagem Docker, em capturas de ecrã, no chat ou em logs. Quem copia um segredo da consola do fornecedor para o servidor é **o responsável**; o assistente não lê, não escreve e não transporta valores de segredos.

## Como a aplicação os lê

Cada segredo da lista abaixo pode vir do ambiente (`NOME=...`, uso local) ou de um ficheiro (`NOME_FILE=/run/secrets/nome`, produção). A leitura acontece uma vez, no arranque do servidor Next.js (`src/instrumentation.ts` → `src/lib/server/secret-files.ts`), antes do primeiro pedido. Se os dois estiverem definidos, ou se o ficheiro faltar ou estiver vazio, o servidor não arranca e a mensagem diz qual é o nome, nunca o valor. A quebra de linha no fim do ficheiro é ignorada.

| Variável | Ficheiro sugerido |
|---|---|
| `DATABASE_URL` | `database_url` |
| `BETTER_AUTH_SECRET` | `better_auth_secret` |
| `PLATFORM_AUTH_SECRET` (backoffice da equipa, D-33; obrigatório em produção, diferente do anterior) | `platform_auth_secret` |
| `RESEND_API_KEY` | `resend_api_key` |
| `TURNSTILE_SECRET_KEY` | `turnstile_secret_key` |
| `CHATWOOT_HMAC_SECRET` | `chatwoot_hmac_secret` |
| `CHATWOOT_REPORTS_TOKEN` (indicadores do Chatwoot no backoffice) | `chatwoot_reports_token` |
| `EASYPAY_CLIENT_SECRET`, `EASYPAY_WIDGET_API_KEY`, `EASYPAY_WEBHOOK_SECRET` | `easypay_client_secret`, `easypay_widget_api_key`, `easypay_webhook_secret` |
| `VAPID_PRIVATE_KEY` (notificações push) | `vapid_private_key` |
| `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET` (Brevo, comercial; só com `BREVO_ENABLED=true`, etapa B2 de `docs/brevo.md`) | `brevo_api_key`, `brevo_webhook_secret` |

Valores públicos (`TURNSTILE_SITE_KEY`, `CHATWOOT_WEBSITE_TOKEN`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `CHATWOOT_BASE_URL`, `CHATWOOT_ACCOUNT_ID`, `BETTER_AUTH_URL`, `PLATFORM_AUTH_URL`, `EMAIL_FROM`) e interruptores (`*_ENABLED`) continuam como variáveis normais.

## Turnstile: copiar a chave secreta rodada (D-16)

A chave foi rodada a 03/11/2026 e ninguém a leu desde então. Para a pôr em produção, o responsável:

1. Abre a Cloudflare em Turnstile, widget «VN INVOICE produção», e copia a **Secret key** (e a **Site key**, que é pública).
2. No Mac, abre a sessão no servidor: `ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218`.
3. Escreve o ficheiro sem deixar o valor no histórico do shell:
   ```bash
   install -m 600 /dev/null /srv/vn-invoice/secrets/turnstile_secret_key
   read -rs TS && printf '%s' "$TS" > /srv/vn-invoice/secrets/turnstile_secret_key && unset TS
   ```
   (`read -rs` não mostra o que se cola; carregar Enter no fim.)
4. Confirma só o tamanho, nunca o conteúdo: `wc -c /srv/vn-invoice/secrets/turnstile_secret_key`.
5. Limpa a área de transferência do Mac (copiar outro texto qualquer).

Para ter a certeza de que não se copiou a site key (24 caracteres, também começa por `0x4AA`), compara-se o ficheiro com ela, que é pública: `grep -qx '<site key>' ficheiro && echo ERRADO`. A secret key tem cerca de 35 caracteres.

**Prova definitiva sem mostrar a chave** (05/11/2026): pergunta-se à própria Cloudflare com um token inventado. A chave sai do ficheiro directamente para `challenges.cloudflare.com`, como a app fará, e só se imprime o código de erro:

```bash
curl -s https://challenges.cloudflare.com/turnstile/v0/siteverify --data-urlencode "secret@/srv/vn-invoice/secrets/turnstile_secret_key" --data-urlencode "response=teste" | grep -o '"error-codes":\[[^]]*\]'
```

`invalid-input-response` quer dizer que a chave é aceite (só o token inventado é recusado). `invalid-input-secret` quer dizer que a chave está errada ou foi rodada: volta-se ao passo 1. Códigos segundo developers.cloudflare.com, «Server-side validation».

**Estado:** a 03/11/2026 o responsável copiou a chave secreta para `/srv/vn-invoice/secrets/turnstile_secret_key` (ficheiro 600, dono `deploy`). A primeira tentativa ficou com outro texto e a segunda com a site key; ambas foram substituídas. A prova final é o registo e o login a aceitarem o desafio no primeiro deploy (Fase 8).

O mesmo procedimento serve para os outros segredos da tabela.

## No `compose.production.yaml` (Fase 8)

```yaml
services:
  app:
    environment:
      TURNSTILE_ENABLED: "true"
      TURNSTILE_SITE_KEY: "<site key pública>"
      TURNSTILE_SECRET_KEY_FILE: /run/secrets/turnstile_secret_key
    secrets:
      - turnstile_secret_key
secrets:
  turnstile_secret_key:
    file: /srv/vn-invoice/secrets/turnstile_secret_key
```

O Compose monta o ficheiro em `/run/secrets/` só dentro do contentor; não fica na imagem nem em `docker inspect`.

## Verificação depois do deploy

- O registo, o login e o pedido de nova senha mostram o desafio e aceitam um envio real.
- Um envio sem token é recusado pelo servidor.
- `docker compose logs app` não contém o valor (procurar pelos primeiros caracteres não é preciso: a aplicação nunca escreve segredos no log).

## Rodar um segredo

Gerar o novo valor no fornecedor, substituir o ficheiro com o mesmo procedimento e reiniciar só a aplicação (`docker compose up -d app`). No `BETTER_AUTH_SECRET`, rodar invalida as sessões abertas e muda a chave dos hashes da auditoria (`auditHashKey`); planear antes.
