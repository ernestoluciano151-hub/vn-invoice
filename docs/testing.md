# VN INVOICE — Estratégia de testes

> Fase P0 · proposta · Versão 0.1

## 1. Pirâmide

| Nível | Ferramenta | O quê |
|---|---|---|
| Unitário | Vitest | Cálculos, máquinas de estados, regras de domínio puras. Rápido, sem I/O. |
| Integração | Vitest + Postgres de teste (Testcontainers ou base dedicada) | Repositórios, transacções, constraints, isolamento por tenant, numeração concorrente. |
| End-to-end | Playwright | Percursos críticos no browser real. |
| Contrato | Vitest + provider de teste | Comportamento do `PaymentProvider` e dos callbacks. |

## 2. Testes que bloqueiam merge

Um módulo não é dado por concluído sem estes verdes:

**Isolamento entre tenants** — para cada entidade: ler, criar, actualizar e apagar recursos do tenant A com sessão do tenant B devolve 404/403 e nunca dados.

**Autorização** — para cada célula da matriz de `authorization.md`: um teste que confirma o permitido e um que confirma o negado.

**Trial e subscrição** — data de início correcta; não reinicia com logout; expira no dia certo; bloqueio pós-expiração; leitura e exportação continuam a funcionar; activação por pagamento; renovação antecipada acumula dias; cancelamento respeita o período pago.

**Pagamentos** — dupla submissão devolve o mesmo pagamento; callback repetido não activa duas vezes; callback inválido rejeitado; valor divergente gera discrepância e não activa; referência expirada.

**Numeração** — 10 emissões concorrentes na mesma série produzem 10 números distintos e sem buracos; rascunho não consome número; documento anulado mantém o número ocupado.

**Cálculos** — bateria de casos de arredondamento, incluindo os que não fecham por soma directa; isenções; descontos; quantidades fraccionárias.

**Imutabilidade** — tentativa de alterar documento emitido é rejeitada em todas as vias (Server Action, REST, repositório).

## 3. Percursos e2e

1. Registo → verificação → criação de empresa → dashboard com trial de 30 dias.
2. Criar cliente → criar produto → criar factura → emitir → descarregar PDF.
3. Registar recebimento parcial → estado `partially_paid` → completar → `paid`.
4. Anular documento com motivo → emitir nota de crédito.
5. Escolher plano → gerar referência → Super Admin confirma → subscrição activa.
6. Trial expirado → tentativa de emitir bloqueada → consulta e exportação continuam a funcionar.
7. Convidar utilizador `OPERATOR` → verificar que não vê definições nem subscrição.

## 4. Dados e ambiente

- Factories tipadas por entidade; sem fixtures JSON gigantes.
- Base de dados de teste recriada por suite; transacção revertida por teste onde for possível.
- Nenhum teste depende de rede externa: providers substituídos por duplos.
- Dados de teste claramente fictícios e identificáveis — nunca NIFs ou clientes reais.

## 5. CI

GitHub Actions em cada push e PR: `lint` → `typecheck` → `unit` → `integration` → `build` → `e2e` (só em PR para `main`). Merge bloqueado se algum falhar. Cobertura reportada, com mínimo exigido apenas nos módulos `domain` e `application` — cobrir UI por percentagem não mede nada.
