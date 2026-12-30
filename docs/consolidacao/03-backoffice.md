# 03 · Arquitectura do backoffice

> 01/11/2026 · Proposta. Implementação na Fase 6 (doc. 07). Substitui a «área do Super Admin» da P0.
> **04/11/2026 · Implementado em desenvolvimento (D-33), por publicar.** Estado por área no §6.

## 1. Separação da área de cliente

| Aspecto | Proposta |
|---|---|
| Endereço | `admin.vninvoice.co.ao` |
| Código | Mesma aplicação Next.js, páginas em `src/app/backoffice/` (caminho real `/backoffice/*`, sem reescritas, porque os pedidos de pré-carregamento do Next não passam pelo `proxy.ts`), módulo `src/modules/platform-admin/`. No host do backoffice, `/` leva a `/backoffice` e tudo o resto dá 404; noutro host, `/backoffice*` e `/api/platform-auth*` dão 404. As páginas e as rotas voltam a verificar o host |
| Contas | Contas da equipa **separadas** das contas de cliente. Quem é da equipa e também cliente tem duas contas |
| Sessão | 2FA obrigatório; sessão curta (8 h, ou 30 min sem actividade); o cookie do backoffice não serve na área de cliente |
| Rede | Opcional: restringir o backoffice a IPs da empresa ou VPN (decisão posterior) |
| Guardas | `requirePlatformPermission(ctx, "…")`, separada das guardas de empresa. Uma não serve para a outra |

Porque não uma aplicação à parte: duplicaria a autenticação, os modelos e o deploy. A separação por host, contas, sessão e guardas dá o isolamento necessário com menos superfície de erro.

## 2. Papéis da equipa (RBAC, menor privilégio)

| Papel | Pode | Não pode |
|---|---|---|
| `PLATFORM_ADMIN` | Tudo o que está abaixo; gerir a equipa e os papéis; configurações globais | Editar documentos fiscais emitidos (ninguém pode); aprovar sozinho o que exige duas pessoas; marcar um pagamento como pago |
| `OPERATOR` (operações) | Ver empresas e contas; suspender e reactivar com motivo (o trial **não** se prolonga, D-33) | Mexer em preços, pagamentos ou equipa |
| `SUPPORT` (suporte) | Ver metadados de empresas e contas; ver o estado da subscrição; ligar ao Chatwoot; reenviar emails de verificação | Ver o conteúdo de documentos sem acesso assistido (§5); suspender; mexer em pagamentos |
| `FINANCE` (financeiro) | Ver pagamentos, referências e discrepâncias; pedir reconsulta de uma cobrança à EasyPay; anotar discrepâncias; descontos dentro do limite; exportar a conciliação | Marcar um pagamento como pago (ninguém pode); alterar planos ou preços publicados; aprovar o desconto que ele próprio propôs |
| `TECHNICAL` (técnico) | Ver indicadores do sistema, erros (Sentry), saúde dos serviços, filas e tarefas agendadas | Ver dados de clientes para além do necessário a um incidente; alterar subscrições |

Permissões em formato `recurso.acção` (ex.: `payment.recheck`). Os papéis são combinações fixas, testadas por matriz.

## 3. Áreas funcionais

### 3.1 Clientes e empresas
- **Lista** com filtros por estado (trial, activa, em atraso, expirada, suspensa, cancelada), plano, data de fim e actividade. Pesquisa por NIF, nome, email e telefone.
- **Ficha da empresa:**
  - dados de identificação, contas associadas e papéis;
  - estado de activação e de subscrição;
  - histórico de actividade: logins, documentos emitidos por mês (contagem, sem conteúdo), pagamentos e acções da equipa;
  - notas internas e etiquetas;
  - ligação à conversa no Chatwoot.
- **Sinais de duplicação:** NIF, nome, telefone ou IP parecidos com outra conta. Servem para revisão humana; não há bloqueio automático.
- **Acções** (todas com motivo e auditoria): suspender, reactivar e forçar o fim de sessões. **Sem prolongamento do trial** (D-33, 04/11/2026: «terminou o trial tem que pagar»).

### 3.2 Subscrições e pagamentos
- Planos e versões de plano (doc. 04). Uma alteração de preço cria uma **nova versão** e não toca em contratos pagos. **Publicar** um rascunho decidido pelo responsável: só o `PLATFORM_ADMIN` (`plan.publish`, desde 05/11/2026), com motivo e auditoria (`plan_version.published`), uma única vez; depois a base recusa qualquer alteração à versão e aos preços.
- Contratos por empresa, com preço, limites e condições congelados.
- Pagamentos e referências: pendentes, em verificação, confirmados, expirados, rejeitados e discrepâncias.
- **Confirmação de pagamento (D-06, decidida a 01/11/2026):**
  - **Só automática**, pela EasyPay: webhook recebido e cobrança reconsultada na API antes de activar (doc. 05 §9).
  - **Não há confirmação manual.** O backoffice não tem nenhum botão, papel ou rota para marcar um pagamento como pago.
  - **Discrepâncias** (valor diferente, pagamento sem contrato, referência expirada paga, webhook que a API não confirma) ficam numa lista para o `FINANCE` analisar. As acções possíveis são anotar, contactar o cliente e encaminhar para a EasyPay. Nenhuma delas activa uma subscrição.
  - **Reconsulta:** o `FINANCE` pode pedir uma nova consulta da cobrança à EasyPay. Se a API devolver `Success`, a activação segue o mesmo caminho automático e idempotente. Fica auditado quem pediu.
- Suspensões e reactivações, com histórico.
- Conciliação: comparação diária entre os nossos pagamentos e a lista de cobranças da EasyPay (doc. 05 §9), com exportação CSV. Inclui a comissão (`applicationFeeAmount`) de cada cobrança.

### 3.3 Utilizadores e permissões da equipa
- Convidar membros da equipa; atribuir e retirar papéis (só `PLATFORM_ADMIN`); desactivar contas.
- 2FA obrigatório antes do primeiro acesso.
- Revisão trimestral de acessos: o backoffice mostra quem tem que papel e o último acesso.

### 3.4 Gestão comercial
- Configuração de planos, versões, durações e limites.
- **Campanhas e códigos promocionais:** percentagem ou valor, validade, número máximo de utilizações, planos e durações elegíveis, só em novas aquisições (ou também em renovações, à escolha).
- **Descontos autorizados:**
  - acima do limite do papel `FINANCE`, exigem aprovação de um `PLATFORM_ADMIN`;
  - o desconto fica congelado no contrato.
- **Período de teste:** a duração vem do catálogo (30 dias) e **não se prolonga** (D-33). A base já recusa mover o fim do trial para mais tarde.
- **Regras de renovação:**
  - quantos dias antes do fim se gera a referência de renovação;
  - quantos dias de tolerância.
- **Página de lembrete das definições comerciais (pedido do responsável a 03/11/2026):** uma página só de leitura onde a equipa vê de uma vez todas as regras comerciais em vigor, para não se esquecerem: percentagens permitidas dos códigos promocionais (10, 15, 25 e 30%, D-21), códigos activos e o que falta de cada um, prazos de pagamento (D-24), tolerância e avisos de renovação, versão em vigor dos Termos (D-23), newsletter e campanhas (Fase 7) e outras definições que entrem depois. Mostra os valores tal como o servidor os aplica, nunca uma cópia escrita à mão.

### 3.5 Suporte
- **Estado da integração com o Chatwoot:** ligado ou desligado, último evento recebido, erros.
- Indicadores de atendimento lidos da API de relatórios do Chatwoot: conversas abertas, tempo de primeira resposta, tempo de resolução.
- **A gestão de equipas de atendimento faz-se no próprio Chatwoot.** O backoffice mostra o resumo e liga para lá, sem duplicar a funcionalidade.
- Histórico de ocorrências: incidentes registados pela equipa técnica, com impacto e resolução.

### 3.6 Monitorização
- **Indicadores do sistema:** disponibilidade, filas de email, tarefas agendadas (última execução e resultado), espaço em disco e último backup verificado.
- **Erros relevantes:** resumo dos problemas abertos no Sentry, via API.
- **Estado dos serviços externos:** último pedido bem sucedido e último erro de Resend, Turnstile, Brevo, Listmonk e Chatwoot.
- **Actividade:** registos, logins, empresas activas e documentos emitidos por dia (agregados).
- **Estatísticas de negócio** calculadas na nossa base de dados: trials activos, conversão, receita mensal recorrente e cancelamentos.

## 4. Auditoria

- Tabela `platform_audit_log`, só de acrescentar (sem `UPDATE` nem `DELETE`, garantido por permissões da base de dados).
- Cada registo guarda: quem, papel, acção, alvo, motivo obrigatório nas acções sensíveis, antes e depois (sem segredos), IP e data.
- **Acções sensíveis:**
  - suspender e reactivar (sem prolongar o trial, D-33);
  - aprovar ou rejeitar um pagamento;
  - criar uma versão de plano ou um desconto;
  - mudar papéis da equipa;
  - acesso assistido;
  - exportações.

## 5. Dados fiscais e acesso assistido

- **O backoffice não permite editar documentos fiscais emitidos.** Não há ecrã nem rota para isso. As correcções são do cliente, por nota de crédito.
- Por omissão, a equipa vê **metadados** (quantos documentos, de que tipo, em que estado), **não o conteúdo**.
- **Acesso assistido (D-07):**
  - o cliente autoriza na sua área, por tempo limitado (ex.: 1 h);
  - o membro do suporte vê só em leitura;
  - tudo fica auditado e visível ao cliente;
  - a personificação («entrar como») está **desligada**.

## 6. Estado da implementação (05/11/2026, desenvolvimento)

| Área | Estado | Onde |
|---|---|---|
| Contas da equipa (segundo Better Auth, `/api/platform-auth`, cookie `vn-staff`, tabelas `platform_*`), 2FA obrigatório antes de qualquer página, 8 h de sessão e 30 min sem actividade, sem registo público, sem «confiar neste dispositivo», conta desactivada não entra | ✅ | `src/modules/platform-admin/auth.ts`, `guards.ts`, `src/app/backoffice/(guest)/` |
| Primeiro administrador | ✅ `npm run platform:bootstrap -- --email … --name …` (só se não houver nenhum administrador activo). Por pôr na imagem de produção (Fase 8) | `scripts/platform-bootstrap.ts` |
| Equipa (§3.3): convidar com link de 24 h, mudar papel, desactivar, reactivar, repor o 2FA, reenviar o link; sempre um administrador activo (trinco da base) | ✅ | `/backoffice/equipa` |
| Empresas (§3.1): lista com estado efectivo e pesquisa por nome, NIF e email; ficha com identificação, pessoas, subscrição, contagem mensal de documentos (sem conteúdo), contratos, pagamentos, suspensões, pedidos de eliminação e notas internas; sinal de nome repetido | ✅ Sem etiquetas, sem ligação ao Chatwoot e sem sinais por telefone ou IP | `/backoffice/empresas` |
| Suspender e reactivar com motivo; terminar sessões; sem prolongamento do trial | ✅ Suspensão bloqueia como a conta pausada; o motivo fica interno; um pagamento durante a suspensão não a levanta | `companies-store.ts`, tabela `company_suspensions` |
| Pagamentos (§3.2): lista por estado, reconsulta auditada; nenhum botão de confirmação | ✅ | `/backoffice/pagamentos` |
| Conciliação diária (§3.2): uma volta por dia a partir das 6h de Luanda; cada cobrança dos últimos 30 dias comparada com `GET /charges/{id}`; resultado por cobrança (bate certo, diferença com o tipo, sem resposta), comissão; só compara, nunca muda pagamentos (D-06); voltas e linhas só de acrescentar; exportação CSV (`payment.export`, FINANCE e administrador) auditada, com protecção contra fórmulas | ✅ Em desenvolvimento não corre: a API da EasyPay não está configurada. Cobranças criadas fora da app não aparecem (E-11) | `/backoffice/pagamentos/conciliacao`, `src/modules/payments/reconciliation-store.ts` |
| Gestão comercial (§3.4): página de lembrete com os valores lidos das constantes do servidor; códigos promocionais (criar e desactivar, só `PLATFORM_ADMIN`); catálogo sem edição de preços; publicação de um rascunho pelo `PLATFORM_ADMIN` (05/11/2026) | ✅ Os planos e preços não se editam no backoffice (versões decididas pelo responsável); publicar é uma acção auditada, testada em `tests/integration/plan-publish.int.ts` (D-04) | `/backoffice/comercial` |
| Pedidos de eliminação (D-28): lista, ficha e notas internas | ✅ Nada se apaga: o tratamento espera pelo J-04 | `/backoffice/eliminacoes` |
| Monitorização (§3.6): estado real de cada serviço lido da configuração, fila de email, pagamentos, actividade agregada, falhas de entrada da equipa; desde 30/12/2026 (por publicar), a avaria aberta da EasyPay em vez de «Ligado» | ✅ Parcial: sem registo de cada volta das tarefas de fundo, sem Sentry, sem disco nem cópias (Fase 8) | `/backoffice/monitorizacao` |
| Auditoria (§4): lista só de leitura de `platform_audit_log`, por grupos (o grupo «AGT», de 14/12/2026, junta as acções da chave AGT); as acções com nome aparecem por extenso, com o código técnico por baixo | ✅ Só `PLATFORM_ADMIN`. Nomes em `platform-admin/domain/labels.ts`, testados em `tests/platform-admin/audit-labels.test.ts` | `/backoffice/auditoria` |
| Suporte (§3.5): conversas abertas, sem resposta e sem ninguém atribuído; conversas, resolvidas, tempo até à primeira resposta e até resolver nos últimos 7 dias e nos 7 anteriores, lidos da API de relatórios do Chatwoot (`support.read`: administrador, operações, suporte); 5 minutos em memória; sem configuração diz o que falta | ✅ Por ligar: `CHATWOOT_ACCOUNT_ID` e `CHATWOOT_REPORTS_TOKEN` (utilizador administrador do Chatwoot só para relatórios). Testado com respostas falsas; nunca contra o Chatwoot real | `/backoffice/suporte`, `src/modules/support/reports.ts` |
| Acesso assistido (§5, D-07): a empresa autoriza em Configurações, Utilizadores (proprietário ou administrador), 1 hora, termina quando quiser; a equipa (`company.assisted_read`: administrador e suporte) vê a lista e cada documento só em leitura, com os totais congelados na emissão; cada abertura fica na auditoria do backoffice e a empresa vê quem abriu o quê; uma autorização de cada vez; a base recusa apagar, prolongar ou reabrir | ✅ Só documentos (sem clientes, artigos nem PDF). Sem «entrar como cliente» | `src/modules/support/assisted-access-store.ts`, `/backoffice/empresas/[id]/documentos` |
| Chave AGT das empresas do ensaio (F6, 10/12/2026): carregar, substituir e retirar a chave privada de testes que a AGT deu a uma empresa, com motivo; a chave fica cifrada (envelope com a chave-mestra `AGT_KEY_ENCRYPTION_KEY`) e só se vê a impressão digital curta; a substituída é apagada do servidor | ✅ Só `PLATFORM_ADMIN` (`agt.keys.manage`); só empresas de `AGT_TRIAL_TENANT_IDS` em homologação; auditoria da plataforma com o motivo e da empresa sem ele. Testado em `tests/integration/agt-taxpayer-keys.int.ts` | Ficha da empresa, secção «Chave AGT» |
| Revisão AGT (F8, 14/12/2026): o que a tarefa da AGT deixou por resolver, de todas as empresas: diferenças da lista diária (`listarFacturas`), documentos à espera que a consulta não confirmou (E93, resposta por rever, consulta recusada) com os erros oficiais, envios sem resultado e dias da lista por completar | ✅ Só `PLATFORM_ADMIN` (`agt.review.read`); nada muda estados nem apaga registos; um caso sai quando o próprio registo o resolve, as diferenças da lista ficam (prova). Desde 15/12/2026: envios parados por configuração e o botão «Voltar a enviar» nos pedidos abandonados antes de chegar à AGT, com motivo e prova de E93 recente (`agt.submission.release`, só o administrador). Testado em `tests/agt/review.test.ts`, `tests/agt/submission-release.test.ts` e `tests/integration/agt-submissions.int.ts` | `/backoffice/agt` |
| Aprovação a dois | ⏳ Por fazer | |
| Host `admin.vninvoice.co.ao` em produção | ⏳ DNS feito; falta o Caddy, `PLATFORM_AUTH_URL`, `PLATFORM_AUTH_SECRET` e o domínio na chave de produção do Turnstile (Fase 8) | `docs/infra/` |
