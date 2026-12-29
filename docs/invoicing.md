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
              apagar com motivo        factura: só por nota de crédito
              (fica registo)           pró-forma: anular com motivo
```

- `draft`: editável. Sem número, sem valor fiscal, papel marcado «RASCUNHO · SEM VALOR FISCAL». Apaga-se só com motivo; o conteúdo sai e fica um registo (tipo, cliente, motivo, data, utilizador).
- `issued`: imutável. Só mudam `payment_status`, `amount_paid`, a resposta do cliente (pró-forma) e eventos. Empresa e totais ficam congelados na emissão. O editor de um documento ou recibo que já não é rascunho mostra «A abrir o documento emitido…» e leva à página do documento, substituindo o endereço de edição (04/12/2026: logo depois de emitir aparecia «Este documento já foi emitido» enquanto a página carregava).
- `cancelled`: exige motivo e utilizador; o número **mantém-se ocupado** (não se reutiliza) e o documento continua visível (escondido por omissão na lista, com filtro «Anuladas»).

### Regras por tipo (decisão P-LEG-02, 01/11/2026)

| Tipo | Emitir | Corrigir ou anular depois de emitido |
| --- | --- | --- |
| Factura, factura-recibo, factura global, factura de adiantamento | **Bloqueado** até o programa estar validado pela AGT e as séries comunicadas (DP 71/25: factura de programa não validado ou de série não comunicada considera-se não emitida). Até lá só rascunho. | Nunca se apaga nem se edita. Anula-se ou rectifica-se só por **nota de crédito** ligada a ela, com motivo. |
| Nota de crédito, nota de débito | Bloqueado (fiscal). Só nasce a partir de um documento emitido. | Nunca se apaga nem se edita depois de emitida. |
| Recibo | Bloqueado (fiscal). Nasce do registo de um pagamento. | Anula-se com motivo; os documentos pagos voltam a ficar em aberto (regra observada no FactPlus; base legal por confirmar, P-LEG-02). |
| Pró-forma (série `PP`, não fiscal) | Permitido. Verifica dados da empresa, data não futura e ordem cronológica da série. | Anula-se com motivo; fica «Anulada», sem NC. |

### Nota de crédito e nota de débito

Criam-se na página do documento emitido («Criar nota de crédito», «Criar nota de débito»), como rascunho ligado (`adjusts` / `adjusted_by`). O tipo, o cliente e o documento de origem ficam fixos.

- **Motivo obrigatório** (mínimo 5 caracteres). Vai no papel e no histórico da origem. Corresponde ao `referenceInfo {reference, reason}` da AGT, obrigatório na NC.
- **Menção** na nota de crédito: «anulação» ou «rectificação» (DP 71/25). Decisão interna [ARQ]: a anulação credita tudo o que falta creditar; a rectificação credita uma parte.
- **Linhas da nota de crédito**: só as da origem, com a mesma taxa e motivo de isenção. Não passa a quantidade facturada nem o **valor** (sem imposto) que ainda falta creditar em cada linha. O limite é o valor, porque uma rectificação de preço credita parte do valor sem devolver unidades.
- **Ordem segura**: um documento com recibo emitido não aceita nota de crédito; anula-se primeiro o recibo. Regra observada no FactPlus, base legal por confirmar. A página explica porquê antes do clique.
- **Nota de débito**: linhas livres (o que se debita a mais), com origem e motivo. É um documento a receber, com saldo próprio.
- Na emissão (quando abrir), a origem regista «Nota de crédito emitida» com número, menção, valor e motivo.

### Recibo

Registar pagamento (página da factura ou Pagamentos) abre o formulário do recibo: cliente, data, meio de pagamento (lista do FactPlus; códigos SAF-T por confirmar, P-LEG-04) e, para cada documento em aberto do cliente, o valor pago. Pode pagar vários documentos e só parte de cada um. Nunca mais do que está em aberto, nem com data futura ou anterior ao documento.

- **Saldo** de cada documento: total − notas de crédito emitidas − recibos emitidos. Estados: Por pagar, Paga em parte, Paga, Creditada, Vencida (por pagar e com o vencimento passado). A factura-recibo nasce paga.
- O recibo **não recalcula impostos**: mostra o total e o IVA de cada documento pago. Retenções, IVA cativo e Selo (P-LEG-05, P-LEG-08) ainda não são tratados.
- Na emissão (quando abrir), cada documento pago regista no histórico «Pagamento registado» com o recibo, o valor e o que fica em aberto. A anulação do recibo regista «Recibo anulado».

### Factura global e adiantamento

- **Factura global**: período obrigatório (início ≤ fim ≤ data de emissão) e data da operação em cada linha, dentro do período (AGT: `operationDate` obrigatório em FG). Por omissão, do primeiro dia do mês à data de emissão.
- **Adiantamento**: a factura final pode ficar ligada a facturas de adiantamento emitidas do mesmo cliente (`uses_advance` / `advance_used_by`), cada uma a uma só factura final. **Não** se desconta o valor no total: a forma de regularizar está por confirmar (P-LEG-09).

### Pró-forma

Rascunho → Emitida → Aceite ou Recusada (marcada pelo utilizador) → «Converter em factura» cria um **rascunho** de factura ligado (`converted_from` / `converted_to`) e marca a pró-forma como aceite. Se esse rascunho for apagado, a ligação sai da pró-forma e fica registado porquê. Uma pró-forma pendente com a validade ultrapassada mostra «Expirada». «Duplicar» cria um rascunho novo com a data de hoje (qualquer estado).

Implementação: `src/modules/documents/domain/` (`lifecycle.ts`, `settlement.ts`, `adjustments.ts`, `receipts.ts`, `related.ts`; puros, testados em `tests/documents/`); armazenamento neste navegador (`vn-invoice:documents:v1` e `vn-invoice:documents-deleted:v1`) até à Fase 3, com o mesmo formato (`StoredDocument`).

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
| Recibo (`receipt`) | ✔ | − | comprova recebimento de um ou mais documentos, no todo ou em parte |
| Factura global (`global_invoice`) | ✔ | + | período e data da operação por linha |
| Factura de adiantamento (`advance_invoice`) | ✔ | + | ligável à factura final; dedução por confirmar (P-LEG-09) |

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
- Gerado na emissão, na mesma transacção (D-17, 03/11/2026): React-PDF no servidor, modelo `a4-v2` (desenho «Eco-Suave Corporativa», D-40, 03/12/2026; os originais emitidos com `a4-v1` ficam como estão), guardado na tabela `document_pdf` do Postgres (BYTEA) com `tenant_id`, documento, SHA-256, tamanho, tipo MIME, versão do modelo e data de emissão. A base confere o SHA-256 e o tamanho e recusa `UPDATE`, `DELETE` e `TRUNCATE`: o ficheiro de um documento emitido nunca é regenerado nem substituído. A descarga confere o SHA-256 antes de entregar e envia-o no cabeçalho `Repr-Digest`; cada descarga fica na auditoria. Os emitidos antes do arquivo ficam arquivados no primeiro pedido.
- Rascunhos: desenhados na hora, com a marca, e nunca guardados. Recibo: PDF próprio (`a4-recibo-v2`), guardado da mesma forma.
- Desenho (D-40): fundos claros e um só acento azul, sem blocos escuros; cabeçalho da tabela repetido em cada página, linhas que não se partem, totais só na última página e «Página X de N» no rodapé. A mesma aparência no papel do ecrã e na impressão do navegador (`globals.css`, `@media print`). Valores com ponto nos milhares («300.000,00 Kz») e total por extenso.
- Impressão do navegador (botão «Imprimir», 04/12/2026): o papel vai dentro de `PrintablePaper` (`components/documents/printable-paper.tsx`), que deixa uma cópia no fim do `body`. Na impressão só essa cópia aparece, e o resto da página sai do desenho (`display: none`). Assim não há páginas em branco nem cortes, mesmo quando se imprime a partir da janela da pré-visualização. No ecrã, num espaço mais estreito que 680 px (telemóvel), o A4 encolhe por inteiro em vez de apertar as colunas. Teste: `e2e/print.spec.ts`, que exige uma página A4 para uma pró-forma de uma linha, na pré-visualização e no documento emitido. Antes desta correcção, o mesmo teste dava 3 páginas. O PDF do servidor (botão «PDF») não mudou.
- Vias da impressão (decidido pelo titular a 04/12/2026): a impressão do navegador segue o «N.º de cópias». Vale o da ficha do cliente, se ele tiver preferências próprias, senão o das Configurações da empresa (`documents/domain/print-copies.ts`). «Original» dá 1 página por documento, «Em duplicado» dá 2 e «Em triplicado» dá 3. Cada via começa numa página nova e leva a marca ao lado do título («Original», «Duplicado», «Triplicado»); no ecrã aparece a do original. O PDF arquivado e o anexo do email continuam a ser só o original. O valor de fábrica da empresa é «Em duplicado». É o funcionamento normal dos documentos num sistema de facturação, confirmado pela contabilista (F-21, 04/12/2026). Altura mínima do ecrã anulada na impressão: o Safari do iPhone juntava uma página em branco. `e2e/print.spec.ts` cobre o duplicado (2 páginas) e o só original (1 página).
- Marcas da AGT (`FiscalMarks` em `pdf/template.ts`): o QR da AGT vai nos documentos com número da AGT (hoje só em homologação), desde a emissão, no PDF arquivado (e por isso no anexo do email) e no papel do navegador, com o logótipo da AGT por cima do centro (`agt/mapping/qr-code.ts`, decisões de 14/12/2026, I-32). A frase do software validado com o excerto da assinatura continua vazia: só se preenche com dados reais vindos da configuração, depois da validação pela AGT.
- Email ao cliente (`communications/email/transactional.ts`, D-40): o PDF original segue em anexo; sem botão de descarga nem link para portal.
- Rascunhos têm marca de água "RASCUNHO · SEM VALOR FISCAL".
- Campos `hash` e `previous_hash` reservados em `documents` para encadeamento de integridade por série. **O algoritmo, o conteúdo a assinar e a apresentação no documento não são definidos aqui** — dependem dos requisitos oficiais aplicáveis, que serão implementados quando disponíveis. Até lá não se afirma conformidade.

### Exportação em JSON (29/12/2026)

- Um período, em Relatórios (`/api/reports/documents?de=…&ate=…&formato=json`, permissão `report:export`), ou um documento (`/api/documents/<id>/json`, permissão `invoice:download`). Sem `formato`, sai o CSV de sempre.
- Formato interno `vn-invoice-documents`, versão 1.0, definido em `documents/domain/export-json.ts`. **Não é um formato oficial da AGT** nem substitui o SAF-T (AO).
- Só emitidos e anulados, com os valores congelados na emissão. As pró-formas vão com `"fiscal": false`.
- Não leva logótipo, contas bancárias, contactos do cliente, utilizadores, identificadores internos nem assinaturas da AGT.
- Até 5 000 documentos por ficheiro; acima disso pede um período mais curto. Cada exportação fica na auditoria (`report.exported`, `document.json_downloaded`), sem o conteúdo.
- Análise, medições e decisões: [`agt/plano-exportacao-json.md`](agt/plano-exportacao-json.md).

## 8. Recebimentos

- Registo de recebimento: método, valor, data, referência, notas; pode liquidar vários documentos.
- Recálculo de `amount_paid`, `amount_due` e `payment_status` na mesma transacção.
- Pagamentos parciais suportados. Documento vencido = `issued` + `due_date < hoje` + `payment_status ≠ paid`.
- Remoção de recebimento apenas com permissão, com motivo e registo em auditoria.

## 9. Testes obrigatórios

Numeração concorrente (10 emissões em paralelo → 10 números distintos e sequenciais) · rascunho sem número · imutabilidade após emissão · anulação mantém número ocupado · nota de crédito não excede o valor creditável · snapshots resistem a alteração do catálogo · todos os casos de arredondamento · estado de pagamento com pagamentos parciais e múltiplos documentos · isolamento entre tenants em todas as operações.
