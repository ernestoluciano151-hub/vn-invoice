# 02 · Matriz de responsabilidades das tecnologias

> 01/11/2026 · Tecnologias aprovadas pelo responsável nesta data. «Fonte» indica a documentação oficial consultada.

## 1. Quem faz o quê

| Tecnologia | É responsável por | **Não** é responsável por | Dados que recebe | Onde corre | Fonte consultada |
|---|---|---|---|---|---|
| **Better Auth** | Contas, senhas (hash), sessões, verificação de email, recuperação, 2FA, organizações (empresas), membros, convites, papéis, limite de tentativas, captcha | Planos, quotas, pagamentos, permissões de negócio fora do controlo de acesso, envio de email (delega no Resend) | Email, nome, hash da senha, sessões, IP e user-agent das sessões | Dentro da app; dados no nosso Postgres | better-auth.com/docs (Next, Prisma, organization, admin, captcha, rate-limit), 01/11/2026 |
| **Resend** | Emails **transaccionais**: verificação, recuperação, convites, avisos de conta e de subscrição, envio de documentos ao cliente, alertas operacionais | Marketing, newsletters, listas | Destinatário, assunto, corpo; o PDF do documento quando é enviado | Cloud (região de envio escolhida por domínio; dados de conta nos EUA) | resend.com/docs/dashboard/domains/regions, 01/11/2026 |
| **Cloudflare Turnstile** | Distinguir pessoas de robôs no registo, login, recuperação e formulários públicos | Autenticação, limites de tentativas (que continuam no Better Auth) | Token do widget, IP | Widget no browser; validação `siteverify` no servidor | developers.cloudflare.com/turnstile (server-side validation), 01/11/2026 |
| **Chatwoot** | Conversas de suporte (chat, email, WhatsApp), histórico, equipas, etiquetas, relatórios de atendimento, base de conhecimento | Estado da subscrição (só o mostra), decisões de acesso, dados fiscais | Nome, email, empresa, plano e estado; o que o cliente escreve | Servidor auxiliar ou Chatwoot Cloud (D-05) | developers.chatwoot.com (requisitos), 01/11/2026 |
| **Brevo** | Comunicação **comercial**: campanhas promocionais, automações de conversão do trial e de reactivação, segmentação comercial | Emails transaccionais, newsletters editoriais, decisões de acesso | Email, nome, empresa, plano, estado e consentimento comercial | Cloud (dados na UE, segundo a ajuda oficial) | help.brevo.com (localização dos dados), 01/11/2026 |
| **Listmonk** | **Newsletters** e listas de distribuição editoriais (novidades do produto, dicas, alterações legais explicadas) | Campanhas comerciais e automações (Brevo), transaccionais (Resend) | Email, nome, consentimento de newsletter | Servidor auxiliar (Postgres ≥ 12; envia por um SMTP configurado) | listmonk.app/docs, 01/11/2026 |
| **Sentry** | Erros, rastreio de problemas, desempenho | Registo de auditoria, estatísticas de uso | Pilha de erro, rota, identificador interno do utilizador e da empresa (**sem email, NIF, conteúdo fiscal, tokens ou senhas**) | Cloud (self-hosted exige 16 GB de RAM) | develop.sentry.dev/self-hosted; docs.sentry.io (dados sensíveis), 01/11/2026 |
| **Umami** | Estatísticas agregadas do site e da app (páginas, origem, funil de registo) | Indicadores de negócio (esses vêm da nossa base de dados) | Página, referência, país; sem cookies de rastreio | Servidor auxiliar (Node ≥ 20.19, Postgres ≥ 12.14) | docs.umami.is/docs/install, 01/11/2026 |
| **EasyPay (AppyPay)** | Pagamento das subscrições por referência Multicaixa (Express, ATM, internet banking); estado das cobranças; webhook de pagamento | Decidir acessos (só informa; a activação é nossa, depois de reconsultar a API); documentos fiscais; reembolsos de REF | Valor, descrição, a nossa chave da transacção; opcionalmente nome, telefone e email do pagador para notificação | Cloud do fornecedor (Banco BCS / AppyPay) | appypay.stoplight.io (API v2.0), 01/11/2026 |
| **PostgreSQL + Prisma** | Fonte de verdade de tudo: empresas, documentos, subscrições, pagamentos, consentimentos, auditoria | (nenhuma exclusão) | Todos os dados da app | Servidor principal | better-auth.com/docs/adapters/prisma (Prisma 7) |

## 2. Regras de fronteira

1. **A fonte de verdade é a nossa base de dados.** Chatwoot, Brevo, Listmonk e Umami recebem cópias mínimas e nunca decidem acessos.
2. **Sentido único dos dados**, da app para os serviços. As únicas excepções são os webhooks de **descadastramento** e de **queixa ou bounce**, que voltam para a app e propagam-se aos outros serviços.
3. **Sem sobreposição de envios:**
   - Resend envia só o que é necessário ao serviço;
   - Brevo envia só comercial;
   - Listmonk envia só newsletters.
4. **Nenhum dado fiscal** (linhas, valores de documentos, chaves AGT) sai para serviços de suporte, marketing, estatísticas ou monitorização.
5. **Segredos** de cada serviço só em variáveis de ambiente ou Docker secrets, nunca no frontend. As excepções são as chaves públicas por natureza: a *site key* do Turnstile, o *website ID* do Umami e o *token* do widget Chatwoot.
6. **Cada integração tem um interruptor** (`*_ENABLED`). Desligada, a app funciona e mostra o estado real («suporte por chat indisponível»), sem simular sucesso.

## 3. O que acontece quando um serviço falha

| Serviço em baixo | Efeito | Comportamento da app |
|---|---|---|
| Resend | Emails de verificação e recuperação atrasam | Fila com novas tentativas; o utilizador pode pedir reenvio; alerta no backoffice |
| Turnstile | O plugin bloqueia o pedido se o `siteverify` não responder | Registo e login ficam indisponíveis durante a falha. Mensagem honesta, alerta. **Não se desliga a validação automaticamente** |
| Chatwoot | Sem chat | Mostra o email de suporte |
| Brevo / Listmonk | Campanhas adiadas | Sem efeito na facturação |
| EasyPay | Não se geram referências novas; webhooks atrasam | O ecrã de pagamento diz que o pagamento está indisponível; pagamentos já feitos activam-se quando a reconsulta voltar a responder; o período pago nunca se perde por falha do fornecedor |
| Sentry / Umami | Perda de telemetria | Sem efeito para o utilizador |
| PostgreSQL | App indisponível | Página de manutenção; a página de estado externa continua no ar |
