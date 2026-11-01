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

## Fase 3 · Facturação no servidor
- Documentos, clientes, artigos e configurações passam para o Postgres, com as mesmas regras de domínio.
- Numeração com bloqueio de série e `UNIQUE (tenant_id, series_id, number)`; documentos emitidos imutáveis (sem `UPDATE` nem `DELETE` nos campos fiscais).
- PDF e envio por email (Resend).
- A emissão fiscal continua bloqueada até à Fase 9.
- **Saída:** 10 emissões concorrentes dão 10 números distintos; o teste de imutabilidade e o teste de equivalência do Fiscal Engine passam.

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
- Centro de consentimento e preferências; Brevo (eventos e webhooks de saída); Listmonk mais tarde (D-10).
- **Saída:** a saída numa ferramenta propaga-se às outras; um contacto sem consentimento nunca chega ao Brevo ou ao Listmonk (teste).

## Fase 8 · Observabilidade e produção
- Sentry com limpeza de dados (teste do `beforeSend`) e Umami.
- Monitorização externa e página de estado.
- Dockerfile, `compose.production.yaml`, Caddy, backups cifrados fora do servidor com restauro testado.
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
