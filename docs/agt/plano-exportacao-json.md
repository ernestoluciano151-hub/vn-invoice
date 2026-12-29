# Exportação dos documentos em JSON: análise e plano

> 29/12/2026 · **Aprovado pelo responsável a 29/12/2026**, com D1 (a), D2 «incluir» e D3 «sim» (secção E). **Implementado em desenvolvimento no mesmo dia, ainda sem publicação em produção** (secção F).
> Origem: os Termos da certificação (art. 3.º) pedem «auditoria, exportação e consulta» dos documentos em formato estruturado (JSON). Ver `registo-portal-parceiro.md` §11.

## A. Análise

**O que existe.** A página Relatórios exporta a lista de documentos de um período em CSV (`src/app/api/reports/documents/route.ts`), com permissão `report:export`, valores congelados na emissão e registo na auditoria. Não tem linhas, impostos por linha nem dados da AGT.

**O que falta.** Um ficheiro JSON com o documento completo.

**O que se propõe:**

1. **Exportação de um período**, em Relatórios, ao lado do CSV.
2. **Exportação de um documento**, na página do documento, ao lado do PDF.

As duas usam a mesma função pura, que recebe documentos já guardados e devolve o objecto a exportar. Não calcula nada.

### Formato proposto (interno, versão 1.0)

```json
{
  "format": "vn-invoice-documents",
  "formatVersion": "1.0",
  "exportedAt": "2026-12-29T09:00:00Z",
  "software": { "productId": "VN INVOICE", "productVersion": "1.0" },
  "company": { "name": "Empresa Exemplo", "taxId": "0000000000" },
  "period": { "from": "2026-12-01", "to": "2026-12-31" },
  "documentCount": 1,
  "documents": [
    {
      "number": "PP 2026/1",
      "type": "proforma",
      "agtType": null,
      "fiscal": false,
      "status": "issued",
      "issueDate": "2026-12-10",
      "dueDate": "2026-12-10",
      "issuedAt": "2026-12-10T10:00:00Z",
      "currency": "AOA",
      "issuer": { "name": "Empresa Exemplo", "taxId": "0000000000", "address": "Luanda" },
      "customer": { "name": "Cliente Exemplo", "taxId": null, "country": "AO" },
      "lines": [
        {
          "lineNumber": 1, "code": "A1", "description": "Artigo de exemplo", "unit": "UN",
          "quantity": "1", "unitPrice": "1000.00", "discountPercent": "0",
          "operationType": "TB", "operationDate": null,
          "taxRuleId": "IVA-RATE-01", "taxPercentage": "14", "exemptionCode": null,
          "gross": "1000.00", "discount": "0.00", "net": "1000.00", "tax": "140.00", "total": "1140.00"
        }
      ],
      "taxes": [{ "taxRuleId": "IVA-RATE-01", "taxPercentage": "14", "base": "1000.00", "tax": "140.00" }],
      "totals": { "gross": "1000.00", "discount": "0.00", "net": "1000.00", "tax": "140.00", "total": "1140.00" },
      "references": [],
      "cancellation": null,
      "pdfSha256": null,
      "agt": null
    }
  ]
}
```

- Valores em texto decimal, como estão guardados, para não perder precisão.
- `agt`, quando o documento tem número da AGT: `documentNo`, estado, `requestID`, resultado e mensagens oficiais.
- Entram os emitidos e os anulados. Os rascunhos não entram.
- Não saem: logótipo, contas bancárias, nomes de utilizadores, identificadores internos, chaves nem credenciais.

## B. Análise legal e fiscal

| Ponto | Classificação |
|---|---|
| O software tem de permitir exportar os documentos em formato estruturado (JSON) | Requisito da AGT (Termos da certificação, art. 3.º, lidos a 29/12/2026) |
| Que campos, que estrutura e quem descarrega (a empresa, a AGT ou as duas) | **Questão a esclarecer.** Os Termos não o dizem e a documentação técnica não traz nenhum esquema de exportação |
| Usar o formato acima | Decisão interna. **Não se apresenta como formato oficial** |
| Incluir o objecto `document` enviado no `registarFactura`, com a assinatura | Hipótese: serviria de prova do que foi comunicado. Espera pela resposta da AGT |
| Relação com o SAF-T (AO) | São coisas diferentes. Este ficheiro não substitui o SAF-T, que continua pendente (P-LEG-04, F-20) |

Impacto no cálculo fiscal: nenhum. Nenhuma regra é activada.

**Pergunta para a AGT:** «O art. 3.º dos Termos pede a exportação e a consulta dos documentos em JSON. Existe um esquema oficial? Deve ser igual ao objecto `document` do serviço `registarFactura`? E a exportação destina-se à empresa utilizadora, à AGT em auditoria, ou às duas?»

## C. Segurança e impacto

- **Isolamento:** a empresa vem da sessão e a leitura usa o cliente preso à empresa activa, como no CSV.
- **Permissões:** as que já existem. Período: `report:export` (proprietário, administrador e contabilista). Um documento: `invoice:download` (todos os perfis, como o PDF).
- **Dados pessoais:** o ficheiro leva dados dos clientes da empresa. Sai só para quem já os pode ver, sem cache.
- **Auditoria:** cada exportação fica registada, com o período, o número de documentos e o formato. O conteúdo não vai para a auditoria nem para o Sentry.
- **Base de dados:** sem migração e sem escrita, além da auditoria.
- **Desempenho:** a leitura actual carrega todos os documentos da empresa e só depois filtra o período. Com as linhas, o JSON é maior do que o CSV. Mede-se com 10 000 documentos fictícios antes de fixar um limite; acima dele, a mensagem pede um período mais curto e nunca corta o ficheiro em silêncio.
- **Conta pausada:** hoje, com a subscrição expirada, a exportação e o PDF também ficam fechados (D-20). O JSON segue a mesma regra. Se a AGT ou o jurista disserem que a empresa tem de poder exportar sempre, muda-se para os três ao mesmo tempo.

## D. Plano

| Passo | Ficheiros | O quê |
|---|---|---|
| 1 | `src/modules/documents/domain/export-json.ts` (novo) | Função pura: documento guardado e dados da AGT para o objecto exportado, com a versão do formato |
| 2 | `src/modules/documents/report-data.ts` | Leitura dos dados da AGT e do SHA-256 do PDF, sempre da empresa activa |
| 3 | `src/app/api/reports/documents/route.ts` | Parâmetro `formato=json`; sem ele, sai o CSV de hoje |
| 4 | `src/app/api/documents/[id]/json/route.ts` (novo) | Um documento; o rascunho é recusado |
| 5 | `src/modules/audit/domain/audit-entry.ts` | Acção `document.json_downloaded` |
| 6 | `reports-view.tsx`, `document-detail.tsx` | Botões e uma entrada nas perguntas frequentes |
| 7 | `docs/invoicing.md`, este ficheiro, manual e declaração | Formato e estado real |

**Testes:** formato completo de cada tipo; totais iguais aos congelados, ao cêntimo; anulados incluídos e rascunhos fora; nenhum campo proibido no ficheiro; empresa B nunca recebe dados da empresa A; cada perfil com e sem permissão; conta pausada; período inválido; registo na auditoria; e2e dos dois botões. O teste de equivalência fiscal continua a passar.

**Critérios de aceitação:** lint, typecheck, `npm test`, integração e e2e a passar; o CSV sai igual ao de hoje; nada diz «formato oficial» nem «certificado».

**Riscos:** a AGT pode pedir outra estrutura. Fica contido porque o formato tem versão e está todo na função do passo 1.

**Fora deste plano:** SAF-T (AO), importação de JSON, acesso directo da AGT e exportação de clientes ou artigos.

## E. Decisões do responsável (aprovadas a 29/12/2026, todas como recomendado)

- **D1. Quando:** (a) avançar já com o formato interno e ajustar quando a AGT responder, ou (b) esperar pela resposta. **Recomendação: (a)**, porque a exportação útil para a empresa não depende da AGT e a certificação exige-a.
- **D2. Pró-formas:** incluir, marcadas com `"fiscal": false`, ou só documentos fiscais. **Recomendação: incluir**; hoje são os únicos documentos emitidos em produção.
- **D3. Pergunta à AGT:** enviar a pergunta da secção B no próximo email. **Recomendação: sim.**

## F. Estado da implementação (29/12/2026)

O que ficou diferente do plano:

- **Leitura num ficheiro próprio**, `src/modules/documents/export-data.ts`, e não em `report-data.ts`. O período é filtrado na base e os documentos lêem-se por partes de 200, porque cada registo guardado traz o logótipo da empresa, que não vai no ficheiro.
- **Campos a mais em relação ao exemplo:** `typeLabel`, `notes`, `billingPeriod` (factura global), `payment` (recibo) e `label` em cada imposto. No recibo, `totals` é `null`, porque não tem base nem imposto próprios.
- **`references`** traz as ligações para trás: documento rectificado ou anulado, documento rejeitado que este corrige, pró-forma de origem e adiantamentos.
- **Nota de crédito** com valores positivos, como no documento. No CSV continua com sinal negativo.
- **`agt`** traz `documentNo`, `environment`, `state`, `validatedWithPenalty` e `submissions` (data, `requestId`, resultado e erros oficiais). Sem assinaturas nem corpos enviados.
- Um documento numerado que não se consiga ler faz falhar a exportação, em vez de faltar no ficheiro sem aviso.

**Medição** (base local, 10 000 pró-formas fictícias de 5 linhas, desfeitas no fim): 4,1 s a ler, 1,0 s a montar, ficheiro de 41 MB e cerca de 41 MB de memória a mais. **Limite fixado: 5 000 documentos por ficheiro** (`MAX_EXPORT_DOCUMENTS`). Acima dele a resposta é 413, com o pedido de um período mais curto.

**Por fazer:** enviar a pergunta da secção B à AGT (só por ordem do responsável) e ajustar o formato à resposta.
