# Custos dos serviços externos (Fase 8)

> Criado a 05/11/2026, a pedido do responsável (03/11/2026). **Os preços não estão aqui de propósito:** mudam e não foram confirmados. Cada linha diz o que pesa no custo e onde se confirma. O responsável preenche a coluna «Plano escolhido e custo» com o que vir na página oficial, antes de abrir ao público (D-35).

| Serviço | Para quê | O limite que importa | Onde confirmar | Plano escolhido e custo |
|---|---|---|---|---|
| Contabo Cloud VPS 6 | Servidor da aplicação e da base | CPU, RAM e disco (6 vCPU, 12 GB, 200 GB); Auto Backup activo | Painel Contabo | Já contratado |
| Segundo servidor (D-05) | Chatwoot, e depois Listmonk e Umami | O Chatwoot pede pelo menos 4 GB de RAM, mais Redis e Postgres próprios | Painel Contabo | Por decidir |
| Domínio `vninvoice.co.ao` | Site, backoffice, emails | Renovação anual (até 01/11/2027) | Interweb | Já pago |
| Resend | Emails da aplicação (verificação, recuperação, convites, documentos) | **Quota diária e mensal de envios** (a quota diária esgotou-se em testes a 05/11/2026) | resend.com/pricing | Por escolher |
| Microsoft 365 | Caixa `suporte@` (D-36) | Número de caixas | Microsoft | À espera da assinatura |
| Cloudflare Turnstile | Desafio no registo e na entrada | Pedidos por mês no plano gratuito | Cloudflare, Turnstile | Por confirmar |
| EasyPay / AppyPay | Pagamentos das subscrições | Comissão por transacção (a conciliação já regista a comissão de cada cobrança) | Contrato com a EasyPay | Por confirmar no contrato |
| Sentry (cloud) | Erros da aplicação (só erros: sem rastreio, logs nem replays) | Eventos de erro por mês | sentry.io/pricing | Conta criada a 05/11/2026 (organização `vn-invoice`, região UE); plano e custo por confirmar |
| Umami | Estatísticas de visitas sem cookies (só páginas públicas) | Eventos por mês no Umami Cloud | umami.is/pricing | Umami Cloud, região UE, conta criada a 05/11/2026 (D-05); plano e custo por confirmar |
| Monitorização externa e página de estado | Saber que o site caiu antes dos clientes | Intervalo de verificação, número de monitores | Serviço por escolher | Por escolher |
| Armazenamento das cópias fora do servidor | Cópias cifradas da base (age + rclone) | Espaço e retenção | Contabo Object Storage ou outro compatível com S3 | Por escolher |
| Brevo e Listmonk (Fase 7) | Comunicações de marketing com consentimento | Contactos e envios por mês | brevo.com/pricing | Mais tarde (D-10) |
