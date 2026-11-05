# 02 · Matriz de responsabilidades das tecnologias

> 01/11/2026 · Tecnologias aprovadas pelo responsável nesta data. «Fonte» indica a documentação oficial consultada.

## 1. Quem faz o quê

| Tecnologia | É responsável por | **Não** é responsável por | Dados que recebe | Onde corre | Fonte consultada |
|---|---|---|---|---|---|
| **Better Auth** | Contas, senhas (hash), sessões, verificação de email, recuperação, 2FA, organizações (empresas), membros, convites, papéis, limite de tentativas, captcha | Planos, quotas, pagamentos, permissões de negócio fora do controlo de acesso, envio de email (delega no Resend) | Email, nome, hash da senha, sessões, IP e user-agent das sessões | Dentro da app; dados no nosso Postgres | better-auth.com/docs (Next, Prisma, organization, admin, captcha, rate-limit), 01/11/2026 |
| **Resend** | Emails **transaccionais**: verificação, recuperação, convites, avisos de conta e de subscrição, envio de documentos ao cliente, alertas operacionais | Marketing, newsletters, listas | Destinatário, assunto, corpo; o PDF do documento quando é enviado | Cloud (região de envio escolhida por domínio; dados de conta nos EUA) | resend.com/docs/dashboard/domains/regions, 01/11/2026 |
| **Cloudflare Turnstile** | Distinguir pessoas de robôs no registo, login, recuperação e formulários públicos | Autenticação, limites de tentativas (que continuam no Better Auth) | Token do widget, IP | Widget no browser; validação `siteverify` no servidor | developers.cloudflare.com/turnstile (server-side validation), 01/11/2026 |
| **Chatwoot** | Conversas de suporte (chat, email, WhatsApp), histórico, equipas, etiquetas, relatórios de atendimento, base de conhecimento | Estado da subscrição (só o mostra), decisões de acesso, dados fiscais | Id interno da conta (assinado com HMAC), nome, id e nome da empresa, papel; o que o cliente escreve. Plano e estado quando houver subscrições. Sem email nem dados fiscais | Edição comunitária 4.19.1 auto-alojada: Docker local em desenvolvimento, servidor auxiliar em produção (D-05; ficheiros em `deploy/chatwoot/`, com Caddy e SMTP do Resend, por instalar) | developers.chatwoot.com (Docker), guias «Identity validation» e «SDK», 03/11/2026 |
| **Brevo** | Comunicação **comercial**: campanhas promocionais, automações de conversão do trial e de reactivação, segmentação comercial | Emails transaccionais, newsletters editoriais, decisões de acesso | Email, nome, empresa, plano, estado e consentimento comercial | Cloud (dados na UE, segundo a ajuda oficial) | help.brevo.com (localização dos dados), 01/11/2026 |
| **Listmonk** | **Newsletters** e listas de distribuição editoriais (novidades do produto, dicas, alterações legais explicadas) | Campanhas comerciais e automações (Brevo), transaccionais (Resend) | Email, nome, consentimento de newsletter | Servidor auxiliar (Postgres ≥ 12; envia por um SMTP configurado) | listmonk.app/docs, 01/11/2026 |
| **Sentry** | Erros, rastreio de problemas, desempenho | Registo de auditoria, estatísticas de uso | Pilha de erro, rota, identificador interno do utilizador e da empresa (**sem email, NIF, conteúdo fiscal, tokens ou senhas**) | Cloud (self-hosted exige 16 GB de RAM) | develop.sentry.dev/self-hosted; docs.sentry.io (dados sensíveis), 01/11/2026 |
| **Umami** | Estatísticas agregadas do site e da app (páginas, origem, funil de registo) | Indicadores de negócio (esses vêm da nossa base de dados) | Página, referência, país; sem cookies de rastreio | Servidor auxiliar (Node ≥ 20.19, Postgres ≥ 12.14) | docs.umami.is/docs/install, 01/11/2026 |
| **EasyPay (AppyPay)** | Pagamento das subscrições por referência Multicaixa (Express, ATM, internet banking); estado das cobranças; webhook de pagamento | Decidir acessos (só informa; a activação é nossa, depois de reconsultar a API); documentos fiscais; reembolsos de REF | Valor, descrição, a nossa chave da transacção; opcionalmente nome, telefone e email do pagador para notificação | Cloud do fornecedor (Banco BCS / AppyPay) | appypay.stoplight.io (API v2.0), 01/11/2026 |
| **PostgreSQL + Prisma** | Fonte de verdade de tudo: empresas, documentos, subscrições, pagamentos, consentimentos, auditoria | (nenhuma exclusão) | Todos os dados da app | Servidor principal | better-auth.com/docs/adapters/prisma (Prisma 7) |
| **qrcode** (1.5.4, D-15) | Desenhar o código QR (SVG) do endereço `otpauth://` na activação do 2FA | Gerar ou guardar o segredo do 2FA (é o Better Auth) | O endereço `otpauth://` da própria conta, só no servidor | Servidor da app | github.com/soldair/node-qrcode |
| **React-PDF** (`@react-pdf/renderer` 4.9.0, D-17) | Desenhar no servidor o PDF A4 dos documentos (modelo `a4-v1`), a partir dos dados congelados | Calcular totais ou impostos; guardar ficheiros (é a tabela `document_pdf`) | Os dados do documento, só no servidor | Servidor da app (pacote externo do servidor no Next) | react-pdf.org, nextjs.org `serverExternalPackages` |
| **Web Push** (`web-push` 3.6.7, D-19) | Cifrar (aes128gcm, RFC 8291) e assinar (VAPID, RFC 8292) as notificações push; o pedido sai por `fetch` para o serviço de push do browser (Google, Apple, Mozilla, Microsoft) | Decidir quem recebe o quê (é o módulo `communications/push`), guardar mensagens, marketing por email | Título, texto curto e caminho da app, cifrados; nunca valores, clientes, NIF ou números de documentos | Servidor principal (envio) e service worker no browser (`public/sw.js`) | Guia oficial do Next.js 16 «Progressive Web Apps» (`node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md`); RFC 8030, 8291, 8292. Última versão publicada em Jan/2024: risco aceite (alternativa seria implementar a cifragem à mão) |
| **Playwright** (`@playwright/test` 1.64.1) | Testes de ponta a ponta no browser contra o servidor local | Testes de domínio (`node:test`), testes contra produção | Contas de teste `delivered+…@resend.dev`, apagadas no fim | Máquina de desenvolvimento e CI | playwright.dev/docs (test-webserver, release notes) |

### Segunda instância do Better Auth para a equipa (D-33, 04/11/2026)

O backoffice usa uma segunda instância do Better Auth (`src/modules/platform-admin/auth.ts`), com caminho `/api/platform-auth`, prefixo de cookie `vn-staff`, segredo próprio (`PLATFORM_AUTH_SECRET`) e tabelas próprias (`platform_users`, `platform_sessions`, `platform_accounts`, `platform_verifications`, `platform_two_factors`, `platform_rate_limits`) através do `modelName` de cada modelo. Justificação: o plugin `admin` misturaria a equipa com as contas de cliente, e o responsável pediu contas separadas («concordo, separa as contas!»). Não se reimplementa nada: senhas, sessões, 2FA, limite de tentativas e captcha continuam a ser do Better Auth.

**Achado ao implementar:** no Better Auth 1.7.15, passar `schema.twoFactor.modelName` ao plugin `twoFactor` altera o objecto de esquema partilhado entre instâncias (`mergeSchema` em `better-auth/dist/db/schema.mjs` muda o original). O 2FA dos clientes passaria a gravar na tabela da equipa. A correcção (`two-factor-plugin.ts`) cria o plugin sem opções de esquema e entrega-lhe uma cópia com `modelName: "platformTwoFactor"`. Há um teste que prova o problema e a correcção (`tests/platform-admin/two-factor-plugin.test.ts`) e outro de integração que confirma que o 2FA da equipa não toca na tabela dos clientes. Rever ao actualizar o Better Auth.

## 2. Regras de fronteira

1. **A fonte de verdade é a nossa base de dados.** Chatwoot, Brevo, Listmonk e Umami recebem cópias mínimas e nunca decidem acessos.
2. **Sentido único dos dados**, da app para os serviços. As únicas excepções são os webhooks de **descadastramento** e de **queixa ou bounce**, que voltam para a app e propagam-se aos outros serviços.
3. **Sem sobreposição de envios:**
   - Resend envia só o que é necessário ao serviço;
   - Brevo envia só comercial;
   - Listmonk envia só newsletters.
4. **Nenhum dado fiscal** (linhas, valores de documentos, chaves AGT) sai para serviços de suporte, marketing, estatísticas ou monitorização.
5. **Segredos** de cada serviço só em variáveis de ambiente ou Docker secrets (`<NOME>_FILE`, lido no arranque; `docs/infra/segredos-producao.md`), nunca no frontend. Os scripts de terceiros no browser (Turnstile, SDK do Chatwoot, widget EasyPay) só correm dentro da Content Security Policy com nonce (`src/lib/security/csp.ts`), que só lista as origens dos serviços ligados. As excepções são as chaves públicas por natureza: a *site key* do Turnstile, o *website ID* do Umami e o *token* do widget Chatwoot.
6. **Cada integração tem um interruptor** (`*_ENABLED`). Desligada, a app funciona e mostra o estado real («suporte por chat indisponível»), sem simular sucesso.

## 3. O que acontece quando um serviço falha

| Serviço em baixo | Efeito | Comportamento da app |
|---|---|---|
| Resend | Emails de verificação e recuperação atrasam | Fila com novas tentativas; o utilizador pode pedir reenvio; alerta no backoffice |
| Turnstile | O plugin bloqueia o pedido se o `siteverify` não responder | Registo e login ficam indisponíveis durante a falha. Mensagem honesta, alerta. **Não se desliga a validação automaticamente** |
| Chatwoot | Sem chat | A página de ajuda diz que o chat não respondeu (o widget espera 15 s) e as dúvidas frequentes continuam. O email de suporte entra quando a caixa `suporte@` existir |
| Brevo / Listmonk | Campanhas adiadas | Sem efeito na facturação |
| EasyPay | Não se geram referências novas; webhooks atrasam | O ecrã de pagamento diz que o pagamento está indisponível; pagamentos já feitos activam-se quando a reconsulta voltar a responder; o período pago nunca se perde por falha do fornecedor |
| Sentry / Umami | Perda de telemetria | Sem efeito para o utilizador |
| PostgreSQL | App indisponível | Página de manutenção; a página de estado externa continua no ar |
