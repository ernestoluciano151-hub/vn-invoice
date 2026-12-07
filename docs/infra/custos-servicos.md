# Custos dos serviços externos (Fase 8)

> **Decisão do responsável a 07/12/2026:** depois da certificação, todos os serviços passam ao plano Pro (ou ao pago equivalente de cada um). Até lá ficam os gratuitos, porque o site está fechado ao público.
>
> Criado a 05/11/2026, a pedido do responsável (03/11/2026). **Preços consultados a 05/11/2026 nas páginas oficiais** (endereço em cada linha), sem impostos. Mudam sem aviso: confirmar na página antes de contratar. A coluna «Escolha» fica com o responsável.

## Já contratados ou com conta criada

| Serviço | Para quê | Plano gratuito (o limite que importa) | Plano pago mais baixo | Escolha |
|---|---|---|---|---|
| Contabo Cloud VPS 6 | Servidor da aplicação e da base | | Painel Contabo | Já contratado |
| Domínio `vninvoice.co.ao` | Site, backoffice, emails | | Interweb | Já pago (até 01/11/2027) |
| **Resend** ([resend.com/pricing](https://resend.com/pricing)) | Emails da aplicação (verificação, recuperação, convites, documentos, avisos) | **100 emails por dia**, 3 000 por mês | Pro: 20 USD/mês, 50 000 emails por mês, **sem limite diário** | **Recomendado o Pro antes de abrir:** a quota diária do gratuito esgotou-se em testes a 05/11/2026 e cada registo, recuperação e documento enviado gasta um email |
| **Sentry** ([sentry.io/pricing](https://sentry.io/pricing/)) | Erros da aplicação (só erros) | Developer: 5 000 erros, 1 utilizador, 30 dias de histórico | Team: 29 USD/mês, 50 000 erros | Conta criada (organização `vn-invoice`, UE). O gratuito chega para começar |
| **Umami Cloud** ([umami.is/pricing](https://umami.is/pricing)) | Visitas às páginas públicas, sem cookies | Hobby: 100 000 eventos por mês, 1 site, 6 meses de histórico | Pro: 20 USD/mês, 1 milhão de eventos, até 20 sites | Conta criada (UE). O gratuito chega (um só site) |
| **Cloudflare Turnstile** ([developers.cloudflare.com/turnstile/plans](https://developers.cloudflare.com/turnstile/plans/)) | Desafio no registo e na entrada | Até 20 widgets, 10 nomes por widget, desafios ilimitados | | Gratuito |
| EasyPay / AppyPay | Pagamentos das subscrições | | Comissão por transacção, no contrato | Por confirmar no contrato (a conciliação já regista a comissão de cada cobrança) |
| Microsoft 365 | Email da empresa: um utilizador (`ernestoluciano@`) e as caixas partilhadas `suporte@`, `info@`, `geral@`, `rh@` e `financas@` (D-36) | | Business Basic, por utilizador | **Assinado a 07/12/2026** (Business Basic, uma licença; as caixas partilhadas não precisam de licença). Preço na factura da Microsoft |

## Monitorização, cópias e o que falta escolher

| Serviço | Opções (página oficial) | Gratuito | Pago mais baixo | Notas |
|---|---|---|---|---|
| **Monitorização externa e página de estado** | UptimeRobot ([pricing](https://uptimerobot.com/pricing/)) | 50 monitores, **de 5 em 5 minutos**, 1 página de estado básica; uso comercial permitido («personal and commercial projects») | Solo: 9 USD/mês (anual), de minuto a minuto | Empresa na Eslováquia (UE). **Escolhido a 05/11/2026 (D-38): plano gratuito** |
| | Uptime Kuma (código aberto, instalado por nós) | Sem custo de licença | | Precisa de outro servidor: no mesmo servidor não avisa quando ele cai |
| **Cópias fora do servidor** (S3, com rclone) | Backblaze B2 ([pricing](https://www.backblaze.com/cloud-storage/pricing)) | Primeiros 10 GB sempre gratuitos | 6,95 USD por TB por mês, proporcional; sem duração mínima | Região UE (Amesterdão); bloqueio de objectos; outra empresa, fora da Contabo. **Escolhido a 05/11/2026 (D-39)** |
| | Hetzner Object Storage ([preços](https://www.hetzner.com/storage/object-storage/)) | | 6,49 EUR/mês com 1 TB e 1 TB de saída | Alemanha e Finlândia; bloqueio de objectos; outra empresa |
| | Contabo Object Storage | | A partir de 2,49 EUR/mês (página da Contabo) | Mesmo fornecedor do servidor: um problema na conta Contabo leva o servidor e as cópias |
| Segundo servidor (D-05) | Contabo | | Painel Contabo | Para o Chatwoot (pelo menos 4 GB de RAM, Redis e Postgres próprios) |
| Brevo e Listmonk (Fase 7) | Brevo ([pricing](https://www.brevo.com/pricing/)) | A confirmar (a página mostra os valores só no browser) | | Mais tarde (D-10), só depois do parecer J-06 |

## Custo mensal mínimo para abrir

Com os planos gratuitos onde chegam e o Resend Pro: **20 USD/mês**, mais o servidor, a EasyPay por transacção e as cópias no Backblaze B2 (gratuitas até 10 GB; uma base pequena com 90 dias de cópias cabe aí no início).
