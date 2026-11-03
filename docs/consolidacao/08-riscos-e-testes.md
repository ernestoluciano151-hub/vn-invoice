# 08 · Matriz de riscos e testes

> 01/11/2026 · Probabilidade (P) e impacto (I): A (alta), M (média) e B (baixa). Cada risco tem pelo menos um teste ou controlo que o vigia.

## 1. Riscos

| # | Risco | P | I | Mitigação | Teste ou controlo |
|---|---|:-:|:-:|---|---|
| R-01 | **Perda de dados**: hoje tudo vive no localStorage do browser | A | A | Fase 1 primeiro; importador; não apagar dados locais | Teste do importador; e2e de importação |
| R-02 | Uma empresa vê dados de outra | M | A | Três barreiras (doc. 01 §5) | Suite de acesso cruzado em todas as entidades |
| R-03 | Números de documento duplicados ou com buracos indevidos | M | A | Transacção com bloqueio de série e `UNIQUE` | 10 emissões concorrentes → 10 números distintos |
| R-04 | Documento emitido alterado ou apagado (pela app ou pelo backoffice) | B | A | Sem rotas nem permissões na base de dados para isso | Teste de imutabilidade; teste de que não há rota de edição no backoffice |
| R-05 | Regra fiscal activada sem validação | M | A | Estados do catálogo; `activationNote`; revisão | Teste: regra legal sem nota de activação nunca é aplicada |
| R-06 | Configuração errada da autenticação (sessão só validada no `proxy.ts`) | M | A | Validação em cada página e acção | Teste: pedido directo a uma acção sem sessão → 401 |
| R-07 | Abuso do trial (contas duplicadas) | A | M | NIF único, email verificado, Turnstile, limites, sinais no backoffice | Testes de NIF repetido, domínio descartável e limites |
| R-08 | Indisponibilidade do Turnstile bloqueia o registo e o login | B | M | Alerta; mensagem honesta; sem desligar a validação automaticamente | Teste: `siteverify` indisponível → pedido recusado com mensagem |
| R-09 | Emails do sistema vão para spam ou não chegam | M | A | Subdomínio próprio, SPF, DKIM e DMARC; fila com novas tentativas | Verificação DNS; teste da fila; monitor de bounces |
| R-10 | Webhook de pagamento falso (a documentação da AppyPay não descreve assinatura) | M | A | Nunca activar só pelo webhook; reconsultar `GET /charges/{id}`; sem confirmação manual | Teste: webhook com `Success` que a API não confirma → nada activa; valor divergente → discrepância |
| R-11 | Activação duplicada de um período pago | M | M | `merchantTransactionId` único; `UNIQUE (payment_id)`; transição condicional | Teste de webhook repetido e de corrida entre webhook e reconsulta |
| R-11a | Webhook perdido: o cliente paga e a subscrição não activa | M | A | Reconsulta agendada das referências pendentes; conciliação diária | Teste: sem webhook, a reconsulta activa o pagamento uma vez |
| R-11c | Valor alterado no widget pelo próprio cliente (corre no browser) | M | A | Valor e identificador do servidor; reconsulta compara valor | Teste: webhook `Success` com valor inferior → discrepância, sem activação |
| R-11b | Credenciais da EasyPay expostas ou uso da produção em testes | B | A | Segredos só no servidor; URL de produção só no ambiente de produção | Verificação do bundle; teste de configuração que recusa a URL de produção fora de produção |
| R-12 | Alteração de preço afecta contratos pagos | B | A | Versões imutáveis; retrato no contrato | Teste: nova versão não altera contratos existentes |
| R-13 | A quota bloqueia uma nota de crédito ou um recibo | M | A | Lista do que conta (D-03) | Teste: com a quota esgotada, NC e recibo passam |
| R-14 | Incoerências comerciais na matriz de preços | M | M | D-01 e D-02 decididas; D-01a antes de publicar | Validação do catálogo: limites iguais entre durações; START só mensal; ESSENCIAL, PRO e MAX sem mensal |
| R-15 | Dados pessoais ou fiscais enviados ao Sentry, Chatwoot, Brevo ou Umami | M | A | Lista do que cada serviço recebe; `beforeSend`; atributos fixos | Teste do `beforeSend`; teste dos atributos enviados ao Chatwoot e ao Brevo |
| R-16 | Marketing sem consentimento ou saída não respeitada | M | A | Origem única de consentimento; webhooks; supressão | Teste de propagação da saída; teste de que sem consentimento não há sincronização |
| R-17 | Transferências internacionais de dados sem base legal | M | A | J-05 e J-07 antes do lançamento; regiões UE onde houver | Checklist legal de lançamento |
| R-18 | Servidor único: falha total | M | A | Backups fora do servidor; restauro testado; página de estado externa | Restauro trimestral documentado |
| R-19 | Chatwoot ou Listmonk competem por recursos com a facturação | M | M | Servidor auxiliar (D-05) | Monitorização de memória e CPU; limites por contentor |
| R-20 | Abuso de acesso da equipa (personificação, consulta de conteúdo) | B | A | Personificação desligada; acesso assistido com consentimento; 2FA; auditoria | Matriz de papéis da plataforma; teste: suporte sem consentimento → 403 |
| R-21 | A especificação da AGT muda (v2) | A | A | Ler a v2 antes de mexer; versão por configuração | Testes de contrato com exemplos oficiais |
| R-22 | Tarefas agendadas correm duas vezes | M | M | Idempotência | Teste: execução dupla no mesmo dia sem efeito duplicado |
| R-23 | Dependência de fornecedores (custos, preços, encerramento) | M | M | Interfaces (`EmailSender`, `MarketingSync`, …); dados na nossa base | Trocar o fornecedor no teste de contrato da interface |
| R-24 | Segredos no frontend, nos logs ou na imagem Docker | B | A | Variáveis só no servidor; Docker secrets; revisão do bundle | Verificação automática do bundle por padrões de chaves |
| R-25 | Afirmar no produto algo não verdadeiro (certificação, pagamento, validação AGT) | B | A | Regra n.º 2 das instruções; revisão de textos | Revisão de textos por fase |
| R-26 | Um pedido para activar uma empresa alheia deixa a sessão sem empresa (comportamento do Better Auth, que recusa com 403) e a pessoa iria parar a «Criar empresa» | M | B | `restoreActiveTenant` repõe no servidor a primeira empresa de que a pessoa é membro | `tests/integration/cross-tenant-auth.int.ts` |
| R-27 | Um link antigo de nova senha continuar válido depois de a senha mudar | M | A | Ao mudar a senha, todos os links de recuperação da conta são apagados | Verificado à mão (02/11/2026); falta teste automático |

## 2. Testes obrigatórios por área

| Área | Testes que bloqueiam a conclusão |
|---|---|
| Isolamento | Acesso cruzado em leitura, escrita, actualização e eliminação, para cada entidade |
| Autorização | Matriz de papéis da empresa (`docs/authorization.md` §3) e da plataforma (doc. 03 §2) |
| Autenticação | Registo, verificação, login, 2FA, recuperação (sessões terminadas), convites (expiração), limites, Turnstile no servidor |
| Facturação | Testes actuais (161); numeração concorrente; imutabilidade; equivalência do Fiscal Engine |
| Subscrições | Trial (não reinicia, um por NIF), estados, fronteira das quotas, retrato do contrato, versões, durações, fuso Africa/Luanda |
| Pagamentos | Idempotência por `merchantTransactionId`; webhook reconsultado; discrepâncias; corrida entre webhook e reconsulta; ausência de rota de confirmação manual; só o ambiente de teste fora de produção |
| Backoffice | Auditoria em todas as acções sensíveis; nenhuma edição de documentos emitidos; acesso assistido |
| Comunicação | Consentimento, saída, propagação, registo de envios, separação entre transaccional e marketing |
| Privacidade | `beforeSend` do Sentry; atributos enviados ao Chatwoot e ao Brevo; URLs do Umami sem IDs |
| Infraestrutura | Restauro de backup; só o proxy publica portas; segredos fora da imagem |

### Estado a 03/11/2026

| Teste | Onde | Comando |
|---|---|---|
| Isolamento entre empresas (clientes, artigos, documentos, perfil) e NIF único | `tests/integration/business-data.int.ts` | `npm run test:integration` |
| 10 emissões concorrentes dão 10 números seguidos; número repetido recusado | idem | idem |
| Imutabilidade dos emitidos (trigger), anular só uma vez, sem `TRUNCATE` | idem | idem |
| Fila de emails: novas tentativas, recusa definitiva, link expirado, dois processadores sem envio duplicado | `tests/integration/email-outbox.int.ts` | idem |
| Consentimentos (só um «sim» explícito conta; eventos só de acrescentar; um «sim» a um texto que mudou deixa de contar até ser renovado) | `tests/communications/consent.test.ts` | `npm test` |
| Renovação do consentimento na página: aviso, caixa por marcar, novo evento com a versão actual | `e2e/consent.spec.ts` | `npm run test:e2e` |
| Registo, email por confirmar, confirmação, empresa, entrada, nova senha | `e2e/account.spec.ts` | `npm run test:e2e` |
| Nenhum segredo no código do browser | `scripts/check-client-secrets.mjs` | `npm run build && npm run check:client-secrets` |
| PDF original: arquivado na emissão, SHA-256 conferido pela base, sem substituição nem apagamento (UPDATE, DELETE, TRUNCATE), anular mantém o original, isolamento, anexo da fila conferido | `tests/integration/document-pdf.int.ts`, `tests/documents/pdf.test.ts` | `npm run test:integration`, `npm test` |
| Emitir pela página, descarregar o original duas vezes (mesmo SHA-256), enviar por email com anexo, autor real no histórico | `e2e/documents.spec.ts` | `npm run test:e2e` |
| Cópia de segurança e recuperação: SHA-256 da cópia, restauro numa base temporária, contagens, cada PDF conferido, triggers presentes; cópia adulterada recusada | `scripts/db-backup.mjs`, `scripts/db-restore-check.mjs` | `npm run db:backup && npm run db:restore-check` |
| Relatórios: Σ retratos = facturado e recebido do painel, IVA por taxa = IVA facturado, sem recálculo, NC negativa, anulados fora, período validado, CSV protegido contra fórmulas | `tests/documents/reports.test.ts` | `npm test` |
| Relatórios lidos da base: só a empresa activa, sem rascunhos | `tests/integration/reports.int.ts` | `npm run test:integration` |
| Relatórios na página: pró-forma à parte, CSV com auditoria, período inválido, operador sem acesso (página e CSV) | `e2e/reports.spec.ts` | `npm run test:e2e` |
| Suporte: HMAC-SHA256 (vector RFC 4231), atributos só da lista fechada, configuração (desligado por omissão, https em produção) | `tests/support/support.test.ts` | `npm test` |
| Totais na emissão (M2): o servidor chega aos totais do editor, regra inactiva ou desconhecida não emite, totais adulterados ou em falta recusados sem gastar número; fachada = cálculo anterior congelado em 2 000 documentos | `tests/fiscal-engine/issuance.test.ts`, `tests/fiscal-engine/equivalence.test.ts`, `tests/integration/business-data.int.ts` | `npm test`, `npm run test:integration` |
| PDF do recibo: modelo próprio com os totais congelados de cada documento pago; arquivado com SHA-256; outra empresa não vê | `tests/documents/pdf.test.ts`, `tests/integration/document-pdf.int.ts` | `npm test`, `npm run test:integration` |
| Push, envio real: corpo cifrado (aes128gcm) que só as chaves do browser decifram (biblioteca de referência), assinatura VAPID, prazo e prioridade por grupo, 404/410 = subscrição expirada | `tests/communications/push-sender.test.ts` | `npm test` |
| Push, regras e conteúdo: horas de Luanda, vaga diária no dia de Luanda, 3 por semana e ofertas 1 por semana, um lembrete por versão do rascunho, catálogo sem impostos, preços nem travessões e com emoji, conteúdo sem NIF, valores ou números de documentos, só caminhos `/app`, só serviços de push conhecidos em https | `tests/communications/push.test.ts` | `npm test` |
| Push na base: lembretes só das empresas da pessoa e de quem pode facturar, um por rascunho, fora das horas nada, limites do marketing, subscrição expirada apagada, sem entrega a vaga fica livre, três processos ao mesmo tempo dão um envio, prova das escolhas com a versão do texto, cada pessoa só apaga os seus dispositivos | `tests/integration/push.int.ts` | `npm run test:integration` |
| Push no browser: secção da conta, service worker registado sob a CSP, notificação mostrada, destino fora da app trocado pelo painel | `e2e/push.spec.ts` | `npm run test:e2e` |
| Utilizadores: limite na fronteira (proprietário e convites contam), reenviar não ocupa lugar, cancelar liberta, segunda barreira ao aceitar, operador não convida nem retira, administrador não mexe no proprietário, ninguém passa a proprietário, mudança de papel auditada, quem é retirado deixa de ver a equipa e volta à sua empresa | `tests/tenancy/seats.test.ts`, `tests/integration/team.int.ts` | `npm test`, `INTEGRATION_BASE_URL=http://localhost:3000 npm run test:integration` |
| Utilizadores e mensagens de email na página: convidar até encher, limite mostrado, reenviar e cancelar, convites na base, na fila e na auditoria; mensagem guardada e já escrita na janela de envio | `e2e/settings-team.spec.ts` | `npm run test:e2e` |
| Segredos por ficheiro (`<NOME>_FILE`): lidos e sem quebra de linha, os dois definidos ou ficheiro vazio recusados sem mostrar o valor | `tests/secret-files.test.ts` | `npm test` |
| CSP: nonce por pedido, sem `unsafe-inline`/`unsafe-eval` nos scripts em produção, terceiros só quando ligados | `tests/security-csp.test.ts` | `npm test` |
| CSP no browser: nonce nos scripts do Next.js, nonce diferente por pedido, nenhuma violação nas páginas principais (com o widget do Chatwoot), controlo com uma imagem bloqueada | `e2e/csp.spec.ts` | `npm run test:e2e` |
| Suporte com o Chatwoot local (caixa com validação de identidade obrigatória): widget identificado e verificado por HMAC, contacto só com nome e os três atributos (sem email), mensagem escrita no widget chega à caixa, identidade forjada recusada (401, sem contacto criado), a chave HMAC não aparece na página, ao terminar a sessão a conversa identificada sai do browser | `e2e/support.spec.ts` (precisa de `CHATWOOT_ENABLED=true`; fica de fora se o Chatwoot local não responder; apaga no fim os contactos que criou) | `npm run support:up && npm run test:e2e` |

**Isolamento dos e2e (03/11/2026):** servidor próprio na porta 3200 e base descartável `*_e2e`, recriada antes de cada execução (`scripts/prepare-e2e-db.mjs`, recusa tudo o que não seja local); a base de desenvolvimento não recebe dados de teste.

**Em todas as fases:** lint, typecheck e testes **executados**, com os resultados reais no relatório. Testes a passar não significam conformidade nem homologação.
