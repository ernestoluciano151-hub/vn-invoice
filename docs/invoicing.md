# VN INVOICE — Módulo de facturação

> Fase P0 · proposta · Versão 0.1

## 1. Princípios do módulo

1. **Um documento emitido é imutável.** Correcções fazem-se por anulação registada ou por documento rectificativo — nunca por edição.
2. **Um número, um documento.** Dentro de uma série, um número nunca se repete e nunca se salta silenciosamente.
3. **Snapshots.** Preço, taxa e dados do cliente são congelados no documento no momento da emissão. Alterar o catálogo amanhã não altera o passado.
4. **Rascunho não consome número.** O número só é atribuído no acto de emissão.
5. **Emitir não é receber.** Um documento emitido é `unpaid` até existir recebimento registado.

## 2. Ciclo de vida

```text
┌────────┐  editar  ┌────────┐   emitir    ┌────────┐  anular   ┌───────────┐
│ criar  │ ───────▶ │ draft  │ ──────────▶ │ issued │ ────────▶ │ cancelled │
└────────┘          └────────┘             └────────┘           └───────────┘
                         │                      │
                    apagar (ok)          nota de crédito
                                                │
                                                ▼
                                        documento rectificativo
```

- `draft`: editável e apagável livremente. Sem número, sem valor fiscal, PDF marcado como rascunho.
- `issued`: imutável. Só mudam `payment_status`, `amount_paid` e eventos.
- `cancelled`: exige motivo e utilizador; o número **mantém-se ocupado** (não se reutiliza) e o documento continua visível e listado.

## 3. Numeração

### Séries
Configuráveis por empresa e por tipo de documento (`invoice_series`): código, prefixo, ano, próximo número, série por defeito. Exemplo de número completo: `FT 2026/00042`.

### Atribuição — a parte crítica
Emitir dois documentos em simultâneo não pode produzir o mesmo número. O procedimento:

```sql
BEGIN;
  SELECT next_number FROM invoice_series
   WHERE id = $1 AND tenant_id = $2
   FOR UPDATE;                                  -- bloqueia a série

  -- validar documento, calcular totais

  UPDATE invoice_series SET next_number = next_number + 1 WHERE id = $1;
  UPDATE documents
     SET number = $n, full_number = $fn, series_id = $1,
         status = 'issued', issued_at = now(), issued_by = $user
   WHERE id = $doc AND tenant_id = $2 AND status = 'draft';  -- só emite rascunho

  INSERT INTO document_events (...);
COMMIT;
```

Com a rede de segurança da constraint `UNIQUE (tenant_id, series_id, number)`: mesmo que a lógica falhe, a base de dados recusa.

Regras adicionais: sem buracos por falha (o número só avança se a transacção fizer commit); reinício anual opcional por configuração; alteração manual de `next_number` apenas por `OWNER`, registada em auditoria e nunca para um valor já utilizado.

## 4. Tipos de documento

| Tipo | Numera | Move dívida | Regras próprias |
|---|:--:|:--:|---|
| Factura (`invoice`) | ✔ | +| documento base |
| Factura-recibo (`invoice_receipt`) | ✔ | +/− | emitida já liquidada: cria recebimento na mesma transacção |
| Proforma (`proforma`) | ✔ (série própria) | — | sem valor fiscal; convertível em factura, ficando ligada à original |
| Nota de crédito (`credit_note`) | ✔ | − | exige documento de origem; valor não pode exceder o por creditar |
| Nota de débito (`debit_note`) | ✔ | + | exige documento de origem |
| Recibo (`receipt`) | ✔ | — | comprova recebimento de um ou mais documentos |

Cada tipo é uma estratégia com as suas validações, sobre uma tabela comum. Não se assume que todos se comportam de igual modo.

## 5. Cálculos

Ordem fixa, por linha:

```
bruto_linha      = quantidade × preço_unitário
desconto_linha   = bruto_linha × (desconto_% / 100)
base_linha       = bruto_linha − desconto_linha
imposto_linha    = base_linha × (taxa / 100)
total_linha      = base_linha + imposto_linha
```

Documento: `subtotal = Σ base_linha`, `tax_total = Σ imposto_linha`, `total = subtotal + tax_total`.

- Aritmética em `Decimal`, **nunca** em vírgula flutuante.
- Arredondamento a 2 casas **por linha**, meio-para-cima, antes de somar. A regra é fixada aqui para que UI, PDF, relatórios e API produzam sempre o mesmo cêntimo.
- Descontos globais, quando existirem, distribuídos proporcionalmente pelas linhas com correcção do resíduo na última linha, para que a soma feche exactamente.
- Testes com casos-armadilha: 33,333 · três linhas iguais que não fecham · quantidades fraccionárias · isenções · desconto de 100%.

## 6. Funcionalidades

Criar, editar (rascunho), duplicar, emitir, consultar, pesquisar (número, cliente, valor, notas), filtrar (data, cliente, estado, tipo, série, estado de pagamento), anular com motivo, emitir nota de crédito/débito, gerar PDF, imprimir, enviar por email, partilhar por ligação assinada e temporária, descarregar, exportar lista, ver histórico completo de eventos.

## 7. PDF e integridade

- Modelo A4 com logótipo, dados fiscais da empresa e do cliente, linhas, resumo de impostos, totais e condições.
- Gerado na emissão, guardado em storage privado, com checksum. O ficheiro de um documento emitido nunca é regenerado com conteúdo diferente.
- Rascunhos têm marca de água "RASCUNHO — SEM VALOR FISCAL".
- Campos `hash` e `previous_hash` reservados em `documents` para encadeamento de integridade por série. **O algoritmo, o conteúdo a assinar e a apresentação no documento não são definidos aqui** — dependem dos requisitos oficiais aplicáveis, que serão implementados quando disponíveis. Até lá não se afirma conformidade.

## 8. Recebimentos

- Registo de recebimento: método, valor, data, referência, notas; pode liquidar vários documentos.
- Recálculo de `amount_paid`, `amount_due` e `payment_status` na mesma transacção.
- Pagamentos parciais suportados. Documento vencido = `issued` + `due_date < hoje` + `payment_status ≠ paid`.
- Remoção de recebimento apenas com permissão, com motivo e registo em auditoria.

## 9. Testes obrigatórios

Numeração concorrente (10 emissões em paralelo → 10 números distintos e sequenciais) · rascunho sem número · imutabilidade após emissão · anulação mantém número ocupado · nota de crédito não excede o valor creditável · snapshots resistem a alteração do catálogo · todos os casos de arredondamento · estado de pagamento com pagamentos parciais e múltiplos documentos · isolamento entre tenants em todas as operações.
