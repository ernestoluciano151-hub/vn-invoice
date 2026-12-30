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
| Tabelas de negócio (clientes, artigos, documentos) e chaves únicas com `tenant_id` | ✅ Feito na Fase 3 (`company_profile`, `customer`, `catalog_item`, `document`, `deleted_draft`), na extensão de isolamento e na suite |
| Importador do localStorage | ✅ Feito na Fase 3 (importação a pedido, só rascunhos e pró-formas válidas) |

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
| Plugin `admin` (equipa da plataforma) | Substituído (D-33, 04/11/2026) por um segundo Better Auth só para a equipa; ver Fase 6 |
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
| PDF original na emissão: tabela `document_pdf` (BYTEA), SHA-256 conferido pela base, sem substituição nem apagamento (triggers), descarga com o mesmo SHA-256 e auditoria | ✅ Feito e testado; modelo `a4-v1` (desde 03/12/2026, `a4-v2`, D-40) com React-PDF |
| Envio por email com o PDF original anexado, pela fila `email_outbox` (Resend), com auditoria e evento «Enviado» no histórico | ✅ Feito e testado (e2e com endereço de teste do Resend) |
| Mensagens de email da empresa (Configurações › Email): um texto para facturas, notas e pró-formas e outro para recibos, até 1000 caracteres, já escrito na janela de envio e alterável em cada envio | ✅ Feito a 03/11/2026 e testado (unidade e e2e) |
| Cópias de segurança e teste de recuperação (`npm run db:backup`, `npm run db:restore-check`): SHA-256 da cópia, contagens, cada PDF conferido, triggers presentes | ✅ Feito; cópia adulterada recusada. Cópias cifradas fora do servidor ficam para a Fase 8 |
| PDF do recibo | ✅ Feito e testado: modelo próprio `a4-recibo-v1` com os totais congelados de cada documento pago, arquivado na emissão como os outros originais, descarga e envio por email |
| Relatórios de gestão (resumo, documentos, IVA por taxa, clientes, em aberto) e exportação CSV auditada, só sobre os totais congelados | ✅ Feito e testado (unidade, integração e e2e). Exportação em JSON acrescentada a 29/12/2026, em produção desde 30/12/2026 (`docs/agt/plano-exportacao-json.md`). O SAF-T (AO) continua à espera dos requisitos oficiais |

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

**Estado a 03/11/2026 (em curso, aprovada pelo responsável):**

| Item | Estado |
|---|---|
| Catálogo na base (`plans`, `plan_versions`, `plan_prices`), versão 1 = matriz decidida a 01/11, em rascunho até ao D-04 | ✅ Feito. Versão 1 publicada pelo responsável no backoffice a 08/11/2026 (D-04); a página inicial mostra os 10 preços (6 500 a 108 000 Kz). Versão publicada não muda (trigger); preços só mudam em rascunho; durações por nível guardadas pela base. O ficheiro de rascunho saiu do código (fica só como referência dos testes) |
| Subscrição por empresa, trial de 30 dias desde a criação, que não reinicia nem se prolonga (trigger); um trial por NIF (`trial_claims`) | ✅ Feito e testado. Empresas que já existiam: trial a contar do dia da migração (decisão do responsável) |
| Contratos com retrato congelado (`subscription_contracts`), só de acrescentar e um por pagamento | ✅ Tabela e guardas. Nenhuma rota cria contratos: só a confirmação da EasyPay, na Fase 5 |
| Máquina de estados e estado efectivo pelas datas (trial, activa, 7 dias em atraso, expirada, suspensa, não renova) | ✅ Feito e testado |
| Quota mensal (D-03) no fuso de Luanda, gasta na transacção da emissão com UPDATE condicional | ✅ Feito e testado na fronteira e com emissões ao mesmo tempo. As facturas continuam bloqueadas até à Fase 9, por isso a quota só se exercita hoje nos testes da base |
| Conta pausada com a subscrição expirada (D-20, alargado duas vezes a 03/11/2026): pára tudo o que é da empresa, incluindo consultar, descarregar, exportar, configurações e utilizadores | ✅ Feito e testado (integração e e2e): guarda única no servidor (`tenantAction`), páginas da empresa num grupo que leva à Subscrição, ganchos do Better Auth para a equipa. Continuam a subscrição, a ajuda e a conta pessoal |
| Limite de utilizadores por empresa, lido da subscrição | ✅ Feito (substitui o limite único do trial) |
| Tarefa agendada (10 em 10 minutos): transições por data auditadas, avisos do trial (15, 7, 3 e 1 dia e pausa) e da renovação (15, 7, 3 e 1 dia, 7, 3 e 1 no START, atraso e pausa), um por contrato | ✅ Feito e testado (idempotente, mesmo com voltas ao mesmo tempo). **Os 11 textos dos emails foram aprovados pelo responsável e ligados a 05/12/2026** (D-37): saem para os proprietários da empresa com o botão «Ver a subscrição», um de cada tipo. O aviso «por renovar» quase nunca sai, porque sem tolerância (D-13) a conta passa logo a pausada |
| Faixa na app e estado real em Subscrição (estado, documentos do mês, lugares) | ✅ Feito e testado (e2e) |
| Pedidos de plano (D-12, D-21, D-22): compra, renovação, upgrade imediato com os dias que faltam em desconto, mudança para menos na renovação, preço do dia, códigos promocionais | ✅ Pedido feito, guardado e cancelável na página da Subscrição (só o proprietário), com as regras guardadas pela base e testado (unidade, integração e e2e). Só se vende sobre versões publicadas, por isso hoje os botões dizem «Disponível quando os preços forem publicados» (D-04). **Falta:** pagar o pedido e criar o contrato (Fase 5, EasyPay) e criar códigos (Fase 6, super administrador) |

## Fase 5 · Pagamentos da subscrição
- **Cancelamento (D-28):** «Não renovar» passa a subscrição activa a `cancelled` (vale até ao fim do período pago); só faz sentido com contratos pagos, por isso entra aqui.
- **Retenção de 6,5% (D-29):** nenhuma retenção automática no valor das subscrições até haver orientação da AGT.
- Interface `PaymentProvider` e `EasyPayProvider` (AppyPay v2.0, método REF), **só contra o ambiente de teste** até à aprovação de produção.
- Token OAuth2 em cache; segredos em variáveis do servidor, validados no arranque (falta de uma variável desliga os pagamentos com aviso no backoffice, nunca simula).
- Página de pagamento com o widget da EasyPay em modo `async`, com o valor e o identificador gerados no servidor; CSP ajustada ao widget.
- Ecrã de configuração no backoffice: método REF, métodos activos, nome e logótipo, prazo da referência e notificações; estado das credenciais e do último webhook, sem mostrar segredos.
- Endpoint de webhook que regista o evento e reconsulta a cobrança antes de activar; tarefa de reconsulta das referências pendentes.
- Activação idempotente; discrepâncias e conciliação diária com a lista de cobranças.
- Sem confirmação manual em lado nenhum.
- Documento fiscal da subscrição: **só depois de F-17 respondida** e da emissão fiscal disponível.
- **Saída:** webhook repetido não estende o período; webhook que a API não confirma não activa nada; valor divergente vira discrepância; corrida entre webhook e reconsulta activa uma só vez; nenhuma rota permite marcar um pagamento como pago.

**Estado a 04/11/2026:** implementada e testada **com um fornecedor falso**; nada foi ensaiado com a EasyPay. Ajustada no mesmo dia às decisões do responsável (só referência, gerada ao escolher o plano, 72 horas, sem confirmação à mão, widget em espera; D-24, D-32) e preparada para o ensaio com valores reais (D-34, `docs/infra/ensaio-pagamento-real.md`). Pormenor no doc. 05 §9 («Fase 5 implementada com fornecedor falso»).

| Item | Estado |
|---|---|
| Cliente da API (token com `resource`, cache, cobranças, consulta, procura) | ✅ Testado com respostas fictícias na forma da documentação oficial. **Falta:** o ensaio real com o START (D-34) |
| Webhook `POST /api/webhooks/easypay` (regista, responde, reconsulta depois) | ✅ Testado. Em produção responde em `https://vninvoice.co.ao/api/webhooks/easypay` e a Cloudflare deixa passar um `POST` de servidor (verificado a 08/11/2026). **03/12/2026:** EasyPay ligada em produção (token aceite, webhook responde `400 invalid_payload` a um corpo vazio) e webhook criado no portal (POST, Transacional, sem parâmetros). A primeira referência do ensaio D-34 falhou porque a API de produção da EasyPay (`gwy-api.appypay.co.ao`) responde `HTTP Error 500.30 - ASP.NET Core app failed to start` a todos os pedidos, com ou sem token (a de teste responde); nada foi cobrado nem activado e o pedido ficou cancelado. Reportado ao apoio da EasyPay pelo responsável. **Ensaio D-34 passou às 12:27 do mesmo dia**, depois de a EasyPay corrigir a API: pagamento às 12:27:28, webhook `Success` às 12:27:35, consulta à API e plano activo às 12:27:37; comissão 25,00 Kz; referência com 24 h e não 72 h (E-06). Detalhe em `docs/infra/ensaio-pagamento-real.md`. **Falta:** a conciliação do dia seguinte |
| Tentativas e referência gerada com o pedido, na página da subscrição | ✅ Testado (unidade, integração e e2e). Widget em espera (D-32) |
| Activação idempotente, renovação que vigora no dia certo, trial que acaba no pagamento | ✅ Testado, incluindo duas reconsultas ao mesmo tempo |
| Reconsulta de 5 em 5 minutos e expiração das tentativas fora do prazo | ✅ Testado |
| Saída da fase (os cinco pontos acima) | ✅ Com o fornecedor falso. A homologação exige o ensaio real com o START (D-34) |
| «Não renovar» (D-28), ecrã de configuração no backoffice, discrepâncias e conciliação diária | ✅ Feito com a Fase 6 (conciliação diária com CSV a 05/11/2026); integrado na `main` a 05/11/2026 |
| Prazo da referência (E-06) | ✅ Pedido e referência valem 72 horas (D-24), com 15 minutos de margem de confirmação; testado |

## Fase 6 · Backoffice
- **Aprovada a 04/11/2026 (D-33), todas as etapas 6.1 a 6.5.** Segundo Better Auth para a equipa, dois passos obrigatórios, sessão de 8 h com 30 min sem actividade, cinco papéis, sem prolongamento do trial, suspensão com a mensagem aprovada.
- Host `admin.`, contas da equipa, 2FA obrigatório, papéis do doc. 03 e auditoria só de acrescentar.
- Fichas de empresas, subscrições, pagamentos, gestão comercial e monitorização (só o que já existir das Fases 7 e 8).
- **Pedidos de eliminação da conta (D-28):** lista dos pedidos em aberto, tratamento auditado e o procedimento de eliminação que conserva os documentos fiscais e os registos obrigatórios (depende do J-04). Os pedidos já são registados em «A minha conta» desde 04/11/2026.
- Página de lembrete com todas as definições comerciais em vigor: códigos promocionais (10/15/25/30%), prazos de pagamento, Termos, newsletter e outras (doc. 03 §3.4, pedido do responsável a 03/11/2026).
- **Saída:** matriz de papéis da plataforma verde; nenhuma rota de edição de documentos emitidos; todas as acções sensíveis com registo de auditoria.
- **Estado a 04/11/2026: implementada em desenvolvimento, 6.1 a 6.5 e a página de auditoria** (detalhe no doc. 03 §6). Matriz de papéis verde (testes de unidade e integração, página a página para os cinco papéis); nenhuma rota de confirmação de pagamento nem de edição de documentos (teste que procura essas funções no código do backoffice); auditoria só de acrescentar com gatilhos na base. **Falta para produção:** Caddy e variáveis do host `admin.` (Fase 8), o primeiro administrador no servidor e o domínio na chave do Turnstile. **A 05/11/2026 (autorizado pelo responsável, «avança»):** conciliação diária com CSV, indicadores do Chatwoot (página Suporte, por ligar) e acesso assistido (D-07), em desenvolvimento. Fica para depois: observabilidade (Fase 8) e o tratamento dos pedidos de eliminação, que espera pelo J-04 (D-28: nada se apaga até lá). A aprovação a dois já está coberta pelas decisões anteriores (doc. 03 §3.4 e D-33): descontos só por códigos promocionais com percentagens fixas, criados apenas pelo `PLATFORM_ADMIN`, e nenhum pagamento se confirma à mão. **Integrada na `main` a 05/11/2026** (PR #1, depois da revisão).

## Fase 7 · Suporte e comunicação
- Chatwoot: widget com identidade HMAC, caixa de email, indicadores no backoffice.

**Estado a 03/11/2026 (adiantado):** Chatwoot 4.19.1 (edição comunitária) local em Docker (`compose.chatwoot.yaml`, `npm run support:*`), só em 127.0.0.1:3100. Página «Ajuda e suporte» com o widget, identidade assinada no servidor (HMAC-SHA256), atributos por lista fechada, interruptor `CHATWOOT_ENABLED` e estado real quando desligado ou sem resposta; a conversa sai do browser ao terminar a sessão. Testes e2e apagam os contactos que criam no Chatwoot local e ficam de fora quando ele está desligado. **Produção preparada, por instalar:** `deploy/chatwoot/` (Caddy com HTTPS, `FORCE_SSL`, SMTP do Resend, segredos fora do Git) e procedimento em `docs/infra/chatwoot-producao.md`; a CSP já autoriza a origem do Chatwoot quando ligado. Falta: o servidor auxiliar (D-05), a ligação da caixa `suporte@` ao Chatwoot (a caixa foi criada no Microsoft 365 a 07/12/2026, D-36) e os indicadores no backoffice (dependem da Fase 6).
- Centro de consentimento e preferências; Brevo (eventos e webhooks de saída); Listmonk mais tarde (D-10).
- **Saída:** a saída numa ferramenta propaga-se às outras; um contacto sem consentimento nunca chega ao Brevo ou ao Listmonk (teste).
- **Notificações push (D-19, adiantado a 03/11/2026):** ✅ implementadas e ligadas em desenvolvimento (lembretes das facturas por terminar, dicas e piadinhas com emoji, ofertas; horas de Luanda e limites; prova das escolhas). Catálogo aprovado (03/11/2026; «tip-help» revisto a 07/12/2026), J-11 respondido a 07/12/2026 e ligadas em produção desde 04/12/2026 (versão `5877179`, `vapid_private_key` nos segredos). **Revisão de 16/12/2026:** renovação da subscrição pelo browser (`pushsubscriptionchange`), urgência `normal` em todos os envios, motivo de cada saída guardado (`push_subscription_removals`, migração `20261216100000_push_subscription_removals`, só aditiva, aplicada nas bases locais) e aviso em «A minha conta» quando um browser deixou de receber. Falta: a verificação à mão num Chrome normal. Doc. 05 §11.

## Fase 8 · Observabilidade e produção
- Sentry com limpeza de dados (teste do `beforeSend`) e Umami.
- Monitorização externa e página de estado.
- Dockerfile, `compose.production.yaml`, Caddy, backups cifrados fora do servidor com restauro testado.
- **Adiantado a 03/11/2026:** Content Security Policy com nonce por pedido (`src/proxy.ts`, `src/lib/security/csp.ts`), testada em e2e sem violações; segredos por ficheiro (`<NOME>_FILE`, lidos no arranque em `instrumentation.ts`).
- Segundo servidor (D-05).
- **Lista de custos dos serviços externos** (pedido do responsável a 03/11/2026): cada serviço (Resend, Brevo, Sentry, Turnstile, EasyPay, alojamento e outros) com o plano recomendado, o limite que importa (por exemplo, a quota diária de envios do Resend) e o custo, para garantir o funcionamento regular antes de abrir ao público.
- **Saída:** checklist de produção (`docs/deployment.md` §6 actualizado); restauro testado; termos e privacidade publicados (J-08; Termos e Condições já no registo, D-23, à espera do J-13).
- **Estado a 05/11/2026 (autorizado pelo responsável, «avança com a fase 8»):**

| Item | Estado |
|---|---|
| `Dockerfile` (alvos `app` e `tools`), `.dockerignore`, `deploy/production/compose.yaml` e `Caddyfile` | ✅ Feito e verificado localmente: imagem construída, a correr só de leitura e sem privilégios, `/api/health` responde, `tools status` lê as migrações; Caddyfile e compose validados. **24/11/2026:** OpenSSL na construção e nas ferramentas (acaba o aviso do Prisma e usa o motor de migrações do OpenSSL 3); o registo de erros do Caddy passou a esconder cabeçalhos e tokens como o de acessos; saiu o site `pagamentos-teste`. Os certificados atrás da Cloudflare têm caminho para renovar (confirmar perto de 05/01/2027) |
| Rota `/api/health` (só «ok» ou «unavailable») | ✅ Feito |
| Indexação (D-35, revisto a 05/11/2026): só as páginas públicas (entrar, registar, recuperar a senha, termos); a app, o backoffice, a API e as páginas com tokens com `noindex` e `Disallow`; `X-Robots-Tag` no `admin.` | ✅ Feito e testado (`tests/seo/`), conferido em desenvolvimento |
| Página inicial pública e SEO técnico (D-35, revisto a 07/11/2026): apresentação com período experimental, preços do catálogo publicado e estado real perante a AGT; canónico, Open Graph, `sitemap.xml`, dados estruturados | ✅ Textos aprovados pelo responsável e em produção a 07/11/2026 (versão `91c60e4`). Google Search Console: propriedade de domínio verificada pelo registo TXT na Cloudflare, `sitemap.xml` enviado e indexação da página inicial pedida (o teste ao vivo do Googlebot diz que a página pode ser indexada). Bing Webmaster Tools: propriedade importada do Search Console (sem registo DNS próprio) e `sitemap.xml` enviado a 07/11/2026 |
| Cópias cifradas fora do servidor (`backup.sh` com age e rclone) e restauro de uma cópia de produção no Mac (`RESTORE_CHECK_OFFLINE=1`) | ✅ Cópias diárias no servidor desde 08/11/2026: par de chaves age criado no Mac do responsável (a privada fica só lá e deve ter cópia num cofre de senhas; a pública em `secrets/backup_recipient.txt`), primeira cópia cifrada feita à mão (183 892 bytes) e cron às 04:15 de Luanda. Destino fora do servidor decidido a 05/11/2026: Backblaze B2 EU Central com Object Lock (D-39), passo a passo em `docs/infra/deploy-producao.md` §2. **Cópias fora do servidor desde 04/12/2026:** conta nova na Backblaze B2 EU Central (a de US East não é usada), contentor privado `vn-invoice-backups` com cifra e Object Lock, chave só para esse contentor (Read and Write, sem prazo) e `secrets/rclone.conf` no servidor; duas cópias enviadas à mão (20261204-164328 e 20261204-164636, 187 337 bytes cada, com o `.sha256`). Uma primeira chave foi colada por engano na linha de comandos: o histórico foi limpo e a chave apagada na Backblaze antes de criar a que está em uso. Retenção Compliance de 30 dias e ciclo de vida (esconder aos 90 dias, apagar 1 dia depois) confirmados pelo responsável. **Primeiro restauro real a 04/12/2026:** a cópia 20261204-164636 descarregada da Backblaze bateu com o `.sha256`, abriu com a chave age guardada nas notas do item `vn-invoice-backup.key` da app Palavras-passe e o `db:restore-check` (`RESTORE_CHECK_OFFLINE=1`) confirmou a recuperação (1 organização, 1 cliente, 23 registos de auditoria, 2 consentimentos; ainda sem documentos nem PDFs em produção, por isso nenhum PDF a conferir). O `prod.dump` decifrado foi apagado no fim. ✅ Fechado; repetir o restauro todos os meses |
| Procedimento de deploy, actualização e reversão | ✅ `docs/infra/deploy-producao.md`. Revisto a 05/11/2026 como passo a passo (pasta própria do código, Sentry, Umami, publicação dos planos). Registo DNS `admin` criado a 05/11/2026. **Falta:** o responsável correr os passos no servidor (segredos, primeiro arranque, primeiro administrador, publicação dos planos) |
| Sentry e Umami | ✅ Feito 05/11/2026, desligados até ao deploy: Sentry (UE) no servidor e no browser, só erros, sem recolha automática e com limpeza testada (`tests/observability/`) e conferida num evento real no Sentry; o browser envia pelo túnel `/sentry-tunnel`. Umami Cloud (UE) só nas páginas públicas, sem query, sem tokens no caminho, com «Do Not Track». **Falta:** ligar no `app.env` do servidor. Source maps (05/11/2026): o token do Sentry entra só no build como segredo do BuildKit, os mapas vão para o Sentry e são apagados; sem token, nada; o build falha se ficar um mapa público em `.next/static` (verificado sem token). **Falta:** o responsável criar o token (passo 3) |
| Monitorização externa e página de estado | ✅ Em funcionamento desde 08/11/2026 (D-38, UptimeRobot gratuito): três monitores de 5 em 5 minutos (aplicação e base por palavra-chave em `/api/health`, entrada, backoffice), avisos por email ao responsável e página de estado «VN INVOICE» (`stats.uptimerobot.com/u1eYKv6pol`) só com os dois primeiros, sem endereços nem certificação. Ensaio a 08/11/2026: aplicação parada, chegaram os emails de falha (502) da aplicação e base, da entrada e do monitor antigo da página inicial e, depois de a ligar, os de reposição; incidente de cerca de 5 minutos (08:46 a 08:51 UTC). O monitor do backoffice não chegou a apanhar a paragem (as verificações de 5 em 5 minutos caíram fora dela); a página responde pela mesma aplicação, sem cache da Cloudflare |
| Lista de custos | ✅ `docs/infra/custos-servicos.md` com os preços das páginas oficiais a 05/11/2026; escolhas com o responsável (recomendado o Resend Pro antes de abrir) |
| Termos e privacidade (J-08, J-13) | ⏳ À espera do jurista. Preparado a 05/11/2026: inventário dos dados pessoais e dos serviços que os recebem (`docs/compliance/inventario-dados-pessoais.md`), para a política de privacidade e o contrato de subcontratação |

## Fase 9 · Fiscal: regras, AGT e SAF-T
- **Pendente até à certificação (decisão do responsável a 05/11/2026).** Nada desta fase se activa antes disso.
- **07/12/2026 (D-41):** revisto depois da resposta da AGT. A fase corre **em homologação antes da certificação**, só no Mac do responsável e com credenciais de teste; a produção continua com a AGT desligada. Plano e estado em `docs/agt/plano-homologacao.md`. **Feito no mesmo dia:** tabelas das submissões (migração `20261207100000_agt_submissions`, só aditiva) e tarefa de envio e de consulta de estado, testadas com uma AGT falsa; ainda não ligadas ao arranque do servidor. **F4 parte 1 (mesmo dia):** tipo de operação da AGT no artigo e na linha, e conversão do documento guardado para o registarFactura, com recusa do que não bate com as fórmulas da AGT; a emissão não mudou (parte 2 por fazer). **F4 parte 2 (mesmo dia):** emissão com o número da AGT em homologação, só para as empresas de `AGT_TRIAL_TENANT_IDS` e nunca com `NODE_ENV=production`; série automática, conversão antes do número e validações no editor; QR no PDF adiado. A produção continua com a emissão fiscal bloqueada. **08/12/2026:** a versão `a05a126` foi para o servidor de produção com a migração `20261207100000_agt_submissions` (as tabelas ficam vazias); lá, a AGT continua desligada (`AGT_ENVIRONMENT=disabled`, sem `AGT_TRIAL_TENANT_IDS`) e a tarefa de submissão não arranca. **F9 (08/12/2026, passo 4):** secção «Informação fiscal» no detalhe do documento e etiqueta do estado na AGT na lista, só leitura, com os erros oficiais tal como vieram e sem dados técnicos; só aparece em documentos com número da AGT, por isso nada muda em produção. **F7 (08/12/2026, passo 4):** correcção de um rejeitado com um documento novo (outro número da série, `documentStatus` C e `rejectedDocumentNo`), com a migração `20261208100000_document_agt_correction` (só aditiva, aplicada na base de desenvolvimento); só o proprietário e o administrador corrigem (D1) e as notas sobre um rejeitado ficam recusadas (D3). No mesmo dia, a versão `8867f27` foi para o servidor de produção com essa migração, junto com o F9; lá a AGT continua desligada e nada disto aparece. **F10 (08/12/2026):** guia do ensaio de homologação e modelo das evidências em `docs/compliance/homologacao/`, só documentação; o ensaio não começou e espera pelo acesso ao portal de homologação. **F8 parte 1 (10/12/2026):** consulta de documentos com `consultarFactura`, na reconciliação da tarefa (uma vez por dia nos documentos sem resultado) e no botão «Consultar na AGT» (proprietário e administrador, só no ensaio); só V ou P validam, o E93 vai a revisão; migração `20261210100000_agt_document_check` (só aditiva, aplicada nas bases locais). Sem chave do contribuinte no servidor (F6), o botão diz que ainda não é possível; em produção nada muda. **F6 parte 1 (10/12/2026):** cofre das chaves dos contribuintes, cifradas em envelope com a chave-mestra num Docker secret, carregadas só pela equipa no backoffice (`agt.keys.manage`, só empresas do ensaio em homologação); a substituída é apagada; migração `20261211100000_agt_taxpayer_credential` (só aditiva, aplicada nas bases locais). O botão «Consultar na AGT» já assina com a chave do cofre. Nenhuma chave real carregada. **F6 parte 2 (11/12/2026):** a tarefa de envio, consulta de estado e reconciliação arranca com o servidor e assina com a chave do cofre de cada empresa, só com `AGT_WORKER_ENABLED=true` (desligado por omissão), em homologação, fora de produção e para as empresas do ensaio; espera ainda pelo F11 e pelas chaves de teste. Nada saiu para a AGT. **F8 parte 2 (14/12/2026):** reconciliação diária com `listarFacturas` nas empresas do ensaio, dia a dia, página a página; as diferenças com os nossos documentos vão a revisão e nenhum estado muda; migração `20261214100000_agt_document_list_check` (só aditiva, aplicada nas bases locais). Testada com uma AGT falsa; nada saiu para a AGT. **Revisão AGT (14/12/2026):** página só de leitura no backoffice (`/backoffice/agt`, só o administrador) com o que a tarefa deixou por resolver. **QR da AGT (14/12/2026):** nos documentos com número da AGT, desde a emissão, no PDF arquivado e no papel do navegador; versão mínima onde o endereço cabe (I-32, P-AGT-20). **Abandonados e configuração (15/12/2026):** botão «Voltar a enviar» na Revisão AGT para os pedidos abandonados antes de chegar à AGT (só o administrador, com motivo e prova de E93 recente) e envios parados, sem abandono, por erros de configuração; migração `20261215100000_agt_submission_release_and_pause` (só aditiva, aplicada nas bases locais).
- Etapas 2 a 4 da estratégia de preparação (D-31): motor fiscal e facturação, integração e validação técnica, preparação da certificação.
- Histórico do perfil fiscal gravado desde 04/11/2026 (`company_fiscal_changes`, D-30) e **mostrado desde 06/11/2026** em Configurações › Empresa, cartão «Histórico fiscal»: só leitura, proprietário e administrador (`settings:view`), as 50 alterações mais recentes com quem, quando, antes e depois. Testado (unidade e e2e).
- Modelo de regras alargado (doc. 06 §4). **04/12/2026: preparado e desligado** (D-31): `operationTypes`, `legal` e `conditions` validados mas não avaliados pelo cálculo; tabela `fiscal_rule_versions` só de acrescentar. Nenhuma regra activada; equivalência e catálogo congelado testados.
- **Séries AGT: preparado e desligado a 04/12/2026** (D-31, autorizado pelo responsável: site fechado ao público e 0 documentos emitidos em produção). Tabelas `agt_series` e `agt_series_request` (só de acrescentar), colunas AGT no `document` com o trigger `document_guard` alargado, atribuição do número sob bloqueio por empresa e série, e casos de uso que recusam (desligada, mock, ou pendências P-AGT-03, P-AGT-05, P-AGT-09, P-AGT-12, P-AGT-18). Testado na unidade e na base de testes. A emissão fiscal continua bloqueada e nada fala com a AGT. Detalhe em `docs/agt/series.md`.
- Activação regra a regra, com resposta profissional arquivada.
- ~~Leitura da documentação AGT v2~~ feita a 05/11/2026 (`docs/agt/v2-diferencas.md`); homologação; séries; SAF-T com o XSD oficial.
- **Saída:** cada regra activa com nota de activação e testes; homologação documentada com evidência. **Nunca** se declara certificação sem prova.

## Fora de qualquer fase (aguarda terceiros)
- EasyPay: credenciais de teste da API e do widget, chave do método REF, autenticação do webhook e verificação da conta bancária (E-01 a E-10). A integração directa com a EMIS deixa de ser necessária para as subscrições.
- WhatsApp no Chatwoot: conta Meta Business.
- Respostas do contabilista, do jurista e da AGT (doc. 06).
