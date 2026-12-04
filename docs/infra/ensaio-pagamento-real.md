# Ensaio do pagamento com valores reais (D-34)

> Autorizado pelo responsável a 04/11/2026: «vamos testar com valores reais, começando pelo plano start, se
> funcionar então todos irão funcionar». É a **única** excepção à regra de não usar produção em testes, e só para
> este ensaio manual. Os testes automáticos nunca usam a EasyPay de produção.
>
> **Revisto a 08/11/2026 para a aplicação em produção.** A versão de 04/11 corria a aplicação no Mac, com um túnel
> SSH até ao subdomínio `pagamentos-teste`, porque o servidor só tinha a página provisória. Desde 07/11 a
> aplicação corre no Contabo (`docs/infra/deploy-producao.md`) e o catálogo está publicado (D-04, 08/11), por isso
> o ensaio faz-se na própria produção: sem túnel, sem `.env.production.local` e sem o script
> `scripts/live-payment-start.ts` (o START já está à venda para todos). O subdomínio `pagamentos-teste` deixa de
> ser preciso.

## O que se prova

1. A aplicação obtém o token e gera uma referência real na EasyPay (plano START, 1 mês, 6 500 Kz do catálogo).
2. O responsável paga a referência no Multicaixa Express, num ATM ou no internet banking.
3. A EasyPay envia o webhook para `https://vninvoice.co.ao/api/webhooks/easypay`.
4. O servidor regista o aviso, confirma a cobrança na API (`Success`, mesmo valor, mesmo identificador) e
   activa o plano. A página da Subscrição mostra o plano activo sem recarregar à mão.

Se o webhook não chegar, a reconsulta de 5 em 5 minutos activa o plano na mesma (fica anotado no relatório).

## Análise (08/11/2026)

### O que já está pronto e não muda

| Peça | Estado | Onde |
|---|---|---|
| Configuração: `production` só com `EASYPAY_ALLOW_PRODUCTION=true` e `NODE_ENV=production` (o contentor já tem este) | Pronto | `src/modules/payments/easypay/config.ts` |
| Referência só com a API (o widget não é preciso, D-32): `paymentChannels()` usa `isEasyPayApiReady` | Pronto | `src/lib/server/payments.ts` |
| Segredo por ficheiro: `EASYPAY_CLIENT_SECRET_FILE` lido no arranque | Pronto | `src/lib/server/secret-files.ts`, `docs/infra/segredos-producao.md` |
| Webhook público, que regista, responde e reconsulta | Pronto | `src/app/api/webhooks/easypay/route.ts` |
| Reconsulta de 5 em 5 minutos e conciliação diária, dentro da aplicação | Pronto | `src/instrumentation-node.ts` (com `EMAIL_OUTBOX_WORKER=true`, já em produção) |
| Caddy: `vninvoice.co.ao` passa tudo à aplicação, incluindo `/api/webhooks/easypay` | Pronto | `deploy/production/Caddyfile` |

### Verificado a 08/11/2026

- **O webhook chega à aplicação através da Cloudflare.** Um `POST` JSON a
  `https://vninvoice.co.ao/api/webhooks/easypay` com cliente de servidor (`Go-http-client/1.1` e sem agente)
  devolveu a resposta da própria aplicação, `503 {"result":"payments_unavailable"}`: a Cloudflare não pôs desafio.
  Com os pagamentos desligados a rota responde antes de gravar o que quer que seja. Não se pode garantir que a
  Cloudflare trate da mesma forma os servidores da EasyPay; se o webhook não chegar, a reconsulta activa na mesma e
  o relatório diz qual dos dois caminhos activou.
- **Documentação da AppyPay:** em `appypay.stoplight.io` só se vê a página de entrada; a referência da API já não
  abre sem sessão. O código segue a leitura de 01/11 e 04/11/2026 (doc. 05 §9). O ensaio é a confirmação contra a
  API real; qualquer diferença pára o ensaio e fica registada.

### O que falta mudar

| Item | Tipo | Quem |
|---|---|---|
| `deploy/production/compose.yaml`: ligar o segredo `easypay_client_secret` (as três linhas comentadas) | Alteração de configuração no repositório, com commit e deploy | Agente, depois de autorizado |
| Ficheiro `/srv/vn-invoice/secrets/easypay_client_secret` | Segredo | **Só o responsável** |
| `app.env` no servidor: ambiente, token, `resource`, `client_id`, método REF | Configuração | **Só o responsável** (o agente nunca vê os valores) |
| Webhook no portal da EasyPay | Portal de produção | **Só o responsável** |
| Este procedimento, doc. 05 §9 e o plano (doc. 07) | Documentação | Agente |

A ordem importa: com o segredo ligado no compose, um ficheiro em falta ou vazio impede o arranque da aplicação (de
propósito). Por isso o ficheiro cria-se **antes** do deploy do compose novo.

### Classificação (INSTRUCOES_OBRIGATORIAS §5, fase B)

| Ponto | Classificação |
|---|---|
| Activar só depois de a API confirmar `Success`, mesmo valor e identificador; sem confirmação manual | Decisão interna de arquitectura (D-06, D-32) |
| Endereços, `resource`, estados e campos do webhook | Requisito técnico do fornecedor, lido a 01/11 e 04/11/2026; a referência pública não abriu a 08/11 |
| Webhook sem assinatura (E-01) e reenvios (E-02) | Questão a esclarecer com a EasyPay; mitigada pela reconsulta na API |
| Documento fiscal da venda da subscrição e Imposto do Selo (F-17, F-07) | **Questão a esclarecer** com o contabilista. A aplicação ainda não emite documento da subscrição; o recebimento real do ensaio tem de ser documentado pela Versão de Negócios pelos meios que já usa |
| Retenção de 6,5% (F-18) | Não se aplica automaticamente (D-29, provisória) |

### Riscos

- **Enquanto a EasyPay estiver ligada, qualquer cliente pode comprar um plano a sério**, não só o responsável: o
  ensaio abre as vendas. Se o responsável não quiser vender ainda (por causa do F-17), volta a
  `EASYPAY_ENVIRONMENT=disabled` logo depois do ensaio. Desligada, a aplicação deixa de consultar a API, por isso
  uma referência gerada e ainda por pagar deixa de poder ser confirmada. Desliga-se só depois de o pagamento do
  ensaio estar confirmado e de não haver outras referências por pagar (backoffice, Pagamentos).
- O webhook não é assinado (E-01): um aviso falso só provoca uma consulta à API, que diz a verdade (testado).
- Prazo da referência diferente de 72 horas: a página mostra o mais cedo dos dois e o caso fica registado para
  rever a D-24.
- A conta bancária de liquidação estava «pendente» de verificação a 01/11 (E-07). O responsável confirma no portal
  que está verificada antes de pagar, para o dinheiro ter para onde ir.

## Passos

### 1. Responsável: confirmar no portal da EasyPay

- A conta bancária de liquidação aparece verificada (E-07).
- Na aplicação de referências «VERSAO REF BCS», separador Programador: a chave do método (`REF_…`).
- Na página de credenciais: o `client_id` e o `client_secret` (válido até 29/07/2027).
- O `resource` não está no portal: é fixo por ambiente e vem no guia «07 - Gerir e criar Client Secret & Client ID» do portal EasyPay do Banco BCS (`easypay.bancobcs.ao`), enviado pelo banco ao responsável e recebido a 03/12/2026. Produção
  `bee57785-7a19-4f1c-9c8d-aa03f2f0e333`; teste `2aed7612-de64-46b5-9e59-1f48f8902d14`. Não é segredo. O mesmo
  conjunto de guias (08 e 09) confirma o separador Programador da aplicação REF, a chave do método («Métodos de
  pagamento (Chaves)», que aparece como `REF_…`) e o formulário do webhook (nome, descrição, URL, método HTTP).
  Os PDFs não entram no repositório: o exemplo do guia 07 traz um `client_id` e um `client_secret` que não são nossos.

### 2. Agente (depois de autorizado): ligar o segredo no compose

Em `deploy/production/compose.yaml`, descomentar `EASYPAY_CLIENT_SECRET_FILE`, o segredo na lista do serviço `app`
e a definição `easypay_client_secret` no fim. Commit e PR; **não se faz deploy** antes do passo 3.

### 3. Responsável: segredo e configuração no servidor

O segredo, sem ficar no ecrã nem no histórico (cola-se e carrega-se Enter):

```bash
cd /srv/vn-invoice/secrets && install -m 600 /dev/null easypay_client_secret
read -rs K && printf '%s' "$K" > easypay_client_secret && unset K
sudo chgrp vn-secrets easypay_client_secret && chmod 640 easypay_client_secret && ls -ln easypay_client_secret && wc -c easypay_client_secret
```

O `ls -ln` tem de mostrar `-rw-r----- 1 1001 10001` e o `wc -c` mostra só o tamanho, nunca o valor. O grupo
`vn-secrets` (gid 10001) é o que o contentor usa para ler os segredos (`group_add`, `deploy-producao.md` §1).

No `app.env` (`/srv/vn-invoice/code/deploy/production/app.env`), com um editor, substituir o bloco da EasyPay:

```
EASYPAY_ENVIRONMENT=production
EASYPAY_ALLOW_PRODUCTION=true
EASYPAY_TOKEN_URL=https://login.microsoftonline.com/auth.appypay.co.ao/oauth2/token
EASYPAY_TOKEN_RESOURCE=bee57785-7a19-4f1c-9c8d-aa03f2f0e333
EASYPAY_CLIENT_ID=<client_id>
EASYPAY_REF_METHOD=REF_<chave do método>
```

As variáveis do widget ficam vazias (D-32). O `app.env` não entra no Git; antes de mexer, guardar uma cópia
(`cp app.env app.env.bak-$(date +%Y%m%d)`).

### 4. Deploy

O procedimento normal (`docs/infra/deploy-producao.md` §3) com a versão que traz o compose do passo 2. Depois:

- A aplicação arranca (`docker compose --env-file app.env ps`, `/api/health` com `"status":"ok"`).
- O log não fala de configuração inválida: `docker compose --env-file app.env logs app | grep -i pagamentos`
  não mostra «configuração da EasyPay inválida».
- O webhook passa a responder `400 {"result":"invalid_payload"}` a um `POST` com `{}` (já não `503`). É a prova de
  que a configuração da API foi aceite (sem ela a rota responde `503`). Este pedido não grava nada: é recusado
  antes do registo.
- O backoffice ainda não tem ecrã de estado da EasyPay (doc. 05 §9, «Falta»); a verificação é a do webhook.

**Voltar atrás:** `EASYPAY_ENVIRONMENT=disabled` no `app.env` e `docker compose --env-file app.env up -d app`. O
ficheiro do segredo pode ficar.

### 5. Responsável: webhook no portal da EasyPay

Na aplicação de referências, separador Programador: «Activar webhook». Em Webhooks, «Novo webhook»:

| Campo | Valor |
|---|---|
| Adesão | a aplicação de referências |
| Nome | VN INVOICE |
| URL | `https://vninvoice.co.ao/api/webhooks/easypay` |
| Método HTTP | POST |
| Tipo | Transaccional |

### 6. O ensaio

1. Entrar em `https://vninvoice.co.ao` com a conta de proprietário da empresa do responsável (não o backoffice).
2. Subscrição, separador «1 mês», «Escolher Start», «Gerar referência».
3. Conferir a entidade, a referência, o valor (6 500 Kz) e o prazo. Pagar.
4. Esperar na página: o plano aparece activo quando a confirmação chega.
5. Guardar para o relatório: hora do pagamento, hora da activação, se veio pelo webhook ou pela reconsulta
   (auditoria `payment.confirmed` e tabela `payment_events`), o prazo da referência devolvido pela EasyPay (72
   horas, E-06) e a comissão (`fee_amount`). No dia seguinte, a conciliação no backoffice
   (`/backoffice/pagamentos/conciliacao`) tem de mostrar a cobrança sem diferenças.

### 7. Depois do ensaio

O responsável decide se as vendas ficam abertas (EasyPay ligada) ou se volta a desligar até ao F-17 (ver Riscos).
O resultado fica no doc. 07 (Fase 5) e no doc. 05 §9.

## Resultado (03/12/2026)

O ensaio passou. O responsável pagou o START mensal no Multicaixa Express e o plano activou-se sozinho, sem
nenhum passo à mão. Os dados vêm da base de produção (consulta só de leitura feita pelo responsável) e dos ecrãs.

| Momento (hora de Luanda) | O quê |
|---|---|
| 11:38 e 11:39 | Duas tentativas anteriores falharam: a API de produção da EasyPay respondia `500.30`. Os pedidos ficaram cancelados e as tentativas expiradas, sem cobrança. A EasyPay confirmou a falha do lado deles e a correcção por volta das 12:20 |
| 12:26:08 | Pedido, tentativa e referência criados (entidade 11620, «VERSÃO DE NEGÓCIOS»). Chegou logo um webhook `Pending` |
| 12:27:28 | Pagamento de 6 500,00 Kz no Multicaixa Express (hora do comprovativo) |
| 12:27:35 | Webhook `Success` recebido (7 segundos depois do pagamento) |
| 12:27:36 | Consulta da cobrança na API e tentativa fechada como paga |
| 12:27:37 | `payment.confirmed` e `subscription.activated` na auditoria: plano Start pago até 3 de Janeiro de 2027 |

- **A confirmação veio pelo webhook**, verificado na API, como desenhado. A reconsulta de 5 em 5 minutos não foi precisa.
- **Comissão** (`fee_amount`): 25,00 Kz em 6 500,00 Kz.
- **Prazo da referência devolvido pela EasyPay: 24 horas** (até 04/12/2026 às 12:26), e não as 72 horas que os
  textos e os Termos indicam (E-06). A AppyPay explicou por email (03/12/2026) que o prazo se define no portal
  EasyPay, de 1 segundo a 100 anos. O responsável escolheu 72 horas e configura-as no portal; textos e Termos
  ficam como estão. A referência que expira sem pagamento chega como `Expired` (código 245) e fecha a tentativa
  como expirada, sem ir para revisão.
- **Página:** o servidor confirmou 9 segundos depois do pagamento, mas a página relia-se de 15 em 15 segundos e
  pareceu atrasada. Passou a perguntar de 5 em 5 segundos (e logo ao voltar à página) e a dizer «Pagamento
  recebido» (e2e `pagamento confirmado com a página aberta`). Saiu também a frase que dizia que a compra de um
  plano ainda não abria.
- **Sem email nem SMS ao cliente:** a EasyPay não avisa o pagador. Passou a sair o nosso email «Pagamento recebido»
  (texto aprovado pelo responsável a 03/12/2026, só ao proprietário, com a frase de que não substitui a factura).
  O SMS da EasyPay obrigaria a enviar-lhes o telemóvel do cliente (inventário de dados pessoais).
- **Falta:** a conciliação do dia seguinte no backoffice sem diferenças.
