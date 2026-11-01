# Fiscal Engine — Ciclo de vida fiscal dos documentos

| Momento | Quem calcula | O que se guarda |
|---|---|---|
| Rascunho (UI) | Motor (pré-visualização) | nada fiscal vinculativo |
| Emissão (backend) | Motor, com regras resolvidas na data fiscal | `DocumentFiscalSnapshot` imutável + hash |
| Comunicação AGT | Módulo AGT lê o snapshot | payload/resposta (docs/agt) |
| Pagamento / recibo | **Ninguém recalcula impostos** | valor recebido, saldo, referência ao documento; elementos fiscais do recibo conforme regra legal [PEND] |
| Nota de crédito/débito | Motor, sobre linhas referenciadas e **regras do documento original** quando a lei o exigir [PEND] | novo snapshot ligado ao original |
| Anulação | — | evento; snapshot original intacto |
| Relatórios / SAF-T | Leitura de snapshots | — |

Regras:
- Alterar o catálogo não toca em snapshots existentes.
- Uma regra expirada continua a explicar documentos emitidos na sua vigência.
- Documento rejeitado pela AGT: correcção = novo documento com novo snapshot (E46).
- Pagamentos parciais: `amount_due = total_snapshot − Σ recebimentos`; o snapshot não muda.
