# Inventário dos dados pessoais e dos serviços que os recebem

> Criado a 05/11/2026 (Fase 8), revisto a 04/12/2026 (Backblaze ligada, `pagamentos-teste` retirado), para o jurista responder ao J-05 e ao J-08 e redigir a política de privacidade e o contrato de subcontratação. **Não é um parecer nem uma política:** descreve o que a aplicação faz hoje, conferido no código (`prisma/schema.prisma`, `src/modules/`). Não diz qual é a base legal de nenhum tratamento. Actualiza-se sempre que um dado ou um serviço mudar.

## 1. Quem é quem (por confirmar pelo jurista)

- **Subscritores:** as empresas que usam o VN INVOICE e as pessoas das suas equipas (proprietário, administradores, membros).
- **Clientes finais:** os clientes que cada empresa regista para facturar. O VN INVOICE guarda os dados deles por conta da empresa subscritora (pergunta do J-08: subcontratação).
- **Equipa da plataforma:** as pessoas do backoffice (`admin.vninvoice.co.ao`).
- **Visitantes:** quem abre as páginas públicas (entrar, registar, recuperar a senha, termos).

## 2. O que se guarda na nossa base (servidor Contabo, UE)

| Titulares | Dados | Para quê | Onde no código |
|---|---|---|---|
| Pessoas das equipas | Nome, email, senha (só em hash), sessões (IP e browser), segundo factor, NIF indicado no registo | Conta e acesso | `User`, `Session`, `Account`, `TwoFactor` |
| Pessoas das equipas | Aceitação dos termos (versão, data, IP em hash) | Prova da aceitação (D-23) | `TermsAcceptance` |
| Pessoas das equipas | Escolhas de comunicação e prova de cada consentimento (finalidade, sim ou não, versão do texto, data, IP em hash) | Consentimentos (J-06) | `CommunicationPreference`, `ConsentEvent` |
| Pessoas das equipas | Subscrições de notificações push (endereço do serviço de push do browser e chaves públicas) e preferências | Notificações (D-19) | `PushSubscription`, `PushPreference` |
| Pessoas das equipas | Motivo da saída de um dispositivo das notificações push: resumo SHA-256 do endereço (nunca o endereço), nome curto do dispositivo, motivo, código HTTP e data; apagado ao fim de 90 dias e com a conta (desde 16/12/2026) | Notificações (D-19): explicar à pessoa porque deixou de receber e deixar o browser renovar a subscrição | `PushSubscriptionRemoval` |
| Empresas subscritoras | Nome, NIF, morada e dados de contacto da empresa, logótipo | Perfil e documentos | `CompanyProfile` |
| Clientes finais | Nome, NIF, morada, contactos | Facturar | `Customer` |
| Clientes finais e empresas | Documentos emitidos e os seus PDF (imutáveis) | Facturação | `Document`, `DocumentPdf` |
| Pessoas das equipas e da plataforma | Registo de auditoria (quem, o quê, quando, IP e browser) | Segurança e prova | `AuditLog`, `PlatformAuditLog` |
| Empresas subscritoras | Pedidos, tentativas de pagamento e eventos da EasyPay (referência, valor, estado) | Pagar a subscrição | `SubscriptionOrder`, `PaymentAttempt`, `PaymentEvent` |
| Equipa da plataforma | Nome, email, senha (hash), segundo factor, sessões | Backoffice | `PlatformUser`, `PlatformSession`, `PlatformTwoFactor` |
| Pessoas das equipas | Pedidos de eliminação da conta (nada se apaga até ao J-04) | D-28 | `AccountDeletionRequest` |

As cópias de segurança da base são cifradas (age) e guardadas no servidor e, desde 04/12/2026, também na Backblaze B2 (UE), com a chave privada só com o responsável (doc. `docs/infra/deploy-producao.md` §2).

## 3. Serviços externos que recebem dados

| Serviço | Região | O que recebe | O que não recebe |
|---|---|---|---|
| **Contabo** (alojamento) | UE | Tudo o que está no §2 (é o servidor) | |
| **Resend** (email) | Por confirmar na conta | Email e nome do destinatário e o texto do email, incluindo os links de verificação, recuperação e convite (com o token de uso único); nos envios de documentos, o PDF anexado e o email do cliente final indicado pela empresa; no «Pagamento recebido» (desde 03/12/2026, só ao proprietário), o nome da empresa, o plano, o valor, a data e a entidade e referência pagas (sem telemóvel, cartão nem IBAN) | Senhas |
| **Cloudflare Turnstile** (desafio anti-robôs) | Global | O pedido do browser no registo e na entrada (IP e sinais do browser, recolhidos pela Cloudflare) | Nome, email, NIF |
| **Cloudflare** (DNS e proxy de `vninvoice.co.ao`, `www` e `admin`, desde 07/11/2026) | Global (atende no ponto mais próximo, Luanda) | Todo o tráfego desses nomes: a Cloudflare decifra o HTTPS e cifra-o de novo até ao servidor. Passam por ela o IP do visitante, os cabeçalhos e cookies de sessão e o conteúdo das páginas e formulários, incluindo dados fiscais. Guarda em cache só os ficheiros estáticos públicos (`/_next/static`) | O email, que não passa pelo proxy. O webhook da EasyPay (`/api/webhooks/easypay`) passa pelo proxy desde que o `pagamentos-teste` saiu (24/11/2026) e só leva identificadores da cobrança |
| **EasyPay / AppyPay** (pagamentos) | Angola | Valor, identificador interno da cobrança, a descrição fixa «Subscricao VN INVOICE» | Nome, email ou NIF das pessoas |
| **Sentry** (erros) | UE | Erros da aplicação já limpos: tipo do erro, pilha, método e caminho do pedido sem query nem tokens, browser e sistema | Utilizador, IP, cabeçalhos, cookies, corpos, emails, NIF, IBAN, telefones, tokens (`src/modules/observability/domain/scrub.ts`, testado) |
| **Umami Cloud** (estatísticas) | UE | Visitas às páginas públicas: caminho sem query nem tokens, origem, idioma, ecrã, título da página; o IP chega como em qualquer pedido | Páginas da app e do backoffice (cancelado no browser); cookies (o Umami não usa) |
| **Serviços de push dos browsers** (Google, Mozilla, Apple) | Global | A notificação cifrada para o endereço do browser | O conteúdo em claro (vai cifrado de ponta a ponta) |
| **Chatwoot** (suporte, por instalar num servidor nosso) | UE (nosso servidor) | Nome da pessoa, id interno, empresa e papel, e o que a pessoa escrever na conversa | NIF, documentos, valores, emails de clientes (`src/modules/support/domain/identity.ts`) |
| **Backblaze B2** (cópias da base, D-39; recebe desde 04/12/2026, conta na região EU Central, contentor privado com Object Lock de 30 dias e retenção de 90) | UE (Amesterdão) | A cópia diária da base inteira, **cifrada com age antes de sair do servidor** (a chave privada fica só com o responsável) | A chave para a decifrar |
| **UptimeRobot** (monitorização, D-38) | UE (Eslováquia) | Nada pessoal: visita endereços públicos de 5 em 5 minutos | |
| **Brevo e Listmonk** (marketing, Fase 7) | Por decidir | Só quem deu consentimento, depois do parecer (J-06) | Nada é enviado hoje |
| **Microsoft 365** (Exchange Online, desde 07/12/2026, D-36) | Por confirmar (centro de administração: Definições, Definições da organização, Perfil da organização, Localização dos dados) | Os emails que as pessoas e as empresas mandarem para `suporte@` (`support@`), `info@`, `geral@` (`general@`), `rh@` (`hr@`) e `financas@` (`finance@`), com os anexos, e as respostas da equipa; em `rh@`, candidaturas e dados de trabalhadores; em `financas@`, dados de pagamentos e facturas de fornecedores | Os emails automáticos da aplicação (`noreply@`, pelo Resend) e as campanhas (Brevo); as respostas às campanhas chegam a `suporte@` |

## 4. Perguntas que este inventário levanta (para o jurista)

- Os serviços fora de Angola (Contabo, Sentry e Umami na UE; Resend, Cloudflare e os serviços de push) são transferências internacionais na Lei n.º 22/11? O que é preciso para cada uma?
- Que serviços têm de constar como subcontratantes na política de privacidade e no contrato com as empresas subscritoras?
- Os IP em hash (termos, consentimentos) e os IP em claro (sessões, auditoria) têm prazos de conservação diferentes?
