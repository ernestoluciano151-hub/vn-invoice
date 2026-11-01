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

**Em todas as fases:** lint, typecheck e testes **executados**, com os resultados reais no relatório. Testes a passar não significam conformidade nem homologação.
