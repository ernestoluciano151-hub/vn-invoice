# Fiscal Engine — Plano de migração gradual

Cada passo só avança se o anterior não tiver falhas críticas e a suite completa passar.

| Passo | Conteúdo | Muda comportamento? | Critério de saída |
|---|---|---|---|
| ✅ M1 (29/10/2026) | Criar `src/modules/fiscal-engine/domain` (tipos, catálogo em memória, rounding, calculate, validate, explain) com **apenas** a regra "não sujeito/sem imposto" activa | Não | Testes de equivalência: resultados idênticos aos de `invoicing/domain/calculate.ts` em todos os casos existentes |
| ✅ M2 (03/11/2026, autorizado pelo responsável) | `invoicing/domain/calculate.ts` passa a fachada do motor (`calculateFiscalDocument` com o catálogo das taxas do editor); UI inalterada. Na emissão, o servidor recalcula os totais com o motor e o catálogo real (`fiscal-engine/issuance.ts`) e só congela se baterem com os que a pessoa viu; senão recusa sem gastar número | Não (equivalência provada em 2 000 documentos contra uma cópia congelada do cálculo anterior, `tests/fiscal-engine/reference/legacy-calculate.ts`) | Suite completa verde; e2e de emissão verde |
| M3 | Fonte única de tipos documentais (D-1) consumida por invoicing e AGT | Não | Teste que compara listas falha se divergirem |
| M4 | Validação fiscal sai de `validate.ts` para o motor (D-5) | Não (mesmas mensagens) | Testes de validação inalterados |
| M5 | Desconto global ([ARQ]) | Sim, funcionalidade nova | Testes de rateio e resíduo; `settlementAmount` coerente |
| M6 | Persistência (Fase 3): `FiscalRule`, perfis, `ItemFiscalDefault`, snapshots, auditoria — migration apresentada antes de aplicar | — | Revisão da migration; testes de integridade |
| M7 | Activação de regras confirmadas (taxas, isenções, retenções) pelo processo de revisão | Sim | Cada regra com fonte oficial e testes próprios |
| M8 | Emissão backend + snapshot; recibos/pagamentos lêem snapshot | Sim | Testes de reconciliação |
| M9 | Relatórios e SAF-T sobre snapshots | — | Reconciliação documentos ↔ relatórios; validação XSD oficial |

**Nenhum documento real existe no VN INVOICE**, logo não há dados históricos a converter. Os dados importados do FactPlus (`data/import/`, fora do Git) são documentos de outro software: entram, quando entrarem, como histórico **só de leitura**, nunca reemitidos.
