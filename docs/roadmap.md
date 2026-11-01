# VN INVOICE — Roadmap

> **Actualização 01/11/2026:** Substituído por [`consolidacao/07-plano-implementacao.md`](consolidacao/07-plano-implementacao.md) (Fases 0–9).

> Fase P0 · proposta · Versão 0.1
> Estimativas em semanas de trabalho focado. Uma fase só fecha com os seus testes verdes.

## P1 — Fundação · ~2 semanas

Estrutura do projecto, TypeScript strict, ESLint/Prettier · `schema.prisma` completo e primeira migration · Supabase Auth (registo, verificação, login, recuperação) · criação de empresa em transacção · `tenant_users` e RBAC com a matriz de `authorization.md` · extensão Prisma de isolamento · `RequestContext` e guardas · layout base, navegação, tema VN · `audit_logs` · seeds · CI.

**Critérios de aceitação:** suite de isolamento verde · matriz de autorização verde · registo→empresa→dashboard a funcionar ponta a ponta · migrations reproduzíveis do zero.

## P2 — Subscrições e trial · ~1,5 semanas

`plans`, `plan_limits`, `plan_features` · CRUD de planos pelo Super Admin · trial de 30 dias na criação da empresa · máquina de estados · aplicação de estado e limites nas guardas · páginas de planos e de subscrição · avisos de expiração · cron de expiração e notificações · emails transaccionais.

**Critérios:** trial não reinicia com logout · expiração no dia certo · bloqueio pós-expiração sem perda de dados · limites aplicados na fronteira exacta · crons idempotentes.

## P3 — Pagamentos · ~2 semanas

`PaymentService` e interface `PaymentProvider` · `InternalReferenceProvider` · geração de referências com prazo · máquina de estados de pagamento · `payment_events` e endpoint de callback genérico · idempotência nos quatro pontos de risco · confirmação manual pelo Super Admin pelo mesmo caminho de código · painel de reconciliação e exportação CSV · esqueletos `MulticaixaProvider` e `EmisProvider` · `.env.example` com as chaves EMIS vazias.

**Critérios:** pagamento duplicado não estende a subscrição · callback repetido não activa duas vezes · valor divergente gera discrepância · fluxo completo escolha→referência→confirmação→activação testado.

## P4 — Facturação · ~3,5 semanas

Clientes · produtos e serviços · taxas configuráveis · séries · rascunho e emissão com lock de série · tipos de documento (factura, factura-recibo, proforma, notas de crédito e débito, recibo) · cálculos e arredondamento · snapshots · anulação com motivo · PDF e envio por email · recebimentos e estado de pagamento · pesquisa e filtros · dashboard empresarial · relatórios e exportação.

**Critérios:** 10 emissões concorrentes → 10 números distintos · documento emitido imutável em todas as vias · bateria de arredondamento verde · estados de pagamento correctos com pagamentos parciais.

## P5 — Área administrativa · ~1,5 semanas

Lista e ficha de empresas com utilizadores, plano, trial, subscrição e pagamentos · suspensão e reactivação com motivo · gestão de planos, limites e funcionalidades · vista de subscrições e expirações · vista de pagamentos, referências e discrepâncias · configurações globais · consulta de `audit_logs` · métricas da plataforma.

**Critérios:** nenhuma acção administrativa sem registo de auditoria · guardas de plataforma separadas das de tenant e testadas.

## P6 — Qualidade e produção · ~2 semanas

Cobertura completa dos testes obrigatórios · revisão de segurança e cabeçalhos · rate limiting · MFA activado · optimização de consultas e índices · backups e restauro validados · Sentry e alertas · documentação final · domínio, TLS, emails autenticados · checklist de produção · lançamento.

---

## Total estimado: ~12,5 semanas

Caminho crítico: P1 → P2 → P4. P3 pode correr em paralelo com o início de P4 se houver duas frentes. A integração EMIS **não** está neste caminho — entra como trabalho adicional de cerca de 1 a 2 semanas a partir do momento em que existir documentação, credenciais e ambiente de testes.

## Ordem de valor, se for preciso cortar

Se o objectivo for ter clientes reais o mais cedo possível: P1 → P4 (facturação) → P2 (trial) → P3 (pagamentos) → P5 → P6. Facturar antes de cobrar dá produto utilizável para validar com utilizadores; o risco é ter de reorganizar quotas depois. **Recomendação: manter a ordem original** — meter multi-tenancy e subscrição depois da facturação custa mais do que parece.
