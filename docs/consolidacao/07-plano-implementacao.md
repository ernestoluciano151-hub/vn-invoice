# 07 · Plano de implementação faseado

> 01/11/2026 · Substitui `docs/roadmap.md` (P1–P6) como referência de ordem de trabalho.
> **Nenhuma fase arranca sem aprovação explícita.** Cada fase começa com a análise A a E (`INSTRUCOES_OBRIGATORIAS.md` §5) e só fecha com os testes a passar e a documentação actualizada.

## Visão geral

| Fase | Nome | Depende de | Decisões necessárias |
|---|---|---|---|
| 0 | Consolidação (esta etapa) | (nenhuma) | Aprovação destes documentos |
| 1 | Base de dados e fundações | 0 | (nenhuma) |
| 2 | Autenticação e empresas | 1 | D-09 |
| 3 | Facturação no servidor | 1, 2 | (nenhuma) |
| 4 | Planos, subscrições e quotas | 2, 3 | D-03, D-04, D-08, D-12, D-13 |
| 5 | Pagamentos da subscrição (EasyPay) | 4 | E-01 a E-07, E-10; conta bancária verificada na EasyPay; F-17. Preparação da configuração já feita (doc. 05 §9) |
| 6 | Backoffice | 2, 4, 5 | D-07 |
| 7 | Suporte e comunicação | 2, 6 | D-05, D-10; J-05 a J-07 |
| 8 | Observabilidade e produção | 1 a 6 | D-05, D-11; J-08 |
| 9 | Fiscal: regras, AGT e SAF-T | Respostas do doc. 06 | D-14 |

## Fase 1 · Base de dados e fundações
- PostgreSQL em Docker (local) e Prisma 7, com o cliente gerado em `src/generated/prisma`.
- Esquema inicial: `audit_log`, `tenants`, e tabelas de negócio com `tenant_id`.
- Extensão Prisma de isolamento e suite de acesso cruzado.
- Contexto de pedido (`requireContext`) e guardas.
- **Migração do localStorage:** importador explícito, pedido pelo utilizador, com relatório. Os dados locais não são apagados.
- **Saída:** migrações reproduzíveis do zero; suite de isolamento verde; os 161 testes actuais continuam verdes.

**Estado a 02/11/2026 (em curso):**

| Item | Estado |
|---|---|
| PostgreSQL 17 em Docker (`compose.dev.yaml`, OrbStack) e Prisma 7.10.1 | ✅ Feito |
| Migrações `init`, `two_factor` e `audit_log_append_only` (só acrescentam) | ✅ Feito, aplicadas do zero na base de testes |
| `audit_log` só de acrescentar: um trigger recusa `UPDATE`, `DELETE` e `TRUNCATE` | ✅ Feito e testado |
| Extensão de isolamento (`scopedToTenant`, `tenantDb`) com a regra pura `scopeQueryArgs` | ✅ Feito; hoje cobre a `audit_log`, a única tabela de negócio que já existe |
| Suite de acesso cruzado (`npm run test:integration`, base `vninvoice_test` separada) | ✅ Feita: leitura, escrita, actualização e eliminação na base; rotas do Better Auth |
| Contexto do pedido (`requireTenantContext`) | ✅ Feito: sessão, empresa activa e papel lidos no servidor em cada pedido |
| Tabelas de negócio (clientes, artigos, documentos) e chaves únicas com `tenant_id` | ⏳ Por fazer: cada tabela nova entra em `TENANT_SCOPED_MODELS` e na suite |
| Importador do localStorage | ⏳ Por fazer |

## Fase 2 · Autenticação e empresas
- Better Auth com o adaptador Prisma e os plugins `organization`, `admin`, `twoFactor`, `captcha` (Turnstile) e `nextCookies`.
- Limite de tentativas guardado na base de dados.
- Resend para verificação, recuperação e convites, com a fila `email_outbox`.
- `proxy.ts` (redireccionamento optimista); validação da sessão em cada página e acção.
- Criação de empresa com NIF único, papéis `OWNER`, `ADMIN`, `OPERATOR` e `ACCOUNTANT`, e convites de 7 dias.
- Registo de consentimentos no registo (caixas por marcar), sem enviar marketing.
- **Saída:**
  - e2e de registo → verificação → empresa → login → recuperação;
  - matriz de permissões verde;
  - Turnstile validado no servidor (teste com validação simulada identificada);
  - nenhum segredo no bundle do cliente (verificado).

**Estado a 03/11/2026 (em curso):**

| Item | Estado |
|---|---|
| Better Auth 1.7.15 com Prisma, `organization`, `twoFactor`, `captcha` e `nextCookies` | ✅ Feito |
| Plugin `admin` (equipa da plataforma) | ⏳ Fase 6, com o backoffice |
| Limite de tentativas na base de dados (login, registo, recuperação, verificação, códigos 2FA) | ✅ Feito |
| Resend: confirmação, nova senha, senha alterada e convite | ✅ Feito e testado com entrega real |
| Fila `email_outbox` com novas tentativas | ✅ Feito: até 5 tentativas (1, 5, 15 e 60 min), chave de idempotência do Resend, desiste quando o link expira, apaga o corpo depois do envio; processador a cada 60 s no servidor (`EMAIL_OUTBOX_WORKER`) |
| `proxy.ts` e validação da sessão em cada página | ✅ Feito |
| Criação de empresa, papéis `owner`, `admin`, `operator` e `accountant` | ✅ Feito; um convite nunca dá `owner` |
| Convites de 7 dias (D-09 ainda proposta) e página `/convite/[id]` | ✅ Feito |
| Utilizadores e perfis em Configurações (convidar, reenviar, cancelar, mudar papel, retirar) | ✅ Feito a 03/11/2026 e testado (integração e e2e). Acções do servidor com a guarda da matriz, depois o Better Auth, que protege o proprietário e audita. Limite de utilizadores no gancho do convite e ao aceitar (`membershipLimit`): membros e convites pendentes contam, incluindo o proprietário; até às assinaturas (Fase 4) vale o do trial, lido do catálogo (PRO, D-08 ainda proposta). Quem é retirado volta à sua empresa, se tiver outra |
| NIF único por empresa | ✅ Feito: `UNIQUE` em `company_profile.tax_id`, com mensagem clara na UI |
| Consentimentos no registo | ✅ Feito: caixas por marcar no registo e em «A minha conta», com prova só de acrescentar (`consent_events`). Um «sim» só vale para as versões do texto aceites (`ACCEPTED_CONSENT_VERSIONS`); se o texto mudar, deixa de contar e «A minha conta» pede para renovar. Textos provisórios até J-05, J-06 e J-08 (perguntas no doc. 06); nada vai para o Brevo nem para o Listmonk |
| Turnstile no registo, login e nova senha | ✅ Feito, desligado por omissão (`TURNSTILE_ENABLED`); widget de produção criado e chave secreta rodada (D-16). A aplicação lê os segredos de ficheiros (`<NOME>_FILE`, Docker secrets); a cópia da chave para o servidor é feita pelo responsável (`docs/infra/segredos-producao.md`) |
| 2FA por aplicação autenticadora, com códigos de recuperação e bloqueio após 5 erros | ✅ Feito (opcional para clientes) |
| Auditoria de login, falhas, saída, senha, 2FA, empresas e convites (IP em hash) | ✅ Feito |
| Terminar sessão, menu da conta e página «A minha conta» | ✅ Feito |
| e2e com Playwright | ✅ Feito: `@playwright/test` 1.64.1, `npm run test:e2e` (conta, consentimentos, documentos, relatórios, suporte, CSP). Desde 03/11/2026 correm num servidor próprio (porta 3200, pasta `.next-e2e`) e numa base descartável `*_e2e`, recriada antes de cada execução: a base de desenvolvimento deixou de receber dados de teste |
| Verificação automática de segredos no bundle | ✅ Feito: `npm run check:client-secrets` depois de `npm run build` (valores das variáveis secretas e formatos de chaves) |
| Código QR no 2FA (D-15) | ✅ Feito |

## Fase 3 · Facturação no servidor
- Documentos, clientes, artigos e configurações passam para o Postgres, com as mesmas regras de domínio.
- Numeração com bloqueio de série e `UNIQUE (tenant_id, series_id, number)`; documentos emitidos imutáveis (sem `UPDATE` nem `DELETE` nos campos fiscais).
- PDF e envio por email (Resend).
- A emissão fiscal continua bloqueada até à Fase 9.
- **Saída:** 10 emissões concorrentes dão 10 números distintos; o teste de imutabilidade e o teste de equivalência do Fiscal Engine passam.

**Estado a 03/11/2026 (em curso):**

| Item | Estado |
|---|---|
| Tabelas `company_profile`, `customer`, `catalog_item`, `document`, `deleted_draft` com `tenant_id` e extensão de isolamento | ✅ Feito |
| Server Actions com sessão, empresa activa do servidor e permissão em cada pedido | ✅ Feito |
| Numeração atribuída pelo servidor sob bloqueio da série e `UNIQUE (tenant_id, series, sequence)` | ✅ Feito; 10 emissões concorrentes dão 1 a 10 |
| Imutabilidade dos emitidos por trigger (sem apagar, sem mudar número, datas, totais ou empresa; anular só uma vez) | ✅ Feito e testado |
| Importação, a pedido, dos dados guardados no browser (só rascunhos e pró-formas válidas) | ✅ Feito |
| Totais recalculados no servidor na emissão | ✅ Feito (M2, autorizada a 03/11/2026): o servidor recalcula com o Fiscal Engine e o catálogo real e só congela se baterem com os que a pessoa viu; senão recusa sem gastar número. Testado (unidade, integração e e2e) |
| Autor real no histórico dos documentos: o servidor carimba cada evento novo com o nome de quem tem a sessão | ✅ Feito e testado (integração e e2e) |
| PDF original na emissão: tabela `document_pdf` (BYTEA), SHA-256 conferido pela base, sem substituição nem apagamento (triggers), descarga com o mesmo SHA-256 e auditoria | ✅ Feito e testado; modelo `a4-v1` com React-PDF |
| Envio por email com o PDF original anexado, pela fila `email_outbox` (Resend), com auditoria e evento «Enviado» no histórico | ✅ Feito e testado (e2e com endereço de teste do Resend) |
| Mensagens de email da empresa (Configurações › Email): um texto para facturas, notas e pró-formas e outro para recibos, até 1000 caracteres, já escrito na janela de envio e alterável em cada envio | ✅ Feito a 03/11/2026 e testado (unidade e e2e) |
| Cópias de segurança e teste de recuperação (`npm run db:backup`, `npm run db:restore-check`): SHA-256 da cópia, contagens, cada PDF conferido, triggers presentes | ✅ Feito; cópia adulterada recusada. Cópias cifradas fora do servidor ficam para a Fase 8 |
| PDF do recibo | ✅ Feito e testado: modelo próprio `a4-recibo-v1` com os totais congelados de cada documento pago, arquivado na emissão como os outros originais, descarga e envio por email |
| Relatórios de gestão (resumo, documentos, IVA por taxa, clientes, em aberto) e exportação CSV auditada, só sobre os totais congelados | ✅ Feito e testado (unidade, integração e e2e). O SAF-T (AO) continua à espera dos requisitos oficiais |

## Fase 4 · Planos, subscrições e quotas
- Catálogo versionado (doc. 04 §8), contratos com retrato congelado, contador mensal e trial.
- Máquina de estados, tarefas agendadas idempotentes e avisos.
- Página de planos com os quatro separadores sem recarregar a página: «1 mês» mostra o START; «3, 6 e 12 meses» mostram ESSENCIAL, PRO e MAX; o ENTERPRISE aparece em todos.
- **Saída:**
  - quota aplicada na fronteira exacta (N passa, N+1 falha);
  - NC e recibos nunca bloqueados;
  - mudar o preço não altera contratos pagos;
  - o trial não reinicia;
  - transições de mês e de fuso correctas.

## Fase 5 · Pagamentos da subscrição
- Interface `PaymentProvider` e `EasyPayProvider` (AppyPay v2.0, método REF), **só contra o ambiente de teste** até à aprovação de produção.
- Token OAuth2 em cache; segredos em variáveis do servidor, validados no arranque (falta de uma variável desliga os pagamentos com aviso no backoffice, nunca simula).
- Página de pagamento com o widget da EasyPay em modo `async`, com o valor e o identificador gerados no servidor; CSP ajustada ao widget.
- Ecrã de configuração no backoffice: método REF, métodos activos, nome e logótipo, prazo da referência e notificações; estado das credenciais e do último webhook, sem mostrar segredos.
- Endpoint de webhook que regista o evento e reconsulta a cobrança antes de activar; tarefa de reconsulta das referências pendentes.
- Activação idempotente; discrepâncias e conciliação diária com a lista de cobranças.
- Sem confirmação manual em lado nenhum.
- Documento fiscal da subscrição: **só depois de F-17 respondida** e da emissão fiscal disponível.
- **Saída:** webhook repetido não estende o período; webhook que a API não confirma não activa nada; valor divergente vira discrepância; corrida entre webhook e reconsulta activa uma só vez; nenhuma rota permite marcar um pagamento como pago.

## Fase 6 · Backoffice
- Host `admin.`, contas da equipa, 2FA obrigatório, papéis do doc. 03 e auditoria só de acrescentar.
- Fichas de empresas, subscrições, pagamentos, gestão comercial e monitorização (só o que já existir das Fases 7 e 8).
- **Saída:** matriz de papéis da plataforma verde; nenhuma rota de edição de documentos emitidos; todas as acções sensíveis com registo de auditoria.

## Fase 7 · Suporte e comunicação
- Chatwoot: widget com identidade HMAC, caixa de email, indicadores no backoffice.

**Estado a 03/11/2026 (adiantado):** Chatwoot 4.19.1 (edição comunitária) local em Docker (`compose.chatwoot.yaml`, `npm run support:*`), só em 127.0.0.1:3100. Página «Ajuda e suporte» com o widget, identidade assinada no servidor (HMAC-SHA256), atributos por lista fechada, interruptor `CHATWOOT_ENABLED` e estado real quando desligado ou sem resposta; a conversa sai do browser ao terminar a sessão. Testes e2e apagam os contactos que criam no Chatwoot local e ficam de fora quando ele está desligado. **Produção preparada, por instalar:** `deploy/chatwoot/` (Caddy com HTTPS, `FORCE_SSL`, SMTP do Resend, segredos fora do Git) e procedimento em `docs/infra/chatwoot-producao.md`; a CSP já autoriza a origem do Chatwoot quando ligado. Falta: o servidor auxiliar (D-05), a caixa `suporte@` (adiada pelo responsável) e os indicadores no backoffice (dependem da Fase 6).
- Centro de consentimento e preferências; Brevo (eventos e webhooks de saída); Listmonk mais tarde (D-10).
- **Saída:** a saída numa ferramenta propaga-se às outras; um contacto sem consentimento nunca chega ao Brevo ou ao Listmonk (teste).
- **Notificações push (D-19, adiantado a 03/11/2026):** ✅ implementadas e ligadas em desenvolvimento (lembretes das facturas por terminar, dicas e piadinhas com emoji, ofertas; horas de Luanda e limites; prova das escolhas). Falta: a aprovação das mensagens do catálogo pelo responsável, a verificação à mão num Chrome normal, a confirmação escrita do jurista (J-11) e o deploy (Fase 8, com `vapid_private_key` nos segredos). Doc. 05 §11.

## Fase 8 · Observabilidade e produção
- Sentry com limpeza de dados (teste do `beforeSend`) e Umami.
- Monitorização externa e página de estado.
- Dockerfile, `compose.production.yaml`, Caddy, backups cifrados fora do servidor com restauro testado.
- **Adiantado a 03/11/2026:** Content Security Policy com nonce por pedido (`src/proxy.ts`, `src/lib/security/csp.ts`), testada em e2e sem violações; segredos por ficheiro (`<NOME>_FILE`, lidos no arranque em `instrumentation.ts`).
- Segundo servidor (D-05).
- **Saída:** checklist de produção (`docs/deployment.md` §6 actualizado); restauro testado; termos e privacidade publicados (J-08).

## Fase 9 · Fiscal: regras, AGT e SAF-T
- Modelo de regras alargado (doc. 06 §4).
- Activação regra a regra, com resposta profissional arquivada.
- Leitura da documentação AGT v2; homologação; séries; SAF-T com o XSD oficial.
- **Saída:** cada regra activa com nota de activação e testes; homologação documentada com evidência. **Nunca** se declara certificação sem prova.

## Fora de qualquer fase (aguarda terceiros)
- EasyPay: credenciais de teste da API e do widget, chave do método REF, autenticação do webhook e verificação da conta bancária (E-01 a E-10). A integração directa com a EMIS deixa de ser necessária para as subscrições.
- WhatsApp no Chatwoot: conta Meta Business.
- Respostas do contabilista, do jurista e da AGT (doc. 06).
