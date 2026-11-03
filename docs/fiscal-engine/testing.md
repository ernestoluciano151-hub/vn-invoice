# Fiscal Engine — Plano de testes

Testes em `tests/fiscal-engine/` com `node:test`. Duas categorias sempre separadas:

- **T (técnico)**: verificável localmente (aritmética, estados, isolamento, determinismo).
- **F (fiscal)**: o resultado esperado depende de regra legal confirmada; marcado com o id da regra do registo. Sem regra confirmada → o teste usa regra **fictícia** identificada como tal e só prova o mecanismo.

| # | Cenário (brief §17) | Tipo | Estado |
|---|---|---|---|
| 1 | Operação sujeita a IVA | F | mecanismo com taxa fictícia; taxa real após confirmação |
| 2 | Isenta com fundamento válido | F | idem |
| 3 | Isenção sem motivo | T | ✅ erro `FE-EXEMPT-REASON-MISSING` |
| 4 | Motivo incompatível com tratamento | T | erro |
| 5 | Regime da empresa não configurado | T | erro impeditivo `FE-REGIME-MISSING` |
| 6 | Alteração de taxa com vigência futura | T | ✅ data antes → v1; depois → v2 |
| 7 | Vários tratamentos no documento | T | ✅ `byCategory` correcto |
| 8 | Retenção na fonte | F | após confirmação |
| 9 | IVA incluído / excluído | F | após confirmação do arredondamento |
| 10 | Descontos e bases | T | linha + global (rateio, resíduo) |
| 11 | Pagamentos parciais | T | saldo; snapshot inalterado |
| 12 | Recibos associados | T | sem recálculo de imposto |
| 13 | Documentos rectificativos | F/T | após regras de NC |
| 14 | Preservação histórica | T | snapshot antigo inalterado após nova versão |
| 15 | Relatórios reconciliados | T | Σ snapshots = relatório |
| 16 | Isolamento multi-tenant | T | Fase 4 |
| 17 | Alterar regras sem autorização | T | Fase 4 |
| 18 | Regras expiradas/suspensas | T | ✅ não aplicadas (todos os estados não activos) |
| 19 | Precisão e arredondamentos | T | ✅ via equivalência + testes existentes |
| 20 | Compatibilidade com schemas oficiais | T | payload AGT (existente) e XSD SAF-T (quando obtido) |
| — | Equivalência com o cálculo actual | T | ✅ `tests/fiscal-engine/equivalence.test.ts` — casos-armadilha + 2 000 documentos aleatórios (semente fixa): valores idênticos entre o motor, a fachada `calculate.ts` (M2) e a cópia congelada do cálculo anterior |
| — | Totais na emissão (M2) | T | ✅ `tests/fiscal-engine/issuance.test.ts` — o servidor chega aos totais do editor; regra inactiva ou desconhecida não emite; totais adulterados ou em falta são recusados; recibos. Integração: `business-data.int.ts` (recusa sem gastar número) |
| — | Determinismo | T | ✅ `tests/fiscal-engine/engine.test.ts` |

Nenhum teste simula respostas oficiais da AGT como reais.
