# AGT — Arquitectura de integração

> Estado: **proposta + implementação parcial local** · 29/10/2026 · Não homologado.
> Classificações [DOC]/[AMB]/[ARQ]/[HIP] como em `technical-analysis.md`.

## 1. Princípios [ARQ]

1. **Emitir ≠ validar.** A emissão interna atribui número e congela o documento; a validação AGT é um processo assíncrono separado, com estado próprio.
2. **Só servidor.** Todo o módulo `src/modules/agt/` corre no servidor (Server Actions, route handlers, worker). Nenhum componente React o importa.
3. **Sem dependências criptográficas externas.** `node:crypto` (RS256) e `fetch` nativo.
4. **O utilizador nunca espera pela AGT.** Emitir devolve logo; a submissão e o polling correm num worker.
5. **Tudo é auditável.** Cada pedido/resposta fica registado (append-only), com payload e resposta conforme a política de conservação.

## 2. Estrutura do módulo

```
src/modules/agt/
├── config/environments.ts     ambientes, URLs, bloqueios de produção, redacção de segredos
├── http/client.ts             Basic Auth, POST JSON, timeout, interpretação de respostas (sem retries)
├── signing/
│   ├── base64url.ts           Base64URL sem padding
│   ├── canonical-json.ts      serialização compacta (P-AGT-01)
│   ├── jws.ts                 RS256, SigningKey (chave nunca exposta), verificação
│   └── payloads.ts            objecto assinado por cada assinatura/serviço (+ flags de confirmação)
├── keys/key-provider.ts       chave do produtor (ficheiro/secret) e do contribuinte (por tenant)
├── mapping/
│   ├── document-types.ts      tipo interno → código AGT
│   ├── document-number.ts     documentNo e URL do QR
│   └── register-invoice.ts    documento interno → objecto `document` oficial
├── series/series-policy.ts    janela do ano, intervalo autorizado, titularidade
├── submission/
│   ├── state-machine.ts       estados internos ↔ códigos oficiais
│   └── request-builder.ts     montagem e assinatura dos pedidos
├── polling/backoff.ts         política de consulta de estado
└── errors/                    catálogo de códigos e normalização
```

Por implementar (dependem da Fase 3 — base de dados): repositórios Prisma, worker de submissão/polling, serviço de reconciliação, UI de detalhe fiscal.

**07/12/2026 (D-41):** a tarefa de submissão e de consulta de estado existe em `submission/outcomes.ts` (decisões puras) e `submission/submission-worker.ts` (base de dados), com as tabelas da migração `20261207100000_agt_submissions`. Ligada ao arranque do servidor a 11/12/2026, só em homologação e com `AGT_WORKER_ENABLED=true` (`submission/worker-startup.ts`). Estado e diferenças face à proposta do §4 em `plano-homologacao.md`.

## 3. Fluxo completo de uma submissão

```
 Utilizador            App (servidor)                       Worker AGT                           AGT
     │  Emitir            │                                      │                                   │
     ├──────────────────▶ │ tx: lock série AGT, nº seguinte,     │                                   │
     │                    │ snapshot, state=issued_pending_sub., │                                   │
     │                    │ outbox(agt_submit)                   │                                   │
     │ ◀── "Emitido —     │ COMMIT                               │                                   │
     │  a aguardar        │                                      │                                   │
     │  submissão AGT"    │                                      │                                   │
     │                    │                         lê outbox ──▶│ agrupa ≤ 30 docs do mesmo NIF     │
     │                    │                                      │ assina (software+documento+pedido)│
     │                    │                                      │ grava agt_submission (UUID, payload)
     │                    │                                      ├──── POST registarFactura ────────▶│
     │                    │                                      │◀─── 200 {requestID} ──────────────┤
     │                    │                                      │ state=submitted, agenda polling   │
     │                    │                                      │      … backoff …                  │
     │                    │                                      ├──── POST obterEstado ────────────▶│
     │                    │                                      │◀─── resultCode 8 ─────────────────┤ → pending_validation, reagenda
     │                    │                                      ├──── POST obterEstado ────────────▶│
     │                    │                                      │◀─── resultCode 0/1/2 + V/I ───────┤
     │                    │                                      │ V → validated · I → rejected      │
     │ ◀── estado visível na listagem e no detalhe (dados reais) │                                   │
```

### Casos de erro

| Situação | Resposta | Acção |
|---|---|---|
| Rede/timeout no registo | sem resposta | **Não reenviar às cegas.** Reenviar o **mesmo** `submissionUUID` e o mesmo payload; a AGT devolve o `requestID` original em caso de duplicado [DOC]. |
| 400 com `errorList` na recepção | erros de estrutura — e possivelmente de assinatura (I-21) | `correction_required`; mensagens oficiais guardadas. [HIP] reenvio com o mesmo número só depois de confirmar que o documento não ficou registado (P-AGT-03/08). |
| 429 / E98, resultCode 7 / E97 | abrandar | Backoff com penalização. |
| resultCode 9 | cancelado | [HIP] volta a `issued_pending_submission`, novo `submissionUUID`. |
| `documentStatus` I | rejeitado (pode incluir E08/E40 — I-21) | `rejected` (terminal); número queimado; correcção = **novo documento** com `documentStatus "C"` e `rejectedDocumentNo` [DOC E46]; feito a 08/12/2026 (F7, coluna `agt_corrects_document_id` conferida pelo `document_guard`). |
| Polling esgotado | — | Alerta + reconciliação via `consultarFactura` / `listarFacturas`. |

## 4. Modelo de dados proposto (Fase 3 — **não aplicado**)

> **07/12/2026:** as submissões foram aplicadas, com diferenças, na migração `20261207100000_agt_submissions`: `agt_submission` (estados `to_send`, `to_poll`, `done`, `refused`, `cancelled`, `gave_up`, reserva `claimed_until`), `agt_submission_document` e `agt_submission_event` (cada troca com a AGT, só de acrescentar), em vez do `AgtEvent` genérico. O estado de cada documento continua no próprio `document.agt_state`. Credenciais dos contribuintes e estabelecimentos continuam por aplicar.
>
> **04/12/2026:** a parte das séries foi aplicada, com diferenças, nas migrações `20261204110000_agt_series` e `20261204120000_document_agt_link` (`AgtSeries`, `AgtSeriesRequest` e ligação no `document`; sem `nextNumber`: o número seguinte lê-se do maior `agt_number` gravado, sob bloqueio consultivo). O estado aplicado está em `docs/agt/series.md` § «Preparado e desligado». O resto desta proposta (credenciais, estabelecimentos, submissões) continua por aplicar.

> Conforme `INSTRUCOES_OBRIGATORIAS.md` §8: esta proposta será apresentada como migration Prisma para revisão **antes** de ser aplicada. Não há dados existentes (BD ainda não criada), pelo que o impacto actual é nulo.

```prisma
/// Credenciais/chaves do CONTRIBUINTE (uma por empresa). Chave cifrada (envelope encryption).
model AgtTaxpayerCredential {
  id                   String   @id @default(uuid())
  tenantId             String   @unique
  taxRegistrationNumber String
  encryptedPrivateKey  Bytes    // cifrada com DEK; DEK cifrada com chave-mestra fora da BD
  encryptedDek         Bytes
  keyFingerprint       String   // SHA-256 da chave pública (para auditoria, não secreto)
  status               AgtKeyStatus @default(ACTIVE) // ACTIVE | REVOKED
  createdAt            DateTime @default(now())
  revokedAt            DateTime?
  @@index([taxRegistrationNumber])
}

/// Estabelecimentos registados no Portal do Contribuinte.
model AgtEstablishment {
  id        String @id @default(uuid())
  tenantId  String
  number    String           // establishmentNumber ("SEDE" em sandbox)
  name      String
  @@unique([tenantId, number])
}

/// Série atribuída pela AGT (resposta oficial guardada tal como recebida).
model AgtSeries {
  id                  String  @id @default(uuid())
  tenantId            String
  taxRegistrationNumber String
  seriesCode          String
  documentType        String  @db.Char(2)
  seriesYear          Int
  establishmentNumber String
  contingency         Boolean
  firstDocumentNo     BigInt
  lastDocumentNo      BigInt
  nextNumber          BigInt  // avançado só em transacção com SELECT … FOR UPDATE
  agtStatus           String? @db.Char(1) // A | U | F (listarSeries)
  requestId           String  // FK para AgtSeriesRequest que a originou
  rawResponse         Json
  createdAt           DateTime @default(now())
  @@unique([tenantId, seriesCode])
  @@unique([taxRegistrationNumber, seriesCode])
}

model AgtSeriesRequest {
  id             String   @id @default(uuid())
  tenantId       String
  submissionUUID String   @unique
  requestedBy    String
  payload        Json     // sem assinaturas? ver política de conservação
  httpStatus     Int?
  rawResponse    Json?
  outcome        String   // pending | approved | rejected | failed
  createdAt      DateTime @default(now())
}

/// Um pedido registarFactura (até 30 documentos).
model AgtSubmission {
  id              String   @id @default(uuid())
  tenantId        String
  submissionUUID  String   @unique          // idempotência do nosso lado
  requestId       String?  @unique          // devolvido pela AGT (≤ 15)
  environment     String                    // homologation | production
  status          AgtSubmissionStatus       // queued | sent | accepted | refused | polling | done | cancelled | gave_up
  payload         Json                      // conforme política de conservação
  httpStatus      Int?
  rawResponse     Json?
  resultCode      Int?
  attempts        Int      @default(0)
  nextPollAt      DateTime?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  documents       AgtSubmissionDocument[]
  @@index([status, nextPollAt])
}

model AgtSubmissionDocument {
  submissionId String
  documentId   String
  tenantId     String
  documentNo   String
  agtStatus    String?  @db.Char(1) // V | I
  errors       Json?               // lista oficial, tal como devolvida
  @@id([submissionId, documentId])
}

/// Histórico append-only (sem UPDATE/DELETE; trigger a impedir).
model AgtEvent {
  id          BigInt   @id @default(autoincrement())
  tenantId    String
  documentId  String?
  submissionId String?
  type        String   // issued | submit_sent | submit_accepted | submit_refused | poll | validated | rejected | correction_issued | reconciled …
  fromState   String?
  toState     String?
  actorUserId String?  // utilizador responsável (null = worker)
  data        Json
  createdAt   DateTime @default(now())
  @@index([tenantId, documentId, createdAt])
}
```

Campos a acrescentar a `documents` (tabela de `docs/database.md`):

| Campo | Notas |
|---|---|
| `agt_state` | enum dos estados internos (`state-machine.ts`) |
| `agt_series_id` | FK `AgtSeries` (obrigatória para documentos electrónicos) |
| `agt_document_no` | `UNIQUE (tenant_id, agt_document_no)` |
| `agt_last_submission_id` | FK `AgtSubmission` |
| `agt_validated_at`, `agt_validation_status` (`V`/`P`) | só preenchidos com resposta oficial |
| `corrects_document_id`, `rejected_document_no` | correcção de rejeitados |

Constraints essenciais: `UNIQUE (tenant_id, agt_document_no)`; `CHECK (agt_state <> 'validated' OR agt_validated_at IS NOT NULL)`; triggers que impedem `UPDATE` de campos fiscais após emissão e `DELETE` em `documents`, `AgtEvent`, `AgtSubmission`.

## 5. Multi-tenancy [ARQ]

Cada operação valida no servidor: empresa activa da sessão → NIF do tenant → permissão `agt.submit` → configuração fiscal activa → titularidade da série (`assertNumberUsable`) → chave do contribuinte do **mesmo** tenant e NIF (`TaxpayerKeyProvider`). O worker agrupa documentos **por tenant e NIF** — nunca mistura empresas num pedido. Credenciais Basic Auth são do produtor (comuns); chaves de assinatura são por contribuinte.

## 6. Interface Liquid Glass

- Listagem: `AgtStatusBadge` com os 7 estados visíveis (rascunho, a aguardar submissão, submetido, a aguardar validação, validado pela AGT, rejeitado, correcção necessária). O selo "Validado pela AGT" só existe quando `agt_state = validated`.
- Detalhe do documento: secção "Informação fiscal" (estado, data de submissão, identificador da submissão, `requestID`, resultado, mensagens oficiais, histórico). Sem payloads assinados nem dados técnicos internos. **Feito a 08/12/2026 (F9):** `components/documents/fiscal-info-card.tsx`, com a etiqueta na lista (`plano-homologacao.md`, passo 4).
- Editor de emissão: enquanto a integração estiver `disabled`, mostra "Comunicação à AGT não configurada" em vez de prometer comunicação.
