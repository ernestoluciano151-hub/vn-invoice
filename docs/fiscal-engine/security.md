# Fiscal Engine — Segurança e auditoria

- **Regras globais** (`FiscalRule`): geridas só pela equipa de conformidade da plataforma (papel `PLATFORM_COMPLIANCE`), nunca por utilizadores de tenants. Activação exige dois papéis distintos (proposta ≠ activação).
- **Perfil fiscal da empresa**: `OWNER`/`ADMIN` do tenant propõem; benefícios ficam `verified=false` até verificação do comprovativo; sem verificação → só aviso, nunca aplicação automática.
- **Configuração fiscal de artigos**: papel com `items.write` no próprio tenant; o motor valida contra o catálogo.
- **Isolamento**: todas as consultas por `tenantId` resolvido no servidor (nunca vindo do cliente); testes de isolamento obrigatórios (ver `testing.md`).
- **Auditoria** (`FiscalAuditEvent`, append-only): actor, tenant, data/hora, entidade, antes/depois, justificação, referência legal, resultado da revisão, estado anterior/posterior.
- **Frontend nunca é autoridade**: o backend recalcula na emissão; divergência gera aviso e prevalece o servidor.
- **Sem segredos** no motor (não precisa de nenhum).
