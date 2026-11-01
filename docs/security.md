# VN INVOICE — Segurança

> Fase P0 · proposta · Versão 0.1

## 1. Modelo de ameaças (o que nos preocupa mesmo)

| # | Ameaça | Impacto | Mitigação |
|---|---|---|---|
| T1 | Empresa A vê ou altera dados da empresa B | Fatal para o produto | Contexto de tenant no servidor + extensão Prisma + constraints + suite de isolamento |
| T2 | Dois documentos com o mesmo número na mesma série | Fatal, fiscal | Transacção com lock na série + `UNIQUE (tenant_id, series_id, number)` |
| T3 | Pagamento confirmado activa duas vezes o mesmo período | Perda financeira / confusão | `UNIQUE (payment_id)` em `subscription_periods` + estados guardados |
| T4 | Callback de pagamento forjado activa subscrição não paga | Perda financeira | Validação de assinatura/origem conforme documentação oficial + conciliação + nunca confiar em input do cliente |
| T5 | Escalada de privilégios dentro do tenant | Alto | Verificação de permissão no caso de uso, não na UI |
| T6 | Utilizador altera factura já emitida | Fatal, fiscal | Imutabilidade após emissão + `document_events` append-only |
| T7 | Fuga de segredos | Alto | Variáveis de ambiente, `service_role` só no servidor, revisão de bundle do cliente |
| T8 | Enumeração de contas / força bruta | Médio | Rate limiting, mensagens genéricas, bloqueio progressivo |
| T9 | Perda de dados | Fatal | Backups + PITR + restauro testado antes do lançamento |

## 2. Controlos técnicos

- **Input**: validação Zod em toda a fronteira (formulário, Server Action, Route Handler, webhook). O tipo TypeScript não valida nada em runtime.
- **SQL injection**: consultas parametrizadas via Prisma; `$queryRaw` apenas com template tags, revisto em code review.
- **XSS**: React escapa por defeito; `dangerouslySetInnerHTML` proibido salvo HTML sanitizado (DOMPurify) em campos de notas.
- **CSRF**: cookies `SameSite=Lax`, verificação de origem em mutações.
- **Cabeçalhos**: CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` — com nota: a CSP terá de acomodar `frame-src` do domínio oficial da EMIS quando o iframe for integrado (ver `emis-integration.md`).
- **Ficheiros**: PDFs em storage privado, servidos por URL assinada de curta duração e sempre verificando o tenant do pedido.
- **Segredos**: `.env` fora do Git; `.env.example` documentado; rotação de chaves prevista em P6.
- **Dependências**: `npm audit` e Dependabot no CI; falha o build em vulnerabilidade crítica.
- **Erros**: mensagem genérica para o utilizador, detalhe completo para Sentry e logs estruturados. Nunca stack trace na resposta.

## 3. Auditoria

Eventos registados obrigatoriamente em `audit_logs`:

login · falha de login · logout · alteração de password · convite, alteração de papel e desactivação de utilizador · criação e alteração de empresa · criação de documento · emissão de documento · anulação · nota de crédito · registo e remoção de recebimento · criação de pedido de pagamento · confirmação de pagamento · alteração de plano ou subscrição · alteração de séries, impostos e definições · acções de Super Admin sobre tenants.

Cada registo guarda actor, entidade, `before`/`after`, IP (em hash) e user agent. Sem update nem delete na tabela.

## 4. Dados pessoais

- Recolhe-se o mínimo: identificação, contacto e dados fiscais necessários à facturação.
- IPs guardados em hash, não em claro.
- Exportação e eliminação de dados do tenant a pedido do proprietário — com a ressalva de que documentos fiscais emitidos têm de ser conservados pelo prazo legal aplicável (prazo a confirmar com a legislação em vigor, não assumido aqui).

## 5. O que não é dito

Este documento descreve práticas de segurança da aplicação. **Não constitui declaração de conformidade fiscal nem de certificação por qualquer entidade.** Qualquer afirmação desse tipo só será feita após certificação oficial.
