# Ensaio do pagamento com valores reais (D-34)

> Autorizado pelo responsável a 04/11/2026: «vamos testar com valores reais, começando pelo plano start, se
> funcionar então todos irão funcionar». É a **única** excepção à regra de não usar produção em testes, e só para
> este ensaio manual. Os testes automáticos nunca usam a EasyPay de produção.

## O que se prova

1. A aplicação obtém o token e gera uma referência real na EasyPay (plano START, 1 mês, preço do catálogo).
2. O responsável paga a referência no Multicaixa Express, num ATM ou no internet banking.
3. A EasyPay envia o webhook para `https://pagamentos-teste.vninvoice.co.ao/api/webhooks/easypay`.
4. O servidor regista o aviso, confirma a cobrança na API (`Success`, mesmo valor, mesmo identificador) e
   activa o plano. A página da Subscrição mostra o plano activo sem recarregar à mão.

Se o webhook não chegar, a reconsulta de 5 em 5 minutos activa o plano na mesma (fica anotado no relatório).

## Quem faz o quê

| Passo | Quem |
|---|---|
| Registo DNS `pagamentos-teste` → 173.249.41.218 | ✅ Feito a 04/11/2026 (gestor de DNS do interweb.ao) |
| Caddy no Contabo só com a rota do webhook | Responsável corre os comandos abaixo, ou autoriza o agente a corrê-los |
| Credenciais de produção no `.env.production.local` | **Só o responsável.** O agente nunca as vê nem as escreve |
| Webhook no portal da EasyPay | Responsável (portal de produção) |
| Pôr o START à venda só para a sua empresa | Agente ou responsável: `node --env-file=.env.local scripts/live-payment-start.ts --email <email>` |
| Gerar a referência na aplicação | Responsável |
| **Pagar a referência** | **Só o responsável** |

## 1. Servidor (Contabo)

Os ficheiros estão no repositório em `deploy/placeholder/`: o `Caddyfile` ganhou o site
`pagamentos-teste.vninvoice.co.ao` (só `POST /api/webhooks/easypay`, até 16 KB, tudo o resto 404) e o
`compose.yaml` passa o Caddy para a rede do anfitrião, para chegar ao túnel em `127.0.0.1:18080`. Com isso as
portas 80 e 443 passam a obedecer ao UFW; abre-se 443/UDP para o HTTP/3 continuar como estava.

No Mac, na pasta do projecto:

```bash
ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218 'cd /srv/vn-invoice/app/placeholder && cp Caddyfile Caddyfile.bak-20261104 && cp compose.yaml compose.yaml.bak-20261104'
```

```bash
scp -i ~/.ssh/vn_invoice_contabo deploy/placeholder/Caddyfile deploy/placeholder/compose.yaml deploy@173.249.41.218:/srv/vn-invoice/app/placeholder/
```

```bash
ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218 'sudo ufw allow 443/udp comment "HTTP/3 do Caddy" && cd /srv/vn-invoice/app/placeholder && docker compose up -d && docker compose ps'
```

Verificar: `https://vninvoice.co.ao` continua a responder; `https://pagamentos-teste.vninvoice.co.ao/` responde
404; um `POST` à rota do webhook sem túnel responde 502. Para voltar atrás: repor os dois `.bak-20261104` e
`docker compose up -d`.

## 2. Credenciais (só o responsável)

Num ficheiro **novo** `.env.production.local` (ignorado pelo Git, como os outros `.env*`). O Next só o lê em
`next build` e `next start`; o `npm run dev`, os testes e o e2e lêem o `.env.local` e **nunca** vêem estas
credenciais. Valores do portal da EasyPay (página de credenciais e separador Programador da aplicação de
referências «VERSAO REF BCS»):

```
EASYPAY_ENVIRONMENT=production
EASYPAY_ALLOW_PRODUCTION=true
EASYPAY_TOKEN_URL=https://login.microsoftonline.com/auth.appypay.co.ao/oauth2/token
EASYPAY_TOKEN_RESOURCE=<Merchant Resource, um UUID>
EASYPAY_CLIENT_ID=<client_id>
EASYPAY_CLIENT_SECRET=<client_secret>
EASYPAY_REF_METHOD=REF_<chave do método da aplicação de referências>
TURNSTILE_ENABLED=false
```

- O `resource` é o «Merchant_Resource» da operação «Get a token». O valor de exemplo da documentação é do
  ambiente de teste; se o portal não o mostrar, é o gestor comercial da EasyPay que o indica.
- `TURNSTILE_ENABLED=false`: as chaves do `.env.local` são as de teste da Cloudflare, que a aplicação recusa em
  modo de produção (verificado: o build pára), e as de produção só servem no domínio `vninvoice.co.ao`. Só se
  desliga neste ensaio local.
- Mesmo que estas variáveis fossem parar ao `.env.local`, o `npm run dev` recusava a EasyPay de produção (exige
  `NODE_ENV=production`) e os pagamentos ficavam desligados.
- No fim do ensaio, apagar o `.env.production.local`.

## 3. Aplicação em modo de produção, no Mac

Parar o servidor de desenvolvimento (a porta 3000 tem de ficar livre). O build verificado a 04/11/2026 compila
com o Turnstile desligado. Depois:

```bash
npm run build
```

```bash
npm start
```

Noutra janela, o túnel até ao servidor (fica aberto enquanto durar o ensaio):

```bash
ssh -N -R 127.0.0.1:18080:127.0.0.1:3000 -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218
```

## 4. Webhook no portal da EasyPay (responsável)

Na aplicação de referências, separador Programador: «Activar webhook». Em Webhooks, «Novo webhook»:

| Campo | Valor |
|---|---|
| Adesão | a aplicação de referências |
| Nome | VN INVOICE ensaio |
| URL | `https://pagamentos-teste.vninvoice.co.ao/api/webhooks/easypay` |
| Método HTTP | POST |
| Tipo | Transaccional |

## 5. O ensaio

1. `node --env-file=.env.local scripts/live-payment-start.ts --email <email do proprietário>`.
2. Entrar em `http://localhost:3000/app/subscription`, separador «1 mês», «Escolher Start», «Gerar referência».
3. Conferir a entidade, a referência e o valor. Pagar.
4. Esperar na página: o plano aparece activo quando a confirmação chega.
5. Guardar para o relatório: hora do pagamento, hora da activação, se veio pelo webhook ou pela reconsulta
   (registo de auditoria `payment.confirmed` e tabela `payment_events`), o prazo da referência devolvido pela
   EasyPay (tem de ser 72 horas, E-06) e a comissão (`fee_amount`).

## Riscos

- O webhook não é assinado (E-01): mesmo assim, nada activa sem a confirmação na API.
- Se a EasyPay devolver um prazo de referência diferente de 72 horas, a página mostra o mais cedo dos dois e o
  caso fica registado para rever a D-24.
- O ensaio corre contra a base local de desenvolvimento: o contrato START fica só nessa base.
